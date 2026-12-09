import { useCallback, useEffect, useState } from 'react';
import {
  Brain,
  RefreshCw,
  AlertCircle,
  ArrowRight,
  Download,
  FileDown
} from 'lucide-react';
import {
  fetchWeaknessProfile,
  recomputeWeaknessProfile
} from '../../services/analysisRepository.js';
import { downloadInsightsPdf } from '../../services/insightsPdfExport.js';
import BatchImportModal from './BatchImportModal.jsx';
import InsightsOverviewTab from './insights/InsightsOverviewTab.jsx';
import InsightsBlundersTab from './insights/InsightsBlundersTab.jsx';
import InsightsTacticsTab from './insights/InsightsTacticsTab.jsx';
import InsightsConversionTab from './insights/InsightsConversionTab.jsx';
import InsightsClockTab from './insights/InsightsClockTab.jsx';
import InsightsOpeningsTab from './insights/InsightsOpeningsTab.jsx';
import { puzzleCatalog } from '../../data/puzzleCatalog.js';

const INSIGHTS_TABS = [
  { id: 'overview', label: 'Overview' },
  { id: 'blunders', label: 'Blunders' },
  { id: 'tactics', label: 'Tactics' },
  { id: 'conversion', label: 'Conversion' },
  { id: 'clock', label: 'Clock' },
  { id: 'openings', label: 'Openings' }
];

const SAVED_USERNAMES_KEY = 'chess_weakness_usernames_v1';

function readSavedUsernames(fallbackUsername = '') {
  try {
    const raw = localStorage.getItem(SAVED_USERNAMES_KEY);
    if (raw && raw.trim()) return raw.trim();
  } catch {
    // Ignore storage errors
  }
  return String(fallbackUsername || '').trim();
}

