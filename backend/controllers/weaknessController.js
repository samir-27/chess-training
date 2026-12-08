import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import Analysis from '../models/Analysis.js';
import PlayerProfile from '../models/PlayerProfile.js';
import { analyzePlayerWeaknesses } from '../../frontend/src/services/playerWeaknessML.js';
import { buildComprehensiveReport } from '../../frontend/src/services/gameAnalysisEngine.js';

const MAX_ANALYZED_GAMES_FETCH = 80;
const MAX_LOCAL_GAMES_PAYLOAD = 50;
const MAX_LOCAL_POSITIONS_PER_GAME = 300;
const MAX_USERNAMES = 5;
export const CURRENT_PROFILE_SCHEMA_VERSION = 7;

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const WOODPECKER_PATH = path.resolve(__dirname, '../../frontend/src/data/woodpeckerCourse.json');

let cachedWoodpeckerCourse = null;
function getWoodpeckerCourse() {
  if (cachedWoodpeckerCourse) return cachedWoodpeckerCourse;
  try {
    cachedWoodpeckerCourse = JSON.parse(fs.readFileSync(WOODPECKER_PATH, 'utf8'));
  } catch {
    cachedWoodpeckerCourse = null;
  }
  return cachedWoodpeckerCourse;
}

function parseUsernameInputs({ username, usernames } = {}) {
  const cleanPrimary = typeof username === 'string' ? username.trim() : '';
  if (cleanPrimary.length > 64) {
    const err = new Error('username must be at most 64 characters.');
    err.status = 400;
    throw err;
  }

  let list = [];
  if (Array.isArray(usernames)) {
    list = usernames;
  } else if (typeof usernames === 'string' && usernames.trim()) {
    list = usernames.split(',');
  } else if (usernames !== undefined && usernames !== null) {
    const err = new Error('usernames must be an array or comma-separated string.');
    err.status = 400;
    throw err;
  }

  if (list.length > MAX_USERNAMES) {
    const err = new Error(`At most ${MAX_USERNAMES} usernames are allowed.`);
    err.status = 400;
    throw err;
  }

  const cleanedList = list
    .map((item) => {
      if (typeof item !== 'string') {
        const err = new Error('Each username must be a string.');
        err.status = 400;
        throw err;
      }
      return item.trim();
    })
    .filter(Boolean);

  for (const name of cleanedList) {
    if (name.length > 64) {
      const err = new Error('Each username must be at most 64 characters.');
      err.status = 400;
      throw err;
    }
  }

  const allNames = [...new Set([cleanPrimary, ...cleanedList].filter(Boolean))];
  return {
    username: cleanPrimary || allNames[0] || '',
    usernames: allNames,
    usernameKey: allNames.map((n) => n.toLowerCase()).sort().join(',')
  };
}

function hydrateLegacyAnalysis(doc) {
  if (!doc || typeof doc !== 'object') return null;
  const rawReport = doc.report && typeof doc.report === 'object'
    ? doc.report
    : (Array.isArray(doc.positions) ? doc : null);
  if (!rawReport) return null;
  const report = { ...rawReport };
  if (!report.headers && doc.headers) {
    report.headers = doc.headers;
  }
  if (!report.comprehensive && Array.isArray(report.positions) && report.positions.length > 1) {
    try {
      report.comprehensive = buildComprehensiveReport(report);
    } catch {
      // Leave comprehensive null if legacy positions are incomplete
    }
  }
  return {
    id: doc._id ? String(doc._id) : (doc.id ? String(doc.id) : null),
    createdAt: doc.createdAt || null,
    playerSide: doc.playerSide || report.playerSide,
    headers: doc.headers || report.headers || {},
    report
  };
}

function serializeProfile(doc) {
  return {
    schemaVersion: doc.schemaVersion ?? CURRENT_PROFILE_SCHEMA_VERSION,
    status: doc.status,
    message: doc.message || '',
    analyzedGameCount: doc.analyzedGameCount ?? 0,
    latestAnalysisId: doc.latestAnalysisId ?? null,
    sampleStats: doc.sampleStats ?? null,
    descriptive: doc.descriptive ?? null,
    clustering: doc.clustering ?? null,
    trends: doc.trends ?? null,
    recommendations: doc.recommendations ?? null,
    updatedAt: doc.updatedAt || new Date().toISOString()
  };
}

