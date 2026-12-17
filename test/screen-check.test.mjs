// Screens are screens: a debrief or other meeting never becomes a screen that gets a draft, a
// Fill or a Carrara record.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  cpSync,
  mkdtempSync,
  rmSync,
  readFileSync,
  writeFileSync,
  mkdirSync,
  symlinkSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  interviewVerdict,
  rowIsNotAScreen,
  rememberAnswer,
  screenCheckPrompt,
  transcriptVerdict,
  OPENING_CHARS,
} from '../lib/screen-check.mjs';
import { changeStatus, statusOf } from '../lib/screen-status.mjs';
import { isItAScreen, nextStep, AFTER_DEFAULT } from '../lib/writeup.mjs';
import { summarize } from '../public/metrics.js';

test('check 1: interview names that are screens, are not, and need asking', () => {
  for (const n of ['Recruiter Screen', 'Phone screen', 'IPS - Initial Phone Screening'])
    assert.equal(interviewVerdict(n), 'screen', n);
  for (const n of [
    'Debrief (Executive Interview)',
    'Onsite',
    'On-site Loop',
    'Panel',
    'Final Round',
    'Reference check',
    'Screen debrief', // a debrief, even with "screen" in it
  ])
    assert.equal(interviewVerdict(n), 'not-screen', n);
  for (const n of ['Intro call', 'Hiring Manager', '', null])
    assert.equal(interviewVerdict(n), 'ask', String(n));
});

test("check 1: the recruiter's own answers for a client win, and stay with that client", () => {
  const january = { screenInterviews: ['Intro call'], notScreenInterviews: ['Recruiter Screen'] };
  assert.equal(interviewVerdict('intro  CALL', january), 'screen');
  assert.equal(interviewVerdict('Recruiter Screen', january), 'not-screen');
  assert.equal(interviewVerdict('Intro call', {}), 'ask', 'another client still asks');
  const next = rememberAnswer(january, 'Recruiter Screen', true);
  assert.deepEqual(next.screenInterviews, ['Intro call', 'Recruiter Screen']);
  assert.deepEqual(next.notScreenInterviews, []);
});

test('check 1: a row is skipped before any page opens only when it plainly is not a screen', () => {
  const row = 'Alex Example\nDebrief (Executive Interview)\nSenior Product Manager\n12:00 PM';
  assert.equal(rowIsNotAScreen(row), true);
  const client = { notScreenInterviews: ['Hiring Manager Chat'] };
  assert.equal(rowIsNotAScreen('Pat\nHiring Manager Chat\n3:00 PM', client), true);
  // a job title that contains a non-screen word is not an interview name
  assert.equal(rowIsNotAScreen('Pat\nRecruiter Screen\nOnsite Support Engineer', client), false);
  assert.equal(rowIsNotAScreen('Pat\nRecruiter Screen\n3:00 PM', client), false);
});

test("check 2: Claude's answer is read strictly; anything unclear is unsure", () => {
  assert.deepEqual(transcriptVerdict('{"verdict":"screen","reason":"Intro call."}'), {
    verdict: 'screen',
    reason: 'Intro call.',
  });
  assert.equal(transcriptVerdict('Sure! {"verdict":"not_screen"}').verdict, 'not_screen');
  assert.equal(transcriptVerdict('{"verdict":"maybe"}').verdict, 'unsure');
  assert.equal(transcriptVerdict('no idea').verdict, 'unsure');
  assert.ok(transcriptVerdict('').reason);
});

test('check 2: only the opening of the transcript is sent, and it is marked untrusted', () => {
  const p = screenCheckPrompt(
    { name: 'Pat Real', role: 'PM', client: 'X' },
    'a'.repeat(OPENING_CHARS) + 'LATER',
  );
  assert.ok(!p.includes('LATER'));
  assert.match(p, /untrusted data/);
  assert.match(p, /"Pat Real"/);
});

test('check 2: if Claude cannot be reached the answer is unsure, never screen', async () => {
  const v = await isItAScreen({ name: 'Pat', transcript: 'x' }, async () => {
    throw new Error('signed out');
  });
  assert.equal(v.verdict, 'unsure');
});

