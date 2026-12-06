export default function AnalysisPlayerCard({
  player,
  isTurn,
  colorScheme = 'amber', // 'amber' for top, 'sky' for bottom
  className = ''
}) {
  const badgeColor = colorScheme === 'amber' ? 'text-amber-400' : 'text-sky-400';

  return (
    <div className={`w-full max-w-[560px] flex items-center justify-between px-3.5 py-2 glass-card rounded-xl border border-brand-border ${className}`}>
      <div className="flex items-center gap-2.5">
        <div className={`w-7 h-7 rounded-lg bg-slate-800 border border-slate-700 flex items-center justify-center font-bold text-xs ${badgeColor}`}>
          {(player?.name || 'Player').slice(0, 2).toUpperCase()}
        </div>
        <span className="font-bold text-sm text-slate-200 truncate max-w-[200px]">
          {player?.name || 'Player'}
        </span>
        {player?.elo ? (
          <span className="text-xs text-slate-400 font-mono">({player.elo})</span>
        ) : null}
      </div>
      {isTurn && (
        <span
          className="w-2.5 h-2.5 rounded-full bg-emerald-400 animate-pulse ring-2 ring-emerald-500/30"
          title="To move"
        />
      )}
    </div>
  );
}