export function createWeaknessHandlers({
  AnalysisModel = Analysis,
  PlayerProfileModel = PlayerProfile,
  woodpeckerProvider = getWoodpeckerCourse
} = {}) {
  async function computeAndPersistProfile(req, { forceRefresh = false, username, usernames } = {}) {
    const playerCtx = parseUsernameInputs({ username, usernames });

    const analyses = await AnalysisModel.find({ sessionId: req.ownerId })
      .sort({ createdAt: -1 })
      .limit(MAX_ANALYZED_GAMES_FETCH)
      .select('title headers report createdAt updatedAt')
      .lean();

    const latestAnalysisId = analyses[0]?._id ? String(analyses[0]._id) : null;
    const analyzedGameCount = analyses.length;

    if (!forceRefresh) {
      const cached = await PlayerProfileModel.findOne({ sessionId: req.ownerId }).lean();
      if (
        cached &&
        cached.schemaVersion === CURRENT_PROFILE_SCHEMA_VERSION &&
        Boolean(cached.descriptive?.analytics) &&
        Boolean(cached.descriptive?.openingBreakdownBySide) &&
        Array.isArray(cached.descriptive?.trendSeries) &&
        cached.descriptive?.averageGameRating !== undefined &&
        cached.analyzedGameCount === analyzedGameCount &&
        String(cached.latestAnalysisId || '') === String(latestAnalysisId || '') &&
        String(cached.usernameKey || '') === playerCtx.usernameKey
      ) {
        return { profile: serializeProfile(cached), cached: true };
      }
    }

    // Order chronologically (oldest -> newest) for OLS trend analysis
    const preparedGames = [...analyses]
      .reverse()
      .map(hydrateLegacyAnalysis)
      .filter(Boolean);

    const mlResult = analyzePlayerWeaknesses(preparedGames, {
      playerContext: { username: playerCtx.username, usernames: playerCtx.usernames },
      woodpeckerCourse: woodpeckerProvider()
    });

    const payload = {
      sessionId: req.ownerId,
      schemaVersion: CURRENT_PROFILE_SCHEMA_VERSION,
      usernameKey: playerCtx.usernameKey,
      status: mlResult.status,
      message: mlResult.message || '',
      analyzedGameCount,
      latestAnalysisId,
      sampleStats: mlResult.sampleStats,
      descriptive: mlResult.descriptive,
      clustering: mlResult.clustering,
      trends: mlResult.trends,
      recommendations: mlResult.recommendations
    };

    const saved = await PlayerProfileModel.findOneAndUpdate(
      { sessionId: req.ownerId },
      { $set: payload },
      { upsert: true, new: true, lean: true }
    );

    return { profile: serializeProfile(saved || payload), cached: false };
  }

  async function getWeaknessProfile(req, res) {
    const rawRefresh = req.query?.refresh;
    if (rawRefresh !== undefined && !['true', 'false', '1', '0'].includes(String(rawRefresh))) {
      return res.status(400).json({ error: 'Invalid refresh query parameter.' });
    }
    const forceRefresh = rawRefresh === 'true' || rawRefresh === '1';

    const result = await computeAndPersistProfile(req, {
      forceRefresh,
      username: req.query?.username,
      usernames: req.query?.usernames
    });
    return res.json(result);
  }

  async function recomputeWeaknessProfile(req, res) {
    const body = req.body || {};
    if (typeof body !== 'object' || Array.isArray(body)) {
      return res.status(400).json({ error: 'Request body must be a JSON object.' });
    }
    const allowedKeys = new Set(['username', 'usernames']);
    for (const key of Object.keys(body)) {
      if (!allowedKeys.has(key)) {
        return res.status(400).json({ error: `Unsupported field: ${key}` });
      }
    }

    const result = await computeAndPersistProfile(req, {
      forceRefresh: true,
      username: body.username,
      usernames: body.usernames
    });
    return res.json(result);
  }

  async function analyzeLocalWeaknesses(req, res) {
    const body = req.body || {};
    if (typeof body !== 'object' || Array.isArray(body)) {
      return res.status(400).json({ error: 'Request body must be a JSON object.' });
    }
    const allowedKeys = new Set(['games', 'username', 'usernames']);
    for (const key of Object.keys(body)) {
      if (!allowedKeys.has(key)) {
        return res.status(400).json({ error: `Unsupported field: ${key}` });
      }
    }

    const playerCtx = parseUsernameInputs({ username: body.username, usernames: body.usernames });
    if (!Array.isArray(body.games)) {
      return res.status(400).json({ error: 'games must be an array.' });
    }
    if (body.games.length > MAX_LOCAL_GAMES_PAYLOAD) {
      return res.status(400).json({ error: `At most ${MAX_LOCAL_GAMES_PAYLOAD} games may be analyzed per request.` });
    }

    const prepared = [];
    for (const item of body.games) {
      if (!item || typeof item !== 'object' || Array.isArray(item)) {
        return res.status(400).json({ error: 'Each game entry must be an object.' });
      }
      const report = item.report || item;
      if (Array.isArray(report?.positions) && report.positions.length > MAX_LOCAL_POSITIONS_PER_GAME) {
        return res.status(400).json({ error: `Game exceeds maximum position limit (${MAX_LOCAL_POSITIONS_PER_GAME}).` });
      }
      const hydrated = hydrateLegacyAnalysis(item);
      if (hydrated) prepared.push(hydrated);
    }

    const mlResult = analyzePlayerWeaknesses(prepared, {
      playerContext: { username: playerCtx.username, usernames: playerCtx.usernames },
      woodpeckerCourse: woodpeckerProvider()
    });

    return res.json({
      profile: {
        schemaVersion: 1,
        ...mlResult,
        analyzedGameCount: prepared.length,
        latestAnalysisId: prepared[prepared.length - 1]?.id || null,
        updatedAt: new Date().toISOString()
      },
      cached: false
    });
  }

  return {
    getWeaknessProfile,
    recomputeWeaknessProfile,
    analyzeLocalWeaknesses
  };
}

const defaultHandlers = createWeaknessHandlers();
export const {
  getWeaknessProfile,
  recomputeWeaknessProfile,
  analyzeLocalWeaknesses
} = defaultHandlers;
