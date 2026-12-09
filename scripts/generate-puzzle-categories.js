import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { woodpeckerPuzzles } from '../frontend/src/data/Puzzles.js';
import { getPuzzleCategoryId, getPuzzleDifficulty, PUZZLE_CATEGORIES } from '../frontend/src/data/puzzleTaxonomy.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../frontend/src/data');
const categoryDir = path.join(root, 'puzzleCategories');
fs.mkdirSync(categoryDir, { recursive: true });

const grouped = Object.fromEntries(PUZZLE_CATEGORIES.map(({ id }) => [id, []]));
const catalog = [];

for (const puzzle of woodpeckerPuzzles) {
  const category = getPuzzleCategoryId(puzzle);
  const difficulty = getPuzzleDifficulty(puzzle.rating);
  const themes = String(puzzle.themes || '').split(/\s+/).filter(Boolean);
  const normalized = { ...puzzle, category, difficulty, themes };
  grouped[category].push(normalized);
  catalog.push({
    id: puzzle.id,
    title: puzzle.title,
    rating: puzzle.rating,
    themes,
    category,
    difficulty
  });
}

for (const [category, puzzles] of Object.entries(grouped)) {
  fs.writeFileSync(
    path.join(categoryDir, `${category}.js`),
    `export const puzzles = ${JSON.stringify(puzzles)};\n`,
    'utf8'
  );
}

fs.writeFileSync(
  path.join(root, 'puzzleCatalog.js'),
  `export const puzzleCatalog = ${JSON.stringify(catalog)};\n`,
  'utf8'
);

console.log(`Generated ${catalog.length} catalog entries across ${Object.keys(grouped).length} categories.`);
