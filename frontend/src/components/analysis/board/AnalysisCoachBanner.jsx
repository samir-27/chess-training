import { Sparkles, Cpu, Loader2, ArrowRight } from 'lucide-react';
import { MoveClassificationIcon } from './ClassificationBadge.jsx';
export {
  MOVE_COACH_CACHE_KEY,
  buildMoveCoachCacheKey,
  readMoveCoachCache,
  writeMoveCoachCache,
  shouldSkipLiveCoachRequest
} from '../../../services/coachContextBuilder.js';

export default function AnalysisCoachBanner({
  isAnalyzing = false,
  analysisProgress = 0,
  frozenLine = null,
  variationCursor = 0,
  currentPosition = null,
  commentaryText = '',
  coachConcept = null,
  coachTakeaway = null,
  coachSource = 'stockfish',
  coachLoading = false,
  bestMoveSan = null,
  motifs = []
}) {
  const sourceBadge = coachSource === 'gemini+stockfish'
    ? 'Gemini + Stockfish'
    : currentPosition?.isBook
    ? 'Opening Book'
    : 'Stockfish';

  const showBestChip = Boolean(
    !frozenLine &&
    bestMoveSan &&
    currentPosition?.san &&
    bestMoveSan !== currentPosition.san &&
    !currentPosition?.isBook
  );

  return (
    <div
      data-testid="live-coach-card"
      className="flex items-start gap-2.5 p-3 rounded-2xl bg-[#242424] border border-[#333333] text-xs mb-2.5 shadow-lg"
    >
      {isAnalyzing ? (
        <div className="flex items-center gap-2.5 text-[#D4D4D4] py-1 w-full">
          <Cpu size={16} className="text-[#FBBF24] animate-spin shrink-0" />
          <div className="flex-1">
            <div className="flex justify-between text-[11px] font-semibold mb-1.5">
              <span className="text-white">Deep Engine Analysis</span>
              <span className="text-[#FBBF24] font-mono">{analysisProgress}%</span>
            </div>
            <div className="w-full bg-[#131313] border border-[#1A1A1A] rounded-full h-1.5 overflow-hidden">
              <div
                className="bg-[#FBBF24] h-full transition-all duration-300"
                style={{ width: `${analysisProgress}%` }}
              />
            </div>
          </div>
        </div>
      ) : (
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-1.5 mb-1.5 flex-wrap">
            <Sparkles size={14} className="text-[#FBBF24] shrink-0" />
            <span className="font-semibold text-white text-xs tracking-wide">
              {frozenLine
                ? 'Subline Coach'
                : variationCursor > 0
                ? `Move ${Math.ceil(variationCursor / 2)} Coach`
                : 'Chess Coach'}
            </span>
            <span className="px-1.5 py-0.5 rounded-md bg-[#131313] border border-[#1A1A1A] text-[10px] font-mono text-[#A3A3A3]">
              {sourceBadge}
            </span>
            {showBestChip && (
              <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md bg-[#10B981]/15 border border-[#10B981]/30 text-[10px] font-mono text-[#10B981]">
                <ArrowRight size={10} />
                <span>Best: {bestMoveSan}</span>
              </span>
            )}
            {Array.isArray(motifs) && motifs.slice(0, 2).map((m) => (
              <span
                key={m}
                className="px-1.5 py-0.5 rounded-md bg-[#131313] border border-[#333333] text-[10px] font-mono text-[#F3DCAE] capitalize"
              >
                {String(m).replace(/_/g, ' ')}
              </span>
            ))}
            {coachLoading && (
              <Loader2 size={12} className="text-[#FBBF24] animate-spin shrink-0" aria-label="Updating coach commentary" />
            )}
            {currentPosition?.classification && !frozenLine && (
              <span className="ml-auto">
                <MoveClassificationIcon classification={currentPosition.classification} />
              </span>
            )}
          </div>

          {coachConcept && (
            <div className="text-[11px] font-semibold text-[#F3DCAE] mb-1">
              {coachConcept}
            </div>
          )}

          <p className="text-[#D4D4D4] text-xs leading-relaxed break-words">
            {commentaryText}
          </p>

          {coachTakeaway && (
            <div className="mt-2 px-2.5 py-1.5 rounded-[11px] bg-[#131313] border border-[#1A1A1A] shadow-[0_2px_3px_0_#0000008C_inset,0_1px_0_0_#FFFFFF0B] text-[11px] text-[#10B981]">
              <span className="font-semibold">Takeaway:</span> {coachTakeaway}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
