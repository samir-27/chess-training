import { Router } from 'express';
import { getCommentary, chatWithCoach, summarizeGameWithCoach } from '../controllers/coachController.js';
import { coachLimiter } from '../middleware/rateLimiterMiddleware.js';

const router = Router();

function asyncRoute(handler) {
  return (req, res, next) => Promise.resolve(handler(req, res, next)).catch(next);
}

router.post('/commentary', coachLimiter, asyncRoute(getCommentary));
router.post('/chat', coachLimiter, asyncRoute(chatWithCoach));
router.post('/summary', coachLimiter, asyncRoute(summarizeGameWithCoach));

export default router;
