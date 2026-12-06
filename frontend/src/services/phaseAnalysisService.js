/**
 * Phase Analysis Service (Opening / Middlegame / Endgame Segmentation & Metrics)
 * Deterministically segments games into phases, handles queenless middlegames,
 * direct opening-to-endgame transitions, and short/unfinished games.
 * Reuses existing Stockfish evaluations with zero extra engine calls.
 */

import { Chess } from 'chess.js';

const NON_PAWN_VALUES = { q: 9, r: 5, b: 3, n: 3 };
const FILES = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
const MISTAKE_SET = new Set(['inaccuracy', 'mistake', 'blunder', 'miss']);

function countMaterialAndPieces(chess) {
  const board = chess.board();
  const counts = {
    w: { q: 0, r: 0, b: 0, n: 0, p: 0, mat: 0, kingSq: null },
    b: { q: 0, r: 0, b: 0, n: 0, p: 0, mat: 0, kingSq: null }
  };
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const sq = board[r][c];
      if (!sq) continue;
      const side = counts[sq.color];
      if (sq.type === 'k') {
        side.kingSq = `${FILES[c]}${8 - r}`;
      } else {
        side[sq.type]++;
        if (NON_PAWN_VALUES[sq.type]) side.mat += NON_PAWN_VALUES[sq.type];
      }
    }
  }
  return counts;
}

function isEndgameMaterial(counts) {
  const wMat = counts.w.mat;
  const bMat = counts.b.mat;
  const totalMat = wMat + bMat;
  const queensOff = counts.w.q === 0 && counts.b.q === 0;

  // 1. Both sides have low non-pawn material (e.g., <= R+B+N = 11, or Q+N = 12, or 2R+B = 13)
  if (wMat <= 13 && bMat <= 13 && totalMat <= 24) return true;

  // 2. Queens off the board AND total non-pawn material is reduced (avoids classifying 2R+2Minor queenless middlegames as endgames)
  if (queensOff && totalMat <= 20) return true;

  // 3. Opposite-side material imbalance where one side is down to bare king + pawns against modest force
  if (Math.min(wMat, bMat) === 0 && Math.max(wMat, bMat) <= 14) return true;

  return false;
}

function detectEndgameType(counts) {
  const totalQ = counts.w.q + counts.b.q;
  const totalR = counts.w.r + counts.b.r;
  const totalMinor = counts.w.b + counts.b.b + counts.w.n + counts.b.n;

  if (totalQ === 0 && totalR === 0 && totalMinor === 0) return 'Pawn Endgame';
  if (totalQ > 0 && totalR === 0 && totalMinor === 0) return 'Queen Endgame';
  if (totalQ > 0 && totalR === 0 && totalMinor > 0) return 'Queen & Minor Piece Endgame';
  if (totalQ === 0 && totalR > 0 && totalMinor === 0) return 'Rook Endgame';
  if (totalQ === 0 && totalR > 0 && totalMinor > 0) return 'Rook & Minor Piece Endgame';
  if (totalQ === 0 && totalR === 0 && totalMinor > 0) return 'Minor Piece Endgame';
  return 'Complex Endgame';
}

function analyzePawnStructure(chess, color) {
  const board = chess.board();
  const pawnFiles = Array.from({ length: 8 }, () => []);
  const oppPawnFiles = Array.from({ length: 8 }, () => []);

  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const p = board[r][c];
      if (!p || p.type !== 'p') continue;
      const rank = 8 - r;
      if (p.color === color) pawnFiles[c].push(rank);
      else oppPawnFiles[c].push(rank);
    }
  }

  let doubled = 0;
  let isolated = 0;
  let passed = 0;

  for (let f = 0; f < 8; f++) {
    const ranks = pawnFiles[f];
    if (ranks.length === 0) continue;
    if (ranks.length > 1) doubled += ranks.length - 1;

    const hasLeft = f > 0 && pawnFiles[f - 1].length > 0;
    const hasRight = f < 7 && pawnFiles[f + 1].length > 0;
    if (!hasLeft && !hasRight) isolated += ranks.length;

    for (const rank of ranks) {
      let blocked = false;
      for (const adj of [f - 1, f, f + 1]) {
        if (adj < 0 || adj > 7) continue;
        for (const oppRank of oppPawnFiles[adj]) {
          if (color === 'w' ? oppRank > rank : oppRank < rank) {
            blocked = true;
            break;
          }
        }
        if (blocked) break;
      }
      if (!blocked) passed++;
    }
  }

  return { doubled, isolated, passed };
}

