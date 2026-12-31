const { ApiError, notFound } = require('../errors');

function notFoundHandler(req) {
  throw notFound(`Route ${req.method} ${req.path} does not exist.`);
}

function toApiError(err) {
  if (err instanceof ApiError) return err;
  // Thrown by express.json()
  if (err.type === 'entity.parse.failed') {
    return new ApiError(400, 'INVALID_JSON', 'Request body is not valid JSON.');
  }
  if (err.type === 'entity.too.large') {
    return new ApiError(413, 'PAYLOAD_TOO_LARGE', 'Request body is too large.');
  }
  // Mongoose
  if (err.name === 'CastError') {
    return new ApiError(400, 'INVALID_ID', `Invalid value for ${err.path}.`);
  }
  if (err.name === 'ValidationError') {
    const details = Object.values(err.errors || {}).map((e) => ({ field: e.path, message: e.message }));
    return new ApiError(400, 'VALIDATION_ERROR', 'Request validation failed', details);
  }
  return null;
}

/**
 * Every error leaves the API in the same shape:
 * { "error": { "code", "message", "details"? } }
 */
// eslint-disable-next-line no-unused-vars
function errorHandler(err, req, res, next) {
  let apiError = toApiError(err);
  if (!apiError) {
    console.error(`Unhandled error on ${req.method} ${req.originalUrl}:`, err);
    apiError = new ApiError(500, 'INTERNAL_ERROR', 'Something went wrong. Please try again.');
  }

  if (res.headersSent) return next(err);

  res.status(apiError.status).json({
    error: {
      code: apiError.code,
      message: apiError.message,
      ...(apiError.details ? { details: apiError.details } : {}),
    },
  });
}

module.exports = { errorHandler, notFoundHandler };
