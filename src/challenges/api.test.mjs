import test from 'node:test';
import assert from 'node:assert/strict';
import { createHandler } from '../../api/challenges/index.js';
import cron from '../../api/challenges/reconcile.js';
import { ChallengeService } from './service.js';
import { MemoryStore } from '../../tests/challenges/memoryStore.js';
const actor = { uid: 'a', email: 'a@example.com', email_verified: true };
const db = new MemoryStore();
const handler = createHandler({ getDatabase: () => db, verifyToken: async token => { if (token !== 'valid') throw new Error('invalid'); return actor; }, createService: database => new ChallengeService(database) });
function response() { return { headers: {}, code: 200, setHeader(key, value) { this.headers[key] = value; }, status(code) { this.code = code; return this; }, json(value) { this.body = value; return this; }, end() { return this; } }; }
test('API refuses missing/invalid tokens, unsafe actions and invalid JSON; never caches private responses', async () => {
  for (const headers of [{}, { authorization: 'Bearer invalid' }]) { const res = response(); await handler({ method: 'POST', headers, body: { action: 'list' } }, res); assert.equal(res.code, 401); assert.equal(res.headers['Cache-Control'], 'private, no-store'); }
  for (const body of ['{broken', { action: 'constructor' }, { action: 'reconcile' }]) { const res = response(); await handler({ method: 'POST', headers: { authorization: 'Bearer valid' }, body }, res); assert.equal(res.code, 400); }
  const res = response(); await handler({ method: 'GET', headers: {} }, res); assert.equal(res.code, 405);
});
test('cron refuses all invocations without its configured secret', async () => {
  const old = process.env.CRON_SECRET; delete process.env.CRON_SECRET;
  try { const res = response(); await cron({ method: 'GET', headers: { authorization: 'Bearer undefined' } }, res); assert.equal(res.code, 401); }
  finally { if (old !== undefined) process.env.CRON_SECRET = old; }
});
test('desktop widget CORS preflight supports loopback origins but does not bypass authentication', async () => {
  const preflight = response(); await handler({ method: 'OPTIONS', headers: { origin: 'http://localhost:5174' } }, preflight);
  assert.equal(preflight.code, 204); assert.equal(preflight.headers['Access-Control-Allow-Origin'], 'http://localhost:5174');
  const privateRead = response(); await handler({ method: 'POST', headers: { origin: 'http://localhost:5174' }, body: { action: 'today' } }, privateRead);
  assert.equal(privateRead.code, 401);
  const other = response(); await handler({ method: 'OPTIONS', headers: { origin: 'https://example.com' } }, other);
  assert.equal(other.code, 403); assert.equal(other.headers['Access-Control-Allow-Origin'], undefined);
});
test('API reports the real cause of unexpected failures instead of blaming configuration', async () => {
  const run = async (overrides) => { const res = response(); const errors = []; const log = console.error; console.error = (...args) => errors.push(args); try { await createHandler({ getDatabase: () => db, verifyToken: async () => actor, createService: database => new ChallengeService(database), ...overrides })({ method: 'POST', headers: { authorization: 'Bearer valid' }, body: { action: 'list' } }, res); } finally { console.error = log; } return { res, errors }; };
  const missing = await run({ getDatabase: () => { throw Object.assign(new Error('No Firebase credentials.'), { code: 'admin/not-configured' }); } });
  assert.equal(missing.res.code, 503); assert.equal(missing.res.body.code, 'SERVER_NOT_CONFIGURED'); assert.equal(missing.errors.length, 1);
  const outage = await run({ createService: () => ({ list: async () => { throw Object.assign(new Error('14 UNAVAILABLE'), { code: 14 }); } }) });
  assert.equal(outage.res.code, 503); assert.equal(outage.res.body.code, 'UPSTREAM_UNAVAILABLE');
  const quota = await run({ createService: () => ({ list: async () => { throw Object.assign(new Error('8 RESOURCE_EXHAUSTED: Quota exceeded.'), { code: 8 }); } }) });
  assert.equal(quota.res.code, 503); assert.equal(quota.res.body.code, 'QUOTA_EXCEEDED'); assert.equal(quota.res.body.retryAfter, 300); assert.equal(quota.res.headers['Retry-After'], '300');
  assert.doesNotMatch(quota.res.body.error, /credential|configuration/i);
  const bug = await run({ createService: () => ({ list: async () => { throw new TypeError("Cannot read properties of undefined (reading 'uid')"); } }) });
  assert.equal(bug.res.code, 500); assert.equal(bug.res.body.code, 'INTERNAL_ERROR'); assert.doesNotMatch(bug.res.body.error, /uid|undefined/); assert.match(String(bug.errors[0][0]), /action=list/);
  const revokedCheckFailed = await run({ verifyToken: async () => { throw Object.assign(new Error('Credential implementation failed'), { code: 'app/invalid-credential' }); } });
  assert.equal(revokedCheckFailed.res.code, 503); assert.equal(revokedCheckFailed.res.body.code, 'SERVER_NOT_CONFIGURED');
  const expired = await run({ verifyToken: async () => { throw Object.assign(new Error('expired'), { code: 'auth/id-token-expired' }); } });
  assert.equal(expired.res.code, 401); assert.equal(expired.res.body.code, 'SESSION_EXPIRED');
});
test('warm API instance backs off quota failures for older clients while still checking authentication', async () => {
  let time = 0; let reads = 0;
  const api = createHandler({ getDatabase: () => db, clock: () => time, verifyToken: async token => { if (token !== 'valid') throw Object.assign(new Error('expired'), { code: 'auth/id-token-expired' }); return actor; }, createService: () => ({ list: async () => { if (++reads === 1) throw Object.assign(new Error('Quota exceeded.'), { code: 8 }); return { challenges: [] }; } }) });
  const call = async (token = 'valid') => { const res = response(); await api({ method: 'POST', headers: { authorization: `Bearer ${token}` }, body: { action: 'list' } }, res); return res; };
  const log = console.error; console.error = () => {};
  try {
    assert.equal((await call()).body.code, 'QUOTA_EXCEEDED');
    time = 60000;
    const blocked = await call(); assert.equal(blocked.code, 503); assert.equal(blocked.headers['Retry-After'], '240'); assert.equal(reads, 1);
    assert.equal((await call('expired')).code, 401); assert.equal(reads, 1);
    time = 300000; assert.equal((await call()).code, 200); assert.equal(reads, 2);
  } finally { console.error = log; }
});