function writeSavedUsernames(value) {
  try {
    localStorage.setItem(SAVED_USERNAMES_KEY, String(value || '').trim());
  } catch {
    // Ignore storage errors
  }
}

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
  const Icon = dir === 'improving' ? TrendingUp : dir === 'worsening' ? TrendingDown : Minus;
  const tone = dir === 'improving'
    ? 'text-[#10B981] border-[#10B981]/30 bg-[#10B981]/10'
    : dir === 'worsening'
    ? 'text-red-400 border-red-500/30 bg-red-500/10'
    : 'text-[#D4D4D4] border-[#333333] bg-[#131313]';

  return (
    <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-[11px] bg-[#131313] border border-[#1A1A1A] shadow-[0_2px_3px_0_#0000008C_inset,0_1px_0_0_#FFFFFF0B]">
      <span className="text-xs text-[#D4D4D4]">{label}</span>
      <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[11px] font-mono font-semibold capitalize ${tone}`}>
        <Icon size={12} />
        <span>{dir}</span>
        <span className="text-[10px] opacity-80">({trend.slope >= 0 ? '+' : ''}{trend.slope})</span>
      </span>
    </div>
  );
}

/* ================= 1. PHASE ACCURACY SVG BAR CHART ================= */
function PhaseAccuracyChart({ phaseAccuracies }) {
  const [hovered, setHovered] = useState(null);
  const items = [
    { key: 'opening', label: 'Opening', value: phaseAccuracies?.opening, color: '#FBBF24' },
    { key: 'middlegame', label: 'Middlegame', value: phaseAccuracies?.middlegame, color: '#38BDF8' },
    { key: 'endgame', label: 'Endgame', value: phaseAccuracies?.endgame, color: '#10B981' }
  ];

  const chartH = 115;
  const baseY = 135;

  return (
    <div data-testid="chart-phase-accuracy" className="relative p-3 rounded-[11px] bg-[#131313] border border-[#1A1A1A] shadow-[0_2px_3px_0_#0000008C_inset,0_1px_0_0_#FFFFFF0B]">
      {hovered && (
        <div className="absolute top-2 right-2 px-2 py-1 rounded bg-[#242424] border border-[#333333] text-[10px] font-mono text-white z-10 pointer-events-none">
          {hovered.label}: {hovered.value != null ? `${Math.round(hovered.value * 10) / 10}%` : 'No endgame reached'}
        </div>
      )}
      <svg viewBox="0 0 360 165" className="w-full h-40 overflow-visible" role="img" aria-label="Phase Accuracy Bar Chart">
        {[0, 25, 50, 75, 100].map((tick) => {
          const y = baseY - (tick / 100) * chartH;
          return (
            <g key={tick}>
              <line x1="36" y1={y} x2="344" y2={y} stroke="#262626" strokeDasharray="3 3" strokeWidth="1" />
              <text x="28" y={y + 3} textAnchor="end" fill="#737373" fontSize="9" fontFamily="Spline Mono, monospace">
                {tick}%
              </text>
            </g>
          );
        })}

        {items.map((item, idx) => {
          const val = item.value != null ? Math.max(0, Math.min(100, item.value)) : 0;
          const barH = (val / 100) * chartH;
          const x = 68 + idx * 96;
          const y = baseY - barH;
          const isHovered = hovered?.key === item.key;

          return (
            <g
              key={item.key}
              className="cursor-pointer"
              onMouseEnter={() => setHovered(item)}
              onMouseLeave={() => setHovered(null)}
            >
              <rect x={x} y={baseY - chartH} width="52" height={chartH} rx="6" fill="#1C1C1C" />
              {item.value != null && (
                <rect
                  x={x}
                  y={y}
                  width="52"
                  height={Math.max(2, barH)}
                  rx="6"
                  fill={item.color}
                  opacity={isHovered ? 1 : 0.88}
                />
              )}
              <text x={x + 26} y={y - 6} textAnchor="middle" fill="#FFFFFF" fontSize="10" fontWeight="600" fontFamily="Spline Mono, monospace">
                {item.value != null ? `${Math.round(item.value * 10) / 10}%` : '—'}
              </text>
              <text x={x + 26} y={baseY + 16} textAnchor="middle" fill="#A3A3A3" fontSize="10" fontFamily="Onest, sans-serif">
                {item.label}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}

/* ================= 2. PERFORMANCE TREND SVG LINE/AREA CHART ================= */
function PerformanceTrendChart({ trendSeries = [] }) {
  const [metric, setMetric] = useState('accuracy'); // 'accuracy' | 'blunderRate'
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
  const padL = 38;
  const padR = 16;
  const padT = 18;
  const padB = 26;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;

  const isAcc = metric === 'accuracy';
  const values = trendSeries.map((pt) => (isAcc ? pt.overallAccuracy : pt.blunderRate));
  const maxVal = isAcc ? 100 : Math.max(20, Math.ceil(Math.max(...values, 10) / 10) * 10);
  const minVal = isAcc ? Math.max(0, Math.floor((Math.min(...values, 60) - 10) / 10) * 10) : 0;
  const span = Math.max(10, maxVal - minVal);

  const coords = trendSeries.map((pt, i) => {
    const x = padL + (trendSeries.length === 1 ? plotW / 2 : (i / (trendSeries.length - 1)) * plotW);
    const val = isAcc ? pt.overallAccuracy : pt.blunderRate;
    const y = padT + plotH - ((val - minVal) / span) * plotH;
    return { x, y, val, pt };
  });

  const linePath = coords.map((c, i) => `${i === 0 ? 'M' : 'L'} ${c.x.toFixed(1)} ${c.y.toFixed(1)}`).join(' ');
  const areaPath = `${linePath} L ${coords[coords.length - 1].x.toFixed(1)} ${padT + plotH} L ${coords[0].x.toFixed(1)} ${padT + plotH} Z`;
  const strokeColor = isAcc ? '#10B981' : '#FBBF24';
  const hovered = hoveredIdx != null ? coords[hoveredIdx] : null;

  return (
    <div data-testid="chart-performance-trend" className="space-y-2">
      <div className="flex items-center justify-end gap-1">
        <button
          type="button"
          onClick={() => setMetric('accuracy')}
          className={`px-2 py-1 rounded-md text-[10px] font-semibold cursor-pointer border ${
            isAcc ? 'bg-[#10B981]/15 text-[#10B981] border-[#10B981]/40' : 'bg-[#131313] text-[#A3A3A3] border-[#1A1A1A]'
          }`}
        >
          Accuracy %
        </button>
        <button
          type="button"
          onClick={() => setMetric('blunderRate')}
          className={`px-2 py-1 rounded-md text-[10px] font-semibold cursor-pointer border ${
            !isAcc ? 'bg-[#FBBF24]/15 text-[#FBBF24] border-[#FBBF24]/40' : 'bg-[#131313] text-[#A3A3A3] border-[#1A1A1A]'
          }`}
        >
          Blunder Rate %
        </button>
      </div>

      <div className="relative p-3 rounded-[11px] bg-[#131313] border border-[#1A1A1A] shadow-[0_2px_3px_0_#0000008C_inset,0_1px_0_0_#FFFFFF0B]">
        {hovered && (
          <div className="absolute top-2 right-2 px-2 py-1 rounded bg-[#242424] border border-[#333333] text-[10px] font-mono text-white z-10 pointer-events-none">
            Game {hovered.pt.index} ({hovered.pt.playerSide}): {hovered.val}%
          </div>
        )}
        <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-40 overflow-visible" role="img" aria-label="Performance Trend Chart">
          <defs>
            <linearGradient id="trendAreaGrad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={strokeColor} stopOpacity="0.32" />
              <stop offset="100%" stopColor={strokeColor} stopOpacity="0.02" />
            </linearGradient>
          </defs>

          {[0, 0.5, 1].map((frac) => {
            const val = Math.round(minVal + frac * span);
            const y = padT + plotH - frac * plotH;
            return (
              <g key={frac}>
                <line x1={padL} y1={y} x2={W - padR} y2={y} stroke="#262626" strokeDasharray="3 3" strokeWidth="1" />
                <text x={padL - 6} y={y + 3} textAnchor="end" fill="#737373" fontSize="9" fontFamily="Spline Mono, monospace">
                  {val}%
                </text>
              </g>
            );
          })}

          <path d={areaPath} fill="url(#trendAreaGrad)" />
          <path d={linePath} fill="none" stroke={strokeColor} strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />

          {coords.map((c, i) => (
            <g
              key={c.pt.gameId || i}
              className="cursor-pointer"
              onMouseEnter={() => setHoveredIdx(i)}
              onMouseLeave={() => setHoveredIdx(null)}
            >
              <circle cx={c.x} cy={c.y} r="10" fill="transparent" />
              <circle
                cx={c.x}
                cy={c.y}
                r={hoveredIdx === i ? '5' : '3.5'}
                fill={strokeColor}
                stroke="#131313"
                strokeWidth="1.5"
              />
              <text x={c.x} y={H - 6} textAnchor="middle" fill="#737373" fontSize="9" fontFamily="Spline Mono, monospace">
                G{c.pt.index}
              </text>
            </g>
          ))}
        </svg>
      </div>
    </div>
  );
}

/* ================= 3. TOP RECURRING MOTIFS HORIZONTAL SVG BAR CHART ================= */
function MotifsBarChart({ topMotifs = [] }) {
  const [hovered, setHovered] = useState(null);

  if (!Array.isArray(topMotifs) || topMotifs.length === 0) {
    return (
      <p className="text-xs text-[#A3A3A3] p-3 rounded-[11px] bg-[#131313] border border-[#1A1A1A]">
        No recurring tactical motif tags recorded yet.
      </p>
    );
  }

  const items = topMotifs.slice(0, 6);
  const maxCount = Math.max(1, ...items.map((m) => m.count));
  const rowH = 26;
  const svgH = items.length * rowH + 10;

  return (
    <div data-testid="chart-motifs" className="relative p-3 rounded-[11px] bg-[#131313] border border-[#1A1A1A] shadow-[0_2px_3px_0_#0000008C_inset,0_1px_0_0_#FFFFFF0B]">
      {hovered && (
        <div className="absolute top-2 right-2 px-2 py-1 rounded bg-[#242424] border border-[#333333] text-[10px] font-mono text-white z-10 pointer-events-none capitalize">
          {hovered.motif.replace(/_/g, ' ')}: {hovered.count} occurrence(s)
        </div>
      )}
      <svg viewBox={`0 0 360 ${svgH}`} className="w-full overflow-visible" style={{ height: Math.max(90, items.length * 28) }} role="img" aria-label="Top Recurring Motifs Chart">
        {items.map((m, idx) => {
          const y = 6 + idx * rowH;
          const label = m.motif.replace(/_/g, ' ');
          const barW = Math.max(8, (m.count / maxCount) * 195);
          const isHovered = hovered?.motif === m.motif;
          return (
            <g
              key={m.motif}
              className="cursor-pointer"
              onMouseEnter={() => setHovered(m)}
              onMouseLeave={() => setHovered(null)}
            >
              <text x="4" y={y + 13} fill="#D4D4D4" fontSize="10" fontFamily="Onest, sans-serif" className="capitalize">
                {label.length > 18 ? `${label.slice(0, 17)}…` : label}
              </text>
              <rect x="122" y={y + 3} width="195" height="14" rx="4" fill="#1C1C1C" />
              <rect x="122" y={y + 3} width={barW} height="14" rx="4" fill="#FBBF24" opacity={isHovered ? 1 : 0.85} />
              <text x="326" y={y + 13} fill="#FBBF24" fontSize="10" fontWeight="600" fontFamily="Spline Mono, monospace">
                ×{m.count}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}

/* ================= 4. WHITE & BLACK OPENING WIN RATE BREAKDOWN ================= */
function OpeningWinRateSection({ openingBreakdownBySide, openingBreakdown = [] }) {
  const [selectedSide, setSelectedSide] = useState('white');
  const [hoveredKey, setHoveredKey] = useState(null);

  const sideList = openingBreakdownBySide?.[selectedSide] || [];
  const hasSideData = Boolean(openingBreakdownBySide && (openingBreakdownBySide.white?.length || openingBreakdownBySide.black?.length));
  const fallbackList = !hasSideData ? openingBreakdown : [];

  return (
    <div data-testid="chart-opening-winrate" className="rounded-2xl bg-[#242424] border border-[#333333] p-4 space-y-3">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-2">
          <BookOpen size={15} className="text-[#FBBF24]" />
          <h2 className="font-display text-sm font-bold text-white">Opening Performance & Win Rate</h2>
        </div>
        <div className="flex items-center gap-2">
          <div className="flex p-0.5 rounded-lg bg-[#131313] border border-[#1A1A1A] text-[11px] font-semibold">
            <button
              type="button"
              onClick={() => setSelectedSide('white')}
              className={`px-2.5 py-1 rounded-md cursor-pointer transition-colors ${
                selectedSide === 'white' ? 'bg-[#242424] text-[#FBBF24] border border-[#FBBF24]/40' : 'text-[#A3A3A3] hover:text-white'
              }`}
            >
              White ({openingBreakdownBySide?.white?.length || 0})
            </button>
            <button
              type="button"
              onClick={() => setSelectedSide('black')}
              className={`px-2.5 py-1 rounded-md cursor-pointer transition-colors ${
                selectedSide === 'black' ? 'bg-[#242424] text-[#FBBF24] border border-[#FBBF24]/40' : 'text-[#A3A3A3] hover:text-white'
              }`}
            >
              Black ({openingBreakdownBySide?.black?.length || 0})
            </button>
          </div>
          <ProvenanceBadge label="Stockfish + Phase 3B" />
        </div>
      </div>

      {hasSideData ? (
        sideList.length > 0 ? (
          <div className="space-y-2">
            {sideList.slice(0, 6).map((op) => {
              const key = `${selectedSide}-${op.eco}-${op.name}`;
              const totalDecided = Math.max(1, op.decidedGames || 0);
              const winPct = op.decidedGames > 0 ? (op.wins / totalDecided) * 100 : 0;
              const drawPct = op.decidedGames > 0 ? (op.draws / totalDecided) * 100 : 0;
              const lossPct = op.decidedGames > 0 ? (op.losses / totalDecided) * 100 : 0;

              return (
                <div
                  key={key}
                  onMouseEnter={() => setHoveredKey(key)}
                  onMouseLeave={() => setHoveredKey(null)}
                  className="relative p-3 rounded-[11px] bg-[#131313] border border-[#1A1A1A] shadow-[0_2px_3px_0_#0000008C_inset,0_1px_0_0_#FFFFFF0B] space-y-1.5"
                >
                  <div className="flex items-center justify-between gap-2 text-xs flex-wrap">
                    <span className="text-white font-semibold truncate">
                      {op.eco ? <span className="font-mono text-[#FBBF24] mr-1.5">{op.eco}</span> : null}
                      {op.name}
                    </span>
                    <div className="flex items-center gap-2 font-mono text-[11px] shrink-0 flex-wrap">
                      <span className={op.decidedGames > 0 ? 'text-[#10B981]' : 'text-[#A3A3A3]'}>
                        {op.decidedGames > 0 && op.winRate != null
                          ? `Win Rate: ${op.winRate}% (${op.wins}W · ${op.draws}D · ${op.losses}L)`
                          : 'Win Rate: N/A (unfinished)'}
                      </span>
                      <span className="text-[#D4D4D4]">
                        {op.games}g · Opening Acc: {op.avgAccuracy != null ? `${op.avgAccuracy}%` : '—'}
                      </span>
                    </div>
                  </div>

                  {/* W / D / L Split Bar */}
                  <div className="w-full h-2 rounded-full bg-[#242424] overflow-hidden flex">
                    {op.decidedGames > 0 ? (
                      <>
                        {winPct > 0 && <div style={{ width: `${winPct}%` }} className="bg-[#10B981] h-full" title={`Wins: ${op.wins}`} />}
                        {drawPct > 0 && <div style={{ width: `${drawPct}%` }} className="bg-[#525252] h-full" title={`Draws: ${op.draws}`} />}
                        {lossPct > 0 && <div style={{ width: `${lossPct}%` }} className="bg-rose-500 h-full" title={`Losses: ${op.losses}`} />}
                      </>
                    ) : (
                      <div className="w-full h-full bg-[#262626]" />
                    )}
                  </div>

                  <div className="flex items-center justify-between text-[10px] font-mono text-[#A3A3A3]">
                    <span>W: {op.wins} · D: {op.draws} · L: {op.losses}</span>
                    {hoveredKey === key && (
                      <span className="text-white">
                        {op.decidedGames} decided {op.decidedGames === 1 ? 'game' : 'games'}
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <p className="text-xs text-[#A3A3A3] p-3 rounded-[11px] bg-[#131313] border border-[#1A1A1A]">
            No analyzed games played as {selectedSide === 'white' ? 'White' : 'Black'} yet.
          </p>
        )
      ) : fallbackList.length > 0 ? (
        <div className="space-y-1.5">
          {fallbackList.slice(0, 5).map((op) => (
            <div key={`${op.eco}-${op.name}`} className="flex items-center justify-between px-3 py-2 rounded-[11px] bg-[#131313] border border-[#1A1A1A] text-xs">
              <span className="text-[#D4D4D4] truncate">
                {op.eco ? <span className="font-mono text-[#FBBF24] mr-1.5">{op.eco}</span> : null}
                {op.name}
              </span>
              <span className="font-mono text-[11px] text-[#A3A3A3]">
                {op.games}g · {op.avgAccuracy != null ? `${op.avgAccuracy}%` : '—'}
              </span>
            </div>
          ))}
        </div>
      ) : (
        <p className="text-xs text-[#A3A3A3]">No opening data available yet.</p>
      )}
    </div>
  );
}

export default function WeaknessInsightsPanel({
  savedChessComUsername = '',
  onNavigateAnalysis,
  onOpenWoodpeckerPuzzle
}) {
  const [usernameInput, setUsernameInput] = useState(() => readSavedUsernames(savedChessComUsername));
  const [profile, setProfile] = useState(null);
  const [cached, setCached] = useState(false);
  const [loading, setLoading] = useState(true);
  const [recomputing, setRecomputing] = useState(false);
  const [showBatchImport, setShowBatchImport] = useState(false);
  const [activeTab, setActiveTab] = useState('overview');
  const [error, setError] = useState('');

  const parseNames = useCallback((raw) => {
    const list = String(raw || '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, 5);
    return { username: list[0] || '', usernames: list };
  }, []);

  const loadProfile = useCallback(async ({ refresh = false, rawNames = usernameInput } = {}) => {
    setError('');
    if (refresh) setRecomputing(true);
    else setLoading(true);

    try {
      const { username, usernames } = parseNames(rawNames);
      const res = refresh
        ? await recomputeWeaknessProfile({ username, usernames, woodpeckerCourse: puzzleCatalog })
        : await fetchWeaknessProfile({ refresh: false, username, usernames, woodpeckerCourse: puzzleCatalog });
      setProfile(res?.profile || null);
      setCached(Boolean(res?.cached));
    } catch (err) {
      setError(err?.message || 'Failed to compute player insights.');
    } finally {
      setLoading(false);
      setRecomputing(false);
    }
  }, [parseNames, usernameInput]);

  useEffect(() => {
    loadProfile({ refresh: false });
  }, []);

  const handleSaveAndRecompute = (e) => {
    e?.preventDefault();
    writeSavedUsernames(usernameInput);
    loadProfile({ refresh: true, rawNames: usernameInput });
  };

  const status = profile?.status || 'insufficient_data';
  const sampleStats = profile?.sampleStats || { validGamesCount: 0, totalNonBookPlies: 0, skippedAmbiguousGames: 0, duplicateGamesSkipped: 0 };
  const descriptive = profile?.descriptive || null;
  const clustering = profile?.clustering || null;
  const trends = profile?.trends || null;
  const recommendations = profile?.recommendations || null;

  return (
    <div data-testid="weakness-insights-panel" className="max-w-6xl mx-auto space-y-5 text-white">
      {/* Header & Player Username Controls */}
      <div className="rounded-2xl bg-[#242424] border border-[#333333] p-5 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div className="space-y-1 min-w-0">
          <div className="flex items-center gap-2.5 flex-wrap">
            <div className="h-9 w-9 rounded-[12px] bg-[#FBBF24]/15 border border-[#FBBF24]/40 flex items-center justify-center text-[#FBBF24]">
              <Brain size={18} />
            </div>
            <h1 className="font-display text-xl font-bold tracking-tight text-white">
              Insights
            </h1>
            {cached && !loading && (
              <span className="px-2 py-0.5 rounded-md bg-[#131313] border border-[#1A1A1A] text-[10px] font-mono text-[#10B981]">
                Cached Profile
              </span>
            )}
            {sampleStats.duplicateGamesSkipped > 0 && !loading && (
              <span className="px-2 py-0.5 rounded-md bg-[#131313] border border-[#1A1A1A] text-[10px] font-mono text-[#A3A3A3]">
                {sampleStats.duplicateGamesSkipped} duplicate {sampleStats.duplicateGamesSkipped === 1 ? 'analysis' : 'analyses'} collapsed
              </span>
            )}
          </div>
          <p className="text-xs text-[#A3A3A3]">
            Visual performance breakdown, opening win rates, and recurring tactical patterns from your Stockfish + Phase 3B analyses.
          </p>
        </div>

        <form onSubmit={handleSaveAndRecompute} className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 shrink-0">
          <input
            type="text"
            value={usernameInput}
            onChange={(e) => setUsernameInput(e.target.value)}
            placeholder="Your player name(s), comma-separated"
            aria-label="Player usernames"
            className="px-3 py-2 rounded-[11px] bg-[#131313] border border-[#1A1A1A] shadow-[0_2px_3px_0_#0000008C_inset,0_1px_0_0_#FFFFFF0B] text-xs text-white placeholder:text-[#A3A3A3] focus:outline-none focus:border-[#FBBF24]/60 w-full sm:w-52 min-w-0"
          />
          <button
            type="submit"
            disabled={loading || recomputing}
            className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-[12px] bg-[#FBBF24] text-[#17110A] border border-[#FBBF24] font-semibold text-xs hover:brightness-105 disabled:opacity-60 cursor-pointer shrink-0"
          >
            <RefreshCw size={14} className={recomputing ? 'animate-spin' : ''} />
            <span>{recomputing ? 'Recomputing...' : 'Save & Recompute'}</span>
          </button>
          <button
            type="button"
            onClick={() => setShowBatchImport(true)}
            data-testid="insights-import-games-btn"
            className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-[12px] bg-[#131313] hover:bg-[#1C1C1C] border border-[#333333] hover:border-[#FBBF24]/50 text-xs font-semibold text-[#FBBF24] transition-colors cursor-pointer shrink-0"
          >
            <Download size={14} />
            <span>Import Games</span>
          </button>
          <button
            type="button"
            disabled={loading || !profile}
            onClick={() => downloadInsightsPdf({ profile, username: usernameInput })}
            data-testid="insights-download-pdf-btn"
            className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-[12px] bg-[#131313] hover:bg-[#1C1C1C] border border-[#333333] hover:border-[#10B981]/50 text-xs font-semibold text-[#10B981] disabled:opacity-50 transition-colors cursor-pointer shrink-0"
            title="Download full Insights report as PDF"
          >
            <FileDown size={14} />
            <span>Download PDF</span>
          </button>
        </form>
      </div>

      <BatchImportModal
        isOpen={showBatchImport}
        onClose={() => setShowBatchImport(false)}
        defaultUsername={usernameInput.split(',')[0]?.trim() || ''}
        showViewInsightsCta={false}
        onBatchComplete={(res) => {
          if (res?.username) {
            setUsernameInput((prev) => prev || res.username);
          }
          loadProfile({ refresh: false });
        }}
      />

      {/* Real API / Validation Error Banner */}
      {error && (
        <div role="alert" className="rounded-2xl bg-red-500/10 border border-red-500/40 p-4 flex items-start gap-2.5 text-xs text-red-200">
          <AlertCircle size={16} className="text-red-400 shrink-0 mt-0.5" />
          <div>
            <div className="font-semibold text-red-300">Unable to load Insights</div>
            <div className="mt-0.5 text-red-200/80">{error}</div>
          </div>
        </div>
      )}

      {/* Loading State */}
      {loading ? (
        <div className="rounded-2xl bg-[#242424] border border-[#333333] p-8 text-center text-xs text-[#A3A3A3]">
          Computing personalized insights from saved analyses...
        </div>
      ) : (
        <>
          {/* STATE 1: INSUFFICIENT DATA (< 3 unique games) */}
          {status === 'insufficient_data' && (
            <div data-testid="weakness-state-insufficient" className="rounded-2xl bg-[#242424] border border-[#333333] p-6 space-y-4">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <h2 className="font-display text-base font-bold text-white">Not Enough Unique Analyzed Games Yet</h2>
                <ProvenanceBadge label="Sample Gate: < 3 Games" />
              </div>
              <p className="text-xs text-[#D4D4D4] leading-relaxed">
                {profile?.message || 'Analyze at least 3 unique games with your player name matching White or Black to unlock visual insights (and 5+ games / 40+ moves for ML clustering).'}
              </p>
              <div className="space-y-1.5">
                <div className="flex justify-between text-[11px] font-mono text-[#A3A3A3]">
                  <span>Unique Analyzed Games (Matched Side)</span>
                  <span>{sampleStats.validGamesCount} / 3 games</span>
                </div>
                <div className="w-full h-2 rounded-full bg-[#131313] border border-[#1A1A1A] overflow-hidden">
                  <div
                    className="h-full bg-[#FBBF24] transition-all"
                    style={{ width: `${Math.min(100, Math.round((sampleStats.validGamesCount / 3) * 100))}%` }}
                  />
                </div>
                {sampleStats.skippedAmbiguousGames > 0 && (
                  <p className="text-[11px] text-[#F3DCAE]">
                    {sampleStats.skippedAmbiguousGames} analyzed game(s) did not match your player name above and were excluded to avoid opponent noise.
                  </p>
                )}
              </div>
              <div>
                <button
                  type="button"
                  onClick={onNavigateAnalysis}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-[12px] bg-[#FBBF24] text-[#17110A] border border-[#FBBF24] font-semibold text-xs hover:brightness-105 cursor-pointer"
                >
                  <span>Analyze a Game</span>
                  <ArrowRight size={14} />
                </button>
              </div>
            </div>
          )}

          {/* 6-TAB NAVIGATION & DASHBOARD BODY */}
          {descriptive && (
            <div className="space-y-4">
              <div
                role="tablist"
                aria-label="Insights sections"
                data-testid="insights-tab-bar"
                className="flex items-center gap-1.5 p-1.5 rounded-2xl bg-[#242424] border border-[#333333] overflow-x-auto scrollbar-thin"
              >
                {INSIGHTS_TABS.map((tab) => {
                  const isActive = activeTab === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      role="tab"
                      aria-selected={isActive}
                      data-testid={`insights-tab-btn-${tab.id}`}
                      onClick={() => setActiveTab(tab.id)}
                      className={`px-3.5 py-2 rounded-[11px] text-xs font-semibold whitespace-nowrap transition-all cursor-pointer shrink-0 ${
                        isActive
                          ? 'bg-[#131313] text-[#FBBF24] border border-[#FBBF24]/50 shadow'
                          : 'text-[#A3A3A3] hover:text-white border border-transparent'
                      }`}
                    >
                      {tab.label}
                    </button>
                  );
                })}
              </div>

              {activeTab === 'overview' && (
                <InsightsOverviewTab
                  profile={profile}
                  descriptive={descriptive}
                  clustering={clustering}
                  trends={trends}
                  onJumpToTab={setActiveTab}
                />
              )}

              {activeTab === 'blunders' && (
                <InsightsBlundersTab descriptive={descriptive} />
              )}

              {activeTab === 'tactics' && (
                <InsightsTacticsTab
                  descriptive={descriptive}
                  recommendations={recommendations}
                  onOpenWoodpeckerPuzzle={onOpenWoodpeckerPuzzle}
                />
              )}

              {activeTab === 'conversion' && (
                <InsightsConversionTab descriptive={descriptive} />
              )}

              {activeTab === 'clock' && (
                <InsightsClockTab
                  descriptive={descriptive}
                  onOpenImport={() => setShowBatchImport(true)}
                />
              )}

              {activeTab === 'openings' && (
                <InsightsOpeningsTab descriptive={descriptive} />
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}
