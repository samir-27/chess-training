/**
 * Chess Game Analysis Engine
 * Primary analysis uses the bundled local Stockfish UCI engine.
 * Evaluates games move-by-move, classifies each move into Lichess standard categories,
 * generates 2-3 engine continuation lines, ACPL, and accuracy.
 */

import { Chess } from 'chess.js';
import { StockfishPool, STOCKFISH_SEARCH, normalizeSearchOptions, getOptimalPoolSize } from './stockfishEngine.js';
import { isOpeningBookMove } from './openingBookService.js';
import { analyzeOpeningPhase } from './openingAnalysisService.js';
import { analyzeTacticalMotifs, TACTICAL_FILTER_VERSION } from './tacticalMotifService.js';
import { analyzeGamePhases } from './phaseAnalysisService.js';
import { selectCriticalMoments } from './criticalMomentsService.js';
import { createHybridEvalSession, queryHybridLichessEval, normalizeCastlingUci } from './lichessEvalClient.js';

// Move Classification Types
export const Classification = {
  BRILLIANT: 'brilliant',   // !! Cyan
  GREAT: 'great',           // ! Sky Blue
  BEST: 'best',             // ★ Emerald
  EXCELLENT: 'excellent',   // Green
  GOOD: 'good',             // Slate
  BOOK: 'book',             // 📖 Amber/Gold
  INACCURACY: 'inaccuracy', // ?! Yellow
  MISTAKE: 'mistake',       // ? Orange
  MISS: 'miss',             // ❌ Crimson
  BLUNDER: 'blunder'        // ?? Red
};

export const CLASSIFICATION_META = {
  [Classification.BRILLIANT]: {
    label: 'Brilliant',
    symbol: '!!',
    badgeColor: 'bg-cyan-500/20 text-cyan-300 border-cyan-500/40',
    dotColor: '#06b6d4',
    description: 'A spectacular tactical sacrifice that maintains a decisive winning advantage.'
  },
  [Classification.GREAT]: {
    label: 'Great Move',
    symbol: '!',
    badgeColor: 'bg-sky-500/20 text-sky-300 border-sky-500/40',
    dotColor: '#38bdf8',
    description: 'A sharp and crucial continuation that preserves the initiative.'
  },
  [Classification.BEST]: {
    label: 'Best Move',
    symbol: '★',
    badgeColor: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40',
    dotColor: '#10b981',
    description: 'The optimal choice identified by engine evaluation.'
  },
  [Classification.EXCELLENT]: {
    label: 'Excellent',
    symbol: '✓',
    badgeColor: 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20',
    dotColor: '#34d399',
    description: 'An almost equally strong alternative that retains the evaluation.'
  },
  [Classification.GOOD]: {
    label: 'Good Move',
    symbol: '•',
    badgeColor: 'bg-slate-700/40 text-slate-300 border-slate-600/40',
    dotColor: '#94a3b8',
    description: 'A solid, natural, and playable continuation.'
  },
  [Classification.BOOK]: {
    label: 'Book Move',
    symbol: '📖',
    badgeColor: 'bg-amber-500/20 text-amber-300 border-amber-500/40',
    dotColor: '#f59e0b',
    description: 'Standard opening theoretical move.'
  },
  [Classification.INACCURACY]: {
    label: 'Inaccuracy',
    symbol: '?!',
    badgeColor: 'bg-yellow-500/20 text-yellow-300 border-yellow-500/40',
    dotColor: '#eab308',
    description: 'A slight sub-optimal choice that cedes minor advantage (50-100 cp loss).'
  },
  [Classification.MISTAKE]: {
    label: 'Mistake',
    symbol: '?',
    badgeColor: 'bg-orange-500/20 text-orange-300 border-orange-500/40',
    dotColor: '#f97316',
    description: 'A clear mistake that significantly weakens the position (100-200 cp loss).'
  },
  [Classification.MISS]: {
    label: 'Missed Win',
    symbol: '❌',
    badgeColor: 'bg-rose-500/20 text-rose-300 border-rose-500/40',
    dotColor: '#f43f5e',
    description: 'Missed a winning tactical sequence or decisive checkmate.'
  },
  [Classification.BLUNDER]: {
    label: 'Blunder',
    symbol: '??',
    badgeColor: 'bg-red-500/25 text-red-300 border-red-500/50',
    dotColor: '#ef4444',
    description: 'A critical blunder that turns the game around (>200 cp loss).'
  }
};

// Piece values in centipawns
const PIECE_VALUES = {
  p: 100,
  n: 320,
  b: 330,
  r: 500,
  q: 900,
  k: 20000
};

// Piece-Square Tables (White perspective, row 0 is rank 8, row 7 is rank 1)
const PAWN_PST = [
  0,  0,  0,  0,  0,  0,  0,  0,
  50, 50, 50, 50, 50, 50, 50, 50,
  10, 10, 20, 30, 30, 20, 10, 10,
   5,  5, 10, 25, 25, 10,  5,  5,
   0,  0,  0, 20, 20,  0,  0,  0,
   5, -5,-10,  0,  0,-10, -5,  5,
   5, 10, 10,-20,-20, 10, 10,  5,
   0,  0,  0,  0,  0,  0,  0,  0
];

const KNIGHT_PST = [
  -50,-40,-30,-30,-30,-30,-40,-50,
  -40,-20,  0,  0,  0,  0,-20,-40,
  -30,  0, 10, 15, 15, 10,  0,-30,
  -30,  5, 15, 20, 20, 15,  5,-30,
  -30,  0, 15, 20, 20, 15,  0,-30,
  -30,  5, 10, 15, 15, 10,  5,-30,
  -40,-20,  0,  5,  5,  0,-20,-40,
  -50,-40,-30,-30,-30,-30,-40,-50
];

const BISHOP_PST = [
  -20,-10,-10,-10,-10,-10,-10,-20,
  -10,  0,  0,  0,  0,  0,  0,-10,
  -10,  0,  5, 10, 10,  5,  0,-10,
  -10,  5,  5, 10, 10,  5,  5,-10,
  -10,  0, 10, 10, 10, 10,  0,-10,
  -10, 10, 10, 10, 10, 10, 10,-10,
  -10,  5,  0,  0,  0,  0,  5,-10,
  -20,-10,-10,-10,-10,-10,-10,-20
];

const ROOK_PST = [
   0,  0,  0,  0,  0,  0,  0,  0,
   5, 10, 10, 10, 10, 10, 10,  5,
  -5,  0,  0,  0,  0,  0,  0, -5,
  -5,  0,  0,  0,  0,  0,  0, -5,
  -5,  0,  0,  0,  0,  0,  0, -5,
  -5,  0,  0,  0,  0,  0,  0, -5,
  -5,  0,  0,  0,  0,  0,  0, -5,
   0,  0,  0,  5,  5,  0,  0,  0
];

const QUEEN_PST = [
  -20,-10,-10, -5, -5,-10,-10,-20,
  -10,  0,  0,  0,  0,  0,  0,-10,
  -10,  0,  5,  5,  5,  5,  0,-10,
   -5,  0,  5,  5,  5,  5,  0, -5,
    0,  0,  5,  5,  5,  5,  0, -5,
  -10,  5,  5,  5,  5,  5,  0,-10,
  -10,  0,  5,  0,  0,  0,  0,-10,
  -20,-10,-10, -5, -5,-10,-10,-20
];

const KING_PST_MID = [
  -30,-40,-40,-50,-50,-40,-40,-30,
  -30,-40,-40,-50,-50,-40,-40,-30,
  -30,-40,-40,-50,-50,-40,-40,-30,
  -30,-40,-40,-50,-50,-40,-40,-30,
  -20,-30,-30,-40,-40,-30,-30,-20,
  -10,-20,-20,-20,-20,-20,-20,-10,
   20, 20,  0,  0,  0,  0, 20, 20,
   20, 30, 10,  0,  0, 10, 30, 20
];

/**
 * Local symmetric position evaluator fallback
 */
export function evaluatePosition(chess) {
  let score = 0;
  const board = chess.board();

  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const piece = board[r][c];
      if (!piece) continue;

      const val = PIECE_VALUES[piece.type] || 0;
      const squareIdx = r * 8 + c;
      const flippedIdx = (7 - r) * 8 + c;

      let pst = 0;
      if (piece.type === 'p') pst = piece.color === 'w' ? PAWN_PST[squareIdx] : PAWN_PST[flippedIdx];
      else if (piece.type === 'n') pst = piece.color === 'w' ? KNIGHT_PST[squareIdx] : KNIGHT_PST[flippedIdx];
      else if (piece.type === 'b') pst = piece.color === 'w' ? BISHOP_PST[squareIdx] : BISHOP_PST[flippedIdx];
      else if (piece.type === 'r') pst = piece.color === 'w' ? ROOK_PST[squareIdx] : ROOK_PST[flippedIdx];
      else if (piece.type === 'q') pst = piece.color === 'w' ? QUEEN_PST[squareIdx] : QUEEN_PST[flippedIdx];
      else if (piece.type === 'k') pst = piece.color === 'w' ? KING_PST_MID[squareIdx] : KING_PST_MID[flippedIdx];

      if (piece.color === 'w') {
        score += (val + pst);
      } else {
        score -= (val + pst);
      }
    }
  }

  // Check state
  if (chess.inCheck()) {
    if (chess.moves().length === 0) {
      return chess.turn() === 'w' ? -10000 : 10000;
    }
    score += chess.turn() === 'w' ? -35 : 35;
  }

  return score;
}

function findHangingPieces(chess, color) {
  const pieces = [];
  const opponent = color === 'w' ? 'b' : 'w';
  const board = chess.board();

  for (let row = 0; row < 8; row++) {
    for (let column = 0; column < 8; column++) {
      const piece = board[row][column];
      if (!piece || piece.color !== color || piece.type === 'k') continue;

      const square = `${String.fromCharCode(97 + column)}${8 - row}`;
      const attacked = chess.attackers(square, opponent).length > 0;
      const defended = chess.attackers(square, color).length > 0;
      if (attacked && !defended) pieces.push({ square, piece: piece.type });
    }
  }
  return pieces;
}

/**
 * Minimax local search returning top 3 engine lines
 */
export function findBestMove(chess, depth = 2, multiPv = 3) {
  const isWhite = chess.turn() === 'w';
  const moves = chess.moves({ verbose: true });

  if (moves.length === 0) {
    return {
      bestMove: null,
      bestScore: chess.isCheckmate() ? (isWhite ? -10000 : 10000) : 0,
      lines: []
    };
  }

  const scoredMoves = [];

  for (const move of moves) {
    chess.move(move);
    const score = minimax(chess, depth - 1, -Infinity, Infinity, !isWhite);
    chess.undo();
    scoredMoves.push({ move, score });
  }

  if (isWhite) {
    scoredMoves.sort((a, b) => b.score - a.score);
  } else {
    scoredMoves.sort((a, b) => a.score - b.score);
  }

  const clampedMultiPv = Math.max(1, Math.min(3, Number(multiPv) || 3));
  const topMoves = scoredMoves.slice(0, clampedMultiPv);
  const lines = topMoves.map((item, idx) => ({
    id: idx + 1,
    cp: item.score,
    mate: Math.abs(item.score) >= 9000 ? (item.score > 0 ? 1 : -1) : null,
    bestMoveUci: `${item.move.from}${item.move.to}${item.move.promotion || ''}`,
    bestMoveSan: item.move.san,
    continuationSan: [item.move.san],
    movesText: item.move.san
  }));

  return {
    bestMove: topMoves[0].move,
    bestScore: topMoves[0].score,
    lines
  };
}

