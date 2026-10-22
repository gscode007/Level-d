import crypto from 'node:crypto';
import assert from 'node:assert/strict';
import admin from 'firebase-admin';
export async function verifyMcp(db) {
  const tokenA = `lvld_${crypto.randomBytes(24).toString('base64url')}`;
  const tokenB = `lvldo_${crypto.randomBytes(24).toString('base64url')}`;
  const tokenE = `lvld_${crypto.randomBytes(24).toString('base64url')}`;
  const tokenExpired = `lvldo_${crypto.randomBytes(24).toString('base64url')}`;
  const hash = token => crypto.createHash('sha256').update(token).digest('hex');
  await db.collection('apiKeys').doc(hash(tokenA)).set({ uid: 'alice' });
  await db.collection('apiKeys').doc(hash(tokenE)).set({ uid: 'eve' });
  await db.collection('oauthAccessTokens').doc(hash(tokenB)).set({ uid: 'bob', expiresAt: admin.firestore.Timestamp.fromMillis(Date.now() + 3600000) });
  await db.collection('oauthAccessTokens').doc(hash(tokenExpired)).set({ uid: 'bob', expiresAt: admin.firestore.Timestamp.fromMillis(Date.now() - 1000) });
  let request = 0;
  async function rpc(token, method, params) {
    const response = await fetch('http://127.0.0.1:5175/api/mcp', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: JSON.stringify({ jsonrpc: '2.0', id: ++request, method, params }) });
    return { status: response.status, body: await response.json() };
  }
  async function tool(token, name, args = {}, isError = false) {
    const { status, body } = await rpc(token, 'tools/call', { name, arguments: args });
    assert.equal(status, 200); assert.equal(body.result.isError === true, isError, body.result.content[0]?.text);
    return body.result;
  }
  const listed = await rpc(tokenA, 'tools/list'); assert.equal(listed.status, 200);
  assert.ok(listed.body.result.tools.some(t => t.name === 'create_challenge'));
  assert.equal((await rpc(tokenExpired, 'tools/list')).status, 401);
  const created = JSON.parse((await tool(tokenA, 'create_challenge', { title: 'Chat-controlled pact', email: 'bob@example.com', timezone: 'UTC', durationDays: 60, requestId: 'mcp-integration-create' })).content[0].text);
  await tool(tokenB, 'respond_challenge_invitation', { id: created.id, accept: true });
  const rules = { durationDays: 60, quests: [
    { id: 'read', requirement: 'Read', frequency: 'daily', days: [], assignment: 'both', surge: 'Read extra', proof: 'checkin' },
    { id: 'photo', requirement: 'Walk', frequency: 'daily', days: [], assignment: 'both', surge: 'Walk extra', proof: 'photo' },
  ], missedPunishment: 'Chore', shortfallPunishment: 'Chore', rewardBasis: 'days', rewardTarget: 1, reward: 'Movie' };
  await tool(tokenA, 'propose_challenge_rules', { id: created.id, rules, requestId: 'mcp-integration-rules' });
  await tool(tokenA, 'review_challenge_proposal', { id: created.id, proposalId: 'mcp-integration-rules', accept: true }, true);
  await tool(tokenB, 'review_challenge_proposal', { id: created.id, proposalId: 'mcp-integration-rules', accept: true });
  for (let i = 0; i < 2; i++) await tool(tokenA, 'complete_challenge_quest', { id: created.id, questId: 'read', uid: 'bob', proof: { type: 'checkin', note: 'Read today.' } });
  const image = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aP1sAAAAASUVORK5CYII=';
  const complete = JSON.parse((await tool(tokenA, 'complete_challenge_quest', { id: created.id, questId: 'photo', proof: { type: 'photo', image } })).content[0].text);
  const proof = await tool(tokenB, 'get_challenge_photo', { id: created.id, recordId: complete.record.id });
  assert.equal(proof.content[0].type, 'image'); assert.equal(proof.content[0].mimeType, 'image/png');
  const dashboard = JSON.parse((await tool(tokenB, 'get_challenge', { id: created.id })).content[0].text);
  assert.equal(dashboard.challenge.durationDays, 60); assert.equal(dashboard.completions.filter(c => c.questId === 'read').length, 1);
  assert.ok(dashboard.completions.every(c => c.uid === 'alice'));
  await tool(tokenE, 'get_challenge', { id: created.id }, true);
  await tool(tokenE, 'get_challenge_photo', { id: created.id, recordId: complete.record.id }, true);
  await tool(tokenE, 'propose_challenge_rules', { id: created.id, rules, requestId: 'outsider' }, true);
  await tool(tokenB, 'settle_challenge_commitment', { id: created.id, recordId: 'absent' }, true);
  const history = JSON.parse((await tool(tokenA, 'challenge_history', { id: created.id, kind: 'completions' })).content[0].text); assert.equal(history.records.length, 2);
  await tool(tokenB, 'delete_challenge', { id: created.id, confirm: true }, true);
  await tool(tokenA, 'delete_challenge', { id: created.id }, true);
  await tool(tokenA, 'delete_challenge', { id: created.id, confirm: true });
  await tool(tokenA, 'delete_challenge', { id: created.id, confirm: true });
  await tool(tokenB, 'get_challenge', { id: created.id }, true);
  await tool(tokenA, 'get_challenge_photo', { id: created.id, recordId: complete.record.id }, true);
  for (const collection of ['versions', 'proposals', 'completions', 'proofs']) assert.equal((await db.collection('challenges').doc(created.id).collection(collection).get()).empty, true);
  assert.equal((await db.collection('challengeInvites').where('challengeId', '==', created.id).get()).empty, true);
  console.log('PASS: Production MCP HTTP dispatch with emulator API keys and OAuth: discovery, 60-day creation, approval, duplicate prevention, image proof and unauthorized/expired-token rejection.');
}
