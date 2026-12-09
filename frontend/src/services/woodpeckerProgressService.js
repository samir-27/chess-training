import { Chess } from 'chess.js';

export const WOODPECKER_TARGET_DAYS = [28, 14, 7, 4, 2, 1, 1];
const STORAGE_KEY = 'chess_woodpecker_cycles_v2';
let memoryCycles = [];

function readCycles() {
  try {
    if (typeof localStorage !== 'undefined') {
      const cycles = JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]');
      return Array.isArray(cycles) ? cycles : [];
    }
  } catch (error) {
    console.warn('Unable to read Woodpecker progress from localStorage:', error);
  }
  return memoryCycles;
}

function writeCycles(cycles) {
  memoryCycles = cycles;
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(cycles));
    }
  } catch (error) {
    console.warn('Unable to save Woodpecker progress to localStorage:', error);
  }
}

export function getWoodpeckerTier(title) {
  const match = String(title || '').match(/\b(Easy|Intermediate|Hard|Advanced)\b/i);
  if (!match) return null;
  return /^advanced$/i.test(match[1]) ? 'Hard' : match[1][0].toUpperCase() + match[1].slice(1).toLowerCase();
}

export function prepareWoodpeckerExercises(rows) {
  const exercises = [];
  const skipped = [];
  for (const puzzle of rows) {
    const tier = getWoodpeckerTier(puzzle.title);
    if (!tier) {
      skipped.push({ id: puzzle.id, reason: 'Missing difficulty in title' });
      continue;
    }
    try {
      const chess = new Chess(puzzle.fen);
      if (!Array.isArray(puzzle.solution) || puzzle.solution.length === 0) {
        throw new Error('Missing solution line');
      }
      for (const san of puzzle.solution) chess.move(san);
      exercises.push({ ...puzzle, tier });
    } catch (error) {
      skipped.push({ id: puzzle.id, reason: error.message || 'Invalid FEN or SAN' });
    }
  }
  return { exercises, skipped };
}

export function getWoodpeckerTargetDays(cycleNumber, cycle1Days = 28) {
  if (!Number.isInteger(cycle1Days) || cycle1Days < 1) throw new Error('Cycle 1 target days must be a positive whole number.');
  return Math.max(1, Math.round(cycle1Days / (2 ** (cycleNumber - 1))));
}

export function getWoodpeckerDailyDose(setSize, targetDays) {
  if (!Number.isFinite(setSize) || setSize <= 0 || !Number.isFinite(targetDays) || targetDays <= 0) return 0;
  return Math.ceil(setSize / targetDays);
}

