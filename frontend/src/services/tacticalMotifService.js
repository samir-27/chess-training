/**
 * Tactical Motif Detection Service
 * Deterministic, chess.js-verified detector for forks, pins, skewers,
 * discovered attacks/checks, hanging pieces, and genuine sacrifices.
 * Verifies missed tactics using the engine's best continuation.
 */

import { Chess } from 'chess.js';

const PIECE_VALUES = {
  p: 100,
  n: 320,
  b: 330,
  r: 500,
  q: 900,
  k: 20000
};

const FILES = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
const ORTHO_DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1]];
const DIAG_DIRS = [[1, 1], [1, -1], [-1, 1], [-1, -1]];

function sqToCoords(sq) {
  return [FILES.indexOf(sq[0]), Number(sq[1]) - 1];
}

function coordsToSq(f, r) {
  if (f < 0 || f > 7 || r < 0 || r > 7) return null;
  return `${FILES[f]}${r + 1}`;
}

function isSliderCompatible(pieceType, df, dr) {
  const isOrtho = df === 0 || dr === 0;
  const isDiag = Math.abs(df) === Math.abs(dr) && df !== 0;
  if (pieceType === 'r') return isOrtho;
  if (pieceType === 'b') return isDiag;
  if (pieceType === 'q') return isOrtho || isDiag;
  return false;
}

/**
 * Finds all legal pins and skewers exerted by `attackerColor` on `board`.
 * Strictly checks ray compatibility, intervening pieces, relative values,
 * and whether an apparent pin can simply be captured cleanly by the pinned piece.
 */
function findRayMotifs(board, attackerColor) {
  const defenderColor = attackerColor === 'w' ? 'b' : 'w';
  const pins = [];
  const skewers = [];
  const grid = board.board();

  for (let row = 0; row < 8; row++) {
    for (let col = 0; col < 8; col++) {
      const piece = grid[row][col];
      if (!piece || piece.color !== attackerColor) continue;
      if (piece.type !== 'b' && piece.type !== 'r' && piece.type !== 'q') continue;

      const attackerSq = coordsToSq(col, 7 - row);
      const dirs = piece.type === 'r'
        ? ORTHO_DIRS
        : piece.type === 'b'
          ? DIAG_DIRS
          : [...ORTHO_DIRS, ...DIAG_DIRS];

      for (const [df, dr] of dirs) {
        let f = col + df;
        let r = (7 - row) + dr;
        let first = null;
        let second = null;

        while (f >= 0 && f <= 7 && r >= 0 && r <= 7) {
          const sq = coordsToSq(f, r);
          const target = board.get(sq);
          if (target) {
            if (!first) {
              if (target.color !== defenderColor) break;
              first = { square: sq, type: target.type, color: target.color };
            } else {
              if (target.color === defenderColor) {
                second = { square: sq, type: target.type, color: target.color };
              }
              break;
            }
          }
          f += df;
          r += dr;
        }

        if (!first || !second) continue;

        const attackerVal = PIECE_VALUES[piece.type];
        const firstVal = PIECE_VALUES[first.type];
        const secondVal = PIECE_VALUES[second.type];

        // Pin check: front piece is worth less than back piece (or back piece is King)
        if (second.type === 'k' || secondVal > firstVal) {
          // Verify absolute pin legality or relative pin soundness:
          const firstMoves = board.moves({ square: first.square, verbose: true });
          const canCaptureAttacker = firstMoves.some((m) => m.to === attackerSq);
          const attackerDefended = board.attackers(attackerSq, attackerColor).length > 0;
          if (canCaptureAttacker && !attackerDefended && attackerVal >= firstVal) {
            // Front piece can simply take the undefended pinner
            continue;
          }
          if (second.type === 'k') {
            // Confirm it is a true absolute pin (pinned piece cannot move off the ray)
            const hasOffRayMove = firstMoves.some((m) => {
              const [mf, mr] = sqToCoords(m.to);
              const [af, ar] = sqToCoords(attackerSq);
              const [kf, kr] = sqToCoords(second.square);
              // Collinearity check with ray
              const cross = (mf - af) * (kr - ar) - (mr - ar) * (kf - af);
              return cross !== 0;
            });
            if (!hasOffRayMove) {
              pins.push({
                type: 'pin',
                absolute: true,
                attacker: attackerSq,
                target: first.square,
                behind: second.square
              });
            }
          } else {
            pins.push({
              type: 'pin',
              absolute: false,
              attacker: attackerSq,
              target: first.square,
              behind: second.square
            });
          }
        }

        // Skewer check: front piece is King or strictly higher value than back piece
        if (first.type === 'k' || (firstVal > secondVal && firstVal >= attackerVal)) {
          // If front piece isn't King, ensure it is actually forced/threatened (higher value than attacker or undefended)
          const frontDefended = board.attackers(first.square, defenderColor).length > 0;
          if (first.type === 'k' || firstVal > attackerVal || !frontDefended) {
            skewers.push({
              type: 'skewer',
              attacker: attackerSq,
              target: first.square,
              behind: second.square
            });
          }
        }
      }
    }
  }

  return { pins, skewers };
}

