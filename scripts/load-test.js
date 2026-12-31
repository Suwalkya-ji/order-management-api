#!/usr/bin/env node
/**
 * Minimal load test for the write rate limiter. No dependencies (uses Node's fetch).
 *
 *   npm run loadtest -- --url https://<your-app>.onrender.com --key <API_KEY>
 *   npm run loadtest -- --url http://localhost:3000 --key dev-key-change-me --requests 50 --concurrency 10
 *
 * Fires N concurrent POST /api/v1/orders requests and reports the status codes,
 * latency, and what a rate-limited (429) response looks like.
 */

function parseArgs(argv) {
  const args = { url: 'http://localhost:3000', key: process.env.API_KEY, requests: 50, concurrency: 10 };
  for (let i = 0; i < argv.length; i += 2) {
    const name = argv[i].replace(/^--/, '');
    args[name] = ['requests', 'concurrency'].includes(name) ? Number(argv[i + 1]) : argv[i + 1];
  }
  if (!args.key) {
    console.error('Missing --key <API_KEY> (or set the API_KEY environment variable)');
    process.exit(1);
  }
  args.url = args.url.replace(/\/$/, '');
  return args;
}

function orderBody(i) {
  return {
    customer: { name: `Load Test ${i}`, email: `loadtest+${i}@example.com` },
    items: [{ productId: 'SKU-LOADTEST', name: 'Load test item', quantity: 1, price: 99.99 }],
  };
}

async function main() {
  const { url, key, requests, concurrency } = parseArgs(process.argv.slice(2));
  const endpoint = `${url}/api/v1/orders`;

  console.log(`POST ${endpoint}`);
  console.log(`${requests} requests, ${concurrency} at a time\n`);

  const results = [];
  let next = 0;
  let first429 = null;
  const started = Date.now();

  async function worker() {
    while (next < requests) {
      const i = next;
      next += 1;
      const t0 = performance.now();
      try {
        // eslint-disable-next-line no-await-in-loop
        const res = await fetch(endpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-API-Key': key },
          body: JSON.stringify(orderBody(i)),
        });
        // eslint-disable-next-line no-await-in-loop
        const body = await res.json().catch(() => null);
        const ms = performance.now() - t0;
        results.push({ i, status: res.status, ms, remaining: res.headers.get('ratelimit') });
        if (res.status === 429 && !first429) {
          first429 = {
            request: i + 1,
            headers: {
              'retry-after': res.headers.get('retry-after'),
              ratelimit: res.headers.get('ratelimit'),
              'ratelimit-policy': res.headers.get('ratelimit-policy'),
            },
            body,
          };
        }
      } catch (err) {
        results.push({ i, status: 'network-error', ms: performance.now() - t0, error: err.message });
      }
    }
  }

  await Promise.all(Array.from({ length: Math.min(concurrency, requests) }, worker));
  const elapsed = (Date.now() - started) / 1000;

  const counts = results.reduce((acc, r) => ({ ...acc, [r.status]: (acc[r.status] || 0) + 1 }), {});
  const latencies = results.map((r) => r.ms).sort((a, b) => a - b);
  const pct = (p) => latencies[Math.min(latencies.length - 1, Math.floor((p / 100) * latencies.length))].toFixed(0);

  console.log('Status codes');
  Object.entries(counts).forEach(([status, n]) => {
    const label = { 201: 'created', 429: 'rate limited', 401: 'unauthorized' }[status] || '';
    console.log(`  ${status} ${label.padEnd(13)} ${n}`);
  });
  console.log(`\nTook ${elapsed.toFixed(1)}s (${(results.length / elapsed).toFixed(1)} req/s)`);
  console.log(`Latency ms: p50 ${pct(50)}, p95 ${pct(95)}, max ${latencies[latencies.length - 1].toFixed(0)}`);

  if (first429) {
    console.log(`\nFirst 429 on request #${first429.request}:`);
    console.log(JSON.stringify(first429, null, 2));
  } else {
    console.log('\nNo request was rate limited. Increase --requests above the limit (default 30 a minute).');
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
