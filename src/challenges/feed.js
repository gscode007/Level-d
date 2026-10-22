import { assigned, due, versionAt, endDateAt, dayAt, weekOf, addDays, weeklyStarts } from './domain.js';

// Project shared records into a daily view; never copy them into personal XP data.
export function challengeQuestFeed(challenge, versions, records, uid, now) {
  if (challenge.status !== 'active' || !challenge.members.includes(uid)) return [];
  const today = dayAt(now, challenge.timezone); const week = weekOf(today);
  const version = versionAt(versions, today); const endDate = endDateAt(challenge, versions, today);
  if (!version || (endDate && today > endDate)) return [];
  return version.rules.quests.filter(q => assigned(q, challenge, uid) && (q.frequency === 'weekly' || due(q, today))).map(q => {
    const completions = records.filter(r => r.uid === uid && r.questId === q.id && r.versionId === version.id && r.date >= week && r.date <= today);
    const count = new Set(completions.map(r => r.date)).size;
    const completed = completions.some(r => r.date === today);
    const quotaSkipped = q.frequency === 'weekly' && (weeklyStarts(version) > week || (endDate && endDate < addDays(week, 6)));
    return { ...q, id: `${challenge.id}:${q.id}`, questId: q.id, challengeId: challenge.id, challengeTitle: challenge.title,
      type: 'challenge', name: q.requirement, today, timezone: challenge.timezone, endDate,
      weeklyCount: count, completed, quotaSkipped, quotaMet: q.frequency === 'weekly' && !quotaSkipped && count >= q.target };
  });
}
export function pendingChallengeQuests(quests) {
  return quests.filter(q => !q.completed && !q.quotaMet);
}
