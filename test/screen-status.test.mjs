import test from 'node:test';
import assert from 'node:assert/strict';
import { statusOf, changeStatus } from '../lib/screen-status.mjs';

test('old flags fold into one status', () => {
  assert.equal(statusOf({ status: 'Drafted', final: true, writeup: 'x' }), 'Final');
  assert.equal(
    statusOf({ status: 'Drafted', final: true, fillCompleted: true, writeup: 'x' }),
    'Filled',
  );
  assert.equal(statusOf({ status: 'In Ashby', final: false }), 'In Ashby');
  assert.equal(statusOf({ writeup: 'x' }), 'Drafted');
  assert.equal(statusOf({}), 'Scheduled');
});

test('a status change clears the old flags so they cannot contradict it', () => {
  const p = changeStatus({ status: 'Final', final: true, writeup: 'x' }, 'Drafted');
  assert.equal(statusOf({ status: 'Final', final: true, writeup: 'x', ...p }), 'Drafted');
});

test('forbidden moves are refused in plain words', () => {
  assert.throws(
    () => changeStatus({ status: 'Drafted', writeup: 'x' }, 'In Ashby'),
    /Fill the form/,
  );
  assert.throws(() => changeStatus({ status: 'Scheduled' }, 'Final'), /draft is needed/);
  assert.throws(() => changeStatus({ status: 'In Ashby', writeup: 'x' }, 'Screened'));
  assert.equal(changeStatus({ status: 'Filled', writeup: 'x' }, 'In Ashby').status, 'In Ashby');
});

import { screensForDay, screenView } from '../lib/screen-status.mjs';

test('the day list: recent saved screens, samples always, and today’s new pulls once', () => {
  const saved = [
    { id: 'old', live: true, screenDate: '2026-01-01' },
    { id: 'recent', live: true, screenDate: '2026-12-10' },
    { id: 'sample' },
  ];
  const pulled = [
    { id: 'recent', screenDate: '2026-12-14' },
    { id: 'new', screenDate: '2026-12-14' },
    { id: 'tomorrow', screenDate: '2026-12-15' },
  ];
  const ids = screensForDay({ saved, pulled, today: '2026-12-14', since: '2026-11-30' }).map(
    c => c.id,
  );
  assert.deepEqual(ids, ['recent', 'sample', 'new']);
});

test('a screen view folds old flags into status and never leaks them', () => {
  const lists = { scripts: [], prompts: [], jobs: [] };
  const v = screenView(
    { id: 'a', client: 'Acme', role: 'PM', live: true },
    { edits: { writeup: 'x', final: true }, lists, carraraOn: false },
  );
  assert.equal(v.status, 'Final');
  assert.ok(!('final' in v));
  assert.equal(v.warnings.length, 3);
});
