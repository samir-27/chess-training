/**
 * Chess Coach Context & Evidence Builder
 * Converts Stockfish evaluations, MultiPV lines, and Phase 3B comprehensive reports
 * into a compact, strictly verified evidence payload for the AI Chess Coach.
 * Keeps played-game positions and exploratory variation positions strictly separate.
 */

import { Chess } from 'chess.js';
import { buildComprehensiveReport, normalizeEvaluationToWhiteCp } from './gameAnalysisEngine.js';

function formatEvalLabel(whiteCp, mate) {
  if (mate !== null && mate !== undefined) {
    if (mate === 0) {
      return (whiteCp ?? 0) >= 0 ? 'Checkmate (White wins)' : 'Checkmate (Black wins)';
    }
    return mate > 0 ? `White M${mate}` : `Black M${Math.abs(mate)}`;
  }
  if (whiteCp === null || whiteCp === undefined || !Number.isFinite(whiteCp)) {
    return 'Unavailable';
  }
  const pawns = (whiteCp / 100).toFixed(2);
  return `${whiteCp >= 0 ? '+' : ''}${pawns}`;
}

function normalizeCandidateLines(lines = [], fen = null) {
  if (!Array.isArray(lines) || !fen) return [];
  return lines.slice(0, 3).map((line, idx) => {
    const whiteCp = normalizeEvaluationToWhiteCp({
      whiteCp: line.whiteCp ?? line.cp ?? 0,
      mate: line.mate ?? null,
      turn: fen.split(' ')[1]
    });
    let movesSan = Array.isArray(line.continuationSan) ? line.continuationSan.slice(0, 6) : [];
    if (!movesSan.length && Array.isArray(line.pv) && line.pv.length) {
      try {
        const board = new Chess(fen);
        for (const uci of line.pv.slice(0, 6)) {
          const m = board.move({
            from: uci.slice(0, 2),
            to: uci.slice(2, 4),
            ...(uci[4] ? { promotion: uci[4] } : {})
          });
          if (!m) break;
          movesSan.push(m.san);
        }
      } catch {
        movesSan = [];
      }
    }
    return {
      rank: line.rank || idx + 1,
      fen,
      perspective: 'white',
      whiteCp,
      mate: line.mate ?? null,
      movesSan
    };
  });
}

function detectPhaseAtPly(comprehensive, ply) {
  const b = comprehensive?.phases?.boundaries;
  if (!b) return 'unknown';
  if (ply <= (b.openingEndPly ?? 0)) return 'opening';
  if (b.endgameStartPly !== null && b.endgameStartPly !== undefined && ply >= b.endgameStartPly) {
    return 'endgame';
  }
  return 'middlegame';
}

/**
 * Builds a compact, verified chess context payload for `/api/coach/chat` and fallback replies.
 * Strictly separates played-game positions from exploratory variation positions.
 */
