import { useState } from 'react';
import { Clock, Download } from 'lucide-react';

function ProvenanceBadge({ label }) {
  return (
    <span className="px-2 py-0.5 rounded-md bg-[#131313] border border-[#1A1A1A] text-[10px] font-mono text-[#A3A3A3] shrink-0">
      {label}
    </span>
  );
}

function ThinkTimeCurveChart({ thinkTimeCurve = [] }) {
  const [hoveredIdx, setHoveredIdx] = useState(null);

  if (!Array.isArray(thinkTimeCurve) || thinkTimeCurve.length < 2) {
    return (
      <div className="p-4 rounded-[11px] bg-[#131313] border border-[#1A1A1A] text-xs text-[#A3A3A3]">
        At least 2 clocked moves are needed to plot a move-by-move think-time curve.
      </div>
    );
  }

  const W = 520;
  const H = 180;
  const padL = 40;
  const padR = 16;
  const padT = 18;
  const padB = 26;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;

  const maxSec = Math.max(10, Math.ceil(Math.max(...thinkTimeCurve.map((p) => p.avgSeconds), 5) / 5) * 5);
  const coords = thinkTimeCurve.map((pt, i) => {
    const x = padL + (thinkTimeCurve.length === 1 ? plotW / 2 : (i / (thinkTimeCurve.length - 1)) * plotW);
    const y = padT + plotH - (pt.avgSeconds / maxSec) * plotH;
    return { x, y, pt };
  });

  const linePath = coords.map((c, i) => `${i === 0 ? 'M' : 'L'} ${c.x.toFixed(1)} ${c.y.toFixed(1)}`).join(' ');
  const areaPath = `${linePath} L ${coords[coords.length - 1].x.toFixed(1)} ${padT + plotH} L ${coords[0].x.toFixed(1)} ${padT + plotH} Z`;
  const hovered = hoveredIdx != null ? coords[hoveredIdx] : null;

  return (
    <div className="relative p-3 rounded-[11px] bg-[#131313] border border-[#1A1A1A] shadow-[0_2px_3px_0_#0000008C_inset,0_1px_0_0_#FFFFFF0B]">
      {hovered && (
        <div className="absolute top-2 right-2 px-2 py-1 rounded bg-[#242424] border border-[#333333] text-[10px] font-mono text-white z-10 pointer-events-none">
          Move {hovered.pt.moveNumber}: {hovered.pt.avgSeconds}s avg
        </div>
      )}
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-44 overflow-visible" role="img" aria-label="Move-by-Move Think-Time Curve">
        <defs>
          <linearGradient id="clockCurveGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#FBBF24" stopOpacity="0.32" />
            <stop offset="100%" stopColor="#FBBF24" stopOpacity="0.02" />
          </linearGradient>
        </defs>
        {[0, 0.5, 1].map((frac) => {
          const y = padT + plotH * (1 - frac);
          const val = Math.round(maxSec * frac);
          return (
            <g key={frac}>
              <line x1={padL} x2={W - padR} y1={y} y2={y} stroke="#242424" strokeDasharray="3 3" />
              <text x={padL - 6} y={y + 3} textAnchor="end" fill="#737373" fontSize="9" fontFamily="monospace">
                {val}s
              </text>
            </g>
          );
        })}
        <path d={areaPath} fill="url(#clockCurveGrad)" />
        <path d={linePath} fill="none" stroke="#FBBF24" strokeWidth="2.2" strokeLinejoin="round" strokeLinecap="round" />
        {coords.map((c, i) => (
          <g key={c.pt.moveNumber}>
            <circle
              cx={c.x}
              cy={c.y}
              r={hoveredIdx === i ? 4.8 : 2.8}
              fill="#FBBF24"
              stroke="#131313"
              strokeWidth="1.2"
              className="cursor-pointer"
              onMouseEnter={() => setHoveredIdx(i)}
              onMouseLeave={() => setHoveredIdx(null)}
            />
            {(i === 0 || i === coords.length - 1 || c.pt.moveNumber % 5 === 0) && (
              <text x={c.x} y={H - 6} textAnchor="middle" fill="#737373" fontSize="9" fontFamily="monospace">
                {c.pt.moveNumber}
              </text>
            )}
          </g>
        ))}
      </svg>
    </div>
  );
}

