import { fetchChessComRecentGames, fetchChessComGameById } from '../services/gameHistoryService.js';
import { UpstreamApiError, MAX_BATCH_IMPORT_LIMIT } from '../services/lichessService.js';

export async function getUserGames(req, res) {
  try {
    const { username } = req.params;
    const limit = Math.min(MAX_BATCH_IMPORT_LIMIT, Math.max(1, parseInt(req.query.limit, 10) || 20));
    const archive = typeof req.query.archive === 'string' && req.query.archive ? req.query.archive : null;
    const timeClass = typeof req.query.timeClass === 'string' && req.query.timeClass ? req.query.timeClass : 'all';
    const data = await fetchChessComRecentGames(username, limit, archive, { timeClass });
    return res.json(data);
  } catch (err) {
    if (err instanceof UpstreamApiError || Number.isInteger(err?.statusCode)) {
      return res.status(err.statusCode).json({ error: err.message });
    }
    return res.status(502).json({ error: err?.message || 'Failed to fetch Chess.com games.' });
  }
}

export async function getGameByIdOrUrl(req, res) {
  const idOrUrl = req.query.url || req.query.id;
  if (!idOrUrl) {
    return res.status(400).json({ error: 'Game URL or ID is required.' });
  }
  const data = await fetchChessComGameById(String(idOrUrl));
  return res.json(data);
}
