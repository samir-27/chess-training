import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import express from 'express';
import { Chess } from 'chess.js';
import { createApp } from '../backend/app.js';
import { analyzePgnGame, buildComprehensiveReport } from '../frontend/src/services/gameAnalysisEngine.js';
import { buildInsightsPdfBytes } from '../frontend/src/services/insightsPdfExport.js';
import { createWeaknessHandlers } from '../backend/controllers/weaknessController.js';
import { createWeaknessRouter } from '../backend/routes/weaknessRoutes.js';
import {
  fetchWeaknessProfile,
  recomputeWeaknessProfile,
  analyzeLocalWeaknesses
} from '../frontend/src/services/analysisRepository.js';
import {
  MIN_SILHOUETTE_THRESHOLD,
  resolvePlayerSide,
  extractGameFeatureVector,
  standardizeFeatureMatrix,
  computeOlsTrend,
  recommendWoodpeckerPuzzles,
  analyzePlayerWeaknesses
} from '../frontend/src/services/playerWeaknessML.js';
import { puzzleCatalog } from '../frontend/src/data/puzzleCatalog.js';
import { getPuzzleCategory } from '../frontend/src/services/puzzleService.js';

const woodpeckerCourse = puzzleCatalog;

function buildSyntheticGame({
  id = 'g-1',
  date = '2026-11-01',
  white = 'TargetPlayer',
  black = 'Opponent',
  playerSide = undefined,
  whiteElo = 1350,
  blackElo = 1340,
  openingCp = 10,
  middlegameCp = 20,
  endgameCp = 25,
  includeEndgame = true,
  blunders = 0,
  opponentBlunders = 0,
  missedTactics = 0,
  executedTactics = 0,
  motifs = [],
  conversionErrors = 0,
  lateCpMultiplier = 1,
  overallAccuracy = 84
}) {
  const positions = [{ ply: 0, fen: 'start', score: 20 }];
  let ply = 1;

  // 4 opening plies (2 White, 2 Black)
  for (let i = 0; i < 4; i++) {
    const isWhite = i % 2 === 0;
    positions.push({
      ply: ply++,
      isWhite,
      phase: 'opening',
      isBook: i < 2,
      classification: i < 2 ? 'book' : (openingCp > 60 && isWhite ? 'inaccuracy' : 'good'),
      cpLoss: i < 2 ? 0 : (isWhite ? openingCp : 15),
      accuracy: i < 2 ? 100 : (isWhite ? Math.max(40, 100 - openingCp * 0.6) : 90),
      scoreBefore: 20,
      score: 20
    });
  }

  // 12 middlegame plies (6 White, 6 Black)
  let whiteBlundersLeft = blunders;
  let blackBlundersLeft = opponentBlunders;
  let whiteConvLeft = conversionErrors;
  let whiteMissedLeft = missedTactics;

  for (let i = 0; i < 12; i++) {
    const isWhite = i % 2 === 0;
    const isLateMid = i >= 6;
    let cp = isWhite ? middlegameCp * (isLateMid ? lateCpMultiplier : 1) : 20;
    let cls = 'good';
    let scoreBefore = 30;
    let missed = false;

    if (isWhite && whiteBlundersLeft > 0) {
      cls = 'blunder';
      cp = Math.max(cp, 280);
      whiteBlundersLeft--;
    } else if (!isWhite && blackBlundersLeft > 0) {
      cls = 'blunder';
      cp = 350;
      blackBlundersLeft--;
    }

    if (isWhite && whiteConvLeft > 0) {
      scoreBefore = 240;
      cls = 'mistake';
      cp = Math.max(cp, 180);
      whiteConvLeft--;
    }

    if (isWhite && whiteMissedLeft > 0) {
      missed = true;
      whiteMissedLeft--;
    }

    positions.push({
      ply: ply++,
      isWhite,
      phase: 'middlegame',
      isBook: false,
      classification: cls,
      cpLoss: cp,
      accuracy: Math.max(20, 100 - cp * 0.25),
      scoreBefore,
      score: scoreBefore - cp,
      missedTactic: missed
    });
  }

  // Optional 6 endgame plies (3 White, 3 Black)
  if (includeEndgame) {
    for (let i = 0; i < 6; i++) {
      const isWhite = i % 2 === 0;
      const cp = isWhite ? endgameCp * lateCpMultiplier : 15;
      positions.push({
        ply: ply++,
        isWhite,
        phase: 'endgame',
        isBook: false,
        classification: cp >= 200 ? 'blunder' : cp >= 100 ? 'mistake' : 'good',
        cpLoss: cp,
        accuracy: Math.max(15, 100 - cp * 0.25),
        scoreBefore: 40,
        score: 40 - cp
      });
    }
  }

  const criticalMoments = motifs.map((m, idx) => ({
    ply: 5 + idx * 2,
    side: 'white',
    classification: blunders > 0 ? 'blunder' : 'mistake',
    motifs: [m]
  }));

  return {
    id,
    createdAt: date,
    playerSide,
    headers: { white, black, date, whiteElo, blackElo },
    opening: { eco: 'C50', name: 'Italian Game' },
    accuracies: { white: overallAccuracy, black: 82 },
    positions,
    comprehensive: {
      opening: { eco: 'C50', name: 'Italian Game' },
      phases: {
        boundaries: {
          openingEndPly: 4,
          endgameStartPly: includeEndgame ? 17 : null
        }
      },
      tacticalMotifs: {
        missed: Array.from({ length: missedTactics }, (_, idx) => ({
          ply: 5 + idx * 2,
          side: 'white',
          type: motifs[idx % Math.max(1, motifs.length)] || 'fork'
        })),
        executed: Array.from({ length: executedTactics }, (_, idx) => ({
          ply: 7 + idx * 2,
          side: 'white',
          type: 'pin'
        }))
      },
      criticalMoments
    }
  };
}