function getOpenFiles(chess) {
  const board = chess.board();
  const open = [];
  for (let c = 0; c < 8; c++) {
    let hasPawn = false;
    for (let r = 0; r < 8; r++) {
      const p = board[r][c];
      if (p && p.type === 'p') {
        hasPawn = true;
        break;
      }
    }
    if (!hasPawn) open.push(FILES[c]);
  }
  return open;
}

function evaluateKingSafety(chess, color, kingSq) {
  if (!kingSq) return 'Unknown';
  const file = kingSq[0];
  const rank = Number(kingSq[1]);
  const homeRank = color === 'w' ? 1 : 8;
  const castledSide = (file === 'g' || file === 'h' || file === 'a' || file === 'b' || file === 'c') && Math.abs(rank - homeRank) <= 1;
  if (castledSide) return 'Castled / Sheltered';
  if ((file === 'd' || file === 'e') && Math.abs(rank - homeRank) <= 1) return 'Centralized (Un-castled)';
  return 'Exposed';
}

function evaluateKingActivity(kingSq) {
  if (!kingSq) return 'Unknown';
  const f = FILES.indexOf(kingSq[0]);
  const r = Number(kingSq[1]) - 1;
  const distToCenter = Math.max(Math.abs(f - 3.5), Math.abs(r - 3.5));
  if (distToCenter <= 1.5) return 'Active (Centralized)';
  if (distToCenter <= 2.5) return 'Moderate';
  return 'Passive (Back Rank)';
}

function computePhaseAccuracy(moves) {
  if (!moves.length) return null;
  const sum = moves.reduce((acc, m) => acc + (Number.isFinite(m.accuracy) ? m.accuracy : 100), 0);
  return Math.round((sum / moves.length) * 10) / 10;
}

/**
 * Computes deterministic phase boundaries (Opening / Middlegame / Endgame).
 */
export function detectPhaseBoundaries(positions = []) {
  if (!Array.isArray(positions) || positions.length <= 1) {
    return { openingEndPly: 0, middlegameStartPly: null, middlegameEndPly: null, endgameStartPly: null };
  }

  const totalPlies = positions.length - 1;
  let lastBookPly = 0;
  let endgameStartPly = null;

  for (let i = 1; i <= totalPlies; i++) {
    const pos = positions[i];
    if (pos?.isBook) lastBookPly = i;
    if (endgameStartPly === null && pos?.fen) {
      try {
        const chess = new Chess(pos.fen);
        const counts = countMaterialAndPieces(chess);
        if (isEndgameMaterial(counts)) {
          endgameStartPly = i;
        }
      } catch {
        // Ignore invalid FEN in legacy/partial records
      }
    }
  }

  let openingEndPly = Math.min(totalPlies, Math.max(lastBookPly, Math.min(14, totalPlies)));

  // Direct opening-to-endgame transition (e.g. rapid trades before ply 14)
  if (endgameStartPly !== null && endgameStartPly <= openingEndPly) {
    openingEndPly = Math.max(0, endgameStartPly - 1);
  }

  const hasMiddlegame =
    openingEndPly < totalPlies &&
    (endgameStartPly === null || endgameStartPly > openingEndPly + 1);

  const middlegameStartPly = hasMiddlegame ? openingEndPly + 1 : null;
  const middlegameEndPly = hasMiddlegame
    ? (endgameStartPly !== null ? endgameStartPly - 1 : totalPlies)
    : null;

  return {
    openingEndPly,
    middlegameStartPly,
    middlegameEndPly,
    endgameStartPly
  };
}

