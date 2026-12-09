/**
 * Phase 3D: Personalized Player Weakness Detection (Pure JS ML Engine)
 *
 * Operates strictly on existing Stockfish + Phase 3B analysis reports without
 * adding external dependencies or extra Stockfish searches.
 */

import { Chess } from 'chess.js';
import { estimateGameRating } from './gameAnalysisEngine.js';
import { analyzeTacticalMotifs, TACTICAL_FILTER_VERSION } from './tacticalMotifService.js';
import { analyzeGamePhases } from './phaseAnalysisService.js';
import { getPuzzleCategoryId } from '../data/puzzleTaxonomy.js';

export const FEATURE_NAMES = Object.freeze([
  'openingCpLossMean',
  'middlegameCpLossMean',
  'endgameCpLossMean',
  'blunderRate',
  'missedTacticRate',
  'tacticalBlindnessShare',
  'lateCollapseRatio',
  'conversionErrorRate'
]);

export const MIN_GAMES_DESCRIPTIVE = 3;
export const MIN_GAMES_FULL_ML = 5;
export const MIN_NON_BOOK_PLIES_FULL_ML = 40;
export const MIN_SILHOUETTE_THRESHOLD = 0.15;
export const CENTROID_Z_THRESHOLD = 0.75;

const MOTIF_TO_WOODPECKER_THEME = Object.freeze({
  fork: 'fork',
  pin: 'pin',
  skewer: 'skewer',
  discovered_attack: 'discoveredAttack',
  discovered_check: 'discoveredAttack',
  hanging_piece: 'hangingPiece',
  mate_threat: 'mate',
  missed_mate: 'mate',
  back_rank: 'backRankMate',
  sacrifice: 'sacrifice'
});

const DIMENSION_META = Object.freeze({
  openingCpLossMean: {
    label: 'Opening Preparation & Theory Gaps',
    weaknessKey: 'opening',
    themes: ['opening', 'development'],
    summary: 'Elevated centipawn loss in the opening phase.'
  },
  middlegameCpLossMean: {
    label: 'Middlegame Calculation & Planning',
    weaknessKey: 'middlegame',
    themes: ['middlegame', 'advantage'],
    summary: 'Frequent inaccuracies during complex middlegame play.'
  },
  endgameCpLossMean: {
    label: 'Endgame Technique Breakdown',
    weaknessKey: 'endgame',
    themes: ['endgame', 'rookEndgame', 'pawnEndgame'],
    summary: 'High centipawn loss in endgame conversions and defenses.'
  },
  blunderRate: {
    label: 'High Blunder Frequency',
    weaknessKey: 'blunders',
    themes: ['short', 'hangingPiece', 'mate'],
    summary: 'Elevated rate of game-deciding blunders per non-book move.'
  },
  missedTacticRate: {
    label: 'Missed Tactical Opportunities',
    weaknessKey: 'missed_tactics',
    themes: ['fork', 'pin', 'skewer', 'discoveredAttack'],
    summary: 'Recurring missed tactical shots and forcing continuations.'
  },
  tacticalBlindnessShare: {
    label: 'Tactical Oversight in Errors',
    weaknessKey: 'tactical_blindness',
    themes: ['fork', 'pin', 'discoveredAttack', 'hangingPiece'],
    summary: 'A large share of errors stem from concrete tactical motifs.'
  },
  lateCollapseRatio: {
    label: 'Late-Game Collapse & Fatigue',
    weaknessKey: 'late_collapse',
    themes: ['endgame', 'defensiveMove', 'mateIn2'],
    summary: 'Move quality degrades sharply in the second half of games.'
  },
  conversionErrorRate: {
    label: 'Winning-Position Conversion Drops',
    weaknessKey: 'conversion',
    themes: ['crushing', 'advantage', 'mate'],
    summary: 'Mistakes committed while holding a clear >= +1.50 advantage.'
  }
});

