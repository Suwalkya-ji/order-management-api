const { z } = require('zod');
const { STATUSES } = require('../domain/orderRules');

const MAX_ITEMS = 100;

const money = z
  .number({ error: 'must be a number' })
  .nonnegative('must be zero or more')
  .max(10_000_000, 'is too large')
  .refine((v) => Math.abs(v * 100 - Math.round(v * 100)) < 1e-6, 'must have at most 2 decimal places');

const customerSchema = z
  .object({
    name: z.string().trim().min(1, 'is required').max(100),
    email: z.string().trim().toLowerCase().email('must be a valid email address').max(254),
  })
  .strict();

const lineItemSchema = z
  .object({
    productId: z.string().trim().min(1, 'is required').max(64),
    name: z.string().trim().min(1).max(200).optional(),
    quantity: z
      .number({ error: 'must be a number' })
      .int('must be a whole number')
      .min(1, 'must be at least 1')
      .max(1000, 'must be at most 1000'),
    price: money,
  })
  .strict();

const itemsSchema = z
  .array(lineItemSchema)
  .min(1, 'must contain at least one item')
  .max(MAX_ITEMS, `must contain at most ${MAX_ITEMS} items`);

const createOrderSchema = z
  .object({
    customer: customerSchema,
    items: itemsSchema,
  })
  .strict();

// Status changes through PATCH are limited to forward progress;
// cancelling has its own endpoint so it can carry a reason.
const updateOrderSchema = z
  .object({
    customer: customerSchema.optional(),
    items: itemsSchema.optional(),
    status: z.enum(['paid', 'shipped']).optional(),
  })
  .strict()
  .refine((body) => Object.keys(body).length > 0, {
    message: 'provide at least one of: customer, items, status',
  })
  .refine(
    (body) => !(body.status && (body.customer || body.items)),
    { message: 'change either the status or the order details in one request, not both' },
  );

const cancelOrderSchema = z
  .object({
    reason: z.string().trim().min(1).max(500).optional(),
  })
  .strict();

const listOrdersQuerySchema = z.object({
  status: z.enum(STATUSES).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

module.exports = {
  createOrderSchema,
  updateOrderSchema,
  cancelOrderSchema,
  listOrdersQuerySchema,
};
