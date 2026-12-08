import { analyzePgnGame } from './gameAnalysisEngine.js';
import {
  checkDuplicateAnalyses,
  createAnalysis,
  recomputeWeaknessProfile
} from './analysisRepository.js';
import { computeCanonicalFingerprint } from './playerWeaknessML.js';

const API_BASE = import.meta.env?.VITE_API_BASE_URL || '/api';
const SAVED_USERNAMES_KEY = 'chess_weakness_usernames_v1';

export function appendSavedUsername(username, storage = globalThis.localStorage) {
  const clean = typeof username === 'string' ? username.trim() : '';
  if (!clean || !storage) return '';
  try {
    const existingRaw = storage.getItem(SAVED_USERNAMES_KEY) || '';
    const list = existingRaw
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    if (!list.some((s) => s.toLowerCase() === clean.toLowerCase())) {
      list.push(clean);
    }
    const next = list.join(', ');
    storage.setItem(SAVED_USERNAMES_KEY, next);
    return next;
  } catch {
    return clean;
  }
}

export async function fetchBatchCandidateGames({
  platform = 'chesscom',
  username,
  limit = 10,
  timeClass = 'all',
  signal,
  fetchFn = globalThis.fetch,
  checkDuplicatesFn = checkDuplicateAnalyses
} = {}) {
  const cleanUser = typeof username === 'string' ? username.trim() : '';
  if (!cleanUser) {
    throw new Error('Please enter a username.');
  }

  const normalizedPlatform = platform === 'lichess' ? 'lichess' : 'chesscom';
  const safeLimit = Math.min(25, Math.max(1, parseInt(limit, 10) || 10));
  const params = new URLSearchParams({
    limit: String(safeLimit),
    timeClass: String(timeClass || 'all').toLowerCase()
  });

  const endpoint = normalizedPlatform === 'lichess'
    ? `${API_BASE}/lichess/user/${encodeURIComponent(cleanUser)}/games?${params.toString()}`
    : `${API_BASE}/chesscom/user/${encodeURIComponent(cleanUser)}/games?${params.toString()}`;

  const response = await fetchFn(endpoint, { signal });
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    throw new Error(data?.error || `Failed to fetch games (${response.status}).`);
  }

  const rawGames = Array.isArray(data?.games) ? data.games : [];
  const withFingerprints = rawGames
    .filter((g) => g && typeof g.pgn === 'string' && g.pgn.trim())
    .map((g) => ({
      ...g,
      platform: normalizedPlatform,
      fingerprint: computeCanonicalFingerprint({ pgn: g.pgn })
    }));

  const dupResult = withFingerprints.length > 0
    ? await checkDuplicatesFn(withFingerprints.map((g) => ({ fingerprint: g.fingerprint, url: g.url || '' })))
    : { duplicateFingerprints: [], duplicateUrls: [] };

  const dupFpSet = new Set(dupResult?.duplicateFingerprints || []);
  const dupUrlSet = new Set((dupResult?.duplicateUrls || []).map((u) => String(u).toLowerCase()));

  const newGames = [];
  const skippedGames = [];

  for (const game of withFingerprints) {
    const urlLower = String(game.url || '').trim().toLowerCase();
    const isDuplicate = dupFpSet.has(game.fingerprint) || (urlLower && dupUrlSet.has(urlLower));
    if (isDuplicate) {
      skippedGames.push(game);
    } else {
      newGames.push(game);
    }
  }

  return {
    platform: normalizedPlatform,
    username: data?.username || cleanUser,
    totalFetched: withFingerprints.length,
    newGames,
    skippedGames,
    skippedCount: skippedGames.length
  };
}

export async function runBatchImport({
  games = [],
  username = '',
  signal,
  onProgress,
  analyzeFn = analyzePgnGame,
  createAnalysisFn = createAnalysis,
  recomputeFn = recomputeWeaknessProfile,
  storage = globalThis.localStorage
} = {}) {
  const total = games.length;
  const savedAnalyses = [];
  const failedGames = [];
  let cancelled = false;

  for (let i = 0; i < total; i++) {
    if (signal?.aborted) {
      cancelled = true;
      break;
    }

    const game = games[i];
    const opponentName = game.opponent?.username || 'Opponent';
    const baseTitle = `${game.white?.username || 'White'} vs ${game.black?.username || 'Black'}`;

    onProgress?.({
      currentIndex: i,
      total,
      opponentName,
      gameProgress: 0,
      savedCount: savedAnalyses.length,
      failedCount: failedGames.length,
      statusText: `Analyzing game ${i + 1} of ${total} — vs. ${opponentName} · 0%`
    });

    try {
      const report = await analyzeFn(
        game.pgn,
        (prog) => {
          const pct = Math.min(100, Math.max(0, Math.round(prog?.progress ?? 0)));
          onProgress?.({
            currentIndex: i,
            total,
            opponentName,
            gameProgress: pct,
            savedCount: savedAnalyses.length,
            failedCount: failedGames.length,
            statusText: `Analyzing game ${i + 1} of ${total} — vs. ${opponentName} · ${pct}%`
          });
        },
        {
          signal,
          depth: 12,
          deepDepth: 18,
          multiPv: 1,
          deepMultiPv: 2,
          hashMb: 32,
          adaptiveDeepening: true,
          skipBookSearch: true
        }
      );

      if (signal?.aborted) {
        cancelled = true;
        break;
      }

      const saved = await createAnalysisFn({
        title: baseTitle,
        pgn: game.pgn,
        report,
        selectedPly: 0
      });
      savedAnalyses.push(saved);
    } catch (err) {
      if (err?.name === 'AbortError' || signal?.aborted) {
        cancelled = true;
        break;
      }
      failedGames.push({
        game,
        error: err?.message || 'Failed to analyze game.'
      });
    }
  }

  let recomputed = false;
  if (savedAnalyses.length > 0) {
    const updatedUsernames = appendSavedUsername(username, storage);
    try {
      await recomputeFn({ username: updatedUsernames || username });
      recomputed = true;
    } catch {
      // Non-fatal: individual analyses are already saved
    }
  }

  return {
    totalQueued: total,
    savedCount: savedAnalyses.length,
    failedCount: failedGames.length,
    cancelled,
    recomputed,
    savedAnalyses,
    failedGames
  };
}