function minimax(chess, depth, alpha, beta, isMaximizing) {
  if (depth === 0) {
    return evaluatePosition(chess);
  }

  const moves = chess.moves({ verbose: true });
  if (moves.length === 0) {
    if (chess.inCheck()) {
      return chess.turn() === 'w' ? -10000 : 10000;
    }
    return 0;
  }

  if (isMaximizing) {
    let maxEval = -Infinity;
    for (const move of moves) {
      chess.move(move);
      const evalScore = minimax(chess, depth - 1, alpha, beta, false);
      chess.undo();
      maxEval = Math.max(maxEval, evalScore);
      alpha = Math.max(alpha, evalScore);
      if (beta <= alpha) break;
    }
    return maxEval;
  } else {
    let minEval = Infinity;
    for (const move of moves) {
      chess.move(move);
      const evalScore = minimax(chess, depth - 1, alpha, beta, true);
      chess.undo();
      minEval = Math.min(minEval, evalScore);
      beta = Math.min(beta, evalScore);
      if (beta <= alpha) break;
    }
    return minEval;
  }
}

export function evaluateMovePlayed(chessBefore, movePlayed, depth = 2) {
  const isWhite = chessBefore.turn() === 'w';
  const testChess = new Chess(chessBefore.fen());
  testChess.move(movePlayed);

  if (testChess.isGameOver()) {
    if (testChess.isCheckmate()) {
      return isWhite ? 10000 : -10000;
    }
    return 0;
  }

  return minimax(testChess, depth - 1, -Infinity, Infinity, !isWhite);
}

/**
 * Normalizes any evaluation (centipawns or mate) to a unified White-perspective score in centipawns.
 * White advantage is positive (+), Black advantage is negative (-).
 * Forced mates are mapped smoothly to the range [9000, 10000] and [-10000, -9000].
 */
export function normalizeEvaluationToWhiteCp(evaluation) {
  if (evaluation === null || evaluation === undefined) return 0;
  if (typeof evaluation === 'number') return evaluation;

  const isMate = evaluation.type === 'mate' || (evaluation.mate !== null && evaluation.mate !== undefined);
  if (isMate) {
    const rawMate = evaluation.type === 'mate' ? evaluation.value : evaluation.mate;
    if (rawMate === 0) {
      if (evaluation.whiteCp !== undefined && evaluation.whiteCp !== null) {
        return Math.max(-10000, Math.min(10000, Number(evaluation.whiteCp)));
      }
      if (evaluation.turn === 'w') return -10000;
      if (evaluation.turn === 'b') return 10000;
      return 0;
    }
    if (rawMate > 0) {
      // White has forced mate in `rawMate` moves (shorter mate = higher score)
      return 10000 - Math.min(Math.abs(rawMate), 100) * 10;
    } else {
      // Black has forced mate in |rawMate| moves (shorter mate = lower/more negative score)
      return -10000 + Math.min(Math.abs(rawMate), 100) * 10;
    }
  }

  const cp = evaluation.whiteCp ?? evaluation.value ?? evaluation.score ?? evaluation.cp ?? 0;
  return Math.max(-10000, Math.min(10000, Number(cp)));
}

/**
 * Converts centipawn score to Win Probability Percentage [0, 100] from White's perspective
 * Uses standard logistic curve: 1 / (1 + exp(-0.0035 * cp))
 */
export function centipawnsToWinChance(cp) {
  if (cp === null || cp === undefined) return 50;
  if (cp >= 10000) return 100;
  if (cp <= -10000) return 0;
  const clampedCp = Math.max(-2000, Math.min(2000, Number(cp)));
  return Math.max(0, Math.min(100, 100 / (1 + Math.exp(-0.0035 * clampedCp))));
}

/**
 * Calculates Expected Points [0, 1] for an evaluation from the specified player's perspective.
 * When moveColour is 'w', returns White's expected points [0, 1].
 * When moveColour is 'b', returns Black's expected points (1 - White's expected points) [0, 1].
 */
export function getExpectedPoints(evaluation, options = {}) {
  const settings = typeof options === 'string' ? { moveColour: options } : options;
  const centipawnGradient = settings.centipawnGradient || 0.00368208;
  const moveColour = settings.moveColour || settings.moverColor || 'w';
  const isWhite = moveColour === 'w' || moveColour === 'white';

  const isMate = evaluation?.type === 'mate' || (evaluation?.mate !== null && evaluation?.mate !== undefined);
  if (isMate) {
    const mateVal = evaluation?.type === 'mate' ? evaluation.value : evaluation.mate;
    if (mateVal === 0) {
      // Mate on the board: whiteCp is authoritative if provided, otherwise infer from turn
      let whiteWon;
      if (evaluation.whiteCp !== undefined && evaluation.whiteCp !== null) {
        whiteWon = Number(evaluation.whiteCp) > 0;
      } else if (evaluation.turn === 'w' || evaluation.turn === 'b') {
        whiteWon = evaluation.turn === 'b';
      } else {
        return 0.5;
      }
      return (isWhite ? whiteWon : !whiteWon) ? 1.0 : 0.0;
    }
    const whiteWinning = mateVal > 0;
    return (isWhite ? whiteWinning : !whiteWinning) ? 1.0 : 0.0;
  }

  const whiteCp = normalizeEvaluationToWhiteCp(evaluation);
  const clampedCp = Math.max(-2000, Math.min(2000, whiteCp));
  const whiteExp = 1 / (1 + Math.exp(-centipawnGradient * clampedCp));

  return isWhite ? whiteExp : (1 - whiteExp);
}

/**
 * Calculates Expected Points Loss for the moving player [0, 1].
 * Guaranteed strictly symmetrical for White and Black.
 * If the played move maintains or improves expected points, returns 0.
 */
export function getExpectedPointsLoss(previousEvaluation, currentEvaluation, moveColour) {
  const isWhite = moveColour === 'w' || moveColour === 'white';
  const moverCol = isWhite ? 'w' : 'b';

  const prevExp = getExpectedPoints(previousEvaluation, { moveColour: moverCol });
  const currExp = getExpectedPoints(currentEvaluation, { moveColour: moverCol });

  const loss = prevExp - currExp;
  return Math.max(0, Math.min(1, loss));
}

/**
 * Calculates Move Accuracy Score from expected points loss [0, 100].
 * Standard formula: 103.16 * exp(-4 * loss) - 3.17, clamped between 0 and 100.
 */
export function calculateMoveAccuracy(loss = 0) {
  const normalizedLoss = loss > 1 ? loss / 100 : Math.max(0, Number(loss) || 0);
  const acc = 103.16 * Math.exp(-4 * normalizedLoss) - 3.17;
  return Math.max(0, Math.min(100, Math.round(acc * 10) / 10));
}

/**
 * Calculates centipawn loss for ACPL tracking, capped at 1000 centipawns to avoid
 * forced-mate transitions artificially blowing up the game's overall ACPL.
 */
export function calculateCentipawnLoss(scoreBefore, scorePlayed, isWhite, mateBefore = null, matePlayed = null) {
  const normBefore = normalizeEvaluationToWhiteCp({ whiteCp: scoreBefore, mate: mateBefore });
  const normPlayed = normalizeEvaluationToWhiteCp({ whiteCp: scorePlayed, mate: matePlayed });
  const loss = (normBefore - normPlayed) * (isWhite ? 1 : -1);
  return Math.max(0, Math.min(1000, Math.round(loss)));
}

/**
 * Returns legal captures by the opposing side, or legal recaptures after the
 * target is hypothetically captured when `includeDefenders` is true.
 */
function boardWithTurn(board, color) {
  const fields = board.fen().split(' ');
  fields[1] = color;
  fields[3] = '-';
  try {
    return new Chess(fields.join(' '));
  } catch {
    return null;
  }
}

function legalCapturesOnSquare(board, color, square) {
  const sideToMove = boardWithTurn(board, color);
  if (!sideToMove) return [];
  return sideToMove.moves({ verbose: true }).filter((move) =>
    move.to === square && move.isCapture()
  );
}

export function getAttackingMoves(board, piece, includeDefenders = false) {
  const attackingColor = includeDefenders
    ? piece.color
    : piece.color === 'w' ? 'b' : 'w';

  if (!includeDefenders) {
    return legalCapturesOnSquare(board, attackingColor, piece.square);
  }

  const opponentCaptures = legalCapturesOnSquare(
    board,
    piece.color === 'w' ? 'b' : 'w',
    piece.square
  );
  const recaptures = new Map();
  for (const capture of opponentCaptures) {
    const afterCapture = boardWithTurn(board, capture.color);
    if (!afterCapture) continue;
    afterCapture.move({
      from: capture.from,
      to: capture.to,
      ...(capture.promotion ? { promotion: capture.promotion } : {})
    });
    for (const move of legalCapturesOnSquare(afterCapture, attackingColor, piece.square)) {
      recaptures.set(`${move.from}${move.to}${move.promotion || ''}`, move);
    }
  }
  return [...recaptures.values()];
}

function exchangeGain(board, square, color, depth = 0) {
  if (depth >= 30) return 0;
  const captures = legalCapturesOnSquare(board, color, square);
  if (!captures.length) return 0;

  let bestGain = 0;
  for (const capture of captures) {
    const captured = board.get(square);
    const capturedValue = PIECE_VALUES[captured?.type] || 0;
    const promotionGain = capture.promotion
      ? (PIECE_VALUES[capture.promotion] || 0) - PIECE_VALUES.p
      : 0;
    const next = boardWithTurn(board, color);
    if (!next) continue;
    next.move({
      from: capture.from,
      to: capture.to,
      ...(capture.promotion ? { promotion: capture.promotion } : {})
    });
    const replyGain = exchangeGain(next, square, color === 'w' ? 'b' : 'w', depth + 1);
    bestGain = Math.max(bestGain, capturedValue + promotionGain - replyGain);
  }
  return bestGain;
}

/**
 * A piece is safe when no legal capture wins material after the exchange sequence.
 */
export function isPieceSafe(board, piece) {
  const occupant = board.get(piece.square);
  if (!occupant || occupant.color !== piece.color) return true;
  const attackingColor = piece.color === 'w' ? 'b' : 'w';
  if (!board.attackers(piece.square, attackingColor).length) return true;

  const attackers = getAttackingMoves(board, piece, false);
  if (!attackers.length) return true;

  const defenders = getAttackingMoves(board, piece, true);
  const pieceValue = PIECE_VALUES[piece.type] || 0;
  const onlyHigherAttackers = attackers.every((move) =>
    (PIECE_VALUES[move.piece] || 0) > pieceValue
  );
  if (onlyHigherAttackers && defenders.length > 0) return true;

  return exchangeGain(board, piece.square, piece.color === 'w' ? 'b' : 'w') <= 0;
}

/**
 * Returns list of player's non-pawn pieces left unsafe / sacrificed
 */
export function getUnsafePieces(board, color, _playedMove = null) {
  const unsafe = [];

  for (let r = 1; r <= 8; r++) {
    for (const file of ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h']) {
      const square = `${file}${r}`;
      const piece = board.get(square);
      if (
        piece &&
        piece.color === color &&
        piece.type !== 'p' && // Pawns are not considered piece sacrifices
        piece.type !== 'k' && // King cannot be sacrificed
        !isPieceSafe(board, { square, type: piece.type, color })
      ) {
        unsafe.push({ square, type: piece.type, color });
      }
    }
  }

  return unsafe;
}

/**
 * Checks if a piece is trapped (WintrChess pieceTrapped.ts)
 */
