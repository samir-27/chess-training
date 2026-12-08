import InsightsMiniBoard from '../InsightsMiniBoard.jsx';

function ProvenanceBadge({ label }) {
  return (
    <span className="px-2 py-0.5 rounded-md bg-[#131313] border border-[#1A1A1A] text-[10px] font-mono text-[#A3A3A3] shrink-0">
      {label}
    </span>
  );
}

function OutcomeBucketRow({ label, bucket }) {
  const b = bucket || { games: 0, wins: 0, draws: 0, losses: 0 };
  const decided = b.wins + b.draws + b.losses;
  const wPct = decided > 0 ? Math.round((b.wins / decided) * 100) : 0;
  const dPct = decided > 0 ? Math.round((b.draws / decided) * 100) : 0;
  const lPct = decided > 0 ? Math.max(0, 100 - wPct - dPct) : 0;

  return (
    <div className="p-2.5 rounded-[11px] bg-[#131313] border border-[#1A1A1A] space-y-1.5">
      <div className="flex items-center justify-between text-xs gap-2">
        <span className="font-mono font-semibold text-white">{label}</span>
        <span className="font-mono text-[11px] text-[#A3A3A3]">
          {b.games}g · {b.wins}W {b.draws}D {b.losses}L
        </span>
      </div>
      <div className="w-full h-2 rounded-full bg-[#242424] overflow-hidden flex">
        {decided > 0 ? (
          <>
            {wPct > 0 && <div style={{ width: `${wPct}%` }} className="bg-[#10B981] h-full" title={`Wins: ${b.wins}`} />}
            {dPct > 0 && <div style={{ width: `${dPct}%` }} className="bg-[#525252] h-full" title={`Draws: ${b.draws}`} />}
            {lPct > 0 && <div style={{ width: `${lPct}%` }} className="bg-rose-500 h-full" title={`Losses: ${b.losses}`} />}
          </>
        ) : (
          <div className="w-full h-full bg-[#262626]" />
        )}
      </div>
    </div>
  );
}

