const request = require('supertest');
const { createApp } = require('../../src/app');
const Order = require('../../src/models/order.model');
const IdempotencyKey = require('../../src/models/idempotencyKey.model');
const { startDb, clearDb, stopDb, API_KEY, OTHER_API_KEY, validOrder } = require('../helpers');

const app = createApp({ rateLimit: { windowMs: 60_000, max: 10_000 } });
const BASE = '/api/v1/orders';

beforeAll(startDb);
afterEach(clearDb);
afterAll(stopDb);

const post = (key, body = validOrder(), apiKey = API_KEY) =>
  request(app).post(BASE).set('X-API-Key', apiKey).set('Idempotency-Key', key).send(body);

describe('Idempotency-Key on POST /api/v1/orders', () => {
  test('a repeated request returns the original order instead of creating a duplicate', async () => {
    const first = await post('key-1');
    const second = await post('key-1');

    expect(first.status).toBe(201);
    expect(second.status).toBe(201);
    expect(second.body.data.id).toBe(first.body.data.id);
    expect(first.headers['idempotent-replayed']).toBeUndefined();
    expect(second.headers['idempotent-replayed']).toBe('true');
    expect(await Order.countDocuments()).toBe(1);
  });

  test('the same body with fields in a different order still counts as the same request', async () => {
    const body = validOrder();
    const reordered = { items: body.items, customer: { email: body.customer.email, name: body.customer.name } };
    await post('key-1', body);
    const res = await post('key-1', reordered);
    expect(res.headers['idempotent-replayed']).toBe('true');
    expect(await Order.countDocuments()).toBe(1);
  });

  test('reusing a key with a different body is rejected with 422', async () => {
    await post('key-1');
    const res = await post('key-1', validOrder({ customer: { name: 'Someone Else', email: 'else@example.com' } }));
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('IDEMPOTENCY_KEY_REUSED');
    expect(await Order.countDocuments()).toBe(1);
  });

  test('different keys create different orders', async () => {
    const a = await post('key-a');
    const b = await post('key-b');
    expect(a.body.data.id).not.toBe(b.body.data.id);
    expect(await Order.countDocuments()).toBe(2);
  });

  test('keys are scoped per API key, so two clients cannot collide', async () => {
    const a = await post('shared-key', validOrder(), API_KEY);
    const b = await post('shared-key', validOrder(), OTHER_API_KEY);
    expect(b.status).toBe(201);
    expect(b.headers['idempotent-replayed']).toBeUndefined();
    expect(a.body.data.id).not.toBe(b.body.data.id);
  });

  test('concurrent requests with the same key create exactly one order', async () => {
    const results = await Promise.all(Array.from({ length: 5 }, () => post('race-key')));
    const created = results.filter((r) => r.status === 201);

    expect(await Order.countDocuments()).toBe(1);
    expect(created.length).toBeGreaterThanOrEqual(1);
    // Losers either get the replayed order or a 409 "still in progress".
    results.forEach((r) => expect([201, 409]).toContain(r.status));
    new Set(created.map((r) => r.body.data.id)).forEach((id) => expect(id).toBe(created[0].body.data.id));
  });

  test('a request that fails validation does not use up the key', async () => {
    const bad = await post('key-1', { items: [] });
    expect(bad.status).toBe(400);
    const good = await post('key-1');
    expect(good.status).toBe(201);
    expect(good.headers['idempotent-replayed']).toBeUndefined();
  });

  test('stores a completed record with an expiry', async () => {
    await post('key-1');
    const record = await IdempotencyKey.findOne({ key: 'key-1' }).lean();
    expect(record).toMatchObject({ status: 'completed', responseStatus: 201 });
    expect(record.expiresAt.getTime()).toBeGreaterThan(Date.now());
  });

  test('rejects malformed keys', async () => {
    const res = await post('has spaces in it');
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('INVALID_IDEMPOTENCY_KEY');
  });

  test('requests without the header are not deduplicated', async () => {
    await request(app).post(BASE).set('X-API-Key', API_KEY).send(validOrder());
    await request(app).post(BASE).set('X-API-Key', API_KEY).send(validOrder());
    expect(await Order.countDocuments()).toBe(2);
  });
});
