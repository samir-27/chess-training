/**
 * Chess Coach Context & Evidence Builder
 * Converts Stockfish evaluations, MultiPV lines, and Phase 3B comprehensive reports
 * into a compact, strictly verified evidence payload for the AI Chess Coach.
 * Keeps played-game positions and exploratory variation positions strictly separate.
 */

import { Chess } from 'chess.js';
import { buildComprehensiveReport, normalizeEvaluationToWhiteCp } from './gameAnalysisEngine.js';

function formatEvalLabel(whiteCp, mate) {
  if (mate !== null && mate !== undefined) {
    if (mate === 0) {
      return (whiteCp ?? 0) >= 0 ? 'Checkmate (White wins)' : 'Checkmate (Black wins)';
    }
    return mate > 0 ? `White M${mate}` : `Black M${Math.abs(mate)}`;
  }
  if (whiteCp === null || whiteCp === undefined || !Number.isFinite(whiteCp)) {
    return 'Unavailable';
  }
  const pawns = (whiteCp / 100).toFixed(2);
  return `${whiteCp >= 0 ? '+' : ''}${pawns}`;
}

function normalizeCandidateLines(lines = [], fen = null) {
  if (!Array.isArray(lines) || !fen) return [];
  return lines.slice(0, 3).map((line, idx) => {
    const whiteCp = normalizeEvaluationToWhiteCp({
      whiteCp: line.whiteCp ?? line.cp ?? 0,
      mate: line.mate ?? null,
      turn: fen.split(' ')[1]
    });
    let movesSan = Array.isArray(line.continuationSan) ? line.continuationSan.slice(0, 6) : [];
    if (!movesSan.length && Array.isArray(line.pv) && line.pv.length) {
      try {
        const board = new Chess(fen);
        for (const uci of line.pv.slice(0, 6)) {
          const m = board.move({
            from: uci.slice(0, 2),
            to: uci.slice(2, 4),
            ...(uci[4] ? { promotion: uci[4] } : {})
          });
          if (!m) break;
          movesSan.push(m.san);
        }
      } catch {
        movesSan = [];
      }
    }
    return {
      rank: line.rank || idx + 1,
      fen,
      perspective: 'white',
      whiteCp,
      mate: line.mate ?? null,
      movesSan
    };
  });
}

function detectPhaseAtPly(comprehensive, ply) {
  const b = comprehensive?.phases?.boundaries;
  if (!b) return 'unknown';
  if (ply <= (b.openingEndPly ?? 0)) return 'opening';
  if (b.endgameStartPly !== null && b.endgameStartPly !== undefined && ply >= b.endgameStartPly) {
    return 'endgame';
  }
  return 'middlegame';
}

/**
 * Builds a compact, verified chess context payload for `/api/coach/chat` and fallback replies.
 * Strictly separates played-game positions from exploratory variation positions.
 */
