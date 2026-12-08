import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const rootDir = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const srcBinDir = path.join(rootDir, 'node_modules', 'stockfish', 'bin');
const srcRootDir = path.join(rootDir, 'node_modules', 'stockfish');
const publicDir = path.join(rootDir, 'frontend', 'public');

const REQUIRED_FILES = [
  'stockfish-19-lite-single.js',
  'stockfish-19-lite-single.wasm',
  'stockfish-19-asm.js'
];

const STALE_FILES = [
  'stockfish.js',
  'stockfish.wasm',
  'stockfish.wasm.js'
];

if (!fs.existsSync(publicDir)) {
  fs.mkdirSync(publicDir, { recursive: true });
}

for (const stale of STALE_FILES) {
  const stalePath = path.join(publicDir, stale);
  if (fs.existsSync(stalePath)) {
    fs.unlinkSync(stalePath);
    console.info(`Removed stale Stockfish 10 asset: ${stale}`);
  }
}

const sourceDir = fs.existsSync(srcBinDir) ? srcBinDir : srcRootDir;
for (const file of REQUIRED_FILES) {
  const from = path.join(sourceDir, file);
  const to = path.join(publicDir, file);
  if (!fs.existsSync(from)) {
    throw new Error(`Missing expected Stockfish asset: ${from}`);
  }
  fs.copyFileSync(from, to);
  console.info(`Copied ${file} -> frontend/public/${file}`);
}
