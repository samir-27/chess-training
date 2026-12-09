/**
 * Hybrid Free Lichess API Layer:
 * - Opening / Early Middlegame (plies 1..30): Lichess Cloud Eval
 * - Endgames (<= 7 pieces): Lichess Syzygy Tablebase
 *
 * Strictly browser-only unless a custom `fetchFn` is injected for tests.
 * Normalizes all evaluations into our internal White-normalized perspective
 * (`whiteCp`, `mate`), matching `stockfishEngine.js`.
 */

const CLOUD_EVAL_URL = 'https://lichess.org/api/cloud-eval';
const TABLEBASE_URL = 'https://tablebase.lichess.ovh/standard';
const DEFAULT_TIMEOUT_MS = 1500;
const MAX_CACHE_ENTRIES = 1000;

const CASTLING_UCI_MAP = Object.freeze({
  e1h1: 'e1g1',
  e1a1: 'e1c1',
  e8h8: 'e8g8',
  e8a8: 'e8c8'
});

/**
 * Converts Lichess king-to-rook castling UCI (e.g. e8h8, e1a1) to standard
 * chess.js UCI (e8g8, e1c1) when the moving piece on `from` is a King.
 */
export function normalizeCastlingUci(uci, boardOrFen) {
  if (!uci || typeof uci !== 'string') return uci;
  const mapped = CASTLING_UCI_MAP[uci];
  if (!mapped) return uci;
  try {
    const pieceChar = typeof boardOrFen === 'string'
      ? null
      : boardOrFen?.get?.(uci.slice(0, 2))?.type;
    if (pieceChar === 'k') return mapped;
    if (typeof boardOrFen === 'string') {
      const fromSq = uci.slice(0, 2);
      // Fast check: e1/e8 castling only applies when king is on e1/e8
      if (fromSq === 'e1' || fromSq === 'e8') return mapped;
    }
  } catch {
    // Ignore
  }
  return uci;
}

const evalCache = new Map();
let cloudQueue = Promise.resolve();

export function normalizeFenKey(fen) {
  if (!fen || typeof fen !== 'string') return '';
  const parts = fen.trim().split(/\s+/);
  return parts.slice(0, 4).join(' ');
}

export function countPiecesFromFen(fen) {
  if (!fen || typeof fen !== 'string') return 32;
  const placement = fen.trim().split(/\s+/)[0] || '';
  let count = 0;
  for (const ch of placement) {
    if (/[pnbrqkPNBRQK]/.test(ch)) count++;
  }
  return count;
}

export function clearLichessEvalCache() {
  evalCache.clear();
}

export function createHybridEvalSession() {
  return {
    cloudDisabled: false,
    tablebaseDisabled: false
  };
}

function setBoundedCache(key, value) {
  if (evalCache.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = evalCache.keys().next().value;
    if (oldestKey !== undefined) evalCache.delete(oldestKey);
  }
  evalCache.set(key, value);
}

/**
 * Converts a White-normalized evaluation into side-to-move perspective.
 */
export function toSideToMoveEval({ whiteCp, mate = null }, turn = 'w') {
  const sign = turn === 'b' ? -1 : 1;
  return {
    cp: whiteCp != null ? whiteCp * sign : null,
    mate: mate != null ? mate * sign : null
  };
}

/**
 * Normalizes Lichess Cloud Eval JSON (which is always White's perspective)
 * into our internal White-normalized Stockfish result format.
 */
