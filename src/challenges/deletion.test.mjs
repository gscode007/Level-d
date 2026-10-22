import test from 'node:test';
import assert from 'node:assert/strict';
import { ChallengeService, DELETION_WINDOW_MS, hashToken } from './service.js';
import { MemoryStore } from '../../tests/challenges/memoryStore.js';
import { createHandler } from '../../api/challenges/index.js';
const owner = { uid: 'alice', email: 'alice@example.com', email_verified: true };
const partner = { uid: 'bob', email: 'bob@example.com', email_verified: true };
const outsider = { uid: 'eve', email: 'eve@example.com', email_verified: true };
const input = { title: 'Delete me', email: partner.email, timezone: 'Asia/Kolkata', durationDays: 60, requestId: 'create' };
async function setup() {
  const createdAt = Date.parse('2026-10-04T20:30:00Z'); let now = createdAt;
  const db = new MemoryStore(); const service = new ChallengeService(db, () => now);
  const created = await service.create(owner, input);
  return { db, service, ...created, createdAt, setTime: value => { now = value; } };
}
test('deletion is creator-only, requires explicit confirmation and ignores forged identity/time', async () => {
  const { service, id } = await setup();
  for (const confirm of [undefined, false, 'true']) await assert.rejects(service.delete(owner, { id, confirm }), /Confirm deletion/);
  await service.invitation(partner, { id, accept: true });
  for (const actor of [partner, outsider]) await assert.rejects(service.delete(actor, { id, confirm: true, uid: owner.uid, createdAt: Date.now() }), /creator/);
  assert.equal((await service.get(owner, { id })).challenge.canDelete, true);
  assert.equal((await service.get(partner, { id })).challenge.canDelete, false);
});
test('window is exactly 72 elapsed hours from creation, independent of timezone or activation', async () => {
  const open = await setup();
  open.setTime(open.createdAt + DELETION_WINDOW_MS - 1);
  assert.equal((await open.service.get(owner, { id: open.id })).challenge.canDelete, true);
  await open.service.delete(owner, { id: open.id, confirm: true });
  for (const offset of [DELETION_WINDOW_MS, DELETION_WINDOW_MS + 1, -1]) {
    const closed = await setup(); closed.setTime(closed.createdAt + offset);
    assert.equal((await closed.service.get(owner, { id: closed.id })).challenge.canDelete, false);
    await assert.rejects(closed.service.delete(owner, { id: closed.id, confirm: true, now: closed.createdAt }), /72 hours/);
    assert.equal((await closed.service.list(owner)).challenges.length, 1);
  }
});
test('active deletion erases every child collection and invitation, denies access and cannot resurrect on retries', async () => {
  const { db, service, id, token, setTime, createdAt } = await setup();
  await service.invitation(partner, { id, accept: true });
  const rules = { durationDays: 60, quests: [{ id: 'q', requirement: 'Read', frequency: 'daily', assignment: 'both', surge: 'Read extra', proof: 'photo' }], missedPunishment: 'Chore', shortfallPunishment: 'Chore', rewardBasis: 'days', rewardTarget: 1, reward: 'Movie' };
  await service.propose(owner, { id, rules, requestId: 'rules' });
  await service.review(partner, { id, proposalId: 'rules', accept: true });
  await service.complete(owner, { id, questId: 'q', proof: { type: 'photo', image: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aP1sAAAAASUVORK5CYII=' } });
  setTime(createdAt + 86400000); await service.reconcile(id);
  await db.collection('challenges').doc(id).collection('futureCollection').doc('parent').collection('nested').doc('secret').set({ private: true });
  const expected = { id, deleted: true };
  assert.deepEqual(await service.delete(owner, { id, confirm: true }), expected);
  assert.equal([...db.values.keys()].some(path => path.startsWith(`challenges/${id}/`)), false);
  assert.equal(db.values.has(`challengeInvites/${hashToken(token)}`), false);
  assert.deepEqual(Object.keys(db.values.get(`challenges/${id}`)).sort(), ['createdAt', 'deletedAt', 'deletedBy', 'members', 'owner', 'purgedAt', 'status']);
  for (const actor of [owner, partner]) {
    assert.equal((await service.list(actor)).challenges.length, 0);
    for (const action of ['get', 'proof', 'history', 'settle', 'complete', 'propose', 'review']) await assert.rejects(service[action](actor, { id, recordId: 'proof', kind: 'days', questId: 'q', rules, requestId: 'x', proposalId: 'rules', accept: true }), /deleted/);
  }
  await assert.rejects(service.invitation(partner, { token, accept: true }));
  assert.deepEqual(await service.reconcile(id), { processed: 0 });
  setTime(createdAt + 10 * 86400000);
  assert.deepEqual(await service.delete(owner, { id, confirm: true }), expected);
  await assert.rejects(service.create(owner, input), /deleted/);
});
test('failed physical erasure revokes access immediately and can finish after deadline', async () => {
  const { db, service, id, createdAt, setTime } = await setup();
  await db.collection('challenges').doc(id).collection('proofs').doc('p').set({ image: 'private' });
  const erase = db.recursiveDelete.bind(db); db.recursiveDelete = async () => { throw new Error('temporary outage'); };
  await assert.rejects(service.delete(owner, { id, confirm: true }), /Erasing its records is pending/);
  assert.equal((await service.list(partner)).invites.length, 0);
  await assert.rejects(service.get(owner, { id }), /deleted/);
  setTime(createdAt + 5 * 86400000); db.recursiveDelete = erase;
  await service.delete(owner, { id, confirm: true });
  assert.equal((await db.collection('challenges').doc(id).collection('proofs').get()).empty, true);
});
test('authenticated HTTP API dispatches deletion and preserves validation errors', async () => {
  const { db, service, id } = await setup();
  const handler = createHandler({ getDatabase: () => db, verifyToken: async () => owner, createService: () => service });
  const response = () => ({ code: 200, setHeader() {}, status(code) { this.code = code; return this; }, json(body) { this.body = body; return this; } });
  const missing = response(); await handler({ method: 'POST', headers: { authorization: 'Bearer valid' }, body: { action: 'delete', id } }, missing);
  assert.equal(missing.code, 400);
  const success = response(); await handler({ method: 'POST', headers: { authorization: 'Bearer valid' }, body: { action: 'delete', id, confirm: true } }, success);
  assert.equal(success.code, 200); assert.equal(success.body.deleted, true);
});
