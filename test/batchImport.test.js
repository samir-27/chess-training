import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { Chess } from 'chess.js';
import { createApp } from '../backend/app.js';
import {
  fetchLichessRecentGames,
  parseLichessNdjson,
  UpstreamApiError
} from '../backend/services/lichessService.js';
import { fetchChessComRecentGames } from '../backend/services/gameHistoryService.js';
import { checkDuplicateAnalyses } from '../backend/controllers/analysisController.js';
import { parsePlyClocksFromPgn, analyzePgnGame } from '../frontend/src/services/gameAnalysisEngine.js';
import {
  fetchBatchCandidateGames,
  runBatchImport,
  appendSavedUsername
} from '../frontend/src/services/batchImportService.js';
import { computeCanonicalFingerprint } from '../frontend/src/services/playerWeaknessML.js';

describe('Track 2 Increment 1: Batch Import, Proxies, [%clk] Preservation & Deduplication', () => {
  it('parses Lichess NDJSON and preserves [%clk], ratings, TimeControl, Termination, UTCDate, and URL', async () => {
    const samplePgn = [
      '[Event "Rated Blitz game"]',
      '[Site "https://lichess.org/abc12345"]',
      '[UTCDate "2026.12.01"]',
      '[White "HeroUser"]',
      '[Black "VillainUser"]',
      '[Result "1-0"]',
      '[WhiteElo "1750"]',
      '[BlackElo "1725"]',
      '[TimeControl "180+2"]',
      '[Termination "Normal"]',
      '',
      '1. e4 { [%clk 0:03:00] } 1... e5 { [%clk 0:03:00] } 2. Nf3 { [%clk 0:02:59] } 2... Nc6 { [%clk 0:02:58] } 1-0'
    ].join('\n');

    const ndjson = JSON.stringify({
      id: 'abc12345',
      perf: 'blitz',
      speed: 'blitz',
      createdAt: 1764547200000,
      winner: 'white',
      clock: { initial: 180, increment: 2 },
      players: {
        white: { user: { name: 'HeroUser' }, rating: 1750 },
        black: { user: { name: 'VillainUser' }, rating: 1725 }
      },
      pgn: samplePgn
    }) + '\n';

    const result = await fetchLichessRecentGames('HeroUser', {
      limit: 5,
      timeClass: 'blitz',
      fetchFn: async (url) => {
        assert.match(url, /lichess\.org\/api\/games\/user\/HeroUser/);
        assert.match(url, /clocks=true/);
        assert.match(url, /perfType=blitz/);
        return {
          ok: true,
          status: 200,
          text: async () => ndjson
        };
      }
    });

    assert.equal(result.username, 'HeroUser');
    assert.equal(result.games.length, 1);
    assert.equal(result.games[0].url, 'https://lichess.org/abc12345');
    assert.equal(result.games[0].timeControl, '180+2');
    assert.equal(result.games[0].userColor, 'white');
    assert.equal(result.games[0].userResult, 'win');
    assert.match(result.games[0].pgn, /\[%clk 0:02:59\]/);
    assert.match(result.games[0].pgn, /\[Termination "Normal"\]/);
    assert.match(result.games[0].pgn, /\[UTCDate "2026\.12\.01"\]/);

    // Verify malformed NDJSON lines are skipped gracefully
    const partial = parseLichessNdjson('{bad json}\n' + ndjson, 'HeroUser');
    assert.equal(partial.length, 1);
  });

  it('validates usernames/timeClass and propagates 400, 403, 404, 429 cleanly for Lichess & Chess.com', async () => {
    await assert.rejects(
      () => fetchLichessRecentGames('bad user!@#'),
      (err) => err instanceof UpstreamApiError && err.statusCode === 400
    );
    await assert.rejects(
      () => fetchLichessRecentGames('HeroUser', { timeClass: 'invalid_mode' }),
      (err) => err instanceof UpstreamApiError && err.statusCode === 400
    );
    await assert.rejects(
      () => fetchLichessRecentGames('UnknownUser', {
        fetchFn: async () => ({ ok: false, status: 404, text: async () => '' })
      }),
      (err) => err instanceof UpstreamApiError && err.statusCode === 404
    );
    await assert.rejects(
      () => fetchLichessRecentGames('PrivateUser', {
        fetchFn: async () => ({ ok: false, status: 403, text: async () => '' })
      }),
      (err) => err instanceof UpstreamApiError && err.statusCode === 403
    );
    await assert.rejects(
      () => fetchLichessRecentGames('BusyUser', {
        fetchFn: async () => ({ ok: false, status: 429, text: async () => '' })
      }),
      (err) => err instanceof UpstreamApiError && err.statusCode === 429
    );

    // Chess.com timeClass filter + 429 propagation
    const chessComMock = async (url) => {
      if (url.endsWith('/games/archives')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({ archives: ['https://api.chess.com/pub/player/hero/games/2026/12'] })
        };
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({
          games: [
            { url: 'https://www.chess.com/game/live/1', time_class: 'blitz', time_control: '180', white: { username: 'hero', rating: 1500, result: 'win' }, black: { username: 'opp1', rating: 1490, result: 'resigned' }, pgn: '[White "hero"]\n[Black "opp1"]\n\n1. e4 e5 1-0' },
            { url: 'https://www.chess.com/game/live/2', time_class: 'rapid', time_control: '600', white: { username: 'hero', rating: 1510, result: 'win' }, black: { username: 'opp2', rating: 1505, result: 'resigned' }, pgn: '[White "hero"]\n[Black "opp2"]\n\n1. d4 d5 1-0' }
          ]
        })
      };
    };

    const rapidOnly = await fetchChessComRecentGames('hero', 10, null, {
      timeClass: 'rapid',
      fetchFn: chessComMock
    });
    assert.equal(rapidOnly.games.length, 1);
    assert.equal(rapidOnly.games[0].timeClass, 'rapid');

    await assert.rejects(
      () => fetchChessComRecentGames('hero', 10, null, {
        fetchFn: async () => ({ ok: false, status: 429 })
      }),
      (err) => err instanceof UpstreamApiError && err.statusCode === 429
    );
  });

  it('parses [%clk ...] in ply order without colliding on repeated positions/FENs and preserves headers in analyzePgnGame', async () => {
    const repeatedPosPgn = [
      '[Event "Rated Rapid game"]',
      '[Site "https://lichess.org/rep999"]',
      '[Date "2026.12.02"]',
      '[UTCDate "2026.12.02"]',
      '[White "Alpha"]',
      '[Black "Beta"]',
      '[WhiteElo "1620"]',
      '[BlackElo "1610"]',
      '[TimeControl "600+0"]',
      '[Termination "Time forfeit"]',
      '[Result "1-0"]',
      '',
      '1. Nf3 {[%clk 0:10:00]} Nf6 {[%clk 0:09:59]} 2. Ng1 {[%clk 0:09:50]} Ng8 {[%clk 0:09:48]} 3. Nf3 {[%clk 0:09:35]} Nf6 {[%clk 0:09:30]} 1-0'
    ].join('\n');

    const clocks = parsePlyClocksFromPgn(repeatedPosPgn);
    assert.equal(clocks[1].raw, '0:10:00');
    assert.equal(clocks[1].secondsRemaining, 600);
    assert.equal(clocks[3].raw, '0:09:50');
    assert.equal(clocks[3].secondsRemaining, 590);
    // Ply 5 reaches the exact same FEN as Ply 1, yet preserves its own distinct clock
    assert.equal(clocks[5].raw, '0:09:35');
    assert.equal(clocks[5].secondsRemaining, 575);
    assert.equal(clocks[6].raw, '0:09:30');
    assert.equal(clocks[6].secondsRemaining, 570);

    const mockPool = {
      size: 1,
      async analyze(fen) {
        const chess = new Chess(fen);
        const legal = chess.moves({ verbose: true });
        const best = legal[0];
        const uci = `${best.from}${best.to}${best.promotion || ''}`;
        return {
          source: 'mock',
          engineVersion: 'MockEngine',
          depth: 12,
          nodes: 100,
          whiteCp: 15,
          mate: null,
          bestMoveUci: uci,
          lines: [{ rank: 1, depth: 12, nodes: 100, whiteCp: 15, mate: null, bestMoveUci: uci, pv: [uci] }]
        };
      },
      close() {}
    };

    const report = await analyzePgnGame(repeatedPosPgn, null, {
      depth: 12,
      deepDepth: 16,
      multiPv: 1,
      adaptiveDeepening: false,
      skipBookSearch: true,
      enginePool: mockPool
    });

    assert.equal(report.headers.timeControl, '600+0');
    assert.equal(report.headers.termination, 'Time forfeit');
    assert.equal(report.headers.utcDate, '2026.12.02');
    assert.equal(report.headers.link, 'https://lichess.org/rep999');
    assert.equal(report.positions[1].clock.secondsRemaining, 600);
    assert.equal(report.positions[5].clock.secondsRemaining, 575);
    assert.equal(report.positions[6].clock.secondsRemaining, 570);
  });

  it('skips duplicates before Stockfish, isolates per-game errors, supports AbortController cancellation, and calls recompute once', async () => {
    const pgn1 = '[White "Target"]\n[Black "Opp1"]\n[Date "2026.12.01"]\n[Result "1-0"]\n\n1. e4 e5 2. Nf3 Nc6 1-0';
    const pgn2 = '[White "Target"]\n[Black "Opp2"]\n[Date "2026.12.02"]\n[Result "1-0"]\n\n1. d4 d5 2. c4 e6 1-0';
    const pgn3 = '[White "Target"]\n[Black "Opp3"]\n[Date "2026.12.03"]\n[Result "0-1"]\n\n1. c4 e5 2. Nc3 Nf6 0-1';

    const fp1 = computeCanonicalFingerprint({ pgn: pgn1 });

    // 1. Pre-Stockfish duplicate filtering
    const candidateRes = await fetchBatchCandidateGames({
      platform: 'lichess',
      username: 'Target',
      limit: 5,
      fetchFn: async () => ({
        ok: true,
        status: 200,
        json: async () => ({
          username: 'Target',
          games: [
            { id: 'g1', url: 'https://lichess.org/g1', white: { username: 'Target' }, black: { username: 'Opp1' }, opponent: { username: 'Opp1' }, pgn: pgn1 },
            { id: 'g2', url: 'https://lichess.org/g2', white: { username: 'Target' }, black: { username: 'Opp2' }, opponent: { username: 'Opp2' }, pgn: pgn2 },
            { id: 'g3', url: 'https://lichess.org/g3', white: { username: 'Target' }, black: { username: 'Opp3' }, opponent: { username: 'Opp3' }, pgn: pgn3 }
          ]
        })
      }),
      checkDuplicatesFn: async () => ({ duplicateFingerprints: [fp1], duplicateUrls: [] })
    });

    assert.equal(candidateRes.totalFetched, 3);
    assert.equal(candidateRes.skippedCount, 1);
    assert.equal(candidateRes.newGames.length, 2);

    // 2. Sequential run with per-game error isolation & single recompute
    const saved = [];
    let recomputeCalls = 0;
    const mockStorageMap = new Map();
    const mockStorage = {
      getItem: (k) => mockStorageMap.get(k) ?? null,
      setItem: (k, v) => mockStorageMap.set(k, String(v))
    };

    const batchRes = await runBatchImport({
      games: candidateRes.newGames,
      username: 'Target',
      analyzeFn: async (pgn, onProg) => {
        onProg?.({ progress: 100 });
        if (pgn.includes('Opp2')) throw new Error('Simulated corrupt PGN');
        return { headers: { white: 'Target', black: 'Opp3' }, positions: [{ ply: 0 }] };
      },
      createAnalysisFn: async (payload) => {
        const rec = { id: `saved-${saved.length + 1}`, ...payload };
        saved.push(rec);
        return rec;
      },
      recomputeFn: async () => {
        recomputeCalls++;
        return { ok: true };
      },
      storage: mockStorage
    });

    assert.equal(batchRes.savedCount, 1);
    assert.equal(batchRes.failedCount, 1);
    assert.equal(batchRes.cancelled, false);
    assert.equal(batchRes.recomputed, true);
    assert.equal(recomputeCalls, 1);
    assert.equal(mockStorageMap.get('chess_weakness_usernames_v1'), 'Target');

    // 3. Cancellation keeps already-saved games
    const controller = new AbortController();
    const cancelSaved = [];
    let cancelRecompute = 0;

    const cancelRes = await runBatchImport({
      games: candidateRes.newGames,
      username: 'Target',
      signal: controller.signal,
      analyzeFn: async () => {
        controller.abort();
        return { headers: {}, positions: [{ ply: 0 }] };
      },
      createAnalysisFn: async (payload) => {
        cancelSaved.push(payload);
        return payload;
      },
      recomputeFn: async () => {
        cancelRecompute++;
      },
      storage: mockStorage
    });

    assert.equal(cancelRes.cancelled, true);
    assert.equal(cancelRes.savedCount, 0);
    assert.equal(cancelRecompute, 0);

    // Confirm appendSavedUsername deduplicates case-insensitively
    appendSavedUsername('target', mockStorage);
    assert.equal(mockStorageMap.get('chess_weakness_usernames_v1'), 'Target');

    // 4. Backend checkDuplicateAnalyses rejects > 50 items cleanly
    let status400 = null;
    await checkDuplicateAnalyses(
      { ownerId: 'test-owner', body: { items: Array.from({ length: 51 }, () => ({ fingerprint: 'x' })) } },
      { status(s) { status400 = s; return this; }, json() { return this; } }
    );
    assert.equal(status400, 400);
  });

  it('handles mixed-case Chess.com username end-to-end against createApp() and distinguishes internal API 404s', async () => {
    const originalFetch = globalThis.fetch;
    const requestedUpstreamUrls = [];

    const app = createApp();
    const server = await new Promise((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });

    try {
      const { port } = server.address();
      const baseUrl = `http://127.0.0.1:${port}`;

      // Stub only external api.chess.com fetches; pass local server fetches through
      globalThis.fetch = async (url, opts) => {
        const strUrl = String(url);
        if (strUrl.startsWith('https://api.chess.com/')) {
          requestedUpstreamUrls.push(strUrl);
          if (strUrl.endsWith('/games/archives')) {
            return {
              ok: true,
              status: 200,
              json: async () => ({ archives: ['https://api.chess.com/pub/player/hikaru/games/2026/12'] })
            };
          }
          return {
            ok: true,
            status: 200,
            json: async () => ({
              games: [
                {
                  url: 'https://www.chess.com/game/live/777',
                  time_class: 'blitz',
                  time_control: '180',
                  white: { username: 'Hikaru', rating: 3200, result: 'win' },
                  black: { username: 'Challenger', rating: 2900, result: 'resigned' },
                  pgn: '[White "Hikaru"]\n[Black "Challenger"]\n[Date "2026.12.01"]\n[Result "1-0"]\n\n1. e4 e5 1-0'
                }
              ]
            })
          };
        }
        return originalFetch(url, opts);
      };

      const res = await originalFetch(`${baseUrl}/api/chesscom/user/Hikaru/games?limit=5&timeClass=all`);
      assert.equal(res.status, 200);
      const body = await res.json();
      assert.equal(body.username, 'hikaru');
      assert.equal(body.games.length, 1);
      assert.equal(requestedUpstreamUrls[0], 'https://api.chess.com/pub/player/hikaru/games/archives');

      // Confirm POST /api/analyses/check-duplicates is mounted (not 404 Not found)
      const dupRes = await originalFetch(`${baseUrl}/api/analyses/check-duplicates`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ items: [{ fingerprint: 'abc' }] })
      });
      assert.notEqual(dupRes.status, 404);

      // Confirm unmatched API route returns explicit API endpoint 404 instead of generic "Not found."
      const missingRes = await originalFetch(`${baseUrl}/api/does-not-exist`);
      assert.equal(missingRes.status, 404);
      const missingJson = await missingRes.json();
      assert.match(missingJson.error, /API endpoint not found \(GET \/api\/does-not-exist\)/);
    } finally {
      globalThis.fetch = originalFetch;
      await new Promise((resolve) => server.close(resolve));
    }
  });
});
