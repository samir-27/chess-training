import { useState, useEffect, useRef, useMemo } from 'react';
import { STOCKFISH_SEARCH, StockfishEngine, normalizeSearchOptions } from '../../../services/stockfishEngine.js';

export function useAnalysisEngine({
  engineEnabled = true,
  fen,
  chess,
  isOriginalPosition,
  positions,
  variationCursor,
  frozenLine,
  initialDepth = STOCKFISH_SEARCH.depth,
  initialMultiPv = STOCKFISH_SEARCH.defaultMultiPv,
  initialTimeLimitMs = null
}) {
  const initialOpts = normalizeSearchOptions({
    depth: initialDepth,
    multiPv: initialMultiPv,
    timeLimitMs: initialTimeLimitMs
  });
  const [depth, setDepthState] = useState(initialOpts.depth);
  const [multiPv, setMultiPvState] = useState(initialOpts.multiPv);
  const [timeLimitMs, setTimeLimitMsState] = useState(initialOpts.timeLimitMs);
  const [engineResult, setEngineResult] = useState(null);
  const [engineSearching, setEngineSearching] = useState(false);
  const [analysisCache, setAnalysisCache] = useState(() => new Map());

  const setDepth = (nextDepth) => {
    setDepthState(normalizeSearchOptions({ depth: nextDepth }).depth);
  };
  const setMultiPv = (nextMultiPv) => {
    setMultiPvState(normalizeSearchOptions({ multiPv: nextMultiPv }).multiPv);
  };
  const setTimeLimitMs = (nextTime) => {
    setTimeLimitMsState(normalizeSearchOptions({ timeLimitMs: nextTime }).timeLimitMs);
  };

  const cacheKey = `${fen}|d=${depth}|pv=${multiPv}|t=${timeLimitMs || 0}`;

  const engineRef = useRef(null);
  const searchIdRef = useRef(0);

  // Stockfish worker lifecycle
  useEffect(() => {
    if (!engineEnabled) return undefined;
    let disposed = false;
    queueMicrotask(() => {
      if (disposed) return;
      try {
        engineRef.current = new StockfishEngine();
      } catch {
        engineRef.current = null;
      }
    });

    return () => {
      disposed = true;
      engineRef.current?.close();
      engineRef.current = null;
    };
  }, [engineEnabled]);

  // Current Evaluation computation
  const currentEvaluation = useMemo(() => {
    if (frozenLine && variationCursor === frozenLine.rootPly) {
      return {
        source: 'frozen-line',
        whiteCp: frozenLine.evalCp,
        mate: frozenLine.evalMate,
        depth: frozenLine.depth,
        nodes: null,
        bestMoveUci: null,
        lines: []
      };
    }
    if (isOriginalPosition) {
      const origPos = positions[variationCursor];
      if (origPos) {
        return {
          source: 'report',
          whiteCp: origPos.score,
          mate: origPos.mate,
          depth: origPos.depth || depth,
          nodes: origPos.nodes,
          bestMoveUci: origPos.bestMove?.uci || null,
          lines: origPos.lines || []
        };
      }
    }
    if (chess.isGameOver()) {
      if (chess.isCheckmate()) {
        const whiteSign = chess.turn() === 'w' ? -1 : 1;
        return {
          source: 'terminal',
          whiteCp: whiteSign * 10000,
          mate: 0,
          turn: chess.turn(),
          depth: 0,
          nodes: 0,
          bestMoveUci: null,
          lines: []
        };
      }
      return {
        source: 'terminal',
        whiteCp: 0,
        mate: null,
        isStalemate: chess.isStalemate(),
        isDraw: true,
        turn: chess.turn(),
        depth: 0,
        nodes: 0,
        bestMoveUci: null,
        lines: []
      };
    }
    if (engineResult?.fen === fen && engineResult?.cacheKey === cacheKey) return engineResult;
    if (analysisCache.has(cacheKey)) return analysisCache.get(cacheKey);
    if (frozenLine) {
      return {
        source: 'frozen-line-interim',
        whiteCp: frozenLine.evalCp,
        mate: frozenLine.evalMate,
        depth: frozenLine.depth,
        nodes: null,
        bestMoveUci: null,
        lines: []
      };
    }
    return null;
  }, [frozenLine, isOriginalPosition, positions, variationCursor, depth, chess, engineResult, fen, cacheKey, analysisCache]);

  // Evaluate exploratory or subline positions with Stockfish in background
  useEffect(() => {
    const engine = engineRef.current;
    if (!engineEnabled || !engine || chess.isGameOver() || isOriginalPosition || analysisCache.has(cacheKey)) {
      setEngineSearching(false);
      return undefined;
    }

    const searchId = ++searchIdRef.current;
    const controller = new AbortController();
    let active = true;
    setEngineSearching(true);

    engine.analyze(
      fen,
      controller.signal,
      (partial) => {
        if (!active || searchId !== searchIdRef.current) return;
        setEngineResult({ ...partial, cacheKey });
      },
      { depth, multiPv, timeLimitMs }
    ).then((result) => {
      if (!active || searchId !== searchIdRef.current) return;
      const tagged = { ...result, cacheKey };
      setAnalysisCache((prev) => new Map(prev).set(cacheKey, tagged));
      setEngineResult(tagged);
      setEngineSearching(false);
    }).catch(() => {
      if (active && searchId === searchIdRef.current) setEngineSearching(false);
    });

    return () => {
      active = false;
      controller.abort();
    };
  }, [fen, cacheKey, engineEnabled, depth, multiPv, timeLimitMs, chess, isOriginalPosition, analysisCache]);

  return {
    depth,
    setDepth,
    multiPv,
    setMultiPv,
    timeLimitMs,
    setTimeLimitMs,
    engineSearching,
    currentEvaluation
  };
}