export function isPieceTrapped(board, piece) {
  const standingSafe = isPieceSafe(board, piece);
  if (standingSafe) return false;

  const flipped = boardWithTurn(board, piece.color);
  // If flipping the turn is illegal (e.g. opponent king is in check from this sacrifice),
  // the piece is delivering check rather than trapped.
  if (!flipped) return false;

  const moves = flipped.moves({ square: piece.square, verbose: true });
  if (moves.length === 0) return true;

  return moves.every((move) => {
    try {
      const escapeBoard = boardWithTurn(board, piece.color);
      if (!escapeBoard) return false;
      const escapeMove = escapeBoard.move(move);
      if (!escapeMove) return true;
      return !isPieceSafe(escapeBoard, { square: escapeMove.to, type: piece.type, color: piece.color }, escapeMove);
    } catch {
      return true;
    }
  });
}

function hasImmediateMate(board, color) {
  const flipped = boardWithTurn(board, color);
  if (!flipped) return false;
  for (const move of flipped.moves({ verbose: true })) {
    const next = boardWithTurn(board, color);
    if (!next) continue;
    next.move({ from: move.from, to: move.to, ...(move.promotion ? { promotion: move.promotion } : {}) });
    if (next.isCheckmate()) return true;
  }
  return false;
}

export function hasDangerLevels(board, unsafePiece, attackers) {
  const defendingColor = unsafePiece.color;
  return attackers.length > 0 && attackers.every((attacker) => {
    const afterCapture = boardWithTurn(board, attacker.color);
    if (!afterCapture) return false;
    const capture = afterCapture.moves({ verbose: true }).find((move) =>
      move.from === attacker.from && move.to === unsafePiece.square && move.isCapture()
    );
    if (!capture) return true;

    afterCapture.move({
      from: capture.from,
      to: capture.to,
      ...(capture.promotion ? { promotion: capture.promotion } : {})
    });
    if (hasImmediateMate(afterCapture, defendingColor)) return true;

    const attackerValue = PIECE_VALUES[capture.piece] || 0;
    return legalCapturesOnSquare(afterCapture, defendingColor, unsafePiece.square).some((reply) =>
      (PIECE_VALUES[reply.captured] || attackerValue) >= (PIECE_VALUES[unsafePiece.type] || 0)
    );
  });
}

export function isMoveCriticalCandidate(previous, current) {
  if (!previous?.board || !current?.board || previous.isBook || current.isBook) return false;
  const moverColor = current.playedMove?.color || previous.board.turn();
  const bestUci = previous.bestMove?.uci;
  const isTopMove = Boolean(current.uci && bestUci && current.uci === bestUci);
  const isNearTopMove = current.cpLoss !== null &&
    current.cpLoss !== undefined &&
    Number.isFinite(Number(current.cpLoss)) &&
    Number(current.cpLoss) <= 10;
  if (!isTopMove && !isNearTopMove) return false;

  const pointsBefore = getExpectedPoints(previous.evaluation, { moveColour: moverColor });
  const pointsAfter = getExpectedPoints(current.evaluation, { moveColour: moverColor });
  if (pointsBefore >= 0.92 || pointsBefore <= 0.08 || pointsAfter < 0.45) return false;

  const legalMoves = previous.legalMoves || previous.board.moves({ verbose: true });
  return legalMoves.length > 2;
}

export function considerBrilliantClassification(previous, current) {
  if (!isMoveCriticalCandidate(previous, current) || current.playedMove?.promotion) return false;

  const moverColor = current.playedMove.color;
  const previousUnsafePieces = getUnsafePieces(previous.board, moverColor);
  const unsafePieces = getUnsafePieces(current.board, moverColor, current.playedMove);
  if (!current.board.isCheck() && unsafePieces.length < previousUnsafePieces.length) return false;
  if (unsafePieces.every((piece) =>
    hasDangerLevels(current.board, piece, getAttackingMoves(current.board, piece, false))
  )) return false;

  const previousTrappedPieces = previousUnsafePieces.filter((piece) => isPieceTrapped(previous.board, piece));
  const trappedPieces = unsafePieces.filter((piece) => isPieceTrapped(current.board, piece));
  const movedPieceTrapped = previousTrappedPieces.some((piece) => piece.square === current.playedMove.from);
  if (
    trappedPieces.length === unsafePieces.length ||
    movedPieceTrapped ||
    trappedPieces.length < previousTrappedPieces.length
  ) return false;

  return unsafePieces.length > 0;
}

export function considerCriticalClassification(previous, current) {
  if (!isMoveCriticalCandidate(previous, current)) return false;
  if (current.subjectiveEvaluation?.type === 'mate' && current.subjectiveEvaluation.value > 0) {
    return false;
  }

  if (current.playedMove?.captured) {
    let capturedSquare = current.playedMove.to;
    if (current.playedMove.flags?.includes('e')) {
      capturedSquare = `${current.playedMove.to[0]}${current.playedMove.color === 'w' ? '5' : '4'}`;
    }
    const capturedPiece = {
      square: capturedSquare,
      type: current.playedMove.captured,
      color: current.playedMove.color === 'w' ? 'b' : 'w'
    };
    if (!isPieceSafe(previous.board, capturedPiece)) return false;
  }

  const secondEvaluation = previous.secondTopLine?.evaluation;
  if (secondEvaluation === null || secondEvaluation === undefined) return false;
  return getExpectedPointsLoss(previous.evaluation, secondEvaluation, moverColorFor(current, previous)) >= 0.10;
}

function moverColorFor(current, previous) {
  return current.playedMove?.color || previous.board.turn();
}

function toMoveClassificationContext({
  chessBefore,
  chessAfter,
  movePlayed,
  playedUci,
  bestUci,
  bestSan,
  scoreBest,
  scorePlayed,
  mateBest,
  matePlayed,
  secondBestLine,
  cpLoss,
  isBook = false
}) {
  const moverColor = movePlayed.color;
  const moverSign = moverColor === 'w' ? 1 : -1;
  const lineMate = secondBestLine?.mate ?? secondBestLine?.evaluation?.mate ?? null;
  const lineCp = secondBestLine?.whiteCp ??
    secondBestLine?.cp ??
    secondBestLine?.evaluation?.whiteCp ??
    secondBestLine?.evaluation?.value ??
    (typeof secondBestLine?.evaluation === 'number' ? secondBestLine.evaluation : undefined);
  return {
    previous: {
      board: chessBefore,
      evaluation: {
        type: mateBest !== null ? 'mate' : 'centipawn',
        value: mateBest ?? scoreBest,
        whiteCp: scoreBest,
        mate: mateBest,
        turn: chessBefore.turn()
      },
      bestMove: { uci: bestUci, san: bestSan },
      secondTopLine: secondBestLine ? {
        san: secondBestLine.continuationSan?.[0] || secondBestLine.san || null,
        evaluation: {
          type: lineMate !== null ? 'mate' : 'centipawn',
          value: lineMate ?? lineCp,
          whiteCp: lineCp ?? scoreBest,
          mate: lineMate,
          turn: chessBefore.turn()
        },
        mate: lineMate,
        moves: (secondBestLine.continuationSan || []).slice(0, 4)
      } : null,
      legalMoves: chessBefore.moves({ verbose: true }),
      isBook
    },
    current: {
      board: chessAfter,
      uci: playedUci,
      cpLoss,
      playedMove: movePlayed,
      evaluation: {
        type: matePlayed !== null ? 'mate' : 'centipawn',
        value: matePlayed ?? scorePlayed,
        whiteCp: scorePlayed,
        mate: matePlayed,
        turn: chessAfter.turn()
      },
      subjectiveEvaluation: matePlayed !== null
        ? { type: 'mate', value: matePlayed * moverSign }
        : { type: 'centipawn', value: scorePlayed * moverSign },
      isBook
    }
  };
}

/**
 * Brilliant move detector:
 * Identifies genuine material sacrifices that are objectively sound.
 * Requires:
 * 1. Piece sacrifice (minor piece, rook, queen) left attacked / undefended.
 * 2. Objectively sound: top engine choice or virtually zero point loss (<= 0.015).
 * 3. Results in a winning or decisive advantage for the mover (>= +150 cp or forced mate).
 * 4. Rejects blunders, trapped pieces, queen promotions, and escaping to safety.
 */
export function isBrilliantSacrifice({
  chessBefore,
  chessAfter,
  playedMove,
  isWhite,
  moverScore,
  isMoverMate,
  mateScore,
  pointLoss = 0,
  isTopChoice = false,
  secondBestLine: _secondBestLine = null
}) {
  // Must be top choice or virtually zero expected point loss
  if (!isTopChoice && pointLoss > 0.015) return false;

  // Must maintain a strong advantage or forced checkmate for the mover
  if (!isMoverMate && moverScore < 150) return false;
  if (isMoverMate && mateScore <= 0) return false;

  // Promotions and King moves cannot be brilliant sacrifices
  if (playedMove.promotion) return false;
  if (playedMove.piece === 'k') return false;

  // Cannot be a move played under check
  if (chessBefore.isCheck()) return false;

  const moverColor = isWhite ? 'w' : 'b';

  // Compare unsafe pieces before and after
  const unsafeBefore = getUnsafePieces(chessBefore, moverColor);
  const unsafeAfter = getUnsafePieces(chessAfter, moverColor, playedMove);

  // Must leave at least one non-pawn, non-king piece sacrificed/unsafe
  if (unsafeAfter.length === 0) return false;

  // Moving a piece to safety without check/mate is not a sacrifice
  if (unsafeAfter.length < unsafeBefore.length && !chessAfter.isCheck()) {
    return false;
  }

  // The move must actually offer a piece into sacrifice or uncover a new sacrifice:
  const movedPieceUnsafe = unsafeAfter.some((p) => p.square === playedMove.to);
  const newlyUnsafePieces = unsafeAfter.filter(
    (p) => !unsafeBefore.some((b) => b.square === p.square && b.type === p.type)
  );

  if (!movedPieceUnsafe && newlyUnsafePieces.length === 0) {
    return false;
  }

  // Reject if the moved piece was already trapped before the move
  const trappedBefore = unsafeBefore.filter((p) => isPieceTrapped(chessBefore, p));
  if (trappedBefore.some((p) => p.square === playedMove.from)) {
    return false;
  }

  // Reject if the move captured equal, higher, or near-equal material (e.g. BxN, NxB, RxR, QxQ)
  // without leaving another piece sacrificed
  if (playedMove.captured) {
    const capturedVal = PIECE_VALUES[playedMove.captured] || 0;
    const movedVal = PIECE_VALUES[playedMove.piece] || 0;
    if (capturedVal >= movedVal - 50) {
      const otherUnsafe = unsafeAfter.filter((p) => p.square !== playedMove.to);
      if (otherUnsafe.length === 0) return false;
    }
  }

  // Reject temporary material imbalances / counter-attacks where an opponent piece of equal
  // or higher value is simultaneously hanging (without check), so no true sacrifice is offered
  if (!chessAfter.isCheck()) {
    const oppColor = isWhite ? 'b' : 'w';
    const oppUnsafe = getUnsafePieces(chessAfter, oppColor);
    if (oppUnsafe.length > 0) {
      const maxSacrificedVal = Math.max(...unsafeAfter.map((p) => PIECE_VALUES[p.type] || 0));
      const maxOppHangingVal = Math.max(...oppUnsafe.map((p) => PIECE_VALUES[p.type] || 0));
      if (maxOppHangingVal >= maxSacrificedVal) {
        return false;
      }
    }
  }

  return true;
}

/**
 * Backward-compatible wrapper for the older unit-test/API shape.
 */
