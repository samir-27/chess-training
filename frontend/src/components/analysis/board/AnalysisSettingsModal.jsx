import { X } from 'lucide-react';

export default function AnalysisSettingsModal({
  showSettings,
  onClose,
  showBestMoveArrow,
  onToggleBestMoveArrow,
  soundEnabled,
  onToggleSound,
  boardTheme = 'steel-blue',
  onChangeBoardTheme,
  depth = 16,
  onChangeDepth,
  multiPv = 3,
  onChangeMultiPv
}) {
  if (!showSettings) return null;

  return (
    <div className="mb-2 p-3 bg-[#131313] border border-[#333333] rounded-2xl text-xs space-y-2.5 animate-fadeIn">
      <div className="flex items-center justify-between">
        <span className="font-semibold text-white">Analysis Settings</span>
        <button
          type="button"
          onClick={onClose}
          className="text-[#A3A3A3] hover:text-white cursor-pointer"
        >
          <X size={14} />
        </button>
      </div>

      {onChangeBoardTheme && (
        <div className="flex items-center justify-between">
          <span className="text-[#D4D4D4]">Board theme</span>
          <div className="flex items-center gap-1">
            {[
              { id: 'steel-blue', label: 'Steel Blue' },
              { id: 'classic-wood', label: 'Classic Wood' }
            ].map((theme) => (
              <button
                key={theme.id}
                type="button"
                onClick={() => onChangeBoardTheme(theme.id)}
                className={`px-2 py-0.5 rounded-lg text-[11px] font-semibold cursor-pointer transition-all ${
                  boardTheme === theme.id
                    ? 'bg-[#FBBF24]/20 text-[#FBBF24] border border-[#FBBF24]/40'
                    : 'bg-[#242424] text-[#A3A3A3] border border-[#333333] hover:text-white'
                }`}
              >
                {theme.label}
              </button>
            ))}
          </div>
        </div>
      )}

      <div className="flex items-center justify-between">
        <span className="text-slate-300">Best-move arrow</span>
        <button
          type="button"
          onClick={onToggleBestMoveArrow}
          className={`px-2.5 py-0.5 rounded-lg text-xs font-bold cursor-pointer transition-all ${
            showBestMoveArrow
              ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
              : 'bg-slate-800 text-slate-400'
          }`}
        >
          {showBestMoveArrow ? 'ON' : 'OFF'}
        </button>
      </div>

      <div className="flex items-center justify-between">
        <span className="text-slate-300">Sound effects</span>
        <button
          type="button"
          onClick={onToggleSound}
          className={`px-2.5 py-0.5 rounded-lg text-xs font-bold cursor-pointer transition-all ${
            soundEnabled
              ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
              : 'bg-slate-800 text-slate-400'
          }`}
        >
          {soundEnabled ? 'ON' : 'OFF'}
        </button>
      </div>

      {onChangeDepth && (
        <div className="flex items-center justify-between pt-1 border-t border-slate-800/70">
          <span className="text-slate-300">Engine depth</span>
          <div className="flex items-center gap-1">
            {[14, 16, 18, 20].map((d) => (
              <button
                key={d}
                type="button"
                onClick={() => onChangeDepth(d)}
                className={`px-2 py-0.5 rounded text-[11px] font-mono font-bold cursor-pointer transition-all ${
                  depth === d
                    ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
                    : 'bg-slate-800 text-slate-400 hover:text-slate-200'
                }`}
              >
                {d}
              </button>
            ))}
          </div>
        </div>
      )}

      {onChangeMultiPv && (
        <div className="flex items-center justify-between">
          <span className="text-slate-300">Candidate lines (MultiPV)</span>
          <div className="flex items-center gap-1">
            {[1, 2, 3].map((pv) => (
              <button
                key={pv}
                type="button"
                onClick={() => onChangeMultiPv(pv)}
                className={`px-2 py-0.5 rounded text-[11px] font-mono font-bold cursor-pointer transition-all ${
                  multiPv === pv
                    ? 'bg-sky-500/20 text-sky-300 border border-sky-500/40'
                    : 'bg-slate-800 text-slate-400 hover:text-slate-200'
                }`}
              >
                {pv}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
