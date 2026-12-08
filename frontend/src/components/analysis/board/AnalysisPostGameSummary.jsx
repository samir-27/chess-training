import { useEffect, useMemo, useRef, useState } from 'react';
import { BookOpenCheck, ChevronDown, ChevronUp, Loader2, CheckCircle2 } from 'lucide-react';
import {
  buildFallbackPostGameSummary,
  buildPostGameSummaryContext,
  readPostGameSummaryCache,
  writePostGameSummaryCache
} from '../../../services/coachContextBuilder.js';

const sessionSummaryCache = new Map();

export default function AnalysisPostGameSummary({
  analysisResult = null,
  analysisId = null,
  isAnalyzing = false
}) {
  const [expanded, setExpanded] = useState(true);
  const [summary, setSummary] = useState(null);
  const [loading, setLoading] = useState(false);
  const rateLimitedRef = useRef(false);

  const resolvedId = useMemo(() => {
    if (analysisId) return String(analysisId);
    if (analysisResult?.id) return String(analysisResult.id);
    const h = analysisResult?.headers || {};
    const len = analysisResult?.positions?.length || 0;
    return len > 1 ? `${h.white || h.White || 'W'}-${h.black || h.Black || 'B'}-${len}` : null;
  }, [analysisId, analysisResult]);

  const summaryContext = useMemo(
    () => (isAnalyzing ? null : buildPostGameSummaryContext(analysisResult)),
    [analysisResult, isAnalyzing]
  );

  useEffect(() => {
    if (isAnalyzing || !summaryContext || !resolvedId) {
      setSummary(null);
      return undefined;
    }

    const cached = sessionSummaryCache.get(resolvedId) || readPostGameSummaryCache(resolvedId);
    if (cached) {
      sessionSummaryCache.set(resolvedId, cached);
      setSummary(cached);
      setLoading(false);
      return undefined;
    }

    const fallback = buildFallbackPostGameSummary(summaryContext);
    setSummary(fallback);

    if (rateLimitedRef.current) {
      sessionSummaryCache.set(resolvedId, fallback);
      return undefined;
    }

    const controller = new AbortController();
    let active = true;
    setLoading(true);

    const apiBase = import.meta.env?.VITE_API_BASE_URL || '/api';
    fetch(`${apiBase}/coach/summary`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ summaryContext }),
      signal: controller.signal
    })
      .then(async (res) => {
        if (!res.ok) {
          if (res.status === 429) rateLimitedRef.current = true;
          sessionSummaryCache.set(resolvedId, fallback);
          return;
        }
        const data = await res.json();
        if (!active || controller.signal.aborted) return;
        if (data?.story && Array.isArray(data?.takeaways)) {
          sessionSummaryCache.set(resolvedId, data);
          writePostGameSummaryCache(resolvedId, data);
          setSummary(data);
        }
      })
      .catch(() => {
        sessionSummaryCache.set(resolvedId, fallback);
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
      controller.abort();
      setLoading(false);
    };
  }, [isAnalyzing, resolvedId, summaryContext]);

  if (isAnalyzing || !summary) return null;

  return (
    <div
      data-testid="post-game-summary-card"
      className="rounded-2xl bg-[#242424] border border-[#333333] p-3 space-y-2.5 shadow-md text-xs"
    >
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        className="w-full flex items-center justify-between gap-2 text-left cursor-pointer"
        aria-expanded={expanded}
      >
        <div className="flex items-center gap-2 min-w-0">
          <BookOpenCheck size={14} className="text-[#10B981] shrink-0" />
          <span className="font-semibold text-[11px] uppercase tracking-wider text-white">
            Final Game Summary
          </span>
          <span className="px-1.5 py-0.5 rounded bg-[#131313] border border-[#1A1A1A] text-[10px] font-mono text-[#A3A3A3]">
            {summary.source === 'gemini+stockfish' ? 'Gemini + Stockfish' : 'Stockfish + Phase 3B'}
          </span>
          {loading && <Loader2 size={11} className="text-[#FBBF24] animate-spin shrink-0" />}
        </div>
        {expanded ? <ChevronUp size={15} className="text-[#A3A3A3]" /> : <ChevronDown size={15} className="text-[#A3A3A3]" />}
      </button>

      {expanded && (
        <div className="space-y-2.5 pt-1 border-t border-[#333333]">
          <p className="text-[#D4D4D4] text-xs leading-relaxed">
            {summary.story}
          </p>

          {Array.isArray(summary.takeaways) && summary.takeaways.length > 0 && (
            <div className="space-y-1.5">
              <div className="text-[10px] font-semibold uppercase tracking-wider text-[#FBBF24]">
                Key Takeaways
              </div>
              {summary.takeaways.map((item, idx) => (
                <div
                  key={idx}
                  className="flex items-start gap-2 px-2.5 py-2 rounded-[11px] bg-[#131313] border border-[#1A1A1A] shadow-[0_2px_3px_0_#0000008C_inset,0_1px_0_0_#FFFFFF0B] text-[11px] text-[#D4D4D4]"
                >
                  <CheckCircle2 size={13} className="text-[#10B981] shrink-0 mt-0.5" />
                  <span>{item}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
