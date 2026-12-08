import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizeCloudEvalResponse,
  normalizeTablebaseResponse,
  toSideToMoveEval,
  queryHybridLichessEval,
  createHybridEvalSession,
  clearLichessEvalCache,
  countPiecesFromFen
} from '../frontend/src/services/lichessEvalClient.js';
import {
  parseStockfishInfo,
  getStockfishWorkerUrl,
  STOCKFISH_SEARCH
} from '../frontend/src/services/stockfishEngine.js';

describe('Hybrid Engine Pipeline: Stockfish 19 NNUE UCI + Lichess Cloud Eval & Syzygy Tablebase', () => {
  it('normalizes Lichess Cloud Eval sign conventions identically for White-to-move and Black-to-move', () => {
    const whiteTurnFen = 'rnbqkbnr/pppp1ppp/8/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R b KQkq - 1 2';
    // Cloud Eval always reports from White perspective: cp: -180 means Black is ahead by 1.80 pawns
    const cloudBlackBetter = normalizeCloudEvalResponse(
      { depth: 36, knodes: 1200, pvs: [{ moves: 'b8c6 f1b5', cp: -180 }] },
      whiteTurnFen
    );
    assert.equal(cloudBlackBetter.source, 'lichess-cloud-eval');
    assert.equal(cloudBlackBetter.whiteCp, -180);
    assert.equal(cloudBlackBetter.mate, null);
    assert.equal(cloudBlackBetter.bestMoveUci, 'b8c6');
    // From Black-to-move perspective, Black is +180 cp better
    assert.equal(toSideToMoveEval(cloudBlackBetter, 'b').cp, 180);

    const mateFen = 'r1bqkb1r/pppp1Qpp/2n2n2/4p3/2B1P3/8/PPPP1PPP/RNB1K1NR b KQkq - 0 4';
    const cloudWhiteMate = normalizeCloudEvalResponse(
      { depth: 40, knodes: 500, pvs: [{ moves: 'e8f7', mate: 3 }] },
      mateFen
    );
    assert.equal(cloudWhiteMate.mate, 3);
    assert.equal(cloudWhiteMate.whiteCp > 9000, true);
    assert.equal(toSideToMoveEval(cloudWhiteMate, 'b').mate, -3);
  });

  it('normalizes Lichess Syzygy Tablebase (side-to-move) to White-normalized eval on both sides', () => {
    // 4-piece endgame, Black to move, Black is winning (category: 'win', dtm: 10)
    const blackWinFen = '8/8/8/8/8/4k3/4r3/4K3 b - - 0 1';
    const tbBlackWin = normalizeTablebaseResponse(
      { category: 'win', wdl: 2, dtm: 10, moves: [{ uci: 'e2a2' }] },
      blackWinFen
    );
    assert.equal(tbBlackWin.source, 'lichess-tablebase');
    assert.equal(tbBlackWin.mate, -5); // White perspective: Black mates in 5
    assert.equal(tbBlackWin.whiteCp < -9000, true);
    assert.equal(toSideToMoveEval(tbBlackWin, 'b').mate, 5);

    // 4-piece endgame, Black to move, Black is losing (category: 'loss', dtm: -8) -> White is winning!
    const tbBlackLoss = normalizeTablebaseResponse(
      { category: 'loss', wdl: -2, dtm: -8, moves: [{ uci: 'e3d3' }] },
      blackWinFen
    );
    assert.equal(tbBlackLoss.mate, 4); // White mates in 4
    assert.equal(tbBlackLoss.whiteCp > 9000, true);

    // White to move, Draw
    const whiteDrawFen = '8/8/8/8/8/4k3/4p3/4K3 w - - 0 1';
    const tbDraw = normalizeTablebaseResponse(
      { category: 'draw', wdl: 0, moves: [{ uci: 'e1d2' }] },
      whiteDrawFen
    );
    assert.equal(tbDraw.whiteCp, 0);
    assert.equal(tbDraw.mate, null);
    assert.equal(countPiecesFromFen(whiteDrawFen), 3);
  });

  it('handles 404 fallback, 429 session backoff, and timeout fallback cleanly', async () => {
    clearLichessEvalCache();
    const session = createHybridEvalSession();
    const openingFen = 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1';
    const openingFen2 = 'rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2';

    // 1. 404 cache miss returns null
    const miss = await queryHybridLichessEval(openingFen, {
      ply: 1,
      session,
      fetchFn: async () => ({ ok: false, status: 404 })
    });
    assert.equal(miss, null);
    assert.equal(session.cloudDisabled, false);

    // 2. 429 disables Cloud Eval for rest of batch/session
    let fetchCalls = 0;
    const rateLimited = await queryHybridLichessEval(openingFen2, {
      ply: 2,
      session,
      fetchFn: async () => {
        fetchCalls++;
        return { ok: false, status: 429 };
      }
    });
    assert.equal(rateLimited, null);
    assert.equal(session.cloudDisabled, true);

    // Subsequent call does not even invoke fetchFn
    const skippedAfter429 = await queryHybridLichessEval(
      'r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3',
      {
        ply: 3,
        session,
        fetchFn: async () => {
          fetchCalls++;
          return { ok: true, status: 200, json: async () => ({}) };
        }
      }
    );
    assert.equal(skippedAfter429, null);
    assert.equal(fetchCalls, 1);

    // 3. Timeout / network error falls back cleanly to null
    const tbFen = '8/8/8/8/8/4k3/4R3/4K3 w - - 0 1';
    const tbTimeout = await queryHybridLichessEval(tbFen, {
      ply: 60,
      session,
      timeoutMs: 25,
      fetchFn: async () => {
        throw new DOMException('Timed out', 'AbortError');
      }
    });
    assert.equal(tbTimeout, null);
  });

  it('parses modern Stockfish 19 NNUE UCI output lines (cp, mate, multipv, wdl) and selects lite-single NNUE worker', () => {
    const cpLine = 'info depth 16 seldepth 22 multipv 1 score cp 48 wdl 412 520 68 nodes 125400 nps 620000 hashfull 42 tbhits 0 time 202 pv e2e4 e7e5 g1f3';
    const parsedCp = parseStockfishInfo(cpLine, 'w');
    assert.equal(parsedCp.depth, 16);
    assert.equal(parsedCp.multiPv, 1);
    assert.equal(parsedCp.whiteCp, 48);
    assert.equal(parsedCp.mate, null);
    assert.deepEqual(parsedCp.pv, ['e2e4', 'e7e5', 'g1f3']);

    // Black to move with score mate 2 -> whiteCp < -9000, mate === -2
    const mateLine = 'info depth 18 seldepth 6 multipv 2 score mate 2 nodes 45000 pv d8h4 g2g3 h4e4';
    const parsedMate = parseStockfishInfo(mateLine, 'b');
    assert.equal(parsedMate.multiPv, 2);
    assert.equal(parsedMate.mate, -2);
    assert.equal(parsedMate.whiteCp < -9000, true);

    // Upperbound / lowerbound lines are ignored
    const boundLine = 'info depth 14 multipv 1 score cp 120 upperbound nodes 1000 pv e2e4';
    assert.equal(parseStockfishInfo(boundLine, 'w'), null);

    // Search config and worker URL checks
    assert.equal(STOCKFISH_SEARCH.fastDepth, 12);
    assert.equal(STOCKFISH_SEARCH.fastMultiPv, 1);
    assert.equal(STOCKFISH_SEARCH.deepDepth, 18);
    assert.equal(STOCKFISH_SEARCH.hashMb, 32);
    assert.match(getStockfishWorkerUrl(), /stockfish-19-lite-single\.js$/);
  });

  it('normalizes Lichess Cloud Eval king-to-rook castling UCI (e8h8 -> e8g8, e1a1 -> e1c1)', () => {
    const ruyBlackCastleFen = 'r1bqk2r/1pppbppp/p1n2n2/4p3/B2PP3/5N2/PPP2PPP/RNBQ1RK1 b kq - 0 6';
    const res = normalizeCloudEvalResponse(
      { depth: 58, knodes: 3588105, pvs: [{ moves: 'e8h8 d4e5 f6e4', cp: 0 }] },
      ruyBlackCastleFen
    );
    assert.equal(res.bestMoveUci, 'e8g8');
    assert.equal(res.pv[0], 'e8g8');
    assert.equal(res.lines[0].bestMoveUci, 'e8g8');

    const whiteQueensideFen = 'r3k2r/ppp2ppp/2n5/3p4/3P4/2N5/PPP2PPP/R3K2R w KQkq - 0 10';
    const resQ = normalizeCloudEvalResponse(
      { depth: 30, knodes: 100, pvs: [{ moves: 'e1a1 e8h8', cp: 15 }] },
      whiteQueensideFen
    );
    assert.equal(resQ.bestMoveUci, 'e1c1');
  });
});