export function isGreatMove({
  chessBefore,
  chessAfter,
  playedMove,
  isWhite,
  moverScore,
  isMoverMate,
  mateScore,
  isTopChoice = false,
  secondBestLine = null,
  plyIndex = 0
}) {
  if (!chessBefore || !chessAfter || !secondBestLine) return false;
  const moverSign = isWhite ? 1 : -1;
  const playedUci = `${playedMove.from}${playedMove.to}${playedMove.promotion || ''}`;
  const scoreWhite = moverScore * moverSign;
  const secondWhiteCp = secondBestLine.whiteCp ?? secondBestLine.cp ?? 0;
  const context = toMoveClassificationContext({
    chessBefore,
    chessAfter,
    movePlayed: playedMove,
    playedUci,
    bestUci: isTopChoice ? playedUci : `not-${playedUci}`,
    bestSan: playedMove.san,
    scoreBest: scoreWhite,
    scorePlayed: scoreWhite,
    mateBest: isMoverMate ? mateScore * moverSign : null,
    matePlayed: isMoverMate ? mateScore * moverSign : null,
    secondBestLine: {
      ...secondBestLine,
      whiteCp: secondWhiteCp,
      mate: secondBestLine.mate ?? null
    },
    cpLoss: isTopChoice ? 0 : 11
  });
  return considerCriticalClassification(context.previous, context.current);
}

/**
 * Point loss classifier using expected point losses or mate losses.
 * Incorporates Missed Win (MISS) when a decisive winning advantage or forced checkmate is lost.
 */
export function pointLossClassify({
  prevCp,
  currCp,
  prevMate,
  currMate,
  isWhite,
  playedSan,
  bestSan,
  isStalemate = false
}) {
  const moverSign = isWhite ? 1 : -1;
  const prevMoverScore = prevMate !== null
    ? (prevMate === 0 ? (prevCp * moverSign) : (prevMate * moverSign * 10000))
    : (prevCp * moverSign);
  const currMoverScore = currMate !== null
    ? (currMate === 0 ? (currCp * moverSign) : (currMate * moverSign * 10000))
    : (currCp * moverSign);
  const prevMoverMate = prevMate !== null ? prevMate * moverSign : null;
  const currMoverMate = currMate !== null ? currMate * moverSign : null;

  // 0. Terminal checkmate on the board (mate === 0)
  if (currMate === 0) {
    if (currMoverScore > 0) {
      return { classification: Classification.BEST, explanation: `Best move (${playedSan})! Delivers checkmate.` };
    }
    if (currMoverScore < 0) {
      return { classification: Classification.BLUNDER, explanation: `Blunder (${playedSan})! Allows immediate checkmate. Best was ${bestSan}.` };
    }
  }

  // 1. Mover had forced mate
  if (prevMoverMate !== null && prevMoverMate > 0) {
    // 1A. Maintained forced mate
    if (currMoverMate !== null && currMoverMate > 0) {
      const mateDelay = currMoverMate - prevMoverMate;
      if (mateDelay <= 0) {
        return { classification: Classification.BEST, explanation: `Best move (${playedSan}). Fastest checkmate path.` };
      } else if (mateDelay <= 2) {
        return { classification: Classification.EXCELLENT, explanation: `Excellent move (${playedSan}). Maintains forced mate in ${currMoverMate}.` };
      } else if (mateDelay <= 6) {
        return { classification: Classification.GOOD, explanation: `Good move (${playedSan}). Retains checkmate sequence in ${currMoverMate}.` };
      } else {
        return { classification: Classification.INACCURACY, explanation: `Inaccuracy (${playedSan}). Delays checkmate to M${currMoverMate}. Best was ${bestSan}.` };
      }
    }

    // 1B. Threw away forced mate
    if (currMoverMate !== null && currMoverMate < 0) {
      return { classification: Classification.BLUNDER, explanation: `Blunder (${playedSan})! Walked into checkmate in ${Math.abs(currMoverMate)}. Best was ${bestSan}.` };
    }
    if (isStalemate) {
      return { classification: Classification.MISS, explanation: `Missed win (${playedSan}). Stalemated the opponent and threw away a forced checkmate. Best was ${bestSan}.` };
    }
    // Resulted in centipawns: did mover miss the win?
    if (currMoverScore < 200) {
      return { classification: Classification.MISS, explanation: `Missed win (${playedSan}). Overlooked a direct forced checkmate sequence. Best was ${bestSan}.` };
    } else if (currMoverScore < 600) {
      return { classification: Classification.MISTAKE, explanation: `Mistake (${playedSan}). Let forced checkmate slip into an endgame. Best was ${bestSan}.` };
    } else {
      return { classification: Classification.EXCELLENT, explanation: `Excellent move (${playedSan}). Retains decisive advantage (+${(currMoverScore / 100).toFixed(1)}).` };
    }
  }

  // 2. Position was centipawns, now mate
  if (prevMate === null && currMate !== null) {
    if (currMoverMate > 0) {
      return { classification: Classification.BEST, explanation: `Best move (${playedSan})! Finds forced mate in ${currMoverMate}.` };
    } else if (currMoverMate >= -2) {
      return { classification: Classification.BLUNDER, explanation: `Blunder (${playedSan})! Allows checkmate in ${Math.abs(currMoverMate)}. Best was ${bestSan}.` };
    } else if (currMoverMate >= -5) {
      return { classification: Classification.BLUNDER, explanation: `Blunder (${playedSan})! Allows forced checkmate in ${Math.abs(currMoverMate)}. Best was ${bestSan}.` };
    } else {
      return { classification: Classification.MISTAKE, explanation: `Mistake (${playedSan}). Walked into forced checkmate sequence. Best was ${bestSan}.` };
    }
  }

  // 3. Expected point loss calculation (centipawn to centipawn, or opponent had mate)
  const pointLoss = getExpectedPointsLoss(
    { type: prevMate !== null ? 'mate' : 'centipawn', value: prevMate ?? prevCp, whiteCp: prevCp },
    { type: currMate !== null ? 'mate' : 'centipawn', value: currMate ?? currCp, whiteCp: currCp },
    isWhite ? 'w' : 'b'
  );

  // Stalemate from a winning position vs. objectively drawn/defensive position
  if (isStalemate) {
    if (prevMoverScore >= 250 && pointLoss >= 0.15) {
      return {
        classification: Classification.MISS,
        explanation: `Missed win (${playedSan}). Stalemated the opponent and threw away a winning advantage (+${(prevMoverScore / 100).toFixed(1)} to 0.0). Best was ${bestSan}.`
      };
    }
    if (pointLoss < 0.010) {
      return {
        classification: Classification.BEST,
        explanation: `Best move (${playedSan}). Secures a stalemate draw.`
      };
    }
  }

  // Check for Missed Win: mover had decisive winning advantage (>= +250 cp), but threw it away (< +75 cp)
  if (prevMoverScore >= 250 && currMoverScore < 75 && pointLoss >= 0.15) {
    return {
      classification: Classification.MISS,
      explanation: `Missed win (${playedSan}). Lost winning advantage (+${(prevMoverScore / 100).toFixed(1)} to ${(currMoverScore / 100).toFixed(1)}). Best was ${bestSan}.`
    };
  }

  // Standard Expected Point Loss classification
  if (pointLoss < 0.010) {
    return { classification: Classification.BEST, explanation: `Best move (${playedSan}). Top engine recommendation.` };
  } else if (pointLoss < 0.045) {
    return { classification: Classification.EXCELLENT, explanation: `Excellent move (${playedSan}). Maintains the evaluation without compromise.` };
  } else if (pointLoss < 0.080) {
    return { classification: Classification.GOOD, explanation: `Good move (${playedSan}). Sound and playable continuation.` };
  } else if (pointLoss < 0.150) {
    return { classification: Classification.INACCURACY, explanation: `Inaccuracy (${playedSan}). Cedes some advantage (${(pointLoss * 100).toFixed(1)}% loss). Best was ${bestSan}.` };
  } else if (pointLoss < 0.250) {
    return { classification: Classification.MISTAKE, explanation: `Mistake (${playedSan}). Weakens the position considerably (${(pointLoss * 100).toFixed(1)}% loss). Best was ${bestSan}.` };
  } else {
    return { classification: Classification.BLUNDER, explanation: `Blunder (${playedSan})! Critical mistake shifting the advantage (${(pointLoss * 100).toFixed(1)}% loss). Best was ${bestSan}.` };
  }
}

/**
 * Classifies a move based on chess engine evaluations and objective tactical criteria
 */
export function classifyMove({
  movePlayed,
  bestMove,
  winChanceBest: _winChanceBest,
  winChancePlayed: _winChancePlayed,
  scoreBest,
  scorePlayed,
  mateBest = null,
  matePlayed = null,
  secondBestLine = null,
  cpLoss: _cpLoss = 0,
  isWhite,
  plyIndex,
  chessBefore
}) {
  const playedSan = movePlayed.san;
  const bestSan = bestMove?.san || playedSan;
  const playedUci = `${movePlayed.from}${movePlayed.to}${movePlayed.promotion || ''}`;
  const bestUci = bestMove ? `${bestMove.from}${bestMove.to}${bestMove.promotion || ''}` : null;
  const isTopChoice = playedSan === bestSan || (bestUci && playedUci === bestUci);
  const moverColor = isWhite ? 'w' : 'b';
  const moverSign = isWhite ? 1 : -1;

  // 1. Forced move (if 1 or 0 legal moves)
  if (chessBefore && chessBefore.moves().length <= 1) {
    return {
      classification: Classification.BEST,
      explanation: `Forced move (${playedSan}). The only legal move available.`
    };
  }

  // Simulate position after move for tactical / safety checks
  let chessAfter = null;
  if (chessBefore) {
    try {
      chessAfter = new Chess(chessBefore.fen());
      chessAfter.move(movePlayed);
    } catch {
      // Ignore move if invalid
    }
  }

  // 2. Short-circuit checkmate delivered as Best (checkmate takes precedence over opening book)
  if (chessAfter?.isCheckmate()) {
    return {
      classification: Classification.BEST,
      explanation: `Best move (${playedSan})! Delivers checkmate.`
    };
  }

  // 3. Theoretical Opening Book Move (first 24 plies)
  if (plyIndex <= 24 && chessBefore) {
    const bookInfo = isOpeningBookMove(chessBefore, movePlayed, plyIndex);
    if (bookInfo) {
      return {
        classification: Classification.BOOK,
        explanation: `Book move (${playedSan}). ${bookInfo.eco ? bookInfo.eco + ' · ' : ''}${bookInfo.name}.`,
        eco: bookInfo.eco,
        openingName: bookInfo.name,
        isBook: true
      };
    }
  }

  const moverScore = scorePlayed * moverSign;
  const isMoverMate = matePlayed !== null;
  const mateScore = isMoverMate ? (matePlayed * moverSign) : null;

  const pointLoss = getExpectedPointsLoss(
    { type: mateBest !== null ? 'mate' : 'centipawn', value: mateBest ?? scoreBest, whiteCp: scoreBest },
    { type: matePlayed !== null ? 'mate' : 'centipawn', value: matePlayed ?? scorePlayed, whiteCp: scorePlayed },
    moverColor
  );

  const isStalemate = Boolean(chessAfter?.isStalemate());
  const classificationContext = chessAfter
    ? toMoveClassificationContext({
        chessBefore,
        chessAfter,
        movePlayed,
        playedUci,
        bestUci,
        bestSan,
        scoreBest,
        scorePlayed,
        mateBest,
        matePlayed,
        secondBestLine,
        cpLoss: _cpLoss
      })
    : null;

  // 4. Brilliant Move Check (sound top-choice sacrifice)
  if (
    classificationContext &&
    !isStalemate &&
    considerBrilliantClassification(classificationContext.previous, classificationContext.current)
  ) {
    return {
      classification: Classification.BRILLIANT,
      explanation: `Brilliant sacrifice (${playedSan})! Sacrifices material while maintaining a decisive advantage.`
    };
  }

  // 5. Critical Move Check (substantial expected-points gap to the alternative)
  if (
    classificationContext &&
    !isStalemate &&
    considerCriticalClassification(classificationContext.previous, classificationContext.current)
  ) {
    return {
      classification: Classification.GREAT,
      explanation: `Great find (${playedSan})! A critical move to maintain the initiative.`
    };
  }

  // 6. Top choice short-circuits to BEST
  if (isTopChoice) {
    return {
      classification: Classification.BEST,
      explanation: `Best move (${playedSan}). Top engine recommendation.`
    };
  }

  // 7. Non-top choices: check for Missed Win or classify by expected point loss
  return pointLossClassify({
    prevCp: scoreBest,
    currCp: scorePlayed,
    prevMate: mateBest,
    currMate: matePlayed,
    isWhite,
    playedSan,
    bestSan,
    isStalemate
  });
}

