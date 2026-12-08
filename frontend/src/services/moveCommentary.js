export const COMMENTARY_RULES = Object.freeze({
  maxCandidates: 18,
  blunderCpLoss: 180,
  mistakeCpLoss: 90,
  inaccuracyCpLoss: 65,
  significantWinChanceLoss: 6
});

export function selectCommentaryCandidates(report) {
  const positions = report?.positions;
  if (!Array.isArray(positions)) return [];

  const comprehensive = report?.comprehensive || null;
  const boundaries = comprehensive?.phases?.boundaries || null;
  const playedMotifsMap = new Map(
    (comprehensive?.tacticalSummary?.motifsPlayed || []).map((m) => [m.ply, m.motifs])
  );
  const missedMotifsMap = new Map(
    (comprehensive?.tacticalSummary?.motifsMissed || []).map((m) => [m.ply, m.motifs])
  );
  const motifDetailsMap = new Map();
  for (const entry of [
    ...(comprehensive?.tacticalSummary?.motifsPlayed || []),
    ...(comprehensive?.tacticalSummary?.motifsMissed || [])
  ]) {
    motifDetailsMap.set(entry.ply, [
      ...(motifDetailsMap.get(entry.ply) || []),
      ...(entry.motifDetails || [])
    ]);
  }

  const getPhase = (ply) => {
    if (!boundaries) return null;
    if (ply <= (boundaries.openingEndPly ?? 0)) return 'opening';
    if (boundaries.endgameStartPly !== null && boundaries.endgameStartPly !== undefined && ply >= boundaries.endgameStartPly) {
      return 'endgame';
    }
    return 'middlegame';
  };

  const candidates = positions.flatMap((position, index) => {
    if (index === 0 || !position?.uci || !position?.classification) return [];
    const cpLoss = Number(position.cpLossRaw ?? position.cpLoss ?? 0);
    const winLoss = Number(position.winLoss ?? 0);
    const severe = position.classification === 'blunder' &&
      cpLoss >= COMMENTARY_RULES.blunderCpLoss;
    const missedWin = position.classification === 'miss';
    const mistake = position.classification === 'mistake' &&
      cpLoss >= COMMENTARY_RULES.mistakeCpLoss;
    const inaccuracy = position.classification === 'inaccuracy' &&
      cpLoss >= COMMENTARY_RULES.inaccuracyCpLoss &&
      winLoss >= COMMENTARY_RULES.significantWinChanceLoss;
    const missedTactic = position.missedTactic === true;
    const verifiedHangingPiece = Array.isArray(position.hangingPieces) && position.hangingPieces.length > 0;
    const strongTacticalMove = ['brilliant', 'great', 'critical'].includes(position.classification);
    const criticalDefense = position.inCheckBefore === true &&
      position.bestMove?.uci === position.uci;
    if (!(severe || missedWin || mistake || inaccuracy || missedTactic || verifiedHangingPiece || strongTacticalMove || criticalDefense)) {
      return [];
    }

    const before = positions[index - 1];
    if (!before?.fen || !position.bestMove?.san) return [];
    const side = position.isWhite ? 'white' : 'black';
    const phases = comprehensive?.phases;
    const motifDetails = motifDetailsMap.get(position.ply) || [];
    const secondLine = before.lines?.[1];
    const priority = severe ? 100 : missedWin ? 90 : mistake ? 80 : missedTactic ? 75 :
      verifiedHangingPiece ? 70 : inaccuracy ? 60 : criticalDefense ? 45 : 35;
    return [{
      id: `${position.ply}:${position.uci}`,
      ply: position.ply,
      moveNumber: position.moveNumber,
      side: position.isWhite ? 'White' : 'Black',
      classification: position.classification,
      fenBefore: before.fen,
      fenAfter: position.fen || null,
      playedMove: { san: position.san, uci: position.uci },
      bestMove: position.bestMove,
      refutationLine: (position.lines?.[0]?.continuationSan || []).slice(0, 5),
      bestLine: (before.lines?.[0]?.continuationSan || []).slice(0, 5),
      secondBestLine: secondLine ? {
        san: secondLine.continuationSan?.[0] || secondLine.san || null,
        evaluation: secondLine.whiteCp ?? secondLine.cp ?? null,
        mate: secondLine.mate ?? null,
        moves: (secondLine.continuationSan || []).slice(0, 4)
      } : null,
      motifDetails,
      phaseFacts: {
        kingSafety: phases?.middlegame?.metrics?.[side]?.kingSafety ?? null,
        openFiles: phases?.middlegame?.openFiles || [],
        passedPawns: phases?.endgame?.metrics?.[side]?.passedPawns ?? null,
        endgameType: phases?.endgame?.endgameType || null
      },
      evaluationBefore: { whiteCentipawns: position.scoreBefore, mate: position.mateBefore ?? null },
      evaluationAfter: { whiteCentipawns: position.scoreAfter ?? position.score, mate: position.mate ?? null },
      cpLoss: position.cpLoss,
      winChanceLoss: position.winLoss,
      lines: (before.lines || []).slice(0, 3).map((line) => ({
        rank: line.rank || line.id,
        evaluation: line.cp,
        mate: line.mate ?? null,
        moves: (line.continuationSan || []).slice(0, 8)
      })),
      verifiedFindings: {
        missedWinningMate: missedTactic,
        hangingPieces: (position.hangingPieces || []).map(({ square, piece }) => ({ square, piece })),
        defendedCheck: criticalDefense,
        phase: getPhase(position.ply),
        motifsPlayed: playedMotifsMap.get(position.ply) || [],
        motifsMissed: missedMotifsMap.get(position.ply) || []
      },
      engine: {
        depth: position.depth ?? before.depth,
        nodes: position.nodes ?? before.nodes,
        name: report.engine?.name,
        version: report.engine?.version
      },
      priority
    }];
  });

  return candidates
    .sort((left, right) => right.priority - left.priority || left.ply - right.ply)
    .slice(0, COMMENTARY_RULES.maxCandidates)
    .sort((left, right) => left.ply - right.ply)
    .map((candidate) => {
      const result = { ...candidate };
      delete result.priority;
      return result;
    });
}

