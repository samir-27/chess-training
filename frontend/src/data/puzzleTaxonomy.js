export const PUZZLE_CATEGORIES = [
  { id: 'forks', label: 'Forks', description: 'Double attacks that threaten multiple targets.' },
  { id: 'pins', label: 'Pins', description: 'Restrict a piece by attacking through it.' },
  { id: 'skewers', label: 'Skewers', description: 'Force a valuable piece to move and expose another.' },
  { id: 'discovered-attacks', label: 'Discovered Attacks', description: 'Uncover a line attack with a moving piece.' },
  { id: 'checkmates-m1', label: 'Checkmates · M1', description: 'Find the forced checkmate in one move.' },
  { id: 'checkmates-m2', label: 'Checkmates · M2', description: 'Calculate the forced checkmate in two moves.' },
  { id: 'checkmates-m3-plus', label: 'Checkmates · M3+', description: 'Work through longer forced mating lines.' },
  { id: 'sacrifices', label: 'Sacrifices', description: 'Give material to gain a decisive tactical edge.' },
  { id: 'deflection-interference', label: 'Deflection & Interference', description: 'Disrupt a defender or cut a key line.' },
  { id: 'tactical-combinations', label: 'Tactical Combinations', description: 'Mixed motifs and multi-step tactical ideas.' }
];

export const PUZZLE_DIFFICULTIES = ['All', 'Easy', 'Intermediate', 'Hard'];

export function getPuzzleDifficulty(rating) {
  if (rating < 1400) return 'Easy';
  if (rating < 2000) return 'Intermediate';
  return 'Hard';
}

export function getPuzzleCategoryId(puzzle) {
  const themes = String(puzzle.themes || '').toLowerCase().split(/\s+/);
  const text = `${themes.join(' ')} ${puzzle.description || ''}`.toLowerCase();
  if (themes.includes('matein1')) return 'checkmates-m1';
  if (themes.includes('matein2')) return 'checkmates-m2';
  if (themes.some((theme) => /^matein[3-9]\d*$/.test(theme))) return 'checkmates-m3-plus';
  if (themes.includes('fork') || /\bfork\b/.test(text)) return 'forks';
  if (themes.includes('pin') || /\bpinned?\b/.test(text)) return 'pins';
  if (themes.includes('skewer') || /\bskewer\b/.test(text)) return 'skewers';
  if (themes.some((theme) => theme.startsWith('discovered')) || /\bdiscovered attack\b/.test(text)) return 'discovered-attacks';
  if (themes.includes('sacrifice') || /\bsacrifice\b/.test(text)) return 'sacrifices';
  if (themes.some((theme) => ['deflection', 'interference', 'attraction', 'clearance'].includes(theme))) {
    return 'deflection-interference';
  }
  return 'tactical-combinations';
}
