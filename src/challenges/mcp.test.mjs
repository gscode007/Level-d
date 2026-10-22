import test from 'node:test';
import assert from 'node:assert/strict';
import { CHALLENGE_TOOLS, createChallengeHandlers } from './mcp.js';
import { MemoryStore } from '../../tests/challenges/memoryStore.js';
import { handleRpc } from '../../api/mcp.js';
const users = { a: { uid: 'a', email: 'a@example.com', emailVerified: true }, b: { uid: 'b', email: 'b@example.com', emailVerified: true }, outsider: { uid: 'outsider', email: 'other@example.com', emailVerified: true } };
const rules = { durationDays: 60, quests: [{ id: 'read', requirement: 'Read', frequency: 'daily', assignment: 'both', surge: 'Read extra', proof: 'checkin' }], missedPunishment: 'Chore', shortfallPunishment: 'Chore', rewardBasis: 'days', rewardTarget: 1, reward: 'Movie' };
test('MCP discovers eleven Challenges tools with accurate read/mutation annotations', async () => {
  const response = await handleRpc({ jsonrpc: '2.0', id: 1, method: 'tools/list' }, 'a');
  for (const tool of CHALLENGE_TOOLS) assert.ok(response.result.tools.some(t => t.name === tool.name));
  assert.equal(CHALLENGE_TOOLS.length, 11);
  const deletion = CHALLENGE_TOOLS.find(t => t.name === 'delete_challenge');
  assert.equal(deletion.annotations.destructiveHint, true);
  assert.equal(deletion.inputSchema.properties.confirm.const, true);
  assert.equal(CHALLENGE_TOOLS.find(t => t.name === 'get_challenge').annotations.readOnlyHint, false);
  assert.equal(CHALLENGE_TOOLS.find(t => t.name === 'challenge_history').annotations.readOnlyHint, true);
  assert.equal(CHALLENGE_TOOLS.find(t => t.name === 'propose_challenge_rules').inputSchema.properties.rules.properties.durationDays.minimum, 1);
});
test('MCP workflow uses authenticated identity, requires mutual approval, enforces private access and never inflates records', async () => {
  const db = new MemoryStore(); const h = createChallengeHandlers({ db: () => db, getUser: async uid => users[uid], clock: () => Date.parse('2026-10-04T12:00Z') });
  const created = await h.create_challenge('a', { title: 'Read together', email: 'b@example.com', timezone: 'UTC', durationDays: 60, requestId: 'create' });
  assert.ok(created.invitationLink.includes('#challenge-invite='));
  await h.respond_challenge_invitation('b', { id: created.id, accept: true });
  await h.propose_challenge_rules('a', { id: created.id, requestId: 'rules', rules });
  await assert.rejects(h.review_challenge_proposal('a', { id: created.id, proposalId: 'rules', accept: true }), /already counts/);
  await assert.rejects(h.get_challenge('outsider', { id: created.id }), /participants/);
  await assert.rejects(h.respond_challenge_invitation('outsider', { id: created.id, accept: true }), /another email/);
  await h.review_challenge_proposal('b', { id: created.id, proposalId: 'rules', accept: true });
  const args = { id: created.id, questId: 'read', uid: 'b', surge: true, proof: { type: 'checkin', note: 'Finished reading.' } };
  await h.complete_challenge_quest('a', args); await h.complete_challenge_quest('a', args);
  const view = await h.get_challenge('b', { id: created.id });
  assert.equal(view.challenge.endDate, '2026-12-02'); assert.equal(view.completions.length, 1); assert.equal(view.completions[0].uid, 'a');
  assert.equal((await h.list_challenges('outsider')).challenges.length, 0);
  await assert.rejects(h.get_challenge_photo('outsider', { id: created.id, recordId: view.completions[0].id }), /participants/);
  await assert.rejects(h.settle_challenge_commitment('outsider', { id: created.id, recordId: 'x' }), /participants/);
  const history = await h.challenge_history('a', { id: created.id, kind: 'completions' }); assert.equal(history.records.length, 1);
});
test('MCP refuses disabled, mismatched or unverified invitation identities', async () => {
  for (const user of [{ ...users.a, disabled: true }, { ...users.a, uid: 'b' }, { ...users.a, emailVerified: false }]) {
    const h = createChallengeHandlers({ db: () => new MemoryStore(), getUser: async () => user });
    await assert.rejects(h.create_challenge('a', { title: 'X', email: 'b@example.com', durationDays: 60, timezone: 'UTC', requestId: 'x' }));
  }
});
test('MCP deletion enforces creator, confirmation and server deadline', async () => {
  const db = new MemoryStore(); let now = Date.parse('2026-10-04T12:00Z');
  const h = createChallengeHandlers({ db: () => db, getUser: async uid => users[uid], clock: () => now });
  const created = await h.create_challenge('a', { title: 'X', email: users.b.email, durationDays: 60, timezone: 'UTC', requestId: 'delete' });
  await assert.rejects(h.delete_challenge('b', { id: created.id, confirm: true, uid: 'a' }), /creator/);
  await assert.rejects(h.delete_challenge('a', { id: created.id }), /Confirm/);
  now += 3 * 86400000;
  await assert.rejects(h.delete_challenge('a', { id: created.id, confirm: true }), /72 hours/);
  const fresh = await h.create_challenge('a', { title: 'Y', email: users.b.email, durationDays: 60, timezone: 'UTC', requestId: 'fresh' });
  assert.equal((await h.delete_challenge('a', { id: fresh.id, confirm: true })).deleted, true);
  await assert.rejects(h.get_challenge('a', { id: fresh.id }), /deleted/);
});

test('MCP negotiates protocol versions for both existing and modern connector clients', async () => {
  for (const protocolVersion of ['2024-11-05', '2025-03-26', '2025-06-18', '2025-11-25']) {
    const response = await handleRpc({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion } }, 'a');
    assert.equal(response.result.protocolVersion, protocolVersion);
  }
});
