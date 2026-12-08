import { useNavigate } from 'react-router-dom';
import { Chessboard } from 'react-chessboard';
import { ArrowRight } from 'lucide-react';
import AnalysisTacticalOverlay from './board/AnalysisTacticalOverlay.jsx';

const STEEL_BLUE_DARK = { backgroundColor: '#4B7399' };
const STEEL_BLUE_LIGHT = { backgroundColor: '#EAE9D2' };

function formatEvalShort(cp) {
  if (cp == null || !Number.isFinite(cp)) return '—';
  if (Math.abs(cp) >= 9000) return cp > 0 ? '+M' : '-M';
  const pawns = cp / 100;
  return `${pawns >= 0 ? '+' : ''}${pawns.toFixed(1)}`;
}

export default function InsightsMiniBoard({
  card,
  boardWidth = 196,
  badgeLabel = null,
  badgeTone = 'amber',
  onSelectCard
}) {
  const navigate = useNavigate();

  if (!card || !card.fen) return null;

  const orientation = card.side === 'black' ? 'black' : 'white';
  const movePrefix = card.side === 'black' ? `${card.moveNumber}...` : `${card.moveNumber}.`;
  const hasDetails = Array.isArray(card.motifDetails) && card.motifDetails.length > 0;

  const toneClasses = {
    amber: 'bg-[#FBBF24]/15 text-[#FBBF24] border-[#FBBF24]/35',
    emerald: 'bg-[#10B981]/15 text-[#10B981] border-[#10B981]/35',
    rose: 'bg-rose-500/15 text-rose-300 border-rose-500/35',
    slate: 'bg-[#242424] text-[#D4D4D4] border-[#333333]'
  }[badgeTone] || 'bg-[#242424] text-[#D4D4D4] border-[#333333]';

  const handleClick = () => {
    if (onSelectCard) {
      onSelectCard(card);
      return;
    }
    if (card.gameId) {
      navigate(`/analysis/${card.gameId}?ply=${card.ply ?? 0}`);
    }
  };

  return (
    <button
      type="button"
      onClick={handleClick}
      data-testid="insights-mini-board"
      className="group text-left rounded-2xl bg-[#131313] border border-[#1A1A1A] hover:border-[#FBBF24]/50 p-2.5 shadow-[0_2px_3px_0_#0000008C_inset,0_1px_0_0_#FFFFFF0B] transition-all cursor-pointer flex flex-col items-center gap-2"
    >
      <div
        className="relative rounded-lg overflow-hidden border border-[#333333] shrink-0"
        style={{ width: boardWidth, height: boardWidth }}
      >
        <Chessboard
          id={`mini-${card.gameId || 'g'}-${card.ply ?? 0}`}
          position={card.fen}
          boardWidth={boardWidth}
          boardOrientation={orientation}
          arePiecesDraggable={false}
          animationDuration={0}
          customDarkSquareStyle={STEEL_BLUE_DARK}
          customLightSquareStyle={STEEL_BLUE_LIGHT}
        />
        {hasDetails && (
          <AnalysisTacticalOverlay
            boardWidth={boardWidth}
            orientation={orientation}
            motifDetails={card.motifDetails}
            showClassificationBadge={false}
          />
        )}
      </div>

      <div className="w-full space-y-1 min-w-0">
        <div className="flex items-center justify-between gap-1.5">
          <span className="font-mono text-xs font-bold text-white truncate">
            {movePrefix} {card.san}
            {card.bestSan && card.bestSan !== card.san && (
              <span className="text-[#10B981] font-normal ml-1">→ {card.bestSan}</span>
            )}
          </span>
          {badgeLabel && (
            <span className={`px-1.5 py-0.5 rounded text-[10px] font-mono border shrink-0 ${toneClasses}`}>
              {badgeLabel}
            </span>
          )}
        </div>

        <div className="flex items-center justify-between gap-1.5 text-[10px] font-mono text-[#A3A3A3]">
          <span className="truncate">vs. {card.opponent || 'Opponent'}</span>
          {card.evalBefore != null && card.evalAfter != null ? (
            <span className="shrink-0 text-[#D4D4D4]">
              {formatEvalShort(card.evalBefore)} → {formatEvalShort(card.evalAfter)}
            </span>
          ) : (
            <span className="inline-flex items-center gap-0.5 text-[#FBBF24] opacity-80 group-hover:opacity-100 shrink-0">
              Review <ArrowRight size={10} />
            </span>
          )}
        </div>
      </div>
    </button>
  );
}
