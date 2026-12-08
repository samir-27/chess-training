export const USERNAME_REGEX = /^[A-Za-z0-9_-]{1,64}$/;
export const MAX_BATCH_IMPORT_LIMIT = 25;
export const UPSTREAM_TIMEOUT_MS = 15_000;
export const ALLOWED_LICHESS_TIME_CLASSES = new Set([
  'all',
  'rapid',
  'blitz',
  'classical',
  'bullet',
  'correspondence'
]);

export class UpstreamApiError extends Error {
  constructor(message, statusCode = 502) {
    super(message);
    this.name = 'UpstreamApiError';
    this.statusCode = statusCode;
  }
}

export function validateExternalUsername(username, platform = 'External') {
  const clean = typeof username === 'string' ? username.trim() : '';
  if (!clean || !USERNAME_REGEX.test(clean)) {
    throw new UpstreamApiError(
      `Invalid ${platform} username. Use 1–64 alphanumeric, underscore, or hyphen characters.`,
      400
    );
  }
  return clean;
}

export async function fetchWithTimeout(url, options = {}, {
  timeoutMs = UPSTREAM_TIMEOUT_MS,
  fetchFn = globalThis.fetch
} = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetchFn(url, {
      ...options,
      signal: controller.signal
    });
  } catch (err) {
    if (err?.name === 'AbortError') {
      throw new UpstreamApiError('Upstream chess provider timed out. Please try again.', 504);
    }
    throw new UpstreamApiError('Unable to reach upstream chess provider.', 502);
  } finally {
    clearTimeout(timer);
  }
}

export function parseLichessNdjson(ndjsonText, cleanUser) {
  if (!ndjsonText || typeof ndjsonText !== 'string') return [];
  const lowerUser = cleanUser.toLowerCase();
  const lines = ndjsonText
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);

  const games = [];
  for (let i = 0; i < lines.length; i++) {
    let raw;
    try {
      raw = JSON.parse(lines[i]);
    } catch {
      continue;
    }
    if (!raw || typeof raw !== 'object' || !raw.pgn) continue;

    const whiteUser = raw.players?.white?.user?.name || raw.players?.white?.user?.id || 'White';
    const blackUser = raw.players?.black?.user?.name || raw.players?.black?.user?.id || 'Black';
    const isWhite = whiteUser.toLowerCase() === lowerUser;
    const isBlack = blackUser.toLowerCase() === lowerUser;
    const userColor = isBlack && !isWhite ? 'black' : 'white';
    const opponentUser = userColor === 'white' ? blackUser : whiteUser;
    const opponentRating = userColor === 'white'
      ? (raw.players?.black?.rating ?? null)
      : (raw.players?.white?.rating ?? null);
    const userRating = userColor === 'white'
      ? (raw.players?.white?.rating ?? null)
      : (raw.players?.black?.rating ?? null);

    let userResult = 'draw';
    if (raw.winner === 'white') {
      userResult = userColor === 'white' ? 'win' : 'loss';
    } else if (raw.winner === 'black') {
      userResult = userColor === 'black' ? 'win' : 'loss';
    }

    const createdMs = Number(raw.createdAt || raw.lastMoveAt);
    const dateStr = Number.isFinite(createdMs)
      ? new Date(createdMs).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' })
      : '';
    const timeControl = raw.clock
      ? `${raw.clock.initial}+${raw.clock.increment}`
      : (raw.daysPerTurn ? `${raw.daysPerTurn}d` : '');
    const gameUrl = raw.id ? `https://lichess.org/${raw.id}` : '';

    games.push({
      id: raw.id || `lichess-${i}-${createdMs || Date.now()}`,
      platform: 'lichess',
      url: gameUrl,
      white: { username: whiteUser, rating: raw.players?.white?.rating ?? null },
      black: { username: blackUser, rating: raw.players?.black?.rating ?? null },
      userColor,
      opponent: { username: opponentUser, rating: opponentRating },
      userRating,
      userResult,
      timeClass: raw.perf || raw.speed || 'blitz',
      timeControl,
      date: dateStr,
      pgn: raw.pgn
    });
  }

  return games;
}

export async function fetchLichessRecentGames(username, {
  limit = 10,
  timeClass = 'all',
  fetchFn = globalThis.fetch
} = {}) {
  const cleanUser = validateExternalUsername(username, 'Lichess');
  const safeLimit = Math.min(MAX_BATCH_IMPORT_LIMIT, Math.max(1, parseInt(limit, 10) || 10));
  const cleanTimeClass = String(timeClass || 'all').trim().toLowerCase();
  if (!ALLOWED_LICHESS_TIME_CLASSES.has(cleanTimeClass)) {
    throw new UpstreamApiError(`Unsupported Lichess time control filter "${timeClass}".`, 400);
  }

  const params = new URLSearchParams({
    max: String(safeLimit),
    clocks: 'true',
    evals: 'false',
    opening: 'true',
    pgnInJson: 'true'
  });
  if (cleanTimeClass !== 'all') {
    params.set('perfType', cleanTimeClass);
  }

  const url = `https://lichess.org/api/games/user/${encodeURIComponent(cleanUser)}?${params.toString()}`;
  const response = await fetchWithTimeout(
    url,
    {
      headers: {
        Accept: 'application/x-ndjson',
        'User-Agent': 'ChessWizards/1.0 (contact: support@chesswizards.app)'
      }
    },
    { fetchFn }
  );

  if (response.status === 404) {
    throw new UpstreamApiError(`Lichess user "${cleanUser}" was not found.`, 404);
  }
  if (response.status === 403) {
    throw new UpstreamApiError(`Lichess user "${cleanUser}" has a private or restricted profile.`, 403);
  }
  if (response.status === 429) {
    throw new UpstreamApiError('Lichess API rate limit reached. Please wait a moment and try again.', 429);
  }
  if (!response.ok) {
    throw new UpstreamApiError(`Lichess API responded with status ${response.status}.`, 502);
  }

  const text = await response.text();
  const games = parseLichessNdjson(text, cleanUser);
  return {
    username: cleanUser,
    platform: 'lichess',
    games
  };
}