describe('Phase 3D Increment 1: Personalized Player Weakness ML', () => {
  it('enforces honest sample-size gating (<3 insufficient_data, 3-4 descriptive_only)', () => {
    const g1 = buildSyntheticGame({ id: 'g1', motifs: ['fork'], missedTactics: 1 });
    const g2 = buildSyntheticGame({ id: 'g2', motifs: ['pin'], missedTactics: 1 });

    const twoGames = analyzePlayerWeaknesses([g1, g2], {
      playerContext: { username: 'TargetPlayer' },
      woodpeckerCourse
    });
    assert.equal(twoGames.status, 'insufficient_data');
    assert.equal(twoGames.clustering, null);
    assert.equal(twoGames.descriptive, null);

    const g3 = buildSyntheticGame({ id: 'g3', motifs: ['fork'], missedTactics: 1 });
    const threeGames = analyzePlayerWeaknesses([g1, g2, g3], {
      playerContext: { username: 'TargetPlayer' },
      woodpeckerCourse
    });
    assert.equal(threeGames.status, 'descriptive_only');
    assert.equal(threeGames.clustering, null);
    assert.equal(threeGames.descriptive.provenance, 'stockfish+phase3b');
    assert.equal(threeGames.descriptive.topMotifs[0].motif, 'fork');
    assert.equal(threeGames.recommendations.provenance, 'heuristic-mapping');
    assert(threeGames.recommendations.puzzles.length > 0);
  });

  it('recovers distinct planted weakness clusters deterministically via seeded K-Means++', () => {
    // Cluster A: Early opening / tactical blunder games
    const tacticalGames = Array.from({ length: 4 }, (_, i) =>
      buildSyntheticGame({
        id: `tac-${i}`,
        date: `2026-11-0${i + 1}`,
        openingCp: 120,
        middlegameCp: 45,
        endgameCp: 15,
        blunders: 3,
        missedTactics: 3,
        motifs: ['fork', 'pin'],
        overallAccuracy: 68
      })
    );

    // Cluster B: Endgame collapse & winning-conversion drop games
    const endgameGames = Array.from({ length: 4 }, (_, i) =>
      buildSyntheticGame({
        id: `end-${i}`,
        date: `2026-11-1${i + 1}`,
        openingCp: 8,
        middlegameCp: 15,
        endgameCp: 220,
        blunders: 0,
        missedTactics: 0,
        conversionErrors: 2,
        lateCpMultiplier: 2.5,
        overallAccuracy: 74
      })
    );

    const games = [...tacticalGames, ...endgameGames];
    const run1 = analyzePlayerWeaknesses(games, {
      playerContext: { username: 'TargetPlayer' },
      woodpeckerCourse,
      seed: 2026
    });
    const run2 = analyzePlayerWeaknesses(games, {
      playerContext: { username: 'TargetPlayer' },
      woodpeckerCourse,
      seed: 2026
    });

    assert.equal(run1.status, 'full_ml');
    assert.equal(run1.clustering.provenance, 'ml-kmeans');
    assert(run1.clustering.silhouetteScore >= MIN_SILHOUETTE_THRESHOLD);
    assert.equal(run1.clustering.clusters.length, 2);
    assert.deepEqual(run1.clustering, run2.clustering, 'Seeded K-Means++ must be 100% deterministic');

    const clusterGameSets = run1.clustering.clusters.map((c) => new Set(c.gameIds));
    const tacAllTogether = clusterGameSets.some((s) => tacticalGames.every((g) => s.has(g.id)));
    const endAllTogether = clusterGameSets.some((s) => endgameGames.every((g) => s.has(g.id)));
    assert.equal(tacAllTogether, true, 'Tactical blunder games should cluster together');
    assert.equal(endAllTogether, true, 'Endgame collapse games should cluster together');
  });

  it('falls back cleanly to weak_separation when Silhouette Score < 0.15', () => {
    // Homogeneous games with no meaningful separation => silhouette = 0 < 0.15
    const homogeneousGames = Array.from({ length: 6 }, (_, i) =>
      buildSyntheticGame({ id: `flat-${i}`, openingCp: 20, middlegameCp: 25, endgameCp: 25, blunders: 0 })
    );

    const result = analyzePlayerWeaknesses(homogeneousGames, {
      playerContext: { username: 'TargetPlayer' },
      woodpeckerCourse
    });

    assert.equal(result.status, 'weak_separation');
    assert.equal(result.clustering.clusters.length, 0);
    assert(result.clustering.silhouetteScore < MIN_SILHOUETTE_THRESHOLD);
    assert.ok(result.descriptive);
    assert.ok(result.trends);
  });

  it('never imputes missing endgameCpLossMean with 0', () => {
    const shortGames = Array.from({ length: 3 }, (_, i) =>
      buildSyntheticGame({ id: `short-${i}`, includeEndgame: false, endgameCp: 0 })
    );
    const badEndgameGames = Array.from({ length: 3 }, (_, i) =>
      buildSyntheticGame({ id: `bad-end-${i}`, includeEndgame: true, endgameCp: 180 })
    );

    const shortVec = extractGameFeatureVector(shortGames[0], 'white');
    assert.equal(shortVec.features.endgameCpLossMean, null);
    assert.equal(shortVec.phaseAccuracies.endgame, null);

    const combined = [...shortGames, ...badEndgameGames].map((g) => extractGameFeatureVector(g, 'white'));
    const { vectors, stats } = standardizeFeatureMatrix(combined);

    // Non-missing endgame mean should be ~180, NOT diluted by 0s from short games
    assert.equal(stats.endgameCpLossMean.nonMissingCount, 3);
    assert.equal(Math.round(stats.endgameCpLossMean.mean), 180);
    // Missing entries get standardized to 0 (neutral mean), never negative-zero-perfection outliers
    assert.equal(vectors[0][2], 0);
  });

  it('computes accurate OLS linear trend slopes (improving, stable, worsening)', () => {
    const improving = computeOlsTrend([62, 68, 74, 80, 86], { higherIsBetter: true, threshold: 0.5 });
    const worsening = computeOlsTrend([88, 82, 75, 69, 63], { higherIsBetter: true, threshold: 0.5 });
    const stable = computeOlsTrend([80, 80.2, 79.9, 80.1, 80], { higherIsBetter: true, threshold: 0.5 });

    assert.equal(improving.direction, 'improving');
    assert(improving.slope > 0);
    assert.equal(worsening.direction, 'worsening');
    assert(worsening.slope < 0);
    assert.equal(stable.direction, 'stable');
    assert.equal(improving.provenance, 'ols-trend');
  });

  it('strictly isolates player color and skips ambiguous games', () => {
    // TargetPlayer is White and plays cleanly, while Black (opponent) commits 4 blunders
    const cleanWhiteGame = buildSyntheticGame({
      id: 'isolated-1',
      white: 'TargetPlayer',
      black: 'BlunderingOpponent',
      blunders: 0,
      opponentBlunders: 4
    });
    const ambiguousGame = buildSyntheticGame({
      id: 'ambiguous-1',
      white: 'OtherA',
      black: 'OtherB'
    });

    assert.equal(resolvePlayerSide(cleanWhiteGame, { username: 'TargetPlayer' }), 'white');
    assert.equal(resolvePlayerSide(ambiguousGame, { username: 'TargetPlayer' }), null);

    const vec = extractGameFeatureVector(cleanWhiteGame, 'white');
    assert.equal(vec.blunderCount, 0);
    assert.equal(vec.features.blunderRate, 0);

    const analysis = analyzePlayerWeaknesses([cleanWhiteGame, ambiguousGame], {
      playerContext: { username: 'TargetPlayer' }
    });
    assert.equal(analysis.sampleStats.validGamesCount, 1);
    assert.equal(analysis.sampleStats.skippedAmbiguousGames, 1);
  });

  it('maps detected weaknesses to valid categorized puzzle IDs', () => {
    const recs = recommendWoodpeckerPuzzles(
      {
        topMotifs: [{ motif: 'fork', count: 5 }, { motif: 'pin', count: 3 }],
        recommendedThemes: ['endgame']
      },
      puzzleCatalog,
      { limit: 8, targetRating: 1350 }
    );

    assert.equal(recs.provenance, 'heuristic-mapping');
    assert.equal(recs.puzzles.length, 8);
    assert.ok(recs.themes.includes('fork'));
    assert.ok(recs.themes.includes('pin'));
    assert.ok(recs.puzzles.every((p) => typeof p.id === 'string' && Array.isArray(p.themes)));
    assert.ok(recs.puzzles.every((p) => getPuzzleCategory(p.category)));
    assert.ok(
      recs.puzzles.some((p) => p.themes.includes('fork') || p.themes.includes('pin')),
      'Recommendations must match tagged puzzle themes'
    );
    assert.ok(recs.puzzles.every((p) => puzzleCatalog.some((entry) => entry.id === p.id)));
  });
});