export function buildCoachContext({
  analysisResult = null,
  ply = 0,
  fen = null,
  isExploratoryBranch = false,
  currentEvaluation = null
} = {}) {
  const positions = Array.isArray(analysisResult?.positions) ? analysisResult.positions : [];
  const headers = analysisResult?.headers || {};

  // Lazily build comprehensive report for legacy analyses without re-running Stockfish
  const comprehensive = analysisResult?.comprehensive ||
    (positions.length > 1 && positions.some((p) => p.ply > 0 && p.score !== null)
      ? buildComprehensiveReport({ ...analysisResult, positions })
      : null);

  const gameOverview = {
    white: headers.white || 'White',
    black: headers.black || 'Black',
    result: headers.result || '*',
    opening: comprehensive?.opening
      ? { eco: comprehensive.opening.eco, name: comprehensive.opening.name }
      : (analysisResult?.opening || null),
    accuracies: analysisResult?.accuracies || { white: null, black: null },
    acpl: analysisResult?.acpl || { white: null, black: null },
    topCriticalMoments: (comprehensive?.criticalMoments || []).slice(0, 5).map((m) => ({
      ply: m.ply,
      moveNumber: m.moveNumber,
      side: m.side,
      playedSan: m.playedSan,
      bestSan: m.bestSan,
      classification: m.classification,
      evalBeforeCp: m.evalBefore?.cp ?? null,
      evalAfterCp: m.evalAfter?.cp ?? null,
      mateBefore: m.evalBefore?.mate ?? null,
      mateAfter: m.evalAfter?.mate ?? null,
      motifs: m.motifs || []
    }))
  };

  // Case 1: Exploratory Variation Position (strictly separated from mainline positions[])
  if (isExploratoryBranch && fen) {
    const hasVerifiedEval = Boolean(
      currentEvaluation &&
      (!currentEvaluation.fen || currentEvaluation.fen === fen) &&
      (currentEvaluation.whiteCp !== undefined || currentEvaluation.mate !== undefined)
    );
    const whiteCp = hasVerifiedEval
      ? normalizeEvaluationToWhiteCp({
          whiteCp: currentEvaluation.whiteCp ?? 0,
          mate: currentEvaluation.mate ?? null,
          turn: fen.split(' ')[1]
        })
      : null;

    return {
      schemaVersion: 1,
      evaluationPerspective: 'white',
      gameOverview,
      focusedPosition: {
        ply: null,
        moveNumber: Number(fen.split(' ')[5]) || null,
        isExploratoryBranch: true,
        engineAvailable: hasVerifiedEval,
        fenBefore: null,
        fenCurrent: fen,
        turn: fen.split(' ')[1] === 'b' ? 'b' : 'w',
        phase: 'exploration',
        playedMove: null,
        bestMove: currentEvaluation?.bestMoveUci ? { uci: currentEvaluation.bestMoveUci, san: null } : null,
        classification: null,
        evalBefore: null,
        evalAfter: hasVerifiedEval ? { whiteCp, mate: currentEvaluation.mate ?? null } : null,
        cpLoss: null,
        topCandidates: hasVerifiedEval ? normalizeCandidateLines(currentEvaluation.lines, fen) : [],
        verifiedMotifs: { played: [], missed: [] },
        hangingPieces: [],
        missedTactic: false
      }
    };
  }

  // Case 2: Played-game mainline position
  const safePly = Math.max(0, Math.min(Number(ply) || 0, Math.max(0, positions.length - 1)));
  const pos = positions[safePly] || null;
  const prevPos = safePly > 0 ? positions[safePly - 1] : null;
  const currentFen = fen || pos?.fen || new Chess().fen();

  const evalAvailable = Boolean(pos && (pos.score !== null || pos.mate !== null));
  const evalBeforeCp = prevPos?.score !== null && prevPos?.score !== undefined
    ? normalizeEvaluationToWhiteCp({ whiteCp: prevPos.score, mate: prevPos.mate ?? null, turn: prevPos.fen?.split(' ')[1] })
    : (pos?.scoreBefore ?? null);
  const evalAfterCp = evalAvailable
    ? normalizeEvaluationToWhiteCp({ whiteCp: pos.score ?? 0, mate: pos.mate ?? null, turn: currentFen.split(' ')[1] })
    : null;

  const playedMotifs = comprehensive?.tacticalSummary?.motifsPlayed?.find((m) => m.ply === safePly)?.motifs || [];
  const missedMotifs = comprehensive?.tacticalSummary?.motifsMissed?.find((m) => m.ply === safePly)?.motifs || [];

  // Candidate lines for the decision point (before the move was played, or current pos if ply 0)
  const candidateSourcePos = safePly > 0 && prevPos?.lines?.length ? prevPos : pos;
  const candidateFen = candidateSourcePos?.fen || currentFen;

  return {
    schemaVersion: 1,
    evaluationPerspective: 'white',
    gameOverview,
    focusedPosition: {
      ply: safePly,
      moveNumber: pos?.moveNumber || Math.ceil(safePly / 2),
      isExploratoryBranch: false,
      engineAvailable: evalAvailable,
      fenBefore: prevPos?.fen || null,
      fenCurrent: currentFen,
      turn: currentFen.split(' ')[1] === 'b' ? 'b' : 'w',
      phase: detectPhaseAtPly(comprehensive, safePly),
      playedMove: pos?.san ? { san: pos.san, uci: pos.uci || null } : null,
      bestMove: pos?.bestMove ? { san: pos.bestMove.san || null, uci: pos.bestMove.uci || null } : null,
      classification: pos?.classification || null,
      evalBefore: prevPos ? { whiteCp: evalBeforeCp, mate: prevPos.mate ?? pos?.mateBefore ?? null } : null,
      evalAfter: evalAvailable ? { whiteCp: evalAfterCp, mate: pos?.mate ?? null } : null,
      cpLoss: pos?.cpLoss ?? null,
      topCandidates: normalizeCandidateLines(candidateSourcePos?.lines || [], candidateFen),
      verifiedMotifs: {
        played: playedMotifs,
        missed: missedMotifs
      },
      hangingPieces: Array.isArray(pos?.hangingPieces) ? pos.hangingPieces : [],
      missedTactic: Boolean(pos?.missedTactic)
    }
  };
}