/**
 * Analyzes Middlegame and Endgame phases using existing Stockfish evaluations
 * and deterministic chess.js positional heuristics.
 */
export function analyzeGamePhases(positions = []) {
  const boundaries = detectPhaseBoundaries(positions);
  const totalPlies = Math.max(0, positions.length - 1);

  // --- MIDDLEGAME ---
  const mgPresent = boundaries.middlegameStartPly !== null;
  let middlegame = {
    present: false,
    accuracy: { white: null, black: null },
    metrics: null,
    openFiles: [],
    keyPlans: { white: [], black: [] },
    positionalMistakes: [],
    missedAttacks: []
  };

  if (mgPresent) {
    const mgMoves = positions.slice(boundaries.middlegameStartPly, boundaries.middlegameEndPly + 1);
    const samplePly = Math.min(totalPlies, Math.floor((boundaries.middlegameStartPly + boundaries.middlegameEndPly) / 2));
    const sampleFen = positions[samplePly]?.fen;
    let metrics = null;
    let openFiles = [];
    const whitePlans = [];
    const blackPlans = [];

    if (sampleFen) {
      try {
        const chess = new Chess(sampleFen);
        const counts = countMaterialAndPieces(chess);
        const wPawns = analyzePawnStructure(chess, 'w');
        const bPawns = analyzePawnStructure(chess, 'b');
        openFiles = getOpenFiles(chess);

        metrics = {
          white: {
            kingSafety: evaluateKingSafety(chess, 'w', counts.w.kingSq),
            pawnStructure: wPawns,
            pieceCount: counts.w.q + counts.w.r + counts.w.b + counts.w.n
          },
          black: {
            kingSafety: evaluateKingSafety(chess, 'b', counts.b.kingSq),
            pawnStructure: bPawns,
            pieceCount: counts.b.q + counts.b.r + counts.b.b + counts.b.n
          },
          source: 'heuristic'
        };

        if (openFiles.length > 0) {
          whitePlans.push(`Contest open file(s) ${openFiles.join(', ')} with rooks.`);
          blackPlans.push(`Contest open file(s) ${openFiles.join(', ')} with rooks.`);
        }
        if (bPawns.isolated > 0) whitePlans.push('Target Black isolated pawn weaknesses.');
        if (wPawns.isolated > 0) blackPlans.push('Target White isolated pawn weaknesses.');
        if (metrics.white.kingSafety !== 'Castled / Sheltered') whitePlans.push('Improve king safety before opening the center.');
        if (metrics.black.kingSafety !== 'Castled / Sheltered') blackPlans.push('Improve king safety before opening the center.');
      } catch {
        // Skip heuristic snapshot if FEN unavailable
      }
    }

    const positionalMistakes = mgMoves
      .filter((m) => MISTAKE_SET.has(m.classification) && !m.missedTactic && (!m.hangingPieces || m.hangingPieces.length === 0))
      .slice(0, 5)
      .map((m) => ({
        ply: m.ply,
        moveNumber: m.moveNumber || Math.ceil(m.ply / 2),
        side: m.isWhite ? 'white' : 'black',
        san: m.san,
        bestSan: m.bestMove?.san || null,
        cpLoss: m.cpLoss ?? 0,
        source: 'engine'
      }));

    const missedAttacks = mgMoves
      .filter((m) => (m.cpLoss ?? 0) >= 120 && (m.bestMove?.san?.includes('+') || m.bestMove?.san?.includes('x')))
      .slice(0, 4)
      .map((m) => ({
        ply: m.ply,
        moveNumber: m.moveNumber || Math.ceil(m.ply / 2),
        side: m.isWhite ? 'white' : 'black',
        san: m.san,
        bestSan: m.bestMove?.san,
        swingCp: m.cpLoss ?? 0,
        source: 'engine'
      }));

    middlegame = {
      present: true,
      accuracy: {
        white: computePhaseAccuracy(mgMoves.filter((m) => m.isWhite)),
        black: computePhaseAccuracy(mgMoves.filter((m) => !m.isWhite))
      },
      metrics,
      openFiles,
      keyPlans: { white: whitePlans, black: blackPlans },
      positionalMistakes,
      missedAttacks
    };
  }

  // --- ENDGAME ---
  const egPresent = boundaries.endgameStartPly !== null && boundaries.endgameStartPly <= totalPlies;
  let endgame = {
    present: false,
    endgameType: null,
    accuracy: { white: null, black: null },
    metrics: null,
    conversionMistakes: [],
    missedChances: []
  };

  if (egPresent) {
    const egMoves = positions.slice(boundaries.endgameStartPly);
    const startFen = positions[boundaries.endgameStartPly]?.fen;
    let endgameType = 'Endgame';
    let metrics = null;

    if (startFen) {
      try {
        const chess = new Chess(startFen);
        const counts = countMaterialAndPieces(chess);
        endgameType = detectEndgameType(counts);
        metrics = {
          white: {
            kingActivity: evaluateKingActivity(counts.w.kingSq),
            passedPawns: analyzePawnStructure(chess, 'w').passed,
            pawnWeaknesses: analyzePawnStructure(chess, 'w').isolated + analyzePawnStructure(chess, 'w').doubled
          },
          black: {
            kingActivity: evaluateKingActivity(counts.b.kingSq),
            passedPawns: analyzePawnStructure(chess, 'b').passed,
            pawnWeaknesses: analyzePawnStructure(chess, 'b').isolated + analyzePawnStructure(chess, 'b').doubled
          },
          source: 'heuristic'
        };
      } catch {
        // Ignore invalid FEN
      }
    }

    const conversionMistakes = [];
    const missedChances = [];

    for (const m of egMoves) {
      const moverSign = m.isWhite ? 1 : -1;
      const beforeMoverCp = (m.scoreBefore ?? 0) * moverSign;
      const afterMoverCp = (m.scoreAfter ?? m.score ?? 0) * moverSign;

      if (beforeMoverCp >= 200 && afterMoverCp <= 50 && MISTAKE_SET.has(m.classification)) {
        conversionMistakes.push({
          ply: m.ply,
          moveNumber: m.moveNumber || Math.ceil(m.ply / 2),
          side: m.isWhite ? 'white' : 'black',
          san: m.san,
          bestSan: m.bestMove?.san || null,
          evalBeforeCp: m.scoreBefore ?? 0,
          evalAfterCp: m.score ?? 0,
          source: 'engine'
        });
      }

      if (m.classification === 'miss') {
        missedChances.push({
          ply: m.ply,
          moveNumber: m.moveNumber || Math.ceil(m.ply / 2),
          side: m.isWhite ? 'white' : 'black',
          san: m.san,
          bestSan: m.bestMove?.san || null,
          type: 'missed_win',
          source: 'engine'
        });
      } else if (Math.abs(beforeMoverCp) <= 80 && afterMoverCp <= -200 && MISTAKE_SET.has(m.classification)) {
        missedChances.push({
          ply: m.ply,
          moveNumber: m.moveNumber || Math.ceil(m.ply / 2),
          side: m.isWhite ? 'white' : 'black',
          san: m.san,
          bestSan: m.bestMove?.san || null,
          type: 'missed_draw',
          source: 'engine'
        });
      }
    }

    endgame = {
      present: true,
      endgameType,
      accuracy: {
        white: computePhaseAccuracy(egMoves.filter((m) => m.isWhite)),
        black: computePhaseAccuracy(egMoves.filter((m) => !m.isWhite))
      },
      metrics,
      conversionMistakes: conversionMistakes.slice(0, 5),
      missedChances: missedChances.slice(0, 5)
    };
  }

  return {
    boundaries,
    middlegame,
    endgame
  };
}
