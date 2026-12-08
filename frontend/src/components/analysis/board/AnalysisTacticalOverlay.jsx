import { useMemo } from 'react';
import { Classification } from '../../../services/gameAnalysisEngine.js';

const FILES = 'abcdefgh';

export function getSquareGeometry(square, boardWidth, orientation = 'white') {
  if (!square || typeof square !== 'string' || square.length < 2 || !boardWidth) return null;
  const fileIdx = FILES.indexOf(square[0]);
  const rankIdx = Number(square[1]) - 1;
  if (fileIdx < 0 || fileIdx > 7 || !Number.isInteger(rankIdx) || rankIdx < 0 || rankIdx > 7) return null;

  const sqSize = boardWidth / 8;
  const col = orientation === 'white' ? fileIdx : 7 - fileIdx;
  const row = orientation === 'white' ? 7 - rankIdx : rankIdx;

  return {
    sqSize,
    topLeftX: col * sqSize,
    topLeftY: row * sqSize,
    cx: (col + 0.5) * sqSize,
    cy: (row + 0.5) * sqSize
  };
}

const BADGE_STYLE = {
  [Classification.BRILLIANT]: { bg: '#06B6D4', text: '#082F49', label: '!!' },
  [Classification.GREAT]: { bg: '#38BDF8', text: '#082F49', label: '!' },
  [Classification.BEST]: { bg: '#10B981', text: '#022C22', label: '★' },
  [Classification.EXCELLENT]: { bg: '#34D399', text: '#022C22', label: '✓' },
  [Classification.GOOD]: { bg: '#94A3B8', text: '#0F172A', label: '•' },
  [Classification.BOOK]: { bg: '#FBBF24', text: '#17110A', label: 'book' },
  [Classification.INACCURACY]: { bg: '#EAB308', text: '#17110A', label: '?!' },
  [Classification.MISTAKE]: { bg: '#F97316', text: '#17110A', label: '?' },
  [Classification.MISS]: { bg: '#F43F5E', text: '#FFFFFF', label: '×' },
  [Classification.BLUNDER]: { bg: '#EF4444', text: '#FFFFFF', label: '??' }
};

function MotifInlineIcon({ type, cx, cy, r }) {
  const s = r * 0.62;
  if (type === 'pin') {
    // Crisp inline Pin needle icon
    return (
      <g transform={`translate(${cx - s}, ${cy - s}) scale(${(s * 2) / 24})`} stroke="#FFFFFF" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" fill="none">
        <path d="M12 17v5" />
        <path d="M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z" />
      </g>
    );
  }
  if (type === 'skewer') {
    // Crisp inline Skewer diagonal piercing arrow icon
    return (
      <g transform={`translate(${cx - s}, ${cy - s}) scale(${(s * 2) / 24})`} stroke="#FFFFFF" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" fill="none">
        <path d="M5 19L19 5" />
        <path d="M13 5h6v6" />
        <circle cx="9.5" cy="14.5" r="2.2" fill="#FFFFFF" stroke="none" />
      </g>
    );
  }
  if (type === 'fork') {
    // Crisp inline Fork branching prongs icon
    return (
      <g transform={`translate(${cx - s}, ${cy - s}) scale(${(s * 2) / 24})`} stroke="#FFFFFF" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" fill="none">
        <path d="M12 20v-7" />
        <path d="M12 13L6 6" />
        <path d="M12 13L18 6" />
        <path d="M5 9V5h4" />
        <path d="M19 9V5h-4" />
      </g>
    );
  }
  // Discovered attack / check (lightning bolt)
  return (
    <g transform={`translate(${cx - s}, ${cy - s}) scale(${(s * 2) / 24})`} stroke="#FFFFFF" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" fill="none">
      <path d="M13 2L4 14h7l-1 8 9-12h-7l1-8z" />
    </g>
  );
}

function buildArrowSegment(fromGeo, toGeo, shortenEnd = 0) {
  const dx = toGeo.cx - fromGeo.cx;
  const dy = toGeo.cy - fromGeo.cy;
  const dist = Math.hypot(dx, dy);
  if (dist < 1) return null;
  const ux = dx / dist;
  const uy = dy / dist;
  return {
    x1: fromGeo.cx,
    y1: fromGeo.cy,
    x2: toGeo.cx - ux * shortenEnd,
    y2: toGeo.cy - uy * shortenEnd
  };
}