/**
 * Deterministic fallback coach answer when Gemini is unavailable or unconfigured.
 * Uses ONLY verified Stockfish & Phase 3B evidence; explicitly states when evidence is missing.
 */
export function buildFallbackCoachReply({ question = '', context = null } = {}) {
  const q = String(question || '').toLowerCase();
  const fp = context?.focusedPosition;
  const overview = context?.gameOverview;

  if (!fp) {
    return {
      answer: 'No position or analysis context is available yet. Run an analysis on a game first.',
      concept: 'Unavailable',
      takeaway: 'Analyze a PGN to inspect move-by-move evaluations.',
      source: 'verified-engine'
    };
  }

  // 1. Game-level biggest mistake question
  if (q.includes('biggest mistake') || q.includes('worst move')) {
    const worst = [...(overview?.topCriticalMoments || [])]
      .filter((m) => ['blunder', 'miss', 'mistake'].includes(m.classification))
      .sort((a, b) => Math.abs((b.evalAfterCp ?? 0) - (b.evalBeforeCp ?? 0)) - Math.abs((a.evalAfterCp ?? 0) - (a.evalBeforeCp ?? 0)))[0];

    if (!worst) {
      return {
        answer: 'No major blunders or missed wins were detected in the available critical moments for this game.',
        concept: 'Game Consistency',
        takeaway: 'Review any inaccuracies in the Game Moves table to sharpen precision.',
        source: 'verified-engine'
      };
    }

    const prefix = worst.side === 'white' ? `${worst.moveNumber}.` : `${worst.moveNumber}...`;
    return {
      answer: `The biggest turning point was ${prefix} ${worst.playedSan} (${worst.classification}). Engine evaluation shifted from ${formatEvalLabel(worst.evalBeforeCp, worst.mateBefore)} to ${formatEvalLabel(worst.evalAfterCp, worst.mateAfter)}. Stockfish preferred ${worst.bestSan}.`,
      concept: worst.motifs?.length ? worst.motifs.map((m) => m.replace(/_/g, ' ')).join(', ') : 'Critical Turning Point',
      takeaway: `Compare ${worst.playedSan} against ${worst.bestSan} on move ${worst.moveNumber}.`,
      source: 'verified-engine'
    };
  }

  if (!fp.engineAvailable) {
    return {
      answer: 'Stockfish has not finished evaluating this position yet, so no engine-verified explanation is available.',
      concept: 'Pending Engine Search',
      takeaway: 'Wait for the local Stockfish evaluation to complete.',
      source: 'verified-engine'
    };
  }

  // 2. Exploratory branch position
  if (fp.isExploratoryBranch) {
    const evalStr = formatEvalLabel(fp.evalAfter?.whiteCp, fp.evalAfter?.mate);
    const topLine = fp.topCandidates?.[0]?.movesSan?.join(' ');
    return {
      answer: `In this explored variation, Stockfish evaluates the position at ${evalStr} (White's perspective).${topLine ? ` Top continuation: ${topLine}.` : ''}`,
      concept: 'Variation Exploration',
      takeaway: 'Step through the top engine continuation to see why the evaluation holds.',
      source: 'verified-engine'
    };
  }

  // 3. Specific played move question
  const bestSan = fp.bestMove?.san || fp.topCandidates?.[0]?.movesSan?.[0] || null;
  const evalBeforeStr = fp.evalBefore ? formatEvalLabel(fp.evalBefore.whiteCp, fp.evalBefore.mate) : null;
  const evalAfterStr = formatEvalLabel(fp.evalAfter?.whiteCp, fp.evalAfter?.mate);
  const topLine = fp.topCandidates?.[0]?.movesSan?.join(' ');
  const motifs = [...(fp.verifiedMotifs?.played || []), ...(fp.verifiedMotifs?.missed || [])];

  if (!fp.playedMove) {
    return {
      answer: `Starting position evaluation is ${evalAfterStr}.${topLine ? ` Top engine line: ${topLine}.` : ''}`,
      concept: 'Opening Position',
      takeaway: 'Navigate to a played move to inspect specific strengths or mistakes.',
      source: 'verified-engine'
    };
  }

  const parts = [
    `Move ${fp.playedMove.san} is classified as ${fp.classification || 'evaluated'} (${evalBeforeStr ? `${evalBeforeStr} → ` : ''}${evalAfterStr}).`
  ];
  if (fp.missedTactic) parts.push('A forced mate was available and missed.');
  if (fp.hangingPieces?.length) {
    parts.push(`It leaves piece(s) undefended on ${fp.hangingPieces.map((h) => h.square).join(', ')}.`);
  }
  if (motifs.length) {
    parts.push(`Verified tactical motifs: ${motifs.map((m) => m.replace(/_/g, ' ')).join(', ')}.`);
  }
  if (bestSan && bestSan !== fp.playedMove.san) {
    parts.push(`Engine preferred ${bestSan}${topLine ? ` (${topLine})` : ''}.`);
  }

  return {
    answer: parts.join(' '),
    concept: motifs.length ? motifs[0].replace(/_/g, ' ') : `${fp.phase} decision`,
    takeaway: bestSan && bestSan !== fp.playedMove.san
      ? `Check why ${bestSan} outperforms ${fp.playedMove.san} before committing.`
      : 'Good precision on this move.',
    source: 'verified-engine'
  };
}

