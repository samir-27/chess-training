/**
 * Opening Analysis Service
 * Derives opening name, variation, local-book coverage, first deviation,
 * opening-phase accuracy, and opening mistakes from analyzed positions.
 * Performs zero additional Stockfish searches.
 */

const MISTAKE_CLASSIFICATIONS = new Set(['inaccuracy', 'mistake', 'blunder', 'miss']);

function splitOpeningName(fullName) {
  if (!fullName || typeof fullName !== 'string') {
    return { name: null, variation: null };
  }
  const colonIdx = fullName.indexOf(':');
  if (colonIdx > 0) {
    return {
      name: fullName.slice(0, colonIdx).trim(),
      variation: fullName.slice(colonIdx + 1).trim() || null
    };
  }
  const commaIdx = fullName.indexOf(',');
  if (commaIdx > 0) {
    return {
      name: fullName.slice(0, commaIdx).trim(),
      variation: fullName.slice(commaIdx + 1).trim() || null
    };
  }
  return { name: fullName.trim(), variation: null };
}

function summarizeExitEvaluation(pos) {
  if (!pos) {
    return { whiteCp: 0, mate: null, verdict: 'No opening evaluation available.', source: 'engine' };
  }
  if (pos.mate !== null && pos.mate !== undefined) {
    const side = pos.mate === 0
      ? ((pos.score ?? 0) >= 0 ? 'White' : 'Black')
      : (pos.mate > 0 ? 'White' : 'Black');
    return {
      whiteCp: pos.score ?? (pos.mate > 0 ? 10000 : -10000),
      mate: pos.mate,
      verdict: `${side} already has a decisive tactical advantage out of the opening.`,
      source: 'engine'
    };
  }
  const cp = Number(pos.score ?? 0);
  if (Math.abs(cp) <= 50) {
    return { whiteCp: cp, mate: null, verdict: 'Balanced position out of the opening.', source: 'engine' };
  }
  if (cp > 150) {
    return { whiteCp: cp, mate: null, verdict: 'White emerged with a clear opening advantage.', source: 'engine' };
  }
  if (cp > 50) {
    return { whiteCp: cp, mate: null, verdict: 'White emerged slightly better out of the opening.', source: 'engine' };
  }
  if (cp < -150) {
    return { whiteCp: cp, mate: null, verdict: 'Black emerged with a clear opening advantage.', source: 'engine' };
  }
  return { whiteCp: cp, mate: null, verdict: 'Black emerged slightly better out of the opening.', source: 'engine' };
}

function computePhaseAccuracy(moves) {
  if (!moves.length) return null;
  const total = moves.reduce((sum, m) => sum + (Number.isFinite(m.accuracy) ? m.accuracy : 100), 0);
  return Math.round((total / moves.length) * 10) / 10;
}

/**
 * Generates an opening analysis report from already-evaluated game positions.
 *
 * @param {Array} positions - Analyzed positions array from analyzePgnGame (ply 0..N)
 * @param {Object} [options]
 * @param {Object|null} [options.gameOpening] - Top-level opening { eco, name }
 * @param {number|null} [options.openingEndPly] - Optional explicit opening boundary ply
 * @returns {Object} Structured opening analysis
 */
export function analyzeOpeningPhase(positions = [], { gameOpening = null, openingEndPly = null } = {}) {
  if (!Array.isArray(positions) || positions.length <= 1) {
    return {
      eco: gameOpening?.eco || null,
      name: gameOpening?.name || null,
      variation: null,
      lastBookPly: 0,
      openingEndPly: 0,
      firstDeviation: null,
      openingAccuracy: { white: null, black: null },
      openingMistakes: [],
      exitEvaluation: summarizeExitEvaluation(null),
      bookCoverageNote: 'No moves available to evaluate opening play.'
    };
  }

  const totalPlies = positions.length - 1;
  let lastBookPly = 0;
  let deepestEco = gameOpening?.eco || null;
  let deepestOpeningName = gameOpening?.name || null;

  for (let i = 1; i <= totalPlies; i++) {
    const pos = positions[i];
    if (pos?.isBook) {
      lastBookPly = i;
      if (pos.eco) deepestEco = pos.eco;
      if (pos.opening) deepestOpeningName = pos.opening;
    }
  }

  const resolvedEndPly = Number.isInteger(openingEndPly)
    ? Math.max(0, Math.min(totalPlies, openingEndPly))
    : Math.min(totalPlies, Math.max(lastBookPly, Math.min(14, totalPlies)));

  const openingMoves = positions.slice(1, resolvedEndPly + 1);
  const whiteOpeningMoves = openingMoves.filter((m) => m.isWhite);
  const blackOpeningMoves = openingMoves.filter((m) => !m.isWhite);

  // First deviation from the local opening book (never labeled as a theoretical novelty)
  let firstDeviation = null;
  for (let i = 1; i <= totalPlies; i++) {
    const pos = positions[i];
    if (pos && !pos.isBook && pos.mate !== 0) {
      // Only consider moves within opening scope (up to resolvedEndPly or right after lastBookPly)
      if (i <= resolvedEndPly || i === lastBookPly + 1) {
        const isEngineMistake = MISTAKE_CLASSIFICATIONS.has(pos.classification);
        firstDeviation = {
          ply: pos.ply,
          moveNumber: pos.moveNumber || Math.ceil(pos.ply / 2),
          side: pos.isWhite ? 'white' : 'black',
          san: pos.san,
          evalAfterCp: pos.score ?? 0,
          mateAfter: pos.mate ?? null,
          classification: pos.classification || null,
          isEngineMistake,
          note: isEngineMistake
            ? `${pos.san} left the local opening book and lost evaluation (${pos.classification}).`
            : `${pos.san} is the first move outside the local opening book; it remains playable by engine evaluation.`,
          source: 'engine'
        };
      }
      break;
    }
  }

  const openingMistakes = openingMoves
    .filter((pos) => !pos.isBook && MISTAKE_CLASSIFICATIONS.has(pos.classification))
    .map((pos) => ({
      ply: pos.ply,
      moveNumber: pos.moveNumber || Math.ceil(pos.ply / 2),
      side: pos.isWhite ? 'white' : 'black',
      san: pos.san,
      bestSan: pos.bestMove?.san || null,
      classification: pos.classification,
      cpLoss: pos.cpLoss ?? 0,
      source: 'engine'
    }));

  const { name, variation } = splitOpeningName(deepestOpeningName);
  const exitPos = positions[resolvedEndPly] || positions[totalPlies];

  return {
    eco: deepestEco,
    name,
    variation,
    lastBookPly,
    openingEndPly: resolvedEndPly,
    firstDeviation,
    openingAccuracy: {
      white: computePhaseAccuracy(whiteOpeningMoves),
      black: computePhaseAccuracy(blackOpeningMoves)
    },
    openingMistakes,
    exitEvaluation: summarizeExitEvaluation(exitPos),
    bookCoverageNote:
      'Book status reflects coverage in the local ECO opening book, not a master-game novelty database. Out-of-book moves are flagged as mistakes only when confirmed by Stockfish evaluation.'
  };
}
