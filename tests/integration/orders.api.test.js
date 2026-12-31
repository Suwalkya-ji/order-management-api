const request = require('supertest');
const { createApp } = require('../../src/app');
const Order = require('../../src/models/order.model');
const { startDb, clearDb, stopDb, API_KEY, validOrder } = require('../helpers');

const app = createApp({ rateLimit: { windowMs: 60_000, max: 10_000 } });
const BASE = '/api/v1/orders';

beforeAll(startDb);
afterEach(clearDb);
afterAll(stopDb);

const createOrder = (body = validOrder()) => request(app).post(BASE).set('X-API-Key', API_KEY).send(body);
const patchOrder = (id, body) => request(app).patch(`${BASE}/${id}`).set('X-API-Key', API_KEY).send(body);
const cancelOrder = (id, body = {}) => request(app).post(`${BASE}/${id}/cancel`).set('X-API-Key', API_KEY).send(body);

describe('POST /api/v1/orders', () => {
  test('creates a pending order with server-computed totals', async () => {
    const res = await createOrder();

    expect(res.status).toBe(201);
    expect(res.headers.location).toBe(`${BASE}/${res.body.data.id}`);
    expect(res.body.data).toMatchObject({
      status: 'pending',
      itemCount: 3,
      totalAmount: 6298,
      customer: { name: 'Aarav Mehta', email: 'aarav@example.com' },
    });
    expect(res.body.data.items[0].lineTotal).toBe(4999);
    expect(res.body.data.createdAt).toBeDefined();
    expect(res.body.data.updatedAt).toBeDefined();
    expect(res.body.data._id).toBeUndefined();
    expect(await Order.countDocuments()).toBe(1);
  });

  test('returns 401 without an API key and creates nothing', async () => {
    const res = await request(app).post(BASE).send(validOrder());
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('UNAUTHORIZED');
    expect(await Order.countDocuments()).toBe(0);
  });

  test('returns 401 with a wrong API key', async () => {
    const res = await request(app).post(BASE).set('X-API-Key', 'wrong').send(validOrder());
    expect(res.status).toBe(401);
  });

  test('returns 400 with field-level details for invalid input', async () => {
    const res = await createOrder({ customer: { name: '', email: 'bad' }, items: [{ productId: 'A', quantity: 0, price: -5 }] });

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
    const fields = res.body.error.details.map((d) => d.field);
    expect(fields).toEqual(expect.arrayContaining(['customer.name', 'customer.email', 'items.0.quantity', 'items.0.price']));
  });

  test('returns 400 for malformed JSON', async () => {
    const res = await request(app)
      .post(BASE)
      .set('X-API-Key', API_KEY)
      .set('Content-Type', 'application/json')
      .send('{"customer": ');
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('INVALID_JSON');
  });

  test('returns 400 when the body is missing', async () => {
    const res = await request(app).post(BASE).set('X-API-Key', API_KEY);
    expect(res.status).toBe(400);
  });
});

describe('GET /api/v1/orders/:id', () => {
  test('returns the order without needing an API key', async () => {
    const created = await createOrder();
    const res = await request(app).get(`${BASE}/${created.body.data.id}`);
    expect(res.status).toBe(200);
    expect(res.body.data.id).toBe(created.body.data.id);
  });

  test('returns 404 for an unknown id', async () => {
    const res = await request(app).get(`${BASE}/6772f1a2c3d4e5f601234567`);
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('NOT_FOUND');
  });

  test('returns 400 for a malformed id', async () => {
    const res = await request(app).get(`${BASE}/not-an-id`);
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('INVALID_ID');
  });
});

describe('GET /api/v1/orders', () => {
  test('lists newest first with pagination', async () => {
    for (let i = 0; i < 3; i += 1) {
      // eslint-disable-next-line no-await-in-loop
      await createOrder(validOrder({ customer: { name: `Customer ${i}`, email: `c${i}@example.com` } }));
    }
    const res = await request(app).get(`${BASE}?limit=2`);
    expect(res.status).toBe(200);
    expect(res.body.data).toHaveLength(2);
    expect(res.body.data[0].customer.name).toBe('Customer 2');
    expect(res.body.pagination).toEqual({ page: 1, limit: 2, total: 3, totalPages: 2 });

    const page2 = await request(app).get(`${BASE}?limit=2&page=2`);
    expect(page2.body.data).toHaveLength(1);
  });

  test('filters by status', async () => {
    const a = await createOrder();
    await createOrder();
    await patchOrder(a.body.data.id, { status: 'paid' });

    const paid = await request(app).get(`${BASE}?status=paid`);
    expect(paid.body.data.map((o) => o.id)).toEqual([a.body.data.id]);
  });

  test('rejects invalid query parameters', async () => {
    const res = await request(app).get(`${BASE}?status=lost&limit=0`);
    expect(res.status).toBe(400);
  });
});

