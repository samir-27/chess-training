import { Router } from 'express';
import {
  register,
  login,
  getCurrentUser,
  deleteCurrentSession
} from '../controllers/authController.js';

const router = Router();

function asyncRoute(handler) {
  return (req, res, next) => Promise.resolve(handler(req, res, next)).catch(next);
}

router.post('/register', asyncRoute(register));
router.post('/login', asyncRoute(login));
router.get('/me', asyncRoute(getCurrentUser));
router.delete('/session', asyncRoute(deleteCurrentSession));

export default router;
