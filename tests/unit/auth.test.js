const { requireApiKey, fingerprint } = require('../../src/middleware/auth');
const { stableStringify } = require('../../src/middleware/idempotency');

function fakeReq(headers = {}) {
  const lower = Object.fromEntries(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v]));
  return { get: (name) => lower[name.toLowerCase()] };
}

describe('requireApiKey', () => {
  test('accepts a valid key in X-API-Key and identifies the client', () => {
    const req = fakeReq({ 'X-API-Key': 'test-key-1' });
    const next = jest.fn();
    requireApiKey(req, {}, next);
    expect(next).toHaveBeenCalled();
    expect(req.client.id).toBe(fingerprint('test-key-1'));
  });

  test('rejects a missing key with 401', () => {
    expect(() => requireApiKey(fakeReq(), {}, jest.fn())).toThrow(expect.objectContaining({ status: 401 }));
  });

  test('rejects a wrong key with 401', () => {
    expect(() => requireApiKey(fakeReq({ 'X-API-Key': 'nope' }), {}, jest.fn())).toThrow(
      expect.objectContaining({ status: 401, message: 'Invalid API key.' }),
    );
  });

  test('fingerprints are stable, distinct and do not contain the key', () => {
    expect(fingerprint('test-key-1')).toBe(fingerprint('test-key-1'));
    expect(fingerprint('test-key-1')).not.toBe(fingerprint('test-key-2'));
    expect(fingerprint('test-key-1')).not.toContain('test-key');
  });
});

describe('stableStringify', () => {
  test('ignores object key order', () => {
    expect(stableStringify({ a: 1, b: { c: 2, d: [1, 2] } })).toBe(stableStringify({ b: { d: [1, 2], c: 2 }, a: 1 }));
  });

  test('keeps array order significant', () => {
    expect(stableStringify([1, 2])).not.toBe(stableStringify([2, 1]));
  });
});
