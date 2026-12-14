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
