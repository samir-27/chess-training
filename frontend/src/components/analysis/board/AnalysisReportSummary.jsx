import { useMemo, useState } from 'react';
import { ChevronDown, ChevronUp, ArrowRight, Sparkles } from 'lucide-react';
import { Classification, CLASSIFICATION_META, buildComprehensiveReport } from '../../../services/gameAnalysisEngine.js';
import { MoveClassificationIcon } from './ClassificationBadge.jsx';
import { formatEvaluation } from './AnalysisEvalBar.jsx';
import AnalysisPhaseBreakdown from './AnalysisPhaseBreakdown.jsx';
import AnalysisPostGameSummary from './AnalysisPostGameSummary.jsx';

export default function AnalysisReportSummary({
  positions = [],
  analysisResult = null,
  gameOpening = null,
  currentPly = 0,
  isOriginalPosition = true,
  isAnalyzing = false,
  onSelectPly
}) {
  const [showClassifications, setShowClassifications] = useState(true);
  const [showMoveReview, setShowMoveReview] = useState(false);
  const bookMovesCount = useMemo(() => {
    return positions.slice(1).filter((p) => p.classification === Classification.BOOK || p.isBook).length;
  }, [positions]);

  const stats = useMemo(() => {
    const counts = {
      white: { brilliant: 0, critical: 0, best: 0, excellent: 0, good: 0, inaccuracy: 0, mistake: 0, miss: 0, blunder: 0, book: 0 },
      black: { brilliant: 0, critical: 0, best: 0, excellent: 0, good: 0, inaccuracy: 0, mistake: 0, miss: 0, blunder: 0, book: 0 }
    };
    positions.slice(1).forEach((p) => {
      const side = p.isWhite ? 'white' : 'black';
      const c = p.classification;
      if (c === Classification.BRILLIANT) counts[side].brilliant++;
      else if (c === Classification.GREAT) counts[side].critical++;
      else if (c === Classification.BEST) counts[side].best++;
      else if (c === Classification.EXCELLENT) counts[side].excellent++;
      else if (c === Classification.GOOD) counts[side].good++;
      else if (c === Classification.INACCURACY) counts[side].inaccuracy++;
      else if (c === Classification.MISTAKE) counts[side].mistake++;
      else if (c === Classification.MISS) counts[side].miss++;
      else if (c === Classification.BLUNDER) counts[side].blunder++;
      else if (c === Classification.BOOK) counts[side].book++;
    });
    return counts;
  }, [positions]);

  const whiteAccuracy = useMemo(() => {
    if (analysisResult?.accuracies?.white != null) {
      return Number(analysisResult.accuracies.white).toFixed(1);
    }
    if (analysisResult?.whiteAccuracy != null) {
      return Number(analysisResult.whiteAccuracy).toFixed(1);
    }
    const whitePositions = positions.filter((p) => p.ply > 0 && p.isWhite && p.accuracy != null);
    if (whitePositions.length > 0) {
      return (whitePositions.reduce((sum, p) => sum + p.accuracy, 0) / whitePositions.length).toFixed(1);
    }
    return '—';
  }, [analysisResult, positions]);

  const blackAccuracy = useMemo(() => {
    if (analysisResult?.accuracies?.black != null) {
      return Number(analysisResult.accuracies.black).toFixed(1);
    }
    if (analysisResult?.blackAccuracy != null) {
      return Number(analysisResult.blackAccuracy).toFixed(1);
    }
    const blackPositions = positions.filter((p) => p.ply > 0 && !p.isWhite && p.accuracy != null);
    if (blackPositions.length > 0) {
      return (blackPositions.reduce((sum, p) => sum + p.accuracy, 0) / blackPositions.length).toFixed(1);
    }
    return '—';
  }, [analysisResult, positions]);

  const comprehensive = useMemo(() => {
    if (analysisResult?.comprehensive) return analysisResult.comprehensive;
    if (positions.length > 1 && positions.some((p) => p.ply > 0 && p.score !== null)) {
      return buildComprehensiveReport({ ...analysisResult, positions });
    }
    return null;
  }, [analysisResult, positions]);

  const categories = [
    { key: 'brilliant', label: 'Brilliant', cls: Classification.BRILLIANT, color: 'text-cyan-400' },
    { key: 'critical', label: 'Critical', cls: Classification.GREAT, color: 'text-sky-400' },
    { key: 'best', label: 'Best', cls: Classification.BEST, color: 'text-emerald-400' },
    { key: 'excellent', label: 'Excellent', cls: Classification.EXCELLENT, color: 'text-emerald-500' },
    { key: 'good', label: 'Okay', cls: Classification.GOOD, color: 'text-slate-400' },
    { key: 'inaccuracy', label: 'Inaccuracy', cls: Classification.INACCURACY, color: 'text-yellow-400' },
    { key: 'mistake', label: 'Mistake', cls: Classification.MISTAKE, color: 'text-orange-400' },
    { key: 'miss', label: 'Missed Win', cls: Classification.MISS, color: 'text-rose-400' },
    { key: 'blunder', label: 'Blunder', cls: Classification.BLUNDER, color: 'text-red-400' },
    { key: 'book', label: 'Theory', cls: Classification.BOOK, color: 'text-amber-500' }
  ];

  const topMoment = comprehensive?.criticalMoments?.[0] || null;
  const resolvedOpening = comprehensive?.opening || gameOpening;
  const whiteName = analysisResult?.headers?.white || analysisResult?.headers?.White || 'White';
  const blackName = analysisResult?.headers?.black || analysisResult?.headers?.Black || 'Black';
  const estimatedRatings = analysisResult?.estimatedRatings || comprehensive?.estimatedRatings || null;
  const whiteEstRating = estimatedRatings?.white ?? comprehensive?.summary?.players?.white?.estimatedRating ?? null;
  const blackEstRating = estimatedRatings?.black ?? comprehensive?.summary?.players?.black?.estimatedRating ?? null;

  return (
    <div className="space-y-3">
      {/* 1. Top Insights Hero Card (Always Open) */}
      <div
        data-testid="report-top-insights"
        className="rounded-2xl bg-[#242424] border border-[#333333] p-3 space-y-2.5 shadow-md"
      >
        <div className="flex items-center justify-between">
          <span className="flex items-center gap-1.5 text-[11px] font-semibold text-[#FBBF24] uppercase tracking-wider">
            <Sparkles size={13} />
            <span>Top Insights</span>
          </span>
          {resolvedOpening?.name && (
            <span className="text-[11px] font-mono text-[#D4D4D4] truncate max-w-[65%]" title={resolvedOpening.name}>
              {resolvedOpening.eco ? `${resolvedOpening.eco} · ` : ''}{resolvedOpening.name}
            </span>
          )}
        </div>

        <div className="grid grid-cols-2 gap-2 text-center">
          <div className="bg-[#131313] border border-[#1A1A1A] shadow-[0_2px_3px_0_#0000008C_inset,0_1px_0_0_#FFFFFF0B] py-2 px-3 rounded-[11px] flex flex-col items-center">
            <span className="text-[10px] uppercase font-semibold text-[#A3A3A3] truncate max-w-full" title={whiteName}>
              {whiteName}
            </span>
            <span className="font-mono font-bold text-lg text-white leading-tight mt-0.5">
              {whiteAccuracy === '—' ? '—' : `${whiteAccuracy}%`}
            </span>
            {whiteEstRating != null && (
              <span
                className="text-[10px] font-mono text-[#FBBF24] mt-0.5"
                title="Estimated Game Rating based on accuracy, ACPL, and opponent rating"
                data-testid="est-game-rating-white"
              >
                Est. Rating {whiteEstRating}
              </span>
            )}
          </div>
          <div className="bg-[#131313] border border-[#1A1A1A] shadow-[0_2px_3px_0_#0000008C_inset,0_1px_0_0_#FFFFFF0B] py-2 px-3 rounded-[11px] flex flex-col items-center">
            <span className="text-[10px] uppercase font-semibold text-[#A3A3A3] truncate max-w-full" title={blackName}>
              {blackName}
            </span>
            <span className="font-mono font-bold text-lg text-white leading-tight mt-0.5">
              {blackAccuracy === '—' ? '—' : `${blackAccuracy}%`}
            </span>
            {blackEstRating != null && (
              <span
                className="text-[10px] font-mono text-[#FBBF24] mt-0.5"
                title="Estimated Game Rating based on accuracy, ACPL, and opponent rating"
                data-testid="est-game-rating-black"
              >
                Est. Rating {blackEstRating}
              </span>
            )}
          </div>
        </div>

        {topMoment && (
          <button
            type="button"
            onClick={() => onSelectPly?.(topMoment.ply)}
            className="w-full text-left px-2.5 py-2 rounded-[11px] bg-[#131313] border border-[#1A1A1A] hover:border-[#FBBF24]/50 shadow-[0_2px_3px_0_#0000008C_inset,0_1px_0_0_#FFFFFF0B] transition-colors cursor-pointer flex items-center justify-between gap-2"
          >
            <div className="min-w-0">
              <div className="text-[10px] font-semibold uppercase tracking-wider text-[#A3A3A3]">
                #1 Critical Moment
              </div>
              <div className="text-xs font-mono font-semibold text-white truncate">
                {topMoment.side === 'white' ? `${topMoment.moveNumber}.` : `${topMoment.moveNumber}...`} {topMoment.playedSan}
                {topMoment.bestSan && topMoment.bestSan !== topMoment.playedSan && (
                  <span className="text-[#10B981] ml-1.5">→ {topMoment.bestSan}</span>
                )}
              </div>
            </div>
            <span className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-[#242424] border border-[#333333] text-[10px] font-semibold text-[#FBBF24] shrink-0">
              <span>Jump</span>
              <ArrowRight size={11} />
            </span>
          </button>
        )}
      </div>

      {/* 2. Move Classifications (Strictly 2 player-named columns) */}
      <div className="rounded-2xl bg-[#242424] border border-[#333333] p-2.5 text-xs">
        <button
          type="button"
          onClick={() => setShowClassifications((v) => !v)}
          className="w-full flex items-center justify-between px-1 py-0.5 text-left cursor-pointer"
          aria-expanded={showClassifications}
        >
          <span className="text-[11px] font-semibold text-[#D4D4D4] uppercase tracking-wider">
            Move Classifications
          </span>
          <span className="flex items-center gap-1.5 text-[10px] font-mono text-[#A3A3A3]">
            <span>{positions.length - 1} plies</span>
            {showClassifications ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
          </span>
        </button>

        {showClassifications && (
          <div className="mt-2.5 pt-2 border-t border-[#333333] overflow-x-auto">
            <table className="w-full border-collapse table-fixed" data-testid="move-classifications-table">
              <thead>
                <tr className="text-[10px] uppercase tracking-wider text-[#A3A3A3] border-b border-[#333333]">
                  <th className="text-left py-1.5 pr-2 font-semibold w-[46%]">Classification</th>
                  <th className="text-right py-1.5 px-2 font-semibold w-[27%] truncate" title={whiteName}>
                    {whiteName}
                  </th>
                  <th className="text-right py-1.5 pl-2 font-semibold w-[27%] truncate" title={blackName}>
                    {blackName}
                  </th>
                </tr>
              </thead>
              <tbody>
                {categories.map((row) => (
                  <tr
                    key={row.key}
                    className="border-b border-[#1A1A1A] last:border-b-0 hover:bg-[#1A1A1A]/50 transition-colors"
                  >
                    <td className="py-1.5 pr-2">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <MoveClassificationIcon classification={row.cls} />
                        <span className={`font-semibold text-[11px] truncate ${row.color}`}>{row.label}</span>
                      </div>
                    </td>
                    <td className="py-1.5 px-2 text-right font-mono text-[11px] text-[#D4D4D4]">
                      {stats.white[row.key]}
                    </td>
                    <td className="py-1.5 pl-2 text-right font-mono text-[11px] text-[#D4D4D4]">
                      {stats.black[row.key]}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* 3. Post-Game Final Summary & Actionable Takeaways */}
      <AnalysisPostGameSummary
        analysisResult={analysisResult}
        analysisId={analysisResult?.id || null}
        isAnalyzing={isAnalyzing}
      />

      {/* 4. Phase Breakdown (Collapsed by default inside component) */}
      <AnalysisPhaseBreakdown
        comprehensive={comprehensive}
        acpl={analysisResult?.acpl}
        onSelectPly={onSelectPly}
      />

      {/* 5. Game Opening Card (fallback when comprehensive is not yet populated) */}
      {!comprehensive && gameOpening && (
        <div className="rounded-2xl bg-[#242424] border border-[#333333] p-2.5 flex items-center justify-between text-xs">
          <div className="flex items-center gap-2">
            <span className="text-base">📖</span>
            <div>
              <div className="font-semibold text-[#FBBF24]">
                {gameOpening.eco} · {gameOpening.name}
              </div>
              <div className="text-[10px] text-[#A3A3A3]">
                Opening Theory ({bookMovesCount} book {bookMovesCount === 1 ? 'move' : 'moves'})
              </div>
            </div>
          </div>
          <span className="px-2 py-0.5 rounded bg-[#131313] text-[#FBBF24] border border-[#333333] text-[10px] font-semibold uppercase tracking-wider">
            Book
          </span>
        </div>
      )}

      {/* 6. Move-by-Move Review Table (Collapsed by default) */}
      <div className="rounded-2xl bg-[#242424] border border-[#333333] p-2.5 text-xs">
        <button
          type="button"
          onClick={() => setShowMoveReview((v) => !v)}
          className="w-full flex items-center justify-between px-1 py-0.5 text-left cursor-pointer"
          aria-expanded={showMoveReview}
        >
          <span className="text-[11px] font-semibold text-[#D4D4D4] uppercase tracking-wider">
            Move-by-Move Review
          </span>
          <span className="flex items-center gap-1.5 text-[10px] font-mono text-[#A3A3A3]">
            <span>{positions.length - 1} moves</span>
            {showMoveReview ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
          </span>
        </button>

        {showMoveReview && (
          <div className="mt-2.5 pt-2 border-t border-[#333333] max-h-56 overflow-y-auto pr-1 space-y-0.5 scrollbar-thin">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="text-[10px] text-[#A3A3A3] border-b border-[#333333] uppercase font-semibold">
                  <th className="py-1 px-1.5 w-14">Move</th>
                  <th className="py-1 px-1.5">Played</th>
                  <th className="py-1 px-1.5">Class</th>
                  <th className="py-1 px-1.5 text-right">Eval</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#333333]/50 font-mono text-[11px]">
                {positions.slice(1).map((pos) => {
                  const isCurrent = isOriginalPosition && currentPly === pos.ply;
                  const isBook = pos.classification === Classification.BOOK || pos.isBook;
                  const moveLabel = pos.isWhite
                    ? `${pos.moveNumber || Math.ceil(pos.ply / 2)}`
                    : `${pos.moveNumber || Math.ceil(pos.ply / 2)}...`;
                  const evalText = isBook ? 'Theory' : formatEvaluation(pos);
                  const meta =
                    CLASSIFICATION_META[pos.classification] ||
                    (isBook ? CLASSIFICATION_META[Classification.BOOK] : null);

                  return (
                    <tr
                      key={pos.ply}
                      onClick={() => onSelectPly(pos.ply)}
                      className={`cursor-pointer transition-colors ${
                        isCurrent
                          ? 'bg-[#FBBF24]/15 text-white font-bold'
                          : 'hover:bg-[#131313] text-[#D4D4D4]'
                      }`}
                    >
                      <td className="py-1 px-1.5 text-[#A3A3A3]">{moveLabel}</td>
                      <td className="py-1 px-1.5 font-bold text-white">{pos.san}</td>
                      <td className="py-1 px-1.5">
                        {isBook ? (
                          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-semibold bg-[#FBBF24]/15 text-[#FBBF24] border border-[#FBBF24]/30">
                            <span>📖</span>
                            <span>BOOK</span>
                          </span>
                        ) : meta ? (
                          <span
                            className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-semibold border ${meta.badgeColor}`}
                          >
                            <span>{meta.symbol}</span>
                            <span>{meta.label}</span>
                          </span>
                        ) : (
                          <span className="text-[#A3A3A3] text-[10px]">—</span>
                        )}
                      </td>
                      <td className="py-1 px-1.5 text-right">
                        {isBook ? (
                          <span className="text-[#FBBF24] font-semibold font-sans text-[11px]">
                            Theory
                          </span>
                        ) : (
                          <span
                            className={
                              Number(pos.score) > 50
                                ? 'text-[#10B981]'
                                : Number(pos.score) < -50
                                ? 'text-red-400'
                                : 'text-[#D4D4D4]'
                            }
                          >
                            {evalText}
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
