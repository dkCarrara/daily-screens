import test from 'node:test';
import assert from 'node:assert/strict';
import { nextStep, afterCallSweep, AFTER_DEFAULT } from '../lib/writeup.mjs';
import { endsAt } from '../public/metrics.js';
const cfg = { ...AFTER_DEFAULT },
  today = '2026-12-09';
const at = (h, m) => new Date(2026, 11, 9, h, m);
const C = (o = {}) => ({
  id: 'c1',
  name: 'Pat Real',
  firstName: 'Pat',
  live: true,
  screenDate: today,
  time: '10:00 AM',
  status: 'Scheduled',
  transcript: '',
  writeup: '',
  promptSlug: 'p',
  ...o,
});
test('end time: real end if known, else start + 45 min, else unknown', () => {
  assert.equal(
    +endsAt(C({ end: '2026-12-09T11:15:00-05:00' })),
    +new Date('2026-12-09T11:15:00-05:00'),
  );
  assert.equal(+endsAt(C()), +at(10, 45));
  assert.equal(endsAt(C({ time: '—', timeRange: '' })), null);
});
test('waits until 10 minutes after the call ends', () => {
  assert.equal(nextStep(C(), { now: at(10, 50), cfg, today, hasPrompt: true }).do, 'wait');
  assert.equal(nextStep(C(), { now: at(10, 55), cfg, today, hasPrompt: true }).do, 'fetch');
});
test('with a transcript and a prompt it drafts; without a prompt it says why', () => {
  assert.equal(
    nextStep(C({ transcript: 'x' }), { now: at(12, 0), cfg, today, hasPrompt: true }).do,
    'draft',
  );
  const n = nextStep(C({ transcript: 'x' }), { now: at(12, 0), cfg, today, hasPrompt: false });
  assert.equal(n.do, 'skip');
  assert.ok(n.needsPrompt);
});
test('never touches samples, finished screens, other days, or screens that already have a write-up', () => {
  for (const o of [
    { fictional: true },
    { status: 'In Ashby' },
    { screenDate: '2026-12-10' },
    { screenDate: '2026-12-05' },
    { writeup: 'done', transcript: 'x' },
  ])
    assert.equal(
      nextStep(C(o), { now: at(12, 0), cfg, today, hasPrompt: true }).do,
      'skip',
      JSON.stringify(o),
    );
});
test('tries are bounded and spaced out', () => {
  assert.equal(
    nextStep(C({ auto: { tries: 6 } }), { now: at(14, 0), cfg, today, hasPrompt: true }).do,
    'skip',
  );
  assert.equal(
    nextStep(C({ auto: { tries: 2, lastTry: at(11, 58).toISOString() } }), {
      now: at(12, 0),
      cfg,
      today,
      hasPrompt: true,
    }).do,
    'wait',
  );
  assert.equal(
    nextStep(C({ auto: { tries: 2, lastTry: at(11, 40).toISOString() } }), {
      now: at(12, 0),
      cfg,
      today,
      hasPrompt: true,
    }).do,
    'fetch',
  );
});
test('settings can turn fetch or draft off', () => {
  assert.equal(
    nextStep(C(), { now: at(12, 0), cfg: { ...cfg, fetch: false }, today, hasPrompt: true }).do,
    'skip',
  );
  assert.equal(
    nextStep(C({ transcript: 'x' }), {
      now: at(12, 0),
      cfg: { ...cfg, draft: false },
      today,
      hasPrompt: true,
    }).do,
    'skip',
  );
});

