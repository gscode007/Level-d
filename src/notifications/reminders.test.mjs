import test from 'node:test';
import assert from 'node:assert/strict';
import { dueReminders, parseReminderTime, reminderSettings, zonedMinutes } from './reminders.js';

const at = (hh, mm = 0) => Date.UTC(2026, 9, 28, hh, mm);
const user = (goals, extra = {}) => ({
  timezone: 'UTC', currentLevelId: 'L1', lastCompletions: {}, quests: [],
  levels: [{ id: 'L1', goals: goals.map(goal => ({ type: 'habitual', frequency: 7, completions: [], ...goal })) }],
  ...extra,
});

test('parses only valid 24-hour reminder times', () => {
  assert.equal(parseReminderTime('08:30'), 510);
  assert.equal(parseReminderTime('23:59'), 1439);
  assert.equal(parseReminderTime('24:00'), null);
  assert.equal(parseReminderTime('8:30'), null);
  assert.equal(parseReminderTime(undefined), null);
});

test('zoned minutes follow the account timezone', () => {
  assert.equal(zonedMinutes(at(12), 'UTC'), 720);
  assert.equal(zonedMinutes(at(12), 'Asia/Kolkata'), 17 * 60 + 30);
});

test('timed quest notifies once at its time and is excluded from periodic reminders', () => {
  const state = user([{ id: 'a', name: 'Run', reminderTime: '08:30' }]);
  assert.equal(dueReminders(state, {}, at(8, 25)).messages.length, 0);
  const first = dueReminders(state, {}, at(8, 31));
  assert.deepEqual(first.messages.map(m => m.tag), ['quest-a']);
  assert.equal(dueReminders(state, first.nextState, at(8, 36)).messages.length, 0);
  // Missed the grace window: no late nag.
  assert.equal(dueReminders(state, {}, at(10)).messages.length, 0);
});

test('timed quest notifies again on the next day', () => {
  const state = user([{ id: 'a', name: 'Run', reminderTime: '08:30' }]);
  const { nextState } = dueReminders(state, {}, at(8, 31));
  const tomorrow = at(8, 31) + 86_400_000;
  assert.deepEqual(dueReminders(state, nextState, tomorrow).messages.map(m => m.tag), ['quest-a']);
});

test('completed timed quest stays quiet', () => {
  const state = user([{ id: 'a', name: 'Run', reminderTime: '08:30' }], { lastCompletions: { a: new Date(at(7)).toDateString() } });
  assert.equal(dueReminders(state, {}, at(8, 31)).messages.length, 0);
});

test('untimed quests follow the widget interval and reminder hours', () => {
  const state = user([{ id: 'b', name: 'Read' }, { id: 'c', name: 'Stretch' }],
    { checkinStatus: { settings: { enabled: true, intervalMinutes: 60, startHour: 9, endHour: 22 } } });
  assert.equal(dueReminders(state, {}, at(8, 50)).messages.length, 0);
  const first = dueReminders(state, {}, at(9));
  assert.equal(first.messages[0].title, '2 quests left today');
  assert.equal(dueReminders(state, first.nextState, at(9, 30)).messages.length, 0);
  assert.equal(dueReminders(state, first.nextState, at(9, 59)).messages.length, 1);
  assert.equal(dueReminders(state, {}, at(22)).messages.length, 0);
});

test('disabled check-ins still allow timed reminders', () => {
  const state = user([{ id: 'a', name: 'Run', reminderTime: '10:00' }, { id: 'b', name: 'Read' }],
    { checkinStatus: { settings: { enabled: false } } });
  assert.deepEqual(dueReminders(state, {}, at(10)).messages.map(m => m.tag), ['quest-a']);
});

test('pending widget settings command wins over the applied status', () => {
  const settings = reminderSettings({
    checkinStatus: { commandId: 'old', settings: { intervalMinutes: 120 } },
    checkinControl: { id: 'new', type: 'settings', settings: { intervalMinutes: 30 } },
  });
  assert.equal(settings.intervalMinutes, 30);
});
