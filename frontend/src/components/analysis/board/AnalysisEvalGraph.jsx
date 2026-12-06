import { useMemo } from 'react';
import { Classification, CLASSIFICATION_META } from '../../../services/gameAnalysisEngine.js';

export default function AnalysisEvalGraph({
  positions = [],
  currentPly = 0,
  onSelectPly
}) {
  const maxPly = Math.max(1, positions.length - 1);
  const graphWidth = 380;
  const graphHeight = 84;
  const centerY = graphHeight / 2;

  const clampCp = (cp) => Math.max(-1000, Math.min(1000, cp || 0));

  const getGraphY = (pos) => {
    if (pos.mate !== null && pos.mate !== undefined) {
      return pos.mate > 0 ? 4 : graphHeight - 4;
    }
    const cp = clampCp(pos.score);
    // Positive cp (White advantage) is higher (smaller Y), negative is lower (larger Y)
    return centerY - (cp / 1000) * (centerY - 6);
  };

  // Build shaded area path matching Image 2
  const graphAreaPath = useMemo(() => {
    if (!positions.length) return '';
    const points = positions.map((p, i) => {
      const x = (i / maxPly) * graphWidth;
      const y = getGraphY(p);
      return { x, y };
    });
    let d = `M 0,${centerY} `;
    points.forEach((pt) => {
      d += `L ${pt.x.toFixed(1)},${pt.y.toFixed(1)} `;
    });
    d += `L ${graphWidth},${centerY} Z`;
    return d;
  }, [positions, maxPly]);

  const currentCursorX = (Math.max(0, Math.min(currentPly, maxPly)) / maxPly) * graphWidth;

  return (
    <div className="rounded-xl bg-slate-900/90 border border-slate-800 p-2 overflow-hidden">
      <div
        className="w-full h-[84px] relative cursor-pointer"
        onClick={(e) => {
          const rect = e.currentTarget.getBoundingClientRect();
          const clickX = e.clientX - rect.left;
          const targetPly = Math.round((clickX / rect.width) * maxPly);
          onSelectPly(targetPly);
        }}
      >
        <svg viewBox={`0 0 ${graphWidth} ${graphHeight}`} className="w-full h-full block">
          {/* Dark background for Black */}
          <rect x="0" y="0" width={graphWidth} height={graphHeight} fill="#1e293b" />

          {/* Center 0 Line */}
          <line
            x1="0"
            y1={centerY}
            x2={graphWidth}
            y2={centerY}
            stroke="#64748b"
            strokeWidth="1"
            strokeDasharray="2 2"
          />

          {/* Shaded Area for White Advantage */}
          <path d={graphAreaPath} fill="#ffffff" fillOpacity="0.85" />

          {/* Critical Move Colored Dots: show only brilliant, critical, mistakes, and blunders */}
          {positions.map((pos, idx) => {
            const cls = pos.classification;
            const isAllowed =
              cls === Classification.BRILLIANT ||
              cls === Classification.GREAT ||
              cls === Classification.MISTAKE ||
              cls === Classification.BLUNDER ||
              cls === Classification.MISS;
            if (!cls || !isAllowed) return null;
            const x = (idx / maxPly) * graphWidth;
            const y = getGraphY(pos);
            const dotColor =
              CLASSIFICATION_META[cls]?.dotColor ||
              (cls === Classification.MISTAKE ? '#f97316' : '#ef4444');
            return (
              <circle
                key={idx}
                cx={x}
                cy={y}
                r="3.5"
                fill={dotColor}
                stroke="#0f172a"
                strokeWidth="1.2"
                className="cursor-pointer hover:r-5 transition-all"
                onClick={(e) => {
                  e.stopPropagation();
                  onSelectPly(idx);
                }}
              >
                <title>{`Move ${Math.ceil(idx / 2)} (${pos.san}): ${
                  CLASSIFICATION_META[cls]?.label || cls
                }`}</title>
              </circle>
            );
          })}

          {/* Current Ply Cursor Line */}
          <line
            x1={currentCursorX}
            y1="0"
            x2={currentCursorX}
            y2={graphHeight}
            stroke="#f59e0b"
            strokeWidth="2"
          />
        </svg>
      </div>
    </div>
  );
}
