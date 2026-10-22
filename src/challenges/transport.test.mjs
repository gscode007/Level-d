import test from 'node:test';
import assert from 'node:assert/strict';
import { createChallengeTransport } from './transport.js';

const user = uid => ({ uid, getIdToken: async () => `token-${uid}` });
const response = (body, status = 200, retryAfter) => ({ ok: status === 200, status, headers: { get: () => retryAfter }, json: async () => body });

test('database quota pauses all consumers and manual retries until cooldown expires without returning stale data', async () => {
  let time = 0; let calls = 0; let mutations = 0;
  const api = createChallengeTransport({ getUser: () => user('a'), getOrigin: () => 'https://example.com', now: () => time, onMutation: () => mutations++, fetch: async () => ++calls === 1 ? response({ error: 'Usage limit reached.', code: 'QUOTA_EXCEEDED' }, 503, '300') : response({ quests: [] }) });
  await assert.rejects(api('today'), error => error.code === 'QUOTA_EXCEEDED' && error.retryAfter === 300 && error.status === 503);
  time = 60000;
  for (const action of ['list', 'get', 'complete']) await assert.rejects(api(action), error => error.code === 'QUOTA_EXCEEDED' && error.retryAfter === 240);
  assert.equal(calls, 1); assert.equal(mutations, 0);
  time = 300000;
  assert.deepEqual(await api('today'), { quests: [] });
  assert.equal(calls, 2);
});

test('quota cooldown belongs to the signed-in account and server origin', async () => {
  let actor = user('a'); let origin = 'https://one.example'; let calls = 0;
  const api = createChallengeTransport({ getUser: () => actor, getOrigin: () => origin, fetch: async () => ++calls === 1 ? response({ error: 'Quota.', code: 'QUOTA_EXCEEDED', retryAfter: 300 }, 503) : response({ ok: true }) });
  await assert.rejects(api('list'));
  actor = user('b'); assert.deepEqual(await api('list'), { ok: true });
  origin = 'https://two.example'; assert.deepEqual(await api('list'), { ok: true });
  assert.equal(calls, 3);
});

test('transport preserves authentication, fresh reads, failures and successful mutation notifications', async () => {
  let actor = null; let calls = 0; let mutations = 0; const requests = [];
  const api = createChallengeTransport({ getUser: () => actor, getOrigin: () => 'https://example.com', onMutation: () => mutations++, fetch: async (url, options) => { calls++; requests.push({ url, options }); return calls === 3 ? response({ error: 'Session expired.', code: 'SESSION_EXPIRED' }, 401) : response({ ok: true }); } });
  await assert.rejects(api('list'), /Sign in/); assert.equal(calls, 0);
  actor = user('a');
  await api('list'); await api('complete', { id: 'pact', action: 'list' });
  assert.equal(mutations, 1); assert.equal(requests[0].options.headers.Authorization, 'Bearer token-a');
  assert.equal(requests[0].options.cache, 'no-store'); assert.equal(JSON.parse(requests[1].options.body).action, 'complete');
  await assert.rejects(api('today'), error => error.code === 'SESSION_EXPIRED' && error.status === 401);
  await api('today'); assert.equal(calls, 4); assert.equal(mutations, 1);
});
