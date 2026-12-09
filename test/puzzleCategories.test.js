import test from 'node:test';
import assert from 'node:assert/strict';
import { Chess } from 'chess.js';
import { puzzleCatalog } from '../frontend/src/data/puzzleCatalog.js';
import {
  getPuzzleCategory,
  getPuzzleCatalog,
  getPuzzleProgress,
  getPuzzleResumeIndex,
  markPuzzleSolved,
  recordLastPuzzle,
  resetPuzzleProgress
} from '../frontend/src/services/puzzleService.js';
import { isExpectedPuzzleMove, playPuzzleMove } from '../frontend/src/services/puzzleMoveService.js';

test('puzzle catalog is categorized and difficulty filtering is applied before loading positions', () => {
  assert.equal(puzzleCatalog.length, 700);
  assert.deepEqual(
    ['forks', 'pins', 'skewers', 'discovered-attacks', 'checkmates-m1', 'checkmates-m2', 'checkmates-m3-plus', 'sacrifices', 'deflection-interference', 'tactical-combinations']
      .map((category) => puzzleCatalog.filter((puzzle) => puzzle.category === category).length),
    [90, 27, 23, 25, 108, 92, 20, 30, 20, 265]
  );
  assert.deepEqual(
    ['Easy', 'Intermediate', 'Hard'].map((difficulty) => puzzleCatalog.filter((puzzle) => puzzle.difficulty === difficulty).length),
    [350, 250, 100]
  );

  const filtered = getPuzzleCatalog('forks', 'Easy');
  assert.ok(filtered.length > 0);
  assert.ok(filtered.every((puzzle) => puzzle.category === 'forks' && puzzle.difficulty === 'Easy'));
  assert.equal(getPuzzleCategory('checkmates-m3-plus').label, 'Checkmates · M3+');
});

test('puzzle move validator accepts SAN and UCI and rejects a legal but incorrect move', () => {
  const fen = 'r4rk1/pp3ppp/8/2bqp2Q/3N4/P2Bn2P/1PPN1P2/R1B2RK1 b - - 0 15';
  const chess = new Chess(fen);
  const correct = chess.move({ from: 'd5', to: 'g2' });
  assert.equal(isExpectedPuzzleMove(new Chess(fen), 'Qg2#', correct), true);
  assert.equal(isExpectedPuzzleMove(new Chess(fen), 'Qg2#', correct, 'd5g2'), true);

  const start = new Chess();
  const wrong = start.move('d4');
  assert.equal(isExpectedPuzzleMove(new Chess(), 'e4', wrong), false);
});

test('puzzle solution playback applies both SAN and UCI notation', () => {
  const sanGame = new Chess();
  const sanMove = playPuzzleMove(sanGame, 'e4');
  assert.equal(sanMove.san, 'e4');

  const uciGame = new Chess();
  const uciMove = playPuzzleMove(uciGame, 'e4', 'e2e4');
  assert.equal(uciMove.san, 'e4');
  assert.equal(uciGame.fen(), sanGame.fen());
});

test('category resume advances past solved puzzles and re-solving does not inflate solved progress', () => {
  resetPuzzleProgress();
  const puzzles = getPuzzleCatalog('forks');
  markPuzzleSolved(puzzles[0].id, 'forks');
  markPuzzleSolved(puzzles[1].id, 'forks');
  recordLastPuzzle('forks', puzzles[1].id, puzzles);
  assert.equal(getPuzzleResumeIndex('forks', puzzles), 2);

  recordLastPuzzle('forks', puzzles[5].id, puzzles);
  assert.equal(getPuzzleResumeIndex('forks', puzzles), 5);
  markPuzzleSolved(puzzles[0].id, 'forks');
  assert.equal(getPuzzleProgress('forks').solved, 2);
  resetPuzzleProgress();
});
