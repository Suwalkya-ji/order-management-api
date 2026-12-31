const request = require('supertest');
const { createApp } = require('../../src/app');
const { startDb, clearDb, stopDb, API_KEY, OTHER_API_KEY, validOrder } = require('../helpers');

const BASE = '/api/v1/orders';
const LIMIT = 3;

beforeAll(startDb);
afterEach(clearDb);
afterAll(stopDb);

// A fresh app per test gives each test its own empty rate-limit counters.
const newApp = () => createApp({ rateLimit: { windowMs: 60_000, max: LIMIT } });
const create = (app, apiKey = API_KEY) => request(app).post(BASE).set('X-API-Key', apiKey).send(validOrder());

describe('rate limiting on write endpoints', () => {
  test(`allows ${LIMIT} writes per window, then returns 429 with Retry-After`, async () => {
    const app = newApp();
    for (let i = 0; i < LIMIT; i += 1) {
      // eslint-disable-next-line no-await-in-loop
      const res = await create(app);
      expect(res.status).toBe(201);
    }

    const blocked = await create(app);
    expect(blocked.status).toBe(429);
    expect(blocked.body.error.code).toBe('RATE_LIMITED');
    expect(Number(blocked.headers['retry-after'])).toBeGreaterThan(0);
    expect(blocked.headers.ratelimit).toMatch(/remaining=0/);
  });

  test('reports remaining budget on successful writes', async () => {
    const res = await create(newApp());
    expect(res.headers.ratelimit).toMatch(`remaining=${LIMIT - 1}`);
    expect(res.headers['ratelimit-policy']).toBeDefined();
  });

  test('each API key has its own budget', async () => {
    const app = newApp();
    for (let i = 0; i < LIMIT; i += 1) {
      // eslint-disable-next-line no-await-in-loop
      await create(app, API_KEY);
    }
    expect((await create(app, API_KEY)).status).toBe(429);
    expect((await create(app, OTHER_API_KEY)).status).toBe(201);
  });

  test('reads are not rate limited', async () => {
    const app = newApp();
    for (let i = 0; i < LIMIT + 2; i += 1) {
      // eslint-disable-next-line no-await-in-loop
      const res = await request(app).get(BASE);
      expect(res.status).toBe(200);
    }
  });
});
