import { useState } from 'react';
import { AlertTriangle, Lightbulb, ArrowRight, ChevronDown, ChevronUp } from 'lucide-react';
import { MoveClassificationIcon } from './ClassificationBadge.jsx';
import { formatEvaluation } from './AnalysisEvalBar.jsx';

export default function AnalysisCriticalMoments({
  moments = [],
  currentPly = 0,
  isOriginalPosition = true,
  onSelectPly
}) {
  const [expanded, setExpanded] = useState(true);

  if (!Array.isArray(moments) || moments.length === 0) {
    return null;
  }

  return (
    <div className="rounded-2xl bg-[#242424] border border-[#333333] p-2.5 space-y-2">
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        className="w-full flex items-center justify-between px-0.5 pb-1 border-b border-[#333333] cursor-pointer text-left"
        aria-expanded={expanded}
      >
        <span className="flex items-center gap-1.5 text-[11px] font-semibold text-[#FBBF24] uppercase tracking-wider">
          <AlertTriangle size={13} />
          <span>Critical Moments ({moments.length})</span>
        </span>
        <span className="flex items-center gap-1 text-[10px] text-[#A3A3A3]">
          <span>Click to inspect</span>
          {expanded ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
        </span>
      </button>

      {expanded && (
        <div className="space-y-2 max-h-72 overflow-y-auto pr-1 scrollbar-thin">
          {moments.map((moment) => {
            const isActive = isOriginalPosition && currentPly === moment.ply;
            const movePrefix = moment.side === 'white' ? `${moment.moveNumber}.` : `${moment.moveNumber}...`;
            const evalBeforeStr = formatEvaluation({
              whiteCp: moment.evalBefore?.cp ?? 0,
              mate: moment.evalBefore?.mate ?? null
            });
            const evalAfterStr = formatEvaluation({
              whiteCp: moment.evalAfter?.cp ?? 0,
              mate: moment.evalAfter?.mate ?? null
            });

            return (
              <button
                key={moment.ply}
                type="button"
                onClick={() => onSelectPly?.(moment.ply)}
                className={`w-full text-left p-2.5 rounded-[11px] border transition-all cursor-pointer space-y-1.5 ${
                  isActive
                    ? 'bg-[#FBBF24]/10 border-[#FBBF24]/60 ring-1 ring-[#FBBF24]/30'
                    : 'bg-[#131313] border-[#1A1A1A] hover:border-[#333333] shadow-[0_2px_3px_0_#0000008C_inset,0_1px_0_0_#FFFFFF0B]'
                }`}
              >
                {/* Top Row: Move, Best Move, Eval Swing, Classification */}
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <MoveClassificationIcon classification={moment.classification} />
                    <span className="font-mono font-bold text-xs text-white truncate">
                      {movePrefix} {moment.playedSan}
                    </span>
                    {moment.bestSan && moment.bestSan !== moment.playedSan && (
                      <span className="text-[10px] font-mono text-[#10B981] flex items-center gap-0.5 shrink-0">
                        <ArrowRight size={10} />
                        <span>Best: {moment.bestSan}</span>
                      </span>
                    )}
                  </div>
                  <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-[#242424] border border-[#333333] text-[#D4D4D4] shrink-0">
                    {evalBeforeStr} → {evalAfterStr}
                  </span>
                </div>

                {/* Motif Tags */}
                {Array.isArray(moment.motifs) && moment.motifs.length > 0 && (
                  <div className="flex flex-wrap gap-1">
                    {moment.motifs.map((motif) => (
                      <span
                        key={motif}
                        className="px-1.5 py-0.5 rounded bg-[#242424] text-[#D4D4D4] border border-[#333333] text-[10px] font-semibold capitalize"
                      >
                        {motif.replace(/_/g, ' ')}
                      </span>
                    ))}
                  </div>
                )}

                {/* Engine Explanation */}
                <p className="text-[11px] text-[#D4D4D4] leading-snug">
                  <span className="inline-block mr-1 px-1 py-0.2 rounded bg-[#10B981]/15 text-[#10B981] border border-[#10B981]/30 text-[9px] font-bold uppercase align-middle">
                    Engine
                  </span>
                  {moment.explanation}
                </p>

                {/* Heuristic Takeaway Lesson */}
                {moment.lesson && (
                  <p className="text-[11px] text-[#F3DCAE] leading-snug flex items-start gap-1 pt-0.5">
                    <Lightbulb size={12} className="text-[#FBBF24] shrink-0 mt-0.5" />
                    <span>
                      <span className="inline-block mr-1 px-1 py-0.2 rounded bg-[#FBBF24]/15 text-[#FBBF24] border border-[#FBBF24]/30 text-[9px] font-bold uppercase align-middle">
                        Coach Tip
                      </span>
                      {moment.lesson}
                    </span>
                  </p>
                )}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
