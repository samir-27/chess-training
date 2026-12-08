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

export const TACTICAL_FILTER_VERSION = 2;

/**
 * Pure-JS Static Exchange Evaluation (SEE) estimating whether a piece on `square`
 * belonging to `ownerColor` survives exchanges cleanly (`SEE >= 0`) or loses material (`SEE < 0`).
 */
export function estimatePieceSafetySEE(board, square, ownerColor) {
  const piece = board.get(square);
  if (!piece || piece.color !== ownerColor) return 0;
  const oppColor = ownerColor === 'w' ? 'b' : 'w';

  const getSortedAttackers = (color) =>
    board
      .attackers(square, color)
      .map((sq) => ({ sq, val: PIECE_VALUES[board.get(sq)?.type] ?? 100 }))
      .sort((a, b) => a.val - b.val);

  const oppAttackers = getSortedAttackers(oppColor);
  if (oppAttackers.length === 0) return 0;

  const defAttackers = getSortedAttackers(ownerColor);
  let oppIdx = 0;
  let defIdx = 0;
  const gains = [PIECE_VALUES[piece.type] ?? 100];
  let currentPieceVal = oppAttackers[oppIdx++].val;
  let turnIsDefender = true;

  while (true) {
    if (turnIsDefender) {
      if (defIdx >= defAttackers.length) break;
      gains.push(currentPieceVal - gains[gains.length - 1]);
      currentPieceVal = defAttackers[defIdx++].val;
    } else {
      if (oppIdx >= oppAttackers.length) break;
      gains.push(currentPieceVal - gains[gains.length - 1]);
      currentPieceVal = oppAttackers[oppIdx++].val;
    }
    turnIsDefender = !turnIsDefender;
  }

  for (let i = gains.length - 1; i >= 1; i--) {
    gains[i - 1] = -Math.max(-gains[i - 1], gains[i]);
  }

  // gains[0] is the opponent's best capture outcome; negate for ownerColor's safety
  return -gains[0];
}

