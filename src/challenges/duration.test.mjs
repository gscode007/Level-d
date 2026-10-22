import test from 'node:test';
import assert from 'node:assert/strict';
import { ChallengeService } from './service.js';
import { addDays, daysBetween, dayAt } from './domain.js';
import { MemoryStore } from '../../tests/challenges/memoryStore.js';
const a = { uid: 'a', email: 'a@example.com', email_verified: true };
const b = { uid: 'b', email: 'b@example.com', email_verified: true };
const quest = (id, frequency = 'daily') => ({ id, requirement: id, frequency, assignment: 'owner', days: [1], target: 4, extra: 6, surge: 'Extra effort', proof: 'none' });
const rules = (durationDays, quests = [quest('daily'), quest('selected', 'weekdays'), quest('weekly', 'weekly')]) => ({ durationDays, quests, missedPunishment: 'Chore', shortfallPunishment: 'Another chore', rewardBasis: 'days', rewardTarget: 1, reward: 'Movie' });
async function setup(durationDays = 60, timezone = 'UTC') {
  let now = Date.parse('2026-10-04T12:00Z'); const db = new MemoryStore(); const service = new ChallengeService(db, () => now);
  const created = await service.create(a, { title: 'Term', email: b.email, timezone, durationDays, requestId: 'create' });
  await service.invitation(b, { token: created.token, accept: true });
  await service.propose(a, { id: created.id, requestId: 'initial', rules: rules(durationDays) });
  await service.review(b, { id: created.id, proposalId: 'initial', accept: true });
  return { service, db, id: created.id, setTime: time => { now = Date.parse(time); } };
}
test('duration is required and must be a valid calendar-day count', async () => {
  const service = new ChallengeService(new MemoryStore());
  for (const durationDays of [undefined, 0, 2.5, 3651]) await assert.rejects(service.create(a, { title: 'Term', email: b.email, timezone: 'UTC', requestId: 'bad', durationDays }), /duration/);
});
test('60 calendar days from activation is the same shared term for every quest frequency', async () => {
  const { service, id, setTime } = await setup();
  let result = await service.get(a, { id });
  assert.equal(result.challenge.activationDate, '2026-10-04'); assert.equal(result.challenge.endDate, '2026-12-02');
  assert.equal(daysBetween(result.challenge.activationDate, result.challenge.endDate) + 1, 60);
  setTime('2026-12-02T12:00Z');
  await service.complete(a, { id, questId: 'daily' }); await service.complete(a, { id, questId: 'weekly' });
  setTime('2026-12-03T00:00Z');
  for (const questId of ['daily', 'selected', 'weekly']) await assert.rejects(service.complete(a, { id, questId }), /ended/);
  await service.reconcile(id, 100); result = await service.get(a, { id });
  assert.equal(result.challenge.status, 'completed'); assert.equal(result.challenge.completedOn, '2026-12-02');
  assert.ok(result.days.every(day => day.date <= '2026-12-02'));
  const final = result.weeks.find(week => week.week === '2026-11-30');
  assert.equal(final.closedThrough, '2026-12-02'); assert.equal(final.partialFinalWeek, true);
  assert.equal(final.participants[0].shortfalls, 0); assert.equal(final.participants[0].weekly[0].quotaSkipped, true);
  const count = result.obligations.length; await service.reconcile(id, 100); assert.equal((await service.get(a, { id })).obligations.length, count);
  await assert.rejects(service.propose(a, { id, requestId: 'ended', rules: rules(100) }), /ended/);
});
test('end date closes at challenge-zone midnight and not host midnight', async () => {
  const { service, id, setTime } = await setup(1, 'Asia/Kolkata');
  setTime('2026-10-04T18:29:59Z'); await service.complete(a, { id, questId: 'daily' });
  setTime('2026-10-04T18:30:00Z'); await assert.rejects(service.complete(a, { id, questId: 'weekly' }), /ended/);
  const result = await service.get(a, { id }); assert.equal(result.challenge.completedOn, '2026-10-04');
});
test('pending/rejected duration changes do not move the end; approved change activates Monday without rewriting history', async () => {
  const { service, id, setTime } = await setup(20);
  setTime('2026-10-06T12:00Z'); await service.propose(a, { id, requestId: 'change', rules: rules(60) });
  let result = await service.get(a, { id }); assert.equal(result.challenge.endDate, '2026-10-23');
  await service.review(b, { id, proposalId: 'change', accept: false });
  await service.propose(b, { id, requestId: 'extend', rules: rules(60) }); await service.review(a, { id, proposalId: 'extend', accept: true });
  result = await service.get(a, { id }); assert.equal(result.challenge.endDate, '2026-10-23');
  const oldDay = JSON.stringify(result.days.find(day => day.date === '2026-10-05'));
  setTime('2026-10-12T00:00Z'); result = await service.get(a, { id }); assert.equal(result.challenge.endDate, '2026-12-02');
  assert.equal(JSON.stringify(result.days.find(day => day.date === '2026-10-05')), oldDay);
  assert.equal(result.versions.find(v => v.id === 'initial').endDate, '2026-10-23');
});
test('ending Sunday assesses the full final week; ending midweek never creates future daily misses', async () => {
  const { service, id, setTime } = await setup(8); // Sunday Oct 4 through Sunday Oct 11.
  setTime('2026-10-12T00:00Z'); await service.reconcile(id, 100);
  const result = await service.get(a, { id }); const final = result.weeks.find(w => w.week === '2026-10-05');
  assert.equal(final.partialFinalWeek, false); assert.equal(final.participants[0].shortfalls, 4);
  assert.ok(result.days.every(d => d.date <= '2026-10-11'));
});
test('a legacy challenge does not acquire an end date until a new duration is jointly approved', async () => {
  const { service, db, id, setTime } = await setup(28);
  const ref = db.collection('challenges').doc(id); const v = (await ref.collection('versions').doc('initial').get()).data();
  const { endDate, ...oldVersion } = v; delete oldVersion.rules.durationDays;
  await ref.collection('versions').doc('initial').set(oldVersion);
  const c = (await ref.get()).data(); delete c.requestedDurationDays; await ref.set(c);
  setTime('2026-10-06T12:00Z'); assert.equal((await service.get(a, { id })).challenge.endDate, null);
  await service.propose(a, { id, requestId: 'term', rules: rules(60) }); await service.review(b, { id, proposalId: 'term', accept: true });
  assert.equal((await service.get(a, { id })).challenge.endDate, null);
  setTime('2026-10-12T00:00Z'); assert.equal((await service.get(a, { id })).challenge.endDate, '2026-12-02');
});

test('weekly extra-frequency effort can earn a surge in a partial final week without any shortfall', async () => {
  const { service, id, setTime } = await setup(7); // Sunday activation through Saturday.
  for (const day of ['05','06','07','08','09','10']) { setTime(`2026-10-${day}T12:00Z`); await service.complete(a, { id, questId: 'weekly' }); }
  setTime('2026-10-11T00:00Z'); const result = await service.get(a, { id });
  const final = result.weeks.find(w => w.week === '2026-10-05');
  assert.equal(final.partialFinalWeek, true); assert.equal(final.participants[0].shortfalls, 0); assert.equal(final.participants[0].weeklySurges, 1);
});
