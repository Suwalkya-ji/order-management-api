# Order Management API

A small REST API for creating, reading, updating and cancelling orders, built with **Node.js, Express 5 and MongoDB (Mongoose)**. It includes API-key authentication, input validation, tests, and both bonus features: **idempotency keys** and **rate limiting**.

- **Live API:** https://order-management-api-4sak.onrender.com (try [/health](https://order-management-api-4sak.onrender.com/health) or [/api/v1/orders](https://order-management-api-4sak.onrender.com/api/v1/orders))
- **Postman collection:** [docs/postman_collection.json](docs/postman_collection.json)
- **System design (Part 2):** [docs/system-design.md](docs/system-design.md)

> The free Render tier sleeps when idle, so the first request after a pause can take 30–50 seconds.

## Run it locally

Needs Node.js 20+ and a MongoDB database (local, or a free MongoDB Atlas cluster).

```bash
npm install
cp .env.example .env    # set MONGODB_URI and API_KEYS
npm run dev             # http://localhost:3000
npm test                # 82 tests; uses an in-memory MongoDB, no setup needed
```

| Variable | Default | Purpose |
|---|---|---|
| `MONGODB_URI` | local MongoDB | Database connection string |
| `API_KEYS` | none (required in production) | Comma-separated keys allowed to make write requests |
| `RATE_LIMIT_MAX` / `RATE_LIMIT_WINDOW_MS` | `30` / `60000` | Write requests allowed per API key per window |

## Endpoints

Reads are public. Writes need an `X-API-Key` header. All amounts are in INR.

| Method | Path | Auth | What it does |
|---|---|---|---|
| `POST` | `/api/v1/orders` | key | Create an order (starts as `pending`). Supports `Idempotency-Key` |
| `GET` | `/api/v1/orders` | none | List orders, newest first. Optional `status`, `page`, `limit` |
| `GET` | `/api/v1/orders/:id` | none | Get one order |
| `PATCH` | `/api/v1/orders/:id` | key | Change the status (`paid`, `shipped`), **or** edit customer and items while `pending` |
| `POST` | `/api/v1/orders/:id/cancel` | key | Cancel an order (optional `reason`) |
| `GET` | `/health` | none | API and database status |

**Order lifecycle:** `pending → paid → shipped`, and `pending` or `paid` can be `cancelled`. `shipped` and `cancelled` are final. `paidAt`, `shippedAt` and `cancelledAt` are set automatically.

**Example:**

```bash
curl -X POST $BASE/api/v1/orders \
  -H "X-API-Key: $KEY" -H "Content-Type: application/json" \
  -H "Idempotency-Key: order-123" \
  -d '{
    "customer": { "name": "Aarav Mehta", "email": "aarav@example.com" },
    "items": [{ "productId": "SKU-LINEN-SHIRT", "name": "Linen Shirt", "quantity": 2, "price": 2499.50 }]
  }'
```

The response is `201` with the order, including server-calculated `lineTotal`, `itemCount` and `totalAmount`.

**Errors** always have the same shape:

```json
{ "error": { "code": "VALIDATION_ERROR", "message": "Request validation failed",
             "details": [{ "field": "items.0.quantity", "message": "must be at least 1" }] } }
```

Main codes: `400` invalid input, `401` missing or wrong API key, `404` order not found, `409` change not allowed (for example, cancelling a shipped order), `422` idempotency key reused with a different body, `429` rate limit exceeded.

## Design choices

- **Simple layers:** routes → middleware (auth, rate limit, validation, idempotency) → controllers → services → MongoDB. The status rules and price calculations are plain functions in [orderRules.js](src/domain/orderRules.js), which makes them easy to test.
- **The server calculates totals** in paise (whole numbers), which avoids rounding errors such as `59.970000000000006`. Clients can't send totals.
- **Strict validation** with Zod. Unknown fields are rejected, so a typo fails loudly instead of being ignored.
- **Cancel instead of delete.** Orders are financial records, so cancelling keeps the order.
- **Safe concurrent updates.** Updates only apply if the order is still in the status that was checked, so if "ship" and "cancel" arrive together, exactly one wins and the other gets `409`.
- **API keys instead of JWT.** The writers are other services, not users logging in, so a simple API key fits better.
- **MongoDB:** an order and its items are always read together, so the items are stored inside the order document.

