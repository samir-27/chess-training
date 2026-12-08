import { useEffect, useRef, useState } from 'react';
import {
  X,
  Download,
  AlertCircle,
  CheckCircle2,
  SkipForward,
  StopCircle,
  Loader2,
  BarChart3,
  Globe
} from 'lucide-react';
import {
  fetchBatchCandidateGames,
  runBatchImport
} from '../../services/batchImportService.js';

const SAVED_USERNAMES_KEY = 'chess_weakness_usernames_v1';

function getInitialUsername(fallback = '') {
  if (fallback && fallback.trim()) return fallback.trim();
  try {
    const raw = localStorage.getItem(SAVED_USERNAMES_KEY) || '';
    const first = raw.split(',').map((s) => s.trim()).filter(Boolean)[0];
    if (first) return first;
  } catch {
    // Ignore storage errors
  }
  return '';
}

export default function BatchImportModal({
  isOpen,
  onClose,
  defaultUsername = '',
  onBatchComplete,
  onNavigateInsights,
  showViewInsightsCta = true
}) {
  const [platform, setPlatform] = useState('chesscom'); // 'chesscom' | 'lichess'
  const [username, setUsername] = useState(() => getInitialUsername(defaultUsername));
  const [limit, setLimit] = useState(10);
  const [timeClass, setTimeClass] = useState('all'); // 'all' | 'rapid' | 'blitz' | 'classical'

  const [phase, setPhase] = useState('idle'); // 'idle' | 'fetching' | 'running' | 'done'
  const [error, setError] = useState('');
  const [scanSummary, setScanSummary] = useState(null);
  const [progressInfo, setProgressInfo] = useState(null);
  const [gameStatuses, setGameStatuses] = useState([]);
  const [completionResult, setCompletionResult] = useState(null);

  const abortRef = useRef(null);

  useEffect(() => {
    if (isOpen) {
      setUsername((prev) => prev || getInitialUsername(defaultUsername));
    }
  }, [isOpen, defaultUsername]);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  if (!isOpen) return null;

  const isBusy = phase === 'fetching' || phase === 'running';

  const handleBackdropClick = (e) => {
    if (e.target === e.currentTarget && !isBusy) {
      onClose?.();
    }
  };

  const handleCancelRun = () => {
    abortRef.current?.abort();
  };

  const handleReset = () => {
    setPhase('idle');
    setError('');
    setScanSummary(null);
    setProgressInfo(null);
    setGameStatuses([]);
    setCompletionResult(null);
  };

  const handleStartImport = async (e) => {
    e.preventDefault();
    const cleanUser = username.trim();
    if (!cleanUser) {
      setError('Please enter a Chess.com or Lichess username.');
      return;
    }

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setError('');
    setPhase('fetching');
    setScanSummary(null);
    setProgressInfo(null);
    setGameStatuses([]);
    setCompletionResult(null);

    const mappedTimeClass =
      platform === 'chesscom' && timeClass === 'classical' ? 'daily' : timeClass;

    try {
      const candidates = await fetchBatchCandidateGames({
        platform,
        username: cleanUser,
        limit,
        timeClass: mappedTimeClass,
        signal: controller.signal
      });

      setScanSummary({
        totalFetched: candidates.totalFetched,
        skippedCount: candidates.skippedCount,
        newCount: candidates.newGames.length
      });

      const initialStatuses = [
        ...candidates.newGames.map((g, idx) => ({
          key: g.id || g.fingerprint || `new-${idx}`,
          opponent: g.opponent?.username || 'Opponent',
          timeClass: g.timeClass || '',
          date: g.date || '',
          status: 'queued',
          error: ''
        })),
        ...candidates.skippedGames.map((g, idx) => ({
          key: g.id || g.fingerprint || `skip-${idx}`,
          opponent: g.opponent?.username || 'Opponent',
          timeClass: g.timeClass || '',
          date: g.date || '',
          status: 'skipped',
          error: ''
        }))
      ];
      setGameStatuses(initialStatuses);

      if (candidates.newGames.length === 0) {
        setPhase('done');
        setCompletionResult({
          savedCount: 0,
          skippedCount: candidates.skippedCount,
          failedCount: 0,
          cancelled: false
        });
        return;
      }

      setPhase('running');

      const result = await runBatchImport({
        games: candidates.newGames,
        username: cleanUser,
        signal: controller.signal,
        onProgress: (prog) => {
          setProgressInfo(prog);
          setGameStatuses((prev) =>
            prev.map((item, idx) => {
              if (idx < prog.currentIndex && item.status === 'analyzing') {
                return { ...item, status: 'saved' };
              }
              if (idx === prog.currentIndex) {
                return { ...item, status: 'analyzing' };
              }
              return item;
            })
          );
        }
      });

      const failedSet = new Set(result.failedGames.map((f) => f.game?.id || f.game?.fingerprint));
      const failedMap = new Map(
        result.failedGames.map((f) => [f.game?.id || f.game?.fingerprint, f.error])
      );
      const savedSet = new Set(
        candidates.newGames
          .slice(0, result.savedCount + result.failedCount)
          .filter((g) => !failedSet.has(g.id || g.fingerprint))
          .map((g) => g.id || g.fingerprint)
      );

      setGameStatuses((prev) =>
        prev.map((item) => {
          if (item.status === 'skipped') return item;
          if (failedSet.has(item.key)) {
            return { ...item, status: 'error', error: failedMap.get(item.key) || 'Analysis failed' };
          }
          if (savedSet.has(item.key) || item.status === 'saved') {
            return { ...item, status: 'saved' };
          }
          return { ...item, status: result.cancelled ? 'cancelled' : item.status };
        })
      );

      setCompletionResult({
        savedCount: result.savedCount,
        skippedCount: candidates.skippedCount,
        failedCount: result.failedCount,
        cancelled: result.cancelled
      });
      setPhase('done');

      if (result.savedCount > 0) {
        onBatchComplete?.({ ...result, username: cleanUser, platform });
      }
    } catch (err) {
      if (err?.name === 'AbortError' || controller.signal.aborted) {
        setPhase('idle');
        return;
      }
      setError(err?.message || 'Unable to import games right now.');
      setPhase('idle');
    }
  };

  const overallPercent = (() => {
    if (!progressInfo || !progressInfo.total) return 0;
    const completed = progressInfo.currentIndex + (progressInfo.gameProgress || 0) / 100;
    return Math.min(100, Math.max(0, Math.round((completed / progressInfo.total) * 100)));
  })();

  return (
    <div
      data-testid="batch-import-modal-backdrop"
      onClick={handleBackdropClick}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-3 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="batch-import-title"
    >
      <div
        data-testid="batch-import-modal"
        className="w-full max-w-xl rounded-2xl bg-[#171717] border border-[#333333] shadow-2xl overflow-hidden text-white max-h-[92vh] flex flex-col"
      >
        {/* Header */}
        <div className="bg-[#242424] border-b border-[#333333] px-5 py-4 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="h-9 w-9 rounded-[11px] bg-[#FBBF24]/15 border border-[#FBBF24]/40 flex items-center justify-center text-[#FBBF24] shrink-0">
              <Download size={18} />
            </div>
            <div className="min-w-0">
              <h2 id="batch-import-title" className="font-display text-base font-bold text-white truncate">
                Batch Import Games
              </h2>
              <p className="text-[11px] text-[#A3A3A3] truncate">
                Fetch recent games from Chess.com or Lichess, skip duplicates, and analyze sequentially.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => !isBusy && onClose?.()}
            disabled={isBusy}
            aria-label="Close modal"
            className="p-1.5 rounded-lg text-[#A3A3A3] hover:text-white hover:bg-[#131313] disabled:opacity-40 cursor-pointer transition-colors"
          >
            <X size={18} />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 space-y-4 overflow-y-auto">
          {error && (
            <div
              role="alert"
              data-testid="batch-import-error"
              className="rounded-xl bg-red-500/10 border border-red-500/40 p-3 flex items-start gap-2 text-xs text-red-200"
            >
              <AlertCircle size={15} className="text-red-400 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {/* Controls Form */}
          <form onSubmit={handleStartImport} className="space-y-3.5">
            {/* Platform Toggle */}
            <div className="grid grid-cols-2 gap-1.5 p-1 rounded-[12px] bg-[#131313] border border-[#1A1A1A]">
              <button
                type="button"
                disabled={isBusy}
                onClick={() => setPlatform('chesscom')}
                data-testid="batch-platform-chesscom"
                className={`py-2 px-3 rounded-[9px] text-xs font-semibold flex items-center justify-center gap-1.5 transition-all cursor-pointer disabled:opacity-60 ${
                  platform === 'chesscom'
                    ? 'bg-[#242424] text-[#FBBF24] border border-[#FBBF24]/40 shadow'
                    : 'text-[#A3A3A3] hover:text-white'
                }`}
              >
                <Globe size={14} />
                <span>Chess.com</span>
              </button>
              <button
                type="button"
                disabled={isBusy}
                onClick={() => setPlatform('lichess')}
                data-testid="batch-platform-lichess"
                className={`py-2 px-3 rounded-[9px] text-xs font-semibold flex items-center justify-center gap-1.5 transition-all cursor-pointer disabled:opacity-60 ${
                  platform === 'lichess'
                    ? 'bg-[#242424] text-[#FBBF24] border border-[#FBBF24]/40 shadow'
                    : 'text-[#A3A3A3] hover:text-white'
                }`}
              >
                <Globe size={14} />
                <span>Lichess</span>
              </button>
            </div>

            {/* Username + Count + Time Control */}
            <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
              <div className="sm:col-span-6">
                <label className="block text-[10px] font-semibold uppercase tracking-wider text-[#A3A3A3] mb-1">
                  {platform === 'lichess' ? 'Lichess Username' : 'Chess.com Username'}
                </label>
                <input
                  type="text"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  disabled={isBusy}
                  placeholder={platform === 'lichess' ? 'e.g. DrNykterstein' : 'e.g. Hikaru'}
                  aria-label="Import username"
                  data-testid="batch-username-input"
                  className="w-full px-3 py-2 rounded-[11px] bg-[#131313] border border-[#1A1A1A] shadow-[0_2px_3px_0_#0000008C_inset,0_1px_0_0_#FFFFFF0B] text-xs text-white placeholder:text-[#737373] focus:outline-none focus:border-[#FBBF24]/60 disabled:opacity-60"
                />
              </div>

              <div className="sm:col-span-3">
                <label className="block text-[10px] font-semibold uppercase tracking-wider text-[#A3A3A3] mb-1">
                  Games
                </label>
                <select
                  value={limit}
                  onChange={(e) => setLimit(Number(e.target.value))}
                  disabled={isBusy}
                  aria-label="Number of games"
                  data-testid="batch-limit-select"
                  className="w-full px-2.5 py-2 rounded-[11px] bg-[#131313] border border-[#1A1A1A] text-xs text-white focus:outline-none focus:border-[#FBBF24]/60 disabled:opacity-60 cursor-pointer"
                >
                  <option value={5}>5 games</option>
                  <option value={10}>10 games</option>
                  <option value={15}>15 games</option>
                </select>
              </div>

              <div className="sm:col-span-3">
                <label className="block text-[10px] font-semibold uppercase tracking-wider text-[#A3A3A3] mb-1">
                  Time Control
                </label>
                <select
                  value={timeClass}
                  onChange={(e) => setTimeClass(e.target.value)}
                  disabled={isBusy}
                  aria-label="Time control filter"
                  data-testid="batch-timeclass-select"
                  className="w-full px-2.5 py-2 rounded-[11px] bg-[#131313] border border-[#1A1A1A] text-xs text-white focus:outline-none focus:border-[#FBBF24]/60 disabled:opacity-60 cursor-pointer"
                >
                  <option value="all">All</option>
                  <option value="rapid">Rapid</option>
                  <option value="blitz">Blitz</option>
                  <option value="classical">Classical</option>
                </select>
              </div>
            </div>

            {/* Action Buttons */}
            <div className="flex items-center justify-end gap-2 pt-1">
              {phase === 'running' ? (
                <button
                  type="button"
                  onClick={handleCancelRun}
                  data-testid="batch-cancel-btn"
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-[12px] bg-rose-500/15 border border-rose-500/40 text-rose-300 font-semibold text-xs hover:bg-rose-500/25 cursor-pointer"
                >
                  <StopCircle size={14} />
                  <span>Cancel / Stop</span>
                </button>
              ) : (
                <>
                  {phase === 'done' && (
                    <button
                      type="button"
                      onClick={handleReset}
                      className="px-3.5 py-2 rounded-[12px] bg-[#242424] border border-[#333333] text-xs font-semibold text-[#D4D4D4] hover:text-white cursor-pointer"
                    >
                      Import More
                    </button>
                  )}
                  <button
                    type="submit"
                    disabled={isBusy}
                    data-testid="batch-submit-btn"
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-[12px] bg-[#FBBF24] text-[#17110A] border border-[#FBBF24] font-semibold text-xs hover:brightness-105 disabled:opacity-60 cursor-pointer"
                  >
                    {phase === 'fetching' ? (
                      <>
                        <Loader2 size={14} className="animate-spin" />
                        <span>Scanning Games...</span>
                      </>
                    ) : (
                      <>
                        <Download size={14} />
                        <span>Fetch & Analyze</span>
                      </>
                    )}
                  </button>
                </>
              )}
            </div>
          </form>

          {/* Pre-Scan Summary */}
          {scanSummary && (
            <div
              data-testid="batch-prescan-summary"
              className="rounded-xl bg-[#242424] border border-[#333333] px-3.5 py-2.5 text-xs flex flex-wrap items-center justify-between gap-2"
            >
              <span className="text-[#D4D4D4]">
                Found <strong className="text-white">{scanSummary.totalFetched}</strong> games
                {' · '}
                <strong className="text-[#A3A3A3]">{scanSummary.skippedCount} already analyzed (skipped)</strong>
                {' · '}
                <strong className="text-[#10B981]">{scanSummary.newCount} new to analyze</strong>
              </span>
            </div>
          )}

          {/* Live Progress Bar */}
          {phase === 'running' && progressInfo && (
            <div className="rounded-xl bg-[#242424] border border-[#333333] p-3.5 space-y-2">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="text-white font-medium truncate">{progressInfo.statusText}</span>
                <span className="font-mono text-[#10B981] shrink-0">{overallPercent}%</span>
              </div>
              <div className="w-full h-2 rounded-full bg-[#131313] overflow-hidden">
                <div
                  className="h-full bg-[#10B981] transition-all duration-200"
                  style={{ width: `${overallPercent}%` }}
                />
              </div>
            </div>
          )}

          {/* Completion Banner */}
          {phase === 'done' && completionResult && (
            <div
              data-testid="batch-completion-summary"
              className="rounded-xl bg-[#10B981]/10 border border-[#10B981]/35 p-3.5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3"
            >
              <div className="space-y-0.5 text-xs">
                <div className="font-semibold text-[#10B981] flex items-center gap-1.5">
                  <CheckCircle2 size={15} />
                  <span>
                    {completionResult.cancelled ? 'Batch Stopped (Completed Games Saved)' : 'Batch Import Complete'}
                  </span>
                </div>
                <div className="text-[#D4D4D4] font-mono text-[11px]">
                  Saved: {completionResult.savedCount} · Skipped: {completionResult.skippedCount} · Failed: {completionResult.failedCount}
                </div>
              </div>

              {showViewInsightsCta && (
                <button
                  type="button"
                  onClick={() => {
                    onNavigateInsights?.();
                    onClose?.();
                  }}
                  data-testid="batch-view-insights-btn"
                  className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-[11px] bg-[#10B981] text-[#052E16] font-semibold text-xs hover:brightness-105 cursor-pointer shrink-0"
                >
                  <BarChart3 size={14} />
                  <span>View Insights</span>
                </button>
              )}
            </div>
          )}

          {/* Per-Game Status List */}
          {gameStatuses.length > 0 && (
            <div className="rounded-xl bg-[#131313] border border-[#1A1A1A] max-h-48 overflow-y-auto divide-y divide-[#1F1F1F]">
              {gameStatuses.map((item) => (
                <div key={item.key} className="px-3 py-2 flex items-center justify-between gap-2 text-xs">
                  <div className="min-w-0">
                    <div className="text-white font-medium truncate">
                      vs. {item.opponent}
                    </div>
                    <div className="text-[10px] font-mono text-[#A3A3A3] truncate">
                      {[item.timeClass, item.date].filter(Boolean).join(' · ')}
                      {item.error ? ` — ${item.error}` : ''}
                    </div>
                  </div>
                  <span className="shrink-0 text-[10px] font-mono uppercase px-2 py-0.5 rounded-md border border-[#262626] bg-[#1A1A1A]">
                    {item.status === 'saved' && (
                      <span className="text-[#10B981] flex items-center gap-1">
                        <CheckCircle2 size={11} /> Saved
                      </span>
                    )}
                    {item.status === 'skipped' && (
                      <span className="text-[#A3A3A3] flex items-center gap-1">
                        <SkipForward size={11} /> Skipped
                      </span>
                    )}
                    {item.status === 'analyzing' && (
                      <span className="text-[#FBBF24] flex items-center gap-1">
                        <Loader2 size={11} className="animate-spin" /> Analyzing
                      </span>
                    )}
                    {item.status === 'error' && (
                      <span className="text-rose-400">Error</span>
                    )}
                    {item.status === 'cancelled' && (
                      <span className="text-[#A3A3A3]">Stopped</span>
                    )}
                    {item.status === 'queued' && (
                      <span className="text-[#A3A3A3]">Queued</span>
                    )}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