export function normalizeCloudEvalResponse(data, fen) {
  if (!data || !Array.isArray(data.pvs) || data.pvs.length === 0) return null;
  const pv0 = data.pvs[0];
  const movesStr = typeof pv0.moves === 'string' ? pv0.moves.trim() : '';
  const pv = (movesStr ? movesStr.split(/\s+/) : []).map((u, idx) =>
    idx === 0 ? normalizeCastlingUci(u, fen) : u
  );
  if (pv.length === 0 && pv0.cp === undefined && pv0.mate === undefined) return null;

  const rawMate = pv0.mate !== undefined && pv0.mate !== null ? Number(pv0.mate) : null;
  const rawCp = pv0.cp !== undefined && pv0.cp !== null ? Number(pv0.cp) : null;
  if (rawMate === null && !Number.isFinite(rawCp)) return null;

  const whiteCp = rawMate !== null
    ? Math.sign(rawMate || 1) * (10000 - Math.abs(rawMate) * 10)
    : rawCp;
  const depth = Number(data.depth) || 20;
  const nodes = Number(data.knodes) ? Number(data.knodes) * 1000 : 0;

  return {
    source: 'lichess-cloud-eval',
    engineVersion: 'Lichess Cloud Eval',
    depth,
    nodes,
    whiteCp,
    mate: rawMate,
    bestMoveUci: pv[0] || null,
    pv,
    lines: data.pvs.slice(0, 3).map((item, idx) => {
      const m = item.mate !== undefined && item.mate !== null ? Number(item.mate) : null;
      const c = item.cp !== undefined && item.cp !== null ? Number(item.cp) : null;
      const itemPv = (typeof item.moves === 'string' && item.moves.trim()
        ? item.moves.trim().split(/\s+/)
        : []).map((u, i) => (i === 0 ? normalizeCastlingUci(u, fen) : u));
      const itemWhiteCp = m !== null
        ? Math.sign(m || 1) * (10000 - Math.abs(m) * 10)
        : (Number.isFinite(c) ? c : whiteCp);
      return {
        rank: idx + 1,
        depth,
        nodes,
        whiteCp: itemWhiteCp,
        mate: m,
        bestMoveUci: itemPv[0] || null,
        pv: itemPv
      };
    }),
    fen
  };
}

/**
 * Normalizes Lichess Syzygy Tablebase JSON (which is side-to-move perspective)
 * into our internal White-normalized Stockfish result format.
 */
export function normalizeTablebaseResponse(data, fen) {
  if (!data || typeof data !== 'object') return null;
  const turn = String(fen || '').trim().split(/\s+/)[1] === 'b' ? 'b' : 'w';
  const whiteSign = turn === 'b' ? -1 : 1;

  if (data.checkmate === true) {
    return {
      source: 'lichess-tablebase',
      engineVersion: 'Lichess Syzygy Tablebase',
      depth: 99,
      nodes: 0,
      whiteCp: -10000 * whiteSign,
      mate: 0,
      bestMoveUci: null,
      pv: [],
      lines: [],
      fen
    };
  }

  if (data.stalemate === true) {
    return {
      source: 'lichess-tablebase',
      engineVersion: 'Lichess Syzygy Tablebase',
      depth: 99,
      nodes: 0,
      whiteCp: 0,
      mate: null,
      bestMoveUci: null,
      pv: [],
      lines: [],
      fen
    };
  }

  const category = String(data.category || '').toLowerCase();
  const wdl = Number(data.wdl);
  let whiteCp = null;
  let mate = null;

  const isWin = category === 'win' || wdl === 2;
  const isLoss = category === 'loss' || wdl === -2;
  const isDraw = category === 'draw' || category === 'cursed-win' || category === 'blessed-loss' ||
    wdl === 0 || wdl === 1 || wdl === -1;

  if (isWin) {
    const dtm = Number(data.dtm);
    if (Number.isFinite(dtm) && dtm !== 0) {
      const mateMoves = Math.max(1, Math.ceil(Math.abs(dtm) / 2));
      mate = mateMoves * whiteSign;
      whiteCp = (10000 - mateMoves * 10) * whiteSign;
    } else {
      whiteCp = 2500 * whiteSign;
    }
  } else if (isLoss) {
    const dtm = Number(data.dtm);
    if (Number.isFinite(dtm) && dtm !== 0) {
      const mateMoves = Math.max(1, Math.ceil(Math.abs(dtm) / 2));
      mate = -mateMoves * whiteSign;
      whiteCp = -(10000 - mateMoves * 10) * whiteSign;
    } else {
      whiteCp = -2500 * whiteSign;
    }
  } else if (isDraw) {
    whiteCp = 0;
    mate = null;
  } else {
    return null;
  }

  const bestMoveObj = Array.isArray(data.moves) && data.moves.length > 0 ? data.moves[0] : null;
  const bestMoveUci = bestMoveObj?.uci || null;
  const pv = bestMoveUci ? [bestMoveUci] : [];

  return {
    source: 'lichess-tablebase',
    engineVersion: 'Lichess Syzygy Tablebase',
    depth: 99,
    nodes: 0,
    whiteCp,
    mate,
    bestMoveUci,
    pv,
    lines: bestMoveUci
      ? [{
          rank: 1,
          depth: 99,
          nodes: 0,
          whiteCp,
          mate,
          bestMoveUci,
          pv
        }]
      : [],
    fen
  };
}

