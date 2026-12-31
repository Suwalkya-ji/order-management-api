const { rateLimit } = require('express-rate-limit');
const { ApiError } = require('../errors');

/**
 * Fixed-window rate limiter for write endpoints, keyed by API key fingerprint
 * (so one noisy client cannot exhaust another client's budget).
 * Must run after `requireApiKey`.
 *
 * The default in-memory store is fine for a single instance; with several
 * instances, swap in a shared store such as rate-limit-redis.
 */
function createWriteLimiter({ windowMs, max }) {
  return rateLimit({
    windowMs,
    limit: max,
    standardHeaders: 'draft-7', // RateLimit + RateLimit-Policy headers
    legacyHeaders: false,
    keyGenerator: (req) => req.client.id,
    handler: (_req, _res, next, options) => {
      next(
        new ApiError(
          429,
          'RATE_LIMITED',
          `Too many write requests: the limit is ${options.limit} per ${Math.round(windowMs / 1000)} seconds. Retry after the time in the Retry-After header.`,
        ),
      );
    },
  });
}

module.exports = { createWriteLimiter };