function harness(
  cands,
  {
    getFails = false,
    writeFails = false,
    prompts = [{ slug: 'p', name: 'P', client: 'X', instructions: 'i', reference: '' }],
    conf = {},
    verdict = 'screen',
  } = {},
) {
  const saved = {},
    notes = [],
    calls = [];
  return {
    saved,
    notes,
    calls,
    run: now =>
      afterCallSweep({
        now,
        day: async () => ({ candidates: cands }),
        config: async () => ({ noteTakerName: 'Granola', ...conf }),
        promptList: async () => prompts,
        today: () => today,
        get: async c => {
          calls.push('get ' + c.id);
          if (getFails) throw new Error('no meeting found');
          // a real-length call: the candidate talks well past the no-show threshold
          return (
            'Microphone: hi\n\nSystem audio (Pat): hello, ' +
            'I led the payments rebuild and shipped it on time. '.repeat(6)
          );
        },
        write: async () => {
          calls.push('write');
          if (writeFails) throw new Error('claude is signed out');
          return '## Notes\nGood call.';
        },
        check: async c => {
          calls.push('check ' + c.id);
          return { verdict, reason: 'It reads like a debrief.' };
        },
        save: async (id, patch) => {
          saved[id] = { ...(saved[id] || {}), ...patch };
          const c = cands.find(x => x.id === id);
          Object.assign(c, patch);
        },
        note: (t, m) => notes.push(m),
      }),
  };
}
test('end to end: call over -> fetch transcript -> draft feedback -> tell the recruiter', async () => {
  const h = harness([C()]);
  const r = await h.run(at(11, 0));
  assert.deepEqual(
    r.map(x => x.did),
    ['fetched', 'drafted'],
  );
  assert.deepEqual(h.calls, ['get c1', 'check c1', 'write']);
  assert.equal(h.saved.c1.status, 'Drafted');
  assert.equal(h.saved.c1.autoDrafted, true);
  assert.match(h.saved.c1.transcriptSource, /Granola \(auto\)/);
  assert.match(h.notes[0], /Pat's feedback is ready to review/);
  const again = await h.run(at(11, 5));
  assert.deepEqual(again, [], 'nothing more to do');
});
test('a transcript that is not there yet is a plain message, then it tries again later, then it stops', async () => {
  const h = harness([C()], { getFails: true });
  assert.equal((await h.run(at(11, 0)))[0].did, 'fetch-failed');
  assert.match(h.saved.c1.auto.error, /Couldn't find your transcript yet: no meeting found/);
  assert.deepEqual(await h.run(at(11, 3)), [], 'too soon to try again');
  for (let i = 1; i <= 5; i++) await h.run(at(11, 10 * i + 5));
  assert.equal(h.saved.c1.auto.tries, 6);
  const before = h.calls.length;
  await h.run(at(13, 0));
  assert.equal(h.calls.length, before, 'gives up after 6 tries');
});
test('a failed draft keeps the transcript and says why, without re-fetching', async () => {
  const h = harness([C({ transcript: 't' })], { writeFails: true });
  assert.equal((await h.run(at(11, 0)))[0].did, 'draft-failed');
  assert.match(h.saved.c1.auto.error, /Couldn't draft the feedback: claude is signed out/);
  assert.ok(!h.calls.includes('get c1'));
});
test('no feedback prompt yet: it fetches the transcript but does not draft, and says so', async () => {
  const h = harness([C()], { prompts: [] });
  const r = await h.run(at(11, 0));
  assert.deepEqual(
    r.map(x => x.did),
    ['fetched'],
  );
  assert.ok(!h.calls.includes('write'));
});
test('never more than 3 screens per sweep (keeps Claude usage and noise down)', async () => {
  const h = harness(['a', 'b', 'c', 'd', 'e'].map(id => C({ id })));
  const r = await h.run(at(11, 0));
  assert.ok(h.calls.filter(c => c.startsWith('get')).length <= 3);
});
test('automatic drafts stop at the daily limit, so a glitch cannot run up Claude usage', async () => {
  const h = harness([C()], { conf: { afterCall: { maxDraftsPerDay: 0 } } });
  const r = await h.run(at(11, 0));
  assert.deepEqual(
    r.map(x => x.did),
    ['fetched', 'draft-limit'],
  );
  assert.ok(!h.calls.includes('write'));
});

test('check 2: a transcript that is not a screen is marked Not a screen and never drafted', async () => {
  const h = harness([C()], { verdict: 'not_screen' });
  const r = await h.run(at(11, 0));
  assert.deepEqual(
    r.map(x => x.did),
    ['fetched', 'not-a-screen'],
  );
  assert.ok(!h.calls.includes('write'));
  assert.equal(h.saved.c1.status, 'Not a screen');
  assert.equal(h.saved.c1.auto.screenCheckReason, 'It reads like a debrief.');
  assert.deepEqual(await h.run(at(12, 0)), [], 'and it is left alone after that');
});
test('check 2: unsure waits for the recruiter, without drafting or asking Claude again', async () => {
  const h = harness([C()], { verdict: 'unsure' });
  assert.deepEqual(
    (await h.run(at(11, 0))).map(x => x.did),
    ['fetched', 'screen-unsure'],
  );
  assert.equal(h.saved.c1.status, 'Screened', 'not marked as anything else');
  const checks = h.calls.filter(c => c.startsWith('check')).length;
  await h.run(at(12, 0));
  assert.equal(h.calls.filter(c => c.startsWith('check')).length, checks);
  assert.ok(!h.calls.includes('write'));
});
test('check 2: a screen already confirmed is not checked again', async () => {
  const h = harness([C({ transcript: 't', auto: { screenCheck: 'screen' } })]);
  await h.run(at(11, 0));
  assert.deepEqual(h.calls, ['write']);
});
