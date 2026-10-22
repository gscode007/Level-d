import { periodText } from './RulesEditor.jsx';
import './challenges.css';
export default function ChallengeQuestList({ feed, onRecord, busy = false }) {
  if (!feed) return null;
  return <section className="ch-page ch-today-list" aria-label="Today's challenge quests"><h3>Challenge quests</h3>
    {feed.loading && <p className="ch-muted" role="status">Syncing challenge quests…</p>}
    {feed.error && <p className="ch-error" role="alert">Challenge quests could not sync. {feed.error} <button onClick={feed.refresh}>Retry challenge sync</button></p>}
    {!feed.loading && !feed.error && !feed.quests.length && <p className="ch-muted">No approved challenge quests due today.</p>}
    {feed.quests.map(q => <article className="ch-quest" key={q.id}><div><strong>{q.requirement}</strong><span className="ch-muted">{q.challengeTitle} · {periodText(q)} · {q.today} ({q.timezone})</span>{q.frequency === 'weekly' && <span className="ch-muted">{q.weeklyCount}/{q.target} days recorded this week{q.quotaSkipped ? ' · Partial week: no shortfalls' : q.quotaMet ? ' · Weekly target met' : ''}</span>}</div><button className={q.completed ? '' : 'ch-primary'} disabled={busy || q.completed} onClick={() => onRecord(q)} aria-label={`${q.completed ? 'Recorded' : 'Record'} challenge quest: ${q.requirement}`}>{q.completed ? 'Recorded today' : q.quotaMet ? 'Record extra day' : 'Record'}</button></article>)}
  </section>;
}
