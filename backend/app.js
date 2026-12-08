import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import mongoose from 'mongoose';
import { rateLimit } from 'express-rate-limit';

// Middlewares
import { requireDatabase } from './middleware/databaseMiddleware.js';
import { requireSession } from './middleware/sessionMiddleware.js';
import { sessionLimiter, authLimiter, analysisWriteLimiter } from './middleware/rateLimiterMiddleware.js';
import { notFoundHandler, errorHandler } from './middleware/errorMiddleware.js';

// Routes
import analysisRoutes from './routes/analysisRoutes.js';
import coachRoutes from './routes/coachRoutes.js';
import sessionRoutes from './routes/sessionRoutes.js';
import authRoutes from './routes/authRoutes.js';
import gameHistoryRoutes from './routes/gameHistoryRoutes.js';
import chessComRoutes from './routes/chessComRoutes.js';
import lichessRoutes from './routes/lichessRoutes.js';
import weaknessRoutes from './routes/weaknessRoutes.js';

const externalProxyLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 30,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { error: 'Too many external game fetch requests. Please wait a moment and try again.' }
});

const serverDirectory = path.dirname(fileURLToPath(import.meta.url));
const projectDirectory = path.dirname(serverDirectory);

export function createApp() {
  const app = express();
  const allowedOrigin = process.env.CORS_ORIGIN;

  app.disable('x-powered-by');
  app.use(helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'", "'wasm-unsafe-eval'"],
        workerSrc: ["'self'", 'blob:'],
        styleSrc: ["'self'", "'unsafe-inline'"],
        imgSrc: ["'self'", 'data:'],
        connectSrc: ["'self'", 'https://lichess.org', 'https://tablebase.lichess.ovh'],
        objectSrc: ["'none'"],
        baseUri: ["'self'"],
        frameAncestors: ["'none'"]
      }
    }
  }));

  if (allowedOrigin) {
    const origins = new Set(allowedOrigin.split(',').map((origin) => origin.trim()).filter(Boolean));
    app.use(cors({
      origin(origin, callback) {
        callback(null, !origin || origins.has(origin));
      },
      methods: ['GET', 'POST', 'PATCH', 'DELETE'],
      allowedHeaders: ['Content-Type', 'Authorization']
    }));
  }

  app.use(express.json({ limit: '4mb', strict: true }));

  // System & Health endpoint
  app.get('/api/health', (_req, res) => {
    const databaseState = ['disconnected', 'connected', 'connecting', 'disconnecting'][mongoose.connection.readyState] || 'unknown';
    const databaseConnected = mongoose.connection.readyState === 1;
    res.json({
      status: 'available',
      api: { available: true },
      database: {
        configured: Boolean(process.env.MONGODB_URI),
        connected: databaseConnected,
        state: databaseState
      },
      persistence: databaseConnected ? 'mongodb' : 'local-only',
      coach: {
        configured: Boolean(process.env.GEMINI_API_KEY && process.env.GEMINI_MODEL),
        modelConfigured: Boolean(process.env.GEMINI_MODEL)
      }
    });
  });

  // REST API Routes
  app.use('/api/sessions', requireDatabase, sessionLimiter, sessionRoutes);
  app.use('/api/auth', requireDatabase, authLimiter, authRoutes);
  app.use('/api/analyses', requireDatabase, requireSession, analysisWriteLimiter, analysisRoutes);
  app.use('/api/history', requireDatabase, requireSession, analysisWriteLimiter, gameHistoryRoutes);
  app.use('/api/coach', coachRoutes);
  app.use('/api/chesscom', externalProxyLimiter, chessComRoutes);
  app.use('/api/lichess', externalProxyLimiter, lichessRoutes);
  app.use('/api/weakness', weaknessRoutes);

  // Serve static assets and SPA fallback
  const distDirectory = fs.existsSync(path.join(projectDirectory, 'frontend', 'dist'))
    ? path.join(projectDirectory, 'frontend', 'dist')
    : path.join(projectDirectory, 'dist');
  app.use(express.static(distDirectory, { index: false }));

  app.get(/.*/, (req, res, next) => {
    if (req.path.startsWith('/api/')) return next();
    return res.sendFile(path.join(distDirectory, 'index.html'), (error) => {
      if (error) next(error);
    });
  });

  // Centralized Error Handling
  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
