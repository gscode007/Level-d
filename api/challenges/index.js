import { initAdmin, admin } from '../../src/server/firebaseAdmin.js';
import { ChallengeService } from '../../src/challenges/service.js';
import { ChallengeError } from '../../src/challenges/domain.js';
export const config = { maxDuration: 300 };
// Token problems the user can fix by signing in again; any other verify failure is a server fault.
const SESSION_ERRORS = new Set(['auth/id-token-expired', 'auth/id-token-revoked', 'auth/argument-error', 'auth/invalid-id-token', 'auth/user-disabled', 'auth/user-not-found']);
const QUOTA_FAILURE = { status: 503, code: 'QUOTA_EXCEEDED', message: 'Challenges have reached their database usage limit. Please try again later.', retryAfter: 300 };
function sendFailure(res, failure) {
  if (failure.retryAfter) res.setHeader('Retry-After', String(failure.retryAfter));
  return res.status(failure.status).json({ error: failure.message, code: failure.code, ...(failure.retryAfter ? { retryAfter: failure.retryAfter } : {}) });
}
// Maps an unexpected failure to { status, code, message }. Only `message` reaches the user; details are logged.
export function classifyFailure(error) {
  const code = error?.code;
  const text = String(error?.message || '');
  if (code === 8 || code === 'resource-exhausted' || code === 'RESOURCE_EXHAUSTED' || code === 'firestore/resource-exhausted')
    return { ...QUOTA_FAILURE };
  if (code === 'admin/not-configured' || /^app\//.test(code) || /credential|private key|PEM/i.test(text) || code === 16 || code === 7)
    return { status: 503, code: 'SERVER_NOT_CONFIGURED', message: 'Challenges server is not configured. Check its Firebase Admin credentials.' };
  if (code === 14 || code === 4 || ['ECONNRESET', 'ETIMEDOUT', 'ENOTFOUND', 'EAI_AGAIN'].includes(code))
    return { status: 503, code: 'UPSTREAM_UNAVAILABLE', message: 'Challenges are temporarily unavailable. Retry in a moment.' };
  return { status: 500, code: 'INTERNAL_ERROR', message: 'Something went wrong with Challenges. Retry, and report it if it keeps happening.' };
}
export function createHandler({ getDatabase = initAdmin, verifyToken = token => admin.auth().verifyIdToken(token, true), createService = db => new ChallengeService(db), clock = () => Date.now() } = {}) {
// Best-effort backoff on each warm instance also protects against older clients.
let quotaRetryAt = 0;
return async function handler(req, res) {
  res.setHeader('Cache-Control', 'private, no-store');
  const origin = req.headers.origin;
  if (origin) {
    let local = false;
    try { const url = new URL(origin); local = url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname); } catch {}
    if (local || origin === 'https://life-rpg-gold.vercel.app') {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type');
      res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
      if (req.method === 'OPTIONS') return res.status(204).end();
    } else if (req.method === 'OPTIONS') return res.status(403).end();
  }
  if (req.method !== 'POST') return res.status(405).json({ error: 'Use POST.' });
  let input;
  try {
    const token = /^Bearer (.+)$/.exec(req.headers.authorization || '')?.[1];
    if (!token) return res.status(401).json({ error: 'Sign in to use Challenges.', code: 'UNAUTHENTICATED' });
    const db = getDatabase();
    let actor;
    try { actor = await verifyToken(token); }
    catch (error) {
      if (error?.code && !SESSION_ERRORS.has(error.code)) throw error;
      return res.status(401).json({ error: 'Your session expired. Sign in again.', code: 'SESSION_EXPIRED' });
    }
    try { input = typeof req.body === 'string' ? JSON.parse(req.body) : req.body; }
    catch { throw new ChallengeError('Invalid JSON request.'); }
    if (!input || JSON.stringify(input).length > 240000) throw new ChallengeError('Request too large.');
    const actions = ['list', 'today', 'create', 'delete', 'invitation', 'propose', 'review', 'complete', 'get', 'proof', 'settle', 'history'];
    if (!actions.includes(input.action)) throw new ChallengeError('Unknown challenge action.');
    if (quotaRetryAt > clock()) return sendFailure(res, { ...QUOTA_FAILURE, retryAfter: Math.max(1, Math.ceil((quotaRetryAt - clock()) / 1000)) });
    const service = createService(db);
    return res.status(200).json(await service[input.action](actor, input));
  } catch (error) {
    if (error instanceof ChallengeError) return res.status(error.status).json({ error: error.message, code: 'CHALLENGE_REJECTED' });
    const failure = classifyFailure(error);
    if (failure.code === 'QUOTA_EXCEEDED') quotaRetryAt = clock() + failure.retryAfter * 1000;
    console.error(`Challenges API ${failure.code} (action=${input?.action ?? 'unknown'}, cause=${error?.code ?? 'none'}):`, error);
    return sendFailure(res, failure);
  }
};
}
export default createHandler();
