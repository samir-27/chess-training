import { useState } from 'react';
import {
  TrendingUp,
  TrendingDown,
  Minus,
  Layers,
  ArrowRight,
  Award,
  Activity
} from 'lucide-react';
import InsightsMiniBoard from '../InsightsMiniBoard.jsx';

function ProvenanceBadge({ label }) {
  return (
    <span className="px-2 py-0.5 rounded-md bg-[#131313] border border-[#1A1A1A] text-[10px] font-mono text-[#A3A3A3] shrink-0">
      {label}
    </span>
  );
}

function TrendBadge({ label, trend }) {
  if (!trend) return null;
  const dir = trend.direction || 'stable';
  const colorClass =
    dir === 'improving'
      ? 'text-[#10B981] border-[#10B981]/30 bg-[#10B981]/10'
      : dir === 'worsening'
        ? 'text-rose-400 border-rose-500/30 bg-rose-500/10'
        : 'text-[#A3A3A3] border-[#333333] bg-[#131313]';
  const Icon = dir === 'improving' ? TrendingUp : dir === 'worsening' ? TrendingDown : Minus;

  return (
    <div className={`flex items-center justify-between gap-2 px-3 py-2 rounded-[11px] border text-xs ${colorClass}`}>
      <span className="font-medium text-white">{label}</span>
      <span className="flex items-center gap-1 font-mono text-[11px]">
        <Icon size={13} />
        <span>{dir}</span>
        {Number.isFinite(trend.slopePerGame) && (
          <span className="opacity-75">
            ({trend.slopePerGame >= 0 ? '+' : ''}{trend.slopePerGame})
          </span>
        )}
      </span>
    </div>
  );
}

function RatingGauge({ rating }) {
  const safe = Number.isFinite(Number(rating)) ? Number(rating) : null;
  const pct = safe != null ? Math.max(0, Math.min(1, (safe - 400) / 2500)) : 0;
  const r = 46;
  const circ = Math.PI * r;
  const dashOffset = circ * (1 - pct);

  return (
    <div className="flex flex-col items-center justify-center py-2">
      <svg viewBox="0 0 120 72" className="w-40 h-24 overflow-visible" role="img" aria-label="Estimated Game Rating Gauge">
        <path
          d="M 14 62 A 46 46 0 0 1 106 62"
          fill="none"
          stroke="#131313"
          strokeWidth="10"
          strokeLinecap="round"
        />
        <path
          d="M 14 62 A 46 46 0 0 1 106 62"
          fill="none"
          stroke="#FBBF24"
          strokeWidth="10"
          strokeLinecap="round"
          strokeDasharray={circ}
          strokeDashoffset={dashOffset}
        />
        <text x="60" y="54" textAnchor="middle" fill="#FFFFFF" fontSize="20" fontWeight="700" fontFamily="monospace">
          {safe ?? '—'}
        </text>
        <text x="60" y="68" textAnchor="middle" fill="#A3A3A3" fontSize="8" fontFamily="monospace">
          EST. GAME ELO
        </text>
      </svg>
    </div>
  );
}

