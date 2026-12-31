import { normalizeSettings, pendingCheckinQuests } from '../checkin/schedule.js';
import { resolveTimeZone, tzDayKeyISO } from '../gamification/time.js';

// Timed reminders fire once inside this window after their time. The window
// absorbs cron jitter without nagging about a time set long after it passed.
export const TIMED_GRACE_MINUTES = 30;
// Cron runs are not exactly interval-aligned; allow a little early delivery.
const PERIODIC_SLACK_MS = 60_000;

const TIME_PATTERN = /^([01]\d|2[0-3]):([0-5]\d)$/;

export function parseReminderTime(value) {
  const match = typeof value === 'string' ? TIME_PATTERN.exec(value) : null;
  return match ? Number(match[1]) * 60 + Number(match[2]) : null;
}

export function formatReminderTime(value) {
  const minutes = parseReminderTime(value);
  if (minutes === null) return '';
  const date = new Date(2000, 0, 1, Math.floor(minutes / 60), minutes % 60);
  return date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}

// Minutes since midnight on the wall clock of `tz`.
export function zonedMinutes(now, tz) {
  try {
    const parts = new Intl.DateTimeFormat('en-US', { timeZone: tz, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
      .formatToParts(new Date(now));
    const read = type => Number(parts.find(part => part.type === type)?.value);
    return read('hour') * 60 + read('minute');
  } catch {
    const date = new Date(now);
    return date.getUTCHours() * 60 + date.getUTCMinutes();
  }
}

// Periodic settings are shared with the desktop widget. A pending settings
// command is the user's latest choice even before a widget applies it.
export function reminderSettings(user) {
  const control = user?.checkinControl;
  if (control?.type === 'settings' && control.id !== user?.checkinStatus?.commandId) return normalizeSettings(control.settings);
  return normalizeSettings(user?.checkinStatus?.settings);
}

/**
 * Decide which pushes are due. Timed quests notify once at their time and stay
 * completable all day; untimed pending quests share the periodic reminder.
 * Returns the messages and the server-side state to persist after sending.
 */
export function dueReminders(user, pushState = {}, now = Date.now()) {
  const tz = resolveTimeZone(user);
  const day = tzDayKeyISO(now, tz);
  const minutes = zonedMinutes(now, tz);
  const sentTimed = pushState.day === day && Array.isArray(pushState.sentTimed) ? pushState.sentTimed : [];
  const pending = pendingCheckinQuests(user, now);

  const timed = pending.filter(quest => {
    const at = parseReminderTime(quest.reminderTime);
    return at !== null && minutes >= at && minutes < at + TIMED_GRACE_MINUTES && !sentTimed.includes(quest.id);
  });

  const settings = reminderSettings(user);
  const untimed = pending.filter(quest => parseReminderTime(quest.reminderTime) === null);
  const inWindow = minutes >= settings.startHour * 60 && minutes < settings.endHour * 60;
  const last = Number(pushState.lastPeriodicAt) || 0;
  const periodicDue = settings.enabled && inWindow && untimed.length > 0
    && now - last >= settings.intervalMinutes * 60_000 - PERIODIC_SLACK_MS;

  const messages = timed.map(quest => ({
    tag: `quest-${quest.id}`,
    title: `⏰ ${quest.name}`,
    body: 'It’s time. This quest still counts any time today.',
  }));
  if (periodicDue) {
    const names = untimed.slice(0, 3).map(quest => quest.name).join(', ');
    const more = untimed.length > 3 ? ` +${untimed.length - 3} more` : '';
    messages.push({
      tag: 'quest-checkin',
      title: untimed.length === 1 ? '1 quest left today' : `${untimed.length} quests left today`,
      body: `${names}${more}`,
    });
  }

  return {
    messages,
    nextState: {
      day,
      sentTimed: [...sentTimed, ...timed.map(quest => quest.id)],
      lastPeriodicAt: periodicDue ? now : last || null,
    },
  };
}