describe('PATCH /api/v1/orders/:id', () => {
  test('replaces items and recalculates totals while pending', async () => {
    const { body } = await createOrder();
    const res = await patchOrder(body.data.id, { items: [{ productId: 'SKU-X', quantity: 3, price: 19.99 }] });

    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ itemCount: 3, totalAmount: 59.97 });
    expect(res.body.data.items).toHaveLength(1);
    expect(new Date(res.body.data.updatedAt) >= new Date(body.data.updatedAt)).toBe(true);
  });

  test('moves an order through pending -> paid -> shipped and sets timestamps', async () => {
    const { body } = await createOrder();
    const id = body.data.id;

    const paid = await patchOrder(id, { status: 'paid' });
    expect(paid.status).toBe(200);
    expect(paid.body.data.status).toBe('paid');
    expect(paid.body.data.paidAt).toBeDefined();

    const shipped = await patchOrder(id, { status: 'shipped' });
    expect(shipped.body.data.status).toBe('shipped');
    expect(shipped.body.data.shippedAt).toBeDefined();
    expect(shipped.body.data.paidAt).toBe(paid.body.data.paidAt);
  });

  test('returns 409 for an invalid transition (pending -> shipped)', async () => {
    const { body } = await createOrder();
    const res = await patchOrder(body.data.id, { status: 'shipped' });
    expect(res.status).toBe(409);
    expect(res.body.error).toMatchObject({
      code: 'INVALID_STATUS_TRANSITION',
      details: { from: 'pending', to: 'shipped', allowed: ['paid', 'cancelled'] },
    });
  });

  test('returns 409 when editing details after payment', async () => {
    const { body } = await createOrder();
    await patchOrder(body.data.id, { status: 'paid' });
    const res = await patchOrder(body.data.id, { customer: { name: 'Too Late', email: 'late@example.com' } });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('ORDER_NOT_EDITABLE');
  });

  test('requires an API key', async () => {
    const { body } = await createOrder();
    const res = await request(app).patch(`${BASE}/${body.data.id}`).send({ status: 'paid' });
    expect(res.status).toBe(401);
  });

  test('returns 404 for an unknown order', async () => {
    const res = await patchOrder('6772f1a2c3d4e5f601234567', { status: 'paid' });
    expect(res.status).toBe(404);
  });

  test('only one of two racing transitions wins', async () => {
    const { body } = await createOrder();
    const id = body.data.id;
    await patchOrder(id, { status: 'paid' });

    const [ship, cancel] = await Promise.all([patchOrder(id, { status: 'shipped' }), cancelOrder(id)]);
    const statuses = [ship.status, cancel.status].sort();
    expect(statuses).toEqual([200, 409]);

    // The stored order matches whichever request won, with no trace of the loser.
    const final = await Order.findById(id);
    if (ship.status === 200) {
      expect(final.status).toBe('shipped');
      expect(final.cancelledAt).toBeUndefined();
    } else {
      expect(final.status).toBe('cancelled');
      expect(final.shippedAt).toBeUndefined();
    }
  });
});

describe('POST /api/v1/orders/:id/cancel', () => {
  test('cancels a pending order with a reason, keeping the record', async () => {
    const { body } = await createOrder();
    const res = await cancelOrder(body.data.id, { reason: 'Customer changed their mind' });

    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ status: 'cancelled', cancellationReason: 'Customer changed their mind' });
    expect(res.body.data.cancelledAt).toBeDefined();
    expect(await Order.countDocuments()).toBe(1);
  });

  test('cancels a paid order', async () => {
    const { body } = await createOrder();
    await patchOrder(body.data.id, { status: 'paid' });
    const res = await cancelOrder(body.data.id);
    expect(res.status).toBe(200);
  });

  test('cannot cancel a shipped order', async () => {
    const { body } = await createOrder();
    await patchOrder(body.data.id, { status: 'paid' });
    await patchOrder(body.data.id, { status: 'shipped' });
    const res = await cancelOrder(body.data.id);
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('INVALID_STATUS_TRANSITION');
  });

  test('cannot cancel twice', async () => {
    const { body } = await createOrder();
    await cancelOrder(body.data.id);
    const res = await cancelOrder(body.data.id);
    expect(res.status).toBe(409);
  });

  test('works with no request body', async () => {
    const { body } = await createOrder();
    const res = await request(app).post(`${BASE}/${body.data.id}/cancel`).set('X-API-Key', API_KEY);
    expect(res.status).toBe(200);
  });
});

describe('system endpoints', () => {
  test('GET /health reports the database as up', async () => {
    const res = await request(app).get('/health');
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ status: 'ok', db: 'up' });
  });

  test('unknown routes return a JSON 404', async () => {
    const res = await request(app).get('/nope');
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('NOT_FOUND');
  });
});