function PerformanceTrendChart({ trendSeries = [] }) {
  const [metric, setMetric] = useState('accuracy'); // 'accuracy' | 'rating' | 'blunderRate'
  const [hoveredIdx, setHoveredIdx] = useState(null);

  if (!Array.isArray(trendSeries) || trendSeries.length < 2) {
    return (
      <div className="p-4 rounded-[11px] bg-[#131313] border border-[#1A1A1A] text-xs text-[#A3A3A3]">
        At least 2 unique games are needed to plot chronological performance trends.
      </div>
    );
  }

  const W = 400;
  const H = 165;
  const padL = 40;
  const padR = 16;
  const padT = 18;
  const padB = 26;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;

  const getVal = (pt) => {
    if (metric === 'rating') return Number(pt.estimatedRating ?? 1500);
    if (metric === 'blunderRate') return Number(pt.blunderRate ?? 0);
    return Number(pt.overallAccuracy ?? 0);
  };

  const values = trendSeries.map(getVal);
  const maxVal = metric === 'accuracy'
    ? 100
    : metric === 'rating'
      ? Math.min(2900, Math.ceil((Math.max(...values, 1200) + 100) / 100) * 100)
      : Math.max(20, Math.ceil(Math.max(...values, 10) / 10) * 10);
  const minVal = metric === 'accuracy'
    ? Math.max(0, Math.floor((Math.min(...values, 60) - 10) / 10) * 10)
    : metric === 'rating'
      ? Math.max(400, Math.floor((Math.min(...values, 1000) - 100) / 100) * 100)
      : 0;
  const span = Math.max(10, maxVal - minVal);

  const coords = trendSeries.map((pt, i) => {
    const x = padL + (trendSeries.length === 1 ? plotW / 2 : (i / (trendSeries.length - 1)) * plotW);
    const val = getVal(pt);
    const y = padT + plotH - ((val - minVal) / span) * plotH;
    return { x, y, val, pt };
  });

  const linePath = coords.map((c, i) => `${i === 0 ? 'M' : 'L'} ${c.x.toFixed(1)} ${c.y.toFixed(1)}`).join(' ');
  const areaPath = `${linePath} L ${coords[coords.length - 1].x.toFixed(1)} ${padT + plotH} L ${coords[0].x.toFixed(1)} ${padT + plotH} Z`;
  const strokeColor = metric === 'blunderRate' ? '#FBBF24' : metric === 'rating' ? '#38BDF8' : '#10B981';
  const hovered = hoveredIdx != null ? coords[hoveredIdx] : null;
  const unit = metric === 'rating' ? '' : '%';

  return (
    <div data-testid="chart-performance-trend" className="space-y-2">
      <div className="flex items-center justify-end gap-1 flex-wrap">
        {[
          { id: 'accuracy', label: 'Accuracy %', active: 'bg-[#10B981]/15 text-[#10B981] border-[#10B981]/40' },
          { id: 'rating', label: 'Est. Rating', active: 'bg-sky-500/15 text-sky-400 border-sky-500/40' },
          { id: 'blunderRate', label: 'Blunder Rate %', active: 'bg-[#FBBF24]/15 text-[#FBBF24] border-[#FBBF24]/40' }
        ].map((btn) => (
          <button
            key={btn.id}
            type="button"
            onClick={() => setMetric(btn.id)}
            className={`px-2 py-1 rounded-md text-[10px] font-semibold cursor-pointer border ${
              metric === btn.id ? btn.active : 'bg-[#131313] text-[#A3A3A3] border-[#1A1A1A]'
            }`}
          >
            {btn.label}
          </button>
        ))}
      </div>

      <div className="relative p-3 rounded-[11px] bg-[#131313] border border-[#1A1A1A] shadow-[0_2px_3px_0_#0000008C_inset,0_1px_0_0_#FFFFFF0B]">
        {hovered && (
          <div className="absolute top-2 right-2 px-2 py-1 rounded bg-[#242424] border border-[#333333] text-[10px] font-mono text-white z-10 pointer-events-none">
            Game {hovered.pt.index} ({hovered.pt.playerSide}): {hovered.val}{unit}
          </div>
        )}
        <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-40 overflow-visible" role="img" aria-label="Performance Trend Chart">
          <defs>
            <linearGradient id="overviewTrendGrad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={strokeColor} stopOpacity="0.32" />
              <stop offset="100%" stopColor={strokeColor} stopOpacity="0.02" />
            </linearGradient>
          </defs>
          {[0, 0.5, 1].map((frac) => {
            const y = padT + plotH * (1 - frac);
            const labelVal = Math.round(minVal + span * frac);
            return (
              <g key={frac}>
                <line x1={padL} x2={W - padR} y1={y} y2={y} stroke="#242424" strokeDasharray="3 3" />
                <text x={padL - 6} y={y + 3} textAnchor="end" fill="#737373" fontSize="9" fontFamily="monospace">
                  {labelVal}{unit}
                </text>
              </g>
            );
          })}
          <path d={areaPath} fill="url(#overviewTrendGrad)" />
          <path d={linePath} fill="none" stroke={strokeColor} strokeWidth="2.4" strokeLinejoin="round" strokeLinecap="round" />
          {coords.map((c, i) => (
            <g key={c.pt.gameId || i}>
              <circle
                cx={c.x}
                cy={c.y}
                r={hoveredIdx === i ? 5 : 3.2}
                fill={strokeColor}
                stroke="#131313"
                strokeWidth="1.5"
                className="cursor-pointer"
                onMouseEnter={() => setHoveredIdx(i)}
                onMouseLeave={() => setHoveredIdx(null)}
              />
              {(i === 0 || i === coords.length - 1 || coords.length <= 8 || i % Math.ceil(coords.length / 6) === 0) && (
                <text x={c.x} y={H - 6} textAnchor="middle" fill="#737373" fontSize="9" fontFamily="monospace">
                  G{c.pt.index}
                </text>
              )}
            </g>
          ))}
        </svg>
      </div>
    </div>
  );
}