export default function InsightsConversionTab({ descriptive }) {
  const conv = descriptive?.analytics?.conversion || {};
  const egEntry = conv.endgameEntry || { better: 0, equal: 0, worse: 0 };
  const totalEgEntries = egEntry.better + egEntry.equal + egEntry.worse;
  const endgameByType = Array.isArray(conv.endgameByType) ? conv.endgameByType : [];
  const adv = conv.advantageBuckets || {};
  const disadv = conv.disadvantageBuckets || {};
  const thrownPositions = Array.isArray(conv.thrownPositions) ? conv.thrownPositions : [];

  return (
    <div data-testid="insights-tab-conversion" className="space-y-4">
      {/* Top Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="rounded-2xl bg-[#242424] border border-[#333333] p-4 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-[#D4D4D4]">Won Positions Converted</span>
            <ProvenanceBadge label="Stockfish" />
          </div>
          <div className="text-2xl font-mono font-bold text-[#10B981]">
            {conv.conversionPct != null ? `${conv.conversionPct}%` : '—'}
          </div>
          <div className="text-[11px] font-mono text-[#A3A3A3]">
            {conv.convertedCount || 0} / {conv.wonPositionsCount || 0} winning games converted
          </div>
        </div>

        <div className="rounded-2xl bg-[#242424] border border-[#333333] p-4 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-[#D4D4D4]">Throws Per Game</span>
            <ProvenanceBadge label="Stockfish" />
          </div>
          <div className="text-2xl font-mono font-bold text-[#FBBF24]">
            {conv.throwsPerGame ?? 0}
          </div>
          <div className="text-[11px] font-mono text-[#A3A3A3]">
            +2.0+ advantage lost to ≤ 0.0
          </div>
        </div>

        <div className="rounded-2xl bg-[#242424] border border-[#333333] p-4 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-[#D4D4D4]">Endgame Accuracy</span>
            <ProvenanceBadge label="Phase 3B" />
          </div>
          <div className="text-2xl font-mono font-bold text-white">
            {conv.endgameAccuracy != null ? `${conv.endgameAccuracy}%` : '—'}
          </div>
          <div className="text-[11px] font-mono text-[#A3A3A3]">
            Across games reaching endgame
          </div>
        </div>
      </div>

      {/* Endgame Entry + Resilience */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="rounded-2xl bg-[#242424] border border-[#333333] p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-display text-sm font-bold text-white">How You Enter the Endgame</h2>
            <ProvenanceBadge label="Phase 3B Endgame" />
          </div>
          {totalEgEntries > 0 ? (
            <div className="grid grid-cols-3 gap-2.5">
              {[
                { label: 'Better', count: egEntry.better, color: 'text-[#10B981]' },
                { label: 'Equal', count: egEntry.equal, color: 'text-[#FBBF24]' },
                { label: 'Worse', count: egEntry.worse, color: 'text-rose-400' }
              ].map((item) => (
                <div key={item.label} className="p-3 rounded-[11px] bg-[#131313] border border-[#1A1A1A] text-center space-y-1">
                  <div className="text-[10px] font-mono uppercase text-[#A3A3A3]">{item.label}</div>
                  <div className={`text-xl font-mono font-bold ${item.color}`}>{item.count}</div>
                  <div className="text-[10px] font-mono text-[#A3A3A3]">
                    {Math.round((item.count / totalEgEntries) * 100)}%
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="p-4 rounded-[11px] bg-[#131313] border border-[#1A1A1A] text-xs text-[#A3A3A3]">
              None of your analyzed games reached an endgame yet.
            </div>
          )}
        </div>

        <div className="rounded-2xl bg-[#242424] border border-[#333333] p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-display text-sm font-bold text-white">Resilience & Counterplay</h2>
            <ProvenanceBadge label="Stockfish" />
          </div>
          <div className="grid grid-cols-2 gap-3 pt-1">
            <div className="p-3.5 rounded-[11px] bg-[#131313] border border-[#1A1A1A] text-center">
              <div className="text-[10px] font-mono uppercase text-[#A3A3A3]">Lost Positions Saved</div>
              <div className="text-2xl font-mono font-bold text-[#10B981] mt-1">{conv.savedFromLost || 0}</div>
              <div className="text-[10px] font-mono text-[#A3A3A3] mt-0.5">Won or drawn from ≤ -3.0</div>
            </div>
            <div className="p-3.5 rounded-[11px] bg-[#131313] border border-[#1A1A1A] text-center">
              <div className="text-[10px] font-mono uppercase text-[#A3A3A3]">Mistakes Punished</div>
              <div className="text-2xl font-mono font-bold text-[#FBBF24] mt-1">{conv.mistakesPunished || 0}</div>
              <div className="text-[10px] font-mono text-[#A3A3A3] mt-0.5">Opponent errors converted</div>
            </div>
          </div>
        </div>
      </div>

      {/* Endgame Type Breakdown */}
      <div data-testid="endgame-type-breakdown" className="rounded-2xl bg-[#242424] border border-[#333333] p-4 space-y-3">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div>
            <h2 className="font-display text-sm font-bold text-white">Endgame Type Breakdown</h2>
            <p className="text-[11px] text-[#A3A3A3]">Accuracy and W/D/L by material endgame category.</p>
          </div>
          <ProvenanceBadge label="Phase 3B Material" />
        </div>
        {endgameByType.length > 0 ? (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
            {endgameByType.map((eg) => {
              const dec = eg.wins + eg.draws + eg.losses;
              const wPct = dec > 0 ? Math.round((eg.wins / dec) * 100) : 0;
              const dPct = dec > 0 ? Math.round((eg.draws / dec) * 100) : 0;
              const lPct = dec > 0 ? Math.max(0, 100 - wPct - dPct) : 0;
              return (
                <div key={eg.type} className="p-3 rounded-[11px] bg-[#131313] border border-[#1A1A1A] space-y-1.5">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-semibold text-white truncate">{eg.type}</span>
                    <span className="font-mono text-[11px] text-[#FBBF24] shrink-0">
                      {eg.avgAccuracy != null ? `${eg.avgAccuracy}% Acc` : '—'}
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-[10px] font-mono text-[#A3A3A3]">
                    <span>
                      {dec > 0 && eg.winRate != null
                        ? `Win Rate: ${eg.winRate}% (${eg.wins}W·${eg.draws}D·${eg.losses}L)`
                        : 'Win Rate: N/A'}
                    </span>
                    <span>
                      {eg.games}g{eg.games < 5 ? ' (small sample)' : ''}
                    </span>
                  </div>
                  <div className="w-full h-1.5 rounded-full bg-[#242424] overflow-hidden flex">
                    {dec > 0 ? (
                      <>
                        {wPct > 0 && <div style={{ width: `${wPct}%` }} className="bg-[#10B981] h-full" />}
                        {dPct > 0 && <div style={{ width: `${dPct}%` }} className="bg-[#525252] h-full" />}
                        {lPct > 0 && <div style={{ width: `${lPct}%` }} className="bg-rose-500 h-full" />}
                      </>
                    ) : (
                      <div className="w-full h-full bg-[#262626]" />
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="p-4 rounded-[11px] bg-[#131313] border border-[#1A1A1A] text-xs text-[#A3A3A3]">
            No endgames reached in your analyzed games yet.
          </div>
        )}
      </div>

      {/* Advantage & Disadvantage Buckets */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="rounded-2xl bg-[#242424] border border-[#333333] p-4 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-display text-sm font-bold text-white">Advantage Conversion Buckets</h2>
            <ProvenanceBadge label="Player POV" />
          </div>
          <OutcomeBucketRow label="Reached +3.0 or more" bucket={adv.plus3} />
          <OutcomeBucketRow label="Reached +5.0 or more" bucket={adv.plus5} />
          <OutcomeBucketRow label="Reached +8.0 or more" bucket={adv.plus8} />
        </div>

        <div className="rounded-2xl bg-[#242424] border border-[#333333] p-4 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-display text-sm font-bold text-white">Disadvantage Survival Buckets</h2>
            <ProvenanceBadge label="Player POV" />
          </div>
          <OutcomeBucketRow label="Fell to -3.0 or worse" bucket={disadv.minus3} />
          <OutcomeBucketRow label="Fell to -5.0 or worse" bucket={disadv.minus5} />
          <OutcomeBucketRow label="Fell to -8.0 or worse" bucket={disadv.minus8} />
        </div>
      </div>

      {/* Thrown Positions Mini-Boards */}
      <div className="rounded-2xl bg-[#242424] border border-[#333333] p-4 space-y-3">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div>
            <h2 className="font-display text-sm font-bold text-white">Thrown Positions</h2>
            <p className="text-[11px] text-[#A3A3A3]">Positions where a winning advantage (+2.0+) slipped away.</p>
          </div>
          <ProvenanceBadge label={`Top ${thrownPositions.length} · Stockfish`} />
        </div>
        {thrownPositions.length > 0 ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {thrownPositions.map((card, i) => (
              <InsightsMiniBoard
                key={`${card.gameId || 'th'}-${card.ply}-${i}`}
                card={card}
                boardWidth={184}
                badgeLabel={card.outcome || 'thrown'}
                badgeTone="amber"
              />
            ))}
          </div>
        ) : (
          <div className="p-4 rounded-[11px] bg-[#131313] border border-[#1A1A1A] text-xs text-[#10B981]">
            No thrown winning advantages recorded across your analyzed games.
          </div>
        )}
      </div>
    </div>
  );
}
