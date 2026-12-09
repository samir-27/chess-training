import test from 'node:test';
import assert from 'node:assert/strict';
import { woodpeckerPuzzles } from '../frontend/src/data/woodpeckerPuzzles.js';
import {
  getWoodpeckerCycleStats,
  getWoodpeckerTargetDays,
  getWoodpeckerTier,
  prepareWoodpeckerExercises,
  deleteWoodpeckerCycle,
  getWoodpeckerCycles,
  getLocalDateKey,
  recordWoodpeckerAttempt,
  resetWoodpeckerProgress,
  startNextWoodpeckerCycle,
  startWoodpeckerCycle
} from '../frontend/src/services/woodpeckerProgressService.js';

test('Woodpecker source tiers are parsed and invalid exercises are excluded', () => {
  assert.equal(woodpeckerPuzzles.length, 1130);
  assert.equal(getWoodpeckerTier('Exercise 1: 4) Easy Exercises'), 'Easy');
  assert.equal(getWoodpeckerTier('Exercise 2: 5) Intermediate Exercises'), 'Intermediate');
  assert.equal(getWoodpeckerTier('Exercise 3: 8) Advanced Exercises'), 'Hard');

  const { exercises, skipped } = prepareWoodpeckerExercises(woodpeckerPuzzles);
  assert.equal(exercises.length, 1128);
  assert.deepEqual(skipped.map(({ id }) => id), [223, 987]);
  assert.equal(exercises.filter((puzzle) => puzzle.tier === 'Easy').length, 221);
  assert.equal(exercises.filter((puzzle) => puzzle.tier === 'Intermediate').length, 763);
  assert.equal(exercises.filter((puzzle) => puzzle.tier === 'Hard').length, 144);
});

test('Woodpecker cycles advance through seven target windows and persist complete attempt metrics', () => {
  resetWoodpeckerProgress();
  const days = [28, 14, 7, 4, 2, 1, 1];
  assert.deepEqual(days.map((_, index) => getWoodpeckerTargetDays(index + 1)), days);
  assert.equal(getLocalDateKey(new Date(2026, 11, 9)), '2026-12-09');
  const ids = ['woodpecker-test-1'];
  let cycle = startWoodpeckerCycle({ tier: 'Easy', setSize: 1, puzzleIds: ids });
  for (let index = 0; index < days.length; index += 1) {
    assert.equal(cycle.cycleNumber, index + 1);
    assert.equal(cycle.targetDays, days[index]);
    recordWoodpeckerAttempt(cycle.id, {
      puzzleId: ids[0],
      solved: true,
      durationMs: 1200 + index,
      mistakes: index === 0 ? [{ played: 'Qh4', expected: 'Qg2#' }] : []
    });
    if (index < days.length - 1) cycle = startNextWoodpeckerCycle(cycle.id);
  }

  const stats = getWoodpeckerCycleStats(cycle);
  assert.equal(stats.totalTimeMs, 1206);
  assert.equal(stats.solvedCount, 1);
  assert.equal(stats.accuracy, 100);
  assert.equal(cycle.status, 'completed');
  resetWoodpeckerProgress();
});

test('daily dose scales automatically, remains uncapped, and cycle deletion persists', () => {
  resetWoodpeckerProgress();
  const ids = Array.from({ length: 100 }, (_, index) => `dose-${index}`);
  const days = [4, 2, 1, 1, 1, 1, 1];
  const doses = [25, 50, 100, 100, 100, 100, 100];

  let cycle = startWoodpeckerCycle({
    tier: 'Intermediate',
    setSize: ids.length,
    puzzleIds: ids,
    cycle1Days: 4
  });
  for (let index = 0; index < days.length; index += 1) {
    assert.equal(cycle.targetDays, days[index]);
    assert.equal(cycle.dailyDose, doses[index]);
    for (const puzzleId of ids) {
      recordWoodpeckerAttempt(cycle.id, { puzzleId, solved: true, durationMs: 100, mistakes: [] });
    }
    if (index < days.length - 1) cycle = startNextWoodpeckerCycle(cycle.id);
  }

  resetWoodpeckerProgress();
  const bonusCycle = startWoodpeckerCycle({
    tier: 'Easy',
    setSize: 3,
    puzzleIds: ['bonus-1', 'bonus-2', 'bonus-3'],
    cycle1Days: 4
  });
  assert.equal(bonusCycle.dailyDose, 1);
  for (const puzzleId of bonusCycle.puzzleIds) {
    recordWoodpeckerAttempt(bonusCycle.id, { puzzleId, solved: true, durationMs: 100, mistakes: [] });
  }
  const bonusStats = getWoodpeckerCycleStats(bonusCycle);
  assert.equal(bonusStats.solvedTodayCount, 3);
  assert.equal(bonusStats.bonusCount, 2);
  assert.equal(bonusCycle.status, 'completed');

  const removable = startWoodpeckerCycle({ tier: 'Hard', setSize: 2, puzzleIds: ['remove-1', 'remove-2'] });
  assert.equal(deleteWoodpeckerCycle(removable.id), true);
  assert.ok(!getWoodpeckerCycles().some((item) => item.id === removable.id));
  resetWoodpeckerProgress();
});
