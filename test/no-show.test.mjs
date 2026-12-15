// Screens that didn't happen: no-shows and reschedules.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  changeStatus,
  statusOf,
  looksLikeNoShow,
  rescheduledCopy,
  screenEdit,
} from '../lib/screen-status.mjs';
import { summarize } from '../public/metrics.js';
import { nextStep } from '../lib/writeup.mjs';

const talk = words => 'Microphone: hi\nSystem audio (Pat): ' + 'yes '.repeat(words);

test('a transcript with almost nothing from the candidate looks like a no-show', () => {
  assert.equal(looksLikeNoShow('Microphone: hello?\nMicrophone: still waiting'), true);
  assert.equal(looksLikeNoShow(talk(10)), true);
  assert.equal(looksLikeNoShow(talk(80)), false);
  // a long answer split over several lines counts as one turn
  assert.equal(looksLikeNoShow('System audio (Pat): one\n' + 'more words here '.repeat(20)), false);
  assert.equal(looksLikeNoShow('plain pasted text, no labels'), false, "can't judge, so don't");
  assert.equal(looksLikeNoShow(''), false);
});

test('marking a no-show sets any draft aside, and undo brings it back', () => {
  const drafted = { status: 'Drafted', writeup: 'Draft from an empty call' };
  const p = changeStatus(drafted, 'No show');
  assert.equal(p.status, 'No show');
  assert.equal(p.writeup, '');
  assert.equal(p.setAsideWriteup, 'Draft from an empty call');
  const marked = { ...drafted, ...p };
  assert.equal(statusOf(marked), 'No show');
  const undo = changeStatus(marked, 'Scheduled');
  assert.equal(undo.status, 'Drafted');
  assert.equal(undo.writeup, 'Draft from an empty call');
});

test('feedback already in the client’s Ashby cannot be marked as not happening', () => {
  assert.throws(() => changeStatus({ status: 'In Ashby', writeup: 'x' }, 'No show'), /already in/);
  assert.throws(
    () => changeStatus({ status: 'Filled', writeup: 'x' }, 'Rescheduled'),
    /already in/,
  );
});

test('on a no-show, editing text never turns it back into a draft', () => {
  const patch = screenEdit({ status: 'No show', writeup: '' }, { writeup: 'note' });
  assert.equal(patch.status, undefined);
});

test('the after-call step skips no-shows and reschedules', () => {
  for (const status of ['No show', 'Rescheduled'])
    assert.equal(
      nextStep(
        { status, start: '2026-12-15T10:00:00Z' },
        {
          now: new Date('2026-12-15T12:00:00Z'),
          cfg: { waitMin: 10, everyMin: 10, maxTries: 6, fetch: true, draft: true },
          today: '2026-12-15',
          hasPrompt: true,
        },
      ).do,
      'skip',
    );
});

test('a reschedule copies the person, not the call', () => {
  const old = {
    id: 'a',
    name: 'Kay',
    role: 'PM',
    client: 'Acme',
    briefingUrl: 'https://app.ashbyhq.com/interview-briefings/x',
    carraraCandidateId: 'cc1',
    transcript: 'Microphone: hi',
    writeup: 'w',
    status: 'No show',
    checklist: { 'section-1': true },
  };
  const n = rescheduledCopy(old, { id: 'b', date: '2026-12-18', time: '2:30 PM' });
  assert.equal(n.id, 'b');
  assert.equal(n.screenDate, '2026-12-18');
  assert.equal(n.rescheduledFrom, 'a');
  assert.equal(n.briefingUrl, old.briefingUrl);
  assert.equal(n.carraraCandidateId, 'cc1', 'same person in Carrara, never added twice');
  for (const k of ['transcript', 'writeup', 'status', 'checklist']) assert.ok(!(k in n), k);
  assert.throws(() => rescheduledCopy(old, { id: 'c', date: 'next week' }), /new date/);
});

test('the numbers: no-shows and reschedules are neither held nor still ahead, and it all adds up', () => {
  const day = '2026-12-14';
  const rows = [
    { date: day, status: 'No show', hasTranscript: true, hasWriteup: false },
    { date: day, status: 'Rescheduled', hasTranscript: false, hasWriteup: false },
    { date: day, status: 'Drafted', hasTranscript: true, hasWriteup: true },
    { date: '2026-12-16', status: 'Scheduled' },
  ].map((s, i) => ({ id: String(i), client: 'Acme', ...s }));
  const m = summarize(rows, { today: day });
  assert.equal(m.held, 1);
  assert.equal(m.ahead, 1);
  assert.equal(m.noShows, 1);
  assert.equal(m.rescheduled, 1);
  assert.equal(m.held + m.ahead + m.unmarked + m.noShows + m.rescheduled, m.total);
});
