import InsightsMiniBoard from '../InsightsMiniBoard.jsx';

function ProvenanceBadge({ label }) {
  return (
    <span className="px-2 py-0.5 rounded-md bg-[#131313] border border-[#1A1A1A] text-[10px] font-mono text-[#A3A3A3] shrink-0">
      {label}
    </span>
  );
}

export default function InsightsBlundersTab({ descriptive }) {
  const blunders = descriptive?.analytics?.blunders || {};
  const quality = blunders.gameQuality || { spotless: 0, clean: 0, hadBlunder: 0, thrownByOne: 0 };
  const reasons = blunders.reasons || {};
  const byPhase = blunders.byPhase || { opening: 0, middlegame: 0, endgame: 0 };
  const worstMoves = Array.isArray(blunders.worstMoves) ? blunders.worstMoves : [];

  const totalQualityGames = quality.spotless + quality.clean + quality.hadBlunder + quality.thrownByOne;
  const pct = (n) => (totalQualityGames > 0 ? Math.round((n / totalQualityGames) * 100) : 0);

  const reasonRows = [
    { key: 'hungPiece', label: 'Hung Piece', count: reasons.hungPiece || 0, color: 'bg-rose-500' },
    { key: 'missedOrAllowedTactic', label: 'Missed / Allowed Tactic', count: reasons.missedOrAllowedTactic || 0, color: 'bg-[#FBBF24]' },
    { key: 'missedMate', label: 'Missed Checkmate', count: reasons.missedMate || 0, color: 'bg-red-500' },
    { key: 'endgameError', label: 'Endgame Error', count: reasons.endgameError || 0, color: 'bg-sky-400' },
    { key: 'other', label: 'Positional / Calculation', count: reasons.other || 0, color: 'bg-[#737373]' }
  ];
  const maxReason = Math.max(1, ...reasonRows.map((r) => r.count));
  const totalPhaseBlunders = (byPhase.opening || 0) + (byPhase.middlegame || 0) + (byPhase.endgame || 0);

  return (
    <div data-testid="insights-tab-blunders" className="space-y-4">
      {/* Top KPIs + Game Quality Distribution */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="rounded-2xl bg-[#242424] border border-[#333333] p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-display text-sm font-bold text-white">Blunder Rate</h2>
            <ProvenanceBadge label="Stockfish + Phase 3B" />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div className="p-3 rounded-[11px] bg-[#131313] border border-[#1A1A1A] text-center">
              <div className="text-[10px] font-mono uppercase text-[#A3A3A3]">Per Game</div>
              <div className="text-2xl font-mono font-bold text-[#FBBF24] mt-1">
                {blunders.blundersPerGame ?? 0}
              </div>
            </div>
            <div className="p-3 rounded-[11px] bg-[#131313] border border-[#1A1A1A] text-center">
              <div className="text-[10px] font-mono uppercase text-[#A3A3A3]">Total</div>
              <div className="text-2xl font-mono font-bold text-white mt-1">
                {blunders.totalBlunders ?? 0}
              </div>
            </div>
          </div>
        </div>

        <div className="lg:col-span-2 rounded-2xl bg-[#242424] border border-[#333333] p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-display text-sm font-bold text-white">Game Quality Distribution</h2>
            <ProvenanceBadge label="Stockfish + Phase 3B" />
          </div>
          <div className="w-full h-4 rounded-full bg-[#131313] border border-[#1A1A1A] overflow-hidden flex">
            {quality.spotless > 0 && <div style={{ width: `${pct(quality.spotless)}%` }} className="bg-[#10B981] h-full" title={`Spotless: ${quality.spotless}`} />}
            {quality.clean > 0 && <div style={{ width: `${pct(quality.clean)}%` }} className="bg-sky-400 h-full" title={`Clean: ${quality.clean}`} />}
            {quality.hadBlunder > 0 && <div style={{ width: `${pct(quality.hadBlunder)}%` }} className="bg-[#FBBF24] h-full" title={`Had a Blunder: ${quality.hadBlunder}`} />}
            {quality.thrownByOne > 0 && <div style={{ width: `${pct(quality.thrownByOne)}%` }} className="bg-rose-500 h-full" title={`Thrown by One Move: ${quality.thrownByOne}`} />}
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
            {[
              { label: 'Spotless', count: quality.spotless, dot: 'bg-[#10B981]' },
              { label: 'Clean', count: quality.clean, dot: 'bg-sky-400' },
              { label: 'Had a Blunder', count: quality.hadBlunder, dot: 'bg-[#FBBF24]' },
              { label: 'Thrown by 1 Move', count: quality.thrownByOne, dot: 'bg-rose-500' }
            ].map((item) => (
              <div key={item.label} className="p-2 rounded-lg bg-[#131313] border border-[#1A1A1A] flex items-center justify-between gap-1.5">
                <span className="flex items-center gap-1.5 text-[#D4D4D4] truncate">
                  <span className={`w-2 h-2 rounded-full shrink-0 ${item.dot}`} />
                  <span className="truncate">{item.label}</span>
                </span>
                <span className="font-mono text-white font-semibold">{item.count}</span>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Why You Blunder + When Blunders Happen */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="rounded-2xl bg-[#242424] border border-[#333333] p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-display text-sm font-bold text-white">Why You Blunder</h2>
            <ProvenanceBadge label="Stockfish + Phase 3B" />
          </div>
          <div className="space-y-2.5">
            {reasonRows.map((r) => (
              <div key={r.key} className="space-y-1">
                <div className="flex justify-between text-xs">
                  <span className="text-[#D4D4D4]">{r.label}</span>
                  <span className="font-mono text-white">{r.count}</span>
                </div>
                <div className="w-full h-2 rounded-full bg-[#131313] border border-[#1A1A1A] overflow-hidden">
                  <div className={`h-full ${r.color}`} style={{ width: `${Math.round((r.count / maxReason) * 100)}%` }} />
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="rounded-2xl bg-[#242424] border border-[#333333] p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-display text-sm font-bold text-white">When Blunders Happen</h2>
            <ProvenanceBadge label="Phase Boundaries" />
          </div>
          <div className="grid grid-cols-3 gap-2.5 pt-2">
            {[
              { label: 'Opening', count: byPhase.opening || 0, color: 'text-[#FBBF24]' },
              { label: 'Middlegame', count: byPhase.middlegame || 0, color: 'text-sky-400' },
              { label: 'Endgame', count: byPhase.endgame || 0, color: 'text-rose-400' }
            ].map((p) => (
              <div key={p.label} className="p-3 rounded-[11px] bg-[#131313] border border-[#1A1A1A] text-center space-y-1">
                <div className="text-[10px] font-mono uppercase text-[#A3A3A3]">{p.label}</div>
                <div className={`text-xl font-mono font-bold ${p.color}`}>{p.count}</div>
                <div className="text-[10px] font-mono text-[#A3A3A3]">
                  {totalPhaseBlunders > 0 ? `${Math.round((p.count / totalPhaseBlunders) * 100)}%` : '0%'}
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Worst Moves Mini-Boards */}
      <div className="rounded-2xl bg-[#242424] border border-[#333333] p-4 space-y-3">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div>
            <h2 className="font-display text-sm font-bold text-white">Worst Moves</h2>
            <p className="text-[11px] text-[#A3A3A3]">Click any board to jump straight to that move in Game Analysis.</p>
          </div>
          <ProvenanceBadge label={`Top ${worstMoves.length} · Stockfish`} />
        </div>
        {worstMoves.length > 0 ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {worstMoves.map((card, i) => (
              <InsightsMiniBoard
                key={`${card.gameId || 'w'}-${card.ply}-${i}`}
                card={card}
                boardWidth={184}
                badgeLabel={`-${card.cpLoss} cp`}
                badgeTone="rose"
              />
            ))}
          </div>
        ) : (
          <div className="p-4 rounded-[11px] bg-[#131313] border border-[#1A1A1A] text-xs text-[#10B981]">
            No blunders recorded in your analyzed games so far.
          </div>
        )}
      </div>
    </div>
  );
}
