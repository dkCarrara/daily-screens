import test from 'node:test';
import assert from 'node:assert/strict';
import { rowDate, wantedDates } from '../lib/day-fetch.mjs';
const T = '2026-12-11'; // a Friday
test('rows without a date use their heading', () => {
  assert.equal(rowDate('Sr PM Screen\n10:30 AM – 11:15 AM', 'today', T), '2026-12-11');
  assert.equal(rowDate('x\n9:00 AM', 'tomorrow', T), '2026-12-12');
});
test('rows under Upcoming use their own date and are never filed as today', () => {
  assert.equal(
    rowDate('Sr PM Screen\nMon, Dec 14, 2026\n03:00 PM – 03:45 PM', 'upcoming', T),
    '2026-12-14',
  );
  assert.equal(rowDate('Sr PM Screen\nTue, Dec 15, 2026\n03:00 PM', 'today', T), '2026-12-15');
  assert.equal(rowDate('Sr PM Screen\n03:00 PM', 'upcoming', T), null);
});
test('past rows are skipped', () => {
  assert.equal(
    rowDate('Screen\nThu, Dec 10, 2026\n05:00 PM – 05:30 PM\n14h ago', 'today', T),
    null,
  );
  assert.equal(rowDate('Screen\nWed, Nov 11, 2026\n12:30 PM\n4w ago', 'upcoming', T), null);
});
test('which days a pull reads', () => {
  assert.deepEqual([...wantedDates(T, false)], ['2026-12-11']);
  assert.deepEqual(
    [...wantedDates(T, true)],
    ['2026-12-11', '2026-12-12', '2026-12-13', '2026-12-14'],
  );
  assert.deepEqual([...wantedDates('2026-12-09', true)], ['2026-12-09', '2026-12-10']);
});