describe('Phase 3D Increment 2: Backend Weakness API & PlayerProfile Caching', () => {
  function createMockModels(initialAnalysesByOwner = new Map()) {
    const profileStore = new Map();

    const AnalysisModel = {
      find({ sessionId }) {
        const list = [...(initialAnalysesByOwner.get(sessionId) || [])];
        const chain = {
          sort() { return chain; },
          limit(n) { list.splice(n); return chain; },
          select() { return chain; },
          lean() { return Promise.resolve([...list].sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))); }
        };
        return chain;
      }
    };

    const PlayerProfileModel = {
      findOne({ sessionId }) {
        return {
          lean() {
            const doc = profileStore.get(sessionId) || null;
            return Promise.resolve(doc ? { ...doc } : null);
          }
        };
      },
      findOneAndUpdate({ sessionId }, { $set }) {
        const saved = { ...$set, updatedAt: new Date().toISOString() };
        profileStore.set(sessionId, saved);
        return Promise.resolve({ ...saved });
      }
    };

    return { AnalysisModel, PlayerProfileModel, profileStore };
  }

  it('HTTP POST /api/weakness/analyze-local returns insufficient_data, descriptive_only, full_ml, and rejects invalid payloads with 400 + rate-limit headers', async () => {
    const app = createApp();
    const server = http.createServer(app);
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const { port } = server.address();

    try {
      const base = `http://127.0.0.1:${port}/api/weakness/analyze-local`;

      // 1. < 3 games -> insufficient_data + rate-limit headers
      const res1 = await fetch(base, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          username: 'TargetPlayer',
          games: [buildSyntheticGame({ id: 'g1' }), buildSyntheticGame({ id: 'g2' })]
        })
      });
      assert.equal(res1.status, 200);
      assert.ok(res1.headers.get('ratelimit') || res1.headers.get('ratelimit-policy'), 'RateLimit header must be present');
      const data1 = await res1.json();
      assert.equal(data1.profile.status, 'insufficient_data');

      // 2. 3 games -> descriptive_only
      const res2 = await fetch(base, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          username: 'TargetPlayer',
          games: [
            buildSyntheticGame({ id: 'g1', motifs: ['fork'], missedTactics: 1 }),
            buildSyntheticGame({ id: 'g2', motifs: ['pin'], missedTactics: 1 }),
            buildSyntheticGame({ id: 'g3', motifs: ['fork'], missedTactics: 1 })
          ]
        })
      });
      assert.equal(res2.status, 200);
      const data2 = await res2.json();
      assert.equal(data2.profile.status, 'descriptive_only');
      assert.equal(data2.profile.clustering, null);

      // 3. >= 5 distinct games -> full_ml with real woodpecker recommendations
      const tactical = Array.from({ length: 3 }, (_, i) =>
        buildSyntheticGame({ id: `t-${i}`, date: `2026-11-0${i + 1}`, openingCp: 120, blunders: 3, missedTactics: 3, motifs: ['fork'] })
      );
      const endgame = Array.from({ length: 3 }, (_, i) =>
        buildSyntheticGame({ id: `e-${i}`, date: `2026-11-1${i + 1}`, openingCp: 8, endgameCp: 220, conversionErrors: 2, lateCpMultiplier: 2.5 })
      );
      const res3 = await fetch(base, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: 'TargetPlayer', games: [...tactical, ...endgame] })
      });
      assert.equal(res3.status, 200);
      const data3 = await res3.json();
      assert.equal(data3.profile.status, 'full_ml');
      assert.equal(data3.profile.clustering.clusters.length, 2);
      assert(data3.profile.recommendations.puzzles.length > 0);

      // 4. Rejects unsupported fields & non-array games with 400
      const badRes = await fetch(base, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ games: [], extraField: 'nope' })
      });
      assert.equal(badRes.status, 400);

      const nonArrayRes = await fetch(base, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ games: 'not-an-array' })
      });
      assert.equal(nonArrayRes.status, 400);

      // 5. Protected /profile route rejects unauthenticated/DB-less requests safely without stack trace
      const unauthRes = await fetch(`http://127.0.0.1:${port}/api/weakness/profile`);
      assert.ok([401, 503].includes(unauthRes.status));
      const unauthJson = await unauthRes.json();
      assert.equal(typeof unauthJson.error, 'string');
      assert.equal(unauthJson.stack, undefined);
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
  });

  it('supports PlayerProfile caching, forced refresh, new-game invalidation, user isolation, and legacy analyses', async () => {
    const userAGames = [
      ...Array.from({ length: 3 }, (_, i) => {
        const g = buildSyntheticGame({ id: `a-tac-${i}`, date: `2026-11-0${i + 1}`, openingCp: 120, blunders: 3, missedTactics: 2, motifs: ['fork'] });
        return { _id: g.id, createdAt: g.createdAt, headers: g.headers, report: { headers: g.headers, accuracies: g.accuracies, positions: g.positions } }; // legacy: no comprehensive
      }),
      ...Array.from({ length: 3 }, (_, i) => {
        const g = buildSyntheticGame({ id: `a-end-${i}`, date: `2026-11-1${i + 1}`, openingCp: 8, endgameCp: 220, conversionErrors: 2, lateCpMultiplier: 2.5 });
        return { _id: g.id, createdAt: g.createdAt, headers: g.headers, report: { headers: g.headers, accuracies: g.accuracies, positions: g.positions } };
      })
    ];
    const userBGames = [
      { _id: 'b-1', createdAt: '2026-11-01', headers: { white: 'UserB', black: 'Opp' }, report: { positions: buildSyntheticGame({ id: 'b-1', white: 'UserB' }).positions } }
    ];

    const byOwner = new Map([['owner-A', userAGames], ['owner-B', userBGames]]);
    const { AnalysisModel, PlayerProfileModel } = createMockModels(byOwner);
    const handlers = createWeaknessHandlers({ AnalysisModel, PlayerProfileModel });

    const testApp = express();
    testApp.use(express.json());
    testApp.use((req, _res, next) => {
      req.ownerId = req.get('x-test-owner') || 'owner-A';
      next();
    });
    const router = createWeaknessRouter(handlers);
    // Mount without requireDatabase/requireSession to test controller + caching + isolation directly
    testApp.get('/profile', (req, res, next) => Promise.resolve(handlers.getWeaknessProfile(req, res)).catch(next));
    testApp.post('/recompute', (req, res, next) => Promise.resolve(handlers.recomputeWeaknessProfile(req, res)).catch(next));
    assert.ok(router);

    const server = http.createServer(testApp);
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const { port } = server.address();

    try {
      // 1. Initial GET computes & caches profile (legacy reports hydrated automatically)
      const r1 = await fetch(`http://127.0.0.1:${port}/profile?username=TargetPlayer`, {
        headers: { 'x-test-owner': 'owner-A' }
      });
      const d1 = await r1.json();
      assert.equal(r1.status, 200);
      assert.equal(d1.cached, false);
      assert.equal(d1.profile.status, 'full_ml');
      assert.equal(d1.profile.analyzedGameCount, 6);

      // 2. Second GET hits cache
      const r2 = await fetch(`http://127.0.0.1:${port}/profile?username=TargetPlayer`, {
        headers: { 'x-test-owner': 'owner-A' }
      });
      const d2 = await r2.json();
      assert.equal(d2.cached, true);
      assert.equal(d2.profile.latestAnalysisId, d1.profile.latestAnalysisId);

      // 3. Forced refresh (?refresh=true) recomputes
      const r3 = await fetch(`http://127.0.0.1:${port}/profile?username=TargetPlayer&refresh=true`, {
        headers: { 'x-test-owner': 'owner-A' }
      });
      const d3 = await r3.json();
      assert.equal(d3.cached, false);

      // 4. Adding a new game invalidates cache automatically
      const newG = buildSyntheticGame({ id: 'a-new-7', date: '2026-11-20', openingCp: 10, endgameCp: 200, conversionErrors: 1 });
      userAGames.push({ _id: 'a-new-7', createdAt: newG.createdAt, headers: newG.headers, report: { headers: newG.headers, accuracies: newG.accuracies, positions: newG.positions } });
      const r4 = await fetch(`http://127.0.0.1:${port}/profile?username=TargetPlayer`, {
        headers: { 'x-test-owner': 'owner-A' }
      });
      const d4 = await r4.json();
      assert.equal(d4.cached, false);
      assert.equal(d4.profile.analyzedGameCount, 7);
      assert.equal(d4.profile.latestAnalysisId, 'a-new-7');

      // 5. User B is strictly isolated and never sees User A's profile
      const rB = await fetch(`http://127.0.0.1:${port}/profile?username=UserB`, {
        headers: { 'x-test-owner': 'owner-B' }
      });
      const dB = await rB.json();
      assert.equal(dB.profile.status, 'insufficient_data');
      assert.equal(dB.profile.analyzedGameCount, 1);

      // 6. Invalid refresh param returns 400
      const rBad = await fetch(`http://127.0.0.1:${port}/profile?refresh=maybe`, {
        headers: { 'x-test-owner': 'owner-A' }
      });
      assert.equal(rBad.status, 400);
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
  });
});