export function createAnalysisPreview(pgnText) {
  const chess = new Chess();
  chess.loadPgn(pgnText);
  const history = chess.history({ verbose: true });
  if (!history.length) throw new Error('PGN contains no moves.');
  const rawHeaders = chess.header();
  const startFen = rawHeaders.SetUp === '1' && rawHeaders.FEN ? rawHeaders.FEN : undefined;
  const replay = new Chess(startFen);
  const positions = [{
    ply: 0,
    fen: replay.fen(),
    score: null,
    mate: null,
    depth: 0,
    nodes: 0,
    lines: [],
    classification: null
  }];
  for (const [index, move] of history.entries()) {
    const chessBefore = new Chess(replay.fen());
    const played = replay.move(move);
    const bookInfo = index < 24 ? isOpeningBookMove(chessBefore, played, index + 1) : null;
    positions.push({
      ply: index + 1,
      moveNumber: Number(replay.fen().split(' ')[5]),
      isWhite: played.color === 'w',
      san: played.san,
      uci: `${played.from}${played.to}${played.promotion || ''}`,
      from: played.from,
      to: played.to,
      fen: replay.fen(),
      score: null,
      mate: null,
      depth: 0,
      nodes: 0,
      lines: [],
      classification: bookInfo ? Classification.BOOK : null,
      isBook: !!bookInfo,
      eco: bookInfo?.eco || null,
      opening: bookInfo?.name || null
    });
  }
  return {
    headers: {
      white: rawHeaders.White || 'White Player',
      black: rawHeaders.Black || 'Black Player',
      event: rawHeaders.Event || 'Casual Game',
      date: rawHeaders.Date || new Date().toISOString().slice(0, 10),
      result: rawHeaders.Result || '*',
      whiteElo: rawHeaders.WhiteElo || '?',
      blackElo: rawHeaders.BlackElo || '?'
    },
    accuracies: { white: 100, black: 100 },
    acpl: { white: 0, black: 0 },
    breakdown: { white: {}, black: {} },
    engine: {
      name: typeof Worker === 'function' ? 'Stockfish' : 'deterministic local minimax fallback',
      version: 'Preparing engine analysis',
      depth: 0,
      threads: STOCKFISH_SEARCH.threads,
      hashMb: STOCKFISH_SEARCH.hashMb,
      multiPv: STOCKFISH_SEARCH.multiPv
    },
    positions,
    totalPlies: history.length
  };
}

/**
 * Selects genuinely critical positions for selective Pass 2 adaptive deepening.
 * Avoids deepening every position on minor evaluation fluctuations.
 */
export function selectCriticalPositionsForDeepening(analyzedPositions, { maxDeepPositions = 8 } = {}) {
  if (!Array.isArray(analyzedPositions) || analyzedPositions.length <= 1) return [];

  const candidates = [];

  for (let i = 1; i < analyzedPositions.length; i++) {
    const pos = analyzedPositions[i];
    const prev = analyzedPositions[i - 1];
    if (!pos || !prev || pos.isBook || pos.mate === 0 || pos.score === null) continue;

    const reasons = [];
    let priority = 0;
    const cpLoss = Number(pos.cpLossRaw ?? pos.cpLoss ?? 0);

    // 1. Missed win or missed forced mate
    if (pos.classification === Classification.MISS || pos.missedTactic) {
      reasons.push('missed_win');
      priority = Math.max(priority, 100);
    }

    // 2. Potential brilliant sacrifice or hanging-piece tactical verification
    const hasSacrificeCandidate =
      pos.classification === Classification.BRILLIANT ||
      (Array.isArray(pos.hangingPieces) && pos.hangingPieces.length > 0 && (pos.cpLossRaw ?? 0) <= 45);
    if (hasSacrificeCandidate) {
      reasons.push('sacrifice_verification');
      priority = Math.max(priority, 90);
    }

    const beforeAbs = Math.abs(Number(pos.scoreBefore ?? 0));
    const isTopChoice = pos.bestMove?.uci === pos.uci;
    const hasTacticalCandidate =
      (isTopChoice || cpLoss <= 15) &&
      beforeAbs < 500 &&
      (pos.isCapture || pos.givesCheck || (Array.isArray(pos.hangingPieces) && pos.hangingPieces.length > 0));
    if (hasTacticalCandidate) {
      reasons.push('multipv_critical_check');
      priority = Math.max(priority, 65);
    }

    // 2B. Guarantee secondTopLine (prev.lines[1]) on non-book top-move candidates
    const lines = prev.lines || [];
    if (Array.isArray(prev.lines) && prev.lines.length === 1 && (isTopChoice || cpLoss <= 5) && beforeAbs < 500) {
      reasons.push('missing_second_line');
      priority = Math.max(priority, 65);
    }

    // 3. Major tactical turning point in a non-blowout position
    const winLoss = Number(pos.winLoss ?? 0);
    if ((cpLoss >= 120 || winLoss >= 12) && beforeAbs < 600) {
      reasons.push('tactical_turning_point');
      priority = Math.max(priority, 70);
    }

    // 4. Close MultiPV tactical gap where a mistake/inaccuracy occurred
    if (lines.length >= 2 && cpLoss >= 50 && beforeAbs < 500) {
      const gap = Math.abs(Number(lines[0].cp ?? 0) - Number(lines[1].cp ?? 0));
      if (gap <= 50) {
        reasons.push('close_multipv_gap');
        priority = Math.max(priority, 55);
      }
    }

    if (reasons.length > 0) {
      candidates.push({ ply: pos.ply, reasons, priority });
    }
  }

  return candidates
    .sort((a, b) => b.priority - a.priority || a.ply - b.ply)
    .slice(0, Math.max(0, maxDeepPositions));
}

/**
 * Parses a PGN [%clk H:MM:SS(.d)] timestamp string into secondsRemaining + raw string.
 */
function parseClkTimestamp(raw) {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  const parts = trimmed.split(':').map(Number);
  if (parts.some((n) => !Number.isFinite(n) || n < 0)) return null;
  let seconds = 0;
  if (parts.length === 3) {
    seconds = parts[0] * 3600 + parts[1] * 60 + parts[2];
  } else if (parts.length === 2) {
    seconds = parts[0] * 60 + parts[1];
  } else if (parts.length === 1) {
    seconds = parts[0];
  } else {
    return null;
  }
  return {
    secondsRemaining: Math.round(seconds * 10) / 10,
    raw: trimmed
  };
}

/**
 * Parses [%clk ...] comments in sequential mainline ply order from PGN movetext,
 * avoiding FEN-keyed comment collisions on repeated positions/transpositions.
 * Returns a 1-indexed map/array where index `ply` (1..N) holds `{ secondsRemaining, raw }`.
 */
export function parsePlyClocksFromPgn(pgnText) {
  if (!pgnText || typeof pgnText !== 'string') return [];
  const lines = pgnText.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
  let bodyStartIdx = 0;
  while (bodyStartIdx < lines.length) {
    const t = lines[bodyStartIdx].trim();
    if (!t || (t.startsWith('[') && t.endsWith(']'))) {
      bodyStartIdx++;
    } else {
      break;
    }
  }
  const movetext = lines.slice(bodyStartIdx).join('\n');
  const clocksByPly = [];
  let currentPly = 0;
  let parenDepth = 0;
  let token = '';

  const flushToken = () => {
    const rawTok = token.trim();
    token = '';
    if (!rawTok || parenDepth > 0) return;
    if (/^\d+\.+$/.test(rawTok)) return;
    if (rawTok === '1-0' || rawTok === '0-1' || rawTok === '1/2-1/2' || rawTok === '*') return;
    if (/^\$\d+$/.test(rawTok)) return;
    const stripped = rawTok.replace(/^\d+\.+/, '').replace(/[!?]+$/, '');
    if (!stripped) return;
    if (/^(?:[a-h]|[NBRQK]|O-O|0-0)/i.test(stripped)) {
      currentPly++;
    }
  };

  for (let i = 0; i < movetext.length; i++) {
    const ch = movetext[i];
    if (ch === ';') {
      flushToken();
      while (i < movetext.length && movetext[i] !== '\n') i++;
      continue;
    }
    if (ch === '{') {
      flushToken();
      const closeIdx = movetext.indexOf('}', i + 1);
      const comment = closeIdx === -1 ? movetext.slice(i + 1) : movetext.slice(i + 1, closeIdx);
      if (parenDepth === 0 && currentPly > 0 && !clocksByPly[currentPly]) {
        const match = comment.match(/\[%clk\s+([0-9:.]+)\]/i);
        if (match) {
          const parsed = parseClkTimestamp(match[1]);
          if (parsed) clocksByPly[currentPly] = parsed;
        }
      }
      i = closeIdx === -1 ? movetext.length : closeIdx;
      continue;
    }
    if (ch === '(') {
      flushToken();
      parenDepth++;
      continue;
    }
    if (ch === ')') {
      flushToken();
      if (parenDepth > 0) parenDepth--;
      continue;
    }
    if (/\s/.test(ch)) {
      flushToken();
      continue;
    }
    token += ch;
  }
  flushToken();

  return clocksByPly;
}

/**
 * Analyzes each distinct position with local Stockfish (Pass 1) and selective
 * Pass 2 adaptive deepening on genuinely critical positions.
 */
