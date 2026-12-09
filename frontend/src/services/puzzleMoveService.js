import { Chess } from 'chess.js';

export function playPuzzleMove(chess, san, uci = '') {
  const notation = String(uci || san || '').trim();
  const match = notation.match(/^([a-h][1-8])([a-h][1-8])([qrbn])?$/i);
  if (match) {
    return chess.move({
      from: match[1].toLowerCase(),
      to: match[2].toLowerCase(),
      ...(match[3] ? { promotion: match[3].toLowerCase() } : {})
    });
  }
  return chess.move(String(san || ''));
}

export function isExpectedPuzzleMove(chess, expectedSan, actualMove, expectedUci = '') {
  if (!chess || !expectedSan || !actualMove) return false;
  const uci = String(expectedUci || expectedSan).trim().toLowerCase();
  const uciMatch = uci.match(/^([a-h][1-8])([a-h][1-8])([qrbn])?$/);
  if (uciMatch) {
    return actualMove.from === uciMatch[1] &&
      actualMove.to === uciMatch[2] &&
      (actualMove.promotion || '') === (uciMatch[3] || '');
  }

  try {
    const expected = new Chess(chess.fen()).move(expectedSan);
    return Boolean(expected) &&
      expected.from === actualMove.from &&
      expected.to === actualMove.to &&
      (expected.promotion || '') === (actualMove.promotion || '');
  } catch {
    return false;
  }
}