export const MOVE_COACH_CACHE_KEY = 'chess_move_coach_v1';
const MAX_MOVE_COACH_CACHE_ENTRIES = 200;

export function buildMoveCoachCacheKey({ analysisId = null, ply = 0, fen = '' }) {
  return `${analysisId || 'local'}:${ply}:${String(fen || '').trim()}`;
}

export function readMoveCoachCache(key, storage = globalThis?.localStorage) {
  if (!key || !storage) return null;
  try {
    const raw = storage.getItem(MOVE_COACH_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed[key] || null) : null;
  } catch {
    return null;
  }
}

export function writeMoveCoachCache(key, entry, storage = globalThis?.localStorage) {
  if (!key || !entry || !storage) return;
  try {
    const raw = storage.getItem(MOVE_COACH_CACHE_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    const store = parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
    store[key] = { ...entry, cachedAt: Date.now() };
    const keys = Object.keys(store);
    if (keys.length > MAX_MOVE_COACH_CACHE_ENTRIES) {
      keys
        .sort((a, b) => (store[a]?.cachedAt || 0) - (store[b]?.cachedAt || 0))
        .slice(0, keys.length - MAX_MOVE_COACH_CACHE_ENTRIES)
        .forEach((oldKey) => {
          delete store[oldKey];
        });
    }
    storage.setItem(MOVE_COACH_CACHE_KEY, JSON.stringify(store));
  } catch {
    // Ignore storage quota / privacy errors
  }
}

export function shouldSkipLiveCoachRequest({
  isAnalyzing = false,
  variationCursor = 0,
  isOriginalPosition = true,
  currentPosition = null,
  currentEvaluation = null
}) {
  if (isAnalyzing) return true;
  if (variationCursor <= 0) return true;
  if (isOriginalPosition && (currentPosition?.isBook || currentPosition?.classification === 'book')) return true;
  if (!isOriginalPosition && !currentEvaluation) return true;
  return false;
}
