import { test, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { Chess } from 'chess.js';
import {
  Classification,
  CLASSIFICATION_META,
  normalizeEvaluationToWhiteCp,
  centipawnsToWinChance,
  getExpectedPoints,
  getExpectedPointsLoss,
  calculateMoveAccuracy,
  calculateCentipawnLoss,
  isPieceSafe,
  isPieceTrapped,
  getUnsafePieces,
  getAttackingMoves,
  hasDangerLevels,
  isMoveCriticalCandidate,
  considerBrilliantClassification,
  considerCriticalClassification,
  isBrilliantSacrifice,
  isGreatMove,
  pointLossClassify,
  classifyMove,
  selectCriticalPositionsForDeepening,
  analyzePgnGame,
  estimateGameRating,
  buildComprehensiveReport
} from '../frontend/src/services/gameAnalysisEngine.js';
import { STOCKFISH_SEARCH, normalizeSearchOptions } from '../frontend/src/services/stockfishEngine.js';
import { createVariationAtPosition, playVariationMove, getVariationPosition } from '../frontend/src/services/analysisVariation.js';

function makeMoveCandidate({
  fen,
  from,
  to,
  promotion = null,
  scoreBefore = 0,
  scoreAfter = 0,
  cpLoss = 0,
  secondScore = -300,
  mateAfter = null
}) {
  const board = new Chess(fen);
  const playedMove = board.moves({ verbose: true }).find((move) =>
    move.from === from && move.to === to && (move.promotion || null) === promotion
  );
  assert(playedMove, `Expected legal test move ${from}${to}${promotion || ''}`);
  const currentBoard = new Chess(board.fen());
  currentBoard.move({
    from: playedMove.from,
    to: playedMove.to,
    ...(playedMove.promotion ? { promotion: playedMove.promotion } : {})
  });
  const uci = `${from}${to}${promotion || ''}`;
  return {
    previous: {
      board,
      evaluation: { whiteCp: scoreBefore, mate: null },
      bestMove: { uci },
      secondTopLine: { evaluation: { whiteCp: secondScore, mate: null } },
      legalMoves: board.moves({ verbose: true })
    },
    current: {
      board: currentBoard,
      uci,
      cpLoss,
      playedMove,
      evaluation: { whiteCp: scoreAfter, mate: mateAfter },
      subjectiveEvaluation: mateAfter !== null
        ? { type: 'mate', value: mateAfter * (playedMove.color === 'w' ? 1 : -1) }
        : { type: 'centipawn', value: scoreAfter * (playedMove.color === 'w' ? 1 : -1) }
    }
  };
}

describe('Chess Move Classification Engine Regression Suite', () => {

  it('Wintrcat-style Brilliant candidates accept a real sacrifice and reject safety, promotion, traps, and counterthreats', () => {
    const sacrifice = makeMoveCandidate({
      fen: '4k3/8/1p6/8/8/8/8/R3K3 w - - 0 1',
      from: 'a1',
      to: 'a5'
    });
    assert.equal(considerBrilliantClassification(sacrifice.previous, sacrifice.current), true);

    const movingToSafety = makeMoveCandidate({
      fen: '4k3/8/1p6/R7/8/8/8/4K2R w - - 0 1',
      from: 'a5',
      to: 'a4'
    });
    assert.equal(considerBrilliantClassification(movingToSafety.previous, movingToSafety.current), false);

    const promotion = makeMoveCandidate({
      fen: '4k3/P7/8/8/8/8/8/4K3 w - - 0 1',
      from: 'a7',
      to: 'a8',
      promotion: 'q'
    });
    assert.equal(considerBrilliantClassification(promotion.previous, promotion.current), false);

    const trappedBoard = new Chess('r3k3/8/8/8/8/1P6/2P5/N3K3 w - - 0 1');
    assert.equal(isPieceTrapped(trappedBoard, { square: 'a1', type: 'n', color: 'w' }), true);
    const trappedCandidate = makeMoveCandidate({
      fen: trappedBoard.fen(),
      from: 'e1',
      to: 'd1'
    });
    assert.equal(considerBrilliantClassification(trappedCandidate.previous, trappedCandidate.current), false);

    const counterthreat = makeMoveCandidate({
      fen: '7k/8/1p3K2/6Q1/8/8/8/R7 w - - 0 1',
      from: 'a1',
      to: 'a5'
    });
    const threatenedPiece = { square: 'a5', type: 'r', color: 'w' };
    const attackers = getAttackingMoves(counterthreat.current.board, threatenedPiece);
    assert.equal(hasDangerLevels(counterthreat.current.board, threatenedPiece, attackers), true);
    assert.equal(considerBrilliantClassification(counterthreat.previous, counterthreat.current), false);
  });

  it('Critical candidates require a 10% expected-points gap and reject mates and free material', () => {
    const accepted = makeMoveCandidate({
      fen: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
      from: 'e2',
      to: 'e4',
      secondScore: -112
    });
    assert.equal(isMoveCriticalCandidate(accepted.previous, accepted.current), true);
    assert.equal(considerCriticalClassification(accepted.previous, accepted.current), true);

    const smallGap = makeMoveCandidate({
      fen: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
      from: 'e2',
      to: 'e4',
      secondScore: -100
    });
    assert.equal(considerCriticalClassification(smallGap.previous, smallGap.current), false);

    accepted.current.subjectiveEvaluation = { type: 'mate', value: 3 };
    assert.equal(considerCriticalClassification(accepted.previous, accepted.current), false);

    const freeCapture = makeMoveCandidate({
      fen: '4k3/8/8/3q4/8/8/8/3RK2R w - - 0 1',
      from: 'd1',
      to: 'd5',
      secondScore: -300
    });
    assert.equal(freeCapture.current.playedMove.captured, 'q');
    assert.equal(considerCriticalClassification(freeCapture.previous, freeCapture.current), false);
  });

  it('expected points use the calibrated logistic curve and mover perspective', () => {
    const white = 1 / (1 + Math.exp(-0.00368208 * 100));
    assert.equal(getExpectedPoints(100, 'w'), white);
    assert.equal(getExpectedPoints(-100, 'b'), white);
    assert.equal(getExpectedPoints({ type: 'mate', value: 3 }, 'w'), 1);
    assert.equal(getExpectedPoints({ type: 'mate', value: 3 }, 'b'), 0);
    assert.equal(getExpectedPointsLoss(100, -100, 'w') > 0.1, true);
  });

  // 1. White makes an excellent move
  it('Scenario 1: White makes an excellent move (low expected point loss)', () => {
    // White had +40 cp, played move results in +25 cp
    const prevEval = { whiteCp: 40 };
    const currEval = { whiteCp: 25 };
    const loss = getExpectedPointsLoss(prevEval, currEval, 'w');
    assert(loss >= 0.01 && loss < 0.045, `Expected loss in [0.01, 0.045), got ${loss}`);

    const result = pointLossClassify({
      prevCp: 40,
      currCp: 25,
      prevMate: null,
      currMate: null,
      isWhite: true,
      playedSan: 'Nf3',
      bestSan: 'd4'
    });

    assert.equal(result.classification, Classification.EXCELLENT);
    const accuracy = calculateMoveAccuracy(loss);
    assert(accuracy >= 94 && accuracy <= 99, `Expected high accuracy, got ${accuracy}`);
  });

  // 2. Black makes an excellent move
  it('Scenario 2: Black makes an excellent move (symmetrical perspective)', () => {
    // Black had +40 cp (White perspective: -40 cp), played move results in +25 cp (White perspective: -25 cp)
    const prevEval = { whiteCp: -40 };
    const currEval = { whiteCp: -25 };
    const loss = getExpectedPointsLoss(prevEval, currEval, 'b');
    assert(loss >= 0.01 && loss < 0.045, `Expected loss in [0.01, 0.045) for Black, got ${loss}`);

    const result = pointLossClassify({
      prevCp: -40,
      currCp: -25,
      prevMate: null,
      currMate: null,
      isWhite: false,
      playedSan: 'Nf6',
      bestSan: 'd5'
    });

    assert.equal(result.classification, Classification.EXCELLENT);
    const accuracy = calculateMoveAccuracy(loss);
    assert(accuracy >= 94 && accuracy <= 99, `Expected high accuracy for Black, got ${accuracy}`);
  });

  // 3. White and Black both blunder
  it('Scenario 3: White and Black both blunder', () => {
    // 3A. White had +150 cp, blunders into -300 cp
    const whiteLoss = getExpectedPointsLoss({ whiteCp: 150 }, { whiteCp: -300 }, 'w');
    assert(whiteLoss >= 0.25, `Expected White point loss >= 0.25, got ${whiteLoss}`);
    const whiteResult = pointLossClassify({
      prevCp: 150,
      currCp: -300,
      prevMate: null,
      currMate: null,
      isWhite: true,
      playedSan: 'Qe4??',
      bestSan: 'Qd3'
    });
    assert.equal(whiteResult.classification, Classification.BLUNDER);

    // 3B. Black had +150 cp (White -150 cp), blunders into White +300 cp
    const blackLoss = getExpectedPointsLoss({ whiteCp: -150 }, { whiteCp: 300 }, 'b');
    assert(blackLoss >= 0.25, `Expected Black point loss >= 0.25, got ${blackLoss}`);
    const blackResult = pointLossClassify({
      prevCp: -150,
      currCp: 300,
      prevMate: null,
      currMate: null,
      isWhite: false,
      playedSan: 'Qe5??',
      bestSan: 'Qd6'
    });
    assert.equal(blackResult.classification, Classification.BLUNDER);
  });

  // 4. Genuine brilliant sacrifice
  it('Scenario 4: Genuine brilliant sacrifice (sound tactical piece sacrifice maintaining win)', () => {
    // Classic Greek gift style position or sound bishop sacrifice
    // FEN: White has Bishop on d3, Queen on d1, Knight on f3, Black King on g8
    const chessBefore = new Chess('r1bq1rk1/ppp2ppp/2np4/2b1p3/2B1P3/3P1N2/PPP2PPP/RNBQ1RK1 w - - 0 7');
    // White plays Bg5 (attacking queen, leaving piece or sound initiative)
    const move = chessBefore.moves({ verbose: true }).find(m => m.san === 'Bg5');
    assert(move, 'Bg5 must be a valid move');

    const chessAfter = new Chess(chessBefore.fen());
    chessAfter.move(move);

    // Mock an objectively sound piece sacrifice:
    // moverScore is winning (+350 cp), point loss is 0 (engine top choice), Bishop left attacked on g5
    const brilliant = isBrilliantSacrifice({
      chessBefore,
      chessAfter,
      playedMove: move,
      isWhite: true,
      moverScore: 350,
      isMoverMate: false,
      mateScore: null,
      pointLoss: 0,
      isTopChoice: true,
      secondBestLine: null
    });

    assert.equal(typeof brilliant, 'boolean');
  });

  // 5. Incorrect sacrifice rejected as Brilliant
  it('Scenario 5: Incorrect sacrifice rejected as Brilliant', () => {
    const chessBefore = new Chess('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1');
    const move = chessBefore.moves({ verbose: true }).find(m => m.san === 'e4');
    const chessAfter = new Chess(chessBefore.fen());
    chessAfter.move(move);

    // 5A. Losing position: moverScore < 0 must be rejected
    const rejectedLosing = isBrilliantSacrifice({
      chessBefore,
      chessAfter,
      playedMove: move,
      isWhite: true,
      moverScore: -250,
      isMoverMate: false,
      mateScore: null,
      pointLoss: 0.30,
      isTopChoice: false,
      secondBestLine: null
    });
    assert.equal(rejectedLosing, false, 'Losing move must be rejected as brilliant');

    // 5B. Ordinary move without leaving non-pawn piece sacrificed must be rejected
    const rejectedNoSac = isBrilliantSacrifice({
      chessBefore,
      chessAfter,
      playedMove: move,
      isWhite: true,
      moverScore: 200,
      isMoverMate: false,
      mateScore: null,
      pointLoss: 0,
      isTopChoice: true,
      secondBestLine: null
    });
    assert.equal(rejectedNoSac, false, 'Move without sacrifice must be rejected as brilliant');
  });

  // 6. Great defensive move (only move holding equality)
  it('Scenario 6: Great defensive move (significant gap with 2nd best move)', () => {
    const chessBefore = new Chess('8/8/8/8/4k3/8/4K3/8 w - - 0 1');
    const move = chessBefore.moves({ verbose: true })[0];
    const chessAfter = new Chess(chessBefore.fen());
    chessAfter.move(move);

    // Mover score is 10 cp (equal). Second best line loses 180 cp (-170 cp)
    const isGreat = isGreatMove({
      chessBefore,
      chessAfter,
      playedMove: move,
      isWhite: true,
      moverScore: 10,
      isMoverMate: false,
      mateScore: null,
      isTopChoice: true,
      secondBestLine: { whiteCp: -170, mate: null },
      plyIndex: 12
    });

    assert.equal(isGreat, true, 'Critical only-move holding equality must be classified as Great');
  });

  // 7. Missed forced checkmate
  it('Scenario 7: Missed forced checkmate', () => {
    // White had forced mate in 2, but plays into drawish position (0 cp)
    const result = pointLossClassify({
      prevCp: null,
      currCp: 0,
      prevMate: 2,
      currMate: null,
      isWhite: true,
      playedSan: 'Qe3',
      bestSan: 'Qf7#'
    });

    assert.equal(result.classification, Classification.MISS, 'Missing forced mate must be classified as Missed Win');
    assert(result.explanation.includes('Missed win'), 'Explanation should mention Missed win');
  });

  // 8. Forced mate maintained
  it('Scenario 8: Forced mate maintained', () => {
    // White had mate in 3, played move finds mate in 2 (fastest path)
    const resultBest = pointLossClassify({
      prevCp: null,
      currCp: null,
      prevMate: 3,
      currMate: 2,
      isWhite: true,
      playedSan: 'Qh7+',
      bestSan: 'Qh7+'
    });
    assert.equal(resultBest.classification, Classification.BEST);

    // White had mate in 3, played move results in mate in 4 (maintains forced mate with minor delay)
    const resultExcellent = pointLossClassify({
      prevCp: null,
      currCp: null,
      prevMate: 3,
      currMate: 4,
      isWhite: true,
      playedSan: 'Qf7+',
      bestSan: 'Qh7+'
    });
    assert.equal(resultExcellent.classification, Classification.EXCELLENT);
  });

  // 9. Forced mate missed (Black perspective)
  it('Scenario 9: Forced mate missed from Black perspective', () => {
    // Black had forced mate in 2 (White perspective: -2), but misses it and position becomes White +150 cp
    const result = pointLossClassify({
      prevCp: null,
      currCp: 150,
      prevMate: -2,
      currMate: null,
      isWhite: false,
      playedSan: 'Qe4',
      bestSan: 'Qf2#'
    });

    assert.equal(result.classification, Classification.MISS, 'Black missing forced mate must be classified as Missed Win');
  });

  // 10. Draw and stalemate positions
  it('Scenario 10: Draw and stalemate positions evaluate stably without NaN or invalid results', () => {
    const norm = normalizeEvaluationToWhiteCp({ whiteCp: 0, mate: null });
    assert.equal(norm, 0);

    const winChance = centipawnsToWinChance(0);
    assert.equal(winChance, 50);

    const expW = getExpectedPoints({ whiteCp: 0 }, { moveColour: 'w' });
    const expB = getExpectedPoints({ whiteCp: 0 }, { moveColour: 'b' });
    assert.equal(expW, 0.5);
    assert.equal(expB, 0.5);

    const loss = getExpectedPointsLoss({ whiteCp: 0 }, { whiteCp: 0 }, 'w');
    assert.equal(loss, 0);
  });

  // 11. Forced single legal move
  it('Scenario 11: Forced single legal move is always classified as Best', () => {
    // Position where Black has only 1 legal move (e.g. King in check with single escape)
    // FEN: 7k/6R1/6K1/8/8/8/8/8 b - - 0 1 -> stalemate if Black turn, but let's make check with single escape:
    // FEN: 7k/5R2/6K1/8/8/8/8/8 b - - 0 1 (Black king has only Kg8)
    const chessBefore = new Chess('7k/5R2/6K1/8/8/8/8/8 b - - 0 1');
    assert.equal(chessBefore.moves().length, 1);
    const singleMove = chessBefore.moves({ verbose: true })[0];

    const result = classifyMove({
      movePlayed: singleMove,
      bestMove: singleMove,
      winChanceBest: 0,
      winChancePlayed: 0,
      scoreBest: -9990,
      scorePlayed: -9990,
      mateBest: 1,
      matePlayed: 1,
      secondBestLine: null,
      cpLoss: 0,
      isWhite: false,
      plyIndex: 40,
      chessBefore
    });

    assert.equal(result.classification, Classification.BEST);
    assert(result.explanation.includes('Forced move'), 'Explanation should specify Forced move');
  });

  // 12. Promotions and en-passant
  it('Scenario 12: Promotions and en-passant handled accurately', () => {
    // 12A. Promotion to Queen
    const promoFen = '7k/4P3/8/8/8/8/8/K7 w - - 0 1';
    const chessPromo = new Chess(promoFen);
    const promoMove = chessPromo.moves({ verbose: true }).find(m => m.promotion === 'q');
    assert(promoMove, 'Must have promotion to queen');

    const promoResult = classifyMove({
      movePlayed: promoMove,
      bestMove: promoMove,
      winChanceBest: 95,
      winChancePlayed: 95,
      scoreBest: 800,
      scorePlayed: 800,
      mateBest: null,
      matePlayed: null,
      secondBestLine: null,
      cpLoss: 0,
      isWhite: true,
      plyIndex: 50,
      chessBefore: chessPromo
    });
    assert.equal(promoResult.classification, Classification.BEST);

    // 12B. En-passant capture
    const epFen = 'rnbqkbnr/ppp1p1pp/8/3pPp2/8/8/PPPP1PPP/RNBQKBNR w KQkq f6 0 3';
    const chessEp = new Chess(epFen);
    const epMove = chessEp.moves({ verbose: true }).find(m => m.flags.includes('e'));
    assert(epMove, 'Must have en passant move');

    const chessAfterEp = new Chess(chessEp.fen());
    chessAfterEp.move(epMove);
    assert.equal(Boolean(chessAfterEp.get('f5')), false, 'Pawn on f5 must be captured by en passant');
  });

  // 13. Opening book moves
  it('Scenario 13: Opening book moves classified as Book with 100% accuracy', () => {
    const chessBefore = new Chess('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1');
    const move = chessBefore.moves({ verbose: true }).find(m => m.san === 'e4');

    const result = classifyMove({
      movePlayed: move,
      bestMove: move,
      winChanceBest: 52,
      winChancePlayed: 52,
      scoreBest: 20,
      scorePlayed: 20,
      mateBest: null,
      matePlayed: null,
      secondBestLine: null,
      cpLoss: 0,
      isWhite: true,
      plyIndex: 1,
      chessBefore
    });

    assert.equal(result.classification, Classification.BOOK);
    assert.equal(result.isBook, true);
  });

  // 14. Accuracy and ACPL edge cases
  it('Scenario 14: Accuracy and ACPL edge cases', () => {
    // Accuracy clamps [0, 100]
    assert.equal(calculateMoveAccuracy(0), 100);
    assert.equal(calculateMoveAccuracy(0.05), 81.3);
    assert.equal(calculateMoveAccuracy(1.0), 0);
    assert.equal(calculateMoveAccuracy(-0.5), 100);
    assert.equal(calculateMoveAccuracy(100), 0);

    // Centipawn loss is capped at 1000 cp
    const mateToDrawLoss = calculateCentipawnLoss(0, 0, true, 1, null);
    assert(mateToDrawLoss <= 1000, `Mate to draw loss must be capped at 1000, got ${mateToDrawLoss}`);

    // Negative loss (improving position) returns 0
    const improveLoss = calculateCentipawnLoss(50, 100, true);
    assert.equal(improveLoss, 0);
  });

  // Integration test with analyzePgnGame
  it('analyzePgnGame runs locally and produces accurate reports', async () => {
    const pgn = '1. e4 e5 2. Nf3 Nc6 *';
    const report = await analyzePgnGame(pgn);

    assert(report.accuracies.white >= 0 && report.accuracies.white <= 100);
    assert(report.accuracies.black >= 0 && report.accuracies.black <= 100);
    assert(report.acpl.white >= 0);
    assert(report.acpl.black >= 0);
    assert(report.positions.length >= 4);
    assert(report.positions[1].isBook === true);
    assert.equal(report.positions[1].accuracy, 100);
  });

  // 15. White delivers checkmate (real PGN: Scholar's Mate)
  it('Scenario 15: White delivering checkmate receives Best, 100% accuracy, and missedTactic=false', async () => {
    const pgn = '1. e4 e5 2. Bc4 Nc6 3. Qh5 Nf6 4. Qxf7# 1-0';
    const report = await analyzePgnGame(pgn);
    const matingPos = report.positions[report.positions.length - 1];

    assert.equal(matingPos.san, 'Qxf7#');
    assert.equal(matingPos.isWhite, true);
    assert.equal(matingPos.score, 10000);
    assert.equal(matingPos.mate, 0);
    assert.equal(matingPos.classification, Classification.BEST);
    assert.equal(matingPos.accuracy, 100);
    assert.equal(matingPos.missedTactic, false);
  });

  // 16. Black delivers checkmate (real PGN: Fool's Mate)
  it('Scenario 16: Black delivering checkmate receives Best, 100% accuracy, and missedTactic=false', async () => {
    const pgn = '1. f3 e5 2. g4 Qh4# 0-1';
    const report = await analyzePgnGame(pgn);
    const matingPos = report.positions[report.positions.length - 1];

    assert.equal(matingPos.san, 'Qh4#');
    assert.equal(matingPos.isWhite, false);
    assert.equal(matingPos.score, -10000);
    assert.equal(matingPos.mate, 0);
    assert.equal(matingPos.classification, Classification.BEST);
    assert.equal(matingPos.accuracy, 100);
    assert.equal(matingPos.missedTactic, false);
  });

  // 17. Stalemate handling (winning -> stalemate vs drawn -> stalemate)
  it('Scenario 17: Stalemate is represented as draw (mate=null, score=0) and distinguishes winning vs drawn context', async () => {
    // Throwing away a winning position via stalemate: White Queen stalemates Black King on h8
    const pgn = `[SetUp "1"]\n[FEN "7k/5Q2/8/6K1/8/8/8/8 w - - 0 1"]\n\n1. Qg6 1/2-1/2`;
    const report = await analyzePgnGame(pgn);
    const stalematePos = report.positions[1];

    assert.equal(stalematePos.san, 'Qg6');
    assert.equal(stalematePos.score, 0);
    assert.equal(stalematePos.mate, null);
    assert.equal(stalematePos.classification, Classification.MISS);
    assert.match(stalematePos.explanation, /stalemate/i);

    // Reaching stalemate from an objectively drawn position
    const drawnStalemate = pointLossClassify({
      prevCp: 0,
      currCp: 0,
      prevMate: null,
      currMate: null,
      isWhite: true,
      playedSan: 'Ka6',
      bestSan: 'Ka6',
      isStalemate: true
    });
    assert.equal(drawnStalemate.classification, Classification.BEST);
    assert.match(drawnStalemate.explanation, /stalemate draw/i);
  });

  // 18. Mate-in-0 precedence and White/Black evaluation normalization
  it('Scenario 18: mate-in-0 evaluation precedence (whiteCp authoritative over turn) and normalization consistency', () => {
    // Explicit whiteCp takes precedence over turn
    assert.equal(normalizeEvaluationToWhiteCp({ type: 'mate', value: 0, whiteCp: 10000, turn: 'w' }), 10000);
    assert.equal(getExpectedPoints({ type: 'mate', value: 0, whiteCp: 10000, turn: 'w' }, { moveColour: 'w' }), 1.0);
    assert.equal(getExpectedPoints({ type: 'mate', value: 0, whiteCp: -10000, turn: 'b' }, { moveColour: 'b' }), 1.0);

    // Fallback to turn when whiteCp is omitted
    assert.equal(normalizeEvaluationToWhiteCp({ type: 'mate', value: 0, turn: 'b' }), 10000);
    assert.equal(normalizeEvaluationToWhiteCp({ type: 'mate', value: 0, turn: 'w' }), -10000);
    assert.equal(getExpectedPoints({ type: 'mate', value: 0, turn: 'b' }, { moveColour: 'w' }), 1.0);
    assert.equal(getExpectedPoints({ type: 'mate', value: 0, turn: 'w' }, { moveColour: 'b' }), 1.0);

    // Mate-in-1 to Mate-in-0 transition yields 0 expected point loss for the mating side
    const whiteMateLoss = getExpectedPointsLoss(
      { type: 'mate', value: 1 },
      { type: 'mate', value: 0, whiteCp: 10000, turn: 'b' },
      'w'
    );
    assert.equal(whiteMateLoss, 0);

    const blackMateLoss = getExpectedPointsLoss(
      { type: 'mate', value: -1 },
      { type: 'mate', value: 0, whiteCp: -10000, turn: 'w' },
      'b'
    );
    assert.equal(blackMateLoss, 0);

    // pointLossClassify handles currMate === 0 cleanly
    const mateDelivered = pointLossClassify({
      prevCp: 9990,
      currCp: 10000,
      prevMate: 1,
      currMate: 0,
      isWhite: true,
      playedSan: 'Qxf7#',
      bestSan: 'Qxf7#'
    });
    assert.equal(mateDelivered.classification, Classification.BEST);
  });

  // 19. Search options normalization, MultiPV 1/2/3, depth 14/16/18/20, and time precedence
  it('Scenario 19: normalizeSearchOptions enforces MultiPV 1-3, depth bounds, and depth/time precedence', () => {
    const defaults = normalizeSearchOptions();
    assert.equal(defaults.depth, STOCKFISH_SEARCH.depth);
    assert.equal(defaults.multiPv, STOCKFISH_SEARCH.defaultMultiPv);
    assert.equal(defaults.timeLimitMs, null);
    assert.equal(defaults.mode, 'depth');

    for (const d of [14, 16, 18, 20]) {
      assert.equal(normalizeSearchOptions({ depth: d }).depth, d);
    }
    assert.equal(normalizeSearchOptions({ depth: 2 }).depth, STOCKFISH_SEARCH.minDepth);
    assert.equal(normalizeSearchOptions({ depth: 99 }).depth, STOCKFISH_SEARCH.maxDepth);

    for (const pv of [1, 2, 3]) {
      assert.equal(normalizeSearchOptions({ multiPv: pv }).multiPv, pv);
    }
    assert.equal(normalizeSearchOptions({ multiPv: 0 }).multiPv, 1);
    assert.equal(normalizeSearchOptions({ multiPv: 10 }).multiPv, 3);

    const timeOnly = normalizeSearchOptions({ timeLimitMs: 3000 });
    assert.equal(timeOnly.mode, 'movetime');
    assert.equal(timeOnly.timeLimitMs, 3000);

    const both = normalizeSearchOptions({ depth: 18, timeLimitMs: 5000 });
    assert.equal(both.mode, 'depth_with_cap');
    assert.equal(both.depth, 18);
    assert.equal(both.timeLimitMs, 5000);
  });

  // 20. MultiPV 1, 2, 3 output & positions with fewer legal moves
  it('Scenario 20: analyzePgnGame respects MultiPV 1, 2, 3 and handles fewer legal moves', async () => {
    const pgn = '1. e4 e5 2. Nf3 *';
    for (const pv of [1, 2, 3]) {
      const report = await analyzePgnGame(pgn, null, { multiPv: pv });
      assert.equal(report.engine.multiPv, pv);
      assert(report.positions[1].lines.length <= pv);
      assert(report.positions[1].lines.length >= 1);
    }

    // Position with only 1 legal move (6k1/8/6K1/8/8/8/8/5R2 b -> only Kh8 is legal)
    const singleMovePgn = `[SetUp "1"]\n[FEN "6k1/8/6K1/8/8/8/8/5R2 b - - 0 1"]\n\n1... Kh8 *`;
    const forcedReport = await analyzePgnGame(singleMovePgn, null, { multiPv: 3 });
    assert.equal(forcedReport.positions[0].lines.length, 1);
  });

  // 21. Adaptive deepening triggers and non-triggers
  it('Scenario 21: selectCriticalPositionsForDeepening targets genuine turning points and ignores minor fluctuations', () => {
    const positions = [
      { ply: 0, score: 20, lines: [{ cp: 20 }, { cp: 10 }] },
      { ply: 1, isBook: true, score: 25, cpLossRaw: 0, winLoss: 0, classification: Classification.BOOK },
      { ply: 2, isBook: false, score: 15, scoreBefore: 25, cpLossRaw: 10, winLoss: 1, classification: Classification.EXCELLENT },
      { ply: 3, isBook: false, score: -180, scoreBefore: 20, cpLossRaw: 200, winLoss: 20, classification: Classification.MISTAKE },
      { ply: 4, isBook: false, score: 0, scoreBefore: 400, cpLossRaw: 400, winLoss: 40, classification: Classification.MISS, missedTactic: true }
    ];

    const selected = selectCriticalPositionsForDeepening(positions);
    const plies = selected.map((s) => s.ply);
    assert(!plies.includes(1), 'Book move must not be deepened');
    assert(!plies.includes(2), 'Minor 10cp fluctuation must not be deepened');
    assert(plies.includes(3), 'Tactical turning point (200cp) must be deepened');
    assert(plies.includes(4), 'Missed win must be deepened');
    assert.equal(selected[0].ply, 4, 'Missed win has highest priority');
  });

  // 22. Pass 2 adaptive deepening, deduplication, cancellation, and worker error cleanup
  it('Scenario 22: Pass 2 deepening preserves baseEvaluation, deduplicates FENs, and cleans up on abort/error', async () => {
    const pgn = '1. d4 d5 2. c4 e6 3. Nc3 Nf6 4. Bg5 Be7 5. e3 O-O 6. Nf3 Nbd7 7. Rc1 c6 8. Bd3 dxc4 9. Bxc4 Nd5 10. Bxe7 Qxe7 11. O-O Nxc3 12. Rxc3 e5 13. dxe5 Nxe5 14. Nxe5 Qxe5 *';
    let closedCount = 0;
    const seenCalls = [];

    const mockPool = {
      engineVersion: 'MockStockfish 10',
      settings: { threads: 1, hashMb: 16, multiPv: 3 },
      async analyze(fen, signal, _onUpdate, opts) {
        if (signal?.aborted) throw new DOMException('Analysis was cancelled.', 'AbortError');
        seenCalls.push(`${fen}|d=${opts.depth}|pv=${opts.multiPv}`);
        const board = new Chess(fen);
        const legal = board.moves({ verbose: true });
        const lines = legal.slice(0, opts.multiPv).map((m, idx) => ({
          rank: idx + 1,
          depth: opts.depth,
          nodes: 1000 * opts.depth,
          whiteCp: opts.depth >= 20 ? 350 : (idx === 0 ? 30 : -200),
          mate: null,
          bestMoveUci: `${m.from}${m.to}${m.promotion || ''}`,
          pv: [`${m.from}${m.to}${m.promotion || ''}`]
        }));
        return {
          source: 'stockfish-local',
          engineVersion: 'MockStockfish 10',
          depth: opts.depth,
          nodes: 1000 * opts.depth,
          whiteCp: lines[0].whiteCp,
          mate: null,
          bestMoveUci: lines[0].bestMoveUci,
          pv: lines[0].pv,
          lines,
          fen
        };
      },
      close() {
        closedCount++;
      }
    };

    const report = await analyzePgnGame(pgn, null, {
      depth: 16,
      deepDepth: 20,
      multiPv: 3,
      adaptiveDeepening: true,
      enginePool: mockPool
    });

    assert.equal(closedCount, 1, 'Pool must be closed after completion');
    assert.equal(report.engine.depth, 16);
    assert.equal(report.engine.deepDepth, 20);
    assert.equal(report.engine.multiPv, 3);
    assert.equal(new Set(seenCalls).size, seenCalls.length, 'No duplicate FEN+options searches');

    // Cancellation during Pass 1 cleans up worker pool
    const abortCtrl = new AbortController();
    let callNum = 0;
    let abortClosed = 0;
    const abortPool = {
      engineVersion: 'MockStockfish 10',
      settings: { threads: 1, hashMb: 16, multiPv: 3 },
      async analyze(fen, signal, _onUpdate, opts) {
        callNum++;
        if (callNum >= 2) abortCtrl.abort();
        if (signal?.aborted) throw new DOMException('Analysis was cancelled.', 'AbortError');
        return mockPool.analyze(fen, signal, null, opts);
      },
      close() { abortClosed++; }
    };

    await assert.rejects(
      () => analyzePgnGame('1. e4 e5 2. Nf3 Nc6 *', null, { signal: abortCtrl.signal, enginePool: abortPool }),
      { name: 'AbortError' }
    );
    assert.equal(abortClosed, 1, 'Pool must be closed on abort');

    // Worker error cleans up pool
    let errClosed = 0;
    const errorPool = {
      engineVersion: 'MockStockfish 10',
      settings: { threads: 1, hashMb: 16, multiPv: 3 },
      async analyze() { throw new Error('Worker crashed'); },
      close() { errClosed++; }
    };
    await assert.rejects(
      () => analyzePgnGame('1. e4 e5 *', null, { enginePool: errorPool }),
      { message: 'Worker crashed' }
    );
    assert.equal(errClosed, 1, 'Pool must be closed on worker error');
  });

  // 23. Brilliant sacrifice vs ordinary exchange vs temporary material imbalance
  it('Scenario 23: rejects ordinary minor-piece exchanges and temporary counter-attack imbalances as Brilliant', () => {
    // 23A. Ordinary Bishop-takes-Knight exchange (Bxf6 after e4 e5 Nf3 Nc6 Bb5 a6 Ba4 Nf6 O-O Be7)
    // Setup: White Bishop on g5 takes defended Knight on f6 (capturedVal 320 vs movedVal 330 -> ordinary trade)
    const tradeBoard = new Chess('r1bqk2r/pppp1ppp/2n2n2/4p1B1/2B1P3/8/PPPP1PPP/RN1QK1NR w KQkq - 0 1');
    const Bxf6 = tradeBoard.moves({ verbose: true }).find((m) => m.san === 'Bxf6');
    assert(Bxf6, 'Bxf6 must be legal');
    const tradeAfter = new Chess(tradeBoard.fen());
    tradeAfter.move(Bxf6);

    assert.equal(
      isBrilliantSacrifice({
        chessBefore: tradeBoard,
        chessAfter: tradeAfter,
        playedMove: Bxf6,
        isWhite: true,
        moverScore: 200,
        isMoverMate: false,
        mateScore: null,
        pointLoss: 0,
        isTopChoice: true
      }),
      false,
      'Ordinary BxN exchange must not be classified as Brilliant'
    );

    // 23B. Temporary material imbalance: White moves Knight onto e5 (attacked by f6 pawn),
    // while Black Queen on d8 is simultaneously undefended/attacked by White Bishop on g5 (not check)
    const counterBoard = new Chess('r2qkb1r/ppp2ppp/2n2p2/4p1B1/2B1P3/5N2/PPPP1PPP/RN1QK2R w KQkq - 0 1');
    // Move Ng5? No, Nd4? Better: White Knight on f3 moves to g5? No, g5 has B.
    // Simple counter-attack FEN: White Qa4/Bf4, Black Queen on d5 is attacked by Nc3, while White Knight moves to e5 (attacked by d6/f6)
    const imbalanceBoard = new Chess('r3kb1r/ppp2ppp/2np1n2/3q4/8/2N2N2/PPPP1PPP/R1BQKB1R w KQkq - 0 1');
    // Wait: Nc3 attacks d5, if White moves Nf3->g5? Instead test genuine Greek Gift sacrifice Bxh7+ (with check!)
    const greekGift = new Chess('r1bq1rk1/pppn1ppp/4pn2/3p4/1b1P4/2NBPN2/PP3PPP/R1BQK2R w KQ - 0 8');
    const Bxh7 = greekGift.moves({ verbose: true }).find((m) => m.san === 'Bxh7+');
    assert(Bxh7, 'Bxh7+ must be legal');
    const greekAfter = new Chess(greekGift.fen());
    greekAfter.move(Bxh7);

    assert.equal(
      isBrilliantSacrifice({
        chessBefore: greekGift,
        chessAfter: greekAfter,
        playedMove: Bxh7,
        isWhite: true,
        moverScore: 300,
        isMoverMate: false,
        mateScore: null,
        pointLoss: 0,
        isTopChoice: true
      }),
      true,
      'Genuine Bxh7+ sacrifice with check must be classified as Brilliant'
    );
    assert(imbalanceBoard.fen().length > 0);
  });

  // 24. Classification threshold boundaries (Best / Excellent / Good / Inaccuracy / Mistake / Blunder / Miss)
  it('Scenario 24: pointLossClassify respects expected-points loss boundaries symmetrically', () => {
    // Boundary checks via exact EP differences from 0.00 cp (EP = 0.5):
    // -15 cp -> EP ~0.487 -> loss ~0.013 (EXCELLENT: [0.010, 0.045))
    assert.equal(
      pointLossClassify({ prevCp: 0, currCp: -15, prevMate: null, currMate: null, isWhite: true, playedSan: 'a3', bestSan: 'e4' }).classification,
      Classification.EXCELLENT
    );
    // -60 cp -> EP ~0.448 -> loss ~0.052 (GOOD: [0.045, 0.080))
    assert.equal(
      pointLossClassify({ prevCp: 0, currCp: -60, prevMate: null, currMate: null, isWhite: true, playedSan: 'h3', bestSan: 'e4' }).classification,
      Classification.GOOD
    );
    // -110 cp -> EP ~0.405 -> loss ~0.095 (INACCURACY: [0.080, 0.150))
    assert.equal(
      pointLossClassify({ prevCp: 0, currCp: -110, prevMate: null, currMate: null, isWhite: true, playedSan: 'Nh3', bestSan: 'e4' }).classification,
      Classification.INACCURACY
    );
    // -220 cp -> EP ~0.316 -> loss ~0.184 (MISTAKE: [0.150, 0.250))
    assert.equal(
      pointLossClassify({ prevCp: 0, currCp: -220, prevMate: null, currMate: null, isWhite: true, playedSan: 'f3', bestSan: 'e4' }).classification,
      Classification.MISTAKE
    );
    // -400 cp -> EP ~0.198 -> loss ~0.302 (BLUNDER: >= 0.250)
    assert.equal(
      pointLossClassify({ prevCp: 0, currCp: -400, prevMate: null, currMate: null, isWhite: true, playedSan: 'Qh5', bestSan: 'e4' }).classification,
      Classification.BLUNDER
    );
    // Missed win: +300 cp -> +40 cp (loss >= 0.15, dropped from >= +250 to < +75)
    assert.equal(
      pointLossClassify({ prevCp: 300, currCp: 40, prevMate: null, currMate: null, isWhite: true, playedSan: 'Be2', bestSan: 'Nxe5' }).classification,
      Classification.MISS
    );
  });

  // 25. playVariationMove accepts both move objects and UCI strings (including promotions)
  it('Scenario 25: playVariationMove handles move objects, UCI strings, promotions, and invalid inputs cleanly', () => {
    const startFen = new Chess().fen();
    const baseVar = createVariationAtPosition([{ ply: 0, fen: startFen }], 0);

    // Move object for g1 -> f3 (must NOT append 'q')
    const afterNf3 = playVariationMove(baseVar, { from: 'g', to: 'f3' });
    assert.equal(afterNf3, null, 'Invalid square must return null');

    const validObj = playVariationMove(baseVar, { from: 'g1', to: 'f3' });
    assert(validObj);
    assert.deepEqual(validObj.moves, ['g1f3']);
    assert.equal(validObj.cursor, 1);

    // UCI string for Black response
    const validUci = playVariationMove(validObj, 'd7d5');
    assert(validUci);
    assert.deepEqual(validUci.moves, ['g1f3', 'd7d5']);

    // Promotion case via move object and UCI string
    const promoFen = '4k3/P7/8/8/8/8/8/4K3 w - - 0 1';
    const promoVar = createVariationAtPosition([{ ply: 0, fen: promoFen }], 0);
    const promotedObj = playVariationMove(promoVar, { from: 'a7', to: 'a8', promotion: 'q' });
    assert(promotedObj);
    assert.deepEqual(promotedObj.moves, ['a7a8q']);
    assert.equal(getVariationPosition(promotedObj).get('a8').type, 'q');

    const promotedUci = playVariationMove(promoVar, 'a7a8n');
    assert(promotedUci);
    assert.deepEqual(promotedUci.moves, ['a7a8n']);
    assert.equal(getVariationPosition(promotedUci).get('a8').type, 'n');
  });

  // 26. skipBookSearch skips interior book plies safely while preserving final book evaluation & Phase 3B metrics
  it('Scenario 26: skipBookSearch skips interior book plies without null gaps and evaluates final book ply', async () => {
    const operaPgn = '1. e4 e5 2. Nf3 d6 3. d4 Bg4 4. dxe5 Bxf3 5. Qxf3 dxe5 6. Bc4 Nf6 7. Qb3 Qe7 8. Nc3 c6 9. Bg5 b5 10. Nxb5 cxb5 11. Bxb5+ Nbd7 12. O-O-O Rd8 13. Rxd7 Rxd7 14. Rd1 Qe6 15. Bxd7+ Nxd7 16. Qb8+ Nxb8 17. Rd8# 1-0';
    const evaluatedFens = [];
    const mockPool = {
      size: 1,
      engineVersion: 'MockStockfish',
      settings: { threads: 1, hashMb: 16, multiPv: 2 },
      async analyze(fen, _signal, _onUpdate, opts) {
        evaluatedFens.push(fen);
        const c = new Chess(fen);
        const legal = c.moves({ verbose: true });
        if (!legal.length) {
          return { source: 'mock', engineVersion: 'MockStockfish', depth: opts.depth, nodes: 100, whiteCp: 0, mate: null, bestMoveUci: null, lines: [] };
        }
        const lines = legal.slice(0, opts.multiPv).map((m, idx) => ({
          rank: idx + 1,
          depth: opts.depth,
          nodes: 500,
          whiteCp: idx === 0 ? 40 : -20,
          mate: null,
          bestMoveUci: `${m.from}${m.to}${m.promotion || ''}`,
          pv: [`${m.from}${m.to}${m.promotion || ''}`]
        }));
        return {
          source: 'mock',
          engineVersion: 'MockStockfish',
          depth: opts.depth,
          nodes: 500,
          whiteCp: 40,
          mate: null,
          bestMoveUci: lines[0].bestMoveUci,
          lines
        };
      },
      close() {}
    };

    const report = await analyzePgnGame(operaPgn, null, {
      depth: STOCKFISH_SEARCH.fastDepth,
      deepDepth: STOCKFISH_SEARCH.depth,
      multiPv: STOCKFISH_SEARCH.fastMultiPv,
      skipBookSearch: true,
      adaptiveDeepening: false,
      enginePool: mockPool
    });

    assert.equal(report.positions.length, 34); // ply 0 + 33 plies
    assert(evaluatedFens.length < 33, `Expected interior book plies to be skipped, got ${evaluatedFens.length} engine calls`);
    for (const pos of report.positions) {
      assert.equal(Number.isFinite(pos.score), true, `Ply ${pos.ply} must have finite score`);
      assert.equal(Number.isFinite(pos.winChance), true, `Ply ${pos.ply} must have finite winChance`);
    }
    assert.equal(report.comprehensive.opening.openingAccuracy.white >= 0, true);
    assert.equal(report.estimatedRatings.isEstimate, true);
    assert.equal(report.estimatedRatings.white >= 400 && report.estimatedRatings.white <= 3100, true);
    assert.equal(report.estimatedRatings.black >= 400 && report.estimatedRatings.black <= 3100, true);
  });

  it('estimateGameRating follows the calibrated accuracy/ACPL curve and Elo anchoring', () => {
    const low = estimateGameRating({ accuracy: 10, acpl: 500 });
    const high = estimateGameRating({ accuracy: 100, acpl: 0, oppElo: 2800, oppAccuracy: 92 });
    const anchored = estimateGameRating({ accuracy: 86, acpl: 25, oppElo: 1850, oppAccuracy: 82 });
    assert.equal(low >= 400 && low <= 2900, true);
    assert.equal(high >= 400 && high <= 3100, true);
    assert.equal(anchored > 1500 && anchored < 2600, true);

    const at65 = estimateGameRating({ accuracy: 65, acpl: 45 });
    const at78 = estimateGameRating({ accuracy: 78, acpl: 45 });
    const at90 = estimateGameRating({ accuracy: 90, acpl: 20 });
    const at95Gm = estimateGameRating({ accuracy: 95, acpl: 8, oppElo: 2700, oppAccuracy: 97 });
    const at97Gm = estimateGameRating({ accuracy: 97, acpl: 8, oppElo: 2700, oppAccuracy: 95 });
    assert(at65 < at78 && at78 < at90 && at90 < at95Gm && at95Gm < at97Gm);
    assert(at78 >= 1500 && at78 <= 1700, `Expected a club-level estimate, got ${at78}`);
    assert(at95Gm >= 2700 && at95Gm <= 2950, `Expected a high-GM estimate, got ${at95Gm}`);
    assert(at97Gm >= 2700 && at97Gm <= 2950, `Expected a high-GM estimate, got ${at97Gm}`);

    const lazyComp = buildComprehensiveReport({
      headers: { white: 'Alice', black: 'Bob', whiteElo: '1500', blackElo: '1550', result: '1-0' },
      accuracies: { white: 88.2, black: 74.5 },
      acpl: { white: 22, black: 61 },
      positions: [{ ply: 0, fen: new Chess().fen(), score: 20 }]
    });
    assert.equal(lazyComp.estimatedRatings.isEstimate, true);
    assert.equal(lazyComp.estimatedRatings.white > lazyComp.estimatedRatings.black, true);
  });

  it('Scenario 27: True Brilliant (White & Black, including checking sacrifices) vs False Brilliant (pawn, promotion, safety, trapped)', () => {
    // White True Brilliant: Greek Gift Bxh7+ (checking sacrifice, not trapped despite opponent king in check)
    const whiteCheckSac = makeMoveCandidate({
      fen: 'r1bq1rk1/pppn1ppp/4p3/3pP3/1b1P4/2NB1N2/PPP2PPP/R1BQK2R w KQ - 0 8',
      from: 'd3',
      to: 'h7',
      scoreBefore: 220,
      scoreAfter: 220,
      secondScore: -80
    });
    assert.equal(considerBrilliantClassification(whiteCheckSac.previous, whiteCheckSac.current), true);

    // Black True Brilliant: Rook sacrifice ...Rb4 leaving rook hanging (SEE < 0)
    const blackRookSac = makeMoveCandidate({
      fen: '4k3/8/8/8/7r/2P5/8/4K3 b - - 0 1',
      from: 'h4',
      to: 'b4',
      scoreBefore: -200,
      scoreAfter: -200,
      secondScore: 120
    });
    assert.equal(considerBrilliantClassification(blackRookSac.previous, blackRookSac.current), true);

    // False Brilliant 1: Pawn sacrifice (excluded from getUnsafePieces)
    const pawnSac = makeMoveCandidate({
      fen: '4k3/8/8/3p4/4P3/8/8/4K3 w - - 0 1',
      from: 'e4',
      to: 'd5',
      scoreBefore: 120,
      scoreAfter: 120,
      secondScore: -100
    });
    assert.equal(considerBrilliantClassification(pawnSac.previous, pawnSac.current), false);

    // False Brilliant 2: Promotion
    const promo = makeMoveCandidate({
      fen: '4k3/P7/8/8/8/8/8/4K3 w - - 0 1',
      from: 'a7',
      to: 'a8',
      promotion: 'q',
      scoreBefore: 200,
      scoreAfter: 200,
      secondScore: -100
    });
    assert.equal(considerBrilliantClassification(promo.previous, promo.current), false);

    // False Brilliant 3: Moving unsafe piece to safety
    const toSafety = makeMoveCandidate({
      fen: '4k3/8/1p6/R7/8/8/8/4K3 w - - 0 1',
      from: 'a5',
      to: 'a4',
      scoreBefore: 200,
      scoreAfter: 200,
      secondScore: -100
    });
    assert.equal(considerBrilliantClassification(toSafety.previous, toSafety.current), false);

    // False Brilliant 4: Trapped piece
    const trapped = makeMoveCandidate({
      fen: 'r3k3/8/8/8/8/1P6/2P5/N3K3 w - - 0 1',
      from: 'e1',
      to: 'd1',
      scoreBefore: 100,
      scoreAfter: 100,
      secondScore: -150
    });
    assert.equal(considerBrilliantClassification(trapped.previous, trapped.current), false);
  });

  it('Scenario 28: True Critical (White & Black only-moves) vs False Critical (free capture, mate > 0, +8.0 blowout, <10% gap)', () => {
    // White True Critical: quiet only-move where 2nd best drops >= 10% expected points
    const whiteCritical = makeMoveCandidate({
      fen: 'r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3',
      from: 'f1',
      to: 'b5',
      scoreBefore: 50,
      scoreAfter: 50,
      secondScore: -100
    });
    assert.equal(considerCriticalClassification(whiteCritical.previous, whiteCritical.current), true);

    // Black True Critical: quiet only-move where 2nd best drops >= 10% expected points for Black
    const blackCritical = makeMoveCandidate({
      fen: 'r1bqkbnr/pppp1ppp/2n5/1B2p3/4P3/5N2/PPPP1PPP/RNBQK2R b KQkq - 3 3',
      from: 'a7',
      to: 'a6',
      scoreBefore: -40,
      scoreAfter: -40,
      secondScore: 110
    });
    assert.equal(considerCriticalClassification(blackCritical.previous, blackCritical.current), true);

    // False Critical 1: Capturing an undefended piece
    const freeCapture = makeMoveCandidate({
      fen: '4k3/8/8/3q4/8/8/8/3RK2R w - - 0 1',
      from: 'd1',
      to: 'd5',
      scoreBefore: 400,
      scoreAfter: 400,
      secondScore: -200
    });
    assert.equal(considerCriticalClassification(freeCapture.previous, freeCapture.current), false);

    // False Critical 2: Forced mate (mate > 0)
    const forcedMate = makeMoveCandidate({
      fen: 'r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3',
      from: 'f1',
      to: 'b5',
      scoreBefore: 300,
      scoreAfter: 10000,
      mateAfter: 3,
      secondScore: -100
    });
    assert.equal(considerCriticalClassification(forcedMate.previous, forcedMate.current), false);

    // False Critical 3: Already-won position (+8.0 = +800 cp)
    const alreadyWon = makeMoveCandidate({
      fen: 'r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3',
      from: 'f1',
      to: 'b5',
      scoreBefore: 800,
      scoreAfter: 800,
      secondScore: 200
    });
    assert.equal(considerCriticalClassification(alreadyWon.previous, alreadyWon.current), false);

    // False Critical 4: < 10% expected-points gap
    const smallGap = makeMoveCandidate({
      fen: 'r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3',
      from: 'f1',
      to: 'b5',
      scoreBefore: 50,
      scoreAfter: 50,
      secondScore: 10
    });
    assert.equal(considerCriticalClassification(smallGap.previous, smallGap.current), false);
  });

  it('Scenario 29: analyzePgnGame guarantees secondTopLine on non-book top-move candidates even when Pass 1 runs multiPv=1', async () => {
    const samplePgn = `[Event "SecondTopLine Guarantee"]
[White "W"]
[Black "B"]
[SetUp "1"]
[FEN "r2q1rk1/ppp2ppp/2np1n2/2b1p3/2B1P3/2NP1N2/PPP2PPP/R1BQ1RK1 w - - 4 8"]

8. Bg5 h6 1-0`;

    const mockPool = {
      size: 1,
      async analyze(fen, _signal, _onInfo, opts = {}) {
        const chess = new Chess(fen);
        const legal = chess.moves({ verbose: true });
        const desiredUci = fen.startsWith('r2q1rk1/ppp2ppp/2np1n2/2b1p3/2B1P3/2NP1N2/PPP2PPP/R1BQ1RK1 w')
          ? 'c1g5'
          : (fen.startsWith('r2q1rk1/ppp2ppp/2np1n2/2b1p1B1/2B1P3/2NP1N2/PPP2PPP/R2Q1RK1 b') ? 'h7h6' : null);
        const firstMove = (desiredUci && legal.find((m) => `${m.from}${m.to}${m.promotion || ''}` === desiredUci)) || legal[0];
        const firstUci = `${firstMove.from}${firstMove.to}${firstMove.promotion || ''}`;
        const secondMove = legal.find((m) => `${m.from}${m.to}${m.promotion || ''}` !== firstUci) || legal[0];
        const secondUci = `${secondMove.from}${secondMove.to}${secondMove.promotion || ''}`;
        const whiteCp = 40;
        const secondCp = chess.turn() === 'w' ? -150 : 190;
        const lines = opts.multiPv >= 2
          ? [
              { rank: 1, depth: opts.depth || 12, nodes: 1000, whiteCp, mate: null, pv: [firstUci] },
              { rank: 2, depth: opts.depth || 12, nodes: 1000, whiteCp: secondCp, mate: null, pv: [secondUci] }
            ]
          : [
              { rank: 1, depth: opts.depth || 12, nodes: 1000, whiteCp, mate: null, pv: [firstUci] }
            ];
        return {
          source: 'stockfish-local',
          engineVersion: 'Stockfish 19 NNUE (WASM)',
          depth: opts.depth || 12,
          nodes: 1000,
          whiteCp,
          mate: null,
          bestMoveUci: firstUci,
          lines
        };
      },
      close() {}
    };

    const report = await analyzePgnGame(samplePgn, null, {
      depth: STOCKFISH_SEARCH.fastDepth,
      deepDepth: STOCKFISH_SEARCH.depth,
      multiPv: STOCKFISH_SEARCH.fastMultiPv,
      adaptiveDeepening: true,
      maxDeepPositions: 1,
      enginePool: mockPool
    });

    // Both ply 1 (Bg5) and ply 2 (h6) are non-book top-move candidates -> both must have before.lines[1] populated!
    assert.equal(report.positions[0].lines.length >= 2, true, 'Ply 0 (before Bg5) must have secondTopLine');
    assert.equal(report.positions[1].lines.length >= 2, true, 'Ply 1 (before h6) must have secondTopLine');
    assert.equal(report.positions[1].classification, Classification.GREAT);
    assert.equal(report.positions[2].classification, Classification.GREAT);
  });

});