export default function AnalysisTacticalOverlay({
  boardWidth,
  orientation = 'white',
  motifDetails = [],
  destinationSquare = null,
  classification = null,
  showClassificationBadge = false
}) {
  const overlayItems = useMemo(() => {
    if (!Array.isArray(motifDetails) || motifDetails.length === 0 || !boardWidth) return [];
    const sqSize = boardWidth / 8;
    const badgeR = Math.max(9, Math.min(14, sqSize * 0.2));
    const shorten = sqSize * 0.16;

    return motifDetails.flatMap((detail, idx) => {
      if (!detail || !detail.type || !detail.attackerSquare) return [];
      const attackerGeo = getSquareGeometry(detail.attackerSquare, boardWidth, orientation);
      if (!attackerGeo) return [];

      const targets = Array.isArray(detail.targetSquares) ? detail.targetSquares : [];
      const arrows = [];
      let badgeGeo = attackerGeo;
      let color = '#A855F7';

      if (detail.type === 'pin' || detail.type === 'skewer') {
        color = detail.type === 'pin' ? '#A855F7' : '#F59E0B';
        const backSq = targets[1] || targets[0];
        const throughSq = detail.throughSquare || targets[0];
        const backGeo = getSquareGeometry(backSq, boardWidth, orientation);
        const throughGeo = getSquareGeometry(throughSq, boardWidth, orientation);
        if (backGeo) {
          const seg = buildArrowSegment(attackerGeo, backGeo, shorten);
          if (seg) arrows.push(seg);
        }
        if (throughGeo) badgeGeo = throughGeo;
      } else if (detail.type === 'fork') {
        color = '#A855F7';
        for (const tSq of targets) {
          const tGeo = getSquareGeometry(tSq, boardWidth, orientation);
          if (tGeo) {
            const seg = buildArrowSegment(attackerGeo, tGeo, shorten);
            if (seg) arrows.push(seg);
          }
        }
        badgeGeo = attackerGeo;
      } else if (detail.type === 'discovered_attack' || detail.type === 'discovered_check') {
        color = '#38BDF8';
        const tGeo = getSquareGeometry(targets[0], boardWidth, orientation);
        if (tGeo) {
          const seg = buildArrowSegment(attackerGeo, tGeo, shorten);
          if (seg) arrows.push(seg);
        }
        const vacGeo = detail.vacatedSquare
          ? getSquareGeometry(detail.vacatedSquare, boardWidth, orientation)
          : null;
        badgeGeo = vacGeo || attackerGeo;
      } else {
        return [];
      }

      if (arrows.length === 0) return [];
      return [{
        id: `${detail.type}-${idx}`,
        type: detail.type,
        color,
        arrows,
        badgeGeo,
        badgeR,
        strokeW: Math.max(4, Math.min(7, sqSize * 0.085))
      }];
    });
  }, [motifDetails, boardWidth, orientation]);

  const cornerBadge = useMemo(() => {
    if (!showClassificationBadge || !classification || !destinationSquare || !boardWidth) return null;
    const style = BADGE_STYLE[classification];
    const geo = getSquareGeometry(destinationSquare, boardWidth, orientation);
    if (!style || !geo) return null;

    const size = Math.round(Math.max(18, Math.min(26, geo.sqSize * 0.34)));
    const left = Math.max(2, Math.min(boardWidth - size - 2, geo.topLeftX + geo.sqSize - size * 0.78));
    const top = Math.max(2, Math.min(boardWidth - size - 2, geo.topLeftY - size * 0.22));
    return { ...style, size, left, top, classification };
  }, [showClassificationBadge, classification, destinationSquare, boardWidth, orientation]);

  if (!boardWidth || (overlayItems.length === 0 && !cornerBadge)) {
    return null;
  }

  return (
    <div
      data-testid="analysis-tactical-overlay"
      className="absolute inset-0 pointer-events-none select-none z-20"
      style={{ width: boardWidth, height: boardWidth }}
    >
      {overlayItems.length > 0 && (
        <svg
          data-testid="tactical-motif-svg"
          viewBox={`0 0 ${boardWidth} ${boardWidth}`}
          width={boardWidth}
          height={boardWidth}
          className="absolute inset-0"
        >
          <defs>
            {['#A855F7', '#F59E0B', '#38BDF8'].map((hex) => {
              const id = `tactical-arrow-${hex.slice(1)}`;
              return (
                <marker
                  key={id}
                  id={id}
                  viewBox="0 0 10 10"
                  refX="6"
                  refY="5"
                  markerWidth="4.2"
                  markerHeight="4.2"
                  orient="auto-start-reverse"
                >
                  <path d="M 0 1.2 L 9 5 L 0 8.8 z" fill={hex} stroke="#171717" strokeWidth="1" />
                </marker>
              );
            })}
          </defs>

          {overlayItems.map((item) => (
            <g key={item.id} data-testid={`tactical-motif-${item.type}`}>
              {item.arrows.map((seg, aIdx) => (
                <g key={aIdx}>
                  <line
                    x1={seg.x1}
                    y1={seg.y1}
                    x2={seg.x2}
                    y2={seg.y2}
                    stroke="#171717"
                    strokeWidth={item.strokeW + 2.5}
                    strokeLinecap="round"
                    opacity="0.85"
                  />
                  <line
                    x1={seg.x1}
                    y1={seg.y1}
                    x2={seg.x2}
                    y2={seg.y2}
                    stroke={item.color}
                    strokeWidth={item.strokeW}
                    strokeLinecap="round"
                    markerEnd={`url(#tactical-arrow-${item.color.slice(1)})`}
                    opacity="0.92"
                  />
                </g>
              ))}

              <circle
                cx={item.badgeGeo.cx}
                cy={item.badgeGeo.cy}
                r={item.badgeR}
                fill={item.color}
                stroke="#171717"
                strokeWidth="2"
              />
              <MotifInlineIcon
                type={item.type}
                cx={item.badgeGeo.cx}
                cy={item.badgeGeo.cy}
                r={item.badgeR}
              />
            </g>
          ))}
        </svg>
      )}

      {cornerBadge && (
        <div
          data-testid="corner-classification-badge"
          data-classification={cornerBadge.classification}
          className="absolute rounded-full flex items-center justify-center font-mono font-extrabold shadow-lg border-2 border-[#171717]"
          style={{
            width: cornerBadge.size,
            height: cornerBadge.size,
            left: cornerBadge.left,
            top: cornerBadge.top,
            backgroundColor: cornerBadge.bg,
            color: cornerBadge.text,
            fontSize: Math.max(9, Math.round(cornerBadge.size * 0.45)),
            lineHeight: 1
          }}
        >
          {cornerBadge.label === 'book' ? (
            <svg viewBox="0 0 24 24" width={cornerBadge.size * 0.56} height={cornerBadge.size * 0.56} fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
              <path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20" />
              <path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z" />
            </svg>
          ) : (
            cornerBadge.label
          )}
        </div>
      )}
    </div>
  );
}
