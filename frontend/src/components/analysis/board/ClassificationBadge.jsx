import { BookOpen, Check, ThumbsUp, X } from 'lucide-react';
import { Classification } from '../../../services/gameAnalysisEngine.js';

export function MoveClassificationIcon({ classification }) {
  switch (classification) {
    case Classification.BRILLIANT:
      return <span className="inline-flex items-center justify-center w-5 h-5 rounded-full bg-cyan-500 text-slate-950 font-black text-xs shadow">!!</span>;
    case Classification.GREAT:
    case 'critical':
      return <span className="inline-flex items-center justify-center w-5 h-5 rounded-full bg-sky-500 text-slate-950 font-black text-xs shadow">!</span>;
    case Classification.BEST:
      return <span className="inline-flex items-center justify-center w-5 h-5 rounded-full bg-emerald-500 text-white font-black text-xs shadow leading-none">★</span>;
    case Classification.EXCELLENT:
      return (
        <span className="inline-flex items-center justify-center w-5 h-5 rounded-full bg-emerald-600 text-white shadow">
          <ThumbsUp size={11} className="stroke-[2.5]" />
        </span>
      );
    case Classification.GOOD:
    case 'okay':
      return (
        <span className="inline-flex items-center justify-center w-5 h-5 rounded-full bg-green-500/90 text-white shadow">
          <Check size={12} className="stroke-[2.5]" />
        </span>
      );
    case Classification.INACCURACY:
      return <span className="inline-flex items-center justify-center w-5 h-5 rounded-full bg-amber-400 text-slate-950 font-black text-xs shadow">?!</span>;
    case Classification.MISTAKE:
      return <span className="inline-flex items-center justify-center w-5 h-5 rounded-full bg-orange-500 text-white font-black text-xs shadow">?</span>;
    case Classification.MISS:
      return (
        <span className="inline-flex items-center justify-center w-5 h-5 rounded-full bg-rose-600 text-white shadow">
          <X size={12} className="stroke-[3]" />
        </span>
      );
    case Classification.BLUNDER:
      return <span className="inline-flex items-center justify-center w-5 h-5 rounded-full bg-red-600 text-white font-black text-xs shadow">??</span>;
    case Classification.BOOK:
    case 'theory':
      return (
        <span className="inline-flex items-center justify-center w-5 h-5 rounded-full bg-amber-600 text-white shadow">
          <BookOpen size={11} />
        </span>
      );
    default:
      return null;
  }
}
