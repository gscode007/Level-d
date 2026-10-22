import test from 'node:test';
import assert from 'node:assert/strict';
import { CHALLENGE_POLL_INTERVAL, createChallengePoller } from './polling.js';

const settle = () => new Promise(resolve => setImmediate(resolve));

function fixture(options = {}) {
  let time = 0;
  let sequence = 0;
  const timers = new Map();
  const hostWindow = new EventTarget();
  hostWindow.navigator = { onLine: true };
  const hostDocument = new EventTarget();
  hostDocument.visibilityState = 'visible';
  const calls = [];
  const results = [];
  const errors = [];
  const poller = createChallengePoller({
    ...options,
    request: () => { calls.push(time); return options.request?.() ?? { ok: true }; },
    onSuccess: value => results.push(value), onError: error => errors.push(error),
    window: hostWindow, document: hostDocument,
    now: () => time,
    setTimer: (callback, delay) => { const id = ++sequence; timers.set(id, { callback, at: time + delay }); return id; },
    clearTimer: id => timers.delete(id),
  });
  return {
    poller, calls, results, errors, timers,
    async advance(milliseconds) {
      const until = time + milliseconds;
      while (true) {
        const next = [...timers.entries()].sort((a, b) => a[1].at - b[1].at)[0];
        if (!next || next[1].at > until) break;
        time = next[1].at; timers.delete(next[0]); next[1].callback(); await settle();
      }
      time = until;
      await settle();
    },
    async visibility(value) { hostDocument.visibilityState = value; hostDocument.dispatchEvent(new Event('visibilitychange')); await settle(); },
    async online(value) { hostWindow.navigator.onLine = value; hostWindow.dispatchEvent(new Event(value ? 'online' : 'offline')); await settle(); },
    async focus() { hostWindow.dispatchEvent(new Event('focus')); await settle(); },
  };
}

test('polls every five minutes and deduplicates focus and visibility events', async () => {
  const f = fixture(); await settle();
  assert.equal(CHALLENGE_POLL_INTERVAL, 300_000);
  assert.equal(f.calls.length, 1);
  await f.focus(); await f.visibility('visible');
  await f.advance(299_999);
  assert.equal(f.calls.length, 1);
  await f.advance(1);
  assert.equal(f.calls.length, 2);
  f.poller.stop();
});

test('suspends background browser polling and catches up once when visible', async () => {
  const f = fixture(); await settle();
  await f.visibility('hidden');
  assert.equal(f.timers.size, 0);
  await f.advance(20 * 60_000); await f.focus();
  assert.equal(f.calls.length, 1);
  await f.visibility('visible'); await f.focus();
  assert.equal(f.calls.length, 2);
  f.poller.stop();
});

test('offline polling waits for reconnect; desktop polling continues when hidden', async () => {
  const f = fixture({ background: true }); await settle();
  await f.visibility('hidden');
  await f.advance(CHALLENGE_POLL_INTERVAL);
  assert.equal(f.calls.length, 2);
  await f.online(false);
  assert.equal(f.timers.size, 0);
  await f.advance(CHALLENGE_POLL_INTERVAL);
  assert.equal(f.calls.length, 2);
  await f.online(true);
  assert.equal(f.calls.length, 3);
  f.poller.stop();
});

test('failures back off, honor longer Retry-After and reset after success', async () => {
  let attempts = 0;
  const f = fixture({ request: () => {
    attempts += 1;
    if (attempts === 1) throw Object.assign(new Error('Quota exceeded'), { retryAfter: 1800 });
    if (attempts === 2) throw new Error('Still unavailable');
    return { ok: true };
  } });
  await settle();
  await f.advance(29 * 60_000); await f.focus(); await f.visibility('visible');
  assert.equal(attempts, 1);
  await f.advance(60_000);
  assert.equal(attempts, 2);
  await f.advance(20 * 60_000);
  assert.equal(attempts, 3);
  await f.advance(CHALLENGE_POLL_INTERVAL);
  assert.equal(attempts, 4);
  assert.equal(f.errors.length, 2);
  f.poller.stop();
});

test('serializes requests and queues just one fresh read after mutations', async () => {
  const resolvers = [];
  let attempts = 0;
  const f = fixture({ request: () => { attempts += 1; return new Promise(resolve => resolvers.push(resolve)); } });
  await settle();
  const same = f.poller.refresh({ force: true });
  const changed = f.poller.refresh({ force: true, afterMutation: true });
  const changedAgain = f.poller.refresh({ force: true, afterMutation: true });
  assert.equal(changed, changedAgain);
  assert.equal(attempts, 1);
  resolvers[0]({ revision: 1 }); await same; await settle();
  assert.equal(attempts, 2);
  resolvers[1]({ revision: 2 }); await changed;
  assert.deepEqual(f.results, [{ revision: 1 }, { revision: 2 }]);
  f.poller.stop();
});

test('manual and desktop wake refreshes can run immediately without waiting for a timer', async () => {
  const f = fixture(); await settle();
  await f.visibility('hidden');
  await f.poller.refresh({ force: true });
  assert.equal(f.calls.length, 2);
  assert.equal(f.timers.size, 0);
  f.poller.stop();
});

test('stopping removes listeners and ignores late request results and queued work', async () => {
  let resolveRequest;
  let attempts = 0;
  const f = fixture({ request: () => { attempts += 1; return new Promise(resolve => { resolveRequest = resolve; }); } });
  await settle();
  const queued = f.poller.refresh({ force: true, afterMutation: true });
  f.poller.stop();
  resolveRequest({ stale: true }); await queued;
  await f.focus(); await f.visibility('visible'); await f.advance(60 * 60_000);
  assert.equal(attempts, 1);
  assert.deepEqual(f.results, []);
  assert.equal(f.timers.size, 0);
});

test('inactive list polling stays paused while a detail is open', async () => {
  let selected = false;
  const f = fixture({ canPoll: () => !selected }); await settle();
  selected = true;
  await f.advance(CHALLENGE_POLL_INTERVAL); await f.focus();
  assert.equal(f.calls.length, 1);
  selected = false;
  await f.poller.refresh({ force: true });
  assert.equal(f.calls.length, 2);
  assert.equal(f.timers.size, 1);
  f.poller.stop();
});
