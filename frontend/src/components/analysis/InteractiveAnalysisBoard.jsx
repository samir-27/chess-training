import { useEffect, useMemo, useRef, useState, useCallback } from 'react';
import { Chessboard } from 'react-chessboard';
import {
  ArrowLeft,
  ArrowLeftRight,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  Settings,
  Share2
} from 'lucide-react';
import {
  createVariationAtPosition,
  createVariationWithLine,
  getVariationMoveList,
  getVariationOriginalPrefixLength,
  getVariationPosition,
  setVariationCursor
} from '../../services/analysisVariation.js';
import { STOCKFISH_SEARCH } from '../../services/stockfishEngine.js';
import { createCommentaryFallback } from '../../services/moveCommentary.js';
import { buildCoachContext, buildFallbackCoachReply } from '../../services/coachContextBuilder.js';
import { lookupBookPosition } from '../../services/openingBookService.js';

// Subcomponents
import AnalysisEvalBar, { formatEvaluation } from './board/AnalysisEvalBar.jsx';
import AnalysisPlayerCard from './board/AnalysisPlayerCard.jsx';
import AnalysisEvalGraph from './board/AnalysisEvalGraph.jsx';
import AnalysisReportSummary from './board/AnalysisReportSummary.jsx';
import AnalysisEngineLines from './board/AnalysisEngineLines.jsx';
import AnalysisMoveList from './board/AnalysisMoveList.jsx';
import AnalysisCoachBanner, {
  buildMoveCoachCacheKey,
  readMoveCoachCache,
  shouldSkipLiveCoachRequest,
  writeMoveCoachCache
} from './board/AnalysisCoachBanner.jsx';
import AnalysisSettingsModal from './board/AnalysisSettingsModal.jsx';
import AnalysisTacticalOverlay from './board/AnalysisTacticalOverlay.jsx';
import AnalysisCriticalMoments from './board/AnalysisCriticalMoments.jsx';
import { buildComprehensiveReport } from '../../services/gameAnalysisEngine.js';

const BOARD_THEME_KEY = 'chess_board_theme_v1';
const BOARD_THEMES = {
  'steel-blue': {
    dark: '#4B7399',
    light: '#EAE9D2',
    lastFrom: 'rgba(16, 185, 129, 0.36)',
    lastTo: 'rgba(16, 185, 129, 0.50)'
  },
  'classic-wood': {
    dark: '#b58863',
    light: '#f0d9b5',
    lastFrom: 'rgba(250, 204, 21, 0.35)',
    lastTo: 'rgba(250, 204, 21, 0.45)'
  }
};

// Custom Hooks
import { useAnalysisEngine } from './hooks/useAnalysisEngine.js';
import { useBoardInteraction } from './hooks/useBoardInteraction.js';

function resolveAutoOrientation(headers = {}, savedChessComUsername = '') {
  const candidates = new Set();
  const addRaw = (raw) => {
    if (!raw) return;
    String(raw)
      .split(',')
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean)
      .forEach((s) => candidates.add(s));
  };
  addRaw(savedChessComUsername);
  try {
    addRaw(localStorage.getItem('chess_weakness_usernames_v1'));
  } catch {
    // Ignore storage errors
  }

  if (candidates.size === 0) return 'white';

  const whiteName = String(headers.white || headers.White || '').trim().toLowerCase();
  const blackName = String(headers.black || headers.Black || '').trim().toLowerCase();
  const matchesWhite = Boolean(whiteName && candidates.has(whiteName));
  const matchesBlack = Boolean(blackName && candidates.has(blackName));

  if (matchesBlack && !matchesWhite) return 'black';
  return 'white';
}

