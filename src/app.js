const express = require('express');
const helmet = require('helmet');
const cors = require('cors');

const config = require('./config');
const { isDbConnected } = require('./db');
const { createOrderRouter } = require('./routes/order.routes');
const { createWriteLimiter } = require('./middleware/rateLimit');
const { errorHandler, notFoundHandler } = require('./middleware/errorHandler');

/**
 * Builds the Express app without connecting to the database or listening,
 * so tests can create isolated instances (e.g. with a tiny rate limit).
 */
function createApp({ rateLimit = config.rateLimit } = {}) {
  const app = express();

  app.disable('x-powered-by');
  app.set('trust proxy', 1); // behind Render/Railway's proxy: use the real client IP

  app.use(helmet());
  app.use(cors({ exposedHeaders: ['Idempotent-Replayed', 'RateLimit', 'RateLimit-Policy', 'Retry-After', 'Location'] }));
  app.use(express.json({ limit: '100kb' }));

  app.get('/', (_req, res) => {
    res.json({
      name: 'Order Management API',
      version: '1.0.0',
      health: '/health',
      orders: '/api/v1/orders',
    });
  });

  app.get('/health', (_req, res) => {
    const db = isDbConnected() ? 'up' : 'down';
    res.status(db === 'up' ? 200 : 503).json({
      status: db === 'up' ? 'ok' : 'degraded',
      db,
      uptimeSeconds: Math.round(process.uptime()),
    });
  });

  app.use('/api/v1/orders', createOrderRouter({ writeLimiter: createWriteLimiter(rateLimit) }));

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}

module.exports = { createApp };
