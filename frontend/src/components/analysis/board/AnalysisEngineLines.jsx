import { Cpu, RotateCcw } from 'lucide-react';
import { extractMovesFromLine } from '../../../services/analysisVariation.js';
import { formatEvaluation } from './AnalysisEvalBar.jsx';

export default function AnalysisEngineLines({
  frozenLine = null,
  currentOpeningName = '',
  depth = 16,
  engineVersion = '',
  engineSearching = false,
  currentEvaluation = null,
  variationCursor = 0,
  fen = '',
  onExploreLine,
  onReturnToGame,
  onSetVariationCursor
}) {
  return (
    <div className="rounded-xl bg-slate-900/90 border border-slate-800 p-2.5 space-y-2">
      {frozenLine ? (
        /* Active Frozen Subline Exploration Panel */
        <div className="space-y-2.5">
          <div className="flex items-center justify-between border-b border-slate-800/80 pb-2">
            <div className="flex items-center gap-2">
              <span className="px-2 py-0.5 rounded bg-sky-500/20 text-sky-300 font-bold font-mono text-xs border border-sky-500/30">
                {frozenLine.evalText}
              </span>
              <span className="text-xs font-bold text-slate-200">
                Subline Exploration
              </span>
            </div>
            <button
              type="button"
              onClick={onReturnToGame}
              className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/40 text-amber-300 hover:text-amber-200 text-xs font-bold transition-all cursor-pointer shadow-sm"
              title="Return to original game"
            >
              <RotateCcw size={12} />
              <span>Return to Game</span>
            </button>
          </div>

          <div className="space-y-1.5">
            <div className="text-[10px] text-slate-400 font-medium flex items-center justify-between">
              <span>Steppable line moves:</span>
              <span className="text-sky-400 font-mono">
                {variationCursor <= frozenLine.rootPly
                  ? 'At root position'
                  : `Move ${variationCursor - frozenLine.rootPly} of ${frozenLine.sanMoves.length}`}
              </span>
            </div>

            <div className="flex flex-wrap gap-1.5 p-2 rounded-lg bg-slate-950 border border-slate-800/90 font-mono text-xs max-h-36 overflow-y-auto">
              <button
                type="button"
                onClick={() => onSetVariationCursor(frozenLine.rootPly)}
                className={`px-2 py-1 rounded text-[11px] transition-all cursor-pointer ${
                  variationCursor === frozenLine.rootPly
                    ? 'bg-amber-400/20 text-amber-300 border border-amber-400/50 font-bold'
                    : 'text-slate-400 hover:bg-slate-800 hover:text-slate-200'
                }`}
                title="Position before line was played"
              >
                Root
              </button>

              {frozenLine.sanMoves.map((m, idx) => {
                const targetCursor = frozenLine.rootPly + idx + 1;
                const isActive = variationCursor === targetCursor;
                return (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => onSetVariationCursor(targetCursor)}
                    className={`px-2 py-1 rounded text-[11px] transition-all cursor-pointer flex items-center gap-1 ${
                      isActive
                        ? 'bg-sky-500/25 text-sky-200 border border-sky-500/60 font-black shadow-sm ring-1 ring-sky-400/40'
                        : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                    }`}
                    title={`Jump to ${m.label}`}
                  >
                    <span>{m.label}</span>
                  </button>
                );
              })}
            </div>
            <p className="text-[10px] text-slate-400 text-center pt-0.5">
              Use keyboard <strong className="text-sky-300">← / →</strong> or navigation buttons to step through this line.
            </p>
          </div>
        </div>
      ) : (
        /* Default Engine Lines */
        <>
          {currentOpeningName && (
            <div className="flex items-center gap-2 px-2.5 py-1.5 rounded-lg bg-amber-500/10 border border-amber-500/30 text-amber-300 text-xs font-semibold">
              <span className="text-sm">📖</span>
              <span className="truncate">{currentOpeningName}</span>
            </div>
          )}

          <div className="flex items-center justify-between text-[11px] text-slate-400 font-mono">
            <span className="flex items-center gap-1.5 text-amber-400 font-bold">
              <Cpu size={13} /> Depth: {depth}
            </span>
            <span className="truncate max-w-[170px]" title={engineVersion || 'Stockfish (Local)'}>
              {engineSearching ? 'Searching...' : (engineVersion || 'Stockfish (Local)')}
            </span>
          </div>

          {currentEvaluation?.lines?.length ? (
            currentEvaluation.lines.slice(0, 3).map((line, idx) => {
              const extracted = extractMovesFromLine(fen, line);
              const displayMoves =
                extracted.san ||
                line.movesText ||
                line.continuationSan?.join(' ') ||
                '...';

              return (
                <div
                  key={idx}
                  onClick={() => onExploreLine(line, extracted, 0)}
                  className="p-2.5 rounded-lg bg-slate-950 border border-slate-800/90 hover:border-sky-500/60 hover:bg-slate-900/80 cursor-pointer transition-all space-y-1.5 text-xs group shadow-sm"
                  title="Click to freeze and explore this line"
                >
                  <div className="flex items-center justify-between gap-1 font-mono">
                    <span className="px-1.5 py-0.5 rounded bg-slate-800 text-sky-300 font-bold text-[11px] border border-slate-700/80">
                      {formatEvaluation(line)}
                    </span>
                    <span className="text-[11px] text-sky-400 group-hover:text-sky-300 flex items-center gap-1 font-sans font-semibold">
                      <span>Explore line</span>
                      <span>→</span>
                    </span>
                  </div>

                  {extracted.sanList.length > 0 ? (
                    <div className="flex flex-wrap gap-1 font-mono text-[11px] leading-tight">
                      {extracted.sanList.map((m, mIdx) => (
                        <span
                          key={mIdx}
                          onClick={(e) => {
                            e.stopPropagation();
                            onExploreLine(line, extracted, mIdx);
                          }}
                          className="px-1.5 py-0.5 rounded bg-slate-900/90 hover:bg-sky-500/30 hover:text-sky-200 text-slate-300 border border-slate-800 hover:border-sky-500/40 transition-colors"
                          title={`Jump to ${m.label}`}
                        >
                          {m.label}
                        </span>
                      ))}
                    </div>
                  ) : (
                    <p className="text-slate-300 font-mono text-[11px] leading-tight break-words">
                      {displayMoves}
                    </p>
                  )}
                </div>
              );
            })
          ) : (
            <div className="text-[11px] text-slate-500 py-2 text-center">
              {engineSearching
                ? 'Stockfish calculating top engine lines...'
                : 'No legal continuation lines.'}
            </div>
          )}
        </>
      )}
    </div>
  );
}
