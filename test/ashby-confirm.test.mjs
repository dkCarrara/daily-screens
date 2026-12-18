// Did the feedback reach the client's Ashby? The recruiter's badge on the interview says so: a
// score once submitted, "?" until then. Tested against page text shaped like Ashby's candidate page.
import test from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, rmSync, writeFileSync, mkdirSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { feedbackOnPage, interviewWhen, candidatePage } from '../lib/ashby-confirm.mjs';
import { changeStatus, screenEdit } from '../lib/screen-status.mjs';
import { finishSteps, isSubmitted, summarize } from '../public/metrics.js';

// Made-up people; the layout follows the Interview Progress section of a real candidate page.
const page = (myBadge, other = '?') => `Pat Example
Engineering Manager, Example Co
Current Activities
Interview Progress
Stage Entered Time in Stage
Archived 18h ago less than 1d
Initial Phone Screen 6d ago 5d
Initial Phone Screen - Senior Software Engineer [New Version]
Wed, Dec 16, 2026 11:00am - 11:30am EST
View Schedule View Briefing
RR
Robin Recruiter
${myBadge}
Sam Other
${other}
Hiring Manager Interview
Thu, Dec 17, 2026 2:00pm - 3:00pm EST
View Schedule View Briefing
Robin Recruiter
?
To Review 1w ago 2d`;
const screen = { recruiter: 'Robin Recruiter', screenDate: '2026-12-16', time: '11:00 AM' };

test('a score next to your name on this interview means it was submitted', () => {
  assert.equal(feedbackOnPage(page('2'), screen).state, 'confirmed');
  // the badge on the same line as the name works too
  const sameLine = page('2').replace('Robin Recruiter\n2', 'RR Robin Recruiter 2');
  assert.equal(feedbackOnPage(sameLine, screen).state, 'confirmed');
});

test('a "?" next to your name means not submitted yet, and says so plainly', () => {
  const r = feedbackOnPage(page('?', '3'), screen);
  assert.equal(r.state, 'pending');
  assert.match(r.why, /still shows "\?"/);
});

test("only your own badge counts, on this screen's own interview", () => {
  // someone else's score does not confirm yours
  assert.equal(feedbackOnPage(page('?', '4'), screen).state, 'pending');
  // a later interview with you on it is a different interview
  assert.equal(
    feedbackOnPage(page('3'), { ...screen, screenDate: '2026-12-17', time: '2:00 PM' }).state,
    'pending',
  );
});

test('anything it cannot find is "couldn\'t confirm", never a guess', () => {
  assert.equal(feedbackOnPage(page('2'), { ...screen, screenDate: '2026-12-15' }).state, 'unknown');
  assert.equal(
    feedbackOnPage(page('2'), { ...screen, recruiter: 'Someone Else' }).state,
    'unknown',
  );
  assert.match(feedbackOnPage(page('2'), { ...screen, recruiter: '' }).why, /Settings/);
  assert.equal(feedbackOnPage('Sign in to Ashby', screen).state, 'unknown');
  assert.equal(feedbackOnPage(page('✓'), screen).state, 'unknown');
});

test("the screen's date and time as Ashby writes them", () => {
  assert.deepEqual(interviewWhen('2026-12-16', '11:00 AM'), {
    day: 'dec16,2026',
    clock: '11:00am',
  });
  assert.deepEqual(interviewWhen('2026-01-05', '9:30 pm ET'), {
    day: 'jan5,2026',
    clock: '9:30pm',
  });
  assert.equal(interviewWhen('2026-12-16', '—').clock, null);
});

test("a candidate link must carry the candidate's id (not a page like /candidates/pipeline)", () => {
  const id = '331bdbb5-b43f-4063-9a1e-0123456789ab';
  assert.equal(
    candidatePage(
      `https://app.ashbyhq.com/jobs/x/candidate-pipeline/archived/right-side/candidates/${id}`,
    ),
    `https://app.ashbyhq.com/candidates/${id}`,
  );
  assert.equal(candidatePage('https://app.ashbyhq.com/candidates/pipeline'), null);
});

