import test from 'node:test';
import assert from 'node:assert/strict';
import {
  summarize,
  isHeld,
  weekStart,
  monthStart,
  monthEnd,
  addDays,
  dayLabel,
  timeMinutes,
  sortScreens,
} from '../public/metrics.js';
const today = '2026-12-09'; // a Wednesday
const S = (date, status, o = {}) => ({
  id: Math.random().toString(36).slice(2),
  name: o.name || 'X',
  client: o.client || 'Acme',
  role: 'PM',
  date,
  time: o.time || '10:00 AM',
  status,
  hasTranscript: !!o.t,
  hasWriteup: !!o.w,
});
const screens = [
  S('2026-12-07', 'In Ashby', { w: 1, t: 1, client: 'Acme' }), // held, written, in Ashby
  S('2026-12-08', 'Drafted', { w: 1, t: 1, client: 'Acme' }), // held, written, not in Ashby
  S('2026-12-08', 'Screened', { t: 1, client: 'Beta' }), // held, no write-up
  S('2026-12-08', 'Scheduled', { client: 'Beta' }), // past, never marked
  S('2026-12-09', 'Scheduled', { client: 'Beta' }), // today, still ahead
  S('2026-12-10', 'Scheduled', { client: 'Acme' }), // tomorrow
  S('2026-12-11', 'Scheduled', { client: 'Acme' }), // later
];
test('counts add up', () => {
  const m = summarize(screens, { today });
  assert.equal(m.total, 7);
  assert.equal(m.held, 3);
  assert.equal(m.ahead, 3);
  assert.equal(m.unmarked, 1);
  assert.equal(m.held + m.ahead + m.unmarked, m.total, 'held + ahead + unmarked = total');
  assert.equal(m.written, 2);
  assert.equal(m.inAshby, 1);
  assert.equal(m.needWriteup, 1);
  assert.equal(m.toSubmit, 1);
  assert.equal(m.written + m.needWriteup, m.held, 'written + need write-up = held');
  assert.equal(m.writtenPct, 67);
  assert.equal(m.inAshbyPct, 33);
});
test('by client and by day aggregate to the totals', () => {
  const m = summarize(screens, { today });
  assert.equal(
    m.byClient.reduce((a, c) => a + c.total, 0),
    m.total,
  );
  assert.equal(
    m.byClient.reduce((a, c) => a + c.held, 0),
    m.held,
  );
  assert.equal(
    m.byClient.reduce((a, c) => a + c.written, 0),
    m.written,
  );
  assert.equal(
    m.byClient.reduce((a, c) => a + c.inAshby, 0),
    m.inAshby,
  );
  assert.equal(
    m.byDay.reduce((a, d) => a + d.total, 0),
    m.total,
  );
  assert.deepEqual(
    m.byClient.map(c => c.client),
    ['Acme', 'Beta'].sort(
      (a, b) =>
        m.byClient.find(x => x.client === b).total - m.byClient.find(x => x.client === a).total ||
        a.localeCompare(b),
    ),
  );
});
test('a range only counts its own days, and ranges add up to the whole', () => {
  const wk = summarize(screens, { today, from: '2026-12-07', to: '2026-12-09' }),
    rest = summarize(screens, { today, from: '2026-12-10', to: '2026-12-31' });
  assert.equal(wk.total, 5);
  assert.equal(rest.total, 2);
  assert.equal(wk.total + rest.total, 7);
  assert.equal(wk.held + rest.held, 3);
  assert.equal(wk.written + rest.written, 2);
});
test('empty range shows dashes, not NaN', () => {
  const m = summarize([], { today });
  assert.equal(m.total, 0);
  assert.equal(m.writtenPct, null);
  assert.equal(m.inAshbyPct, null);
});
test('a transcript or write-up means it happened even if never marked', () => {
  assert.equal(isHeld(S('2026-12-08', 'Scheduled', { t: 1 })), true);
  assert.equal(isHeld(S('2026-12-08', 'Scheduled')), false);
});
test('weeks start Monday; months are right', () => {
  assert.equal(weekStart('2026-12-09'), '2026-12-07');
  assert.equal(weekStart('2026-12-13'), '2026-12-07');
  assert.equal(weekStart('2026-12-14'), '2026-12-14');
  assert.equal(monthStart('2026-12-09'), '2026-12-01');
  assert.equal(monthEnd('2026-12-09'), '2026-12-31');
  assert.equal(monthEnd('2028-02-10'), '2028-02-29');
  assert.equal(addDays('2026-12-31', 1), '2027-01-01');
});
test('day labels are friendly', () => {
  assert.equal(dayLabel('2026-12-09', today), 'Today');
  assert.equal(dayLabel('2026-12-10', today), 'Tomorrow · Thu Dec 10');
  assert.equal(dayLabel('2026-12-08', today), 'Yesterday · Tue Dec 8');
  assert.equal(dayLabel('2026-12-14', today), 'Mon Dec 14');
});
test('screens sort by day then clock time (not alphabetically)', () => {
  const l = sortScreens([
    S('2026-12-09', 'Scheduled', { time: '1:00 PM', name: 'B' }),
    S('2026-12-09', 'Scheduled', { time: '9:30 AM', name: 'A' }),
    S('2026-12-09', 'Scheduled', { time: '12:15 PM', name: 'C' }),
  ]);
  assert.deepEqual(
    l.map(x => x.name),
    ['A', 'C', 'B'],
  );
  assert.ok(timeMinutes('12:15 PM') > timeMinutes('9:30 AM'));
});
