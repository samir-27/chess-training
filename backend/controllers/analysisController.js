import { randomUUID } from 'node:crypto';
import Analysis from '../models/Analysis.js';
import Variation from '../models/Variation.js';
import { generateMoveCommentary } from '../services/commentary.js';
import { MAX_VARIATIONS, validatePgn, validateReport, validateResumeState, validateVariation } from '../services/validation.js';
import { computeCanonicalFingerprint } from '../../frontend/src/services/playerWeaknessML.js';

const MAX_DUPLICATE_CHECK_ITEMS = 50;

function serializeAnalysis(analysis) {
  return {
    id: String(analysis._id),
    title: analysis.title,
    sourcePgn: analysis.sourcePgn,
    headers: analysis.headers,
    report: analysis.report,
    commentary: analysis.commentary || [],
    selectedPly: analysis.selectedPly,
    schemaVersion: analysis.schemaVersion,
    createdAt: analysis.createdAt,
    updatedAt: analysis.updatedAt
  };
}

export async function checkDuplicateAnalyses(req, res) {
  const { items } = req.body || {};
  if (!Array.isArray(items)) {
    return res.status(400).json({ error: 'Request body must include an items array.' });
  }
  if (items.length > MAX_DUPLICATE_CHECK_ITEMS) {
    return res.status(400).json({ error: `At most ${MAX_DUPLICATE_CHECK_ITEMS} games can be checked at once.` });
  }
  if (items.length === 0) {
    return res.json({ duplicateFingerprints: [], duplicateUrls: [] });
  }

  const existing = await Analysis.find({ sessionId: req.ownerId })
    .select('sourcePgn headers report.positions report.headers')
    .limit(500)
    .lean();

  const existingFingerprints = new Set();
  const existingUrls = new Set();

  for (const doc of existing) {
    const fp = computeCanonicalFingerprint({
      pgn: doc.sourcePgn || '',
      positions: doc.report?.positions || null,
      headers: { ...(doc.headers || {}), ...(doc.report?.headers || {}) }
    });
    if (fp) existingFingerprints.add(fp);

    const candidateUrl = doc.report?.headers?.link || doc.headers?.Link || doc.headers?.link || doc.headers?.Site || '';
    if (typeof candidateUrl === 'string' && candidateUrl.startsWith('http')) {
      existingUrls.add(candidateUrl.trim().toLowerCase());
    }
  }

  const duplicateFingerprints = [];
  const duplicateUrls = [];

  for (const item of items) {
    const fp = typeof item?.fingerprint === 'string' && item.fingerprint.trim()
      ? item.fingerprint.trim()
      : (typeof item?.pgn === 'string' && item.pgn.trim() ? computeCanonicalFingerprint({ pgn: item.pgn }) : '');
    const url = typeof item?.url === 'string' ? item.url.trim().toLowerCase() : '';

    if (fp && existingFingerprints.has(fp)) {
      duplicateFingerprints.push(fp);
    }
    if (url && existingUrls.has(url)) {
      duplicateUrls.push(url);
    }
  }

  return res.json({ duplicateFingerprints, duplicateUrls });
}

export async function createAnalysis(req, res) {
  const { pgn, title, report = null, selectedPly = 0 } = req.body || {};
  const { moves, headers } = validatePgn(pgn);
  if (!Number.isInteger(selectedPly) || selectedPly < 0 || selectedPly > moves.length) {
    return res.status(400).json({ error: 'Selected ply is outside the game.' });
  }
  const initialFen = headers.SetUp === '1' && headers.FEN ? headers.FEN : undefined;
  const safeReport = validateReport(report, moves, initialFen);
  const analysis = await Analysis.create({
    sessionId: req.ownerId,
    title: typeof title === 'string' && title.trim() ? title.trim().slice(0, 160) : 'Untitled analysis',
    sourcePgn: pgn,
    headers,
    report: safeReport,
    selectedPly
  });
  return res.status(201).json({ analysis: serializeAnalysis(analysis) });
}

export async function listAnalyses(req, res) {
  const analyses = await Analysis.find({ sessionId: req.ownerId })
    .sort({ updatedAt: -1 })
    .limit(100)
    .select('title headers selectedPly schemaVersion createdAt updatedAt');
  return res.json({
    analyses: analyses.map((analysis) => ({
      id: String(analysis._id),
      title: analysis.title,
      headers: analysis.headers,
      selectedPly: analysis.selectedPly,
      schemaVersion: analysis.schemaVersion,
      createdAt: analysis.createdAt,
      updatedAt: analysis.updatedAt
    }))
  });
}

