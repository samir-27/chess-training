import { Router } from 'express';
import { getLichessUserGames } from '../controllers/lichessController.js';

const router = Router();

function asyncRoute(handler) {
  return (req, res, next) => Promise.resolve(handler(req, res, next)).catch(next);
}

router.get('/user/:username/games', asyncRoute(getLichessUserGames));

export default router;
