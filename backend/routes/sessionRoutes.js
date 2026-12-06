import { Router } from 'express';
import { createSession } from '../controllers/sessionController.js';

const router = Router();

function asyncRoute(handler) {
  return (req, res, next) => Promise.resolve(handler(req, res, next)).catch(next);
}

router.post('/', asyncRoute(createSession));

export default router;
