/**
 * An error that maps directly to an HTTP response.
 * Everything thrown from routes/services should be an ApiError;
 * anything else is treated as an unexpected 500.
 */
class ApiError extends Error {
  constructor(status, code, message, details) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

const badRequest = (code, message, details) => new ApiError(400, code, message, details);
const unauthorized = (message) => new ApiError(401, 'UNAUTHORIZED', message);
const notFound = (message) => new ApiError(404, 'NOT_FOUND', message);
const conflict = (code, message, details) => new ApiError(409, code, message, details);
const unprocessable = (code, message, details) => new ApiError(422, code, message, details);

module.exports = { ApiError, badRequest, unauthorized, notFound, conflict, unprocessable };
