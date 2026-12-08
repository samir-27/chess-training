import { Router } from 'express';
import { requireDatabase } from '../middleware/databaseMiddleware.js';
import { requireSession } from '../middleware/sessionMiddleware.js';
import { analysisWriteLimiter } from '../middleware/rateLimiterMiddleware.js';
import {
  getWeaknessProfile,
  recomputeWeaknessProfile,
  analyzeLocalWeaknesses
} from '../controllers/weaknessController.js';

function asyncRoute(handler) {
  return (req, res, next) => Promise.resolve(handler(req, res, next)).catch(next);
}

export function createWeaknessRouter(handlers = {
  getWeaknessProfile,
  recomputeWeaknessProfile,
  analyzeLocalWeaknesses
}) {
  const router = Router();

  router.get('/profile', requireDatabase, requireSession, analysisWriteLimiter, asyncRoute(handlers.getWeaknessProfile));
  router.post('/recompute', requireDatabase, requireSession, analysisWriteLimiter, asyncRoute(handlers.recomputeWeaknessProfile));
  router.post('/analyze-local', analysisWriteLimiter, asyncRoute(handlers.analyzeLocalWeaknesses));

  return router;
}

export default createWeaknessRouter();