function mulberry32(seed = 1337) {
  let a = (Number(seed) || 1337) >>> 0;
  return function nextRandom() {
    a |= 0;
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function safeDiv(num, den, fallback = 0) {
  if (!Number.isFinite(num) || !Number.isFinite(den) || den === 0) return fallback;
  const res = num / den;
  return Number.isFinite(res) ? res : fallback;
}

function clamp(val, min, max) {
  if (!Number.isFinite(val)) return min;
  return Math.max(min, Math.min(max, val));
}

function mean(values) {
  const valid = values.filter((v) => typeof v === 'number' && Number.isFinite(v));
  if (valid.length === 0) return null;
  return valid.reduce((sum, v) => sum + v, 0) / valid.length;
}

/**
 * Explicitly resolves which side ('white' | 'black') the target player played.
 * Returns null if ambiguous so opponent moves never pollute player metrics.
 */
export function resolvePlayerSide(game, playerContext = {}) {
  if (!game || typeof game !== 'object') return null;

  const explicit = String(game.playerSide || game.playerColor || '').trim().toLowerCase();
  if (explicit === 'white' || explicit === 'w') return 'white';
  if (explicit === 'black' || explicit === 'b') return 'black';

  const headers = game.headers || game.report?.headers || {};
  const whiteName = String(headers.white || headers.White || game.white || '').trim().toLowerCase();
  const blackName = String(headers.black || headers.Black || game.black || '').trim().toLowerCase();

  const candidateNames = [
    playerContext.username,
    playerContext.chessComUsername,
    ...(Array.isArray(playerContext.usernames) ? playerContext.usernames : [])
  ]
    .map((s) => String(s || '').trim().toLowerCase())
    .filter(Boolean);

  if (candidateNames.length === 0) return null;

  const matchesWhite = Boolean(whiteName) && candidateNames.some((c) => whiteName === c || whiteName.includes(c));
  const matchesBlack = Boolean(blackName) && candidateNames.some((c) => blackName === c || blackName.includes(c));

  if (matchesWhite && !matchesBlack) return 'white';
  if (matchesBlack && !matchesWhite) return 'black';
  return null;
}

function resolveMovePhase(pos, boundaries) {
  if (pos.phase && ['opening', 'middlegame', 'endgame'].includes(pos.phase)) {
    return pos.phase;
  }
  const ply = Number(pos.ply) || 0;
  const openingEnd = boundaries?.openingEndPly ?? 16;
  const endgameStart = boundaries?.endgameStartPly ?? null;
  if (endgameStart != null && ply >= endgameStart) return 'endgame';
  if (ply <= openingEnd || pos.isBook) return 'opening';
  return 'middlegame';
}

/**
 * Computes a deterministic canonical fingerprint for deduplicating games
 * across /insights and batch import.
 */
export function computeCanonicalFingerprint({
  pgn = '',
  positions = null,
  headers = null,
  rawResult = '',
  game = null
} = {}) {
  let resolvedHeaders = headers || game?.headers || {};
  let moveSeq = '';

  if (Array.isArray(positions) && positions.length > 1) {
    moveSeq = positions
      .slice(1)
      .map((p) => p?.uci || p?.san || '')
      .filter(Boolean)
      .join(' ');
  } else if (typeof pgn === 'string' && pgn.trim()) {
    try {
      const chess = new Chess();
      chess.loadPgn(pgn);
      resolvedHeaders = { ...chess.header(), ...resolvedHeaders };
      moveSeq = chess
        .history({ verbose: true })
        .map((m) => `${m.from}${m.to}${m.promotion || ''}`)
        .filter(Boolean)
        .join(' ');
    } catch {
      moveSeq = '';
    }
  }

  const whiteName = String(resolvedHeaders.white || resolvedHeaders.White || game?.white || '').trim().toLowerCase();
  const blackName = String(resolvedHeaders.black || resolvedHeaders.Black || game?.black || '').trim().toLowerCase();
  const gameDate = String(resolvedHeaders.date || resolvedHeaders.Date || resolvedHeaders.utcDate || resolvedHeaders.UTCDate || '').trim().toLowerCase();
  const resultStr = String(rawResult || resolvedHeaders.result || resolvedHeaders.Result || game?.result || '').trim();

  if (moveSeq) {
    return `${whiteName}|${blackName}|${gameDate}|${resultStr}|${moveSeq}`;
  }
  return String(game?.id || game?._id || resolvedHeaders.link || resolvedHeaders.Link || Math.random());
}

/**
 * Extracts a safe 8-dimensional feature vector for one analyzed game,
 * strictly isolating the player's own moves.
 */
export function extractGameFeatureVector(game, playerSide) {
  const report = game?.report || game;
  const positions = Array.isArray(report?.positions) ? report.positions : [];
  if (positions.length <= 1 || (playerSide !== 'white' && playerSide !== 'black')) {
    return null;
  }

  const isPlayerWhite = playerSide === 'white';
  const moverSign = isPlayerWhite ? 1 : -1;
  const toPlayerCp = (whiteCp, mateVal = null) => {
    if (mateVal != null && Number.isFinite(Number(mateVal)) && Number(mateVal) !== 0) {
      return Number(mateVal) * moverSign > 0 ? 10000 : -10000;
    }
    const n = Number(whiteCp);
    return Number.isFinite(n) ? n * moverSign : null;
  };
  const parseTimeControl = (tcRaw) => {
    const raw = String(tcRaw || '').trim();
    if (!raw || raw.includes('/')) return { baseSeconds: null, incrementSeconds: 0 };
    const [baseStr, incStr] = raw.split('+');
    const base = Number(baseStr);
    const inc = Number(incStr);
    return {
      baseSeconds: Number.isFinite(base) && base > 0 ? base : null,
      incrementSeconds: Number.isFinite(inc) && inc >= 0 ? inc : 0
    };
  };
  const comprehensive = report?.comprehensive || null;
  const boundaries = comprehensive?.phases?.boundaries || null;

  const playerMoves = positions.filter((p) => p && p.ply > 0 && Boolean(p.isWhite) === isPlayerWhite);
  if (playerMoves.length === 0) return null;

  const nonBookMoves = playerMoves.filter((p) => !p.isBook && p.classification !== 'book');

  const openingMoves = [];
  const middlegameMoves = [];
  const endgameMoves = [];

  for (const m of playerMoves) {
    const phase = resolveMovePhase(m, boundaries);
    if (phase === 'opening') openingMoves.push(m);
    else if (phase === 'endgame') endgameMoves.push(m);
    else middlegameMoves.push(m);
  }

  const cpLossOf = (m) => {
    const raw = Number(m.cpLoss ?? m.cpLossRaw ?? 0);
    return Number.isFinite(raw) ? Math.max(0, raw) : 0;
  };

  // Phase CP losses: missing endgame stays null (NEVER imputed as 0)
  const openingNonBook = openingMoves.filter((m) => !m.isBook && m.classification !== 'book');
  const openingCpLossMean = openingMoves.length > 0
    ? mean((openingNonBook.length > 0 ? openingNonBook : openingMoves).map(cpLossOf))
    : null;
  const middlegameCpLossMean = middlegameMoves.length > 0
    ? mean(middlegameMoves.map(cpLossOf))
    : null;
  const endgameCpLossMean = endgameMoves.length > 0
    ? mean(endgameMoves.map(cpLossOf))
    : null;

  // Blunder & error rates
  const blunders = nonBookMoves.filter((m) => m.classification === 'blunder').length;
  const errors = nonBookMoves.filter((m) =>
    ['inaccuracy', 'mistake', 'miss', 'blunder'].includes(m.classification)
  );
  const blunderRate = clamp(safeDiv(blunders, nonBookMoves.length, 0), 0, 1);

  // Player-side tactical motifs from Phase 3B comprehensive report or per-ply flags
  const motifCounts = {};
  const addMotif = (raw) => {
    const key = String(raw || '').trim().toLowerCase();
    if (!key) return;
    motifCounts[key] = (motifCounts[key] || 0) + 1;
  };

  const matchesPlayerSide = (ev) => {
    const raw = String(ev?.side || '').trim().toLowerCase();
    if (raw === 'white' || raw === 'w') return playerSide === 'white';
    if (raw === 'black' || raw === 'b') return playerSide === 'black';
    if (ev?.ply != null) return (Number(ev.ply) % 2 === 1) === isPlayerWhite;
    return false;
  };

  const criticalMoments = Array.isArray(comprehensive?.criticalMoments)
    ? comprehensive.criticalMoments
    : [];
  const playerCriticalMoments = criticalMoments.filter(matchesPlayerSide);

  let missedTactics = nonBookMoves.filter((m) => m.missedTactic || m.classification === 'miss').length;
  let blundersWithMotif = 0;
  const missedTacticPlySet = new Set();

  for (const cm of playerCriticalMoments) {
    const motifs = Array.isArray(cm.motifs) ? cm.motifs : [];
    if (motifs.length > 0) {
      if (['mistake', 'miss', 'blunder'].includes(cm.classification)) {
        blundersWithMotif++;
        if (cm.ply != null) missedTacticPlySet.add(cm.ply);
      }
      motifs.forEach(addMotif);
    }
  }

  // Lazy pure-JS re-verification for saved games lacking tacticalFilterVersion: 2
  const hasStoredTacticalSummary = Boolean(comprehensive?.tacticalSummary || comprehensive?.tacticalMotifs);
  const needsLazyTacticalRecompute =
    hasStoredTacticalSummary &&
    comprehensive?.tacticalFilterVersion !== TACTICAL_FILTER_VERSION &&
    positions.length > 1;
  const tacSummary = needsLazyTacticalRecompute
    ? analyzeTacticalMotifs(positions)
    : (comprehensive?.tacticalSummary || comprehensive?.tacticalMotifs || null);
  const rawMissedEvents = Array.isArray(tacSummary?.motifsMissed)
    ? tacSummary.motifsMissed
    : (Array.isArray(tacSummary?.missed) ? tacSummary.missed : []);
  const rawPlayedEvents = Array.isArray(tacSummary?.motifsPlayed)
    ? tacSummary.motifsPlayed
    : (Array.isArray(tacSummary?.executed) ? tacSummary.executed : []);

  const playerMissedEvents = rawMissedEvents.filter(matchesPlayerSide);
  const playerPlayedEvents = rawPlayedEvents.filter(matchesPlayerSide);

  if (playerMissedEvents.length > 0) {
    missedTactics = Math.max(missedTactics, playerMissedEvents.length);
    for (const ev of playerMissedEvents) {
      if (ev.ply != null) missedTacticPlySet.add(ev.ply);
      const evMotifs = Array.isArray(ev.motifs) ? ev.motifs : [ev.type || ev.motif];
      evMotifs.forEach(addMotif);
    }
  }

  const executedTactics = playerPlayedEvents.length;

  const tacticalOpportunities = missedTactics + executedTactics;
  const missedTacticRate = clamp(
    tacticalOpportunities > 0 ? safeDiv(missedTactics, tacticalOpportunities, 0) : safeDiv(missedTactics, Math.max(1, nonBookMoves.length), 0),
    0,
    1
  );
  const tacticalBlindnessShare = clamp(
    errors.length > 0 ? safeDiv(blundersWithMotif, errors.length, 0) : 0,
    0,
    1
  );

  // Late-game collapse ratio (smoothed to prevent division-by-zero / Infinity)
  const midIdx = Math.floor(nonBookMoves.length / 2);
  const earlyHalf = nonBookMoves.slice(0, midIdx);
  const lateHalf = nonBookMoves.slice(midIdx);
  const earlyCp = earlyHalf.length > 0 ? (mean(earlyHalf.map(cpLossOf)) ?? 0) : 0;
  const lateCp = lateHalf.length > 0 ? (mean(lateHalf.map(cpLossOf)) ?? 0) : 0;
  const lateCollapseRatio = clamp(safeDiv(lateCp + 10, earlyCp + 10, 1), 0.1, 10);

  // Winning-position conversion error rate (eval before >= +150cp for player)
  const winningPositions = nonBookMoves.filter((m) => {
    const before = Number(m.scoreBefore ?? m.score ?? 0);
    return Number.isFinite(before) && before * moverSign >= 150;
  });
  const conversionErrors = winningPositions.filter((m) =>
    ['mistake', 'miss', 'blunder'].includes(m.classification)
  ).length;
  const conversionErrorRate = clamp(
    winningPositions.length > 0 ? safeDiv(conversionErrors, winningPositions.length, 0) : 0,
    0,
    1
  );

  // Phase accuracies for descriptive & trend reporting
  const accMean = (arr) => {
    const vals = arr.map((m) => Number(m.accuracy)).filter((v) => Number.isFinite(v));
    return vals.length > 0 ? Math.round((vals.reduce((a, b) => a + b, 0) / vals.length) * 10) / 10 : null;
  };

  const overallAccuracy = Number(report?.accuracies?.[playerSide]) || accMean(playerMoves) || 0;
  const oppSide = isPlayerWhite ? 'black' : 'white';
  const playerAcplRaw = report?.acpl?.[playerSide];
  const playerAcpl = Number.isFinite(Number(playerAcplRaw))
    ? Number(playerAcplRaw)
    : (nonBookMoves.length > 0 ? mean(nonBookMoves.map((m) => Math.max(0, Number(m.cpLoss) || 0))) : 50);
  const openingInfo = report?.opening || comprehensive?.opening || null;
  const headers = report?.headers || game?.headers || {};
  const playerEloRaw = Number(isPlayerWhite ? (headers.whiteElo || headers.WhiteElo) : (headers.blackElo || headers.BlackElo));
  const oppEloRaw = Number(isPlayerWhite ? (headers.blackElo || headers.BlackElo) : (headers.whiteElo || headers.WhiteElo));
  const oppAccuracyRaw = Number(report?.accuracies?.[oppSide]);
  const storedEstRating = Number(report?.estimatedRatings?.[playerSide] ?? comprehensive?.estimatedRatings?.[playerSide]);
  const estimatedRating = Number.isFinite(storedEstRating)
    ? Math.round(storedEstRating)
    : estimateGameRating({
        accuracy: overallAccuracy,
        acpl: playerAcpl,
        oppElo: Number.isFinite(oppEloRaw) && oppEloRaw > 200 ? oppEloRaw : null,
        oppAccuracy: Number.isFinite(oppAccuracyRaw) ? oppAccuracyRaw : null
      });
  const rawResult = String(headers.result || headers.Result || game?.result || '').trim();
  let outcome = null;
  if (rawResult === '1-0') outcome = isPlayerWhite ? 'win' : 'loss';
  else if (rawResult === '0-1') outcome = isPlayerWhite ? 'loss' : 'win';
  else if (rawResult === '1/2-1/2' || rawResult === '½-½') outcome = 'draw';

  const oppName = String(
    isPlayerWhite
      ? (headers.black || headers.Black || game?.black || 'Opponent')
      : (headers.white || headers.White || game?.white || 'Opponent')
  ).trim();
  const gameId = game.id || game._id || null;
  const playedAt = game.createdAt || headers.date || headers.Date || headers.utcDate || headers.UTCDate || null;

  // --- Track 3 Extended Per-Game Analytics ---
  const blunderMovesList = nonBookMoves.filter((m) => m.classification === 'blunder');
  const firstMistakeMove = nonBookMoves.find((m) =>
    ['inaccuracy', 'mistake', 'miss', 'blunder'].includes(m.classification)
  );
  const bookDepth = playerMoves.filter((m) => m.isBook || m.classification === 'book').length;
  const openingMovePreview = positions
    .slice(1, 9)
    .map((p, idx) => (idx % 2 === 0 ? `${Math.floor(idx / 2) + 1}.${p.san}` : p.san))
    .join(' ');

  // Opening exit eval (player perspective) at openingEndPly or last opening move
  const openingEndPly = boundaries?.openingEndPly ?? (openingMoves[openingMoves.length - 1]?.ply ?? null);
  const openingExitPos = openingEndPly != null
    ? positions.find((p) => p.ply === openingEndPly) || openingMoves[openingMoves.length - 1]
    : openingMoves[openingMoves.length - 1];
  const openingExitEval = openingExitPos ? toPlayerCp(openingExitPos.score, openingExitPos.mate) : null;

  // Endgame entry eval strictly when endgame.present === true (or boundaries.endgameStartPly reached)
  const endgamePresent = Boolean(
    comprehensive?.phases?.endgame?.present ||
    (boundaries?.endgameStartPly != null && endgameMoves.length > 0)
  );
  let endgameEntryEval = null;
  let endgameType = null;
  if (endgamePresent) {
    const egStartPly = boundaries?.endgameStartPly ?? endgameMoves[0]?.ply;
    const egPos = egStartPly != null ? positions.find((p) => p.ply === egStartPly) : endgameMoves[0];
    if (egPos) {
      endgameEntryEval = toPlayerCp(egPos.score, egPos.mate);
    }
    endgameType = comprehensive?.phases?.endgame?.endgameType || null;
    if (!endgameType && positions.length > 1) {
      try {
        endgameType = analyzeGamePhases(positions)?.endgame?.endgameType || 'Endgame';
      } catch {
        endgameType = 'Endgame';
      }
    }
  }

  // Blunder reasons & worst moves
  const blunderReasons = { hungPiece: 0, missedOrAllowedTactic: 0, missedMate: 0, endgameError: 0, other: 0 };
  const worstMoveCandidates = [];
  for (const m of blunderMovesList) {
    const phase = resolveMovePhase(m, boundaries);
    const hasMateMiss = Boolean(m.mateBefore != null && m.mateBefore * moverSign > 0 && (m.mate == null || m.mate * moverSign <= 0));
    const hasTactic = Boolean(
      m.missedTactic ||
      missedTacticPlySet.has(m.ply) ||
      (Array.isArray(m.motifDetails) && m.motifDetails.length > 0)
    );
    const hasHanging = Array.isArray(m.hangingPieces) && m.hangingPieces.length > 0;
    let reason = 'other';
    if (hasMateMiss) {
      blunderReasons.missedMate++;
      reason = 'missedMate';
    } else if (hasHanging) {
      blunderReasons.hungPiece++;
      reason = 'hungPiece';
    } else if (hasTactic) {
      blunderReasons.missedOrAllowedTactic++;
      reason = 'missedOrAllowedTactic';
    } else if (phase === 'endgame') {
      blunderReasons.endgameError++;
      reason = 'endgameError';
    } else {
      blunderReasons.other++;
    }

    const posIdx = positions.findIndex((p) => p.ply === m.ply);
    const fenBefore = posIdx > 0 ? positions[posIdx - 1]?.fen : m.fen;
    worstMoveCandidates.push({
      gameId,
      ply: m.ply,
      moveNumber: m.moveNumber || Math.ceil(m.ply / 2),
      side: playerSide,
      fen: fenBefore || m.fen,
      san: m.san,
      bestSan: m.bestMove?.san || null,
      bestMoveUci: m.bestMove?.uci || null,
      cpLoss: Math.round(cpLossOf(m)),
      evalBefore: toPlayerCp(m.scoreBefore, m.mateBefore),
      evalAfter: toPlayerCp(m.scoreAfter ?? m.score, m.mate),
      reason,
      opponent: oppName,
      date: playedAt
    });
  }

  // Game quality bucket & conversion stats
  const hadBlunder = blunderMovesList.length > 0;
  const hadSeriousError = nonBookMoves.some((m) => ['mistake', 'miss', 'blunder'].includes(m.classification));
  let gameQualityBucket = 'spotless';
  if (hadBlunder) {
    gameQualityBucket = (blunderMovesList.length === 1 && outcome !== 'win') ? 'thrownByOne' : 'hadBlunder';
  } else if (hadSeriousError) {
    gameQualityBucket = 'clean';
  }

  // Advantage / Disadvantage buckets & thrown positions (player perspective)
  let maxPlayerEval = -Infinity;
  let minPlayerEval = Infinity;
  let peakWinningPos = null;
  let thrownPos = null;
  let mistakesPunished = 0;

  for (let idx = 1; idx < positions.length; idx++) {
    const pos = positions[idx];
    const pEval = toPlayerCp(pos.score, pos.mate);
    if (pEval == null) continue;
    if (pEval > maxPlayerEval) {
      maxPlayerEval = pEval;
      peakWinningPos = pos;
    }
    if (pEval < minPlayerEval) minPlayerEval = pEval;

    if (Boolean(pos.isWhite) === isPlayerWhite) {
      const beforeEval = toPlayerCp(pos.scoreBefore, pos.mateBefore);
      if (beforeEval != null && beforeEval >= 200 && pEval <= 0 && !thrownPos) {
        const fenBefore = positions[idx - 1]?.fen || pos.fen;
        thrownPos = {
          gameId,
          ply: pos.ply,
          moveNumber: pos.moveNumber || Math.ceil(pos.ply / 2),
          side: playerSide,
          fen: fenBefore,
          san: pos.san,
          bestSan: pos.bestMove?.san || null,
          evalBefore: beforeEval,
          evalAfter: pEval,
          outcome,
          opponent: oppName
        };
      }
    } else if (['mistake', 'blunder'].includes(pos.classification) && pEval >= 150) {
      mistakesPunished++;
    }
  }

  // Tactics & Mate-depth conversion
  const normalizeMotifKey = (raw) => {
    const s = String(raw || '').toLowerCase();
    if (s.includes('pin')) return 'pin';
    if (s.includes('fork')) return 'fork';
    if (s.includes('skewer')) return 'skewer';
    if (s.includes('discover')) return 'discoveredAttack';
    if (s.includes('hanging')) return 'hangingPiece';
    if (s.includes('mate')) return 'mateThreat';
    return null;
  };
  const motifPerformance = {
    pin: { found: 0, missed: 0 },
    fork: { found: 0, missed: 0 },
    skewer: { found: 0, missed: 0 },
    discoveredAttack: { found: 0, missed: 0 },
    hangingPiece: { found: 0, missed: 0 },
    mateThreat: { found: 0, missed: 0 }
  };
  const hangingByPiece = {
    P: { captured: 0, missed: 0 },
    N: { captured: 0, missed: 0 },
    B: { captured: 0, missed: 0 },
    R: { captured: 0, missed: 0 },
    Q: { captured: 0, missed: 0 }
  };
  const mateConversion = {
    m1: { found: 0, missed: 0 },
    m2: { found: 0, missed: 0 },
    m3Plus: { found: 0, missed: 0 }
  };
  const tacticSnapshots = [];

  for (let idx = 0; idx < playerMoves.length; idx++) {
    const m = playerMoves[idx];
    // Mate-depth tracking
    if (m.mateBefore != null && Number.isFinite(Number(m.mateBefore))) {
      const signedMate = Number(m.mateBefore) * moverSign;
      if (signedMate > 0) {
        const depthBucket = signedMate === 1 ? 'm1' : signedMate === 2 ? 'm2' : 'm3Plus';
        const maintained = m.mate != null && Number(m.mate) * moverSign > 0;
        if (maintained || m.san?.includes('#')) mateConversion[depthBucket].found++;
        else mateConversion[depthBucket].missed++;
      }
    }

    // Hanging piece tracking
    if (Array.isArray(m.hangingPieces) && m.hangingPieces.length > 0) {
      for (const hp of m.hangingPieces) {
        const pType = String(hp?.piece || hp?.type || '').toUpperCase();
        if (hangingByPiece[pType]) {
          if (['best', 'excellent', 'great', 'brilliant'].includes(m.classification)) {
            hangingByPiece[pType].captured++;
          } else {
            hangingByPiece[pType].missed++;
          }
        }
      }
    }

    // Fallback per-ply motif tracking (for synthetic/legacy fixtures without tacticalSummary)
    if (playerPlayedEvents.length === 0 && playerMissedEvents.length === 0) {
      const details = Array.isArray(m.motifDetails) ? m.motifDetails : [];
      const motifLabels = Array.isArray(m.motifs) ? m.motifs : [];
      const isMissed = Boolean(m.missedTactic || ['mistake', 'miss', 'blunder'].includes(m.classification));
      const isFound = !isMissed && ['brilliant', 'great', 'best', 'excellent'].includes(m.classification);

      if (details.length > 0 || motifLabels.length > 0) {
        const firstKey = normalizeMotifKey(details[0]?.type || motifLabels[0]);
        if (firstKey && motifPerformance[firstKey]) {
          if (isMissed) motifPerformance[firstKey].missed++;
          else if (isFound) motifPerformance[firstKey].found++;
        }
        if ((isMissed || isFound) && tacticSnapshots.length < 6) {
          const posIdx = positions.findIndex((p) => p.ply === m.ply);
          const fenBefore = posIdx > 0 ? positions[posIdx - 1]?.fen : m.fen;
          tacticSnapshots.push({
            kind: isMissed ? 'missed' : 'found',
            motif: firstKey || 'tactic',
            motifDetails: details.slice(0, 2),
            gameId,
            ply: m.ply,
            moveNumber: m.moveNumber || Math.ceil(m.ply / 2),
            side: playerSide,
            fen: fenBefore || m.fen,
            san: m.san,
            bestSan: m.bestMove?.san || null,
            opponent: oppName
          });
        }
      }
    }
  }

  // Primary Phase 3B motif tracking from comprehensive.tacticalSummary (motifsPlayed & motifsMissed)
  const recordTacticEvents = (events, kind) => {
    let addedSnaps = 0;
    for (const ev of events) {
      const details = Array.isArray(ev.motifDetails) ? ev.motifDetails : [];
      const labels = Array.isArray(ev.motifs) && ev.motifs.length > 0
        ? ev.motifs
        : details.map((d) => d?.type).filter(Boolean);
      if (labels.length === 0) continue;

      for (const rawMotif of labels) {
        const mk = normalizeMotifKey(rawMotif);
        if (mk && motifPerformance[mk]) {
          motifPerformance[mk][kind]++;
        }
      }

      if (addedSnaps < 4 && ev.ply != null) {
        const posIdx = positions.findIndex((p) => p.ply === ev.ply);
        const pos = posIdx >= 0 ? positions[posIdx] : null;
        const fenBefore = posIdx > 0 ? positions[posIdx - 1]?.fen : pos?.fen;
        if (fenBefore) {
          const firstKey = normalizeMotifKey(labels[0]) || String(labels[0]);
          tacticSnapshots.push({
            kind,
            motif: firstKey,
            motifDetails: details.slice(0, 2),
            gameId,
            ply: ev.ply,
            moveNumber: ev.moveNumber || Math.ceil(ev.ply / 2),
            side: playerSide,
            fen: fenBefore,
            san: ev.san || pos?.san || '',
            bestSan: ev.bestSan || pos?.bestMove?.san || null,
            opponent: oppName
          });
          addedSnaps++;
        }
      }
    }
  };

  if (playerPlayedEvents.length > 0) recordTacticEvents(playerPlayedEvents, 'found');
  if (playerMissedEvents.length > 0) recordTacticEvents(playerMissedEvents, 'missed');

  // Clock think-time math (strictly from [%clk ...] + TimeControl)
  const { baseSeconds, incrementSeconds } = parseTimeControl(headers.timeControl || headers.TimeControl);
  const timeTroubleThreshold = baseSeconds != null ? Math.min(30, baseSeconds * 0.15) : 30;
  const clockMoves = [];
  let prevClock = null;
  for (const m of playerMoves) {
    const rem = m.clock?.secondsRemaining;
    if (rem != null && Number.isFinite(Number(rem))) {
      const currClock = Number(rem);
      let spent = 0;
      if (prevClock != null) {
        spent = Math.max(0, Math.round((prevClock - currClock + incrementSeconds) * 10) / 10);
      } else if (baseSeconds != null) {
        spent = Math.max(0, Math.round((baseSeconds - currClock + incrementSeconds) * 10) / 10);
      }
      prevClock = currClock;
      const phase = resolveMovePhase(m, boundaries);
      const inTimeTrouble = currClock < timeTroubleThreshold;
      clockMoves.push({
        moveNumber: m.moveNumber || Math.ceil(m.ply / 2),
        phase,
        spentSeconds: spent,
        remainingSeconds: currClock,
        inTimeTrouble,
        isBlunder: m.classification === 'blunder'
      });
    } else {
      prevClock = null;
    }
  }

  const fingerprint = computeCanonicalFingerprint({
    positions,
    headers,
    rawResult,
    game
  });

  const blunderPhases = {
    opening: blunderMovesList.filter((m) => resolveMovePhase(m, boundaries) === 'opening').length,
    middlegame: blunderMovesList.filter((m) => resolveMovePhase(m, boundaries) === 'middlegame').length,
    endgame: blunderMovesList.filter((m) => resolveMovePhase(m, boundaries) === 'endgame').length
  };

  return {
    gameId: game.id || game._id || null,
    fingerprint,
    playerSide,
    outcome,
    playedAt: game.createdAt || headers.date || headers.Date || null,
    updatedAt: game.updatedAt || game.createdAt || null,
    positionCount: positions.length,
    playerElo: Number.isFinite(playerEloRaw) && playerEloRaw > 200 ? playerEloRaw : null,
    estimatedRating,
    nonBookMoveCount: nonBookMoves.length,
    overallAccuracy,
    blunderCount: blunders,
    missedTacticCount: missedTactics,
    motifCounts,
    opening: openingInfo?.name
      ? { eco: openingInfo.eco || null, name: openingInfo.name, accuracy: accMean(openingMoves) }
      : null,
    phaseAccuracies: {
      opening: accMean(openingMoves),
      middlegame: accMean(middlegameMoves),
      endgame: accMean(endgameMoves)
    },
    features: {
      openingCpLossMean,
      middlegameCpLossMean,
      endgameCpLossMean,
      blunderRate,
      missedTacticRate,
      tacticalBlindnessShare,
      lateCollapseRatio,
      conversionErrorRate
    },
    analytics: {
      opponent: oppName,
      firstMistakeMove: firstMistakeMove ? (firstMistakeMove.moveNumber || Math.ceil(firstMistakeMove.ply / 2)) : null,
      bookDepth,
      openingMovePreview,
      openingExitEval,
      endgamePresent,
      endgameEntryEval,
      endgameType,
      blunderReasons,
      blunderPhases,
      worstMoveCandidates,
      gameQualityBucket,
      maxPlayerEval: Number.isFinite(maxPlayerEval) ? maxPlayerEval : null,
      minPlayerEval: Number.isFinite(minPlayerEval) ? minPlayerEval : null,
      thrownPos,
      mistakesPunished,
      motifPerformance,
      hangingByPiece,
      mateConversion,
      tacticSnapshots,
      clockMoves
    }
  };
}

/**
 * Imputes missing dimensions (like absent endgames) with the player's own
 * non-missing mean (never 0) and standardizes via Z-score with zero-variance guard.
 */
export function standardizeFeatureMatrix(extractedGames) {
  const stats = {};
  for (const name of FEATURE_NAMES) {
    const valid = extractedGames
      .map((g) => g.features[name])
      .filter((v) => typeof v === 'number' && Number.isFinite(v));
    const mu = valid.length > 0 ? valid.reduce((a, b) => a + b, 0) / valid.length : 0;
    const variance = valid.length > 1
      ? valid.reduce((sum, v) => sum + (v - mu) ** 2, 0) / valid.length
      : 0;
    const sigma = Math.sqrt(variance);
    stats[name] = { mean: mu, std: sigma, nonMissingCount: valid.length };
  }

  const vectors = extractedGames.map((g) =>
    FEATURE_NAMES.map((name) => {
      const raw = g.features[name];
      const { mean: mu, std: sigma } = stats[name];
      const imputed = (typeof raw === 'number' && Number.isFinite(raw)) ? raw : mu;
      if (!Number.isFinite(sigma) || sigma < 1e-9) return 0;
      const z = (imputed - mu) / sigma;
      return Number.isFinite(z) ? z : 0;
    })
  );

  return { vectors, stats };
}

function euclideanDistance(a, b) {
  let sum = 0;
  for (let i = 0; i < a.length; i++) {
    const d = (a[i] || 0) - (b[i] || 0);
    sum += d * d;
  }
  return Math.sqrt(sum);
}

function computeSilhouetteScore(vectors, assignments, k) {
  const n = vectors.length;
  if (n <= k || k < 2) return -1;

  const clusterMembers = Array.from({ length: k }, () => []);
  for (let i = 0; i < n; i++) {
    clusterMembers[assignments[i]].push(i);
  }
  if (clusterMembers.some((m) => m.length === 0)) return -1;

  let totalScore = 0;
  for (let i = 0; i < n; i++) {
    const ownCluster = assignments[i];
    const ownMembers = clusterMembers[ownCluster];

    // By definition (Rousseeuw 1987), singleton clusters have silhouette 0
    if (ownMembers.length <= 1) {
      continue;
    }

    let sumOwn = 0;
    for (const j of ownMembers) {
      if (i !== j) sumOwn += euclideanDistance(vectors[i], vectors[j]);
    }
    const a = sumOwn / (ownMembers.length - 1);

    let b = Infinity;
    for (let c = 0; c < k; c++) {
      if (c === ownCluster) continue;
      let sumOther = 0;
      for (const j of clusterMembers[c]) {
        sumOther += euclideanDistance(vectors[i], vectors[j]);
      }
      const avgOther = sumOther / clusterMembers[c].length;
      if (avgOther < b) b = avgOther;
    }

    const denom = Math.max(a, b);
    const s = denom > 1e-12 ? (b - a) / denom : 0;
    totalScore += s;
  }

  return totalScore / n;
}

/**
 * Deterministic seeded K-Means++ clustering with empty-cluster recovery.
 */
export function runSeededKMeansPlusPlus(vectors, k, { seed = 1337, maxIterations = 40 } = {}) {
  const n = vectors.length;
  const dims = vectors[0]?.length || 0;
  if (n === 0 || dims === 0 || k < 2 || k > n) return null;

  const rng = mulberry32(seed);
  const centroids = [];

  // 1. K-Means++ initialization
  const firstIdx = Math.floor(rng() * n);
  centroids.push([...vectors[firstIdx]]);

  while (centroids.length < k) {
    const sqDists = vectors.map((v) => {
      let minD = Infinity;
      for (const c of centroids) {
        const d = euclideanDistance(v, c);
        if (d < minD) minD = d;
      }
      return minD * minD;
    });
    const total = sqDists.reduce((a, b) => a + b, 0);
    if (total <= 1e-12) {
      centroids.push([...vectors[centroids.length % n]]);
      continue;
    }
    let threshold = rng() * total;
    let chosen = 0;
    for (let i = 0; i < n; i++) {
      threshold -= sqDists[i];
      if (threshold <= 0) {
        chosen = i;
        break;
      }
    }
    centroids.push([...vectors[chosen]]);
  }

  let assignments = new Array(n).fill(0);

  // 2. Lloyd iterations
  for (let iter = 0; iter < maxIterations; iter++) {
    let changed = false;
    for (let i = 0; i < n; i++) {
      let bestC = 0;
      let bestD = Infinity;
      for (let c = 0; c < k; c++) {
        const d = euclideanDistance(vectors[i], centroids[c]);
        if (d < bestD) {
          bestD = d;
          bestC = c;
        }
      }
      if (assignments[i] !== bestC) {
        assignments[i] = bestC;
        changed = true;
      }
    }

    const sums = Array.from({ length: k }, () => new Array(dims).fill(0));
    const counts = new Array(k).fill(0);
    for (let i = 0; i < n; i++) {
      const c = assignments[i];
      counts[c]++;
      for (let d = 0; d < dims; d++) {
        sums[c][d] += vectors[i][d];
      }
    }

    // Empty-cluster guard: reassign to farthest point from current centroids
    for (let c = 0; c < k; c++) {
      if (counts[c] === 0) {
        let farthestIdx = 0;
        let maxDist = -1;
        for (let i = 0; i < n; i++) {
          const d = euclideanDistance(vectors[i], centroids[assignments[i]]);
          if (d > maxDist) {
            maxDist = d;
            farthestIdx = i;
          }
        }
        centroids[c] = [...vectors[farthestIdx]];
        assignments[farthestIdx] = c;
        changed = true;
      } else {
        centroids[c] = sums[c].map((s) => s / counts[c]);
      }
    }

    if (!changed && iter > 0) break;
  }

  const silhouette = computeSilhouetteScore(vectors, assignments, k);
  return { k, centroids, assignments, silhouette };
}

/**
 * Ordinary Least Squares (OLS) linear trend slope over chronological values.
 */
export function computeOlsTrend(values, { higherIsBetter = true, threshold = 0.5 } = {}) {
  const clean = values
    .map((v, idx) => ({ x: idx, y: v }))
    .filter((pt) => typeof pt.y === 'number' && Number.isFinite(pt.y));

  if (clean.length < 3) {
    return { slope: 0, direction: 'stable', sampleCount: clean.length, provenance: 'ols-trend' };
  }

  const meanX = clean.reduce((s, p) => s + p.x, 0) / clean.length;
  const meanY = clean.reduce((s, p) => s + p.y, 0) / clean.length;

  let num = 0;
  let den = 0;
  for (const p of clean) {
    const dx = p.x - meanX;
    num += dx * (p.y - meanY);
    den += dx * dx;
  }

  const slope = den > 1e-12 ? num / den : 0;
  let direction = 'stable';
  if (higherIsBetter) {
    if (slope >= threshold) direction = 'improving';
    else if (slope <= -threshold) direction = 'worsening';
  } else {
    if (slope <= -threshold) direction = 'improving';
    else if (slope >= threshold) direction = 'worsening';
  }

  return {
    slope: Math.round(slope * 1000) / 1000,
    direction,
    sampleCount: clean.length,
    provenance: 'ols-trend'
  };
}

/**
 * Maps detected weaknesses and missed motifs to tagged tactical puzzles.
 */
export function recommendWoodpeckerPuzzles(weaknessInput, courseData, { limit = 12, targetRating = null } = {}) {
  const lessons = Array.isArray(courseData) ? courseData : courseData?.chapters?.[0]?.lessons;
  if (!Array.isArray(lessons) || lessons.length === 0) {
    return { themes: [], ratingBand: null, puzzles: [], provenance: 'heuristic-mapping' };
  }

  const targetThemes = new Set();
  for (const motif of (weaknessInput?.topMotifs || [])) {
    const mapped = MOTIF_TO_WOODPECKER_THEME[String(motif.motif || motif).toLowerCase()];
    if (mapped) targetThemes.add(mapped);
  }
  for (const theme of (weaknessInput?.recommendedThemes || [])) {
    targetThemes.add(theme);
  }
  if (targetThemes.size === 0) {
    targetThemes.add('fork');
    targetThemes.add('pin');
  }

  const ratingCenter = Number.isFinite(Number(targetRating)) && Number(targetRating) > 200
    ? Number(targetRating)
    : 1300;
  const minRating = Math.max(600, ratingCenter - 300);
  const maxRating = Math.min(2800, ratingCenter + 350);

  const scored = [];
  for (const lesson of lessons) {
    const metadata = lesson?.metadata || lesson;
    const rawThemes = metadata?.themes;
    const lessonThemes = Array.isArray(rawThemes)
      ? rawThemes
      : String(rawThemes || '').split(/\s+/).filter(Boolean);
    const rating = Number(metadata?.rating);

    let overlap = 0;
    for (const t of lessonThemes) {
      if (targetThemes.has(t)) overlap++;
    }
    if (overlap === 0) continue;

    const inBand = Number.isFinite(rating) && rating >= minRating && rating <= maxRating;
    const ratingPenalty = Number.isFinite(rating) ? Math.abs(rating - ratingCenter) / 1000 : 0.5;
    const score = overlap * 10 + (inBand ? 3 : 0) - ratingPenalty;

    scored.push({
      id: lesson.id,
      title: lesson.title,
      rating: Number.isFinite(rating) ? rating : null,
      themes: lessonThemes,
      category: getPuzzleCategoryId({ themes: lessonThemes.join(' '), description: lesson.description }),
      score
    });
  }

  scored.sort((a, b) => b.score - a.score);

  return {
    themes: [...targetThemes],
    ratingBand: { min: minRating, max: maxRating, target: ratingCenter },
    puzzles: scored.slice(0, Math.max(1, limit)).map(({ id, title, rating, themes, category }) => ({
      id,
      title,
      rating,
      themes,
      category
    })),
    provenance: 'heuristic-mapping'
  };
}

function buildExtendedDescriptiveAnalytics(
  extracted,
  { averageGameRating, overallAccuracy, phaseAccuracies }
) {
  const totalGames = extracted.length;
  const round1 = (v) => (v == null || !Number.isFinite(v) ? null : Math.round(v * 10) / 10);

  // 1. Overview
  let wins = 0;
  let draws = 0;
  let losses = 0;
  const dateCounts = new Map();

  for (const g of extracted) {
    if (g.outcome === 'win') wins++;
    else if (g.outcome === 'draw') draws++;
    else if (g.outcome === 'loss') losses++;

    if (g.playedAt) {
      const parsed = new Date(g.playedAt);
      const isoDay = Number.isFinite(parsed.getTime())
        ? parsed.toISOString().slice(0, 10)
        : String(g.playedAt).slice(0, 10).replace(/\./g, '-');
      if (/^\d{4}-\d{2}-\d{2}$/.test(isoDay)) {
        dateCounts.set(isoDay, (dateCounts.get(isoDay) || 0) + 1);
      }
    }
  }

  const decidedGames = wins + draws + losses;
  const overallWinRate = decidedGames > 0 ? round1((wins / decidedGames) * 100) : null;
  const recentForm = extracted.slice(-12).map((g) => ({
    gameId: g.gameId,
    outcome: g.outcome,
    accuracy: round1(g.overallAccuracy),
    estimatedRating: g.estimatedRating ?? null,
    playerSide: g.playerSide,
    opponent: g.analytics?.opponent || 'Opponent',
    date: g.playedAt
  }));
  const activityHeatmap = [...dateCounts.entries()]
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([date, count]) => ({ date, count }));

  // 2. Blunders
  let totalBlunders = 0;
  const gameQuality = { spotless: 0, clean: 0, hadBlunder: 0, thrownByOne: 0 };
  const reasons = { hungPiece: 0, missedOrAllowedTactic: 0, missedMate: 0, endgameError: 0, other: 0 };
  const byPhase = { opening: 0, middlegame: 0, endgame: 0 };
  const allWorstMoves = [];

  for (const g of extracted) {
    const a = g.analytics || {};
    totalBlunders += g.blunderCount || 0;
    if (a.gameQualityBucket && gameQuality[a.gameQualityBucket] !== undefined) {
      gameQuality[a.gameQualityBucket]++;
    }
    for (const k of Object.keys(reasons)) {
      reasons[k] += a.blunderReasons?.[k] || 0;
    }
    for (const p of Object.keys(byPhase)) {
      byPhase[p] += a.blunderPhases?.[p] || 0;
    }
    if (Array.isArray(a.worstMoveCandidates)) {
      allWorstMoves.push(...a.worstMoveCandidates);
    }
  }

  const worstMoves = allWorstMoves
    .sort((a, b) => (b.cpLoss || 0) - (a.cpLoss || 0))
    .slice(0, 8);
  const blundersPerGame = totalGames > 0 ? Math.round((totalBlunders / totalGames) * 100) / 100 : 0;

  // 3. Tactics
  const byMotif = {
    pin: { found: 0, missed: 0 },
    fork: { found: 0, missed: 0 },
    skewer: { found: 0, missed: 0 },
    discoveredAttack: { found: 0, missed: 0 },
    hangingPiece: { found: 0, missed: 0 },
    mateThreat: { found: 0, missed: 0 }
  };
  const hangingCaptureByPiece = {
    P: { captured: 0, missed: 0 },
    N: { captured: 0, missed: 0 },
    B: { captured: 0, missed: 0 },
    R: { captured: 0, missed: 0 },
    Q: { captured: 0, missed: 0 }
  };
  const mateConversion = {
    m1: { found: 0, missed: 0 },
    m2: { found: 0, missed: 0 },
    m3Plus: { found: 0, missed: 0 }
  };
  const foundSnapshots = [];
  const missedSnapshots = [];

  for (const g of extracted) {
    const a = g.analytics || {};
    for (const mk of Object.keys(byMotif)) {
      byMotif[mk].found += a.motifPerformance?.[mk]?.found || 0;
      byMotif[mk].missed += a.motifPerformance?.[mk]?.missed || 0;
    }
    for (const pk of Object.keys(hangingCaptureByPiece)) {
      hangingCaptureByPiece[pk].captured += a.hangingByPiece?.[pk]?.captured || 0;
      hangingCaptureByPiece[pk].missed += a.hangingByPiece?.[pk]?.missed || 0;
    }
    for (const md of Object.keys(mateConversion)) {
      mateConversion[md].found += a.mateConversion?.[md]?.found || 0;
      mateConversion[md].missed += a.mateConversion?.[md]?.missed || 0;
    }
    for (const snap of a.tacticSnapshots || []) {
      if (snap.kind === 'found' && foundSnapshots.length < 6) foundSnapshots.push(snap);
      else if (snap.kind === 'missed' && missedSnapshots.length < 6) missedSnapshots.push(snap);
    }
  }

  const foundCount = Object.values(byMotif).reduce((s, m) => s + m.found, 0);
  const missedCount = Object.values(byMotif).reduce((s, m) => s + m.missed, 0);
  const spotRatePct = (foundCount + missedCount) > 0
    ? round1((foundCount / (foundCount + missedCount)) * 100)
    : null;
  const collection = [...foundSnapshots.slice(0, 6), ...missedSnapshots.slice(0, 6)];

  // 4. Conversion
  let wonPositionsCount = 0;
  let convertedCount = 0;
  let throwsCount = 0;
  let savedFromLost = 0;
  let mistakesPunished = 0;
  const endgameEntry = { better: 0, equal: 0, worse: 0 };
  const endgameTypeBuckets = new Map();
  const mkBucket = () => ({ games: 0, wins: 0, draws: 0, losses: 0 });
  const advantageBuckets = { plus3: mkBucket(), plus5: mkBucket(), plus8: mkBucket() };
  const disadvantageBuckets = { minus3: mkBucket(), minus5: mkBucket(), minus8: mkBucket() };
  const thrownPositions = [];

  const recordOutcome = (bucket, outcome) => {
    bucket.games++;
    if (outcome === 'win') bucket.wins++;
    else if (outcome === 'draw') bucket.draws++;
    else if (outcome === 'loss') bucket.losses++;
  };

  for (const g of extracted) {
    const a = g.analytics || {};
    mistakesPunished += a.mistakesPunished || 0;

    if (a.endgamePresent && a.endgameEntryEval != null) {
      if (a.endgameEntryEval >= 75) endgameEntry.better++;
      else if (a.endgameEntryEval <= -75) endgameEntry.worse++;
      else endgameEntry.equal++;
    }

    if (a.endgamePresent && a.endgameType) {
      const egBucket = endgameTypeBuckets.get(a.endgameType) || {
        type: a.endgameType,
        games: 0,
        wins: 0,
        draws: 0,
        losses: 0,
        accuracies: []
      };
      egBucket.games++;
      if (g.outcome === 'win') egBucket.wins++;
      else if (g.outcome === 'draw') egBucket.draws++;
      else if (g.outcome === 'loss') egBucket.losses++;
      if (g.phaseAccuracies?.endgame != null && Number.isFinite(g.phaseAccuracies.endgame)) {
        egBucket.accuracies.push(g.phaseAccuracies.endgame);
      }
      endgameTypeBuckets.set(a.endgameType, egBucket);
    }

    if (a.maxPlayerEval != null) {
      if (a.maxPlayerEval >= 200) {
        wonPositionsCount++;
        if (g.outcome === 'win') convertedCount++;
      }
      if (a.maxPlayerEval >= 300) recordOutcome(advantageBuckets.plus3, g.outcome);
      if (a.maxPlayerEval >= 500) recordOutcome(advantageBuckets.plus5, g.outcome);
      if (a.maxPlayerEval >= 800) recordOutcome(advantageBuckets.plus8, g.outcome);
    }

    if (a.minPlayerEval != null) {
      if (a.minPlayerEval <= -300) {
        recordOutcome(disadvantageBuckets.minus3, g.outcome);
        if (g.outcome === 'win' || g.outcome === 'draw') savedFromLost++;
      }
      if (a.minPlayerEval <= -500) recordOutcome(disadvantageBuckets.minus5, g.outcome);
      if (a.minPlayerEval <= -800) recordOutcome(disadvantageBuckets.minus8, g.outcome);
    }

    if (a.thrownPos) {
      throwsCount++;
      if (thrownPositions.length < 8) thrownPositions.push(a.thrownPos);
    }
  }

  const conversionPct = wonPositionsCount > 0 ? round1((convertedCount / wonPositionsCount) * 100) : null;
  const throwsPerGame = totalGames > 0 ? Math.round((throwsCount / totalGames) * 100) / 100 : 0;
  const endgameByType = [...endgameTypeBuckets.values()]
    .map((b) => {
      const dec = b.wins + b.draws + b.losses;
      return {
        type: b.type,
        games: b.games,
        wins: b.wins,
        draws: b.draws,
        losses: b.losses,
        winRate: dec > 0 ? round1((b.wins / dec) * 100) : null,
        avgAccuracy: round1(mean(b.accuracies))
      };
    })
    .sort((a, b) => b.games - a.games)
    .slice(0, 8);

  // 5. Clock (strictly from real [%clk ...] tags)
  let gamesWithClockCount = 0;
  const phaseTimes = { opening: [], middlegame: [], endgame: [] };
  const curveBuckets = new Map();
  let timeTroubleMovesCount = 0;
  let timeTroubleBlundersCount = 0;

  for (const g of extracted) {
    const moves = g.analytics?.clockMoves || [];
    if (moves.length > 0) {
      gamesWithClockCount++;
      for (const cm of moves) {
        if (phaseTimes[cm.phase]) phaseTimes[cm.phase].push(cm.spentSeconds);
        if (cm.inTimeTrouble) {
          timeTroubleMovesCount++;
          if (cm.isBlunder) timeTroubleBlundersCount++;
        }
        if (cm.moveNumber >= 1 && cm.moveNumber <= 40) {
          const arr = curveBuckets.get(cm.moveNumber) || [];
          arr.push(cm.spentSeconds);
          curveBuckets.set(cm.moveNumber, arr);
        }
      }
    }
  }

  const hasClockData = gamesWithClockCount > 0;
  const clock = hasClockData
    ? {
        hasClockData: true,
        gamesWithClockCount,
        avgSecondsByPhase: {
          opening: round1(mean(phaseTimes.opening)),
          middlegame: round1(mean(phaseTimes.middlegame)),
          endgame: round1(mean(phaseTimes.endgame))
        },
        avgOpeningSecondsPerMove: round1(mean(phaseTimes.opening)),
        timeTroubleMovesCount,
        timeTroubleBlundersCount,
        timeTroubleBlunderPct: timeTroubleMovesCount > 0
          ? round1((timeTroubleBlundersCount / timeTroubleMovesCount) * 100)
          : null,
        thinkTimeCurve: [...curveBuckets.entries()]
          .sort((a, b) => a[0] - b[0])
          .slice(0, 40)
          .map(([moveNumber, vals]) => ({
            moveNumber,
            avgSeconds: round1(mean(vals)) ?? 0
          }))
      }
    : {
        hasClockData: false,
        gamesWithClockCount: 0,
        avgSecondsByPhase: null,
        avgOpeningSecondsPerMove: null,
        timeTroubleMovesCount: 0,
        timeTroubleBlundersCount: 0,
        timeTroubleBlunderPct: null,
        thinkTimeCurve: []
      };

  // 6. Openings
  const firstMistakes = extracted.map((g) => g.analytics?.firstMistakeMove).filter((v) => Number.isFinite(v));
  const bookDepths = extracted.map((g) => g.analytics?.bookDepth).filter((v) => Number.isFinite(v));
  const exitEvalBreakdown = { better: 0, equal: 0, worse: 0 };
  const sideOpeningDetails = { white: new Map(), black: new Map() };

  for (const g of extracted) {
    const exitEval = g.analytics?.openingExitEval;
    if (exitEval != null) {
      if (exitEval >= 75) exitEvalBreakdown.better++;
      else if (exitEval <= -75) exitEvalBreakdown.worse++;
      else exitEvalBreakdown.equal++;
    }

    if (g.opening?.name && sideOpeningDetails[g.playerSide]) {
      const key = `${g.opening.eco || ''}|${g.opening.name}`;
      const map = sideOpeningDetails[g.playerSide];
      const bucket = map.get(key) || {
        eco: g.opening.eco || null,
        name: g.opening.name,
        games: 0,
        wins: 0,
        draws: 0,
        losses: 0,
        accuracies: [],
        exitEvals: [],
        bookDepths: [],
        movePreview: g.analytics?.openingMovePreview || ''
      };
      bucket.games++;
      if (g.outcome === 'win') bucket.wins++;
      else if (g.outcome === 'draw') bucket.draws++;
      else if (g.outcome === 'loss') bucket.losses++;
      if (g.opening.accuracy != null) bucket.accuracies.push(g.opening.accuracy);
      if (exitEval != null) bucket.exitEvals.push(exitEval);
      if (g.analytics?.bookDepth != null) bucket.bookDepths.push(g.analytics.bookDepth);
      map.set(key, bucket);
    }
  }

  const formatDetailedOpenings = (map) =>
    [...map.values()]
      .map((b) => {
        const dec = b.wins + b.draws + b.losses;
        return {
          eco: b.eco,
          name: b.name,
          games: b.games,
          wins: b.wins,
          draws: b.draws,
          losses: b.losses,
          winRate: dec > 0 ? round1((b.wins / dec) * 100) : null,
          avgAccuracy: round1(mean(b.accuracies)),
          avgExitEval: b.exitEvals.length ? Math.round(mean(b.exitEvals)) : null,
          avgBookDepth: round1(mean(b.bookDepths)),
          movePreview: b.movePreview
        };
      })
      .sort((a, b) => b.games - a.games)
      .slice(0, 12);

  const whiteOpenings = formatDetailedOpenings(sideOpeningDetails.white);
  const blackOpenings = formatDetailedOpenings(sideOpeningDetails.black);
  const allDetailedOpenings = [
    ...whiteOpenings.map((o) => ({ ...o, side: 'white' })),
    ...blackOpenings.map((o) => ({ ...o, side: 'black' }))
  ];
  const weapon = allDetailedOpenings.length > 0
    ? [...allDetailedOpenings].sort((a, b) =>
        (b.games * ((b.winRate ?? 50) + (b.avgAccuracy ?? 70))) -
        (a.games * ((a.winRate ?? 50) + (a.avgAccuracy ?? 70)))
      )[0]
    : null;

  const categoryEstimates = {
    openings: phaseAccuracies?.opening != null ? Math.round(phaseAccuracies.opening) : Math.round(overallAccuracy || 0),
    blunders: Math.round(clamp(100 - blundersPerGame * 18, 10, 100)),
    tactics: spotRatePct != null ? Math.round(spotRatePct) : Math.round(overallAccuracy || 0),
    conversion: conversionPct != null ? Math.round(conversionPct) : Math.round(phaseAccuracies?.endgame ?? overallAccuracy ?? 0),
    clock: hasClockData
      ? Math.round(clamp(100 - (clock.timeTroubleBlunderPct ?? 0), 10, 100))
      : null,
    isEstimate: true
  };

  return {
    overview: {
      averageGameRating,
      overallWinRate,
      wdl: { wins, draws, losses, decidedGames },
      recentForm,
      activityHeatmap,
      categoryEstimates
    },
    blunders: {
      blundersPerGame,
      totalBlunders,
      gameQuality,
      reasons,
      byPhase,
      worstMoves
    },
    tactics: {
      foundCount,
      missedCount,
      spotRatePct,
      byMotif,
      hangingCaptureByPiece,
      mateConversion,
      collection
    },
    conversion: {
      wonPositionsCount,
      convertedCount,
      conversionPct,
      throwsPerGame,
      endgameAccuracy: round1(phaseAccuracies?.endgame),
      endgameEntry,
      endgameByType,
      savedFromLost,
      mistakesPunished,
      advantageBuckets,
      disadvantageBuckets,
      thrownPositions
    },
    clock,
    openings: {
      openingAccuracy: round1(phaseAccuracies?.opening),
      avgFirstMistakeMove: round1(mean(firstMistakes)),
      avgBookDepth: round1(mean(bookDepths)),
      exitEvalBreakdown,
      whiteOpenings,
      blackOpenings,
      weapon
    }
  };
}

/**
 * Main Phase 3D entry point: analyzes a player's multi-game history.
 */
export function analyzePlayerWeaknesses(
  games = [],
  { playerContext = {}, woodpeckerCourse = null, seed = 1337 } = {}
) {
  const rawExtracted = [];
  let skippedAmbiguousGames = 0;

  for (const game of (Array.isArray(games) ? games : [])) {
    const side = resolvePlayerSide(game, playerContext);
    if (!side) {
      skippedAmbiguousGames++;
      continue;
    }
    const vec = extractGameFeatureVector(game, side);
    if (!vec) {
      skippedAmbiguousGames++;
      continue;
    }
    rawExtracted.push(vec);
  }

  // Unique-game deduplication before sample-size gating & analytics
  const dedupMap = new Map();
  let duplicateGamesSkipped = 0;
  for (const item of rawExtracted) {
    const existing = dedupMap.get(item.fingerprint);
    if (!existing) {
      dedupMap.set(item.fingerprint, item);
      continue;
    }
    duplicateGamesSkipped++;
    const existingTime = existing.updatedAt ? Date.parse(existing.updatedAt) : 0;
    const itemTime = item.updatedAt ? Date.parse(item.updatedAt) : 0;
    const itemMoreComplete = item.positionCount > existing.positionCount ||
      (item.positionCount === existing.positionCount && itemTime >= existingTime);
    if (itemMoreComplete) {
      dedupMap.set(item.fingerprint, item);
    }
  }
  const extracted = [...dedupMap.values()];

  // Chronological sort for OLS trends
  extracted.sort((a, b) => {
    const ta = a.playedAt ? Date.parse(a.playedAt) : NaN;
    const tb = b.playedAt ? Date.parse(b.playedAt) : NaN;
    if (Number.isFinite(ta) && Number.isFinite(tb)) return ta - tb;
    return 0;
  });

  const validGamesCount = extracted.length;
  const totalNonBookPlies = extracted.reduce((s, g) => s + g.nonBookMoveCount, 0);

  if (validGamesCount < MIN_GAMES_DESCRIPTIVE) {
    return {
      status: 'insufficient_data',
      message: `At least ${MIN_GAMES_DESCRIPTIVE} analyzed games with identifiable player color are required (found ${validGamesCount}).`,
      sampleStats: { validGamesCount, totalNonBookPlies, skippedAmbiguousGames, duplicateGamesSkipped },
      descriptive: null,
      clustering: null,
      trends: null,
      recommendations: null
    };
  }

  // Descriptive aggregates (stockfish+phase3b provenance)
  const motifTotals = {};
  const openingBuckets = new Map();
  const openingBySideBuckets = { white: new Map(), black: new Map() };

  for (const g of extracted) {
    for (const [m, count] of Object.entries(g.motifCounts)) {
      motifTotals[m] = (motifTotals[m] || 0) + count;
    }
    if (g.opening?.name) {
      const key = `${g.opening.eco || ''}|${g.opening.name}`;
      const bucket = openingBuckets.get(key) || { eco: g.opening.eco, name: g.opening.name, games: 0, accuracies: [] };
      bucket.games++;
      if (g.opening.accuracy != null) bucket.accuracies.push(g.opening.accuracy);
      openingBuckets.set(key, bucket);

      const sideMap = openingBySideBuckets[g.playerSide];
      if (sideMap) {
        const sb = sideMap.get(key) || {
          eco: g.opening.eco,
          name: g.opening.name,
          games: 0,
          wins: 0,
          draws: 0,
          losses: 0,
          accuracies: []
        };
        sb.games++;
        if (g.outcome === 'win') sb.wins++;
        else if (g.outcome === 'draw') sb.draws++;
        else if (g.outcome === 'loss') sb.losses++;
        if (g.opening.accuracy != null) sb.accuracies.push(g.opening.accuracy);
        sideMap.set(key, sb);
      }
    }
  }

  const formatSideOpenings = (sideMap) =>
    [...sideMap.values()]
      .map((b) => {
        const decidedGames = b.wins + b.draws + b.losses;
        const winRate = decidedGames > 0 ? Math.round((b.wins / decidedGames) * 1000) / 10 : null;
        return {
          eco: b.eco,
          name: b.name,
          games: b.games,
          wins: b.wins,
          draws: b.draws,
          losses: b.losses,
          decidedGames,
          winRate,
          avgAccuracy: b.accuracies.length ? Math.round((mean(b.accuracies) ?? 0) * 10) / 10 : null
        };
      })
      .sort((a, b) => b.games - a.games);

  const topMotifs = Object.entries(motifTotals)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6)
    .map(([motif, count]) => ({ motif, count }));

  const openingBreakdown = [...openingBuckets.values()]
    .map((b) => ({
      eco: b.eco,
      name: b.name,
      games: b.games,
      avgAccuracy: b.accuracies.length ? Math.round((mean(b.accuracies) ?? 0) * 10) / 10 : null
    }))
    .sort((a, b) => b.games - a.games);

  const openingBreakdownBySide = {
    white: formatSideOpenings(openingBySideBuckets.white),
    black: formatSideOpenings(openingBySideBuckets.black)
  };

  const trendSeries = extracted.map((g, index) => ({
    index: index + 1,
    gameId: g.gameId,
    date: g.playedAt,
    playerSide: g.playerSide,
    overallAccuracy: Math.round(g.overallAccuracy * 10) / 10,
    blunderRate: Math.round(g.features.blunderRate * 1000) / 10,
    estimatedRating: g.estimatedRating ?? null
  }));

  const validEstRatings = extracted.map((g) => g.estimatedRating).filter((v) => Number.isFinite(v));
  const averageGameRating = validEstRatings.length > 0 ? Math.round(mean(validEstRatings)) : null;

  const analytics = buildExtendedDescriptiveAnalytics(extracted, {
    averageGameRating,
    overallAccuracy: Math.round((mean(extracted.map((g) => g.overallAccuracy)) ?? 0) * 10) / 10,
    phaseAccuracies: {
      opening: mean(extracted.map((g) => g.phaseAccuracies.opening)),
      middlegame: mean(extracted.map((g) => g.phaseAccuracies.middlegame)),
      endgame: mean(extracted.map((g) => g.phaseAccuracies.endgame))
    },
    openingBreakdownBySide
  });

  const descriptive = {
    provenance: 'stockfish+phase3b',
    overallAccuracy: Math.round((mean(extracted.map((g) => g.overallAccuracy)) ?? 0) * 10) / 10,
    averageGameRating,
    phaseAccuracies: {
      opening: mean(extracted.map((g) => g.phaseAccuracies.opening)),
      middlegame: mean(extracted.map((g) => g.phaseAccuracies.middlegame)),
      endgame: mean(extracted.map((g) => g.phaseAccuracies.endgame))
    },
    endgameSampleCount: extracted.filter((g) => g.features.endgameCpLossMean !== null).length,
    topMotifs,
    openingBreakdown,
    openingBreakdownBySide,
    trendSeries,
    analytics
  };

  if (validGamesCount < MIN_GAMES_FULL_ML || totalNonBookPlies < MIN_NON_BOOK_PLIES_FULL_ML) {
    const recs = woodpeckerCourse
      ? recommendWoodpeckerPuzzles({ topMotifs }, woodpeckerCourse, {
          targetRating: mean(extracted.map((g) => g.playerElo))
        })
      : null;

    return {
      status: 'descriptive_only',
      message: `Descriptive summary ready (${validGamesCount} games, ${totalNonBookPlies} non-book moves). At least ${MIN_GAMES_FULL_ML} games and ${MIN_NON_BOOK_PLIES_FULL_ML} non-book moves are needed for ML clustering.`,
      sampleStats: { validGamesCount, totalNonBookPlies, skippedAmbiguousGames, duplicateGamesSkipped },
      descriptive,
      clustering: null,
      trends: null,
      recommendations: recs
    };
  }

  // Full ML: Z-score standardization + Seeded K-Means++ + Silhouette gating
  const { vectors, stats: featureStats } = standardizeFeatureMatrix(extracted);
  const maxK = Math.min(4, validGamesCount - 1);
  let bestRun = null;
  for (let k = 2; k <= maxK; k++) {
    const run = runSeededKMeansPlusPlus(vectors, k, { seed });
    if (run && (!bestRun || run.silhouette > bestRun.silhouette)) {
      bestRun = run;
    }
  }

  const silhouette = bestRun ? Math.round(bestRun.silhouette * 1000) / 1000 : -1;
  const weakSeparation = !bestRun || silhouette < MIN_SILHOUETTE_THRESHOLD;

  let clusters = [];
  const recommendedThemes = new Set();

  if (!weakSeparation) {
    clusters = bestRun.centroids.map((centroid, clusterIdx) => {
      const gameIndices = [];
      bestRun.assignments.forEach((a, idx) => {
        if (a === clusterIdx) gameIndices.push(idx);
      });

      const elevatedDims = FEATURE_NAMES
        .map((name, dimIdx) => ({ name, z: centroid[dimIdx] }))
        .filter((d) => d.z >= CENTROID_Z_THRESHOLD)
        .sort((a, b) => b.z - a.z);

      const primaryDim = elevatedDims[0] || FEATURE_NAMES
        .map((name, dimIdx) => ({ name, z: centroid[dimIdx] }))
        .sort((a, b) => b.z - a.z)[0];

      const meta = DIMENSION_META[primaryDim.name];
      elevatedDims.forEach((d) => {
        DIMENSION_META[d.name]?.themes?.forEach((t) => recommendedThemes.add(t));
      });

      return {
        clusterId: clusterIdx,
        label: elevatedDims.length > 0 ? meta.label : 'Balanced / Mixed Play',
        summary: elevatedDims.length > 0 ? meta.summary : 'No single extreme weakness dimension above +0.75σ.',
        gameCount: gameIndices.length,
        gameIds: gameIndices.map((idx) => extracted[idx].gameId),
        elevatedDimensions: elevatedDims.map((d) => ({
          feature: d.name,
          zScore: Math.round(d.z * 100) / 100
        })),
        provenance: 'ml-kmeans'
      };
    }).sort((a, b) => b.gameCount - a.gameCount);
  }

  // OLS Trends
  const trends = {
    overallAccuracy: computeOlsTrend(extracted.map((g) => g.overallAccuracy), { higherIsBetter: true, threshold: 0.5 }),
    openingAccuracy: computeOlsTrend(extracted.map((g) => g.phaseAccuracies.opening), { higherIsBetter: true, threshold: 0.5 }),
    middlegameAccuracy: computeOlsTrend(extracted.map((g) => g.phaseAccuracies.middlegame), { higherIsBetter: true, threshold: 0.5 }),
    endgameAccuracy: computeOlsTrend(extracted.map((g) => g.phaseAccuracies.endgame), { higherIsBetter: true, threshold: 0.5 }),
    blunderRate: computeOlsTrend(extracted.map((g) => g.features.blunderRate), { higherIsBetter: false, threshold: 0.005 })
  };

  const avgElo = mean(extracted.map((g) => g.playerElo));
  const recommendations = woodpeckerCourse
    ? recommendWoodpeckerPuzzles(
        { topMotifs, recommendedThemes: [...recommendedThemes] },
        woodpeckerCourse,
        { targetRating: avgElo }
      )
    : null;

  return {
    status: weakSeparation ? 'weak_separation' : 'full_ml',
    message: weakSeparation
      ? `Cluster separation was weak (silhouette=${silhouette} < ${MIN_SILHOUETTE_THRESHOLD}); showing descriptive statistics and OLS trends without forced cluster labels.`
      : `Identified ${clusters.length} distinct recurring weakness/playstyle clusters (silhouette=${silhouette}).`,
    sampleStats: { validGamesCount, totalNonBookPlies, skippedAmbiguousGames, duplicateGamesSkipped },
    descriptive,
    featureStats,
    clustering: {
      provenance: 'ml-kmeans',
      k: weakSeparation ? 0 : bestRun.k,
      silhouetteScore: silhouette,
      threshold: MIN_SILHOUETTE_THRESHOLD,
      seed,
      clusters
    },
    trends,
    recommendations
  };
}