export function getLocalDateKey(value = new Date()) {
  const date = value instanceof Date ? value : new Date(value);
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function getWoodpeckerCycleStats(cycle) {
  const attempts = cycle?.attempts || [];
  const solvedCount = new Set(attempts.filter((attempt) => attempt.solved).map((attempt) => String(attempt.puzzleId))).size;
  const cleanAttempts = attempts.filter((attempt) => attempt.solved && attempt.mistakes.length === 0).length;
  const accuracy = attempts.length ? Math.round((cleanAttempts / attempts.length) * 100) : 0;
  const today = getLocalDateKey();
  const solvedTodayCount = new Set(attempts
    .filter((attempt) => attempt.solved && (attempt.localDateKey || getLocalDateKey(attempt.completedAt)) === today)
    .map((attempt) => String(attempt.puzzleId))).size;
  return {
    totalTimeMs: attempts.reduce((total, attempt) => total + attempt.durationMs, 0),
    accuracy,
    solvedCount,
    attemptCount: attempts.length,
    mistakeCount: attempts.reduce((total, attempt) => total + attempt.mistakes.length, 0),
    solvedTodayCount,
    dailyDose: cycle?.dailyDose || getWoodpeckerDailyDose(cycle?.puzzleIds?.length || 0, cycle?.targetDays || 1),
    bonusCount: Math.max(0, solvedTodayCount - (cycle?.dailyDose || 0))
  };
}

export function getWoodpeckerCycles() {
  return readCycles();
}

export function getActiveWoodpeckerCycle() {
  return readCycles().find((cycle) => cycle.status === 'active') || null;
}

export function startWoodpeckerCycle({ tier, puzzleIds, setSize, cycle1Days = 28 }) {
  const cycles = readCycles();
  const ids = puzzleIds.map(String);
  const active = [...cycles].reverse().find((cycle) =>
    cycle.status === 'active' &&
    cycle.tier === tier &&
    cycle.puzzleIds.length === ids.length &&
    cycle.puzzleIds.every((id, index) => String(id) === ids[index]) &&
    cycle.cycle1Days === cycle1Days
  );
  if (active) return active;
  const previous = [...cycles].reverse().find((cycle) =>
    cycle.status === 'completed' &&
    cycle.tier === tier &&
    cycle.puzzleIds.length === ids.length &&
    cycle.puzzleIds.every((id, index) => String(id) === ids[index]) &&
    cycle.cycle1Days === cycle1Days
  );
  const cycleNumber = previous ? Math.min(previous.cycleNumber + 1, 7) : 1;
  return createCycle(cycles, {
    tier,
    puzzleIds: ids,
    setSize,
    cycleNumber,
    cycle1Days
  });
}

function createCycle(cycles, { tier, puzzleIds, setSize, cycleNumber, cycle1Days = 28 }) {
  const targetDays = getWoodpeckerTargetDays(cycleNumber, cycle1Days);
  const cycle = {
    id: `woodpecker-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    cycleNumber,
    tier,
    setSize,
    cycle1Days,
    puzzleIds,
    targetDays,
    dailyDose: getWoodpeckerDailyDose(puzzleIds.length, targetDays),
    status: 'active',
    startedAt: new Date().toISOString(),
    attempts: []
  };
  cycles.forEach((item) => {
    if (item.status === 'active') item.status = 'paused';
  });
  cycles.push(cycle);
  writeCycles(cycles);
  return cycle;
}

export function startNextWoodpeckerCycle(cycleId) {
  const cycles = readCycles();
  const current = cycles.find((cycle) => cycle.id === cycleId);
  if (!current || current.status !== 'completed' || current.cycleNumber >= 7) return null;
  return createCycle(cycles, {
    tier: current.tier,
    puzzleIds: [...current.puzzleIds],
    setSize: current.setSize,
    cycleNumber: current.cycleNumber + 1,
    cycle1Days: current.cycle1Days || 28
  });
}

export function recordWoodpeckerAttempt(cycleId, attempt) {
  const cycles = readCycles();
  const cycle = cycles.find((item) => item.id === cycleId);
  if (!cycle) return null;
  cycle.attempts ||= [];
  cycle.attempts.push({
    ...attempt,
    puzzleId: String(attempt.puzzleId),
    durationMs: Math.max(0, Number(attempt.durationMs) || 0),
    mistakes: Array.isArray(attempt.mistakes) ? attempt.mistakes : [],
    completedAt: new Date().toISOString(),
    localDateKey: getLocalDateKey()
  });

  const solved = new Set(cycle.attempts.filter((item) => item.solved).map((item) => item.puzzleId));
  if (cycle.puzzleIds.every((id) => solved.has(String(id)))) {
    cycle.status = 'completed';
    cycle.completedAt = new Date().toISOString();
  }
  writeCycles(cycles);
  return cycle;
}

export function deleteWoodpeckerCycle(cycleId) {
  const cycles = readCycles();
  const remaining = cycles.filter((cycle) => cycle.id !== cycleId);
  if (remaining.length === cycles.length) return false;
  if (!remaining.some((cycle) => cycle.status === 'active')) {
    const mostRecent = [...remaining].reverse().find((cycle) => cycle.status === 'paused');
    if (mostRecent) mostRecent.status = 'active';
  }
  writeCycles(remaining);
  return true;
}

export function resetWoodpeckerProgress() {
  memoryCycles = [];
  try {
    if (typeof localStorage !== 'undefined') localStorage.removeItem(STORAGE_KEY);
  } catch (error) {
    console.warn('Unable to clear Woodpecker progress from localStorage:', error);
  }
}
