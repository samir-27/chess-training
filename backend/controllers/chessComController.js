import { fetchChessComRecentGames, fetchChessComGameById } from '../services/gameHistoryService.js';

export async function getUserGames(req, res) {
  const { username } = req.params;
  const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 20));
  const archive = typeof req.query.archive === 'string' && req.query.archive ? req.query.archive : null;
  const data = await fetchChessComRecentGames(username, limit, archive);
  return res.json(data);
}

export async function getGameByIdOrUrl(req, res) {
  const idOrUrl = req.query.url || req.query.id;
  if (!idOrUrl) {
    return res.status(400).json({ error: 'Game URL or ID is required.' });
  }
  const data = await fetchChessComGameById(String(idOrUrl));
  return res.json(data);
}