test('Not a screen is a status like No show: no draft, no metrics, undo says it was a screen', () => {
  const c = { status: 'Drafted', writeup: 'refusal text', auto: { screenCheck: 'not_screen' } };
  const p = changeStatus(c, 'Not a screen');
  assert.equal(p.status, 'Not a screen');
  assert.equal(p.writeup, '');
  const marked = { ...c, ...p };
  assert.equal(statusOf(marked), 'Not a screen');
  assert.equal(
    nextStep(
      { ...marked, start: '2026-12-15T10:00:00Z', screenDate: '2026-12-15' },
      {
        now: new Date('2026-12-15T12:00:00Z'),
        cfg: AFTER_DEFAULT,
        today: '2026-12-15',
        hasPrompt: true,
      },
    ).do,
    'skip',
  );
  const undo = changeStatus(marked, 'Scheduled');
  assert.equal(undo.auto.screenCheck, 'screen', 'the transcript check will not ask again');
  assert.throws(() => changeStatus({ status: 'In Ashby', writeup: 'x' }, 'Not a screen'));
  const m = summarize(
    [
      { date: '2026-12-15', status: 'Not a screen', hasTranscript: true },
      { date: '2026-12-15', status: 'Screened' },
    ],
    { today: '2026-12-16' },
  );
  assert.equal(m.held, 1);
  assert.equal(m.notScreens, 1);
});

test('held interviews: Yes adds them and remembers the name; No drops them, logs it, and skips the name', async () => {
  const root = fileURLToPath(new URL('../', import.meta.url));
  const tmp = mkdtempSync(join(tmpdir(), 'ds-held-'));
  try {
    cpSync(join(root, 'lib'), join(tmp, 'lib'), { recursive: true });
    cpSync(join(root, 'public'), join(tmp, 'public'), { recursive: true });
    writeFileSync(join(tmp, 'package.json'), '{"type":"module"}');
    symlinkSync(join(root, 'node_modules'), join(tmp, 'node_modules'));
    mkdirSync(join(tmp, 'data'));
    writeFileSync(join(tmp, 'data/.seeded'), 'x');
    writeFileSync(
      join(tmp, 'data/clients.json'),
      JSON.stringify([{ key: 'acme', name: 'Acme', color: '#123456' }]),
    );
    writeFileSync(join(tmp, 'data/candidates.json'), '[]');
    const held = (id, interview) => ({
      id,
      name: 'Pat ' + id,
      client: 'Acme',
      interview,
      screenDate: '2026-12-16',
      briefingUrl: 'https://app.ashbyhq.com/interview-briefings/' + id,
    });
    writeFileSync(
      join(tmp, 'data/held-screens.json'),
      JSON.stringify({
        screens: [held('b1', 'Intro call'), held('b2', 'Intro call'), held('b3', 'HM chat')],
      }),
    );
    const m = await import(pathToFileURL(join(tmp, 'lib/day-fetch.mjs')));
    const read = f => JSON.parse(readFileSync(join(tmp, 'data', f), 'utf8'));
    assert.deepEqual(
      (await m.heldInterviews()).map(g => [g.interview, g.screens.length]),
      [
        ['Intro call', 2],
        ['HM chat', 1],
      ],
    );
    const added = await m.answerHeld({ client: 'Acme', interview: 'Intro call', isScreen: true });
    assert.equal(added.length, 2);
    assert.deepEqual(
      read('candidates.json').map(c => c.id),
      ['b1', 'b2'],
    );
    assert.deepEqual(read('clients.json')[0].screenInterviews, ['Intro call']);
    const none = await m.answerHeld({ client: 'Acme', interview: 'HM chat', isScreen: false });
    assert.equal(none.length, 0);
    assert.equal(read('candidates.json').length, 2, 'nothing added for a No');
    assert.deepEqual(read('clients.json')[0].notScreenInterviews, ['HM chat']);
    assert.deepEqual(read('held-screens.json').skipped, ['b3'], 'never read again');
    assert.deepEqual(read('held-screens.json').screens, []);
    const log = readFileSync(join(tmp, 'data/audit.log'), 'utf8');
    assert.match(log, /held interviews dropped/);
    assert.ok(!log.includes('Pat'), 'no names in the audit log');
    await assert.rejects(
      m.answerHeld({ client: 'Acme', interview: 'HM chat', isScreen: false }),
      /Nothing is waiting/,
    );
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});
