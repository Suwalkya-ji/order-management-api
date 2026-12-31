const crypto = require('crypto');
const config = require('../config');
const { unauthorized } = require('../errors');

function sha256(value) {
  return crypto.createHash('sha256').update(value).digest();
}

/** Constant-time comparison; hashing first makes both buffers the same length. */
function safeEqual(a, b) {
  return crypto.timingSafeEqual(sha256(a), sha256(b));
}

/** A stable, non-reversible id for a key: used to scope rate limits and idempotency keys. */
function fingerprint(apiKey) {
  return sha256(apiKey).toString('hex').slice(0, 16);
}

/** Protects write endpoints. The key is sent as `X-API-Key: <key>`. */
function requireApiKey(req, _res, next) {
  const provided = req.get('x-api-key')?.trim();
  if (!provided) {
    throw unauthorized('Missing API key. Send it in the X-API-Key header.');
  }
  // Check every key (no early exit) so timing does not reveal which one matched.
  const matched = config.apiKeys.reduce((found, key) => safeEqual(key, provided) || found, false);
  if (!matched) {
    throw unauthorized('Invalid API key.');
  }
  req.client = { id: fingerprint(provided) };
  next();
}

module.exports = { requireApiKey, fingerprint };
