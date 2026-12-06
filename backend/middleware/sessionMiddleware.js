import { findAnonymousSession } from '../services/sessionToken.js';

function asyncMiddleware(handler) {
  return (req, res, next) => Promise.resolve(handler(req, res, next)).catch(next);
}

/**
 * Middleware ensuring request provides a valid Anonymous Session bearer token.
 */
export const requireSession = asyncMiddleware(async (req, res, next) => {
  const token = req.get('authorization')?.match(/^Bearer ([A-Za-z0-9_-]+)$/)?.[1];
  if (!token) {
    return res.status(401).json({ error: 'An anonymous session token is required.' });
  }

  const session = await findAnonymousSession(token);
  if (!session) {
    return res.status(401).json({ error: 'Anonymous session is invalid or expired.' });
  }

  req.anonymousSession = session;
  req.ownerId = session.userId || session._id;
  return next();
});
