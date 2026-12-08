import { fetchLichessRecentGames, UpstreamApiError } from '../services/lichessService.js';

export async function getLichessUserGames(req, res) {
  try {
    const { username } = req.params;
    const limit = req.query.limit ?? 10;
    const timeClass = req.query.timeClass ?? 'all';
    const data = await fetchLichessRecentGames(username, { limit, timeClass });
    return res.json(data);
  } catch (err) {
    if (err instanceof UpstreamApiError || Number.isInteger(err?.statusCode)) {
      return res.status(err.statusCode).json({ error: err.message });
    }
    return res.status(502).json({ error: err?.message || 'Failed to fetch Lichess games.' });
  }
}