function ActivityHeatmap({ activityHeatmap = [] }) {
  if (!Array.isArray(activityHeatmap) || activityHeatmap.length === 0) {
    return (
      <div className="p-3 rounded-[11px] bg-[#131313] border border-[#1A1A1A] text-xs text-[#A3A3A3]">
        No dated game activity recorded yet.
      </div>
    );
  }

  const recentDays = activityHeatmap.slice(-28);
  const maxCount = Math.max(1, ...recentDays.map((d) => d.count));

  return (
    <div className="p-3 rounded-[11px] bg-[#131313] border border-[#1A1A1A] space-y-2">
      <div className="flex flex-wrap gap-1.5">
        {recentDays.map((d) => {
          const intensity = d.count / maxCount;
          const bg = intensity >= 0.75
            ? 'bg-[#10B981] text-[#052E16]'
            : intensity >= 0.4
              ? 'bg-[#10B981]/60 text-white'
              : 'bg-[#10B981]/25 text-[#D4D4D4]';
          return (
            <div
              key={d.date}
              title={`${d.date}: ${d.count} ${d.count === 1 ? 'game' : 'games'}`}
              className={`w-7 h-7 rounded-md border border-[#1F1F1F] flex items-center justify-center font-mono text-[10px] font-semibold ${bg}`}
            >
              {d.count}
            </div>
          );
        })}
      </div>
      <div className="text-[10px] font-mono text-[#A3A3A3]">
        Showing {recentDays.length} active {recentDays.length === 1 ? 'day' : 'days'} (games analyzed per date)
      </div>
    </div>
  );
}

