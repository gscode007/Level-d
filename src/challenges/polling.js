export const CHALLENGE_POLL_INTERVAL = 5 * 60_000;
const MAX_BACKOFF = 30 * 60_000;

// Keep polling, focus/visibility events and explicit refreshes on one request lane.
export function createChallengePoller({
  request, onSuccess, onError,
  background = false, canPoll = () => true,
  interval = CHALLENGE_POLL_INTERVAL,
  window: hostWindow = window, document: hostDocument = document,
  now = Date.now, setTimer = setTimeout, clearTimer = clearTimeout,
}) {
  let stopped = false;
  let running = null;
  let queued = null;
  let timer = null;
  let nextAt = 0;
  let failures = 0;

  function available() {
    return hostWindow.navigator?.onLine !== false
      && (background || hostDocument.visibilityState !== 'hidden')
      && canPoll();
  }
  function schedule() {
    clearTimer(timer);
    timer = null;
    if (!stopped && !running && available()) {
      timer = setTimer(() => { timer = null; void refresh(); }, Math.max(0, nextAt - now()));
    }
  }
  function refresh({ force = false, afterMutation = false } = {}) {
    if (stopped) return Promise.resolve();
    if (running) {
      if (afterMutation && !queued) {
        // An earlier read may predate the mutation. Run exactly one newer read.
        queued = running.then(() => { queued = null; return refresh({ force: true }); });
      }
      return queued || running;
    }
    if (!force && (!available() || now() < nextAt)) { schedule(); return Promise.resolve(); }
    clearTimer(timer);
    timer = null;
    running = Promise.resolve().then(() => stopped ? undefined : request()).then(result => {
      failures = 0;
      nextAt = now() + interval;
      if (!stopped) onSuccess?.(result);
    }, error => {
      failures += 1;
      const seconds = Number(error?.retryAfter);
      const retryAfter = Number.isFinite(seconds) ? Math.max(0, seconds) * 1000 : 0;
      nextAt = now() + Math.max(retryAfter, Math.min(MAX_BACKOFF, interval * 2 ** Math.min(failures, 10)));
      if (!stopped) onError?.(error);
    }).finally(() => {
      running = null;
      if (!queued) schedule();
    });
    return running;
  }
  function resume() { void refresh(); }
  hostWindow.addEventListener('focus', resume);
  hostWindow.addEventListener('online', resume);
  hostWindow.addEventListener('offline', schedule);
  hostDocument.addEventListener('visibilitychange', resume);
  void refresh();
  return {
    refresh,
    stop() {
      stopped = true;
      clearTimer(timer);
      hostWindow.removeEventListener('focus', resume);
      hostWindow.removeEventListener('online', resume);
      hostWindow.removeEventListener('offline', schedule);
      hostDocument.removeEventListener('visibilitychange', resume);
    },
  };
}