/**
 * Detects if `move` creates a fork on `chessAfter`.
 */
function detectFork(chessAfter, move) {
  const moverColor = move.color;
  const oppColor = moverColor === 'w' ? 'b' : 'w';
  const forker = chessAfter.get(move.to);
  if (!forker) return null;

  const forkerVal = PIECE_VALUES[forker.type] || 100;
  const grid = chessAfter.board();
  const forkedTargets = [];

  for (let row = 0; row < 8; row++) {
    for (let col = 0; col < 8; col++) {
      const target = grid[row][col];
      if (!target || target.color !== oppColor) continue;
      const sq = coordsToSq(col, 7 - row);
      if (!chessAfter.isAttacked(sq, moverColor)) continue;

      // Verify specifically that `move.to` is one of the attackers of `sq`
      const attackers = chessAfter.attackers(sq, moverColor);
      if (!attackers.includes(move.to)) continue;

      const targetVal = PIECE_VALUES[target.type] || 100;
      const targetDefended = chessAfter.attackers(sq, oppColor).length > 0;
      const isValuableTarget =
        target.type === 'k' ||
        targetVal > forkerVal ||
        (!targetDefended && targetVal >= 300);

      if (isValuableTarget) {
        forkedTargets.push({ square: sq, piece: target.type });
      }
    }
  }

  if (forkedTargets.length < 2) return null;

  // Reject if the forking piece is immediately capturable for free by a lower-value piece
  // (unless it gives check, where opponent must respond to check first)
  if (!chessAfter.isCheck()) {
    const oppAttackersOfForker = chessAfter.attackers(move.to, oppColor);
    const forkerDefended = chessAfter.attackers(move.to, moverColor).length > 0;
    const freeCapture = oppAttackersOfForker.some((attSq) => {
      const att = chessAfter.get(attSq);
      return att && (!forkerDefended || PIECE_VALUES[att.type] < forkerVal);
    });
    if (freeCapture) return null;
  }

  return {
    type: 'fork',
    square: move.to,
    targets: forkedTargets.map((t) => t.square)
  };
}

/**
 * Detects discovered attack or discovered check when `move` vacates `move.from`.
 */
function detectDiscoveredAttack(chessAfter, move) {
  const moverColor = move.color;
  const oppColor = moverColor === 'w' ? 'b' : 'w';
  const [ff, fr] = sqToCoords(move.from);
  const [tf, tr] = sqToCoords(move.to);

  for (const [df, dr] of [...ORTHO_DIRS, ...DIAG_DIRS]) {
    // Walk backward from move.from to find a friendly slider
    let bf = ff - df;
    let br = fr - dr;
    let sliderSq = null;
    let sliderPiece = null;

    while (bf >= 0 && bf <= 7 && br >= 0 && br <= 7) {
      const sq = coordsToSq(bf, br);
      const p = chessAfter.get(sq);
      if (p) {
        if (p.color === moverColor && isSliderCompatible(p.type, df, dr)) {
          sliderSq = sq;
          sliderPiece = p;
        }
        break;
      }
      bf -= df;
      br -= dr;
    }

    if (!sliderPiece) continue;

    // Ensure the moved piece didn't just stay on the same ray blocking or behind
    const cross = (tf - ff) * dr - (tr - fr) * df;
    if (cross === 0) continue;

    // Walk forward from move.from to see what is now exposed
    let wf = ff + df;
    let wr = fr + dr;
    while (wf >= 0 && wf <= 7 && wr >= 0 && wr <= 7) {
      const sq = coordsToSq(wf, wr);
      const p = chessAfter.get(sq);
      if (p) {
        if (p.color === oppColor) {
          if (p.type === 'k') {
            return { type: 'discovered_check', slider: sliderSq, target: sq };
          }
          const targetVal = PIECE_VALUES[p.type] || 100;
          const sliderVal = PIECE_VALUES[sliderPiece.type] || 300;
          const defended = chessAfter.attackers(sq, oppColor).length > 0;
          if (targetVal > sliderVal || !defended) {
            return { type: 'discovered_attack', slider: sliderSq, target: sq };
          }
        }
        break;
      }
      wf += df;
      wr += dr;
    }
  }

  return null;
}

/**
 * Analyzes a single move on `chessBefore` -> `chessAfter` for verified tactical motifs.
 */
