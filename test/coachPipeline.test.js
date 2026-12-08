import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { Chess } from 'chess.js';
import { analyzePgnGame } from '../frontend/src/services/gameAnalysisEngine.js';
import {
  buildCoachContext,
  buildFallbackCoachReply,
  MOVE_COACH_CACHE_KEY,
  buildMoveCoachCacheKey,
  readMoveCoachCache,
  writeMoveCoachCache,
  shouldSkipLiveCoachRequest,
  buildPostGameSummaryContext,
  buildFallbackPostGameSummary,
  readPostGameSummaryCache,
  writePostGameSummaryCache
} from '../frontend/src/services/coachContextBuilder.js';
import { selectCommentaryCandidates, createCommentaryFallback } from '../frontend/src/services/moveCommentary.js';
import { sanitizeCoachChatInput, generateCoachChatReply } from '../backend/services/commentary.js';
import { readCoachThread, saveCoachThread } from '../frontend/src/services/analysisRepository.js';
import { createApp } from '../backend/app.js';

describe('Phase 3C Increment 1: Coach Context, Evidence & Sanitization', () => {

  it('buildCoachContext keeps played-game and exploratory variation positions strictly separate', async () => {
    const pgn = '1. e4 e5 2. Bc4 Nc6 3. Qh5 Nf6 4. Qxf7# 1-0';
    const report = await analyzePgnGame(pgn);

    // 1. Played-game position (ply 6: 3... Nf6 blunder)
    const playedCtx = buildCoachContext({
      analysisResult: report,
      ply: 6,
      isExploratoryBranch: false
    });
    assert.equal(playedCtx.evaluationPerspective, 'white');
    assert.equal(playedCtx.focusedPosition.isExploratoryBranch, false);
    assert.equal(playedCtx.focusedPosition.playedMove.san, 'Nf6');
    assert.equal(playedCtx.focusedPosition.engineAvailable, true);
    assert(playedCtx.focusedPosition.topCandidates.length >= 1);
    assert.equal(playedCtx.focusedPosition.topCandidates[0].perspective, 'white');

    // 2. Mate-in-0 polarity (ply 7: 4. Qxf7# White delivers checkmate)
    const mateCtx = buildCoachContext({
      analysisResult: report,
      ply: 7,
      isExploratoryBranch: false
    });
    assert.equal(mateCtx.focusedPosition.evalAfter.mate, 0);
    assert.equal(mateCtx.focusedPosition.evalAfter.whiteCp, 10000);
    const mateFallback = buildFallbackCoachReply({ question: 'Why was this move good?', context: mateCtx });
    assert.match(mateFallback.answer, /Checkmate \(White wins\)/);

    // 3. Exploratory branch with unmatched FEN marks engineAvailable=false
    const altChess = new Chess();
    altChess.move('d4');
    const unmatchedVarCtx = buildCoachContext({
      analysisResult: report,
      ply: 6,
      fen: altChess.fen(),
      isExploratoryBranch: true,
      currentEvaluation: { fen: new Chess().fen(), whiteCp: 20, mate: null }
    });
    assert.equal(unmatchedVarCtx.focusedPosition.isExploratoryBranch, true);
    assert.equal(unmatchedVarCtx.focusedPosition.playedMove, null);
    assert.equal(unmatchedVarCtx.focusedPosition.engineAvailable, false);

    const pendingFallback = buildFallbackCoachReply({ question: 'Who is better?', context: unmatchedVarCtx });
    assert.match(pendingFallback.answer, /has not finished evaluating/i);
  });

  it('buildFallbackCoachReply answers biggest mistake and specific move questions from Stockfish evidence', async () => {
    const pgn = '1. e4 e5 2. Bc4 Nc6 3. Qh5 Nf6 4. Qxf7# 1-0';
    const report = await analyzePgnGame(pgn);
    const ctx = buildCoachContext({ analysisResult: report, ply: 6 });

    const biggest = buildFallbackCoachReply({ question: 'What was my biggest mistake in this game?', context: ctx });
    assert.match(biggest.answer, /3\.\.\. Nf6/);
    assert.equal(biggest.source, 'verified-engine');

    const moveReply = buildFallbackCoachReply({ question: 'Why was this move a blunder?', context: ctx });
    assert.match(moveReply.answer, /Nf6/);
    assert.match(moveReply.answer, /blunder/i);
  });

  it('moveCommentary integrates Phase 3B phase and verified tactical motifs without breaking contract', () => {
    const mockReport = {
      engine: { name: 'Stockfish', version: '10' },
      comprehensive: {
        phases: {
          boundaries: { openingEndPly: 2, endgameStartPly: null },
          middlegame: {
            metrics: {
              white: { kingSafety: 'Castled / Sheltered' },
              black: { kingSafety: 'Exposed' }
            },
            openFiles: ['a', 'd']
          },
          endgame: {
            metrics: {
              white: { passedPawns: 1 },
              black: { passedPawns: 2 }
            },
            endgameType: 'Rook Endgame'
          }
        },
        tacticalSummary: {
          motifsPlayed: [],
          motifsMissed: [{
            ply: 4,
            motifs: ['fork'],
            motifDetails: [{ type: 'fork', attackerSquare: 'c7', targetSquares: ['e8', 'a8'] }]
          }]
        }
      },
      positions: [
        { ply: 0, fen: new Chess().fen(), lines: [{ rank: 1, cp: 20, continuationSan: ['e4', 'e5'] }] },
        { ply: 1, moveNumber: 1, isWhite: true, san: 'e4', uci: 'e2e4', classification: 'book', cpLoss: 0 },
        { ply: 2, moveNumber: 1, isWhite: false, san: 'e5', uci: 'e7e5', classification: 'book', cpLoss: 0 },
        { ply: 3, moveNumber: 2, isWhite: true, san: 'Nf3', uci: 'g1f3', fen: new Chess().fen(), classification: 'best', cpLoss: 0, lines: [
          { rank: 1, cp: 30, continuationSan: ['Nf3', 'Nc6', 'Bb5'] },
          { rank: 2, cp: -80, continuationSan: ['d4', 'exd4'] }
        ] },
        {
          ply: 4, moveNumber: 2, isWhite: false, san: 'a6', uci: 'a7a6',
          classification: 'mistake', cpLoss: 150, cpLossRaw: 150, winLoss: 15,
          scoreBefore: 30, scoreAfter: 180, bestMove: { san: 'Nc6', uci: 'b8c6' },
          fen: new Chess().fen(),
          lines: [{ rank: 1, cp: 180, continuationSan: ['Qh4+', 'Kf1'] }]
        }
      ]
    };

    const candidates = selectCommentaryCandidates(mockReport);
    assert.equal(candidates.length, 1);
    assert.equal(candidates[0].verifiedFindings.phase, 'middlegame');
    assert.deepEqual(candidates[0].verifiedFindings.motifsMissed, ['fork']);
    assert.equal(candidates[0].fenAfter, mockReport.positions[4].fen);
    assert.deepEqual(candidates[0].refutationLine, ['Qh4+', 'Kf1']);
    assert.deepEqual(candidates[0].bestLine, ['Nf3', 'Nc6', 'Bb5']);
    assert.deepEqual(candidates[0].secondBestLine, {
      san: 'd4',
      evaluation: -80,
      mate: null,
      moves: ['d4', 'exd4']
    });
    assert.deepEqual(candidates[0].motifDetails, [{
      type: 'fork',
      attackerSquare: 'c7',
      targetSquares: ['e8', 'a8']
    }]);
    assert.equal(candidates[0].phaseFacts.kingSafety, 'Exposed');
    assert.deepEqual(candidates[0].phaseFacts.openFiles, ['a', 'd']);
    assert.equal(candidates[0].phaseFacts.passedPawns, 2);
    assert.equal(candidates[0].phaseFacts.endgameType, 'Rook Endgame');
    const fallback = createCommentaryFallback(candidates[0]);
    assert.match(fallback, /fork/i);
    assert.match(fallback, /Qh4\+/);
  });

  it('createCommentaryFallback gives specific non-empty coaching for brilliant, critical, great, blunder, and miss moves', () => {
    const evidence = {
      playedMove: { san: 'Bxh7+' },
      bestMove: { san: 'Bxh7+' },
      bestLine: ['Bxh7+', 'Kg8', 'Qh5'],
      refutationLine: ['Qh4+', 'Kf1'],
      secondBestLine: { san: 'a3', moves: ['a3', 'Nc6'] },
      motifDetails: [{ type: 'fork', attackerSquare: 'c7', targetSquares: ['e8', 'a8'] }],
      verifiedFindings: {}
    };

    for (const classification of ['brilliant', 'great', 'critical']) {
      const text = createCommentaryFallback({ ...evidence, classification });
      assert(text.length > 0);
      assert.match(text, /Bxh7\+/);
      assert.match(text, /a3/);
    }

    for (const classification of ['blunder', 'miss']) {
      const text = createCommentaryFallback({ ...evidence, classification });
      assert(text.length > 0);
      assert.match(text, /Qh4\+/);
    }
  });

  it('sanitizeCoachChatInput validates FENs, strips control chars, bounds history, and generateCoachChatReply safely reports missing config', async () => {
    const validFen = new Chess().fen();
    const sanitized = sanitizeCoachChatInput({
      question: '  Why is e4 good?\u0000  ',
      context: {
        focusedPosition: { fenCurrent: validFen }
      },
      history: Array.from({ length: 10 }, (_, idx) => ({ role: 'user', text: `Msg ${idx}` }))
    });
    assert.equal(sanitized.question, 'Why is e4 good?');
    assert.equal(sanitized.history.length, 6);

    assert.throws(
      () => sanitizeCoachChatInput({ question: 'Hi', context: { focusedPosition: { fenCurrent: 'invalid-fen' } } }),
      /Invalid FEN/
    );

    const prevKey = process.env.GEMINI_API_KEY;
    delete process.env.GEMINI_API_KEY;
    try {
      await assert.rejects(
        () => generateCoachChatReply({
          question: 'Why is e4 good?',
          context: { focusedPosition: { fenCurrent: validFen } }
        }),
        (err) => err.status === 503 && !err.message.includes('API_KEY')
      );
    } finally {
      if (prevKey !== undefined) process.env.GEMINI_API_KEY = prevKey;
    }
  });

  it('POST /api/coach/chat validates payloads, rejects invalid FENs/oversized context, and includes rate-limit headers', async () => {
    const app = createApp();
    const server = app.listen(0);
    const port = server.address().port;
    const baseUrl = `http://127.0.0.1:${port}/api/coach/chat`;
    const validFen = new Chess().fen();

    try {
      // 1. Unknown field rejected (400)
      const badFieldRes = await fetch(baseUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          question: 'Why?',
          context: { focusedPosition: { fenCurrent: validFen } },
          extraField: true
        })
      });
      assert.equal(badFieldRes.status, 400);

      // 2. Invalid FEN rejected (400)
      const badFenRes = await fetch(baseUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          question: 'Why?',
          context: { focusedPosition: { fenCurrent: 'bad-fen' } }
        })
      });
      assert.equal(badFenRes.status, 400);

      // 3. Out-of-range ply rejected (400)
      const badPlyRes = await fetch(baseUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          question: 'Why?',
          context: { focusedPosition: { ply: -5, fenCurrent: validFen } }
        })
      });
      assert.equal(badPlyRes.status, 400);

      // 4. Oversized context rejected (413)
      const bigRes = await fetch(baseUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          question: 'Why?',
          context: {
            focusedPosition: { fenCurrent: validFen },
            padding: 'x'.repeat(30_000)
          }
        })
      });
      assert.equal(bigRes.status, 413);

      // 5. Missing Gemini config returns 503 with rate-limit headers
      const prevKey = process.env.GEMINI_API_KEY;
      delete process.env.GEMINI_API_KEY;
      try {
        const unconfRes = await fetch(baseUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            question: 'Why was e4 good?',
            context: { focusedPosition: { ply: 1, fenCurrent: validFen } }
          })
        });
        assert.equal(unconfRes.status, 503);
        assert.ok(unconfRes.headers.get('ratelimit') || unconfRes.headers.get('ratelimit-policy'), 'coachLimiter headers must be present');
      } finally {
        if (prevKey !== undefined) process.env.GEMINI_API_KEY = prevKey;
      }
    } finally {
      server.close();
    }
  });

  it('saveCoachThread and readCoachThread persist under chess_coach_v1_threads and cap at 20 messages', () => {
    const store = new Map();
    const prevStorage = globalThis.localStorage;
    globalThis.localStorage = {
      getItem: (k) => (store.has(k) ? store.get(k) : null),
      setItem: (k, v) => store.set(k, String(v)),
      removeItem: (k) => store.delete(k)
    };

    try {
      const msgs = Array.from({ length: 25 }, (_, i) => ({ id: `m-${i}`, role: 'user', text: `Question ${i}` }));
      const saved = saveCoachThread('analysis-123', msgs);
      assert.equal(saved.length, 20);
      assert.equal(saved[0].id, 'm-5');

      const loaded = readCoachThread('analysis-123');
      assert.equal(loaded.length, 20);
      assert.equal(loaded[19].id, 'm-24');
      assert.ok(store.has('chess_coach_v1_threads'));
    } finally {
      globalThis.localStorage = prevStorage;
    }
  });

  it('live per-move coach caches by analysisId:ply:fen, skips book/pending positions, and preserves Stockfish fallback', async () => {
    const store = new Map();
    const mockStorage = {
      getItem: (k) => (store.has(k) ? store.get(k) : null),
      setItem: (k, v) => store.set(k, String(v)),
      removeItem: (k) => store.delete(k)
    };

    const key = buildMoveCoachCacheKey({
      analysisId: 'game-42',
      ply: 6,
      fen: 'r1bqkb1r/pppp1ppp/2n2n2/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR w KQkq - 4 4'
    });
    assert.equal(key, 'game-42:6:r1bqkb1r/pppp1ppp/2n2n2/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR w KQkq - 4 4');

    writeMoveCoachCache(key, {
      answer: '3... Nf6 allows Qxf7#.',
      concept: 'f7 weakness',
      takeaway: 'Defend f7 with d5 or Qe7.',
      source: 'gemini+stockfish'
    }, mockStorage);

    const cached = readMoveCoachCache(key, mockStorage);
    assert.equal(cached.source, 'gemini+stockfish');
    assert.match(cached.answer, /Qxf7#/);
    assert.ok(store.has(MOVE_COACH_CACHE_KEY));

    // Book moves, ply 0, analyzing, and un-evaluated exploratory moves must skip live Gemini calls
    assert.equal(shouldSkipLiveCoachRequest({ isAnalyzing: true, variationCursor: 6 }), true);
    assert.equal(shouldSkipLiveCoachRequest({ isAnalyzing: false, variationCursor: 0 }), true);
    assert.equal(shouldSkipLiveCoachRequest({
      isAnalyzing: false,
      variationCursor: 2,
      isOriginalPosition: true,
      currentPosition: { isBook: true, classification: 'book' }
    }), true);
    assert.equal(shouldSkipLiveCoachRequest({
      isAnalyzing: false,
      variationCursor: 4,
      isOriginalPosition: false,
      currentEvaluation: null
    }), true);

    // Non-book mainline move or evaluated exploratory position must allow live coach
    assert.equal(shouldSkipLiveCoachRequest({
      isAnalyzing: false,
      variationCursor: 6,
      isOriginalPosition: true,
      currentPosition: { isBook: false, classification: 'blunder' }
    }), false);
    assert.equal(shouldSkipLiveCoachRequest({
      isAnalyzing: false,
      variationCursor: 6,
      isOriginalPosition: false,
      currentEvaluation: { whiteCp: 40, mate: null }
    }), false);

    // Deterministic Stockfish fallback remains available when API fails / rate-limits
    const report = await analyzePgnGame('1. e4 e5 2. Bc4 Nc6 3. Qh5 Nf6 4. Qxf7# 1-0');
    const ctx = buildCoachContext({ analysisResult: report, ply: 6, isExploratoryBranch: false });
    const fallback = buildFallbackCoachReply({ question: 'Explain Nf6', context: ctx });
    assert.equal(fallback.source, 'verified-engine');
    assert.match(fallback.answer, /Nf6/);
    assert.doesNotMatch(fallback.answer, /is classified as|Verified tactical motifs:/i);
  });

  it('human-like fallback bans robotic templates and Post-Game Summary caches + validates POST /api/coach/summary', async () => {
    const report = await analyzePgnGame('1. e4 e5 2. Bc4 Nc6 3. Qh5 Nf6 4. Qxf7# 1-0');
    const summaryCtx = buildPostGameSummaryContext(report);
    assert.ok(summaryCtx);
    assert.equal(typeof summaryCtx.totalMoves, 'number');

    const fallbackSummary = buildFallbackPostGameSummary(summaryCtx);
    assert.equal(fallbackSummary.source, 'verified-engine');
    assert.ok(fallbackSummary.story.length > 20);
    assert.ok(fallbackSummary.takeaways.length >= 1 && fallbackSummary.takeaways.length <= 3);

    const store = new Map();
    const mockStorage = {
      getItem: (k) => (store.has(k) ? store.get(k) : null),
      setItem: (k, v) => store.set(k, String(v))
    };
    writePostGameSummaryCache('analysis-summary-1', fallbackSummary, mockStorage);
    const cachedSummary = readPostGameSummaryCache('analysis-summary-1', mockStorage);
    assert.equal(cachedSummary.story, fallbackSummary.story);

    const app = createApp();
    const server = http.createServer(app);
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const { port } = server.address();
    try {
      const badRes = await fetch(`http://127.0.0.1:${port}/api/coach/summary`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ summaryContext: summaryCtx, extraField: true })
      });
      assert.equal(badRes.status, 400);
      assert.ok(badRes.headers.get('ratelimit') || badRes.headers.get('ratelimit-policy'));

      const missingRes = await fetch(`http://127.0.0.1:${port}/api/coach/summary`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({})
      });
      assert.equal(missingRes.status, 400);
    } finally {
      server.close();
    }
  });

});