export function buildCoachContext({
  analysisResult = null,
  ply = 0,
  fen = null,
  isExploratoryBranch = false,
  currentEvaluation = null
} = {}) {
  const positions = Array.isArray(analysisResult?.positions) ? analysisResult.positions : [];
  const headers = analysisResult?.headers || {};

  // Lazily build comprehensive report for legacy analyses without re-running Stockfish
  const comprehensive = analysisResult?.comprehensive ||
    (positions.length > 1 && positions.some((p) => p.ply > 0 && p.score !== null)
      ? buildComprehensiveReport({ ...analysisResult, positions })
      : null);

  const gameOverview = {
    white: headers.white || 'White',
    black: headers.black || 'Black',
    result: headers.result || '*',
    opening: comprehensive?.opening
      ? { eco: comprehensive.opening.eco, name: comprehensive.opening.name }
      : (analysisResult?.opening || null),
    accuracies: analysisResult?.accuracies || { white: null, black: null },
    acpl: analysisResult?.acpl || { white: null, black: null },
    topCriticalMoments: (comprehensive?.criticalMoments || []).slice(0, 5).map((m) => ({
      ply: m.ply,
      moveNumber: m.moveNumber,
      side: m.side,
      playedSan: m.playedSan,
      bestSan: m.bestSan,
      classification: m.classification,
      evalBeforeCp: m.evalBefore?.cp ?? null,
      evalAfterCp: m.evalAfter?.cp ?? null,
      mateBefore: m.evalBefore?.mate ?? null,
      mateAfter: m.evalAfter?.mate ?? null,
      motifs: m.motifs || []
    }))
  };

  // Case 1: Exploratory Variation Position (strictly separated from mainline positions[])
  if (isExploratoryBranch && fen) {
    const hasVerifiedEval = Boolean(
      currentEvaluation &&
      (!currentEvaluation.fen || currentEvaluation.fen === fen) &&
      (currentEvaluation.whiteCp !== undefined || currentEvaluation.mate !== undefined)
    );
    const whiteCp = hasVerifiedEval
      ? normalizeEvaluationToWhiteCp({
          whiteCp: currentEvaluation.whiteCp ?? 0,
          mate: currentEvaluation.mate ?? null,
          turn: fen.split(' ')[1]
        })
      : null;

    return {
      schemaVersion: 1,
      evaluationPerspective: 'white',
      gameOverview,
      focusedPosition: {
        ply: null,
        moveNumber: Number(fen.split(' ')[5]) || null,
        isExploratoryBranch: true,
        engineAvailable: hasVerifiedEval,
        fenBefore: null,
        fenCurrent: fen,
        turn: fen.split(' ')[1] === 'b' ? 'b' : 'w',
        phase: 'exploration',
        playedMove: null,
        bestMove: currentEvaluation?.bestMoveUci ? { uci: currentEvaluation.bestMoveUci, san: null } : null,
        classification: null,
        evalBefore: null,
        evalAfter: hasVerifiedEval ? { whiteCp, mate: currentEvaluation.mate ?? null } : null,
        cpLoss: null,
        topCandidates: hasVerifiedEval ? normalizeCandidateLines(currentEvaluation.lines, fen) : [],
        verifiedMotifs: { played: [], missed: [] },
        hangingPieces: [],
        missedTactic: false
      }
    };
  }

  // Case 2: Played-game mainline position
  const safePly = Math.max(0, Math.min(Number(ply) || 0, Math.max(0, positions.length - 1)));
  const pos = positions[safePly] || null;
  const prevPos = safePly > 0 ? positions[safePly - 1] : null;
  const currentFen = fen || pos?.fen || new Chess().fen();

  const evalAvailable = Boolean(pos && (pos.score !== null || pos.mate !== null));
  const evalBeforeCp = prevPos?.score !== null && prevPos?.score !== undefined
    ? normalizeEvaluationToWhiteCp({ whiteCp: prevPos.score, mate: prevPos.mate ?? null, turn: prevPos.fen?.split(' ')[1] })
    : (pos?.scoreBefore ?? null);
  const evalAfterCp = evalAvailable
    ? normalizeEvaluationToWhiteCp({ whiteCp: pos.score ?? 0, mate: pos.mate ?? null, turn: currentFen.split(' ')[1] })
    : null;

  const playedMotifs = comprehensive?.tacticalSummary?.motifsPlayed?.find((m) => m.ply === safePly)?.motifs || [];
  const missedMotifs = comprehensive?.tacticalSummary?.motifsMissed?.find((m) => m.ply === safePly)?.motifs || [];
  const playedMotifDetails = comprehensive?.tacticalSummary?.motifsPlayed?.find((m) => m.ply === safePly)?.motifDetails || [];
  const missedMotifDetails = comprehensive?.tacticalSummary?.motifsMissed?.find((m) => m.ply === safePly)?.motifDetails || [];

  // Candidate lines for the decision point (before the move was played, or current pos if ply 0)
  const candidateSourcePos = safePly > 0 && prevPos?.lines?.length ? prevPos : pos;
  const candidateFen = candidateSourcePos?.fen || currentFen;
  const bestLine = candidateSourcePos?.lines?.[0]?.continuationSan?.slice(0, 5) || [];
  const secondLine = candidateSourcePos?.lines?.[1];
  const secondBestLine = secondLine ? {
    san: secondLine.continuationSan?.[0] || secondLine.san || null,
    evaluation: secondLine.whiteCp ?? secondLine.cp ?? null,
    mate: secondLine.mate ?? null,
    moves: (secondLine.continuationSan || []).slice(0, 4)
  } : null;
  const phaseFacts = {
    kingSafety: comprehensive?.phases?.middlegame?.metrics?.[pos?.isWhite ? 'white' : 'black']?.kingSafety ?? null,
    openFiles: comprehensive?.phases?.middlegame?.openFiles || [],
    passedPawns: comprehensive?.phases?.endgame?.metrics?.[pos?.isWhite ? 'white' : 'black']?.passedPawns ?? null,
    endgameType: comprehensive?.phases?.endgame?.endgameType || null
  };

  return {
    schemaVersion: 1,
    evaluationPerspective: 'white',
    gameOverview,
    focusedPosition: {
      ply: safePly,
      moveNumber: pos?.moveNumber || Math.ceil(safePly / 2),
      isExploratoryBranch: false,
      engineAvailable: evalAvailable,
      fenBefore: prevPos?.fen || null,
      fenCurrent: currentFen,
      fenAfter: pos?.fen || null,
      turn: currentFen.split(' ')[1] === 'b' ? 'b' : 'w',
      phase: detectPhaseAtPly(comprehensive, safePly),
      playedMove: pos?.san ? { san: pos.san, uci: pos.uci || null } : null,
      bestMove: pos?.bestMove ? { san: pos.bestMove.san || null, uci: pos.bestMove.uci || null } : null,
      classification: pos?.classification || null,
      evalBefore: prevPos ? { whiteCp: evalBeforeCp, mate: prevPos.mate ?? pos?.mateBefore ?? null } : null,
      evalAfter: evalAvailable ? { whiteCp: evalAfterCp, mate: pos?.mate ?? null } : null,
      cpLoss: pos?.cpLoss ?? null,
      topCandidates: normalizeCandidateLines(candidateSourcePos?.lines || [], candidateFen),
      refutationLine: (pos?.lines?.[0]?.continuationSan || []).slice(0, 5),
      bestLine,
      secondBestLine,
      motifDetails: [...playedMotifDetails, ...missedMotifDetails],
      phaseFacts,
      verifiedMotifs: {
        played: playedMotifs,
        missed: missedMotifs
      },
      hangingPieces: Array.isArray(pos?.hangingPieces) ? pos.hangingPieces : [],
      missedTactic: Boolean(pos?.missedTactic)
    }
  };
}

