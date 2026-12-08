import { Router } from 'express';
import {
  createAnalysis,
  checkDuplicateAnalyses,
  listAnalyses,
  getAnalysisById,
  generateCommentary,
  updateAnalysisResume,
  deleteAnalysis,
  listVariations,
  saveVariation
} from '../controllers/analysisController.js';

const router = Router();

function asyncRoute(handler) {
  return (req, res, next) => Promise.resolve(handler(req, res, next)).catch(next);
}

router.post('/', asyncRoute(createAnalysis));
router.post('/check-duplicates', asyncRoute(checkDuplicateAnalyses));
router.get('/', asyncRoute(listAnalyses));
router.get('/:analysisId', asyncRoute(getAnalysisById));
router.post('/:analysisId/commentary', asyncRoute(generateCommentary));
router.patch('/:analysisId', asyncRoute(updateAnalysisResume));
router.delete('/:analysisId', asyncRoute(deleteAnalysis));
router.get('/:analysisId/variations', asyncRoute(listVariations));
router.post('/:analysisId/variations', asyncRoute(saveVariation));

export default router;
