import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { Chess } from 'chess.js';
import { analyzeOpeningPhase } from '../frontend/src/services/openingAnalysisService.js';
import { detectMoveMotifs, analyzeTacticalMotifs } from '../frontend/src/services/tacticalMotifService.js';
import { detectPhaseBoundaries, analyzeGamePhases } from '../frontend/src/services/phaseAnalysisService.js';
import { selectCriticalMoments } from '../frontend/src/services/criticalMomentsService.js';
import { analyzePgnGame, buildComprehensiveReport } from '../frontend/src/services/gameAnalysisEngine.js';
import { validatePgn, validateReport } from '../backend/services/validation.js';

describe('Phase 3B Increment 1: Opening Analysis & Tactical Motif Services', () => {

  it('Opening Analysis: computes opening-only accuracy, identifies local-book deviation, and never flags sound deviations as mistakes', () => {
    const positions = [
      { ply: 0, fen: new Chess().fen(), score: 20, mate: null, isBook: false },
      { ply: 1, moveNumber: 1, isWhite: true, san: 'e4', isBook: true, eco: 'C20', opening: "King's Pawn Game", accuracy: 100, classification: 'book', score: 20, cpLoss: 0 },
      { ply: 2, moveNumber: 1, isWhite: false, san: 'e5', isBook: true, eco: 'C20', opening: 'Open Game', accuracy: 100, classification: 'book', score: 25, cpLoss: 0 },
      { ply: 3, moveNumber: 2, isWhite: true, san: 'Nf3', isBook: true, eco: 'C40', opening: "King's Knight Opening", accuracy: 100, classification: 'book', score: 30, cpLoss: 0 },
      // Sound out-of-book move (excellent, NOT an opening mistake)
      { ply: 4, moveNumber: 2, isWhite: false, san: 'd6', isBook: false, accuracy: 96, classification: 'excellent', score: 45, cpLoss: 15, bestMove: { san: 'Nc6' } },
      // Opening mistake later in opening phase
      { ply: 5, moveNumber: 3, isWhite: true, san: 'Bc4', isBook: false, accuracy: 65, classification: 'mistake', score: -80, cpLoss: 125, bestMove: { san: 'd4' } },
      // Middlegame blunder (outside openingEndPly=5) must NOT pollute opening accuracy
      { ply: 6, moveNumber: 3, isWhite: false, san: 'Qe7', isBook: false, accuracy: 10, classification: 'blunder', score: 300, cpLoss: 380, bestMove: { san: 'Be7' } }
    ];

    const report = analyzeOpeningPhase(positions, { openingEndPly: 5 });

    assert.equal(report.eco, 'C40');
    assert.equal(report.lastBookPly, 3);
    assert.equal(report.openingEndPly, 5);
    assert.equal(report.firstDeviation.ply, 4);
    assert.equal(report.firstDeviation.san, 'd6');
    assert.equal(report.firstDeviation.isEngineMistake, false, 'Playable deviation must not be flagged as mistake');
    assert.equal(report.openingMistakes.length, 1);
    assert.equal(report.openingMistakes[0].ply, 5);
    // Black opening accuracy uses only plies 2 and 4: (100 + 96) / 2 = 98
    assert.equal(report.openingAccuracy.black, 98);
    // White opening accuracy uses plies 1, 3, 5: (100 + 100 + 65) / 3 = 88.3
    assert.equal(report.openingAccuracy.white, 88.3);
    assert.match(report.bookCoverageNote, /local/i);
  });

  it('Tactical Motifs: detects verified Knight fork and rejects false/capturable forks', () => {
    // White Knight on d5 plays Nc7+ forking King on e8 and Rook on a8
    const forkBoard = new Chess('r3k3/8/8/3N4/8/8/8/4K3 w - - 0 1');
    const nc7 = forkBoard.moves({ verbose: true }).find((m) => m.san === 'Nc7+');
    assert(nc7);

    const motifs = detectMoveMotifs(forkBoard, nc7);
    assert(motifs.some((m) => m.type === 'fork'), 'Nc7+ must be detected as a fork');

    // Knight moves to f7 where Black King/Rook isn't forked or Knight is immediately captured for free by Rook
    const badForkBoard = new Chess('r3k3/8/4r3/3N4/8/8/8/4K3 w - - 0 1');
    const nf6 = badForkBoard.moves({ verbose: true }).find((m) => m.san === 'Nf6+');
    // Note: Nf6+ IS check, wait: Black can capture with Rook Rxf6 (not check-immune, but it's check!).
    // Test a non-check square where Knight attacks two pieces but is undefended and attacked by a pawn:
    const pawnCaptureBoard = new Chess('r3k3/4p3/8/8/2N5/8/8/4K3 w - - 0 1');
    // Wait: Nd6+ is check; test Nb6 attacking a8 rook and d7? Put a Queen on d7 and pawn on c7:
    const freeCaptureBoard = new Chess('r3k3/2pq4/8/8/2N5/8/8/4K3 w - - 0 1');
    const nb6 = freeCaptureBoard.moves({ verbose: true }).find((m) => m.san === 'Nb6');
    assert(nb6);
    const nb6Motifs = detectMoveMotifs(freeCaptureBoard, nb6);
    assert(!nb6Motifs.some((m) => m.type === 'fork'), 'Undefended fork capturable by pawn (cxb6) must be rejected');
  });

  it('Tactical Motifs: detects legal absolute pin & skewer, and rejects aligned pieces that are not true pins', () => {
    // Absolute pin: White Bb5 pins Black Nc6 to Ke8 (d7 square is empty)
    const pinBoard = new Chess('r1bqkbnr/ppp2ppp/2np4/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 0 4');
    const bb5 = pinBoard.moves({ verbose: true }).find((m) => m.san === 'Bb5');
    assert(bb5);
    const pinMotifs = detectMoveMotifs(pinBoard, bb5);
    assert(pinMotifs.some((m) => m.type === 'pin' && m.absolute === true), 'Bb5 pinning Nc6 to Ke8 must be detected');

    // False pin: White Ba4 aligned with Black b5 pawn and c6 knight, but b5 is NOT worth less than c6? No, b5(100) < c6(320),
    // Wait: if Black pawn on b5 can capture undefended Ba4 (if Bishop was on a4 and pawn on b5? No, pawn captures diagonally forward b5->a4? Black pawns move down! b5->a4 IS a capture!).
    const fakePinBoard = new Chess('4k3/8/2n5/1p6/8/1B6/8/4K3 w - - 0 1');
    const ba4 = fakePinBoard.moves({ verbose: true }).find((m) => m.san === 'Ba4');
    assert(ba4);
    const fakeMotifs = detectMoveMotifs(fakePinBoard, ba4);
    assert(!fakeMotifs.some((m) => m.type === 'pin'), 'Undefended bishop capturable by front pawn (bxa4) must not be a pin');

    // Skewer: White Ra1->Ra8+ skewering Black Ke8 with Qh8 behind
    const skewerBoard = new Chess('4k2q/8/8/8/8/8/8/R3K3 w - - 0 1');
    const ra8 = skewerBoard.moves({ verbose: true }).find((m) => m.san === 'Ra8+');
    assert(ra8);
    const skewerMotifs = detectMoveMotifs(skewerBoard, ra8);
    assert(skewerMotifs.some((m) => m.type === 'skewer'), 'Ra8+ skewering Ke8 and Qh8 must be detected');
  });

  it('Tactical Motifs: detects discovered check and missed tactics from engine best continuation', () => {
    // Discovered check: White Re1, White Nd5 on e5? Put White Re1, White Ne4, Black Ke8. Move Nf6+ or Nd6+!
    const discBoard = new Chess('4k3/8/8/8/4N3/8/8/4R1K1 w - - 0 1');
    const nf6 = discBoard.moves({ verbose: true }).find((m) => m.san === 'Nf6+');
    assert(nf6);
    const discMotifs = detectMoveMotifs(discBoard, nf6);
    assert(discMotifs.some((m) => m.type === 'discovered_check'), 'Nf6+ uncovering Re1 check must be detected');

    // Missed fork on engine bestMove in analyzeTacticalMotifs
    const beforeFen = 'r3k3/8/8/3N4/8/8/8/4K3 w - - 0 1';
    const b = new Chess(beforeFen);
    const played = b.move('Kd1');
    const positions = [
      {
        ply: 0,
        fen: beforeFen,
        lines: [{ continuationUci: ['d5c7'] }]
      },
      {
        ply: 1,
        moveNumber: 1,
        isWhite: true,
        san: played.san,
        uci: `${played.from}${played.to}`,
        fen: b.fen(),
        isBook: false,
        classification: 'blunder',
        cpLoss: 500,
        bestMove: { san: 'Nc7+', uci: 'd5c7' }
      }
    ];

    const summary = analyzeTacticalMotifs(positions);
    assert.equal(summary.motifsMissed.length, 1);
    assert(summary.motifsMissed[0].motifs.includes('fork'), 'Missed Nc7+ fork must be identified from engine line');
  });

  it('Phase Detection: handles queenless middlegames, pawn-only endgames, opposite-side material, and direct opening-to-endgame', () => {
    // 1. Queenless middlegame (2R + 2Minor each: mat = 16 each -> NOT endgame!)
    const queenlessMidFen = 'r1b2rk1/pppp1ppp/2n2n2/4p3/4P3/2N2N2/PPPP1PPP/R1B2RK1 w - - 0 11';
    const qMidPositions = Array.from({ length: 16 }, (_, ply) => ({
      ply,
      fen: ply === 0 ? new Chess().fen() : queenlessMidFen,
      isBook: ply <= 6,
      isWhite: ply % 2 === 1,
      accuracy: 95,
      score: 0,
      classification: ply <= 6 ? 'book' : 'good'
    }));
    const qMidPhases = analyzeGamePhases(qMidPositions);
    assert.equal(qMidPhases.middlegame.present, true, 'Queenless position with 2R+2Minor each must be middlegame');
    assert.equal(qMidPhases.endgame.present, false, 'Queenless position with 2R+2Minor each must NOT be endgame');

    // 2. Direct opening-to-endgame transition + Pawn-only endgame
    const pawnEndgameFen = '8/5pk1/6p1/8/8/5P2/5K2/8 w - - 0 10';
    const directEgPositions = Array.from({ length: 12 }, (_, ply) => ({
      ply,
      fen: ply < 8 ? new Chess().fen() : pawnEndgameFen,
      isBook: ply <= 4,
      isWhite: ply % 2 === 1,
      accuracy: 92,
      score: 40,
      classification: ply <= 4 ? 'book' : 'good'
    }));
    const directPhases = analyzeGamePhases(directEgPositions);
    assert.equal(directPhases.boundaries.endgameStartPly, 8);
    assert.equal(directPhases.middlegame.present, false, 'Direct opening-to-endgame has no middlegame');
    assert.equal(directPhases.endgame.present, true);
    assert.equal(directPhases.endgame.endgameType, 'Pawn Endgame');

    // 3. Opposite-side material imbalance (White R+P vs Black bare King + Pawns)
    const oppMatFen = '6k1/5ppp/8/8/8/8/5PPP/4R1K1 w - - 0 20';
    const oppPhases = detectPhaseBoundaries([
      { ply: 0, fen: new Chess().fen() },
      ...Array.from({ length: 18 }, (_, i) => ({ ply: i + 1, fen: i + 1 < 16 ? queenlessMidFen : oppMatFen }))
    ]);
    assert.equal(oppPhases.endgameStartPly, 16);
  });

  it('Critical Moments: selects top 3-6 moments, deduplicates adjacent plies, accounts for mate, and preserves engine lines', () => {
    const startFen = new Chess().fen();
    const positions = [
      { ply: 0, fen: startFen, score: 20, mate: null, lines: [{ continuationSan: ['e4', 'e5'] }] },
      { ply: 1, moveNumber: 1, isWhite: true, san: 'e4', fen: startFen, isBook: true, score: 20, classification: 'book', cpLoss: 0 },
      { ply: 2, moveNumber: 1, isWhite: false, san: 'e5', fen: startFen, isBook: true, score: 20, classification: 'book', cpLoss: 0 },
      // Adjacent pair: ply 3 blunder (priority 90) and ply 4 inaccuracy (priority 65) -> ply 4 must be deduplicated
      { ply: 3, moveNumber: 2, isWhite: true, san: 'Qh5', fen: startFen, isBook: false, score: -250, scoreBefore: 20, cpLoss: 270, winLoss: 25, classification: 'blunder', bestMove: { san: 'Nf3' }, explanation: 'Blunder.' },
      { ply: 4, moveNumber: 2, isWhite: false, san: 'g6', fen: startFen, isBook: false, score: -100, scoreBefore: -250, cpLoss: 150, winLoss: 14, classification: 'inaccuracy', bestMove: { san: 'Nc6' }, explanation: 'Inaccuracy.' },
      // Non-adjacent missed forced mate at ply 7
      { ply: 5, moveNumber: 3, isWhite: true, san: 'Nf3', fen: startFen, isBook: false, score: 0, cpLoss: 0, classification: 'best' },
      { ply: 6, moveNumber: 3, isWhite: false, san: 'Nc6', fen: startFen, isBook: false, score: 0, cpLoss: 0, classification: 'best' },
      { ply: 7, moveNumber: 4, isWhite: true, san: 'Bc4', fen: startFen, isBook: false, score: 100, scoreBefore: 9990, mateBefore: 1, mate: null, cpLoss: 1000, winLoss: 45, missedTactic: true, classification: 'miss', bestMove: { san: 'Qxe5#' }, explanation: 'Missed mate.' }
    ];

    const moments = selectCriticalMoments(positions, null, { maxMoments: 6 });
    assert.equal(moments.length, 2);
    assert.equal(moments[0].ply, 3);
    assert.equal(moments[0].playedSan, 'Qh5');
    assert.equal(moments[0].bestSan, 'Nf3');
    assert.equal(moments[1].ply, 7);
    assert.equal(moments[1].evalBefore.mate, 1);
    assert.equal(moments[1].source, 'engine');
    assert.equal(moments[1].lessonSource, 'heuristic');
  });

  it('Integration & Compatibility: real PGNs generate comprehensive report, pass backend validateReport(), and support legacy reports', async () => {
    // 1. Short miniature (Scholar's Mate: ends before middlegame)
    const shortPgn = '1. e4 e5 2. Bc4 Nc6 3. Qh5 Nf6 4. Qxf7# 1-0';
    const shortReport = await analyzePgnGame(shortPgn);
    assert.ok(shortReport.comprehensive);
    assert.equal(shortReport.comprehensive.phases.middlegame.present, false);
    assert.equal(shortReport.comprehensive.phases.endgame.present, false);

    // Verify backend validateReport accepts report with `comprehensive`
    const parsed = validatePgn(shortPgn);
    const validated = validateReport(shortReport, parsed.moves);
    assert.ok(validated.comprehensive);

    // 2. Older saved report without `comprehensive` can be upgraded lazily without re-running Stockfish
    const legacyReport = { ...shortReport };
    delete legacyReport.comprehensive;
    const upgraded = buildComprehensiveReport(legacyReport);
    assert.ok(upgraded);
    assert.equal(upgraded.summary.totalMoves, 4);

    // 3. Incomplete / null evaluations handled gracefully
    const incomplete = buildComprehensiveReport({
      headers: { white: 'A', black: 'B' },
      positions: [{ ply: 0, fen: new Chess().fen(), score: null, mate: null }]
    });
    assert.ok(incomplete);
    assert.equal(incomplete.criticalMoments.length, 0);
  });

  it('Tactical Motifs: emits exact verified motifDetails squares for Pin, Skewer, Fork, and Discovered Check, and rejects false positives', () => {
    // 1. Absolute Pin: Bb5 pinning Nc6 to Ke8 (d6 moved so e8 diagonal is open)
    const pinBoard = new Chess('r1bqkbnr/ppp2ppp/2np4/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 0 4');
    const bb5Uci = 'f1b5';
    const pinAfter = new Chess(pinBoard.fen());
    pinAfter.move('Bb5');
    const pinRes = analyzeTacticalMotifs([
      { ply: 0, fen: pinBoard.fen() },
      { ply: 1, moveNumber: 3, isWhite: true, san: 'Bb5', uci: bb5Uci, fen: pinAfter.fen(), isBook: false }
    ]);
    assert.equal(pinRes.motifsPlayed.length, 1);
    assert.deepEqual(pinRes.motifsPlayed[0].motifDetails[0], {
      type: 'pin',
      attackerSquare: 'b5',
      targetSquares: ['c6', 'e8'],
      throughSquare: 'c6',
      absolute: true
    });

    // 2. Skewer: Re1+ skewering Ke5 and Qe8
    const skewerBefore = new Chess('4q3/8/8/4k3/8/8/8/3R2K1 w - - 0 1');
    const skewerAfter = new Chess(skewerBefore.fen());
    skewerAfter.move('Re1+');
    const skewerRes = analyzeTacticalMotifs([
      { ply: 0, fen: skewerBefore.fen() },
      { ply: 1, moveNumber: 1, isWhite: true, san: 'Re1+', uci: 'd1e1', fen: skewerAfter.fen(), isBook: false }
    ]);
    assert.equal(skewerRes.motifsPlayed.length, 1);
    assert.deepEqual(skewerRes.motifsPlayed[0].motifDetails[0], {
      type: 'skewer',
      attackerSquare: 'e1',
      targetSquares: ['e5', 'e8'],
      throughSquare: 'e5'
    });

    // 3. Fork: Nc7+ forking Ke8 and Ra8
    const forkBefore = new Chess('r3k3/8/8/1N6/8/8/8/4K3 w - - 0 1');
    const forkAfter = new Chess(forkBefore.fen());
    forkAfter.move('Nc7+');
    const forkRes = analyzeTacticalMotifs([
      { ply: 0, fen: forkBefore.fen() },
      { ply: 1, moveNumber: 1, isWhite: true, san: 'Nc7+', uci: 'b5c7', fen: forkAfter.fen(), isBook: false }
    ]);
    assert.equal(forkRes.motifsPlayed.length, 1);
    const forkDetail = forkRes.motifsPlayed[0].motifDetails.find((d) => d.type === 'fork');
    assert.equal(forkDetail.attackerSquare, 'c7');
    assert.deepEqual([...forkDetail.targetSquares].sort(), ['a8', 'e8']);

    // 4. Discovered Check: Ne5->d7+ revealing Re1 check on Ke8
    const discBefore = new Chess('4k3/8/8/4N3/8/8/8/4R1K1 w - - 0 1');
    const discAfter = new Chess(discBefore.fen());
    discAfter.move('Nd7+');
    const discRes = analyzeTacticalMotifs([
      { ply: 0, fen: discBefore.fen() },
      { ply: 1, moveNumber: 1, isWhite: true, san: 'Nd7+', uci: 'e5d7', fen: discAfter.fen(), isBook: false }
    ]);
    assert.equal(discRes.motifsPlayed.length, 1);
    const discDetail = discRes.motifsPlayed[0].motifDetails.find((d) => d.type === 'discovered_check');
    assert.deepEqual(discDetail, {
      type: 'discovered_check',
      attackerSquare: 'e1',
      targetSquares: ['e8'],
      vacatedSquare: 'e5'
    });

    // 5. False positive aligned pieces (Re7 defended by Kf6 in front of Be8: neither pin nor skewer) emits no motifDetails
    const falseBefore = new Chess('4b3/4r3/5k2/8/8/8/8/3R2K1 w - - 0 1');
    const falseAfter = new Chess(falseBefore.fen());
    falseAfter.move('Re1');
    const falseRes = analyzeTacticalMotifs([
      { ply: 0, fen: falseBefore.fen() },
      { ply: 1, moveNumber: 1, isWhite: true, san: 'Re1', uci: 'd1e1', fen: falseAfter.fen(), isBook: false }
    ]);
    assert.equal(falseRes.motifsPlayed.length, 0);
  });

  it('4-Layer Tactical Verification Filter: rejects unsound forks, defended-pawn "forks", pre-existing pins, and cosmetic PV alignments', () => {
    // A. Unsound fork: Knight forks Qc7 & Re7 on d5, but c6 pawn captures it for free (and high cpLoss)
    const unsoundBefore = new Chess('4k3/2q1r3/2p5/8/5N2/8/8/6K1 w - - 0 1');
    const unsoundAfter = new Chess(unsoundBefore.fen());
    unsoundAfter.move('Nd5');
    const unsoundRes = analyzeTacticalMotifs([
      { ply: 0, fen: unsoundBefore.fen() },
      {
        ply: 1,
        moveNumber: 1,
        isWhite: true,
        san: 'Nd5',
        uci: 'f4d5',
        fen: unsoundAfter.fen(),
        isBook: false,
        cpLoss: 320,
        classification: 'blunder'
      }
    ]);
    assert.equal(unsoundRes.motifsPlayed.length, 0, 'Unsound knight fork captured by pawn must be rejected');

    // B. Queen attacking two well-defended pawns is NOT a fork
    const qpBefore = new Chess('4k3/4p3/3p1p2/8/8/8/4Q3/6K1 w - - 0 1');
    const qpAfter = new Chess(qpBefore.fen());
    qpAfter.move('Qe5');
    const qpRes = analyzeTacticalMotifs([
      { ply: 0, fen: qpBefore.fen() },
      { ply: 1, moveNumber: 1, isWhite: true, san: 'Qe5', uci: 'e2e5', fen: qpAfter.fen(), isBook: false }
    ]);
    assert.equal(qpRes.motifsPlayed.length, 0, 'Queen attacking two defended pawns must not be flagged as a fork');

    // C. Pre-existing pin not re-emitted on an unrelated move
    const prePinStart = new Chess('r1bqkbnr/ppp2ppp/2np4/1B2p3/4P3/5N2/PPPP1PPP/RNBQK2R b KQkq - 1 4');
    const prePinBlack = new Chess(prePinStart.fen());
    prePinBlack.move('a6'); // wait a6 attacks Bb5; use Be7 instead (unrelated move keeping pin? No, Be7 breaks? No, Nc6 is still pinned to Ke8! Wait: Bd7 breaks pin, Nf6 keeps Bb5->Nc6->Ke8!)
    const prePinB = new Chess(prePinStart.fen());
    prePinB.move('Nf6');
    const prePinW = new Chess(prePinB.fen());
    prePinW.move('O-O');
    const prePinRes = analyzeTacticalMotifs([
      { ply: 0, fen: prePinStart.fen() },
      { ply: 1, moveNumber: 4, isWhite: false, san: 'Nf6', uci: 'g8f6', fen: prePinB.fen(), isBook: false },
      { ply: 2, moveNumber: 5, isWhite: true, san: 'O-O', uci: 'e1g1', fen: prePinW.fen(), isBook: false }
    ]);
    const whitePins = prePinRes.motifsPlayed.filter((m) => m.side === 'white' && m.motifs.includes('pin'));
    assert.equal(whitePins.length, 0, 'Pre-existing Bb5 pin must not be re-emitted on unrelated move O-O');

    // D. Cosmetic alignment ignored by Stockfish PV with minimal eval change (< 100 cp)
    const cosBefore = new Chess('r1bqkbnr/ppp2ppp/2np4/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 0 4');
    const cosAfter = new Chess(cosBefore.fen());
    cosAfter.move('Bb5');
    const cosRes = analyzeTacticalMotifs([
      { ply: 0, fen: cosBefore.fen(), score: 25 },
      {
        ply: 1,
        moveNumber: 4,
        isWhite: true,
        san: 'Bb5',
        uci: 'f1b5',
        fen: cosAfter.fen(),
        isBook: false,
        scoreBefore: 25,
        scoreAfter: 35,
        cpLoss: 0,
        classification: 'best',
        // PV completely ignores c6/e8 and trades no material
        pv: ['g8f6', 'e1g1', 'f8e7', 'd2d3']
      }
    ]);
    assert.equal(cosRes.motifsPlayed.length, 0, 'Cosmetic pin ignored by PV with <100cp swing must be discarded');
  });

});