export default function InsightsOverviewTab({
  profile,
  descriptive,
  clustering,
  trends,
  onJumpToTab
}) {
  const status = profile?.status;
  const sampleStats = profile?.sampleStats || {};
  const analytics = descriptive?.analytics || {};
  const overview = analytics.overview || {};
  const wdl = overview.wdl || { wins: 0, draws: 0, losses: 0, decidedGames: 0 };
  const recentForm = Array.isArray(overview.recentForm) ? overview.recentForm : [];
  const cat = overview.categoryEstimates || {};
  const tacticCollection = Array.isArray(analytics.tactics?.collection) ? analytics.tactics.collection : [];

  const categoryRows = [
    { key: 'openings', label: 'Openings', value: cat.openings, color: 'bg-[#FBBF24]' },
    { key: 'blunders', label: 'Blunder Control', value: cat.blunders, color: 'bg-sky-400' },
    { key: 'tactics', label: 'Tactics', value: cat.tactics, color: 'bg-[#10B981]' },
    { key: 'conversion', label: 'Conversion', value: cat.conversion, color: 'bg-purple-400' },
    { key: 'clock', label: 'Clock Management', value: cat.clock, color: 'bg-amber-300' }
  ];

  return (
    <div data-testid="insights-tab-overview" className="space-y-4">
      {/* ML Status Banners */}
      {status === 'descriptive_only' && (
        <div data-testid="weakness-state-descriptive" className="rounded-2xl bg-[#242424] border border-[#333333] p-4 space-y-2">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <span className="text-xs font-semibold text-[#FBBF24]">Preliminary Descriptive Summary (ML Clustering Locked)</span>
            <ProvenanceBadge label={`${sampleStats.validGamesCount} / 5 games · ${sampleStats.totalNonBookPlies} / 40 moves`} />
          </div>
          <p className="text-xs text-[#D4D4D4]">{profile?.message}</p>
        </div>
      )}

      {status === 'weak_separation' && (
        <div data-testid="weakness-state-weak-separation" className="rounded-2xl bg-[#242424] border border-[#333333] p-4 space-y-2">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <span className="text-xs font-semibold text-[#F3DCAE]">No Distinct Weakness Clusters Yet</span>
            <ProvenanceBadge label={`ML K-Means++ · Silhouette ${clustering?.silhouetteScore ?? 0} (< 0.15)`} />
          </div>
          <p className="text-xs text-[#D4D4D4]">{profile?.message}</p>
        </div>
      )}

      {/* Top KPI Row: Est. Rating Gauge + Win Rate + Overall Accuracy + Recent W/D/L Strip */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="rounded-2xl bg-[#242424] border border-[#333333] p-4 flex flex-col justify-between">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-[#D4D4D4] flex items-center gap-1.5">
              <Award size={14} className="text-[#FBBF24]" />
              Avg Game Rating
            </span>
            <ProvenanceBadge label="Heuristic Estimate" />
          </div>
          <RatingGauge rating={overview.averageGameRating ?? descriptive?.averageGameRating} />
        </div>

        <div className="rounded-2xl bg-[#242424] border border-[#333333] p-4 flex flex-col justify-between space-y-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-[#D4D4D4]">Win Rate & Accuracy</span>
            <ProvenanceBadge label="Stockfish + Phase 3B" />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div className="p-2.5 rounded-[11px] bg-[#131313] border border-[#1A1A1A] text-center">
              <div className="text-[10px] font-mono uppercase text-[#A3A3A3]">Win Rate</div>
              <div className="text-lg font-mono font-bold text-[#10B981]">
                {overview.overallWinRate != null ? `${overview.overallWinRate}%` : '—'}
              </div>
              <div className="text-[10px] font-mono text-[#A3A3A3]">
                {wdl.wins}W · {wdl.draws}D · {wdl.losses}L
              </div>
            </div>
            <div className="p-2.5 rounded-[11px] bg-[#131313] border border-[#1A1A1A] text-center">
              <div className="text-[10px] font-mono uppercase text-[#A3A3A3]">Accuracy</div>
              <div className="text-lg font-mono font-bold text-white">
                {descriptive?.overallAccuracy != null ? `${descriptive.overallAccuracy}%` : '—'}
              </div>
              <div className="text-[10px] font-mono text-[#A3A3A3]">
                {sampleStats.validGamesCount || 0} games
              </div>
            </div>
          </div>
        </div>

        <div className="rounded-2xl bg-[#242424] border border-[#333333] p-4 flex flex-col justify-between space-y-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-[#D4D4D4]">Last {recentForm.length} Games</span>
            <ProvenanceBadge label="Chronological" />
          </div>
          <div className="flex flex-wrap gap-1.5">
            {recentForm.map((g, idx) => {
              const badge = g.outcome === 'win' ? 'W' : g.outcome === 'loss' ? 'L' : 'D';
              const cls = g.outcome === 'win'
                ? 'bg-[#10B981]/20 text-[#10B981] border-[#10B981]/40'
                : g.outcome === 'loss'
                  ? 'bg-rose-500/20 text-rose-300 border-rose-500/40'
                  : 'bg-[#131313] text-[#D4D4D4] border-[#333333]';
              return (
                <span
                  key={g.gameId || idx}
                  title={`vs. ${g.opponent} (${g.playerSide}) · ${g.accuracy ?? '—'}%`}
                  className={`w-7 h-7 rounded-lg border font-mono text-xs font-bold flex items-center justify-center ${cls}`}
                >
                  {badge}
                </span>
              );
            })}
          </div>
        </div>
      </div>

      {/* Performance Trend + Category Estimates */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="rounded-2xl bg-[#242424] border border-[#333333] p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-display text-sm font-bold text-white">Performance Trend</h2>
            <ProvenanceBadge label="OLS Trend" />
          </div>
          <PerformanceTrendChart trendSeries={descriptive?.trendSeries} />
          {trends && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <TrendBadge label="Overall Accuracy" trend={trends.overallAccuracy} />
              <TrendBadge label="Blunder Rate" trend={trends.blunderRate} />
            </div>
          )}
        </div>

        <div className="rounded-2xl bg-[#242424] border border-[#333333] p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-display text-sm font-bold text-white">Category Ratings</h2>
            <ProvenanceBadge label="Heuristic Estimate" />
          </div>
          <div className="space-y-2.5">
            {categoryRows.map((row) => (
              <div key={row.key} className="space-y-1">
                <div className="flex justify-between text-xs">
                  <span className="text-[#D4D4D4]">{row.label}</span>
                  <span className="font-mono text-white">
                    {row.value != null ? `${row.value}/100` : 'N/A (no [%clk] data)'}
                  </span>
                </div>
                <div className="w-full h-2 rounded-full bg-[#131313] border border-[#1A1A1A] overflow-hidden">
                  <div
                    className={`h-full ${row.value != null ? row.color : 'bg-[#262626]'}`}
                    style={{ width: `${row.value != null ? row.value : 0}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Activity Heatmap + ML Recurring Weakness Clusters */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="rounded-2xl bg-[#242424] border border-[#333333] p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-display text-sm font-bold text-white flex items-center gap-1.5">
              <Activity size={15} className="text-[#10B981]" />
              Activity Heatmap
            </h2>
            <ProvenanceBadge label="Analyzed Dates" />
          </div>
          <ActivityHeatmap activityHeatmap={overview.activityHeatmap} />
        </div>

        {status === 'full_ml' && clustering?.clusters?.length > 0 ? (
          <div data-testid="weakness-state-full-ml" className="rounded-2xl bg-[#242424] border border-[#333333] p-4 space-y-3">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-2">
                <Layers size={15} className="text-[#FBBF24]" />
                <h2 className="font-display text-sm font-bold text-white">Recurring Weakness Clusters</h2>
              </div>
              <ProvenanceBadge label={`ML K-Means++ · k=${clustering.k} · Silhouette ${clustering.silhouetteScore}`} />
            </div>
            <div className="space-y-2.5">
              {clustering.clusters.map((cluster) => (
                <div
                  key={cluster.clusterId}
                  className="p-3 rounded-[11px] bg-[#131313] border border-[#1A1A1A] space-y-1.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-xs text-white">{cluster.label}</span>
                    <span className="px-2 py-0.5 rounded bg-[#242424] border border-[#333333] font-mono text-[10px] text-[#FBBF24]">
                      {cluster.gameCount}g
                    </span>
                  </div>
                  <p className="text-[11px] text-[#D4D4D4] leading-relaxed">{cluster.summary}</p>
                </div>
              ))}
            </div>
          </div>
        ) : (
          <div className="rounded-2xl bg-[#242424] border border-[#333333] p-4 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-display text-sm font-bold text-white">Phase Accuracy</h2>
              <ProvenanceBadge label="Stockfish + Phase 3B" />
            </div>
            <div className="grid grid-cols-3 gap-2 pt-2">
              {['opening', 'middlegame', 'endgame'].map((ph) => {
                const val = descriptive?.phaseAccuracies?.[ph];
                return (
                  <div key={ph} className="p-3 rounded-[11px] bg-[#131313] border border-[#1A1A1A] text-center">
                    <div className="text-[10px] uppercase font-mono text-[#A3A3A3]">{ph}</div>
                    <div className="text-base font-mono font-bold text-white mt-1">
                      {val != null ? `${Math.round(val * 10) / 10}%` : '—'}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* Tactics Collection Preview */}
      {tacticCollection.length > 0 && (
        <div className="rounded-2xl bg-[#242424] border border-[#333333] p-4 space-y-3">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="flex items-center gap-2">
              <h2 className="font-display text-sm font-bold text-white">Tactics Collection Preview</h2>
              <ProvenanceBadge label="Stockfish + Phase 3B" />
            </div>
            <button
              type="button"
              onClick={() => onJumpToTab?.('tactics')}
              className="inline-flex items-center gap-1 text-xs font-semibold text-[#FBBF24] hover:underline cursor-pointer"
            >
              <span>View All Tactics</span>
              <ArrowRight size={13} />
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {tacticCollection.slice(0, 4).map((card, i) => (
              <InsightsMiniBoard
                key={`${card.gameId || 't'}-${card.ply}-${i}`}
                card={card}
                boardWidth={180}
                badgeLabel={card.kind === 'found' ? `Found · ${card.motif}` : `Missed · ${card.motif}`}
                badgeTone={card.kind === 'found' ? 'emerald' : 'rose'}
              />
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
