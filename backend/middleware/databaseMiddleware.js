import mongoose from 'mongoose';

/**
 * Middleware ensuring MongoDB is in a connected state before handling persistence requests.
 */
export function requireDatabase(_req, res, next) {
  if (mongoose.connection.readyState !== 1) {
    return res.status(503).json({ error: 'MongoDB persistence is unavailable.' });
  }
  return next();
}
