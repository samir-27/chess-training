import { useRef, useEffect } from 'react';
import { RotateCcw } from 'lucide-react';
import { MoveClassificationIcon } from './ClassificationBadge.jsx';

export default function AnalysisMoveList({
  positions = [],
  variation,
  originalPrefixLength = 0,
  isOriginalPosition = true,
  moves = [],
  currentPly = 0,
  onSelectPly,
  onSetVariationCursor,
  onReturnToGame
}) {
  const moveListScrollRef = useRef(null);

  // Auto-scroll to active move
  useEffect(() => {
    if (!moveListScrollRef.current) return;
    const activeEl = moveListScrollRef.current.querySelector('[data-active="true"]');
    if (activeEl) {
      activeEl.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }
  }, [variation.cursor, isOriginalPosition]);

  return (
    <div className="rounded-xl bg-slate-900/90 border border-slate-800 p-2.5 space-y-2">
      <div className="flex items-center justify-between text-[11px] font-bold text-slate-400 uppercase tracking-wide">
        <span>Move History</span>
        {variation.moves.length > originalPrefixLength && (
          <button
            type="button"
            onClick={onReturnToGame}
            className="text-amber-400 hover:text-amber-300 text-[10px] flex items-center gap-1 cursor-pointer"
          >
            <RotateCcw size={11} /> Return to game
          </button>
        )}
      </div>

      <div
        ref={moveListScrollRef}
        className="max-h-64 overflow-y-auto space-y-1 font-mono text-xs pr-1 scrollbar-thin"
      >
        {/* Render moves in pairs (White, Black) */}
        {Array.from({ length: Math.ceil(positions.length / 2) }).map((_, moveIndex) => {
          const whitePlyNum = moveIndex * 2 + 1;
          const blackPlyNum = moveIndex * 2 + 2;
          const whitePos = positions[whitePlyNum];
          const blackPos = positions[blackPlyNum];
          if (!whitePos) return null;

          const isWhiteActive = variation.cursor === whitePlyNum && isOriginalPosition;
          const isBlackActive = variation.cursor === blackPlyNum && isOriginalPosition;

          return (
            <div
              key={moveIndex}
              className="flex items-center gap-1 py-0.5 px-1.5 rounded hover:bg-slate-800/40 text-[11px]"
            >
              <span className="w-6 text-slate-500 shrink-0">{moveIndex + 1}.</span>

              {/* White Move */}
              <button
                type="button"
                data-active={isWhiteActive}
                onClick={() => onSelectPly(whitePlyNum)}
                className={`flex-1 text-left px-1.5 py-0.5 rounded flex items-center justify-between gap-1 transition-colors cursor-pointer ${
                  isWhiteActive
                    ? 'bg-amber-400/20 text-amber-300 border border-amber-400/50 font-bold'
                    : 'text-slate-200 hover:bg-slate-800'
                }`}
              >
                <span>{whitePos.san}</span>
                {whitePos.classification && (
                  <MoveClassificationIcon classification={whitePos.classification} />
                )}
              </button>

              {/* Black Move */}
              {blackPos ? (
                <button
                  type="button"
                  data-active={isBlackActive}
                  onClick={() => onSelectPly(blackPlyNum)}
                  className={`flex-1 text-left px-1.5 py-0.5 rounded flex items-center justify-between gap-1 transition-colors cursor-pointer ${
                    isBlackActive
                      ? 'bg-amber-400/20 text-amber-300 border border-amber-400/50 font-bold'
                      : 'text-slate-300 hover:bg-slate-800'
                  }`}
                >
                  <span>{blackPos.san}</span>
                  {blackPos.classification && (
                    <MoveClassificationIcon classification={blackPos.classification} />
                  )}
                </button>
              ) : (
                <div className="flex-1" />
              )}
            </div>
          );
        })}

        {/* Exploratory Variation moves if user made branched moves */}
        {variation.moves.length > originalPrefixLength && (
          <div className="mt-2 pt-2 border-t border-slate-800 pl-3 space-y-1">
            <span className="text-[10px] text-sky-400 font-bold block">
              Exploratory branch:
            </span>
            {moves.slice(originalPrefixLength).map((move, idx) => {
              const plyIndex = originalPrefixLength + idx + 1;
              const isCurrent = variation.cursor === plyIndex;
              return (
                <button
                  key={idx}
                  type="button"
                  data-active={isCurrent}
                  onClick={() => onSetVariationCursor(plyIndex)}
                  className={`px-2 py-0.5 rounded text-[11px] block text-left cursor-pointer ${
                    isCurrent
                      ? 'bg-sky-500/20 text-sky-300 border border-sky-500/40 font-bold'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {idx + 1}... {move.san}
                </button>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
