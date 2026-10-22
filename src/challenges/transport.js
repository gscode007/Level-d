const READ_ACTIONS = new Set(['list', 'today', 'get', 'proof', 'history']);

// Share quota backoff across consumers, including manual retries and mutations.
// Do not cache private results: membership and day boundaries stay server-authoritative.
export function createChallengeTransport({ getUser, getOrigin, fetch: request = (...args) => fetch(...args), onMutation = () => {}, now = () => Date.now() }) {
  let quota = null;
  return async function challengeApi(action, input = {}) {
    const user = getUser();
    if (!user) { quota = null; throw new Error('Sign in to use Challenges.'); }
    const origin = getOrigin();
    if (quota && (quota.uid !== user.uid || quota.origin !== origin || quota.until <= now())) quota = null;
    if (quota) throw Object.assign(new Error(quota.message), { code: 'QUOTA_EXCEEDED', status: 503, retryAfter: Math.max(1, Math.ceil((quota.until - now()) / 1000)) });

    const response = await request(new URL('/api/challenges', origin), { method: 'POST', cache: 'no-store', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${await user.getIdToken()}` }, body: JSON.stringify({ ...input, action }) });
    let result;
    try { result = await response.json(); } catch { throw new Error('Challenges API is unavailable. Run the API server locally or open the configured hosted app.'); }
    if (!response.ok) {
      const message = result.error || 'Could not save. Retry when connected.';
      const seconds = Number(response.headers?.get('Retry-After') || result.retryAfter);
      const retryAfter = Number.isFinite(seconds) && seconds > 0 ? seconds : result.code === 'QUOTA_EXCEEDED' ? 300 : undefined;
      if (result.code === 'QUOTA_EXCEEDED') quota = { uid: user.uid, origin, message, until: now() + retryAfter * 1000 };
      throw Object.assign(new Error(message), { code: result.code, status: response.status, ...(retryAfter ? { retryAfter } : {}) });
    }
    if (!READ_ACTIONS.has(action)) onMutation();
    return result;
  };
}