export async function analyzePgnGame(pgnText, onProgress = null, {
  signal,
  depth = STOCKFISH_SEARCH.depth,
  deepDepth = STOCKFISH_SEARCH.deepDepth,
  deepMultiPv = 2,
  threads = STOCKFISH_SEARCH.threads,
  hashMb = STOCKFISH_SEARCH.hashMb,
  multiPv = STOCKFISH_SEARCH.defaultMultiPv,
  timeLimitMs = null,
  adaptiveDeepening = true,
  maxDeepPositions = 6,
  skipBookSearch = false,
  useHybridLichess = true,
  poolSize = null,
  enginePool = null
} = {}) {
  const chess = new Chess();

  try {
    chess.loadPgn(pgnText);
  } catch (err) {
    throw new Error('Failed to parse PGN: ' + err.message, { cause: err });
  }

  const history = chess.history({ verbose: true });
  const headers = chess.header();
  const plyClocks = parsePlyClocksFromPgn(pgnText);

  if (history.length === 0) {
    throw new Error('PGN contains no moves.');
  }

  const searchOpts = normalizeSearchOptions({ depth, multiPv, timeLimitMs });
  const normalizedDeepOpts = normalizeSearchOptions({ depth: deepDepth, multiPv: searchOpts.multiPv, timeLimitMs });
  const targetDeepDepth = Math.max(searchOpts.depth, normalizedDeepOpts.depth);
  const enableAdaptive = Boolean(adaptiveDeepening) && targetDeepDepth > searchOpts.depth;

  const startFen = headers.SetUp === '1' && headers.FEN ? headers.FEN : undefined;
  const analysisEngine = new Chess(startFen);
  const analyzedPositions = [];
  let whiteCpLossSum = 0;
  let blackCpLossSum = 0;
  const resolvedPoolSize = enginePool
    ? Math.max(1, enginePool.size || 1)
    : Math.max(1, Number(poolSize) || (typeof Worker === 'function' ? getOptimalPoolSize() : 1));
  const safeHash = Math.min(32, Math.max(1, Number(hashMb) || 16));
  const engine = enginePool || (typeof Worker === 'function'
    ? new StockfishPool({ depth: searchOpts.depth, threads: Number(threads) || 1, hashMb: safeHash, multiPv: searchOpts.multiPv, size: resolvedPoolSize })
    : null);
  const sourceName = engine ? 'Stockfish' : 'deterministic local minimax fallback';
  const positionCache = new Map();
  const hybridSession = createHybridEvalSession();
  const preview = createAnalysisPreview(pgnText);
  const needsSecondLine = new Set();

  const evaluateFen = (fen, evalOverrides = {}) => {
    if (signal?.aborted) return Promise.reject(new DOMException('Analysis was cancelled.', 'AbortError'));
    const evalOpts = normalizeSearchOptions(evalOverrides, searchOpts);
    const cacheKey = `${fen}|d=${evalOpts.depth}|pv=${evalOpts.multiPv}|t=${evalOpts.timeLimitMs || 0}`;
    if (positionCache.has(cacheKey)) return positionCache.get(cacheKey);

    const promise = (async () => {
      const position = new Chess(fen);
      let result;
      if (position.isGameOver()) {
        const isCheckmate = position.isCheckmate();
        const isStalemate = position.isStalemate();
        const whiteCp = isCheckmate ? (position.turn() === 'w' ? -10000 : 10000) : 0;
        result = {
          source: engine ? 'stockfish-local' : 'local-minimax',
          whiteCp,
          mate: isCheckmate ? 0 : null,
          isStalemate,
          isDraw: !isCheckmate,
          turn: position.turn(),
          depth: 0,
          nodes: 0,
          bestMoveUci: null,
          lines: []
        };
      } else {
        if (engine) {
          let uciResult = null;
          if (useHybridLichess && !evalOverrides.skipHybrid && !enginePool) {
            uciResult = await queryHybridLichessEval(fen, {
              ply: evalOverrides.ply ?? null,
              multiPv: evalOpts.multiPv,
              signal,
              session: hybridSession
            });
          }
          if (!uciResult) {
            uciResult = await engine.analyze(fen, signal, null, evalOpts);
          }
          const bestMoveUci = normalizeCastlingUci(uciResult.bestMoveUci, position);
          const bestMove = bestMoveUci ? position.moves({ verbose: true }).find((move) =>
            move.from === bestMoveUci.slice(0, 2) &&
            move.to === bestMoveUci.slice(2, 4) &&
            (move.promotion || '') === (bestMoveUci[4] || '')
          ) : null;
          if (bestMoveUci && !bestMove) {
            throw new Error(`Stockfish returned illegal move ${bestMoveUci} for FEN ${fen}.`);
          }
          const seenLines = new Set();
          const lines = (uciResult.lines || []).flatMap((line, index) => {
              const continuationBoard = new Chess(fen);
              const continuationSan = [];
              const continuationUci = [];
              for (const rawUci of line.pv || []) {
                const uci = normalizeCastlingUci(rawUci, continuationBoard);
                const move = continuationBoard.move({
                  from: uci.slice(0, 2),
                  to: uci.slice(2, 4),
                  ...(uci[4] ? { promotion: uci[4] } : {})
                });
                if (!move) break;
                continuationSan.push(move.san);
                continuationUci.push(uci);
              }
              if (!continuationUci.length || seenLines.has(continuationUci.join(' '))) return [];
              seenLines.add(continuationUci.join(' '));
              const lineMove = position.moves({ verbose: true }).find((move) =>
                `${move.from}${move.to}${move.promotion || ''}` === continuationUci[0]
              );
              if (!lineMove) return [];
              return [{
                id: index + 1,
                rank: index + 1,
                cp: line.whiteCp,
                mate: line.mate,
                bestMoveUci: continuationUci[0],
                bestMoveSan: lineMove.san,
                continuationUci,
                continuationSan,
                movesText: continuationSan.join(' '),
                depth: line.depth,
                nodes: line.nodes
              }];
            });
            result = {
              ...uciResult,
              bestMove,
              lines: lines.slice(0, evalOpts.multiPv)
            };
          } else {
            const search = findBestMove(position, 2, evalOpts.multiPv);
            const bestMoveUci = search.bestMove
              ? `${search.bestMove.from}${search.bestMove.to}${search.bestMove.promotion || ''}`
              : null;
            result = {
              source: 'local-minimax',
              engineVersion: 'built-in deterministic minimax',
              depth: 2,
              nodes: null,
              whiteCp: search.bestScore,
              mate: null,
              bestMoveUci,
              bestMove: search.bestMove,
              lines: search.lines.map((line) => ({
                ...line,
                continuationUci: [line.bestMoveUci],
                continuationSan: line.continuationSan,
                depth: 2,
                nodes: null
              }))
            };
          }
        }
      return result;
    })();

    positionCache.set(cacheKey, promise);
    return promise;
  };

  // Pre-compute per-ply FENs and book flags so interior book plies can skip redundant searches
  // and multi-worker browser pools can pre-warm upcoming non-book positions safely.
  const plyMeta = [];
  {
    const scanChess = new Chess(startFen);
    for (let i = 0; i < history.length; i++) {
      const fenBefore = scanChess.fen();
      const beforeSnapshot = new Chess(fenBefore);
      const executed = scanChess.move(history[i]);
      const fenAfter = scanChess.fen();
      const isBook = i < 24 && Boolean(isOpeningBookMove(beforeSnapshot, executed, i + 1));
      plyMeta.push({ fenBefore, fenAfter, executed, isBook });
    }
  }

  const isInteriorBookPly = (idx) =>
    Boolean(skipBookSearch) &&
    idx >= 0 &&
    idx < plyMeta.length - 1 &&
    plyMeta[idx].isBook &&
    plyMeta[idx + 1].isBook;

  const scheduleLookahead = (fromIndex) => {
    if (resolvedPoolSize <= 1) return;
    let scheduled = 0;
    for (let j = fromIndex + 1; j < plyMeta.length && scheduled < resolvedPoolSize; j++) {
      if (!isInteriorBookPly(j)) {
        evaluateFen(plyMeta[j].fenAfter, { ply: j + 1 }).catch(() => {});
        scheduled++;
      }
    }
  };

  try {
    const startIsBook = Boolean(skipBookSearch) && plyMeta.length > 0 && plyMeta[0].isBook;
    let currentEval = startIsBook
      ? {
          source: engine ? 'stockfish-book-skip' : 'local-minimax-book-skip',
          whiteCp: 25,
          mate: null,
          depth: 0,
          nodes: 0,
          bestMove: plyMeta[0].executed,
          bestMoveUci: `${plyMeta[0].executed.from}${plyMeta[0].executed.to}${plyMeta[0].executed.promotion || ''}`,
          lines: []
        }
      : await evaluateFen(analysisEngine.fen(), { ply: 0 });
    analyzedPositions.push({
      ply: 0,
      fen: analysisEngine.fen(),
      move: null,
      score: currentEval.whiteCp,
      winChance: centipawnsToWinChance(currentEval.whiteCp),
      classification: null,
      accuracy: 100,
      bestMove: null,
      depth: currentEval.depth,
      nodes: currentEval.nodes,
      mate: currentEval.mate,
      lines: currentEval.lines,
      explanation: 'Starting Position'
    });

    for (let i = 0; i < history.length; i++) {
      if (signal?.aborted) throw new DOMException('Analysis was cancelled.', 'AbortError');
      scheduleLookahead(i);
      const move = history[i];
      const isWhite = analysisEngine.turn() === 'w';
      const fenBefore = analysisEngine.fen();
      const chessBefore = new Chess(fenBefore);
      const inCheckBefore = chessBefore.isCheck();
      const bestScore = currentEval.whiteCp;
      let bestMove = currentEval.bestMove;
      const hangingBefore = findHangingPieces(chessBefore, isWhite ? 'w' : 'b');

      if (engine && !bestMove && !chessBefore.isGameOver()) {
        const uci = currentEval.bestMoveUci;
        if (!uci) throw new Error(`Stockfish did not return a best move for FEN ${fenBefore}.`);
        bestMove = chessBefore.moves({ verbose: true }).find((candidate) =>
          candidate.from === uci.slice(0, 2) &&
          candidate.to === uci.slice(2, 4) &&
          (candidate.promotion || '') === (uci[4] || '')
        );
      }
      if (!bestMove) throw new Error(`No legal best move found for FEN ${fenBefore}.`);

      const executed = analysisEngine.move(move);
      const givesCheck = analysisEngine.isCheck();
      const hangingAfter = findHangingPieces(analysisEngine, isWhite ? 'w' : 'b');
      const hangingPieces = hangingAfter.filter((piece) =>
        !hangingBefore.some((before) => before.square === piece.square && before.piece === piece.piece)
      );
      const afterEval = isInteriorBookPly(i)
        ? {
            source: engine ? 'stockfish-book-skip' : 'local-minimax-book-skip',
            whiteCp: currentEval.whiteCp,
            mate: null,
            depth: 0,
            nodes: 0,
            bestMove: plyMeta[i + 1].executed,
            bestMoveUci: `${plyMeta[i + 1].executed.from}${plyMeta[i + 1].executed.to}${plyMeta[i + 1].executed.promotion || ''}`,
            lines: []
          }
        : await evaluateFen(analysisEngine.fen(), { ply: i + 1 });
      const playedScore = afterEval.whiteCp;
      const moverSign = isWhite ? 1 : -1;
      const bestNormCp = normalizeEvaluationToWhiteCp({ whiteCp: bestScore, mate: currentEval.mate, turn: fenBefore.split(' ')[1] });
      const playedNormCp = normalizeEvaluationToWhiteCp({ whiteCp: playedScore, mate: afterEval.mate, turn: analysisEngine.turn() });
      const bestWinChance = centipawnsToWinChance(bestNormCp * moverSign);
      const playedWinChance = centipawnsToWinChance(playedNormCp * moverSign);
      const winLoss = Math.max(0, bestWinChance - playedWinChance);
      const cpLoss = calculateCentipawnLoss(bestScore, playedScore, isWhite, currentEval.mate, afterEval.mate);
      const deliveredCheckmate = afterEval.mate === 0 && (afterEval.whiteCp * moverSign > 0);
      const maintainedMate = (afterEval.mate !== null && afterEval.mate !== 0 && afterEval.mate * moverSign > 0) || deliveredCheckmate;
      const missedTactic = currentEval.mate !== null &&
        currentEval.mate * moverSign > 0 &&
        !maintainedMate;

      const secondBestLine = currentEval.lines && currentEval.lines.length > 1 ? currentEval.lines[1] : null;
      if (!secondBestLine) {
        needsSecondLine.add(i + 1);
      }

      const result = classifyMove({
        movePlayed: executed,
        bestMove,
        winChanceBest: bestWinChance,
        winChancePlayed: playedWinChance,
        scoreBest: bestScore,
        scorePlayed: playedScore,
        mateBest: currentEval.mate,
        matePlayed: afterEval.mate,
        secondBestLine,
        cpLoss,
        isWhite,
        plyIndex: i + 1,
        chessBefore
      });
      const { classification } = result;
      const isBookMove = classification === Classification.BOOK;
      const effectiveCpLoss = isBookMove ? 0 : cpLoss;
      const effectiveWinLoss = isBookMove ? 0 : winLoss;

      // Book moves do not penalize player ACPL
      if (!isBookMove) {
        if (isWhite) whiteCpLossSum += effectiveCpLoss;
        else blackCpLossSum += effectiveCpLoss;
      }

      const annotations = [];
      if (!isBookMove && missedTactic) annotations.push('A forced mate was available and is no longer maintained.');
      if (!isBookMove && hangingPieces.length) {
        annotations.push(`Leaves attacked, undefended piece(s) on ${hangingPieces.map((piece) => piece.square).join(', ')}.`);
      }
      const explanation = [result.explanation, ...annotations].join(' ');

      const pointLoss = getExpectedPointsLoss(
        { type: currentEval.mate !== null ? 'mate' : 'centipawn', value: currentEval.mate ?? bestScore, whiteCp: bestScore, turn: fenBefore.split(' ')[1] },
        { type: afterEval.mate !== null ? 'mate' : 'centipawn', value: afterEval.mate ?? playedScore, whiteCp: playedScore, turn: analysisEngine.turn() },
        isWhite ? 'w' : 'b'
      );
      const effectivePointLoss = isBookMove ? 0 : pointLoss;
      const moveAccuracy = isBookMove ? 100 : calculateMoveAccuracy(effectivePointLoss);

      analyzedPositions.push({
        ply: i + 1,
        moveNumber: Number(fenBefore.split(' ')[5]),
        isWhite,
        san: executed.san,
        uci: `${executed.from}${executed.to}${executed.promotion || ''}`,
        from: executed.from,
        to: executed.to,
        fen: analysisEngine.fen(),
        score: playedScore,
        winChance: centipawnsToWinChance(playedScore),
        classification,
        isBook: isBookMove,
        eco: result.eco || null,
        opening: result.openingName || null,
        accuracy: moveAccuracy,
        cpLoss: Math.round(effectiveCpLoss),
        cpLossRaw: effectiveCpLoss,
        winLoss: effectiveWinLoss,
        scoreBefore: bestScore,
        mateBefore: currentEval.mate,
        scoreAfter: playedScore,
        inCheckBefore,
        givesCheck,
        isCapture: executed.isCapture(),
        bestMove: {
          san: bestMove.san,
          from: bestMove.from,
          to: bestMove.to,
          uci: `${bestMove.from}${bestMove.to}${bestMove.promotion || ''}`
        },
        lines: afterEval.lines,
        depth: afterEval.depth,
        nodes: afterEval.nodes,
        mate: afterEval.mate,
        critical: !isBookMove && (effectiveCpLoss >= 200 || currentEval.mate !== null || hangingPieces.length > 0),
        missedTactic: !isBookMove && missedTactic,
        hangingPieces: isBookMove ? [] : hangingPieces,
        clock: plyClocks[i + 1] || null,
        explanation
      });
      currentEval = afterEval;

      if (onProgress) {
        const partialPositions = [
          ...analyzedPositions,
          ...preview.positions.slice(analyzedPositions.length)
        ];
        const pass1Scale = enableAdaptive && engine ? 80 : 100;
        onProgress({
          current: i + 1,
          total: history.length,
          percentage: Math.round(((i + 1) / history.length) * pass1Scale),
          report: {
            ...preview,
            positions: partialPositions,
            engine: {
              name: sourceName,
              version: engine?.engineVersion || 'built-in deterministic minimax',
              depth: engine ? searchOpts.depth : 2,
              threads: engine?.settings?.threads || 1,
              hashMb: engine?.settings?.hashMb || 0,
              multiPv: searchOpts.multiPv
            }
          }
        });
        await new Promise((resolve) => setTimeout(resolve, 0));
      }
    }

    // Pass 2: Selective Adaptive Deepening on genuinely critical positions
    if (enableAdaptive && engine && maxDeepPositions > 0) {
      const criticalSelections = selectCriticalPositionsForDeepening(analyzedPositions, { maxDeepPositions });
      for (let idx = 0; idx < criticalSelections.length; idx++) {
        if (signal?.aborted) throw new DOMException('Analysis was cancelled.', 'AbortError');
        const { ply, reasons } = criticalSelections[idx];
        const pos = analyzedPositions[ply];
        const prevPos = analyzedPositions[ply - 1];
        if (!pos || !prevPos) continue;

        const [deepBeforeEval, deepAfterEval] = await Promise.all([
          evaluateFen(prevPos.fen, { depth: targetDeepDepth, multiPv: Math.max(2, searchOpts.multiPv, deepMultiPv), skipHybrid: true }),
          evaluateFen(pos.fen, { depth: targetDeepDepth, multiPv: Math.max(2, searchOpts.multiPv, deepMultiPv), skipHybrid: true })
        ]);
        if (signal?.aborted) throw new DOMException('Analysis was cancelled.', 'AbortError');

        const chessBefore = new Chess(prevPos.fen);
        const movePlayed = chessBefore.moves({ verbose: true }).find(
          (m) => `${m.from}${m.to}${m.promotion || ''}` === pos.uci
        );
        if (!movePlayed) continue;

        const isWhite = pos.isWhite;
        const moverSign = isWhite ? 1 : -1;
        const deepBestScore = deepBeforeEval.whiteCp;
        const deepPlayedScore = deepAfterEval.whiteCp;
        const deepBestMove = deepBeforeEval.bestMove || pos.bestMove;
        const deepSecondLine = deepBeforeEval.lines && deepBeforeEval.lines.length > 1 ? deepBeforeEval.lines[1] : null;
        const deepCpLoss = calculateCentipawnLoss(deepBestScore, deepPlayedScore, isWhite, deepBeforeEval.mate, deepAfterEval.mate);

        const deepBestNormCp = normalizeEvaluationToWhiteCp({ whiteCp: deepBestScore, mate: deepBeforeEval.mate, turn: prevPos.fen.split(' ')[1] });
        const deepPlayedNormCp = normalizeEvaluationToWhiteCp({ whiteCp: deepPlayedScore, mate: deepAfterEval.mate, turn: pos.fen.split(' ')[1] });
        const deepBestWin = centipawnsToWinChance(deepBestNormCp * moverSign);
        const deepPlayedWin = centipawnsToWinChance(deepPlayedNormCp * moverSign);
        const deepWinLoss = Math.max(0, deepBestWin - deepPlayedWin);

        const deepDeliveredCheckmate = deepAfterEval.mate === 0 && (deepAfterEval.whiteCp * moverSign > 0);
        const deepMaintainedMate = (deepAfterEval.mate !== null && deepAfterEval.mate !== 0 && deepAfterEval.mate * moverSign > 0) || deepDeliveredCheckmate;
        const deepMissedTactic = deepBeforeEval.mate !== null && deepBeforeEval.mate * moverSign > 0 && !deepMaintainedMate;

        const deepClassResult = classifyMove({
          movePlayed,
          bestMove: deepBestMove,
          winChanceBest: deepBestWin,
          winChancePlayed: deepPlayedWin,
          scoreBest: deepBestScore,
          scorePlayed: deepPlayedScore,
          mateBest: deepBeforeEval.mate,
          matePlayed: deepAfterEval.mate,
          secondBestLine: deepSecondLine,
          cpLoss: deepCpLoss,
          isWhite,
          plyIndex: ply,
          chessBefore
        });

        const deepPointLoss = getExpectedPointsLoss(
          { type: deepBeforeEval.mate !== null ? 'mate' : 'centipawn', value: deepBeforeEval.mate ?? deepBestScore, whiteCp: deepBestScore, turn: prevPos.fen.split(' ')[1] },
          { type: deepAfterEval.mate !== null ? 'mate' : 'centipawn', value: deepAfterEval.mate ?? deepPlayedScore, whiteCp: deepPlayedScore, turn: pos.fen.split(' ')[1] },
          isWhite ? 'w' : 'b'
        );

        // Preserve original Pass 1 evaluation for debugging & comparison
        const baseEvaluation = {
          score: pos.score,
          scoreBefore: pos.scoreBefore,
          mate: pos.mate,
          mateBefore: pos.mateBefore,
          depth: pos.depth,
          classification: pos.classification,
          accuracy: pos.accuracy,
          cpLoss: pos.cpLoss,
          bestMove: pos.bestMove,
          lines: pos.lines
        };

        // Adjust cumulative CP loss sums for ACPL
        if (!pos.isBook) {
          if (isWhite) whiteCpLossSum += (deepCpLoss - pos.cpLossRaw);
          else blackCpLossSum += (deepCpLoss - pos.cpLossRaw);
        }

        analyzedPositions[ply - 1] = {
          ...prevPos,
          lines: deepBeforeEval.lines
        };
        if (deepSecondLine) {
          needsSecondLine.delete(ply);
        }
        analyzedPositions[ply] = {
          ...pos,
          score: deepPlayedScore,
          scoreBefore: deepBestScore,
          scoreAfter: deepPlayedScore,
          mate: deepAfterEval.mate,
          mateBefore: deepBeforeEval.mate,
          winChance: centipawnsToWinChance(deepPlayedScore),
          classification: deepClassResult.classification,
          accuracy: pos.isBook ? 100 : calculateMoveAccuracy(deepPointLoss),
          cpLoss: Math.round(deepCpLoss),
          cpLossRaw: deepCpLoss,
          winLoss: deepWinLoss,
          bestMove: deepBestMove ? {
            san: deepBestMove.san,
            from: deepBestMove.from,
            to: deepBestMove.to,
            uci: deepBestMove.uci || `${deepBestMove.from}${deepBestMove.to}${deepBestMove.promotion || ''}`
          } : pos.bestMove,
          lines: deepAfterEval.lines,
          depth: deepAfterEval.depth,
          nodes: deepAfterEval.nodes,
          missedTactic: !pos.isBook && deepMissedTactic,
          explanation: deepClassResult.explanation,
          deepened: true,
          deepeningReasons: reasons,
          baseEvaluation
        };

        if (onProgress) {
          onProgress({
            current: history.length,
            total: history.length,
            percentage: 80 + Math.round(((idx + 1) / criticalSelections.length) * 20),
            phase: 'deepening',
            report: {
              ...preview,
              positions: [...analyzedPositions],
              engine: {
                name: sourceName,
                version: engine?.engineVersion || 'built-in deterministic minimax',
                depth: searchOpts.depth,
                deepDepth: targetDeepDepth,
                threads: engine?.settings?.threads || 1,
                hashMb: engine?.settings?.hashMb || 0,
                multiPv: searchOpts.multiPv
              }
            }
          });
          await new Promise((resolve) => setTimeout(resolve, 0));
        }
      }
    }

    // Guarantee secondTopLine (before.lines[1]) on remaining non-book top-move candidates
    // (e.g. when Pass 1 used multiPv: 1, Lichess Cloud Eval / Tablebase returned a single line,
    // or Pass 2 updated prevPos.lines without re-classifying pos)
    if (engine && enableAdaptive) {
      for (let ply = 1; ply < analyzedPositions.length; ply++) {
        if (signal?.aborted) throw new DOMException('Analysis was cancelled.', 'AbortError');
        const pos = analyzedPositions[ply];
        const prevPos = analyzedPositions[ply - 1];
        if (!pos || !prevPos || pos.isBook || pos.mate === 0 || pos.score === null) continue;
        const hasSecondLine = Array.isArray(prevPos.lines) && prevPos.lines.length >= 2;
        if (hasSecondLine && !needsSecondLine.has(ply)) continue;
        const cpLossVal = Number(pos.cpLossRaw ?? pos.cpLoss ?? 0);
        const beforeAbs = Math.abs(Number(pos.scoreBefore ?? 0));
        if (cpLossVal > 15 || beforeAbs >= 500) continue;

        const chessBefore = new Chess(prevPos.fen);
        const legalMoves = chessBefore.moves({ verbose: true });
        if (legalMoves.length <= 2) continue;

        let multiEval = null;
        if (!hasSecondLine) {
          multiEval = await evaluateFen(prevPos.fen, {
            depth: searchOpts.depth,
            multiPv: Math.max(2, searchOpts.multiPv),
            skipHybrid: true
          });
          if (!multiEval?.lines || multiEval.lines.length < 2) continue;
          analyzedPositions[ply - 1] = {
            ...prevPos,
            lines: multiEval.lines
          };
        }

        const activeLines = multiEval?.lines || analyzedPositions[ply - 1].lines;
        const multiSecondLine = activeLines[1];
        if (!multiSecondLine) continue;

        const movePlayed = legalMoves.find(
          (m) => `${m.from}${m.to}${m.promotion || ''}` === pos.uci
        );
        if (!movePlayed) continue;

        const multiBestScore = multiEval?.whiteCp ?? pos.scoreBefore;
        const multiBestMove = multiEval?.bestMove || pos.bestMove;
        const multiMateBest = multiEval ? (multiEval.mate ?? null) : (pos.mateBefore ?? null);
        const multiCpLoss = calculateCentipawnLoss(
          multiBestScore,
          pos.score,
          pos.isWhite,
          multiMateBest,
          pos.mate
        );
        const multiClassResult = classifyMove({
          movePlayed,
          bestMove: multiBestMove,
          scoreBest: multiBestScore,
          scorePlayed: pos.score,
          mateBest: multiMateBest,
          matePlayed: pos.mate ?? null,
          secondBestLine: multiSecondLine,
          cpLoss: multiCpLoss,
          isWhite: pos.isWhite,
          plyIndex: ply,
          chessBefore
        });

        needsSecondLine.delete(ply);
        if (
          multiClassResult.classification === Classification.BRILLIANT ||
          multiClassResult.classification === Classification.GREAT
        ) {
          analyzedPositions[ply] = {
            ...pos,
            classification: multiClassResult.classification,
            explanation: multiClassResult.explanation
          };
        }
      }
    }
  } finally {
    engine?.close();
  }

  // Calculate Overall Accuracies & ACPL (excluding book moves from ACPL denominator)
  const whiteMoves = analyzedPositions.filter(p => p.ply > 0 && p.isWhite);
  const blackMoves = analyzedPositions.filter(p => p.ply > 0 && !p.isWhite);
  const whiteNonBook = whiteMoves.filter(p => !p.isBook);
  const blackNonBook = blackMoves.filter(p => !p.isBook);

  const whiteAccuracy = whiteMoves.length > 0
    ? Math.round((whiteMoves.reduce((acc, m) => acc + m.accuracy, 0) / whiteMoves.length) * 10) / 10
    : 100;

  const blackAccuracy = blackMoves.length > 0
    ? Math.round((blackMoves.reduce((acc, m) => acc + m.accuracy, 0) / blackMoves.length) * 10) / 10
    : 100;

  const whiteAcpl = whiteNonBook.length > 0 ? Math.round(whiteCpLossSum / whiteNonBook.length) : 0;
  const blackAcpl = blackNonBook.length > 0 ? Math.round(blackCpLossSum / blackNonBook.length) : 0;

  // Count Classifications
  const countClassifications = (moves) => {
    const counts = {};
    Object.values(Classification).forEach(c => { counts[c] = 0; });
    moves.forEach(m => {
      if (m.classification && counts[m.classification] !== undefined) {
        counts[m.classification]++;
      }
    });
    return counts;
  };

  // Identify the overall opening reached in the game (from the deepest theoretical book move)
  let gameOpening = null;
  for (let i = analyzedPositions.length - 1; i >= 1; i--) {
    const p = analyzedPositions[i];
    if (p.isBook && p.opening) {
      gameOpening = { eco: p.eco || preview.opening?.eco || null, name: p.opening };
      break;
    }
  }
  if (!gameOpening && preview.opening?.name) {
    gameOpening = preview.opening;
  }

  const reportHeaders = {
    white: headers.White || 'White Player',
    black: headers.Black || 'Black Player',
    event: headers.Event || 'Casual Game',
    date: headers.Date || new Date().toISOString().slice(0, 10),
    result: headers.Result || '*',
    whiteElo: headers.WhiteElo || '?',
    blackElo: headers.BlackElo || '?',
    timeControl: headers.TimeControl || '',
    termination: headers.Termination || '',
    utcDate: headers.UTCDate || '',
    link: headers.Link || headers.SiteUrl || (typeof headers.Site === 'string' && /^https?:\/\//i.test(headers.Site) ? headers.Site : '')
  };
  const reportAccuracies = { white: whiteAccuracy, black: blackAccuracy };
  const reportAcpl = { white: whiteAcpl, black: blackAcpl };
  const reportBreakdown = {
    white: countClassifications(whiteMoves),
    black: countClassifications(blackMoves)
  };
  const reportEstimatedRatings = {
    white: estimateGameRating({
      accuracy: whiteAccuracy,
      acpl: whiteAcpl,
      oppElo: headers.BlackElo,
      oppAccuracy: blackAccuracy
    }),
    black: estimateGameRating({
      accuracy: blackAccuracy,
      acpl: blackAcpl,
      oppElo: headers.WhiteElo,
      oppAccuracy: whiteAccuracy
    }),
    isEstimate: true
  };

  const comprehensive = buildComprehensiveReport({
    headers: reportHeaders,
    opening: gameOpening,
    accuracies: reportAccuracies,
    acpl: reportAcpl,
    estimatedRatings: reportEstimatedRatings,
    breakdown: reportBreakdown,
    positions: analyzedPositions,
    totalPlies: history.length
  });

  return {
    headers: reportHeaders,
    opening: gameOpening,
    accuracies: reportAccuracies,
    acpl: reportAcpl,
    estimatedRatings: reportEstimatedRatings,
    breakdown: reportBreakdown,
    engine: {
      name: sourceName,
      version: engine?.engineVersion || (typeof Worker === 'function' ? 'Stockfish Lite (WASM)' : 'built-in deterministic minimax'),
      depth: engine ? searchOpts.depth : 2,
      deepDepth: engine && enableAdaptive ? targetDeepDepth : null,
      threads: 1,
      hashMb: safeHash,
      multiPv: searchOpts.multiPv,
      timeLimitMs: searchOpts.timeLimitMs,
      deepenedCount: analyzedPositions.filter((p) => p.deepened).length
    },
    positions: analyzedPositions,
    totalPlies: history.length,
    comprehensive
  };
}

const ACCURACY_RATING_POINTS = [
  [50, 650],
  [65, 1050],
  [75, 1400],
  [82, 1700],
  [88, 2050],
  [93, 2450],
  [95, 2650],
  [97, 2850],
  [99, 3000]
];

function accuracyRatingScore(accuracy) {
  if (accuracy <= ACCURACY_RATING_POINTS[0][0]) {
    const [x0, y0] = ACCURACY_RATING_POINTS[0];
    const [x1, y1] = ACCURACY_RATING_POINTS[1];
    return y0 + ((accuracy - x0) / (x1 - x0)) * (y1 - y0);
  }
  for (let i = 1; i < ACCURACY_RATING_POINTS.length; i++) {
    const [x1, y1] = ACCURACY_RATING_POINTS[i];
    const [x0, y0] = ACCURACY_RATING_POINTS[i - 1];
    if (accuracy <= x1) {
      return y0 + ((accuracy - x0) / (x1 - x0)) * (y1 - y0);
    }
  }
  return 3000;
}

/**
 * Computes a deterministic estimated Game Rating (performance Elo estimate, 400–3100)
 * from accuracy, ACPL, and optional opponent Elo/accuracy.
 */
export function estimateGameRating({ accuracy, acpl, oppElo = null, oppAccuracy = null } = {}) {
  const clamp = (val, min, max) => Math.max(min, Math.min(max, val));
  const accRaw = Number(accuracy);
  const acc = clamp(Number.isFinite(accRaw) ? accRaw : 70, 0, 100);
  const acplRaw = Number(acpl);
  const safeAcpl = clamp(Number.isFinite(acplRaw) ? acplRaw : 50, 0, 1000);

  const accScore = accuracyRatingScore(acc);
  const acplScore = clamp(4610 - 500 * Math.log2(Math.max(1, safeAcpl) + 4), 400, 3050);
  const basePerf = accScore * 0.70 + acplScore * 0.30;

  const parsedOppElo = Number(oppElo);
  let perf = basePerf;
  if (Number.isFinite(parsedOppElo) && parsedOppElo > 200) {
    const parsedOppAcc = oppAccuracy === null || oppAccuracy === undefined ? NaN : Number(oppAccuracy);
    const oppAcc = Number.isFinite(parsedOppAcc) ? clamp(parsedOppAcc, 40, 100) : acc;
    const oppAnchor = parsedOppElo + (acc - oppAcc) * 18;
    perf = basePerf * 0.60 + oppAnchor * 0.40;
    if (acc >= 95 && parsedOppElo >= 2500) {
      perf = Math.max(perf, parsedOppElo);
    }
  }

  return Math.round(clamp(perf, 400, 3100));
}

/**
 * Builds the optional comprehensive game report from an already-analyzed report object.
 * Can also be called lazily on older saved reports that lack `comprehensive`.
 */
export function buildComprehensiveReport(report) {
  if (!report || !Array.isArray(report.positions)) return null;
  const positions = report.positions;
  const headers = report.headers || {};
  const accuracies = report.accuracies || { white: null, black: null };
  const acpl = report.acpl || { white: null, black: null };
  const totalPlies = report.totalPlies ?? Math.max(0, positions.length - 1);

  const estimatedRatings = report.estimatedRatings || {
    white: estimateGameRating({
      accuracy: accuracies.white,
      acpl: acpl.white,
      oppElo: headers.blackElo || headers.BlackElo,
      oppAccuracy: accuracies.black
    }),
    black: estimateGameRating({
      accuracy: accuracies.black,
      acpl: acpl.black,
      oppElo: headers.whiteElo || headers.WhiteElo,
      oppAccuracy: accuracies.white
    }),
    isEstimate: true
  };

  const phases = analyzeGamePhases(positions);
  const opening = analyzeOpeningPhase(positions, {
    gameOpening: report.opening || null,
    openingEndPly: phases.boundaries.openingEndPly
  });
  const tacticalSummary = analyzeTacticalMotifs(positions);
  const criticalMoments = selectCriticalMoments(positions, tacticalSummary);

  const wAcc = accuracies.white ?? 0;
  const bAcc = accuracies.black ?? 0;
  const verdict = Math.abs(wAcc - bAcc) >= 10
    ? `${wAcc > bAcc ? 'White' : 'Black'} played more accurately (${Math.max(wAcc, bAcc)}% vs ${Math.min(wAcc, bAcc)}%), deciding the game across ${criticalMoments.length} key turning point(s).`
    : `A competitive game (${wAcc}% vs ${bAcc}% accuracy) shaped by ${criticalMoments.length} critical moment(s).`;

  return {
    schemaVersion: 1,
    tacticalFilterVersion: TACTICAL_FILTER_VERSION,
    estimatedRatings,
    summary: {
      players: {
        white: { name: headers.white || 'White Player', elo: headers.whiteElo || '?', accuracy: accuracies.white, acpl: acpl.white, estimatedRating: estimatedRatings.white },
        black: { name: headers.black || 'Black Player', elo: headers.blackElo || '?', accuracy: accuracies.black, acpl: acpl.black, estimatedRating: estimatedRatings.black }
      },
      result: headers.result || '*',
      totalMoves: Math.ceil(totalPlies / 2),
      turningPointsCount: criticalMoments.length,
      verdict
    },
    opening,
    phases,
    tacticalSummary,
    criticalMoments
  };
}
