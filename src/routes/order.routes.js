const express = require('express');
const controller = require('../controllers/order.controller');
const { requireApiKey } = require('../middleware/auth');
const { validate } = require('../middleware/validate');
const { idempotency } = require('../middleware/idempotency');
const {
  createOrderSchema,
  updateOrderSchema,
  cancelOrderSchema,
  listOrdersQuerySchema,
} = require('../validation/order.schemas');

/**
 * Reads are public; every write goes through:
 *   auth -> rate limit -> validation -> (idempotency) -> handler
 */
function createOrderRouter({ writeLimiter }) {
  const router = express.Router();
  const write = [requireApiKey, writeLimiter];

  router.get('/', validate(listOrdersQuerySchema, 'query'), controller.list);
  router.get('/:id', controller.get);

  router.post('/', ...write, validate(createOrderSchema), idempotency, controller.create);
  router.patch('/:id', ...write, validate(updateOrderSchema), controller.update);
  router.post('/:id/cancel', ...write, validate(cancelOrderSchema), controller.cancel);

  return router;
}

module.exports = { createOrderRouter };