export async function getAnalysisById(req, res) {
  const analysis = await Analysis.findOne({
    _id: req.params.analysisId,
    sessionId: req.ownerId
  });
  if (!analysis) return res.status(404).json({ error: 'Analysis not found.' });
  const variations = await Variation.find({
    analysisId: analysis._id,
    sessionId: req.ownerId
  }).sort({ updatedAt: -1 }).limit(MAX_VARIATIONS);
  return res.json({
    analysis: serializeAnalysis(analysis),
    variations: variations.map((variation) => ({
      branchId: variation.branchId,
      rootFen: variation.rootFen,
      originalPly: variation.originalPly,
      moves: variation.moves,
      cursor: variation.cursor,
      updatedAt: variation.updatedAt
    }))
  });
}

export async function generateCommentary(req, res) {
  const analysis = await Analysis.findOne({
    _id: req.params.analysisId,
    sessionId: req.ownerId
  });
  if (!analysis) return res.status(404).json({ error: 'Analysis not found.' });
  if (!analysis.report) return res.status(409).json({ error: 'The analysis report is not available for commentary.' });
  const { candidates, commentary } = await generateMoveCommentary(analysis.report, {
    existing: analysis.commentary || []
  });
  if (commentary.length) {
    const updatedByKey = new Map((analysis.commentary || []).map((item) => [item.cacheKey, item]));
    commentary.forEach((item) => updatedByKey.set(item.cacheKey, item));
    analysis.commentary = [...updatedByKey.values()];
    await analysis.save();
  }
  return res.json({ candidates: candidates.length, commentary });
}

export async function updateAnalysisResume(req, res) {
  const { selectedPly, currentFen } = req.body || {};
  validateResumeState({ selectedPly, currentFen });
  const analysis = await Analysis.findOneAndUpdate(
    { _id: req.params.analysisId, sessionId: req.ownerId },
    { $set: { selectedPly } },
    { new: true, runValidators: true }
  );
  if (!analysis) return res.status(404).json({ error: 'Analysis not found.' });
  return res.json({ analysis: serializeAnalysis(analysis) });
}

export async function deleteAnalysis(req, res) {
  const analysis = await Analysis.findOneAndDelete({
    _id: req.params.analysisId,
    sessionId: req.ownerId
  });
  if (!analysis) return res.status(404).json({ error: 'Analysis not found.' });
  await Variation.deleteMany({ analysisId: analysis._id, sessionId: req.ownerId });
  return res.status(204).end();
}

export async function listVariations(req, res) {
  const analysisExists = await Analysis.exists({
    _id: req.params.analysisId,
    sessionId: req.ownerId
  });
  if (!analysisExists) return res.status(404).json({ error: 'Analysis not found.' });
  const variations = await Variation.find({
    analysisId: req.params.analysisId,
    sessionId: req.ownerId
  }).sort({ updatedAt: -1 }).limit(MAX_VARIATIONS);
  return res.json({
    variations: variations.map((variation) => ({
      branchId: variation.branchId,
      rootFen: variation.rootFen,
      originalPly: variation.originalPly,
      moves: variation.moves,
      cursor: variation.cursor
    }))
  });
}

export async function saveVariation(req, res) {
  const { branchId = randomUUID(), rootFen, originalPly, moves, cursor } = req.body || {};
  if (typeof branchId !== 'string' || branchId.length > 80) {
    return res.status(400).json({ error: 'Variation branch identifier is invalid.' });
  }
  validateVariation({ rootFen, originalPly, moves, cursor });
  const analysis = await Analysis.findOne({
    _id: req.params.analysisId,
    sessionId: req.ownerId
  });
  if (!analysis) return res.status(404).json({ error: 'Analysis not found.' });
  if (analysis.report?.positions) {
    const positions = analysis.report.positions;
    const originalMoves = positions.slice(1, originalPly + 1).map((position) => position.uci);
    if (
      rootFen !== positions[0]?.fen ||
      originalMoves.length !== originalPly ||
      originalMoves.some((uci, index) => moves[index] !== uci)
    ) {
      return res.status(400).json({ error: 'Variation does not match its original game position.' });
    }
  }
  const existingCount = await Variation.countDocuments({
    analysisId: analysis._id,
    sessionId: req.ownerId
  });
  const existing = await Variation.findOne({
    analysisId: analysis._id,
    sessionId: req.ownerId,
    branchId
  });
  if (!existing && existingCount >= MAX_VARIATIONS) {
    return res.status(409).json({ error: 'This analysis already has the maximum number of saved variations.' });
  }
  const variation = await Variation.findOneAndUpdate(
    { analysisId: analysis._id, sessionId: req.ownerId, branchId },
    { $set: { rootFen, originalPly, moves, cursor } },
    { new: true, upsert: true, runValidators: true, setDefaultsOnInsert: true }
  );
  return res.status(existing ? 200 : 201).json({
    variation: {
      branchId: variation.branchId,
      rootFen: variation.rootFen,
      originalPly: variation.originalPly,
      moves: variation.moves,
      cursor: variation.cursor
    }
  });
}
