const crypto = require('crypto');
const config = require('../config');
const IdempotencyKey = require('../models/idempotencyKey.model');
const { badRequest, conflict, unprocessable } = require('../errors');

const KEY_PATTERN = /^[\x21-\x7E]{1,255}$/; // printable ASCII, no spaces

/** JSON.stringify with sorted object keys, so equal bodies hash equally. */
function stableStringify(value) {
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`;
  if (value && typeof value === 'object') {
    const keys = Object.keys(value).sort();
    return `{${keys.map((k) => `${JSON.stringify(k)}:${stableStringify(value[k])}`).join(',')}}`;
  }
  return JSON.stringify(value);
}

function hashRequest(req) {
  const fingerprint = stableStringify({
    method: req.method,
    path: req.baseUrl + req.path,
    body: req.validated?.body ?? null,
  });
  return crypto.createHash('sha256').update(fingerprint).digest('hex');
}

/**
 * Optional `Idempotency-Key` support for POST endpoints.
 *
 * 1. First request with a key inserts an `in_progress` record (unique index on scope+key).
 * 2. When the handler responds, the status code and body are saved on the record
 *    (5xx responses delete it instead, so the client can safely retry).
 * 3. A repeat request with the same key and the same body gets the saved response
 *    replayed with `Idempotent-Replayed: true`. No second order is created.
 * 4. The same key with a different body is rejected (422); a repeat that arrives
 *    while the first is still running gets 409.
 *
 * Must run after `requireApiKey` (for scope) and `validate` (for the body hash).
 */
async function idempotency(req, res, next) {
  const key = req.get('idempotency-key');
  if (key === undefined) return next();

  if (!KEY_PATTERN.test(key)) {
    throw badRequest(
      'INVALID_IDEMPOTENCY_KEY',
      'Idempotency-Key must be 1-255 printable ASCII characters without spaces.',
    );
  }

  const scope = req.client.id;
  const requestHash = hashRequest(req);
  const expiresAt = new Date(Date.now() + config.idempotencyTtlSeconds * 1000);

  try {
    await IdempotencyKey.create({ scope, key, requestHash, status: 'in_progress', expiresAt });
  } catch (err) {
    if (err?.code !== 11000) throw err;

    const existing = await IdempotencyKey.findOne({ scope, key }).lean();
    if (!existing) {
      // Expired between our insert attempt and this read: extremely rare.
      throw conflict('IDEMPOTENCY_CONFLICT', 'Please retry the request.');
    }
    if (existing.requestHash !== requestHash) {
      throw unprocessable(
        'IDEMPOTENCY_KEY_REUSED',
        'This Idempotency-Key was already used with a different request body.',
      );
    }
    if (existing.status === 'in_progress') {
      throw conflict(
        'IDEMPOTENCY_IN_PROGRESS',
        'A request with this Idempotency-Key is still being processed. Retry shortly.',
      );
    }
    res.set('Idempotent-Replayed', 'true');
    return res.status(existing.responseStatus).json(existing.responseBody);
  }

  // Intercept the response so it is stored *before* it reaches the client.
  // That way a fast retry always finds a completed record, never a stale lock.
  const sendJson = res.json.bind(res);
  res.json = (body) => {
    const persist =
      res.statusCode >= 500
        ? IdempotencyKey.deleteOne({ scope, key })
        : IdempotencyKey.updateOne(
            { scope, key },
            { $set: { status: 'completed', responseStatus: res.statusCode, responseBody: body } },
          );
    persist
      .catch((err) => console.error('Failed to save idempotency record:', err))
      .finally(() => sendJson(body));
    return res;
  };

  return next();
}

module.exports = { idempotency, stableStringify };