## Bonus: idempotency

Send an `Idempotency-Key` header with `POST /api/v1/orders`. If the request is repeated (for example, a client retrying after a timeout), no duplicate order is created.

- The first request saves the key in MongoDB. A **unique index** ensures only one request can do this, even when several arrive at once.
- The response is saved with the key. A repeat with the same key and body gets the **same response back** (header `Idempotent-Replayed: true`).
- The same key with a different body returns `422`. A repeat while the first is still running returns `409`.
- Keys are separate per API key and expire after 24 hours.

Code: [idempotency.js](src/middleware/idempotency.js)

## Bonus: rate limiting

Write endpoints allow **30 requests per minute per API key** (reads aren't limited), using `express-rate-limit`. Over the limit, the API returns `429` with a `Retry-After` header. Limiting by API key rather than IP means one busy client can't use up another client's allowance.

Code: [rateLimit.js](src/middleware/rateLimit.js)

**Load test:**

```bash
npm run loadtest -- --url https://order-management-api-4sak.onrender.com --key <API_KEY> --requests 50
```

Output against the live deployment (50 requests, 10 at a time):

```
Status codes
  201 created       30
  429 rate limited  20

Took 1.9s (25.7 req/s)
Latency ms: p50 322, p95 1049, max 1306

First 429 on request #31:
  retry-after: 59
  ratelimit: limit=30, remaining=0, reset=59
  ratelimit-policy: 30;w=60
  body: { "error": { "code": "RATE_LIMITED", "message": "Too many write requests: the limit is 30 per 60 seconds. Retry after the time in the Retry-After header." } }
```

Exactly 30 writes succeeded, and request 31 onwards got `429` with a `Retry-After` header.

![Load test against the live deployment: 30 created, 20 rate limited](docs/images/load-test.png)

## Tests

`npm test` runs 82 tests:

- **Unit tests** cover the status rules, price calculations, validation and API-key checks.
- **Integration tests** call the real API against an in-memory MongoDB. They cover every endpoint, error cases, duplicate requests with the same idempotency key, the rate limiter, and two updates racing.

GitHub Actions runs the tests on every push.

> The test script uses Node's `--experimental-vm-modules` flag. Without it, the MongoDB driver can't connect inside Jest.

## Deployment

Hosted on **Render** (free tier) with **MongoDB Atlas** (free cluster).

1. In Atlas, create a free cluster and a database user, and allow access from `0.0.0.0/0` (Render's free tier has no fixed IP).
2. In Render, choose **New → Blueprint** and pick this repo. [render.yaml](render.yaml) does the rest. Enter `MONGODB_URI` and `API_KEYS` when asked.
3. Check `/health` shows `"db": "up"`, then run the Postman collection against the live URL (see below).

## Postman collection

[docs/postman_collection.json](docs/postman_collection.json) has every endpoint plus the main error cases (401, 400, 404, 409, 422), with test scripts that check each response. Every request includes a **saved example response recorded from the live deployment**.

1. In Postman, **Import** the file.
2. On the collection's **Variables** tab, set `apiKey`. `baseUrl` already points to the live URL (change it to `http://localhost:3000` to run locally).
3. Click **Run** to run all 21 requests in order. "Create order" saves the new order's ID for the requests after it.

Or from the command line: `npx newman run docs/postman_collection.json --env-var baseUrl=<url> --env-var apiKey=<key>`

## Trade-offs

Kept simple for the time limit. For production I would:

- Store rate-limit counters in Redis, so the limit holds across several server instances.
- Store API keys in the database (hashed, per client, revocable) instead of an environment variable.
- Look up prices from a product catalogue instead of trusting the client.
- Keep a history of status changes, not just the latest status.
- Add currency, tax and discounts.
