import { useState } from 'react';
import { BookOpen, Swords, Flag, ChevronDown, ChevronUp, Info } from 'lucide-react';

export default function AnalysisPhaseBreakdown({
  comprehensive = null,
  acpl = null,
  onSelectPly
}) {
  const [activePhase, setActivePhase] = useState('opening'); // 'opening' | 'middlegame' | 'endgame'
  const [expanded, setExpanded] = useState(false);

  if (!comprehensive) return null;

  const { summary, opening, phases } = comprehensive;
  const middlegame = phases?.middlegame;
  const endgame = phases?.endgame;

  return (
    <div className="rounded-2xl bg-[#242424] border border-[#333333] p-2.5 space-y-2.5 text-xs">
      {/* Summary Verdict Header */}
      <div className="flex items-start justify-between gap-2 pb-1">
        <div className="space-y-1 min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-[11px] font-semibold text-[#D4D4D4] uppercase tracking-wider">
              Phase Breakdown
            </span>
            {acpl && (acpl.white != null || acpl.black != null) && (
              <span className="text-[10px] font-mono text-[#A3A3A3]">
                ACPL: W {acpl.white ?? '—'} / B {acpl.black ?? '—'}
              </span>
            )}
          </div>
          {summary?.verdict && (
            <p className="text-[11px] text-[#A3A3A3] leading-snug">{summary.verdict}</p>
          )}
        </div>
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          className="p-1 text-[#A3A3A3] hover:text-white rounded cursor-pointer shrink-0"
          aria-label={expanded ? 'Collapse phase analysis' : 'Expand phase analysis'}
          aria-expanded={expanded}
        >
          {expanded ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
        </button>
      </div>

      {expanded && (
        <>
          {/* Phase Selector Pills */}
          <div className="grid grid-cols-3 gap-1 p-1 rounded-lg bg-slate-950 border border-slate-800 text-[11px] font-bold">
            <button
              type="button"
              onClick={() => setActivePhase('opening')}
              className={`py-1.5 rounded-md flex items-center justify-center gap-1 transition-all cursor-pointer ${
                activePhase === 'opening'
                  ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <BookOpen size={12} />
              <span>Opening</span>
            </button>
            <button
              type="button"
              onClick={() => setActivePhase('middlegame')}
              className={`py-1.5 rounded-md flex items-center justify-center gap-1 transition-all cursor-pointer ${
                activePhase === 'middlegame'
                  ? 'bg-sky-500/20 text-sky-300 border border-sky-500/40'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Swords size={12} />
              <span>Middle</span>
            </button>
            <button
              type="button"
              onClick={() => setActivePhase('endgame')}
              className={`py-1.5 rounded-md flex items-center justify-center gap-1 transition-all cursor-pointer ${
                activePhase === 'endgame'
                  ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Flag size={12} />
              <span>Endgame</span>
            </button>
          </div>

          {/* 1. OPENING PANEL */}
          {activePhase === 'opening' && opening && (
            <div className="space-y-2 p-2 rounded-lg bg-slate-950/70 border border-slate-800/80">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <div className="font-bold text-amber-300">
                    {opening.eco ? `${opening.eco} · ` : ''}{opening.name || 'Custom / Unclassified Opening'}
                  </div>
                  {opening.variation && (
                    <div className="text-[10px] text-slate-400">{opening.variation}</div>
                  )}
                </div>
                <span className="px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 text-[9px] font-bold uppercase shrink-0">
                  Engine + Book
                </span>
              </div>

              <div className="grid grid-cols-2 gap-2 text-[11px]">
                <div className="p-1.5 rounded bg-slate-900 border border-slate-800">
                  <span className="text-slate-400 block text-[10px]">White Opening Acc</span>
                  <span className="font-mono font-bold text-white">
                    {opening.openingAccuracy?.white != null ? `${opening.openingAccuracy.white}%` : '—'}
                  </span>
                </div>
                <div className="p-1.5 rounded bg-slate-900 border border-slate-800">
                  <span className="text-slate-400 block text-[10px]">Black Opening Acc</span>
                  <span className="font-mono font-bold text-white">
                    {opening.openingAccuracy?.black != null ? `${opening.openingAccuracy.black}%` : '—'}
                  </span>
                </div>
              </div>

              {opening.firstDeviation && (
                <button
                  type="button"
                  onClick={() => onSelectPly?.(opening.firstDeviation.ply)}
                  className="w-full text-left p-2 rounded-lg bg-slate-900/90 hover:bg-slate-800 border border-slate-800 transition-colors cursor-pointer space-y-0.5"
                >
                  <div className="flex items-center justify-between text-[10px] font-bold text-slate-300">
                    <span>
                      First Local-Book Deviation: {opening.firstDeviation.moveNumber}
                      {opening.firstDeviation.side === 'white' ? '.' : '...'} {opening.firstDeviation.san}
                    </span>
                    <span className={opening.firstDeviation.isEngineMistake ? 'text-orange-400' : 'text-emerald-400'}>
                      {opening.firstDeviation.isEngineMistake ? 'Mistake' : 'Playable'}
                    </span>
                  </div>
                  <p className="text-[10px] text-slate-400">{opening.firstDeviation.note}</p>
                </button>
              )}

              {opening.exitEvaluation?.verdict && (
                <div className="text-[11px] text-slate-300">
                  <span className="font-semibold text-slate-400">Opening Verdict: </span>
                  {opening.exitEvaluation.verdict}
                </div>
              )}

              <p className="text-[10px] text-slate-500 flex items-start gap-1">
                <Info size={11} className="shrink-0 mt-0.5" />
                <span>{opening.bookCoverageNote}</span>
              </p>
            </div>
          )}

          {/* 2. MIDDLEGAME PANEL */}
          {activePhase === 'middlegame' && (
            <div className="space-y-2 p-2 rounded-lg bg-slate-950/70 border border-slate-800/80">
              {!middlegame?.present ? (
                <p className="text-[11px] text-slate-400 py-2 text-center">
                  No middlegame phase detected (game ended in the opening or transitioned directly to an endgame).
                </p>
              ) : (
                <>
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-sky-300">Middlegame Performance</span>
                    <span className="px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-300 border border-amber-500/30 text-[9px] font-bold uppercase">
                      Engine + Heuristic Snapshot
                    </span>
                  </div>

                  <div className="grid grid-cols-2 gap-2 text-[11px]">
                    <div className="p-1.5 rounded bg-slate-900 border border-slate-800 space-y-0.5">
                      <span className="text-slate-400 block text-[10px]">White ({middlegame.accuracy?.white ?? '—'}%)</span>
                      {middlegame.metrics?.white && (
                        <>
                          <div className="text-[10px] text-slate-300">King: {middlegame.metrics.white.kingSafety}</div>
                          <div className="text-[10px] text-slate-400">
                            Pawns: {middlegame.metrics.white.pawnStructure.isolated} iso / {middlegame.metrics.white.pawnStructure.doubled} dbl
                          </div>
                        </>
                      )}
                    </div>
                    <div className="p-1.5 rounded bg-slate-900 border border-slate-800 space-y-0.5">
                      <span className="text-slate-400 block text-[10px]">Black ({middlegame.accuracy?.black ?? '—'}%)</span>
                      {middlegame.metrics?.black && (
                        <>
                          <div className="text-[10px] text-slate-300">King: {middlegame.metrics.black.kingSafety}</div>
                          <div className="text-[10px] text-slate-400">
                            Pawns: {middlegame.metrics.black.pawnStructure.isolated} iso / {middlegame.metrics.black.pawnStructure.doubled} dbl
                          </div>
                        </>
                      )}
                    </div>
                  </div>

                  {middlegame.openFiles?.length > 0 && (
                    <div className="text-[11px] text-slate-300">
                      <span className="text-slate-400 font-semibold">Open Files: </span>
                      <span className="font-mono text-sky-300">{middlegame.openFiles.join(', ')}</span>
                    </div>
                  )}

                  {(middlegame.keyPlans?.white?.length > 0 || middlegame.keyPlans?.black?.length > 0) && (
                    <div className="space-y-1 text-[10px] text-slate-300">
                      <div className="font-semibold text-slate-400 uppercase">Heuristic Strategic Focus</div>
                      {[...(middlegame.keyPlans.white || []).slice(0, 2), ...(middlegame.keyPlans.black || []).slice(0, 1)].map((plan, idx) => (
                        <div key={idx} className="text-slate-300">• {plan}</div>
                      ))}
                    </div>
                  )}

                  <p className="text-[10px] text-slate-500 flex items-start gap-1">
                    <Info size={11} className="shrink-0 mt-0.5" />
                    <span>Positional metrics are heuristic board-geometry snapshots, not deep Stockfish searches.</span>
                  </p>
                </>
              )}
            </div>
          )}

          {/* 3. ENDGAME PANEL */}
          {activePhase === 'endgame' && (
            <div className="space-y-2 p-2 rounded-lg bg-slate-950/70 border border-slate-800/80">
              {!endgame?.present ? (
                <p className="text-[11px] text-slate-400 py-2 text-center">
                  Game concluded before reaching an endgame.
                </p>
              ) : (
                <>
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-emerald-300">{endgame.endgameType || 'Endgame'}</span>
                    <span className="px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-300 border border-amber-500/30 text-[9px] font-bold uppercase">
                      Engine + Heuristic Snapshot
                    </span>
                  </div>

                  <div className="grid grid-cols-2 gap-2 text-[11px]">
                    <div className="p-1.5 rounded bg-slate-900 border border-slate-800 space-y-0.5">
                      <span className="text-slate-400 block text-[10px]">White ({endgame.accuracy?.white ?? '—'}%)</span>
                      {endgame.metrics?.white && (
                        <>
                          <div className="text-[10px] text-slate-300">King: {endgame.metrics.white.kingActivity}</div>
                          <div className="text-[10px] text-slate-400">Passed Pawns: {endgame.metrics.white.passedPawns}</div>
                        </>
                      )}
                    </div>
                    <div className="p-1.5 rounded bg-slate-900 border border-slate-800 space-y-0.5">
                      <span className="text-slate-400 block text-[10px]">Black ({endgame.accuracy?.black ?? '—'}%)</span>
                      {endgame.metrics?.black && (
                        <>
                          <div className="text-[10px] text-slate-300">King: {endgame.metrics.black.kingActivity}</div>
                          <div className="text-[10px] text-slate-400">Passed Pawns: {endgame.metrics.black.passedPawns}</div>
                        </>
                      )}
                    </div>
                  </div>

                  {endgame.conversionMistakes?.length > 0 && (
                    <div className="space-y-1">
                      <span className="text-[10px] font-bold text-orange-400 uppercase">Conversion Mistakes</span>
                      {endgame.conversionMistakes.map((err) => (
                        <button
                          key={err.ply}
                          type="button"
                          onClick={() => onSelectPly?.(err.ply)}
                          className="w-full text-left px-2 py-1 rounded bg-slate-900 hover:bg-slate-800 border border-slate-800 text-[10px] text-slate-300 flex justify-between cursor-pointer"
                        >
                          <span>
                            {err.moveNumber}{err.side === 'white' ? '.' : '...'} {err.san}
                            {err.bestSan ? ` (Best: ${err.bestSan})` : ''}
                          </span>
                          <span className="text-orange-400 font-mono">Inspect →</span>
                        </button>
                      ))}
                    </div>
                  )}
                </>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}
