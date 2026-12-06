import { useMemo } from 'react';
import { centipawnsToWinChance } from '../../../services/gameAnalysisEngine.js';

export function formatEvaluation(result) {
  if (!result) return '...';
  if (result.mate !== null && result.mate !== undefined) {
    if (result.mate === 0) {
      const cp = Number(result.whiteCp ?? result.score ?? 0);
      return cp < 0 ? '-M0' : 'M0';
    }
    return `${result.mate < 0 ? '-' : ''}M${Math.abs(result.mate)}`;
  }
  const cp = Number(result.whiteCp ?? result.score ?? 0);
  if (!Number.isFinite(cp)) return '0.0';
  return `${cp >= 0 ? '+' : ''}${(cp / 100).toFixed(1)}`;
}

export default function AnalysisEvalBar({ currentEvaluation, orientation = 'white' }) {
  const isPending = !currentEvaluation;
  const evalNumber = Number(currentEvaluation?.whiteCp ?? currentEvaluation?.score ?? 0);

  const evalBarPercent = useMemo(() => {
    if (isPending) return 50;
    if (currentEvaluation?.mate !== null && currentEvaluation?.mate !== undefined) {
      if (currentEvaluation.mate === 0) {
        return evalNumber >= 0 ? 100 : 0;
      }
      return currentEvaluation.mate > 0 ? 100 : 0;
    }
    // Win chance curve clamped between 4% and 96%
    const win = centipawnsToWinChance(Number.isFinite(evalNumber) ? evalNumber : 0);
    return Math.max(4, Math.min(96, win));
  }, [currentEvaluation, evalNumber, isPending]);

  const isWhiteWinning = evalBarPercent >= 50;
  const labelText = formatEvaluation(currentEvaluation);
  // White fill is anchored at bottom when White is at bottom ('white'), or at top when flipped ('black')
  const whiteFillStyle = orientation === 'white'
    ? { bottom: 0, height: `${evalBarPercent}%` }
    : { top: 0, height: `${evalBarPercent}%` };
  // Place label on the winning side so text always sits on high-contrast fill
  const labelAtTop = orientation === 'white' ? !isWhiteWinning : isWhiteWinning;

  return (
    <div
      data-testid="analysis-eval-bar"
      className={`w-full h-full bg-slate-900 rounded-lg overflow-hidden flex flex-col items-center py-1.5 relative border border-slate-700/60 select-none shadow-md ${
        labelAtTop ? 'justify-start' : 'justify-end'
      } ${isPending ? 'opacity-70' : ''}`}
    >
      <div
        data-testid="analysis-eval-bar-fill"
        className="absolute inset-x-0 bg-slate-100 transition-all duration-300 ease-out"
        style={whiteFillStyle}
      />
      <span
        data-testid="analysis-eval-bar-label"
        className={`z-10 text-[10px] font-bold px-0.5 leading-none tracking-tight transition-colors duration-150 ${
          isWhiteWinning ? 'text-slate-900' : 'text-slate-100'
        }`}
      >
        {labelText}
      </span>
    </div>
  );
}