test('Marked submitted, then Confirmed only from Ashby; finished means both copies', () => {
  const filled = { status: 'Filled', writeup: 'x' };
  assert.equal(changeStatus(filled, 'In Ashby').status, 'In Ashby');
  assert.equal(changeStatus({ ...filled, status: 'In Ashby' }, 'Confirmed').status, 'Confirmed');
  assert.equal(
    changeStatus(filled, 'Confirmed').status,
    'Confirmed',
    'the morning check can confirm',
  );
  assert.equal(
    changeStatus({ ...filled, status: 'Confirmed' }, 'In Ashby').status,
    'Confirmed',
    'marking again never undoes a confirmation',
  );
  assert.throws(() => changeStatus({ status: 'Drafted', writeup: 'x' }, 'Confirmed'));
  assert.throws(() => screenEdit(filled, { status: 'Confirmed' }), /Invalid status/);
  assert.ok(isSubmitted({ status: 'Confirmed' }) && isSubmitted({ status: 'In Ashby' }));
  assert.deepEqual(finishSteps({ status: 'Confirmed' }, true), {
    client: true,
    carrara: false,
    done: false,
    started: true,
  });
  assert.equal(finishSteps({ status: 'In Ashby', savedToCarrara: true }, true).done, true);
  assert.equal(finishSteps({ status: 'In Ashby' }, false).done, true, 'Carrara off: one copy');
  assert.equal(finishSteps({ status: 'No show' }, true).done, true, 'nothing left to do');
  assert.equal(finishSteps({ status: 'Scheduled' }, true).started, false);
  const m = summarize(
    [
      { date: '2026-12-16', status: 'Confirmed', hasWriteup: true },
      { date: '2026-12-16', status: 'In Ashby', hasWriteup: true },
      { date: '2026-12-16', status: 'Filled', hasWriteup: true },
    ],
    { today: '2026-12-17' },
  );
  assert.equal(m.inAshby, 2);
  assert.equal(m.toSubmit, 1);
});

test('checking a screen saves what Ashby showed; the morning check runs once a day, at most 10', async () => {
  const root = fileURLToPath(new URL('../', import.meta.url));
  const tmp = mkdtempSync(join(tmpdir(), 'ds-confirm-'));
  try {
    cpSync(join(root, 'lib'), join(tmp, 'lib'), { recursive: true });
    cpSync(join(root, 'public'), join(tmp, 'public'), { recursive: true });
    writeFileSync(join(tmp, 'package.json'), '{"type":"module"}');
    symlinkSync(join(root, 'node_modules'), join(tmp, 'node_modules'));
    for (const d of ['jobs', 'prompts', 'scripts'])
      mkdirSync(join(tmp, 'data', d), { recursive: true });
    writeFileSync(join(tmp, 'data/.seeded'), 'x');
    writeFileSync(
      join(tmp, 'data/clients.json'),
      JSON.stringify([
        { key: 'acme', name: 'Acme', color: '#123456' },
        { key: 'closed', name: 'Closed Co', color: '#123456' },
      ]),
    );
    const { dateToday } = await import(pathToFileURL(join(tmp, 'lib/store.mjs')));
    const today = dateToday();
    const mk = (id, client, status) => ({
      id,
      name: 'Pat ' + id,
      client,
      live: true,
      screenDate: today,
      time: '11:00 AM',
      briefingUrl: 'https://app.ashbyhq.com/interview-briefings/' + id,
      ...{ status },
    });
    const list = [
      ...Array.from({ length: 12 }, (_, i) => mk('a' + i, 'Acme')),
      mk('c1', 'Closed Co'),
      mk('d1', 'Acme'),
    ];
    writeFileSync(join(tmp, 'data/candidates.json'), JSON.stringify(list));
    const state = {};
    for (const c of list)
      state[c.id] = { writeup: 'w', status: c.id === 'd1' ? 'Drafted' : 'In Ashby' };
    writeFileSync(join(tmp, 'data/state.json'), JSON.stringify(state));
    writeFileSync(join(tmp, 'data/config.local.json'), JSON.stringify({ recruiter: 'Robin' }));
    const m = await import(pathToFileURL(join(tmp, 'lib/ashby-confirm.mjs')));
    const answers = { a0: 'confirmed', a1: 'pending' };
    const read = async c => {
      if (c.id === 'a2')
        throw new Error("Sign in to Acme's Ashby in Robot Chrome, then check again.");
      return {
        state: answers[c.id] || 'unknown',
        why: answers[c.id] === 'pending' ? 'shows ?' : '',
      };
    };
    let c = await m.confirmScreen('a0', { read });
    assert.equal(c.status, 'Confirmed');
    c = await m.confirmScreen('a1', { read });
    assert.equal(c.status, 'In Ashby', 'a "?" keeps it marked, not confirmed');
    assert.equal(c.ashbyCheck.state, 'pending');
    c = await m.confirmScreen('a2', { read });
    assert.equal(c.ashbyCheck.state, 'unknown');
    assert.match(c.ashbyCheck.why, /Sign in/);
    await assert.rejects(m.confirmScreen('d1', { read }), /Fill the form/);

    const looked = [];
    const windowFor = cl => ({ status: async () => ({ open: cl.key === 'acme', signedIn: true }) });
    const r = await m.confirmSweep({
      read: async x => (looked.push(x.id), { state: 'confirmed' }),
      wait: async () => {},
      windowFor,
      today,
    });
    assert.ok(r.length <= 10, 'at most 10 a day');
    assert.ok(!looked.includes('c1'), "skips a client whose Robot Chrome isn't open");
    assert.ok(!looked.includes('a0'), 'already confirmed: not looked at again');
    assert.ok(!looked.includes('d1'), 'not filled or marked: not looked at');
    const again = await m.confirmSweep({ read, wait: async () => {}, windowFor, today });
    assert.deepEqual(again, [], 'once a day');
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});