describe('Phase 3D Increment 3: Frontend Repository Wiring & Offline Fallback', () => {
  it('fetchWeaknessProfile and recomputeWeaknessProfile fall back cleanly when backend is offline and surface real 400 errors', async () => {
    const store = new Map();
    const prevStorage = globalThis.localStorage;
    const prevFetch = globalThis.fetch;

    const localGames = {
      g1: buildSyntheticGame({ id: 'g1', date: '2026-11-01', motifs: ['fork'], missedTactics: 1 }),
      g2: buildSyntheticGame({ id: 'g2', date: '2026-11-02', motifs: ['pin'], missedTactics: 1 }),
      g3: buildSyntheticGame({ id: 'g3', date: '2026-11-03', motifs: ['fork'], missedTactics: 1 })
    };
    store.set('chess_analysis_v2_records', JSON.stringify(localGames));
    store.set('chess_analysis_v2_session', 'mock-token');

    globalThis.localStorage = {
      getItem: (k) => (store.has(k) ? store.get(k) : null),
      setItem: (k, v) => store.set(k, String(v)),
      removeItem: (k) => store.delete(k)
    };

    try {
      // 1. Network failure -> offline local fallback computes descriptive_only cleanly
      globalThis.fetch = async () => { throw new Error('ECONNREFUSED'); };
      const offlineRes = await fetchWeaknessProfile({ username: 'TargetPlayer', woodpeckerCourse });
      assert.equal(offlineRes.localOnly, true);
      assert.equal(offlineRes.profile.status, 'descriptive_only');
      assert.equal(offlineRes.profile.sampleStats.validGamesCount, 3);

      const offlineRecompute = await recomputeWeaknessProfile({ username: 'TargetPlayer', woodpeckerCourse });
      assert.equal(offlineRecompute.localOnly, true);
      assert.equal(offlineRecompute.profile.status, 'descriptive_only');

      // 2. Real 400 validation error -> surfaces AnalysisApiError instead of hiding it
      globalThis.fetch = async () => ({
        ok: false,
        status: 400,
        json: async () => ({ error: 'username must be at most 64 characters.' })
      });
      await assert.rejects(
        () => analyzeLocalWeaknesses({ games: [], username: 'x'.repeat(70) }),
        (err) => err.status === 400 && /64 characters/.test(err.message)
      );
    } finally {
      globalThis.localStorage = prevStorage;
      globalThis.fetch = prevFetch;
    }
  });

  it('deduplicates identical re-analyzed games before gating and computes White/Black opening win rates + trendSeries', () => {
    const withMoves = (game, result = '1-0') => ({
      ...game,
      headers: { ...game.headers, result },
      positions: game.positions.map((p, idx) => idx === 0 ? p : { ...p, uci: `e2e4_${idx}`, san: `m${idx}` })
    });

    // Submit exact same game 3 times under different DB IDs
    const dupBase = withMoves(buildSyntheticGame({ id: 'dup-1', date: '2026-11-01', white: 'TargetPlayer', black: 'OppA' }), '1-0');
    const dup2 = { ...dupBase, id: 'dup-2', updatedAt: '2026-11-02T10:00:00Z' };
    const dup3 = { ...dupBase, id: 'dup-3', updatedAt: '2026-11-03T10:00:00Z' };

    const dedupOnly = analyzePlayerWeaknesses([dupBase, dup2, dup3], {
      playerContext: { username: 'TargetPlayer' },
      woodpeckerCourse
    });
    assert.equal(dedupOnly.status, 'insufficient_data');
    assert.equal(dedupOnly.sampleStats.validGamesCount, 1);
    assert.equal(dedupOnly.sampleStats.duplicateGamesSkipped, 2);

    // Distinct White & Black games with 1-0, 0-1, 1/2-1/2, and * (unfinished)
    const w1 = withMoves(buildSyntheticGame({ id: 'w1', date: '2026-11-01', white: 'TargetPlayer', black: 'Opp1' }), '1-0');
    const w2 = withMoves(buildSyntheticGame({ id: 'w2', date: '2026-11-02', white: 'TargetPlayer', black: 'Opp2' }), '1/2-1/2');
    const w3 = withMoves(buildSyntheticGame({ id: 'w3', date: '2026-11-03', white: 'TargetPlayer', black: 'Opp3' }), '*');
    const b1 = withMoves(buildSyntheticGame({ id: 'b1', date: '2026-11-04', white: 'Opp4', black: 'TargetPlayer' }), '0-1');
    const b2 = withMoves(buildSyntheticGame({ id: 'b2', date: '2026-11-05', white: 'Opp5', black: 'TargetPlayer' }), '1-0');

    // Make b1/b2 use Sicilian Defense
    b1.opening = { eco: 'B20', name: 'Sicilian Defense' };
    b1.comprehensive.opening = { eco: 'B20', name: 'Sicilian Defense' };
    b2.opening = { eco: 'B20', name: 'Sicilian Defense' };
    b2.comprehensive.opening = { eco: 'B20', name: 'Sicilian Defense' };

    const res = analyzePlayerWeaknesses([w1, w2, w3, b1, b2], {
      playerContext: { username: 'TargetPlayer' },
      woodpeckerCourse
    });

    assert.equal(res.sampleStats.validGamesCount, 5);
    assert.equal(res.descriptive.trendSeries.length, 5);

    const whiteItalian = res.descriptive.openingBreakdownBySide.white.find((o) => o.eco === 'C50');
    assert.ok(whiteItalian);
    assert.equal(whiteItalian.games, 3);
    assert.equal(whiteItalian.wins, 1);
    assert.equal(whiteItalian.draws, 1);
    assert.equal(whiteItalian.losses, 0);
    assert.equal(whiteItalian.decidedGames, 2); // '*' excluded
    assert.equal(whiteItalian.winRate, 50);

    const blackSicilian = res.descriptive.openingBreakdownBySide.black.find((o) => o.eco === 'B20');
    assert.ok(blackSicilian);
    assert.equal(blackSicilian.games, 2);
    assert.equal(blackSicilian.wins, 1);
    assert.equal(blackSicilian.losses, 1);
    assert.equal(blackSicilian.decidedGames, 2);
    assert.equal(blackSicilian.winRate, 50);
  });

  it('invalidates stale schemaVersion 6 cached PlayerProfile and recomputes schemaVersion 7', async () => {
    const g1 = buildSyntheticGame({ id: 'sv-1', date: '2026-11-01', white: 'TargetPlayer', black: 'Opp1' });
    const g2 = buildSyntheticGame({ id: 'sv-2', date: '2026-11-02', white: 'TargetPlayer', black: 'Opp2' });
    const g3 = buildSyntheticGame({ id: 'sv-3', date: '2026-11-03', white: 'TargetPlayer', black: 'Opp3' });
    const docs = [g1, g2, g3].map((g) => ({
      _id: g.id,
      createdAt: g.createdAt,
      headers: { ...g.headers, result: '1-0' },
      report: { headers: { ...g.headers, result: '1-0' }, accuracies: g.accuracies, positions: g.positions, opening: g.opening }
    }));

    const profileStore = new Map();
    // Seed a stale schemaVersion: 6 cached profile
    profileStore.set('owner-stale', {
      sessionId: 'owner-stale',
      schemaVersion: 6,
      usernameKey: 'targetplayer',
      status: 'descriptive_only',
      analyzedGameCount: 3,
      latestAnalysisId: 'sv-3',
      descriptive: {
        overallAccuracy: 84,
        averageGameRating: 1650,
        openingBreakdown: [{ eco: 'C50', name: 'Italian Game', games: 3, avgAccuracy: 84 }],
        openingBreakdownBySide: { white: [], black: [] },
        trendSeries: [{ index: 1, overallAccuracy: 84 }],
        analytics: { overview: {}, blunders: {}, tactics: {}, conversion: {}, clock: {}, openings: {} }
      }
    });

    const AnalysisModel = {
      find() {
        const chain = {
          sort() { return chain; },
          limit() { return chain; },
          select() { return chain; },
          lean() { return Promise.resolve([...docs].reverse()); }
        };
        return chain;
      }
    };
    const PlayerProfileModel = {
      findOne({ sessionId }) {
        return { lean: () => Promise.resolve(profileStore.get(sessionId) || null) };
      },
      findOneAndUpdate({ sessionId }, { $set }) {
        const saved = { ...$set, updatedAt: new Date().toISOString() };
        profileStore.set(sessionId, saved);
        return Promise.resolve({ ...saved });
      }
    };

    const handlers = createWeaknessHandlers({ AnalysisModel, PlayerProfileModel });
    let jsonPayload = null;
    await handlers.getWeaknessProfile(
      { ownerId: 'owner-stale', query: { username: 'TargetPlayer' } },
      { json: (p) => { jsonPayload = p; }, status() { return this; } }
    );

    assert.equal(jsonPayload.cached, false, 'Stale schemaVersion 6 profile must trigger recomputation');
    assert.equal(jsonPayload.profile.schemaVersion, 7);
    assert.ok(jsonPayload.profile.descriptive.analytics);
    assert.equal(jsonPayload.profile.descriptive.analytics.clock.hasClockData, false);
    assert.equal(jsonPayload.profile.descriptive.analytics.clock.avgOpeningSecondsPerMove, null);
    assert.equal(jsonPayload.profile.descriptive.openingBreakdownBySide.white[0].winRate, 100);
  });

  it('computes player-perspective conversion buckets, endgameEntry isolation, [%clk] think-time math, and bounded snapshots', () => {
    // Build 3 games where Hero plays Black and White, with [%clk] + TimeControl 180+2,
    // repeated blunders/tactics to test caps (worstMoves<=8, collection<=12, thrownPositions<=8)
    const makeRichGame = (id, side, { withClock = false, whiteCpPeak = 0, exitWhiteCp = 0, result = '1-0', hasEndgame = false } = {}) => {
      const heroIsWhite = side === 'white';
      const positions = [{ ply: 0, fen: 'start', score: 0 }];
      for (let ply = 1; ply <= 20; ply++) {
        const isWhite = ply % 2 === 1;
        const isHero = isWhite === heroIsWhite;
        const moveNumber = Math.ceil(ply / 2);
        const isBlunder = isHero && ply >= 11;
        // White-normalized score:
        let score = 0;
        if (ply === 4) score = exitWhiteCp;
        else if (ply === 6) score = whiteCpPeak;
        else if (ply === 12) score = heroIsWhite ? -200 : 200; // thrown if peak >= 200

        positions.push({
          ply,
          moveNumber,
          isWhite,
          san: isWhite ? 'Nf3' : 'Nc6',
          uci: isWhite ? 'g1f3' : 'b8c6',
          fen: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
          score,
          scoreBefore: ply === 12 ? (heroIsWhite ? 350 : -350) : 0,
          scoreAfter: score,
          accuracy: isBlunder ? 20 : 92,
          cpLoss: isBlunder ? (200 + ply * 10) : 5,
          classification: isBlunder ? 'blunder' : 'best',
          isBook: ply <= 2,
          missedTactic: isBlunder,
          motifs: isBlunder ? ['fork'] : (isHero && ply === 8 ? ['pin'] : []),
          motifDetails: isBlunder
            ? [{ type: 'fork', attacker: 'd5', targets: ['c7', 'e7'] }]
            : (isHero && ply === 8 ? [{ type: 'pin', attacker: 'b5', targets: ['c6', 'e8'] }] : []),
          bestMove: { san: 'e4', uci: 'e2e4' },
          clock: withClock
            ? { secondsRemaining: Math.max(5, 180 - ply * 6), raw: '0:02:50' }
            : null
        });
      }

      return {
        id,
        createdAt: '2026-12-01T10:00:00.000Z',
        headers: {
          white: heroIsWhite ? 'Hero' : 'Opp',
          black: heroIsWhite ? 'Opp' : 'Hero',
          result,
          timeControl: withClock ? '180+2' : '',
          date: '2026.12.01'
        },
        report: {
          headers: {
            white: heroIsWhite ? 'Hero' : 'Opp',
            black: heroIsWhite ? 'Opp' : 'Hero',
            result,
            timeControl: withClock ? '180+2' : '',
            date: '2026.12.01'
          },
          accuracies: { white: 80, black: 80 },
          opening: { eco: 'C50', name: 'Italian Game' },
          comprehensive: {
            phases: {
              boundaries: { openingEndPly: 4, endgameStartPly: hasEndgame ? 16 : null },
              endgame: { present: hasEndgame }
            }
          },
          positions
        }
      };
    };

    // Game 1: Hero plays Black, White-normalized exitWhiteCp = -120 -> Hero (Black) is +120 (better!)
    // whiteCpPeak = -600 -> Hero (Black) had +600 advantage (counts in +3 and +5!)
    const g1 = makeRichGame('r-1', 'black', { withClock: true, whiteCpPeak: -600, exitWhiteCp: -120, result: '0-1', hasEndgame: false });
    // Game 2: Hero plays Black, White-normalized exitWhiteCp = +150 -> Hero (Black) is -150 (worse)
    const g2 = makeRichGame('r-2', 'black', { withClock: true, whiteCpPeak: -350, exitWhiteCp: 150, result: '1-0', hasEndgame: true });
    // Game 3: Hero plays White, exitWhiteCp = +100 -> Hero (White) is +100 (better), peak = +850 (+3/+5/+8)
    const g3 = makeRichGame('r-3', 'white', { withClock: false, whiteCpPeak: 850, exitWhiteCp: 100, result: '1-0', hasEndgame: false });

    const res = analyzePlayerWeaknesses([g1, g2, g3], {
      playerContext: { username: 'Hero' }
    });

    const a = res.descriptive.analytics;
    assert.ok(a);
    // Perspective flipping checks:
    assert.equal(a.openings.exitEvalBreakdown.better, 2); // g1 (Black +120) and g3 (White +100)
    assert.equal(a.openings.exitEvalBreakdown.worse, 1);  // g2 (Black -150)
    assert.equal(a.conversion.advantageBuckets.plus3.games, 3);
    assert.equal(a.conversion.advantageBuckets.plus5.games, 2);
    assert.equal(a.conversion.advantageBuckets.plus8.games, 1);

    // Endgame entry strictly on games with endgame.present === true (only g2!)
    const totalEndgameEntries = a.conversion.endgameEntry.better + a.conversion.endgameEntry.equal + a.conversion.endgameEntry.worse;
    assert.equal(totalEndgameEntries, 1);

    // Clock math: 2 games had [%clk], increment +2s added and clamped >= 0
    assert.equal(a.clock.hasClockData, true);
    assert.equal(a.clock.gamesWithClockCount, 2);
    assert.equal(a.clock.avgOpeningSecondsPerMove > 0, true);
    assert.equal(a.clock.thinkTimeCurve.length <= 40, true);

    // Snapshot array caps
    assert.equal(a.blunders.worstMoves.length, 8);
    assert.equal(a.tactics.collection.length <= 12, true);
    assert.equal(a.conversion.thrownPositions.length <= 8, true);
  });

  it('extracts real tactical motifs and Tactics Collection from analyzePgnGame() + buildComprehensiveReport() output', async () => {
    const mkMockPool = () => ({
      size: 1,
      async analyze(fen) {
        const chess = new Chess(fen);
        const legal = chess.moves({ verbose: true });
        const best = legal[0];
        const uci = best ? `${best.from}${best.to}${best.promotion || ''}` : null;
        return {
          source: 'mock',
          engineVersion: 'MockEngine',
          depth: 12,
          nodes: 100,
          whiteCp: 25,
          mate: null,
          bestMoveUci: uci,
          lines: uci ? [{ rank: 1, depth: 12, nodes: 100, whiteCp: 25, mate: null, bestMoveUci: uci, pv: [uci] }] : []
        };
      },
      close() {}
    });

    // Real PGNs with Pin (3. Bb5 Nc6 / 4... Nf6 / Bg5) and Knight Fork (Nxc7+)
    const pgnPinAndFork1 = [
      '[White "RealPlayer"]',
      '[Black "OppOne"]',
      '[Date "2026.12.01"]',
      '[Result "1-0"]',
      '',
      '1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 4. Ba4 d6 5. d4 b5 6. Bb3 Bg4 7. Nc3 Nxd4 8. Nxe5 Bxd1 9. Bxf7+ Ke7 10. Nd5# 1-0'
    ].join('\n');
    const pgnPinAndFork2 = [
      '[White "RealPlayer"]',
      '[Black "OppTwo"]',
      '[Date "2026.12.02"]',
      '[Result "1-0"]',
      '',
      '1. e4 e5 2. Nf3 Nc6 3. Bc4 Bc5 4. Nc3 Nf6 5. d3 d6 6. Bg5 h6 7. Bh4 g5 8. Bg3 Bg4 9. h3 Bxf3 10. Qxf3 1-0'
    ].join('\n');
    const pgnPinAndFork3 = [
      '[White "OppThree"]',
      '[Black "RealPlayer"]',
      '[Date "2026.12.03"]',
      '[Result "0-1"]',
      '',
      '1. d4 d5 2. c4 e6 3. Nc3 Nf6 4. Bg5 Bb4 5. e3 h6 6. Bh4 g5 7. Bg3 Ne4 8. Qc2 Nxc3 9. bxc3 Ba5 0-1'
    ].join('\n');

    const reports = [];
    for (const [idx, pgn] of [pgnPinAndFork1, pgnPinAndFork2, pgnPinAndFork3].entries()) {
      const r = await analyzePgnGame(pgn, null, {
        depth: 12,
        deepDepth: 12,
        multiPv: 1,
        adaptiveDeepening: false,
        skipBookSearch: true,
        enginePool: mkMockPool()
      });
      const comp = buildComprehensiveReport(r);
      reports.push({
        id: `real-tac-${idx + 1}`,
        createdAt: `2026-12-0${idx + 1}T10:00:00.000Z`,
        headers: r.headers,
        report: { ...r, comprehensive: comp }
      });
    }

    const res = analyzePlayerWeaknesses(reports, {
      playerContext: { username: 'RealPlayer' }
    });

    const tactics = res.descriptive?.analytics?.tactics;
    assert.ok(tactics, 'descriptive.analytics.tactics must be populated');
    assert.equal(tactics.foundCount > 0, true, `Expected foundCount > 0, got ${tactics.foundCount}`);
    assert.equal(tactics.byMotif.pin.found > 0, true, 'Expected real pin motifs from buildComprehensiveReport()');
    assert.equal(tactics.collection.length > 0, true, 'Expected Tactics Collection mini-boards to be populated');
    assert.ok(tactics.collection[0].fen);
    assert.ok(tactics.collection[0].gameId);
    assert.equal(Number.isInteger(tactics.collection[0].ply), true);
    assert.equal(Array.isArray(tactics.collection[0].motifDetails), true);
  });

  it('lazily re-filters legacy games lacking tacticalFilterVersion: 2 without Stockfish', () => {
    const unsoundBefore = new Chess('4k3/2q1r3/2p5/8/5N2/8/8/6K1 w - - 0 1');
    const unsoundAfter = new Chess(unsoundBefore.fen());
    unsoundAfter.move('Nd5');

    const makeLegacyGame = (id, day) => ({
      id,
      createdAt: `2026-12-0${day}T10:00:00.000Z`,
      headers: { white: 'LegacyPlayer', black: 'Opp', result: '0-1', date: `2026.12.0${day}` },
      report: {
        headers: { white: 'LegacyPlayer', black: 'Opp', result: '0-1', date: `2026.12.0${day}` },
        accuracies: { white: 60, black: 90 },
        comprehensive: {
          // Lacks tacticalFilterVersion: 2 and contains an old false-positive fork
          tacticalSummary: {
            motifsPlayed: [{ ply: 1, moveNumber: 1, side: 'white', san: 'Nd5', motifs: ['fork'], motifDetails: [] }],
            motifsMissed: []
          }
        },
        positions: [
          { ply: 0, fen: unsoundBefore.fen(), score: 0 },
          {
            ply: 1,
            moveNumber: 1,
            isWhite: true,
            san: 'Nd5',
            uci: 'f4d5',
            fen: unsoundAfter.fen(),
            isBook: false,
            cpLoss: 320,
            classification: 'blunder',
            accuracy: 10
          }
        ]
      }
    });

    const res = analyzePlayerWeaknesses(
      [makeLegacyGame('leg-1', 1), makeLegacyGame('leg-2', 2), makeLegacyGame('leg-3', 3)],
      { playerContext: { username: 'LegacyPlayer' } }
    );

    // Lazy re-filtering should reject the unsound knight-captured-by-pawn fork
    assert.equal(res.descriptive.analytics.tactics.foundCount, 0);
    assert.equal(res.descriptive.analytics.tactics.byMotif.fork.found, 0);
  });

  it('generates a valid multi-section PDF binary for the full Insights report with radar chart, mini-boards, links, and human-friendly labels', () => {
    const g1 = buildSyntheticGame({ id: 'pdf-1', date: '2026-12-01', white: 'PdfHero', black: 'Opp1' });
    const g2 = buildSyntheticGame({ id: 'pdf-2', date: '2026-12-02', white: 'PdfHero', black: 'Opp2' });
    const g3 = buildSyntheticGame({ id: 'pdf-3', date: '2026-12-03', white: 'Opp3', black: 'PdfHero' });
    const profile = analyzePlayerWeaknesses([g1, g2, g3], {
      playerContext: { username: 'PdfHero' },
      woodpeckerCourse
    });

    const bytes = buildInsightsPdfBytes({
      profile,
      username: 'PdfHero',
      appOrigin: 'https://chesswizards.app'
    });
    const pdfText = new TextDecoder().decode(bytes);
    assert.equal(pdfText.startsWith('%PDF-1.4\n'), true);
    assert.equal(pdfText.includes('%%EOF'), true);
    assert.equal(pdfText.includes('Chess Wizards - Player Insights & Coaching Report'), true);
    assert.equal(pdfText.includes('Analysis Confidence:'), true);
    assert.equal(pdfText.includes('full_ml'), false, 'Should hide raw ML status jargon');
    assert.equal(pdfText.includes('Skill Profile'), true, 'Should include 5-axis radar chart');
    assert.equal(pdfText.includes('<5g*'), true, 'Should flag small sample openings (< 5 games)');
    assert.equal(pdfText.includes('/Subtype /Link'), true, 'Should emit clickable PDF link annotations');
    assert.equal(pdfText.includes('https://chesswizards.app/woodpecker'), true);
  });

  it('aggregates Endgame Type Breakdown by material category in descriptive.analytics.conversion.endgameByType', () => {
    const mkEndgameGame = (id, day, egType, accuracy, result) => ({
      id,
      createdAt: `2026-12-0${day}T10:00:00.000Z`,
      headers: { white: 'EgHero', black: `Opp${day}`, result, date: `2026.12.0${day}` },
      report: {
        headers: { white: 'EgHero', black: `Opp${day}`, result, date: `2026.12.0${day}` },
        accuracies: { white: accuracy, black: 70 },
        comprehensive: {
          phases: {
            boundaries: { openingEndPly: 2, endgameStartPly: 3 },
            endgame: { present: true, endgameType: egType }
          }
        },
        positions: [
          { ply: 0, fen: 'start', score: 0 },
          { ply: 1, moveNumber: 1, isWhite: true, san: 'e4', uci: 'e2e4', fen: 'f1', score: 20, accuracy: 95, cpLoss: 5, classification: 'best', isBook: true },
          { ply: 2, moveNumber: 1, isWhite: false, san: 'e5', uci: 'e7e5', fen: 'f2', score: 20, accuracy: 95, cpLoss: 5, classification: 'best', isBook: true },
          { ply: 3, moveNumber: 2, isWhite: true, san: 'Re1', uci: 'a1e1', fen: '4k3/8/8/8/8/8/8/R3K3 w - - 0 1', score: 150, accuracy, cpLoss: 10, classification: 'best', isBook: false }
        ]
      }
    });

    const res = analyzePlayerWeaknesses(
      [
        mkEndgameGame('eg-1', 1, 'Rook Endgame', 92, '1-0'),
        mkEndgameGame('eg-2', 2, 'Rook Endgame', 84, '1/2-1/2'),
        mkEndgameGame('eg-3', 3, 'Pawn Endgame', 78, '0-1')
      ],
      { playerContext: { username: 'EgHero' } }
    );

    const byType = res.descriptive?.analytics?.conversion?.endgameByType || [];
    assert.equal(byType.length, 2);
    const rook = byType.find((e) => e.type === 'Rook Endgame');
    const pawn = byType.find((e) => e.type === 'Pawn Endgame');
    assert.ok(rook);
    assert.equal(rook.games, 2);
    assert.equal(rook.wins, 1);
    assert.equal(rook.draws, 1);
    assert.equal(rook.winRate, 50);
    assert.equal(rook.avgAccuracy, 88);
    assert.ok(pawn);
    assert.equal(pawn.games, 1);
    assert.equal(pawn.losses, 1);
    assert.equal(pawn.avgAccuracy, 78);
  });
});