export function createCommentaryFallback(candidate) {
  const findings = candidate?.verifiedFindings || {};
  const playedSan = candidate?.playedMove?.san || 'The move';
  const bestSan = candidate?.bestMove?.san;
  const refutation = candidate?.refutationLine?.[0];
  const secondBestSan = candidate?.secondBestLine?.san || candidate?.secondBestLine?.moves?.[0];
  const motif = candidate?.motifDetails?.[0];
  const motifLabel = motif
    ? `${String(motif.type || 'tactical idea').replace(/_/g, ' ')}${motif.attackerSquare ? ` from ${motif.attackerSquare}` : ''}${motif.targetSquares?.length ? ` against ${motif.targetSquares.join(' and ')}` : ''}`
    : null;

  if (candidate.classification === 'miss') {
    return `The winning chance was ${bestSan || candidate.bestLine?.[0] || 'a stronger continuation'}; ${refutation ? `${refutation} is the opponent's strongest reply.` : 'look for forcing moves before settling.'}`;
  }
  if (findings.missedWinningMate) {
    return `A forced mate was available, but ${refutation || 'the opponent'} now escapes it; look for forcing checks before choosing a move.`;
  }
  if (['blunder', 'mistake'].includes(candidate.classification)) {
    const punishment = refutation ? `The opponent's strongest reply is ${refutation}. ` : '';
    const alternative = bestSan ? `${bestSan} was the safer choice instead of ${playedSan}.` : `${playedSan} needed a safety check before it was played.`;
    const missedMotif = findings.motifsMissed?.length
      ? ` The missed ${findings.motifsMissed.map((m) => m.replace(/_/g, ' ')).join(', ')} idea was the key to the position.`
      : '';
    return `${punishment}${alternative}${missedMotif}`;
  }
  if (candidate.classification === 'inaccuracy') {
    return `${playedSan} gives the opponent more room; ${bestSan || 'the best move'} kept the position tighter.`;
  }
  if (['brilliant', 'great', 'critical'].includes(candidate.classification)) {
    const idea = motifLabel || candidate.bestLine?.[1] || candidate.bestLine?.[0];
    const reason = idea
      ? `${playedSan} works because it keeps ${idea} in the position.`
      : `${playedSan} keeps the strongest continuation available.`;
    const contrast = secondBestSan && secondBestSan !== playedSan
      ? ` The alternative ${secondBestSan} loses the key advantage.`
      : ' The second choice could not preserve the same idea.';
    return `${reason}${contrast}`;
  }
  if (Array.isArray(findings.hangingPieces) && findings.hangingPieces.length) {
    const pieces = findings.hangingPieces
      .map(({ piece }) => ({ q: 'queen', r: 'rook', b: 'bishop', n: 'knight', p: 'pawn' }[piece] || 'piece'));
    return `This move leaves an attacked ${[...new Set(pieces)].join(' and ')} undefended.`;
  }
  if (findings.motifsMissed?.length) {
    const motifText = findings.motifsMissed.map((m) => m.replace(/_/g, ' ')).join(', ');
    return `The ${motifText} idea was missed; ${bestSan || 'the best move'} was the cleaner way to use it.`;
  }
  if (findings.defendedCheck) {
    return `This accurate move meets the check with ${bestSan || 'the strongest defense'}.`;
  }
  return '';
}