async function fetchJsonWithTimeout(url, { timeoutMs = DEFAULT_TIMEOUT_MS, signal, fetchFn = globalThis.fetch } = {}) {
  if (signal?.aborted) {
    throw new DOMException('Analysis was cancelled.', 'AbortError');
  }
  const controller = new AbortController();
  const onParentAbort = () => controller.abort();
  signal?.addEventListener('abort', onParentAbort, { once: true });
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    return await fetchFn(url, {
      headers: { Accept: 'application/json' },
      signal: controller.signal
    });
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', onParentAbort);
  }
}

function enqueueCloudRequest(task) {
  const run = cloudQueue.then(task, task);
  cloudQueue = run.catch(() => {});
  return run;
}

/**
 * Queries Lichess Cloud Eval (plies 1..30) or Syzygy Tablebase (<= 7 pieces)
 * before dispatching a position to local Stockfish.
 * Returns normalized result or `null` to fall back seamlessly to local Stockfish.
 */
export async function queryHybridLichessEval(fen, {
  ply = null,
  multiPv = 1,
  signal,
  session = null,
  timeoutMs = DEFAULT_TIMEOUT_MS,
  fetchFn = null
} = {}) {
  const isBrowserRuntime = typeof Worker === 'function';
  if (!fetchFn && !isBrowserRuntime) {
    return null;
  }
  const activeFetch = fetchFn || globalThis.fetch;
  if (typeof activeFetch !== 'function') return null;

  const fenKey = normalizeFenKey(fen);
  if (!fenKey) return null;

  const pieceCount = countPiecesFromFen(fen);

  // 1. Endgame <= 7 pieces -> Syzygy Tablebase
  if (pieceCount <= 7 && !session?.tablebaseDisabled) {
    const cacheKey = `tb:${fenKey}`;
    if (evalCache.has(cacheKey)) return evalCache.get(cacheKey);

    try {
      const url = `${TABLEBASE_URL}?fen=${encodeURIComponent(fen)}`;
      const res = await fetchJsonWithTimeout(url, { timeoutMs, signal, fetchFn: activeFetch });
      if (res.status === 429) {
        if (session) session.tablebaseDisabled = true;
        return null;
      }
      if (!res.ok) {
        setBoundedCache(cacheKey, null);
        return null;
      }
      const json = await res.json();
      const normalized = normalizeTablebaseResponse(json, fen);
      setBoundedCache(cacheKey, normalized);
      return normalized;
    } catch (err) {
      if (err?.name === 'AbortError' && signal?.aborted) throw err;
      return null;
    }
  }

  // 2. Opening / Early Middlegame (plies 1..30) -> Lichess Cloud Eval (sequential, 1 in flight)
  const requestedMultiPv = Math.max(1, Math.min(3, Math.round(Number(multiPv) || 1)));
  const inOpeningWindow = ply == null || (ply >= 1 && ply <= 30);
  if (inOpeningWindow && pieceCount > 7 && !session?.cloudDisabled) {
    const cacheKey = `cloud:${fenKey}:pv=${requestedMultiPv}`;
    if (evalCache.has(cacheKey)) return evalCache.get(cacheKey);

    return enqueueCloudRequest(async () => {
      if (evalCache.has(cacheKey)) return evalCache.get(cacheKey);
      if (session?.cloudDisabled) return null;

      try {
        const url = `${CLOUD_EVAL_URL}?fen=${encodeURIComponent(fen)}&multiPv=${requestedMultiPv}`;
        const res = await fetchJsonWithTimeout(url, { timeoutMs, signal, fetchFn: activeFetch });
        if (res.status === 404) {
          setBoundedCache(cacheKey, null);
          return null;
        }
        if (res.status === 429) {
          if (session) session.cloudDisabled = true;
          return null;
        }
        if (!res.ok) return null;

        const json = await res.json();
        const normalized = normalizeCloudEvalResponse(json, fen);
        setBoundedCache(cacheKey, normalized);
        return normalized;
      } catch (err) {
        if (err?.name === 'AbortError' && signal?.aborted) throw err;
        return null;
      }
    });
  }

  return null;
}
