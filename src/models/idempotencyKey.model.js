const mongoose = require('mongoose');

const { Schema } = mongoose;

/**
 * One document per (client, Idempotency-Key). The unique index is what makes
 * idempotency safe under concurrency: only one request can insert the record,
 * every other request with the same key sees a duplicate-key error.
 */
const idempotencyKeySchema = new Schema(
  {
    scope: { type: String, required: true }, // fingerprint of the API key
    key: { type: String, required: true }, // client-supplied Idempotency-Key
    requestHash: { type: String, required: true },
    status: { type: String, enum: ['in_progress', 'completed'], required: true },
    responseStatus: { type: Number },
    responseBody: { type: Schema.Types.Mixed },
    expiresAt: { type: Date, required: true },
  },
  { timestamps: true },
);

idempotencyKeySchema.index({ scope: 1, key: 1 }, { unique: true });
// MongoDB's TTL monitor deletes records once expiresAt has passed.
idempotencyKeySchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

module.exports =
  mongoose.models.IdempotencyKey || mongoose.model('IdempotencyKey', idempotencyKeySchema);
