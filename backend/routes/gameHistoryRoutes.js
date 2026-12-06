import { Router } from 'express';
import {
  getRecentChessCom,
  listSavedGames,
  getGameById,
  importPgnGames,
  updateAccuracy,
  deleteGame
} from '../controllers/gameHistoryController.js';

const router = Router();

function asyncRoute(handler) {
  return (req, res, next) => Promise.resolve(handler(req, res, next)).catch(next);
}

router.get('/chesscom/recent', asyncRoute(getRecentChessCom));
router.get('/', asyncRoute(listSavedGames));
router.get('/:id', asyncRoute(getGameById));
router.post('/import/pgn', asyncRoute(importPgnGames));
router.patch('/:id/accuracy', asyncRoute(updateAccuracy));
router.delete('/:id', asyncRoute(deleteGame));

export default router;
