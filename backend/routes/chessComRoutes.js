import { Router } from 'express';
import { getUserGames, getGameByIdOrUrl } from '../controllers/chessComController.js';

const router = Router();

function asyncRoute(handler) {
  return (req, res, next) => Promise.resolve(handler(req, res, next)).catch(next);
}

// Public unauthenticated Chess.com endpoints (for instant game selection)
router.get('/user/:username/games', asyncRoute(getUserGames));
router.get('/game', asyncRoute(getGameByIdOrUrl));

export default router;