function getMaterialBalance(board, color) {
  const grid = board.board();
  let sum = 0;
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const p = grid[r][c];
      if (!p || p.type === 'k') continue;
      const val = PIECE_VALUES[p.type] || 0;
      sum += p.color === color ? val : -val;
    }
  }
  return sum;
}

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
          // Layer 3: Pinner must not be hanging (SEE >= 0)
          if (estimatePieceSafetySEE(board, attackerSq, attackerColor) < 0) {
            continue;
          }

          const firstMoves = board.moves({ square: first.square, verbose: true });
          const canCaptureAttacker = firstMoves.some((m) => m.to === attackerSq);
          const attackerDefended = board.attackers(attackerSq, attackerColor).length > 0;
          if (canCaptureAttacker && !attackerDefended && attackerVal >= firstVal) {
            continue;
          }

          if (second.type === 'k') {
            // Confirm it is a true absolute pin (pinned piece cannot move off the ray)
            const hasOffRayMove = firstMoves.some((m) => {
              const [mf, mr] = sqToCoords(m.to);
              const [af, ar] = sqToCoords(attackerSq);
              const [kf, kr] = sqToCoords(second.square);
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
            // Layer 3 relative pin: back piece strictly higher value, and pinned piece is attacked/undefended/overloaded
            const firstDefended = board.attackers(first.square, defenderColor).length > 0;
            const firstIsAttackedByLower = attackerVal < firstVal;
            const firstIsOverloaded = board.attackers(first.square, attackerColor).length > 1;
            if (!firstDefended || firstIsAttackedByLower || firstIsOverloaded) {
              pins.push({
                type: 'pin',
                absolute: false,
                attacker: attackerSq,
                target: first.square,
                behind: second.square
              });
            }
          }
        }

        // Skewer check: front piece is King or strictly higher value than back piece
        if (first.type === 'k' || (firstVal > secondVal && firstVal >= attackerVal)) {
          if (estimatePieceSafetySEE(board, attackerSq, attackerColor) < 0) {
            continue;
          }
          const frontDefended = board.attackers(first.square, defenderColor).length > 0;
          const backDefended = board.attackers(second.square, defenderColor).length > 0;
          const netBackGain = !backDefended || attackerVal < secondVal || first.type === 'k' || firstVal > attackerVal;
          if ((first.type === 'k' || firstVal > attackerVal || !frontDefended) && netBackGain) {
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
        !targetDefended;

      if (isValuableTarget) {
        forkedTargets.push({ square: sq, piece: target.type });
      }
    }
  }

  if (forkedTargets.length < 2) return null;

  // Layer 3: Attacker must survive (SEE >= 0)
  if (estimatePieceSafetySEE(chessAfter, move.to, moverColor) < 0) {
    return null;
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
          const movedPieceSafe =
            estimatePieceSafetySEE(chessAfter, move.to, moverColor) >= 0 ||
            chessAfter.isCheck() ||
            Boolean(move.captured);
          if (!movedPieceSafe) break;

          if (p.type === 'k') {
            return { type: 'discovered_check', slider: sliderSq, target: sq, vacatedSquare: move.from };
          }
          const targetVal = PIECE_VALUES[p.type] || 100;
          const sliderVal = PIECE_VALUES[sliderPiece.type] || 300;
          const defended = chessAfter.attackers(sq, oppColor).length > 0;
          if (targetVal > sliderVal || !defended) {
            return { type: 'discovered_attack', slider: sliderSq, target: sq, vacatedSquare: move.from };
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

function toMotifDetail(m) {
  if (!m || !m.type) return null;
  if (m.type === 'pin' || m.type === 'skewer') {
    return {
      type: m.type,
      attackerSquare: m.attacker,
      targetSquares: [m.target, m.behind].filter(Boolean),
      throughSquare: m.target,
      ...(m.absolute !== undefined ? { absolute: m.absolute } : {})
    };
  }
  if (m.type === 'fork') {
    return {
      type: 'fork',
      attackerSquare: m.square,
      targetSquares: Array.isArray(m.targets) ? m.targets : []
    };
  }
  if (m.type === 'discovered_attack' || m.type === 'discovered_check') {
    return {
      type: m.type,
      attackerSquare: m.slider,
      targetSquares: m.target ? [m.target] : [],
      ...(m.vacatedSquare ? { vacatedSquare: m.vacatedSquare } : {})
    };
  }
  if (m.type === 'sacrifice') {
    return {
      type: 'sacrifice',
      attackerSquare: m.square || null,
      targetSquares: m.square ? [m.square] : []
    };
  }
  return { type: m.type, attackerSquare: null, targetSquares: [] };
}

function confirmMotifWithPV(fenStart, detail, pvUciList, { isWhite, evalBefore = null, evalAfter = null, mateAfter = null } = {}) {
  const pv = Array.isArray(pvUciList) ? pvUciList.slice(0, 4) : [];
  if (pv.length === 0) return true;

  const moverColor = isWhite ? 'w' : 'b';
  const moverSign = isWhite ? 1 : -1;

  if (mateAfter != null && Number.isFinite(Number(mateAfter)) && Number(mateAfter) * moverSign > 0) {
    return true;
  }

  const hasEvalSwing =
    evalBefore != null &&
    evalAfter != null &&
    Number.isFinite(Number(evalBefore)) &&
    Number.isFinite(Number(evalAfter));
  const playerDelta = hasEvalSwing ? (Number(evalAfter) - Number(evalBefore)) * moverSign : null;
  const playerEvalAfter = evalAfter != null && Number.isFinite(Number(evalAfter)) ? Number(evalAfter) * moverSign : null;

  if ((playerDelta !== null && playerDelta >= 150) || (playerEvalAfter !== null && playerEvalAfter >= 200)) {
    return true;
  }

  const targetSet = new Set([
    ...(Array.isArray(detail?.targetSquares) ? detail.targetSquares : []),
    ...(detail?.throughSquare ? [detail.throughSquare] : [])
  ]);

  try {
    const replay = new Chess(fenStart);
    const startMat = getMaterialBalance(replay, moverColor);
    let hitTarget = false;
    let forcedMate = false;

    for (const uci of pv) {
      if (typeof uci !== 'string' || uci.length < 4) break;
      const mv = replay.move({
        from: uci.slice(0, 2),
        to: uci.slice(2, 4),
        ...(uci[4] ? { promotion: uci[4] } : {})
      });
      if (!mv) break;
      if (mv.color === moverColor && mv.captured && targetSet.has(mv.to)) {
        hitTarget = true;
      }
      if (replay.isCheckmate() && mv.color === moverColor) {
        forcedMate = true;
      }
    }

    const endMat = getMaterialBalance(replay, moverColor);
    if (hitTarget || forcedMate || endMat - startMat >= 100) {
      return true;
    }
  } catch {
    return true;
  }

  // Discard cosmetic alignment when PV ignores the motif and eval barely changes (< 100 cp)
  if (pv.length >= 2 && (playerDelta === null || Math.abs(playerDelta) < 100)) {
    return false;
  }

  return true;
}

/**
 * Analyzes all positions in a game to collect played and missed tactical motifs,
 * applying the 4-layer verification filter (Engine Soundness, New-Only Delta,
 * Pure-JS SEE + Material Gate, and Stockfish PV Confirmation).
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
    const moverSign = pos.isWhite ? 1 : -1;
    const isWinningMate =
      (pos.mate != null && Number.isFinite(Number(pos.mate)) && Number(pos.mate) * moverSign > 0) ||
      Boolean(pos.san?.includes('#'));

    // Layer 1: Engine Soundness Gate for motifsPlayed
    const isUnsoundPlayed =
      !isWinningMate &&
      ((pos.cpLoss != null && Number(pos.cpLoss) > 80) ||
        pos.classification === 'mistake' ||
        pos.classification === 'blunder');

    if (!isUnsoundPlayed) {
      const rawPlayed = detectMoveMotifs(chessBefore, playedMove);

      // Add verified sacrifice tag only if classification is brilliant
      if (pos.classification === 'brilliant') {
        rawPlayed.push({ type: 'sacrifice', square: playedMove.to });
      }

      const playedPv = Array.isArray(pos.pv) && pos.pv.length > 0
        ? pos.pv
        : (pos.lines?.[0]?.continuationUci || []);

      const dedupedPlayed = [];
      const dedupedDetails = [];
      for (const m of rawPlayed) {
        const detail = toMotifDetail(m);
        if (!detail) continue;

        // Layer 4: Stockfish PV Confirmation
        const confirmed = confirmMotifWithPV(pos.fen, detail, playedPv, {
          isWhite: pos.isWhite,
          evalBefore: pos.scoreBefore ?? prev.score,
          evalAfter: pos.scoreAfter ?? pos.score,
          mateAfter: pos.mate
        });
        if (!confirmed) continue;

        const sig = `${side}:${m.type}:${m.target || m.targets?.join(',') || m.square || ''}`;
        if (!recentKeys.has(sig)) {
          recentKeys.add(sig);
          dedupedPlayed.push(m.type);
          dedupedDetails.push(detail);
        }
      }

      if (dedupedPlayed.length > 0) {
        motifsPlayed.push({
          ply: pos.ply,
          moveNumber: pos.moveNumber || Math.ceil(pos.ply / 2),
          side,
          san: pos.san,
          motifs: dedupedPlayed,
          motifDetails: dedupedDetails,
          source: 'heuristic'
        });
      }
    }

    // Layer 1: Engine Soundness Gate for motifsMissed
    const isSignificantLoss =
      (pos.cpLoss ?? 0) >= 120 ||
      ['miss', 'mistake', 'blunder'].includes(pos.classification) ||
      Boolean(pos.missedTactic);

    if (isSignificantLoss && pos.bestMove?.uci && pos.bestMove.uci !== pos.uci) {
      const bestLineUci = prev.lines?.[0]?.continuationUci?.length
        ? prev.lines[0].continuationUci.slice(0, 4)
        : [pos.bestMove.uci];

      const missedSet = new Set();
      const missedDetails = [];
      const seenMissedDetail = new Set();
      if (pos.missedTactic) missedSet.add('missed_forced_mate');

      const replay = new Chess(prev.fen);
      for (let stepIdx = 0; stepIdx < bestLineUci.length; stepIdx++) {
        const uci = bestLineUci[stepIdx];
        const candidate = replay.moves({ verbose: true }).find(
          (m) => `${m.from}${m.to}${m.promotion || ''}` === uci
        );
        if (!candidate) break;
        if (candidate.color === (pos.isWhite ? 'w' : 'b')) {
          const lineMotifs = detectMoveMotifs(replay, candidate);
          for (const lm of lineMotifs) {
            const detail = toMotifDetail(lm);
            if (!detail) continue;

            const remainingPv = bestLineUci.slice(stepIdx + 1);
            const confirmed = confirmMotifWithPV(replay.fen(), detail, remainingPv, {
              isWhite: pos.isWhite,
              evalBefore: pos.scoreAfter ?? pos.score,
              evalAfter: pos.scoreBefore ?? prev.score,
              mateAfter: pos.mateBefore ?? prev.mate
            });
            if (!confirmed) continue;

            missedSet.add(lm.type);
            const dKey = `${detail.type}:${detail.attackerSquare}:${detail.targetSquares.join(',')}`;
            if (!seenMissedDetail.has(dKey)) {
              seenMissedDetail.add(dKey);
              missedDetails.push(detail);
            }
          }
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
          motifDetails: missedDetails,
          source: 'engine'
        });
      }
    }
  }

  return { motifsPlayed, motifsMissed };
}