function describeMoveAction(san) {
  if (!san || typeof san !== 'string') return 'this move';
  if (san.startsWith('O-O-O')) return 'castling queenside';
  if (san.startsWith('O-O')) return 'castling kingside';
  const pieceMap = { N: 'your knight', B: 'your bishop', R: 'your rook', Q: 'your queen', K: 'your king' };
  const clean = san.replace(/[+#!?]+$/g, '');
  const first = clean[0];
  const squareMatch = clean.match(/([a-h][1-8])(?:=[QRBN])?$/);
  const dest = squareMatch ? squareMatch[1] : null;
  const isCapture = clean.includes('x');
  if (pieceMap[first] && dest) {
    return isCapture ? `capturing on ${dest} with ${pieceMap[first]}` : `moving ${pieceMap[first]} to ${dest}`;
  }
  if (dest) {
    return isCapture ? `capturing on ${dest}` : `pushing a pawn to ${dest}`;
  }
  return `playing ${san}`;
}

function describeMotifHuman(motif) {
  const key = String(motif || '').toLowerCase();
  if (key.includes('fork')) return 'a double attack';
  if (key.includes('pin')) return 'a pin';
  if (key.includes('skewer')) return 'a skewer';
  if (key.includes('discovered')) return 'a discovered attack';
  if (key.includes('hanging')) return 'an undefended piece';
  if (key.includes('mate')) return 'a checkmate threat';
  if (key === 'sacrifice') return 'a sacrifice';
  return key.replace(/_/g, ' ');
}

/**
 * Deterministic fallback coach answer when Gemini is unavailable or unconfigured.
 * Uses ONLY verified Stockfish & Phase 3B evidence in natural human coaching language.
 */
export function buildFallbackCoachReply({ question = '', context = null } = {}) {
  const q = String(question || '').toLowerCase();
  const fp = context?.focusedPosition;
  const overview = context?.gameOverview;

  if (!fp) {
    return {
      answer: 'There is not enough position data yet to coach this move.',
      concept: 'Waiting for Analysis',
      takeaway: 'Load or analyze a game to see move-by-move coaching.',
      source: 'verified-engine'
    };
  }

  // 1. Game-level biggest mistake question
  if (q.includes('biggest mistake') || q.includes('worst move')) {
    const worst = [...(overview?.topCriticalMoments || [])]
      .filter((m) => ['blunder', 'miss', 'mistake'].includes(m.classification))
      .sort((a, b) => Math.abs((b.evalAfterCp ?? 0) - (b.evalBeforeCp ?? 0)) - Math.abs((a.evalAfterCp ?? 0) - (a.evalBeforeCp ?? 0)))[0];

    if (!worst) {
      return {
        answer: 'No major turning point stands out in this game—both sides kept things relatively steady.',
        concept: 'Steady Game',
        takeaway: 'Step through individual moves to spot subtle improvements.',
        source: 'verified-engine'
      };
    }

    const prefix = worst.side === 'white' ? `${worst.moveNumber}.` : `${worst.moveNumber}...`;
    const altNote = worst.bestSan && worst.bestSan !== worst.playedSan
      ? ` Playing ${worst.bestSan} instead would have kept the position much safer.`
      : '';
    return {
      answer: `The game turned on ${prefix} ${worst.playedSan}, which was a costly ${worst.classification || 'mistake'} that shifted the momentum.${altNote}`,
      concept: worst.motifs?.length ? describeMotifHuman(worst.motifs[0]) : 'Critical Turning Point',
      takeaway: worst.bestSan && worst.bestSan !== worst.playedSan
        ? `Compare ${worst.playedSan} with ${worst.bestSan} to see how the threat could be prevented.`
        : `Review move ${worst.moveNumber} to spot the tactical danger earlier.`,
      source: 'verified-engine'
    };
  }

  if (!fp.engineAvailable) {
    return {
      answer: 'Stockfish has not finished evaluating this position yet, so hold on a moment for coaching notes.',
      concept: 'Pending Engine Search',
      takeaway: 'Wait a second for the local engine to finish.',
      source: 'verified-engine'
    };
  }

  // 2. Exploratory branch position
  if (fp.isExploratoryBranch) {
    const topMove = fp.topCandidates?.[0]?.movesSan?.[0] || null;
    const isMate = fp.evalAfter?.mate !== null && fp.evalAfter?.mate !== undefined;
    const cp = fp.evalAfter?.whiteCp ?? 0;
    const balance = isMate
      ? 'there is a forced checkmate sequence on the board'
      : Math.abs(cp) < 50
      ? 'the position remains roughly balanced'
      : cp > 0
      ? 'White holds the upper hand here'
      : 'Black has the advantage in this line';
    return {
      answer: `In this side line, ${balance}.${topMove ? ` Look at ${topMove} next to keep the best coordination.` : ''}`,
      concept: 'Exploring Side Line',
      takeaway: topMove ? `Follow up with ${topMove} to test the strongest continuation.` : 'Compare this line against the game move.',
      source: 'verified-engine'
    };
  }

  // 3. Specific played move question
  const bestSan = fp.bestMove?.san || fp.topCandidates?.[0]?.movesSan?.[0] || null;
  const playedSan = fp.playedMove?.san || null;
  const playedMotifs = (fp.verifiedMotifs?.played || []).map(describeMotifHuman);
  const missedMotifs = (fp.verifiedMotifs?.missed || []).map(describeMotifHuman);

  if (!playedSan) {
    const firstBest = fp.topCandidates?.[0]?.movesSan?.[0];
    return {
      answer: `You are at the starting position.${firstBest ? ` Common first moves like ${firstBest} immediately contest the board.` : ''}`,
      concept: 'Starting Position',
      takeaway: 'Step forward to review how the opening unfolded.',
      source: 'verified-engine'
    };
  }

  if (fp.evalAfter?.mate === 0) {
    const winner = (fp.evalAfter.whiteCp ?? 0) >= 0 ? 'White' : 'Black';
    return {
      answer: `${playedSan} delivers Checkmate (${winner} wins) and finishes the game on the spot.`,
      concept: 'Checkmate',
      takeaway: 'Always look for forcing checks when the enemy king is exposed.',
      source: 'verified-engine'
    };
  }

  const cls = fp.classification || 'good';
  const actionPhrase = describeMoveAction(playedSan);
  const sentences = [];
  const refutation = fp.refutationLine?.[0];
  const secondBestSan = fp.secondBestLine?.san || fp.secondBestLine?.moves?.[0];
  const motifDetail = fp.motifDetails?.[0];
  const detailIdea = motifDetail
    ? `${describeMotifHuman(motifDetail.type)}${motifDetail.attackerSquare ? ` from ${motifDetail.attackerSquare}` : ''}${motifDetail.targetSquares?.length ? ` against ${motifDetail.targetSquares.join(' and ')}` : ''}`
    : null;

  if (cls === 'book') {
    sentences.push(`${playedSan} follows standard opening theory by ${actionPhrase}.`);
  } else if (cls === 'brilliant' || cls === 'great' || cls === 'critical') {
    const idea = detailIdea || fp.bestLine?.[1] || fp.bestLine?.[0];
    sentences.push(idea
      ? `${playedSan} works because it keeps ${idea} in the position.`
      : `${playedSan} preserves the strongest continuation in this position.`);
    sentences.push(secondBestSan && secondBestSan !== playedSan
      ? `The alternative ${secondBestSan} loses the key advantage.`
      : 'The second choice could not preserve the same idea.');
  } else if (cls === 'best') {
    const motifNote = playedMotifs.length ? ` while setting up ${playedMotifs[0]}` : '';
    sentences.push(`Great choice—${actionPhrase} (${playedSan}) was the sharpest way to handle this position${motifNote}.`);
  } else if (cls === 'excellent' || cls === 'good') {
    const motifNote = playedMotifs.length ? `, creating ${playedMotifs[0]}` : '';
    sentences.push(`You chose ${playedSan}, ${actionPhrase}${motifNote}, which keeps your game on solid footing.`);
    if (bestSan && bestSan !== playedSan) {
      sentences.push(`The engine slightly preferred ${bestSan} as an even cleaner alternative.`);
    }
  } else if (cls === 'inaccuracy') {
    sentences.push(`${playedSan} (${actionPhrase}) is a slight inaccuracy that gives your opponent a little extra breathing room.`);
    if (bestSan && bestSan !== playedSan) {
      sentences.push(`Playing ${bestSan} instead keeps tighter control over the position.`);
    }
  } else {
    const labelWord = cls === 'blunder' ? 'blunder' : cls === 'miss' ? 'missed chance' : 'mistake';
    sentences.push(`Playing ${playedSan} was a costly ${labelWord} that shifts the balance against you.`);
    if (refutation) {
      sentences.push(`The strongest reply is ${refutation}; ${bestSan && bestSan !== playedSan ? `${bestSan} was the safer choice.` : 'check forcing replies before committing.'}`);
    } else if (fp.missedTactic) {
      sentences.push('A forcing checkmate sequence was available here and slipped away.');
    } else if (fp.hangingPieces?.length) {
      const sqs = fp.hangingPieces.map((h) => h.square).join(', ');
      sentences.push(`It leaves a piece undefended on ${sqs}, giving your opponent an immediate target.`);
    } else if (missedMotifs.length) {
      sentences.push(`Watch out for ${missedMotifs[0]} in this structure.`);
    }
    if (bestSan && bestSan !== playedSan) {
      sentences.push(`Playing ${bestSan} instead was the right way to stay safe.`);
    }
  }

  const concept = playedMotifs[0]
    ? `${playedMotifs[0].charAt(0).toUpperCase()}${playedMotifs[0].slice(1)}`
    : missedMotifs[0]
    ? `Watch for ${missedMotifs[0]}`
    : cls === 'book'
    ? 'Opening Theory'
    : `${fp.phase.charAt(0).toUpperCase()}${fp.phase.slice(1)} Decision`;

  const takeaway = cls === 'book'
    ? 'Stick to sound opening development before launching side attacks.'
    : bestSan && bestSan !== playedSan && ['inaccuracy', 'mistake', 'miss', 'blunder'].includes(cls)
    ? `Pause to check opponent replies before committing—${bestSan} avoided the trouble.`
    : fp.hangingPieces?.length
    ? 'Do a quick safety check on your undefended pieces before moving.'
    : 'Keep your pieces coordinated and watch for forcing replies.';

  return {
    answer: sentences.join(' '),
    concept,
    takeaway,
    source: 'verified-engine'
  };
}

export const POST_GAME_SUMMARY_CACHE_KEY = 'chess_post_game_summary_v1';
const MAX_POST_GAME_SUMMARY_ENTRIES = 50;

export function buildPostGameSummaryContext(analysisResult) {
  if (!analysisResult || !Array.isArray(analysisResult.positions)) return null;
  const headers = analysisResult.headers || {};
  const comp = analysisResult.comprehensive || null;
  const opening = comp?.opening || analysisResult.opening || null;
  const accuracies = analysisResult.accuracies || { white: null, black: null };
  const phases = comp?.phases || null;
  const criticalMoments = Array.isArray(comp?.criticalMoments)
    ? comp.criticalMoments.slice(0, 4).map((m) => ({
        moveNumber: m.moveNumber,
        side: m.side,
        playedSan: m.playedSan,
        bestSan: m.bestSan,
        classification: m.classification,
        motifs: Array.isArray(m.motifs) ? m.motifs.slice(0, 3) : []
      }))
    : [];

  return {
    players: {
      white: headers.white || headers.White || 'White',
      black: headers.black || headers.Black || 'Black',
      result: headers.result || headers.Result || '*'
    },
    opening: opening?.name ? { eco: opening.eco || null, name: opening.name } : null,
    accuracies: {
      white: accuracies.white ?? null,
      black: accuracies.black ?? null
    },
    phases: phases ? {
      opening: phases.opening?.accuracy || null,
      middlegame: phases.middlegame?.accuracy || null,
      endgame: {
        reached: Boolean(phases.boundaries?.endgameStartPly != null),
        accuracy: phases.endgame?.accuracy || null
      }
    } : null,
    totalMoves: Math.ceil(Math.max(0, analysisResult.positions.length - 1) / 2),
    criticalMoments
  };
}

export function buildFallbackPostGameSummary(summaryContext) {
  if (!summaryContext) {
    return {
      story: 'Analyze a complete game to see a plain-English summary of how it unfolded.',
      takeaways: ['Review your biggest turning points to spot recurring patterns.'],
      source: 'verified-engine'
    };
  }

  const { players, opening, accuracies, phases, criticalMoments, totalMoves } = summaryContext;
  const openingText = opening?.name
    ? `The game opened with the ${opening.name}${opening.eco ? ` (${opening.eco})` : ''}`
    : `The game unfolded over ${totalMoves || 'several'} moves`;

  const wAcc = accuracies?.white;
  const bAcc = accuracies?.black;
  let accuracyNote = 'with both sides fighting for control.';
  if (typeof wAcc === 'number' && typeof bAcc === 'number') {
    if (Math.abs(wAcc - bAcc) >= 8) {
      const steadier = wAcc > bAcc ? (players?.white || 'White') : (players?.black || 'Black');
      accuracyNote = `where ${steadier} played with noticeably greater consistency overall.`;
    } else {
      accuracyNote = 'in a closely contested battle where both sides found strong resources.';
    }
  }

  const firstTurn = criticalMoments?.[0];
  const turnSentence = firstTurn
    ? `The key turning point arrived around move ${firstTurn.moveNumber} when ${firstTurn.playedSan} created a decisive swing${firstTurn.bestSan && firstTurn.bestSan !== firstTurn.playedSan ? ` (where ${firstTurn.bestSan} would have held the balance)` : ''}.`
    : 'Neither side allowed a sudden one-move collapse, so small positional edges decided the flow.';

  const endSentence = phases?.endgame?.reached
    ? 'The battle carried into an endgame where technique and king activity settled the outcome.'
    : 'The result was effectively decided in the middlegame before an endgame could materialize.';

  const takeaways = [];
  if (firstTurn?.motifs?.length) {
    takeaways.push(`Stay alert for ${describeMotifHuman(firstTurn.motifs[0])} during sharp tactical exchanges—it shaped the biggest swing in this game.`);
  }
  if (firstTurn && firstTurn.bestSan && firstTurn.bestSan !== firstTurn.playedSan) {
    takeaways.push(`On critical turns like move ${firstTurn.moveNumber}, pause to compare forcing alternatives such as ${firstTurn.bestSan} before committing.`);
  }
  if (phases?.endgame?.reached) {
    takeaways.push('Keep your king active and double-check pawn structure when transitioning into the endgame.');
  } else {
    takeaways.push('Prioritize king safety and piece coordination in the middlegame before launching flank attacks.');
  }

  return {
    story: `${openingText}, ${accuracyNote} ${turnSentence} ${endSentence}`,
    takeaways: takeaways.slice(0, 3),
    source: 'verified-engine'
  };
}

export function readPostGameSummaryCache(analysisId, storage = globalThis?.localStorage) {
  if (!analysisId || !storage) return null;
  try {
    const raw = storage.getItem(POST_GAME_SUMMARY_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed[String(analysisId)] || null) : null;
  } catch {
    return null;
  }
}

export function writePostGameSummaryCache(analysisId, summary, storage = globalThis?.localStorage) {
  if (!analysisId || !summary || !storage) return;
  try {
    const raw = storage.getItem(POST_GAME_SUMMARY_CACHE_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    const store = parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
    store[String(analysisId)] = { ...summary, cachedAt: Date.now() };
    const keys = Object.keys(store);
    if (keys.length > MAX_POST_GAME_SUMMARY_ENTRIES) {
      keys
        .sort((a, b) => (store[a]?.cachedAt || 0) - (store[b]?.cachedAt || 0))
        .slice(0, keys.length - MAX_POST_GAME_SUMMARY_ENTRIES)
        .forEach((oldKey) => { delete store[oldKey]; });
    }
    storage.setItem(POST_GAME_SUMMARY_CACHE_KEY, JSON.stringify(store));
  } catch {
    // Ignore storage errors
  }
}

export const MOVE_COACH_CACHE_KEY = 'chess_move_coach_v2';
const MAX_MOVE_COACH_CACHE_ENTRIES = 200;

export function buildMoveCoachCacheKey({ analysisId = null, ply = 0, fen = '' }) {
  return `${analysisId || 'local'}:${ply}:${String(fen || '').trim()}`;
}

export function readMoveCoachCache(key, storage = globalThis?.localStorage) {
  if (!key || !storage) return null;
  try {
    const raw = storage.getItem(MOVE_COACH_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed[key] || null) : null;
  } catch {
    return null;
  }
}

export function writeMoveCoachCache(key, entry, storage = globalThis?.localStorage) {
  if (!key || !entry || !storage) return;
  try {
    const raw = storage.getItem(MOVE_COACH_CACHE_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    const store = parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
    store[key] = { ...entry, cachedAt: Date.now() };
    const keys = Object.keys(store);
    if (keys.length > MAX_MOVE_COACH_CACHE_ENTRIES) {
      keys
        .sort((a, b) => (store[a]?.cachedAt || 0) - (store[b]?.cachedAt || 0))
        .slice(0, keys.length - MAX_MOVE_COACH_CACHE_ENTRIES)
        .forEach((oldKey) => {
          delete store[oldKey];
        });
    }
    storage.setItem(MOVE_COACH_CACHE_KEY, JSON.stringify(store));
  } catch {
    // Ignore storage quota / privacy errors
  }
}

export function shouldSkipLiveCoachRequest({
  isAnalyzing = false,
  variationCursor = 0,
  isOriginalPosition = true,
  currentPosition = null,
  currentEvaluation = null
}) {
  if (isAnalyzing) return true;
  if (variationCursor <= 0) return true;
  if (isOriginalPosition && (currentPosition?.isBook || currentPosition?.classification === 'book')) return true;
  if (!isOriginalPosition && !currentEvaluation) return true;
  return false;
}
