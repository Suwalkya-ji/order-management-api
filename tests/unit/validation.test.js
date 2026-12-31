const {
  createOrderSchema,
  updateOrderSchema,
  cancelOrderSchema,
  listOrdersQuerySchema,
} = require('../../src/validation/order.schemas');
const { validOrder } = require('../helpers');

function issues(schema, input) {
  const result = schema.safeParse(input);
  return result.success ? [] : result.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`);
}

describe('createOrderSchema', () => {
  test('accepts a valid order and normalises it', () => {
    const result = createOrderSchema.parse(validOrder());
    expect(result.customer.email).toBe('aarav@example.com');
  });

  test('requires customer and at least one item', () => {
    expect(issues(createOrderSchema, { items: [] })).toEqual(
      expect.arrayContaining([expect.stringMatching(/^customer:/), expect.stringMatching(/^items: must contain at least one item/)]),
    );
  });

  test.each([
    ['zero quantity', { quantity: 0 }, /items\.0\.quantity: must be at least 1/],
    ['fractional quantity', { quantity: 1.5 }, /items\.0\.quantity: must be a whole number/],
    ['negative price', { price: -1 }, /items\.0\.price: must be zero or more/],
    ['too many decimals', { price: 10.999 }, /items\.0\.price: must have at most 2 decimal places/],
    ['price as string', { price: '10' }, /items\.0\.price: must be a number/],
  ])('rejects %s', (_name, change, expected) => {
    const order = validOrder();
    order.items[0] = { ...order.items[0], ...change };
    expect(issues(createOrderSchema, order).join('\n')).toMatch(expected);
  });

  test('rejects an invalid email', () => {
    expect(issues(createOrderSchema, validOrder({ customer: { name: 'A', email: 'nope' } })).join()).toMatch(/customer\.email/);
  });

  test('rejects unknown fields, including a client-set status or total', () => {
    expect(issues(createOrderSchema, validOrder({ status: 'paid' })).length).toBeGreaterThan(0);
    expect(issues(createOrderSchema, validOrder({ totalAmount: 1 })).length).toBeGreaterThan(0);
  });
});

describe('updateOrderSchema', () => {
  test('accepts a status change or a details change', () => {
    expect(updateOrderSchema.safeParse({ status: 'paid' }).success).toBe(true);
    expect(updateOrderSchema.safeParse({ customer: { name: 'Zoya', email: 'zoya@example.com' } }).success).toBe(true);
  });

  test('rejects an empty body', () => {
    expect(issues(updateOrderSchema, {}).join()).toMatch(/at least one of/);
  });

  test('rejects mixing status and details', () => {
    expect(issues(updateOrderSchema, { status: 'paid', items: [{ productId: 'A', quantity: 1, price: 1 }] }).join()).toMatch(/not both/);
  });

  test('does not allow cancelling or reverting through PATCH', () => {
    expect(updateOrderSchema.safeParse({ status: 'cancelled' }).success).toBe(false);
    expect(updateOrderSchema.safeParse({ status: 'pending' }).success).toBe(false);
  });
});

describe('cancelOrderSchema', () => {
  test('reason is optional', () => {
    expect(cancelOrderSchema.safeParse({}).success).toBe(true);
    expect(cancelOrderSchema.safeParse({ reason: 'changed mind' }).success).toBe(true);
  });
});

describe('listOrdersQuerySchema', () => {
  test('coerces paging values from query strings and applies defaults', () => {
    expect(listOrdersQuerySchema.parse({})).toEqual({ page: 1, limit: 20 });
    expect(listOrdersQuerySchema.parse({ page: '2', limit: '5' })).toEqual({ page: 2, limit: 5 });
  });

  test('caps limit at 100 and rejects unknown statuses', () => {
    expect(listOrdersQuerySchema.safeParse({ limit: '500' }).success).toBe(false);
    expect(listOrdersQuerySchema.safeParse({ status: 'lost' }).success).toBe(false);
  });
});