export default function InteractiveAnalysisBoard({
  analysisResult,
  savedChessComUsername = '',
  currentPly,
  onSelectOriginalPly,
  initialVariation = null,
  onResumeChange,
  commentary = [],
  isAnalyzing = false,
  analysisProgress = 0,
  onNewAnalysis,
  engineEnabled = true
}) {
  const positions = analysisResult?.positions || [];
  const headers = analysisResult?.headers || {};
  const [activeSideTab, setActiveSideTab] = useState('report'); // 'report' | 'critical-moments' | 'analysis'
  const [orientation, setOrientation] = useState(() =>
    resolveAutoOrientation(analysisResult?.headers, savedChessComUsername)
  );

  useEffect(() => {
    setOrientation(resolveAutoOrientation(headers, savedChessComUsername));
  }, [analysisResult?.id, analysisResult?.sourcePgn, headers.white, headers.black, savedChessComUsername]);

  const comprehensiveReport = useMemo(() => {
    if (analysisResult?.comprehensive) return analysisResult.comprehensive;
    if (positions.length > 1 && positions.some((p) => p.ply > 0 && p.score !== null)) {
      return buildComprehensiveReport({ ...analysisResult, positions });
    }
    return null;
  }, [analysisResult, positions]);
  const criticalMoments = comprehensiveReport?.criticalMoments || [];
  const [showSettings, setShowSettings] = useState(false);
  const [showBestMoveArrow, setShowBestMoveArrow] = useState(true);
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [boardTheme, setBoardTheme] = useState(() => {
    try {
      const saved = localStorage.getItem(BOARD_THEME_KEY);
      return saved && BOARD_THEMES[saved] ? saved : 'steel-blue';
    } catch {
      return 'steel-blue';
    }
  });
  const handleChangeBoardTheme = useCallback((nextTheme) => {
    if (!BOARD_THEMES[nextTheme]) return;
    setBoardTheme(nextTheme);
    try {
      localStorage.setItem(BOARD_THEME_KEY, nextTheme);
    } catch {
      // Ignore storage errors
    }
  }, []);
  const [copyToast, setCopyToast] = useState('');
  const [boardWidth, setBoardWidth] = useState(460);
  const [frozenLine, setFrozenLine] = useState(null);
  const [liveCoachEntry, setLiveCoachEntry] = useState(null);
  const [coachLoading, setCoachLoading] = useState(false);

  const boardContainerRef = useRef(null);
  const coachCacheRef = useRef(new Map());
  const coachRateLimitedUntilRef = useRef(0);

  // Variation state for exploratory moves
  const [storedVariation, setVariation] = useState(() => {
    if (!initialVariation) return createVariationAtPosition(positions, currentPly);
    try {
      getVariationPosition(initialVariation);
      return initialVariation;
    } catch {
      return createVariationAtPosition(positions, currentPly);
    }
  });

  const variation = useMemo(
    () => (storedVariation && storedVariation.originalPly === currentPly)
      ? storedVariation
      : createVariationAtPosition(positions, currentPly),
    [storedVariation, currentPly, positions]
  );

  const updateVariation = useCallback((updater) => setVariation((current) => {
    const baseVariation = (current && current.originalPly === currentPly)
      ? current
      : createVariationAtPosition(positions, currentPly);
    return updater(baseVariation);
  }), [currentPly, positions]);

  // Dynamic integer board size bounded by container width and viewport height
  useEffect(() => {
    const el = boardContainerRef.current;
    if (!el) return undefined;

    const updateSize = () => {
      const containerW = el.clientWidth;
      const windowW = window.innerWidth;
      const windowH = window.innerHeight;
      const isDesktop = windowW >= 1024;
      // Reserve space for vertical eval bar (28px), gap (10px), and board borders (8px + 2px ring)
      const availableBoardW = Math.max(260, containerW - 48);
      // Reserve space for top/bottom player cards (~110px) and outer padding (~35px)
      const maxAvailableH = isDesktop ? Math.max(280, windowH - 145) : Math.max(260, windowH - 220);
      const cap = isDesktop ? 720 : 480;
      const size = Math.round(Math.max(260, Math.min(availableBoardW, maxAvailableH, cap)));
      setBoardWidth((prev) => (prev === size ? prev : size));
    };

    updateSize();
    const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(updateSize) : null;
    observer?.observe(el);
    window.addEventListener('resize', updateSize);
    return () => {
      observer?.disconnect();
      window.removeEventListener('resize', updateSize);
    };
  }, []);

  const chess = useMemo(() => getVariationPosition(variation), [variation]);
  const fen = chess.fen();
  const moves = useMemo(() => getVariationMoveList(variation), [variation]);
  const originalPrefixLength = getVariationOriginalPrefixLength(variation);
  const isOriginalPosition = variation.cursor <= originalPrefixLength &&
    variation.originalMoves.slice(0, variation.cursor).join(' ') === variation.moves.slice(0, variation.cursor).join(' ');

  // Engine Hook (pause live exploratory search while batch analysis is running)
  const {
    depth,
    setDepth,
    multiPv,
    setMultiPv,
    engineSearching,
    currentEvaluation
  } = useAnalysisEngine({
    engineEnabled: engineEnabled && !isAnalyzing,
    fen,
    chess,
    isOriginalPosition,
    positions,
    variationCursor: variation.cursor,
    frozenLine,
    initialDepth: STOCKFISH_SEARCH.depth
  });

  // Board Interaction Hook (clicks, drag & drop, highlights, sound)
  const {
    optionSquares,
    onSquareClick,
    onSquareRightClick,
    onPieceDrop,
    isDraggablePiece,
    clearSelection
  } = useBoardInteraction({
    chess,
    engineEnabled,
    isAnalyzing,
    soundEnabled,
    updateVariation,
    setFrozenLine
  });

  // Inform parent of resume state
  const lastResumePayloadKeyRef = useRef(null);
  useEffect(() => {
    const isBranch = variation.moves.length > originalPrefixLength;
    const key = `${currentPly}|${fen}|${isBranch ? `${variation.cursor}:${variation.moves.length}` : 'main'}`;
    if (lastResumePayloadKeyRef.current === key) return;
    lastResumePayloadKeyRef.current = key;
    onResumeChange?.({
      selectedPly: currentPly,
      currentFen: fen,
      variation: isBranch ? variation : null
    });
  }, [currentPly, fen, variation.cursor, variation.moves.length, originalPrefixLength, onResumeChange]);

  // Jump to specific game ply
  const handleSelectPly = useCallback((ply) => {
    const targetPly = Math.max(0, Math.min(ply, positions.length - 1));
    onSelectOriginalPly(targetPly);
    setVariation(createVariationAtPosition(positions, targetPly));
    setFrozenLine(null);
    clearSelection();
  }, [positions, onSelectOriginalPly, clearSelection]);

  // Keyboard navigation
  useEffect(() => {
    const handleKeyDown = (event) => {
      const target = event.target;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      if (event.metaKey || event.ctrlKey || event.altKey) {
        return;
      }
      if (['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) {
        event.preventDefault();
      }
      if (event.key === 'ArrowLeft') {
        if (frozenLine) {
          if (variation.cursor > frozenLine.rootPly) {
            updateVariation((current) => setVariationCursor(current, current.cursor - 1));
          } else {
            handleSelectPly(Math.max(0, frozenLine.rootPly - 1));
          }
        } else if (!isOriginalPosition) {
          if (variation.cursor > 0) {
            updateVariation((current) => setVariationCursor(current, current.cursor - 1));
          }
        } else if (currentPly > 0) {
          handleSelectPly(currentPly - 1);
        }
      } else if (event.key === 'ArrowRight') {
        if (frozenLine || !isOriginalPosition) {
          if (variation.cursor < variation.moves.length) {
            updateVariation((current) => setVariationCursor(current, current.cursor + 1));
          }
        } else if (currentPly < positions.length - 1) {
          handleSelectPly(currentPly + 1);
        }
      } else if (event.key === 'Home') {
        if (frozenLine) {
          updateVariation((current) => setVariationCursor(current, frozenLine.rootPly));
        } else {
          handleSelectPly(0);
        }
      } else if (event.key === 'End') {
        if (frozenLine || !isOriginalPosition) {
          updateVariation((current) => setVariationCursor(current, variation.moves.length));
        } else {
          handleSelectPly(positions.length - 1);
        }
      } else if (event.key === 'f' || event.key === 'F') {
        setOrientation((o) => (o === 'white' ? 'black' : 'white'));
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [frozenLine, variation, isOriginalPosition, currentPly, positions.length, handleSelectPly, updateVariation]);

  // Players
  const whiteName = headers.White || headers.white || 'White';
  const whiteElo = headers.WhiteElo || headers.whiteElo || '';
  const blackName = headers.Black || headers.black || 'Black';
  const blackElo = headers.BlackElo || headers.blackElo || '';

  const topPlayer = orientation === 'white'
    ? { name: blackName, elo: blackElo, color: 'b' }
    : { name: whiteName, elo: whiteElo, color: 'w' };
  const bottomPlayer = orientation === 'white'
    ? { name: whiteName, elo: whiteElo, color: 'w' }
    : { name: blackName, elo: blackElo, color: 'b' };

  // AI Coach Commentary for currently viewed position
  const activeCommentaryText = useMemo(() => {
    if (isAnalyzing) return `Analyzing game with local engine (${analysisProgress}%)...`;
    if (frozenLine) {
      const stepIdx = variation.cursor - frozenLine.rootPly;
      if (stepIdx <= 0) {
        return `Exploring engine line (${frozenLine.evalText}). At root position. Step forward with → to view recommended continuation.`;
      }
      return `Exploring engine line (${frozenLine.evalText}): Move ${stepIdx} of ${frozenLine.sanMoves.length}. Use ← / → to step through line or click 'Return to Game'.`;
    }
    if (variation.cursor === 0) return 'Starting position. Navigate through moves to see accuracy and engine lines.';

    const existing = commentary.find((c) => c.ply === variation.cursor);
    if (existing?.text) return existing.text;

    const currentPos = positions[variation.cursor];
    if (currentPos) {
      const beforePos = positions[variation.cursor - 1];
      const secondLine = beforePos?.lines?.[1];
      const playedMotifs = comprehensiveReport?.tacticalSummary?.motifsPlayed
        ?.find((entry) => entry.ply === variation.cursor)?.motifDetails || [];
      const missedMotifs = comprehensiveReport?.tacticalSummary?.motifsMissed
        ?.find((entry) => entry.ply === variation.cursor)?.motifDetails || [];
      const fallback = createCommentaryFallback({
        ply: currentPos.ply,
        moveNumber: currentPos.moveNumber,
        isWhite: currentPos.isWhite,
        classification: currentPos.classification,
        cpLoss: currentPos.cpLoss,
        playedMove: { san: currentPos.san, uci: currentPos.uci },
        bestMove: currentPos.bestMove || { san: 'N/A' },
        fenAfter: currentPos.fen,
        refutationLine: (currentPos.lines?.[0]?.continuationSan || []).slice(0, 5),
        bestLine: (beforePos?.lines?.[0]?.continuationSan || []).slice(0, 5),
        secondBestLine: secondLine ? {
          san: secondLine.continuationSan?.[0] || secondLine.san || null,
          moves: (secondLine.continuationSan || []).slice(0, 4)
        } : null,
        motifDetails: [...playedMotifs, ...missedMotifs],
        verifiedFindings: {
          missedWinningMate: currentPos.missedTactic,
          hangingPieces: currentPos.hangingPieces || [],
          defendedCheck: currentPos.inCheckBefore && currentPos.bestMove?.uci === currentPos.uci
        }
      });
      if (fallback) return fallback;
    }
    return 'Analysis completed. Review the engine evaluation and move classification.';
  }, [isAnalyzing, analysisProgress, frozenLine, variation.cursor, commentary, positions]);

  const currentPos = isOriginalPosition ? positions[variation.cursor] : null;
  const playedMotifDetails = useMemo(() => {
    if (!isOriginalPosition || frozenLine || variation.cursor <= 0) return [];
    const comp = analysisResult?.comprehensive;
    const list = comp?.tacticalSummary?.motifsPlayed || comp?.tacticalMotifs?.motifsPlayed;
    if (!Array.isArray(list)) return [];
    const entry = list.find((m) => m.ply === variation.cursor);
    return Array.isArray(entry?.motifDetails) ? entry.motifDetails : [];
  }, [isOriginalPosition, frozenLine, variation.cursor, analysisResult]);
  const currentCoachContext = useMemo(() => {
    if (isAnalyzing) return null;
    try {
      return buildCoachContext({
        analysisResult,
        ply: variation.cursor,
        fen,
        isExploratoryBranch: !isOriginalPosition,
        currentEvaluation
      });
    } catch {
      return null;
    }
  }, [isAnalyzing, analysisResult, variation.cursor, fen, isOriginalPosition, currentEvaluation]);

  const currentBestMoveSan = currentCoachContext?.focusedPosition?.bestMove?.san
    || currentCoachContext?.focusedPosition?.topCandidates?.[0]?.movesSan?.[0]
    || currentPos?.bestMove?.san
    || null;
  const currentMotifs = useMemo(() => {
    const vm = currentCoachContext?.focusedPosition?.verifiedMotifs;
    if (!vm) return [];
    return [...new Set([...(vm.played || []), ...(vm.missed || [])])];
  }, [currentCoachContext]);

  const coachCacheKey = useMemo(() => buildMoveCoachCacheKey({
    analysisId: analysisResult?.id || `${headers.White || headers.white || 'W'}-${headers.Black || headers.black || 'B'}-${positions.length}`,
    ply: variation.cursor,
    fen
  }), [analysisResult?.id, headers.White, headers.white, headers.Black, headers.black, positions.length, variation.cursor, fen]);

  // Live Per-Move Chess Coach: instant cache/fallback + 500ms debounced Gemini enrichment for non-book plies
  useEffect(() => {
    const cached = coachCacheRef.current.get(coachCacheKey) || readMoveCoachCache(coachCacheKey);
    if (cached) {
      coachCacheRef.current.set(coachCacheKey, cached);
      setLiveCoachEntry(cached);
      setCoachLoading(false);
      return undefined;
    }

    // Immediate deterministic Stockfish + Phase 3B fallback while uncached
    let fallbackEntry = null;
    if (variation.cursor > 0 && !isAnalyzing) {
      try {
        const ctx = buildCoachContext({
          analysisResult,
          ply: variation.cursor,
          fen,
          isExploratoryBranch: !isOriginalPosition,
          currentEvaluation
        });
        const question = isOriginalPosition && currentPos?.san
          ? `Explain why ${currentPos.san} was played and what the key idea or better move is.`
          : 'Explain the current position based on the engine evaluation.';
        const reply = buildFallbackCoachReply({ question, context: ctx });
        if (reply?.answer) {
          fallbackEntry = {
            answer: reply.answer,
            concept: reply.concept || null,
            takeaway: reply.takeaway || null,
            source: 'stockfish'
          };
        }
      } catch {
        // Keep activeCommentaryText fallback
      }
    }
    setLiveCoachEntry(fallbackEntry);

    if (
      Date.now() < coachRateLimitedUntilRef.current ||
      shouldSkipLiveCoachRequest({
        isAnalyzing,
        variationCursor: variation.cursor,
        isOriginalPosition,
        currentPosition: currentPos,
        currentEvaluation
      })
    ) {
      if (fallbackEntry) {
        coachCacheRef.current.set(coachCacheKey, fallbackEntry);
      }
      setCoachLoading(false);
      return undefined;
    }

    const controller = new AbortController();
    let active = true;
    const timer = setTimeout(async () => {
      if (!active) return;
      setCoachLoading(true);
      try {
        const context = buildCoachContext({
          analysisResult,
          ply: variation.cursor,
          fen,
          isExploratoryBranch: !isOriginalPosition,
          currentEvaluation
        });
        const question = isOriginalPosition && currentPos?.san
          ? `Coach this move (${currentPos.san}) concisely using the Stockfish evidence and best alternative.`
          : 'Coach this exploratory position concisely using the Stockfish evaluation and top lines.';
        const apiBase = import.meta.env?.VITE_API_BASE_URL || '/api';
        const res = await fetch(`${apiBase}/coach/chat`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ question, context, history: [] }),
          signal: controller.signal
        });
        if (!res.ok) {
          if (res.status === 429) {
            coachRateLimitedUntilRef.current = Date.now() + 60_000;
          }
          if (fallbackEntry) {
            coachCacheRef.current.set(coachCacheKey, fallbackEntry);
          }
          return;
        }
        const response = await res.json();
        if (!active || controller.signal.aborted) return;
        if (response?.answer) {
          const entry = {
            answer: response.answer,
            concept: response.concept || null,
            takeaway: response.takeaway || null,
            source: response.source || 'gemini+stockfish'
          };
          coachCacheRef.current.set(coachCacheKey, entry);
          writeMoveCoachCache(coachCacheKey, entry);
          setLiveCoachEntry(entry);
        }
      } catch {
        // Silently retain deterministic Stockfish fallback on 429 rate limits, aborts, or network failures
      } finally {
        if (active) setCoachLoading(false);
      }
    }, 500);

    return () => {
      active = false;
      clearTimeout(timer);
      controller.abort();
      setCoachLoading(false);
    };
  }, [coachCacheKey, isAnalyzing, variation.cursor, isOriginalPosition, currentPos, currentEvaluation, analysisResult, fen]);

  // Opening detection
  const gameOpening = useMemo(() => {
    for (let ply = Math.min(positions.length - 1, 30); ply >= 0; ply--) {
      const pos = positions[ply];
      if (pos?.fen) {
        const bookEntry = lookupBookPosition(pos.fen);
        if (bookEntry) return bookEntry;
      }
    }
    return null;
  }, [positions]);

  const currentOpeningName = useMemo(() => {
    const bookEntry = lookupBookPosition(fen);
    if (bookEntry) return `${bookEntry.eco} · ${bookEntry.name}`;
    if (variation.cursor <= 20 && gameOpening) return `${gameOpening.eco} · ${gameOpening.name}`;
    return null;
  }, [fen, variation.cursor, gameOpening]);

  // Copy PGN/FEN to clipboard
  const handleShare = () => {
    const text = headers.FEN ? `${fen}` : analysisResult?.sourcePgn || fen;
    navigator.clipboard?.writeText(text);
    setCopyToast('Copied to clipboard!');
    setTimeout(() => setCopyToast(''), 2500);
  };

  const activeTheme = BOARD_THEMES[boardTheme] || BOARD_THEMES['steel-blue'];

  // Last move square highlights
  const lastMoveHighlight = useMemo(() => {
    if (!variation.cursor || !variation.moves[variation.cursor - 1]) return {};
    const uci = variation.moves[variation.cursor - 1];
    const from = uci.slice(0, 2);
    const to = uci.slice(2, 4);
    return {
      [from]: { backgroundColor: activeTheme.lastFrom },
      [to]: { backgroundColor: activeTheme.lastTo }
    };
  }, [variation, activeTheme]);

  // Subline exploration handler
  const handleExploreLine = (line, extracted, stepIndex = 0) => {
    if (!extracted.moves.length) return;
    const newVar = createVariationWithLine(variation, extracted.moves);
    const targetCursor = variation.cursor + Math.min(stepIndex + 1, extracted.moves.length);
    setVariation(setVariationCursor(newVar, targetCursor));
    setFrozenLine({
      rootPly: variation.cursor,
      evalText: formatEvaluation(line),
      evalCp: line.whiteCp ?? line.cp ?? 0,
      evalMate: line.mate ?? null,
      depth: line.depth || depth,
      sanMoves: extracted.sanList,
      uciMoves: extracted.moves
    });
  };

  return (
    <div className="w-full min-h-0 lg:h-[calc(100vh-2rem)] lg:max-h-[calc(100vh-2rem)] flex flex-col px-1 sm:px-2 py-2 lg:py-2 text-white">
      {/* Toast Notification */}
      {copyToast && (
        <div className="fixed top-16 right-6 z-50 px-4 py-2 rounded-[12px] bg-[#10B981] text-[#0A0A0A] text-xs font-semibold shadow-2xl animate-fade-in">
          {copyToast}
        </div>
      )}

      {/* Main Responsive Grid Container */}
      <div className="w-full lg:h-full grid grid-cols-1 lg:grid-cols-[minmax(0,1.35fr)_minmax(420px,460px)] xl:grid-cols-[minmax(0,1.4fr)_minmax(440px,480px)] gap-4 lg:gap-5 items-start lg:overflow-hidden">
        
        {/* ================= LEFT COLUMN: CHESSBOARD ================= */}
        <div className="w-full lg:h-full lg:sticky lg:top-4 flex flex-col justify-center items-center">
          {/* Top Player (Opponent) */}
          <AnalysisPlayerCard
            player={topPlayer}
            isTurn={chess.turn() === topPlayer.color}
            colorScheme="amber"
            className="mb-3"
          />

          {/* Board Container + Eval Bar */}
          <div className="w-full flex items-center justify-center gap-2.5" ref={boardContainerRef}>
            {/* Vertical Evaluation Bar */}
            <div
              className="w-7 shrink-0 rounded-lg bg-slate-950 border border-slate-700/80 overflow-hidden relative shadow-xl"
              style={{ height: boardWidth }}
            >
              <AnalysisEvalBar currentEvaluation={currentEvaluation} orientation={orientation} />
            </div>

            {/* Chessboard Area */}
            <div
              data-testid="chessboard-frame"
              data-board-theme={boardTheme}
              className="shrink-0 overflow-hidden rounded-2xl border-4 border-[#242424] ring-1 ring-white/10 shadow-2xl"
              style={{ backgroundColor: activeTheme.dark }}
            >
              <div className="relative" style={{ width: boardWidth, height: boardWidth }}>
                <Chessboard
                  position={fen}
                  boardWidth={boardWidth}
                  boardOrientation={orientation}
                  arePiecesDraggable={engineEnabled && !isAnalyzing && !chess.isGameOver()}
                  isDraggablePiece={isDraggablePiece}
                  autoPromoteToQueen={true}
                  customDarkSquareStyle={{ backgroundColor: activeTheme.dark }}
                  customLightSquareStyle={{ backgroundColor: activeTheme.light }}
                  customSquareStyles={{ ...lastMoveHighlight, ...optionSquares }}
                  customArrows={showBestMoveArrow && currentEvaluation?.bestMoveUci
                    ? [[currentEvaluation.bestMoveUci.slice(0, 2), currentEvaluation.bestMoveUci.slice(2, 4), '#10b981']]
                    : []}
                  onPieceDrop={onPieceDrop}
                  onSquareClick={onSquareClick}
                  onSquareRightClick={onSquareRightClick}
                  animationDuration={120}
                />
                <AnalysisTacticalOverlay
                  boardWidth={boardWidth}
                  orientation={orientation}
                  motifDetails={playedMotifDetails}
                  destinationSquare={isOriginalPosition && !frozenLine ? (currentPos?.to || null) : null}
                  classification={isOriginalPosition && !frozenLine ? (currentPos?.classification || null) : null}
                  showClassificationBadge={Boolean(isOriginalPosition && !frozenLine && variation.cursor > 0 && currentPos?.classification)}
                />
              </div>
            </div>
          </div>

          {/* Bottom Player (Self) */}
          <AnalysisPlayerCard
            player={bottomPlayer}
            isTurn={chess.turn() === bottomPlayer.color}
            colorScheme="sky"
            className="mt-1.5"
          />
        </div>

        {/* ================= RIGHT COLUMN: ANALYSIS SIDEBAR ================= */}
        <div className="w-full lg:h-full lg:max-h-full flex flex-col bg-[#242424] border border-[#333333] rounded-2xl p-3 sm:p-3.5 shadow-2xl lg:overflow-hidden">
          {/* Header Action: Game Analysis Button */}
          <div className="w-full mb-2">
            <button
              type="button"
              onClick={onNewAnalysis}
              className="w-full py-2.5 px-4 rounded-[12px] bg-[#FBBF24] hover:brightness-105 active:scale-[0.98] text-[#17110A] border border-[#FBBF24] font-semibold text-sm tracking-wide shadow-lg shadow-[#FBBF24]/15 transition-all text-center cursor-pointer"
            >
              Game Analysis
            </button>
          </div>

          {/* Quick Action Icons Row */}
          <div className="flex items-center justify-between px-2 py-1 mb-2 bg-[#131313] rounded-[11px] border border-[#1A1A1A] shadow-[0_2px_3px_0_#0000008C_inset,0_1px_0_0_#FFFFFF0B] text-[#D4D4D4]">
            <button
              type="button"
              onClick={onNewAnalysis}
              className="p-1.5 hover:text-white hover:bg-[#242424] rounded-lg transition-colors cursor-pointer active:scale-95"
              title="New Analysis / Load Game"
            >
              <ArrowLeft size={18} />
            </button>
            <button
              type="button"
              onClick={() => setOrientation((o) => o === 'white' ? 'black' : 'white')}
              className="p-1.5 hover:text-white hover:bg-[#242424] rounded-lg transition-colors cursor-pointer active:scale-95"
              title="Flip Board"
            >
              <ArrowLeftRight size={18} />
            </button>
            <button
              type="button"
              onClick={() => setShowSettings(!showSettings)}
              className="p-1.5 hover:text-white hover:bg-[#242424] rounded-lg transition-colors cursor-pointer active:scale-95"
              title="Board Settings"
            >
              <Settings size={18} />
            </button>
            <button
              type="button"
              onClick={handleShare}
              className="p-1.5 hover:text-white hover:bg-[#242424] rounded-lg transition-colors cursor-pointer active:scale-95"
              title="Share / Copy PGN"
            >
              <Share2 size={18} />
            </button>
          </div>

          {/* Settings Popover */}
          <AnalysisSettingsModal
            showSettings={showSettings}
            onClose={() => setShowSettings(false)}
            showBestMoveArrow={showBestMoveArrow}
            onToggleBestMoveArrow={() => setShowBestMoveArrow(!showBestMoveArrow)}
            soundEnabled={soundEnabled}
            onToggleSound={() => setSoundEnabled(!soundEnabled)}
            boardTheme={boardTheme}
            onChangeBoardTheme={handleChangeBoardTheme}
            depth={depth}
            onChangeDepth={setDepth}
            multiPv={multiPv}
            onChangeMultiPv={setMultiPv}
          />

          {/* Three Main Tabs: Report | Critical Moments | Analysis */}
          <div className="grid grid-cols-3 gap-1 p-1 mb-2.5 bg-[#131313] rounded-[11px] border border-[#1A1A1A] shadow-[0_2px_3px_0_#0000008C_inset,0_1px_0_0_#FFFFFF0B] text-xs font-semibold text-center">
            <button
              type="button"
              onClick={() => setActiveSideTab('report')}
              className={`py-2 px-1 rounded-[9px] transition-all cursor-pointer truncate ${
                activeSideTab === 'report'
                  ? 'bg-[#262626] text-[#FBBF24] border border-[#FBBF24]/40 shadow'
                  : 'text-[#A3A3A3] hover:text-white'
              }`}
            >
              Report
            </button>
            <button
              type="button"
              onClick={() => setActiveSideTab('critical-moments')}
              className={`py-2 px-1 rounded-[9px] transition-all cursor-pointer flex items-center justify-center gap-1 min-w-0 ${
                activeSideTab === 'critical-moments'
                  ? 'bg-[#262626] text-[#FBBF24] border border-[#FBBF24]/40 shadow'
                  : 'text-[#A3A3A3] hover:text-white'
              }`}
            >
              <span className="truncate">Critical Moments</span>
              <span className="px-1.5 py-0.2 rounded-full bg-[#171717] border border-[#333333] text-[10px] font-mono text-[#D4D4D4] shrink-0">
                {criticalMoments.length}
              </span>
            </button>
            <button
              type="button"
              onClick={() => setActiveSideTab('analysis')}
              className={`py-2 px-1 rounded-[9px] transition-all cursor-pointer truncate ${
                activeSideTab === 'analysis'
                  ? 'bg-[#262626] text-[#FBBF24] border border-[#FBBF24]/40 shadow'
                  : 'text-[#A3A3A3] hover:text-white'
              }`}
            >
              Analysis
            </button>
          </div>

          {/* Live Per-Move Chess Coach */}
          <AnalysisCoachBanner
            isAnalyzing={isAnalyzing}
            analysisProgress={analysisProgress}
            frozenLine={frozenLine}
            variationCursor={variation.cursor}
            currentPosition={positions[variation.cursor]}
            commentaryText={liveCoachEntry?.answer || activeCommentaryText}
            coachConcept={liveCoachEntry?.concept || null}
            coachTakeaway={liveCoachEntry?.takeaway || null}
            coachSource={liveCoachEntry?.source || 'stockfish'}
            coachLoading={coachLoading}
            bestMoveSan={currentBestMoveSan}
            motifs={currentMotifs}
          />

          {/* Middle Scrollable Section */}
          <div className="lg:flex-1 lg:min-h-0 lg:overflow-y-auto space-y-3 lg:pr-1 scrollbar-thin scrollbar-thumb-slate-700">
            {/* TAB 1: REPORT */}
            {activeSideTab === 'report' && (
              <div className="space-y-3">
                <AnalysisEvalGraph
                  positions={positions}
                  currentPly={variation.cursor}
                  onSelectPly={handleSelectPly}
                />
                <AnalysisReportSummary
                  positions={positions}
                  analysisResult={analysisResult}
                  gameOpening={gameOpening}
                  currentPly={variation.cursor}
                  isOriginalPosition={isOriginalPosition}
                  isAnalyzing={isAnalyzing}
                  onSelectPly={handleSelectPly}
                />
              </div>
            )}

            {/* TAB 2: CRITICAL MOMENTS */}
            {activeSideTab === 'critical-moments' && (
              <div className="space-y-3">
                <AnalysisCriticalMoments
                  moments={criticalMoments}
                  currentPly={variation.cursor}
                  isOriginalPosition={isOriginalPosition}
                  onSelectPly={handleSelectPly}
                />
              </div>
            )}

            {/* TAB 3: ANALYSIS */}
            {activeSideTab === 'analysis' && (
              <div className="space-y-3">
                <AnalysisEngineLines
                  frozenLine={frozenLine}
                  currentOpeningName={currentOpeningName}
                  depth={depth}
                  engineVersion={currentEvaluation?.engineVersion || analysisResult?.engine?.version || analysisResult?.engine?.name || ''}
                  engineSearching={engineSearching}
                  currentEvaluation={currentEvaluation}
                  variationCursor={variation.cursor}
                  fen={fen}
                  onExploreLine={handleExploreLine}
                  onReturnToGame={() => {
                    handleSelectPly(frozenLine.rootPly);
                    setFrozenLine(null);
                  }}
                  onSetVariationCursor={(cursor) =>
                    updateVariation((c) => setVariationCursor(c, cursor))
                  }
                />
                <AnalysisMoveList
                  positions={positions}
                  variation={variation}
                  originalPrefixLength={originalPrefixLength}
                  isOriginalPosition={isOriginalPosition}
                  moves={moves}
                  currentPly={currentPly}
                  onSelectPly={handleSelectPly}
                  onSetVariationCursor={(cursor) =>
                    updateVariation((c) => setVariationCursor(c, cursor))
                  }
                  onReturnToGame={() => handleSelectPly(currentPly)}
                />
              </div>
            )}
          </div>

          {/* Bottom Stepper Navigation */}
          <div className="mt-3 pt-2.5 border-t border-[#333333] flex items-center justify-between text-[#D4D4D4]">
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => {
                  if (frozenLine) updateVariation((c) => setVariationCursor(c, frozenLine.rootPly));
                  else handleSelectPly(0);
                }}
                disabled={frozenLine ? variation.cursor <= frozenLine.rootPly : variation.cursor === 0}
                className="p-1.5 rounded-lg hover:bg-slate-800 disabled:opacity-30 disabled:hover:bg-transparent transition-colors cursor-pointer"
                title="First move (Home)"
              >
                <ChevronsLeft size={18} />
              </button>
              <button
                type="button"
                onClick={() => {
                  if (frozenLine) {
                    if (variation.cursor > frozenLine.rootPly) {
                      updateVariation((c) => setVariationCursor(c, c.cursor - 1));
                    } else {
                      handleSelectPly(Math.max(0, frozenLine.rootPly - 1));
                    }
                  } else if (!isOriginalPosition) {
                    if (variation.cursor > 0) {
                      updateVariation((c) => setVariationCursor(c, c.cursor - 1));
                    }
                  } else if (currentPly > 0) {
                    handleSelectPly(currentPly - 1);
                  }
                }}
                disabled={frozenLine ? false : variation.cursor === 0}
                className="p-1.5 rounded-lg hover:bg-slate-800 disabled:opacity-30 disabled:hover:bg-transparent transition-colors cursor-pointer"
                title="Previous move (←)"
              >
                <ChevronLeft size={18} />
              </button>
            </div>

            <div className="text-center font-mono text-xs text-slate-300">
              <span className="font-bold text-white">
                {frozenLine
                  ? `Subline ${variation.cursor - frozenLine.rootPly}/${frozenLine.sanMoves.length}`
                  : `Ply ${variation.cursor} of ${positions.length - 1}`}
              </span>
            </div>

            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => {
                  if (frozenLine || !isOriginalPosition) {
                    if (variation.cursor < variation.moves.length) {
                      updateVariation((c) => setVariationCursor(c, c.cursor + 1));
                    }
                  } else if (currentPly < positions.length - 1) {
                    handleSelectPly(currentPly + 1);
                  }
                }}
                disabled={frozenLine ? variation.cursor >= variation.moves.length : variation.cursor >= positions.length - 1}
                className="p-1.5 rounded-lg hover:bg-slate-800 disabled:opacity-30 disabled:hover:bg-transparent transition-colors cursor-pointer"
                title="Next move (→)"
              >
                <ChevronRight size={18} />
              </button>
              <button
                type="button"
                onClick={() => {
                  if (frozenLine || !isOriginalPosition) {
                    updateVariation((c) => setVariationCursor(c, variation.moves.length));
                  } else {
                    handleSelectPly(positions.length - 1);
                  }
                }}
                disabled={frozenLine ? variation.cursor >= variation.moves.length : variation.cursor >= positions.length - 1}
                className="p-1.5 rounded-lg hover:bg-slate-800 disabled:opacity-30 disabled:hover:bg-transparent transition-colors cursor-pointer"
                title="Last move (End)"
              >
                <ChevronsRight size={18} />
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
