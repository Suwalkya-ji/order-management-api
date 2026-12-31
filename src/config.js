require('dotenv').config({ quiet: true });

const env = process.env.NODE_ENV || 'development';

function list(value) {
  return (value || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

function int(value, fallback) {
  const n = Number.parseInt(value, 10);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

const config = {
  env,
  isTest: env === 'test',
  port: int(process.env.PORT, 3000),
  mongoUri: process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/order_management',
  apiKeys: list(process.env.API_KEYS),
  rateLimit: {
    windowMs: int(process.env.RATE_LIMIT_WINDOW_MS, 60_000),
    max: int(process.env.RATE_LIMIT_MAX, 30),
  },
  idempotencyTtlSeconds: int(process.env.IDEMPOTENCY_TTL_SECONDS, 24 * 60 * 60),
};

if (env === 'production' && config.apiKeys.length === 0) {
  throw new Error('API_KEYS must be set in production');
}

module.exports = config;
