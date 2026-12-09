import { PUZZLE_CATEGORIES, getPuzzleCategoryId } from '../data/puzzleTaxonomy.js';
import { puzzleCatalog } from '../data/puzzleCatalog.js';

const categoryLoaders = {
  forks: () => import('../data/puzzleCategories/forks.js'),
  pins: () => import('../data/puzzleCategories/pins.js'),
  skewers: () => import('../data/puzzleCategories/skewers.js'),
  'discovered-attacks': () => import('../data/puzzleCategories/discovered-attacks.js'),
  'checkmates-m1': () => import('../data/puzzleCategories/checkmates-m1.js'),
  'checkmates-m2': () => import('../data/puzzleCategories/checkmates-m2.js'),
  'checkmates-m3-plus': () => import('../data/puzzleCategories/checkmates-m3-plus.js'),
  sacrifices: () => import('../data/puzzleCategories/sacrifices.js'),
  'deflection-interference': () => import('../data/puzzleCategories/deflection-interference.js'),
  'tactical-combinations': () => import('../data/puzzleCategories/tactical-combinations.js')
};

const PROGRESS_KEY = 'chess_puzzle_progress_v1';
let memoryProgress = {};

function readProgress() {
  try {
    if (typeof localStorage !== 'undefined') {
      const progress = JSON.parse(localStorage.getItem(PROGRESS_KEY) || '{}');
      return progress && typeof progress === 'object' ? progress : {};
    }
  } catch (error) {
    console.warn('Unable to read puzzle progress from localStorage:', error);
  }
  return memoryProgress;
}

function writeProgress(progress) {
  memoryProgress = progress;
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(PROGRESS_KEY, JSON.stringify(progress));
    }
  } catch (error) {
    console.warn('Unable to save puzzle progress to localStorage:', error);
  }
}

export function getPuzzleCategory(categoryId) {
  return PUZZLE_CATEGORIES.find((category) => category.id === categoryId) || null;
}

export function getPuzzleCatalog(categoryId = null, difficulty = 'All') {
  return puzzleCatalog.filter((puzzle) =>
    (!categoryId || puzzle.category === categoryId) &&
    (difficulty === 'All' || puzzle.difficulty === difficulty)
  );
}

export function getPuzzleCategoryForThemes(themes) {
  return getPuzzleCategoryId({ themes: Array.isArray(themes) ? themes.join(' ') : themes });
}

export async function loadPuzzleCategory(categoryId) {
  const load = categoryLoaders[categoryId];
  if (!load) throw new Error(`Unknown puzzle category: ${categoryId}`);
  const module = await load();
  return module.puzzles;
}

export function getSolvedPuzzleIds() {
  const solved = readProgress().solved;
  return Array.isArray(solved) ? solved : [];
}

export function isPuzzleSolved(puzzleId) {
  return getSolvedPuzzleIds().includes(String(puzzleId));
}

function getCategoryState(progress, categoryId) {
  if (!progress.categories) progress.categories = {};
  if (!progress.categories[categoryId]) {
    progress.categories[categoryId] = { solvedIds: [], lastPuzzleId: null, lastUnsolvedIndex: 0, filter: 'all' };
  }
  return progress.categories[categoryId];
}

export function getPuzzleCategoryState(categoryId) {
  const progress = readProgress();
  const state = getCategoryState(progress, categoryId);
  return { ...state, solvedIds: [...state.solvedIds] };
}

export function recordLastPuzzle(categoryId, puzzleId, puzzles = getPuzzleCatalog(categoryId)) {
  const progress = readProgress();
  const state = getCategoryState(progress, categoryId);
  state.lastPuzzleId = String(puzzleId);
  const index = puzzles.findIndex((puzzle) => String(puzzle.id) === String(puzzleId));
  if (index >= 0) state.lastUnsolvedIndex = index;
  writeProgress(progress);
  return state;
}

export function getPuzzleResumeIndex(categoryId, puzzles) {
  if (!puzzles.length) return -1;
  const state = getPuzzleCategoryState(categoryId);
  const solved = new Set([...getSolvedPuzzleIds(), ...state.solvedIds].map(String));
  if (state.lastPuzzleId && !solved.has(String(state.lastPuzzleId))) {
    const lastIndex = puzzles.findIndex((puzzle) => String(puzzle.id) === String(state.lastPuzzleId));
    if (lastIndex >= 0) return lastIndex;
  }
  const firstUnsolved = puzzles.findIndex((puzzle) => !solved.has(String(puzzle.id)));
  if (firstUnsolved >= 0) return firstUnsolved;
  return Math.min(puzzles.length - 1, Math.max(0, state.lastUnsolvedIndex || puzzles.length - 1));
}

export function setPuzzleCategoryFilter(categoryId, filter) {
  if (!['all', 'unsolved', 'solved'].includes(filter)) throw new Error(`Unknown puzzle filter: ${filter}`);
  const progress = readProgress();
  getCategoryState(progress, categoryId).filter = filter;
  writeProgress(progress);
}

export function markPuzzleSolved(puzzleId, categoryId = null) {
  const progress = readProgress();
  const solved = new Set(Array.isArray(progress.solved) ? progress.solved.map(String) : []);
  solved.add(String(puzzleId));
  progress.solved = [...solved];
  const category = categoryId || puzzleCatalog.find((puzzle) => String(puzzle.id) === String(puzzleId))?.category;
  if (category) {
    const state = getCategoryState(progress, category);
    state.solvedIds = [...new Set([...(state.solvedIds || []).map(String), String(puzzleId)])];
    state.lastPuzzleId = String(puzzleId);
    const puzzles = getPuzzleCatalog(category);
    const index = puzzles.findIndex((puzzle) => String(puzzle.id) === String(puzzleId));
    if (index >= 0) {
      state.lastUnsolvedIndex = puzzles.findIndex((puzzle) => !new Set(progress.solved).has(String(puzzle.id)));
      if (state.lastUnsolvedIndex < 0) state.lastUnsolvedIndex = index;
    }
  }
  writeProgress(progress);
  return progress.solved;
}

export function getPuzzleProgress(categoryId, difficulty = 'All') {
  const puzzles = getPuzzleCatalog(categoryId, difficulty);
  const categoryState = getPuzzleCategoryState(categoryId);
  const solvedIds = new Set([...getSolvedPuzzleIds(), ...categoryState.solvedIds].map(String));
  const solved = puzzles.filter((puzzle) => solvedIds.has(String(puzzle.id))).length;
  return { solved, total: puzzles.length };
}

export function resetPuzzleProgress() {
  memoryProgress = {};
  try {
    if (typeof localStorage !== 'undefined') localStorage.removeItem(PROGRESS_KEY);
  } catch (error) {
    console.warn('Unable to clear puzzle progress from localStorage:', error);
  }
}

export function getPuzzleCategoryCounts(difficulty = 'All') {
  return PUZZLE_CATEGORIES.map((category) => ({
    ...category,
    count: getPuzzleCatalog(category.id, difficulty).length,
    ...getPuzzleProgress(category.id, difficulty)
  }));
}