export default function InsightsClockTab({ descriptive, onOpenImport }) {
  const clock = descriptive?.analytics?.clock || {};

  if (!clock.hasClockData) {
    return (
      <div
        data-testid="insights-clock-empty"
        className="rounded-2xl bg-[#242424] border border-[#333333] p-6 sm:p-8 text-center space-y-3"
      >
        <div className="w-11 h-11 rounded-2xl bg-[#FBBF24]/15 border border-[#FBBF24]/40 flex items-center justify-center text-[#FBBF24] mx-auto">
          <Clock size={20} />
        </div>
        <h2 className="font-display text-base font-bold text-white">No Clock Timestamps Available Yet</h2>
        <p className="text-xs text-[#D4D4D4] max-w-md mx-auto leading-relaxed">
          Clock analytics require PGNs containing <code className="font-mono text-[#FBBF24]">[%clk ...]</code> timestamps.
          Import your recent games from Chess.com or Lichess to track phase think-time and time-trouble blunders.
        </p>
        {onOpenImport && (
          <div className="pt-1">
            <button
              type="button"
              onClick={onOpenImport}
              data-testid="clock-import-games-btn"
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-[12px] bg-[#FBBF24] text-[#17110A] border border-[#FBBF24] font-semibold text-xs hover:brightness-105 cursor-pointer"
            >
              <Download size={14} />
              <span>Import Games with Clocks</span>
            </button>
          </div>
        )}
      </div>
    );
  }

  const phaseSec = clock.avgSecondsByPhase || {};

  return (
    <div data-testid="insights-tab-clock" className="space-y-4">
      {/* Top KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="rounded-2xl bg-[#242424] border border-[#333333] p-4 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-[#D4D4D4]">Avg Opening Time / Move</span>
            <ProvenanceBadge label={`${clock.gamesWithClockCount} clocked games`} />
          </div>
          <div className="text-2xl font-mono font-bold text-[#FBBF24]">
            {clock.avgOpeningSecondsPerMove != null ? `${clock.avgOpeningSecondsPerMove}s` : '—'}
          </div>
        </div>

        <div className="rounded-2xl bg-[#242424] border border-[#333333] p-4 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-[#D4D4D4]">Time-Trouble Moves</span>
            <ProvenanceBadge label="[%clk] Parsed" />
          </div>
          <div className="text-2xl font-mono font-bold text-white">
            {clock.timeTroubleMovesCount ?? 0}
          </div>
          <div className="text-[11px] font-mono text-[#A3A3A3]">
            Moves played under time pressure
          </div>
        </div>

        <div className="rounded-2xl bg-[#242424] border border-[#333333] p-4 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-[#D4D4D4]">Time-Trouble Blunder Rate</span>
            <ProvenanceBadge label="Stockfish + [%clk]" />
          </div>
          <div className="text-2xl font-mono font-bold text-rose-400">
            {clock.timeTroubleBlunderPct != null ? `${clock.timeTroubleBlunderPct}%` : '0%'}
          </div>
          <div className="text-[11px] font-mono text-[#A3A3A3]">
            {clock.timeTroubleBlundersCount ?? 0} blunders in time trouble
          </div>
        </div>
      </div>

      {/* Clock Used By Phase */}
      <div className="rounded-2xl bg-[#242424] border border-[#333333] p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-display text-sm font-bold text-white">Average Think Time by Phase</h2>
          <ProvenanceBadge label="[%clk] + TimeControl" />
        </div>
        <div className="grid grid-cols-3 gap-3">
          {[
            { label: 'Opening', val: phaseSec.opening, color: 'text-[#FBBF24]' },
            { label: 'Middlegame', val: phaseSec.middlegame, color: 'text-sky-400' },
            { label: 'Endgame', val: phaseSec.endgame, color: 'text-[#10B981]' }
          ].map((p) => (
            <div key={p.label} className="p-3 rounded-[11px] bg-[#131313] border border-[#1A1A1A] text-center">
              <div className="text-[10px] font-mono uppercase text-[#A3A3A3]">{p.label}</div>
              <div className={`text-xl font-mono font-bold mt-1 ${p.color}`}>
                {p.val != null ? `${p.val}s` : '—'}
              </div>
              <div className="text-[10px] font-mono text-[#A3A3A3]">per move</div>
            </div>
          ))}
        </div>
      </div>

      {/* Think-Time Curve */}
      <div className="rounded-2xl bg-[#242424] border border-[#333333] p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-display text-sm font-bold text-white">Move-by-Move Think Time (Moves 1–40)</h2>
          <ProvenanceBadge label="[%clk] Curve" />
        </div>
        <ThinkTimeCurveChart thinkTimeCurve={clock.thinkTimeCurve} />
      </div>
    </div>
  );
}
