import { useState } from 'react';
import { Zap } from 'lucide-react';
import InsightsMiniBoard from '../InsightsMiniBoard.jsx';

function ProvenanceBadge({ label }) {
  return (
    <span className="px-2 py-0.5 rounded-md bg-[#131313] border border-[#1A1A1A] text-[10px] font-mono text-[#A3A3A3] shrink-0">
      {label}
    </span>
  );
}

const MOTIF_LABELS = [
  { key: 'pin', label: 'Pins' },
  { key: 'fork', label: 'Forks' },
  { key: 'skewer', label: 'Skewers' },
  { key: 'discoveredAttack', label: 'Discoveries' },
  { key: 'hangingPiece', label: 'Hanging Pieces' },
  { key: 'mateThreat', label: 'Mate Threats' }
];

const PIECE_LABELS = {
  P: 'Pawn',
  N: 'Knight',
  B: 'Bishop',
  R: 'Rook',
  Q: 'Queen'
};

export default function InsightsTacticsTab({
  descriptive,
  recommendations,
  onOpenWoodpeckerPuzzle
}) {
  const [filter, setFilter] = useState('all'); // 'all' | 'found' | 'missed'
  const tactics = descriptive?.analytics?.tactics || {};
  const byMotif = tactics.byMotif || {};
  const hanging = tactics.hangingCaptureByPiece || {};
  const mateConv = tactics.mateConversion || { m1: { found: 0, missed: 0 }, m2: { found: 0, missed: 0 }, m3Plus: { found: 0, missed: 0 } };
  const collection = Array.isArray(tactics.collection) ? tactics.collection : [];

  const filteredCollection = collection.filter((item) => {
    if (filter === 'found') return item.kind === 'found';
    if (filter === 'missed') return item.kind === 'missed';
    return true;
  });

  const foundCount = tactics.foundCount || 0;
  const missedCount = tactics.missedCount || 0;
  const totalTactics = foundCount + missedCount;
  const spotRatePct = tactics.spotRatePct;

  return (
    <div data-testid="insights-tab-tactics" className="space-y-4">
      {/* Top Row: Spot Rate + Motif Breakdown */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="rounded-2xl bg-[#242424] border border-[#333333] p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-display text-sm font-bold text-white">Tactics Found vs. Missed</h2>
            <ProvenanceBadge label="Stockfish + Phase 3B" />
          </div>
          <div className="p-3 rounded-[11px] bg-[#131313] border border-[#1A1A1A] text-center">
            <div className="text-[10px] font-mono uppercase text-[#A3A3A3]">Spot Rate</div>
            <div className="text-2xl font-mono font-bold text-[#10B981] mt-1">
              {spotRatePct != null ? `${spotRatePct}%` : '—'}
            </div>
            <div className="text-[11px] font-mono text-[#D4D4D4] mt-1">
              {foundCount} found · {missedCount} missed
            </div>
          </div>
          <div className="w-full h-3 rounded-full bg-[#131313] border border-[#1A1A1A] overflow-hidden flex">
            {totalTactics > 0 ? (
              <>
                <div style={{ width: `${Math.round((foundCount / totalTactics) * 100)}%` }} className="bg-[#10B981] h-full" />
                <div style={{ width: `${Math.round((missedCount / totalTactics) * 100)}%` }} className="bg-rose-500 h-full" />
              </>
            ) : (
              <div className="w-full h-full bg-[#262626]" />
            )}
          </div>
        </div>

        <div className="lg:col-span-2 rounded-2xl bg-[#242424] border border-[#333333] p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-display text-sm font-bold text-white">Do You Spot the Motif?</h2>
            <ProvenanceBadge label="Phase 3B Motifs" />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {MOTIF_LABELS.map((m) => {
              const stat = byMotif[m.key] || { found: 0, missed: 0 };
              const tot = stat.found + stat.missed;
              const pct = tot > 0 ? Math.round((stat.found / tot) * 100) : 0;
              return (
                <div key={m.key} className="p-2.5 rounded-[11px] bg-[#131313] border border-[#1A1A1A] space-y-1.5">
                  <div className="flex justify-between text-xs">
                    <span className="text-white font-medium">{m.label}</span>
                    <span className="font-mono text-[#A3A3A3]">
                      {stat.found}/{tot} {tot > 0 ? `(${pct}%)` : ''}
                    </span>
                  </div>
                  <div className="w-full h-2 rounded-full bg-[#242424] overflow-hidden flex">
                    {tot > 0 && (
                      <>
                        <div style={{ width: `${pct}%` }} className="bg-[#10B981] h-full" />
                        <div style={{ width: `${100 - pct}%` }} className="bg-rose-500/70 h-full" />
                      </>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Hanging Piece Capture Rate + Mate-Depth Conversion */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="rounded-2xl bg-[#242424] border border-[#333333] p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-display text-sm font-bold text-white">Hanging-Piece Capture Rate</h2>
            <ProvenanceBadge label="Stockfish + Phase 3B" />
          </div>
          <div className="grid grid-cols-5 gap-2">
            {Object.keys(PIECE_LABELS).map((pk) => {
              const st = hanging[pk] || { captured: 0, missed: 0 };
              const tot = st.captured + st.missed;
              const pct = tot > 0 ? Math.round((st.captured / tot) * 100) : null;
              return (
                <div key={pk} className="p-2.5 rounded-[11px] bg-[#131313] border border-[#1A1A1A] text-center">
                  <div className="text-[10px] font-mono uppercase text-[#A3A3A3]">{PIECE_LABELS[pk]}</div>
                  <div className="text-sm font-mono font-bold text-white mt-1">
                    {pct != null ? `${pct}%` : '—'}
                  </div>
                  <div className="text-[10px] font-mono text-[#A3A3A3]">{st.captured}/{tot}</div>
                </div>
              );
            })}
          </div>
        </div>

        <div className="rounded-2xl bg-[#242424] border border-[#333333] p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-display text-sm font-bold text-white">Mate-Depth Conversion</h2>
            <ProvenanceBadge label="Stockfish Mate Evals" />
          </div>
          <div className="grid grid-cols-3 gap-2.5">
            {[
              { key: 'm1', label: 'Mate in 1' },
              { key: 'm2', label: 'Mate in 2' },
              { key: 'm3Plus', label: 'Mate in 3+' }
            ].map((md) => {
              const st = mateConv[md.key] || { found: 0, missed: 0 };
              const tot = st.found + st.missed;
              const pct = tot > 0 ? Math.round((st.found / tot) * 100) : null;
              return (
                <div key={md.key} className="p-3 rounded-[11px] bg-[#131313] border border-[#1A1A1A] text-center space-y-1">
                  <div className="text-[10px] font-mono uppercase text-[#A3A3A3]">{md.label}</div>
                  <div className="text-lg font-mono font-bold text-[#FBBF24]">
                    {pct != null ? `${pct}%` : '—'}
                  </div>
                  <div className="text-[10px] font-mono text-[#A3A3A3]">{st.found} found · {st.missed} missed</div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Tactics Collection Gallery */}
      <div className="rounded-2xl bg-[#242424] border border-[#333333] p-4 space-y-3">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-2">
            <h2 className="font-display text-sm font-bold text-white">Tactics Collection</h2>
            <ProvenanceBadge label="Phase 3B Arrows" />
          </div>
          <div className="flex items-center gap-1 p-1 rounded-lg bg-[#131313] border border-[#1A1A1A] text-xs">
            {[
              { id: 'all', label: `All (${collection.length})` },
              { id: 'found', label: 'Found' },
              { id: 'missed', label: 'Missed' }
            ].map((btn) => (
              <button
                key={btn.id}
                type="button"
                onClick={() => setFilter(btn.id)}
                className={`px-2.5 py-1 rounded-md text-[11px] font-semibold cursor-pointer ${
                  filter === btn.id ? 'bg-[#242424] text-[#FBBF24] border border-[#FBBF24]/40' : 'text-[#A3A3A3] hover:text-white'
                }`}
              >
                {btn.label}
              </button>
            ))}
          </div>
        </div>

        {filteredCollection.length > 0 ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {filteredCollection.map((card, i) => (
              <InsightsMiniBoard
                key={`${card.gameId || 'tc'}-${card.ply}-${i}`}
                card={card}
                boardWidth={184}
                badgeLabel={card.kind === 'found' ? `Found · ${card.motif}` : `Missed · ${card.motif}`}
                badgeTone={card.kind === 'found' ? 'emerald' : 'rose'}
              />
            ))}
          </div>
        ) : (
          <div className="p-4 rounded-[11px] bg-[#131313] border border-[#1A1A1A] text-xs text-[#A3A3A3]">
            No tactical motif snapshots match this filter yet.
          </div>
        )}
      </div>

      {/* Woodpecker Recommendations */}
      {recommendations?.puzzles?.length > 0 && (
        <div className="rounded-2xl bg-[#242424] border border-[#333333] p-4 space-y-3">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="flex items-center gap-2">
              <Zap size={15} className="text-[#10B981]" />
              <h2 className="font-display text-sm font-bold text-white">Recommended Woodpecker Drills</h2>
            </div>
            <ProvenanceBadge label="Heuristic Woodpecker Match" />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
            {recommendations.puzzles.slice(0, 6).map((puzzle) => (
              <button
                key={puzzle.id}
                type="button"
                onClick={() => onOpenWoodpeckerPuzzle?.(puzzle.id, puzzle.category)}
                className="text-left p-3 rounded-[11px] bg-[#131313] border border-[#1A1A1A] hover:border-[#FBBF24]/50 shadow-[0_2px_3px_0_#0000008C_inset,0_1px_0_0_#FFFFFF0B] transition-colors cursor-pointer space-y-1.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-white truncate">{puzzle.title}</span>
                  {puzzle.rating && (
                    <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-[#242424] border border-[#333333] text-[#10B981] shrink-0">
                      {puzzle.rating}
                    </span>
                  )}
                </div>
                <div className="flex flex-wrap gap-1">
                  {(puzzle.themes || []).slice(0, 3).map((t) => (
                    <span key={t} className="text-[10px] font-mono text-[#A3A3A3]">
                      #{t}
                    </span>
                  ))}
                </div>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
