import test from 'node:test';
import assert from 'node:assert/strict';
import { challengeQuestFeed, pendingChallengeQuests } from './feed.js';
import { ChallengeService } from './service.js';
import { MemoryStore } from '../../tests/challenges/memoryStore.js';
const challenge = { id: 'pact', status: 'active', owner: 'a', members: ['a', 'b'], title: 'Together', timezone: 'Asia/Kolkata' };
const quest = (id, more = {}) => ({ id, requirement: id, frequency: 'daily', days: [], assignment: 'both', surge: 'Extra', proof: 'none', ...more });
const version = { id: 'v1', effective: '2026-10-05', weeklyStart: '2026-10-05', endDate: '2026-12-03', rules: { quests: [quest('daily'), quest('weekly', { frequency: 'weekly', target: 2, extra: 3 }), quest('weekday', { frequency: 'weekdays', days: [1] }), quest('owner', { assignment: 'owner' })] } };
const now = Date.parse('2026-10-05T18:30:00Z'); // Tuesday midnight in the pact timezone
test('daily feed uses challenge timezone, assignment and agreed version; excludes pending/ended/deleted pacts', () => {
  const feed = challengeQuestFeed(challenge, [version], [], 'b', now);
  assert.deepEqual(feed.map(q => q.questId), ['daily', 'weekly']);
  assert.ok(feed.every(q => q.today === '2026-10-06' && q.id.startsWith('pact:') && q.type === 'challenge'));
  for (const status of ['draft', 'inviting', 'completed', 'deleted']) assert.deepEqual(challengeQuestFeed({ ...challenge, status }, [version], [], 'a', now), []);
  assert.deepEqual(challengeQuestFeed(challenge, [version], [], 'outsider', now), []);
  assert.deepEqual(challengeQuestFeed(challenge, [{ ...version, effective: '2026-10-07' }], [], 'a', now), []);
  assert.deepEqual(challengeQuestFeed(challenge, [{ ...version, endDate: '2026-10-05' }], [], 'a', now), []);
});
test('weekly progress counts only distinct own dates under the active rules and hides met quotas from reminders', () => {
  const records = [
    { uid: 'a', questId: 'weekly', versionId: 'v1', date: '2026-10-05' },
    { uid: 'a', questId: 'weekly', versionId: 'v1', date: '2026-10-05' },
    { uid: 'a', questId: 'weekly', versionId: 'old', date: '2026-10-06' },
    { uid: 'b', questId: 'weekly', versionId: 'v1', date: '2026-10-06' },
  ];
  let feed = challengeQuestFeed(challenge, [version], records, 'a', now);
  assert.equal(feed.find(q => q.questId === 'weekly').weeklyCount, 1);
  records.push({ uid: 'a', questId: 'weekly', versionId: 'v1', date: '2026-10-06' });
  feed = challengeQuestFeed(challenge, [version], records, 'a', Date.parse('2026-10-07T00:00Z'));
  assert.equal(feed.find(q => q.questId === 'weekly').quotaMet, true);
  assert.ok(!pendingChallengeQuests(feed).some(q => q.questId === 'weekly'));
  assert.equal(feed.find(q => q.questId === 'weekly').completed, false);
});
test('completed daily quests remain visible but not pending; namespaces prevent cross-pact/quest collisions', () => {
  const records = [{ uid: 'a', questId: 'daily', versionId: 'v1', date: '2026-10-06' }];
  const feed = challengeQuestFeed(challenge, [version], records, 'a', now);
  assert.equal(feed.find(q => q.questId === 'daily').completed, true);
  assert.ok(!pendingChallengeQuests(feed).some(q => q.questId === 'daily'));
  const other = challengeQuestFeed({ ...challenge, id: 'other' }, [version], [], 'a', now);
  assert.equal(new Set([...feed, ...other].map(q => q.id)).size, feed.length + other.length);
});
test('trusted today action returns only the authenticated participant and immediately excludes deletion', async () => {
  const db = new MemoryStore(); const service = new ChallengeService(db, () => now);
  const a = { uid: 'a', email: 'a@example.com', email_verified: true }; const b = { uid: 'b', email: 'b@example.com', email_verified: true };
  const created = await service.create(a, { title: 'Together', email: b.email, timezone: 'Asia/Kolkata', durationDays: 60, requestId: 'pact' });
  assert.equal((await service.today(a)).quests.length, 0);
  await service.invitation(b, { id: created.id, accept: true });
  const rules = { durationDays: 60, quests: [quest('daily')], missedPunishment: 'Chore', shortfallPunishment: 'Chore', rewardBasis: 'days', rewardTarget: 1, reward: 'Movie' };
  await service.propose(a, { id: created.id, requestId: 'rules', rules }); await service.review(b, { id: created.id, proposalId: 'rules', accept: true });
  assert.equal((await service.today(a)).quests.length, 1);
  await service.complete(a, { id: created.id, questId: 'daily' });
  assert.equal((await service.today(a)).quests[0].completed, true);
  assert.equal((await service.today(b)).quests[0].completed, false);
  assert.deepEqual((await service.today({ uid: 'outsider' }, { uid: 'a' })).quests, []);
  await service.delete(a, { id: created.id, confirm: true });
  assert.equal((await service.today(b)).quests.length, 0);
});
