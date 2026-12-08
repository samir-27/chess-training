import { validatePgn, validateReport } from '../services/validation.js';
import { generateMoveCommentary, generateCoachChatReply, generatePostGameSummary } from '../services/commentary.js';

const ALLOWED_CHAT_KEYS = new Set(['question', 'context', 'history']);

function isFiniteOrNull(val) {
  return val === null || val === undefined || (typeof val === 'number' && Number.isFinite(val));
}

export async function getCommentary(req, res) {
  const { moves, headers } = validatePgn(req.body?.pgn);
  const initialFen = headers.SetUp === '1' && headers.FEN ? headers.FEN : undefined;
  const report = validateReport(req.body?.report, moves, initialFen);
  if (!report) {
    return res.status(400).json({ error: 'A completed analysis report is required.' });
  }
  const result = await generateMoveCommentary(report);
  return res.json({
    candidateCount: result.candidates.length,
    commentary: result.commentary
  });
}

export async function chatWithCoach(req, res) {
  const body = req.body;
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return res.status(400).json({ error: 'Request body must be a JSON object.' });
  }
  for (const key of Object.keys(body)) {
    if (!ALLOWED_CHAT_KEYS.has(key)) {
      return res.status(400).json({ error: `Unsupported field: ${key}.` });
    }
  }

  const { question, context, history } = body;
  if (history !== undefined && !Array.isArray(history)) {
    return res.status(400).json({ error: 'Conversation history must be an array.' });
  }
  if (Array.isArray(history) && history.length > 20) {
    return res.status(400).json({ error: 'Conversation history exceeds maximum length.' });
  }

  const fp = context?.focusedPosition;
  if (!fp || typeof fp !== 'object' || Array.isArray(fp)) {
    return res.status(400).json({ error: 'context.focusedPosition is required.' });
  }
  if (fp.ply !== null && fp.ply !== undefined && (!Number.isInteger(fp.ply) || fp.ply < 0 || fp.ply > 20_000)) {
    return res.status(400).json({ error: 'focusedPosition.ply is out of range.' });
  }
  if (fp.topCandidates !== undefined && (!Array.isArray(fp.topCandidates) || fp.topCandidates.length > 5)) {
    return res.status(400).json({ error: 'focusedPosition.topCandidates must be an array of at most 5 items.' });
  }
  if (!isFiniteOrNull(fp.evalBefore?.whiteCp) || !isFiniteOrNull(fp.evalAfter?.whiteCp) || !isFiniteOrNull(fp.cpLoss)) {
    return res.status(400).json({ error: 'Evaluation values must be finite numbers.' });
  }

  const reply = await generateCoachChatReply({ question, context, history });
  return res.json({
    ...reply,
    groundedFacts: {
      bestMove: fp.bestMove?.san || fp.topCandidates?.[0]?.movesSan?.[0] || null,
      evalBefore: fp.evalBefore?.whiteCp ?? null,
      evalAfter: fp.evalAfter?.whiteCp ?? null,
      motifs: [
        ...(Array.isArray(fp.verifiedMotifs?.played) ? fp.verifiedMotifs.played : []),
        ...(Array.isArray(fp.verifiedMotifs?.missed) ? fp.verifiedMotifs.missed : [])
      ]
    }
  });
}

const ALLOWED_SUMMARY_BODY_KEYS = new Set(['summaryContext']);

export async function summarizeGameWithCoach(req, res) {
  const body = req.body || {};
  if (typeof body !== 'object' || Array.isArray(body)) {
    return res.status(400).json({ error: 'Request body must be a JSON object.' });
  }
  for (const key of Object.keys(body)) {
    if (!ALLOWED_SUMMARY_BODY_KEYS.has(key)) {
      return res.status(400).json({ error: `Unsupported field: ${key}.` });
    }
  }

  const sc = body.summaryContext;
  if (!sc || typeof sc !== 'object' || Array.isArray(sc)) {
    return res.status(400).json({ error: 'summaryContext object is required.' });
  }
  if (sc.criticalMoments !== undefined && (!Array.isArray(sc.criticalMoments) || sc.criticalMoments.length > 6)) {
    return res.status(400).json({ error: 'summaryContext.criticalMoments must be an array of at most 6 items.' });
  }
  if (!isFiniteOrNull(sc.accuracies?.white) || !isFiniteOrNull(sc.accuracies?.black)) {
    return res.status(400).json({ error: 'Accuracy values must be finite numbers.' });
  }

  const summary = await generatePostGameSummary({ summaryContext: sc });
  return res.json(summary);
}