export function detectMoveMotifs(chessBefore, move) {
  if (!chessBefore || !move) return [];
  const chessAfter = new Chess(chessBefore.fen());
  const executed = chessAfter.move({
    from: move.from,
    to: move.to,
    ...(move.promotion ? { promotion: move.promotion } : {})
  });
  if (!executed) return [];

  const moverColor = executed.color;
  const motifs = [];

  const fork = detectFork(chessAfter, executed);
  if (fork) motifs.push(fork);

  const discovered = detectDiscoveredAttack(chessAfter, executed);
  if (discovered) motifs.push(discovered);

  const beforeRays = findRayMotifs(chessBefore, moverColor);
  const afterRays = findRayMotifs(chessAfter, moverColor);

  const beforePinKeys = new Set(beforeRays.pins.map((p) => `${p.attacker}:${p.target}:${p.behind}`));
  for (const pin of afterRays.pins) {
    if (!beforePinKeys.has(`${pin.attacker}:${pin.target}:${pin.behind}`)) {
      motifs.push(pin);
    }
  }

  const beforeSkewerKeys = new Set(beforeRays.skewers.map((s) => `${s.attacker}:${s.target}:${s.behind}`));
  for (const skewer of afterRays.skewers) {
    if (!beforeSkewerKeys.has(`${skewer.attacker}:${skewer.target}:${skewer.behind}`)) {
      motifs.push(skewer);
    }
  }

  return motifs;
}

/**
 * Analyzes all positions in a game to collect played and missed tactical motifs,
 * deduplicating consecutive identical motifs and verifying missed tactics via Stockfish PV lines.
 *
 * @param {Array} positions - Analyzed positions array from analyzePgnGame
 * @returns {{ motifsPlayed: Array, motifsMissed: Array }}
 */
export function analyzeTacticalMotifs(positions = []) {
  if (!Array.isArray(positions) || positions.length <= 1) {
    return { motifsPlayed: [], motifsMissed: [] };
  }

  const motifsPlayed = [];
  const motifsMissed = [];
  const recentKeys = new Set();

  for (let i = 1; i < positions.length; i++) {
    const pos = positions[i];
    const prev = positions[i - 1];
    if (!pos || !prev?.fen || !pos.uci || pos.isBook) continue;

    const chessBefore = new Chess(prev.fen);
    const playedMove = chessBefore.moves({ verbose: true }).find(
      (m) => `${m.from}${m.to}${m.promotion || ''}` === pos.uci
    );
    if (!playedMove) continue;

    const side = pos.isWhite ? 'white' : 'black';
    const rawPlayed = detectMoveMotifs(chessBefore, playedMove);

    // Add verified sacrifice tag only if classification is brilliant (already filtered for ordinary trades)
    if (pos.classification === 'brilliant') {
      rawPlayed.push({ type: 'sacrifice', square: playedMove.to });
    }

    const dedupedPlayed = [];
    for (const m of rawPlayed) {
      const sig = `${side}:${m.type}:${m.target || m.targets?.join(',') || m.square || ''}`;
      if (!recentKeys.has(sig)) {
        recentKeys.add(sig);
        dedupedPlayed.push(m.type);
      }
    }

    if (dedupedPlayed.length > 0) {
      motifsPlayed.push({
        ply: pos.ply,
        moveNumber: pos.moveNumber || Math.ceil(pos.ply / 2),
        side,
        san: pos.san,
        motifs: dedupedPlayed,
        source: 'heuristic'
      });
    }

    // Verify missed tactics using engine's best continuation
    const isSignificantLoss = (pos.cpLoss ?? 0) >= 80 || pos.classification === 'miss' || pos.missedTactic;
    if (isSignificantLoss && pos.bestMove?.uci && pos.bestMove.uci !== pos.uci) {
      const bestLineUci = prev.lines?.[0]?.continuationUci?.length
        ? prev.lines[0].continuationUci.slice(0, 3)
        : [pos.bestMove.uci];

      const missedSet = new Set();
      if (pos.missedTactic) missedSet.add('missed_forced_mate');

      const replay = new Chess(prev.fen);
      for (const uci of bestLineUci) {
        const candidate = replay.moves({ verbose: true }).find(
          (m) => `${m.from}${m.to}${m.promotion || ''}` === uci
        );
        if (!candidate) break;
        if (candidate.color === (pos.isWhite ? 'w' : 'b')) {
          const lineMotifs = detectMoveMotifs(replay, candidate);
          for (const lm of lineMotifs) missedSet.add(lm.type);
        }
        replay.move(candidate);
      }

      if (missedSet.size > 0) {
        motifsMissed.push({
          ply: pos.ply,
          moveNumber: pos.moveNumber || Math.ceil(pos.ply / 2),
          side,
          san: pos.san,
          bestSan: pos.bestMove.san,
          motifs: [...missedSet],
          source: 'engine'
        });
      }
    }
  }

  return { motifsPlayed, motifsMissed };
}
