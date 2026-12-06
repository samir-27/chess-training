/**
 * Critical Moments Selection & Explanation Service
 * Selects the 3-6 most decisive turning points in a game using Stockfish evaluations,
 * accounts for mate swings, deduplicates adjacent tactical sequences, and attaches
 * practical beginner/intermediate lessons with clear engine vs. heuristic provenance.
 */

function scoreMomentPriority(pos) {
  let priority = 0;
  if (pos.missedTactic || pos.classification === 'miss') priority = Math.max(priority, 100);
  if (pos.classification === 'blunder') priority = Math.max(priority, 90);
  if (pos.classification === 'brilliant' || pos.classification === 'great') priority = Math.max(priority, 80);

  // Forced mate transitions (non-terminal)
  const mateSwing = (pos.mateBefore !== null && pos.mateBefore !== undefined) ||
    (pos.mate !== null && pos.mate !== undefined && pos.mate !== 0);
  if (mateSwing && pos.classification !== 'best') {
    priority = Math.max(priority, 75);
  }

  const cpLoss = Number(pos.cpLossRaw ?? pos.cpLoss ?? 0);
  const winLoss = Number(pos.winLoss ?? 0);
  if (cpLoss >= 120 || winLoss >= 12) {
    priority = Math.max(priority, 60 + Math.min(25, Math.floor(cpLoss / 40)));
  }

  return priority;
}

function buildLesson(pos, motifs) {
  if (pos.missedTactic || pos.classification === 'miss') {
    return 'When you hold a decisive advantage, pause to check forcing moves (checks, captures, and mate threats) before settling for a quiet move.';
  }
  if (motifs.includes('fork') || motifs.includes('pin') || motifs.includes('skewer') || motifs.includes('discovered_check')) {
    return `Watch for ${motifs.map((m) => m.replace(/_/g, ' ')).join(' / ')} geometry around undefended pieces and the king.`;
  }
  if (pos.classification === 'brilliant') {
    return 'A sound sacrifice is justified when the opponent’s king safety or piece coordination collapses faster than material can be consolidated.';
  }
  if (pos.classification === 'great') {
    return 'In sharp positions with only one good move, calculate opponent replies carefully before committing.';
  }
  if (Array.isArray(pos.hangingPieces) && pos.hangingPieces.length > 0) {
    return 'Perform a quick blunder-check before moving: verify none of your pieces are left undefended.';
  }
  return 'Compare your candidate move against the opponent’s sharpest reply to avoid unnecessary evaluation swings.';
}

/**
 * Selects up to `maxMoments` (default 6) critical turning points chronologically.
 *
 * @param {Array} positions - Analyzed positions array from analyzePgnGame
 * @param {Object} [tacticalSummary] - Output from analyzeTacticalMotifs
 * @param {Object} [options]
 * @returns {Array} Critical moment objects
 */
export function selectCriticalMoments(positions = [], tacticalSummary = null, { maxMoments = 6 } = {}) {
  if (!Array.isArray(positions) || positions.length <= 1) return [];

  const playedMotifMap = new Map((tacticalSummary?.motifsPlayed || []).map((m) => [m.ply, m.motifs]));
  const missedMotifMap = new Map((tacticalSummary?.motifsMissed || []).map((m) => [m.ply, m.motifs]));

  const candidates = [];
  for (let i = 1; i < positions.length; i++) {
    const pos = positions[i];
    const prev = positions[i - 1];
    if (!pos || !prev || pos.isBook || pos.score === null) continue;

    const priority = scoreMomentPriority(pos);
    if (priority === 0) continue;

    candidates.push({ pos, prev, priority });
  }

  // Sort by priority descending, deduplicate consecutive plies from the same tactical sequence
  candidates.sort((a, b) => b.priority - a.priority || a.pos.ply - b.pos.ply);

  const selected = [];
  for (const cand of candidates) {
    if (selected.length >= maxMoments) break;
    const isAdjacentDuplicate = selected.some((chosen) => Math.abs(chosen.pos.ply - cand.pos.ply) <= 1);
    if (isAdjacentDuplicate) continue;
    selected.push(cand);
  }

  // Sort chronologically for timeline presentation
  selected.sort((a, b) => a.pos.ply - b.pos.ply);

  return selected.map(({ pos, prev }) => {
    const playedMotifs = playedMotifMap.get(pos.ply) || [];
    const missedMotifs = missedMotifMap.get(pos.ply) || [];
    const combinedMotifs = [...new Set([...playedMotifs, ...missedMotifs])];
    const bestContinuation = (prev.lines?.[0]?.continuationSan || []).slice(0, 6);

    return {
      ply: pos.ply,
      moveNumber: pos.moveNumber || Math.ceil(pos.ply / 2),
      side: pos.isWhite ? 'white' : 'black',
      fenBefore: prev.fen,
      playedSan: pos.san,
      bestSan: pos.bestMove?.san || pos.san,
      evalBefore: {
        cp: pos.scoreBefore ?? prev.score ?? 0,
        mate: pos.mateBefore ?? prev.mate ?? null
      },
      evalAfter: {
        cp: pos.scoreAfter ?? pos.score ?? 0,
        mate: pos.mate ?? null
      },
      classification: pos.classification,
      bestContinuation,
      motifs: combinedMotifs,
      explanation: pos.explanation || `Move ${pos.san} shifted the evaluation.`,
      lesson: buildLesson(pos, combinedMotifs),
      source: 'engine',
      lessonSource: 'heuristic'
    };
  });
}
