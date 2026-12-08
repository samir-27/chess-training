import { Award } from 'lucide-react';

function ProvenanceBadge({ label }) {
  return (
    <span className="px-2 py-0.5 rounded-md bg-[#131313] border border-[#1A1A1A] text-[10px] font-mono text-[#A3A3A3] shrink-0">
      {label}
    </span>
  );
}

function formatExitEval(cp) {
  if (cp == null || !Number.isFinite(cp)) return '—';
  const pawns = cp / 100;
  return `${pawns >= 0 ? '+' : ''}${pawns.toFixed(2)}`;
}

function OpeningSideTable({ title, openings = [] }) {
  return (
    <div className="rounded-2xl bg-[#242424] border border-[#333333] p-4 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <h2 className="font-display text-sm font-bold text-white">{title}</h2>
        <ProvenanceBadge label="Stockfish + Phase 3B" />
      </div>

      {openings.length > 0 ? (
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse min-w-[540px]">
            <thead>
              <tr className="text-[10px] font-mono uppercase text-[#A3A3A3] border-b border-[#333333]">
                <th className="py-2 pr-3 font-semibold">Opening</th>
                <th className="py-2 px-2 font-semibold">W / D / L</th>
                <th className="py-2 px-2 font-semibold text-right">Games</th>
                <th className="py-2 px-2 font-semibold text-right">Opening Acc</th>
                <th className="py-2 px-2 font-semibold text-right">Exit Eval</th>
                <th className="py-2 pl-2 font-semibold text-right">Book Depth</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1F1F1F] text-xs">
              {openings.map((op) => {
                const dec = op.wins + op.draws + op.losses;
                const wPct = dec > 0 ? Math.round((op.wins / dec) * 100) : 0;
                const dPct = dec > 0 ? Math.round((op.draws / dec) * 100) : 0;
                const lPct = dec > 0 ? Math.max(0, 100 - wPct - dPct) : 0;

                return (
                  <tr key={`${op.eco || ''}-${op.name}`} className="hover:bg-[#1A1A1A]/50">
                    <td className="py-2.5 pr-3 max-w-[220px]">
                      <div className="font-medium text-white truncate" title={op.name}>
                        {op.eco ? <span className="font-mono text-[#FBBF24] mr-1.5">{op.eco}</span> : null}
                        {op.name}
                      </div>
                      {op.movePreview && (
                        <div className="text-[10px] font-mono text-[#A3A3A3] truncate mt-0.5">
                          {op.movePreview}
                        </div>
                      )}
                    </td>
                    <td className="py-2.5 px-2 min-w-[140px]">
                      <div className="text-[10px] font-mono text-[#D4D4D4] mb-1">
                        {dec > 0 && op.winRate != null
                          ? `Win Rate: ${op.winRate}% (${op.wins}W·${op.draws}D·${op.losses}L)`
                          : 'N/A (unfinished)'}
                      </div>
                      <div className="w-full h-1.5 rounded-full bg-[#131313] overflow-hidden flex">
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
                    </td>
                    <td className="py-2.5 px-2 text-right font-mono text-[#D4D4D4]">{op.games}</td>
                    <td className="py-2.5 px-2 text-right font-mono text-white">
                      {op.avgAccuracy != null ? `${op.avgAccuracy}%` : '—'}
                    </td>
                    <td className={`py-2.5 px-2 text-right font-mono ${
                      op.avgExitEval > 25 ? 'text-[#10B981]' : op.avgExitEval < -25 ? 'text-rose-400' : 'text-[#D4D4D4]'
                    }`}>
                      {formatExitEval(op.avgExitEval)}
                    </td>
                    <td className="py-2.5 pl-2 text-right font-mono text-[#A3A3A3]">
                      {op.avgBookDepth != null ? `${op.avgBookDepth}m` : '—'}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="p-4 rounded-[11px] bg-[#131313] border border-[#1A1A1A] text-xs text-[#A3A3A3]">
          No analyzed games recorded for this side yet.
        </div>
      )}
    </div>
  );
}

export default function InsightsOpeningsTab({ descriptive }) {
  const op = descriptive?.analytics?.openings || {};
  const exit = op.exitEvalBreakdown || { better: 0, equal: 0, worse: 0 };
  const totalExit = exit.better + exit.equal + exit.worse;
  const weapon = op.weapon || null;

  return (
    <div data-testid="insights-tab-openings" className="space-y-4">
      {/* Top Row: KPIs + Your Weapon */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="lg:col-span-2 rounded-2xl bg-[#242424] border border-[#333333] p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-display text-sm font-bold text-white">Opening Summary</h2>
            <ProvenanceBadge label="Stockfish + Phase 3B" />
          </div>
          <div className="grid grid-cols-3 gap-2.5">
            <div className="p-3 rounded-[11px] bg-[#131313] border border-[#1A1A1A] text-center">
              <div className="text-[10px] font-mono uppercase text-[#A3A3A3]">Opening Acc</div>
              <div className="text-xl font-mono font-bold text-[#FBBF24] mt-1">
                {op.openingAccuracy != null ? `${op.openingAccuracy}%` : '—'}
              </div>
            </div>
            <div className="p-3 rounded-[11px] bg-[#131313] border border-[#1A1A1A] text-center">
              <div className="text-[10px] font-mono uppercase text-[#A3A3A3]">Avg 1st Mistake</div>
              <div className="text-xl font-mono font-bold text-white mt-1">
                {op.avgFirstMistakeMove != null ? `Move ${op.avgFirstMistakeMove}` : '—'}
              </div>
            </div>
            <div className="p-3 rounded-[11px] bg-[#131313] border border-[#1A1A1A] text-center">
              <div className="text-[10px] font-mono uppercase text-[#A3A3A3]">Avg Book Depth</div>
              <div className="text-xl font-mono font-bold text-[#10B981] mt-1">
                {op.avgBookDepth != null ? `${op.avgBookDepth}m` : '—'}
              </div>
            </div>
          </div>

          <div className="space-y-1.5 pt-1">
            <div className="flex justify-between text-xs">
              <span className="text-[#D4D4D4]">How You Come Out of the Opening</span>
              <span className="font-mono text-[11px] text-[#A3A3A3]">
                {exit.better} Better · {exit.equal} Equal · {exit.worse} Worse
              </span>
            </div>
            <div className="w-full h-3 rounded-full bg-[#131313] border border-[#1A1A1A] overflow-hidden flex">
              {totalExit > 0 ? (
                <>
                  <div style={{ width: `${Math.round((exit.better / totalExit) * 100)}%` }} className="bg-[#10B981] h-full" />
                  <div style={{ width: `${Math.round((exit.equal / totalExit) * 100)}%` }} className="bg-[#525252] h-full" />
                  <div style={{ width: `${Math.round((exit.worse / totalExit) * 100)}%` }} className="bg-rose-500 h-full" />
                </>
              ) : (
                <div className="w-full h-full bg-[#262626]" />
              )}
            </div>
          </div>
        </div>

        {/* Your Weapon Highlight Card */}
        <div className="rounded-2xl bg-[#242424] border border-[#333333] p-4 flex flex-col justify-between space-y-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-[#FBBF24] flex items-center gap-1.5">
              <Award size={15} />
              Your Weapon
            </span>
            <ProvenanceBadge label="Top Repertoire" />
          </div>
          {weapon ? (
            <div className="p-3.5 rounded-[11px] bg-[#131313] border border-[#1A1A1A] space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="px-2 py-0.5 rounded bg-[#242424] border border-[#333333] font-mono text-[10px] uppercase text-white">
                  {weapon.side}
                </span>
                {weapon.eco && (
                  <span className="font-mono text-[11px] text-[#FBBF24]">{weapon.eco}</span>
                )}
              </div>
              <div className="font-display text-sm font-bold text-white leading-snug">
                {weapon.name}
              </div>
              <div className="flex items-center justify-between text-[11px] font-mono text-[#D4D4D4] pt-1">
                <span>{weapon.games} {weapon.games === 1 ? 'game' : 'games'}</span>
                <span className="text-[#10B981]">
                  {weapon.winRate != null ? `${weapon.winRate}% Win` : '—'}
                </span>
                <span>{weapon.avgAccuracy != null ? `${weapon.avgAccuracy}% Acc` : '—'}</span>
              </div>
            </div>
          ) : (
            <div className="p-4 rounded-[11px] bg-[#131313] border border-[#1A1A1A] text-xs text-[#A3A3A3]">
              Analyze more games to identify your top-performing opening.
            </div>
          )}
        </div>
      </div>

      {/* White & Black Opening Tables */}
      <OpeningSideTable title="Your Openings with White" openings={op.whiteOpenings} />
      <OpeningSideTable title="Your Openings with Black" openings={op.blackOpenings} />
    </div>
  );
}
