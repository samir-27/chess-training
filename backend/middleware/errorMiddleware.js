/**
 * 404 handler for unmatched routes
 */
export function notFoundHandler(req, res) {
  return res.status(404).json({
    error: `API endpoint not found (${req.method} ${req.path}).`
  });
}

/**
 * Centralized error handling middleware
 */
export function errorHandler(error, _req, res, next) {
  if (res.headersSent) {
    return next(error);
  }

  if (Number.isInteger(error?.status) && error.status >= 400 && error.status < 600) {
    return res.status(error.status).json({ error: error.message || 'The request could not be completed.' });
  }

  if (error?.type === 'entity.too.large') {
    return res.status(413).json({ error: 'Request body exceeds the allowed size.' });
  }

  if (error?.type === 'entity.parse.failed') {
    return res.status(400).json({ error: 'Request body is not valid JSON.' });
  }

  if (error?.name === 'ValidationError' || error?.name === 'CastError' || error instanceof SyntaxError) {
    return res.status(400).json({ error: 'Request data is invalid.' });
  }

  if (error instanceof Error && /PGN|FEN|Report|Variation|Selected ply|Question|UCI move/.test(error.message)) {
    return res.status(400).json({ error: error.message });
  }

  console.error('API request failed:', error instanceof Error ? error.message : 'Unknown error');
  return res.status(500).json({ error: 'An unexpected server error occurred.' });
}
