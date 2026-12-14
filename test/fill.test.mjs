// Fill against a FAKE Ashby feedback form, no Chrome: the real fillAshby / fillOpenForm path runs
// end to end (attach, open the form, read it, plan the values, type), with a pretend Playwright
// page that records every interaction. An undefined name anywhere on that path throws here.
import test from 'node:test';
import assert from 'node:assert/strict';
import { fillAshby, fillOpenForm } from '../lib/ashby-fill.mjs';

const CLIENT = { key: 'acme', name: 'Acme', ashbyUrl: 'https://app.ashbyhq.com', windowPort: 9340 };
const BRIEFING = 'https://app.ashbyhq.com/interview-briefings/abc-123';

/* The form as Ashby draws it: one .input-wrapper per field. */
const newForm = () => [
  { label: 'Feedback / Raw Notes', kind: 'rich', current: '' },
  { label: 'Recruiter Feedback', kind: 'rich', current: 'Already typed by the recruiter' },
  { label: 'Candidate Location', kind: 'text', current: '' },
  { label: 'Technical Depth', kind: 'radio', options: ['1', '2', '3', '4'], current: '' },
  { label: 'Overall Recommendation', kind: 'radio', options: ['Yes', 'No'], current: '' },
  { label: 'Overall Recommendation Notes', kind: 'rich', current: '' },
  { label: 'Office', kind: 'picker', current: '' },
];

const WRITEUP = `## Feedback / Raw Notes
Led the storage rewrite. (+) Clear about trade-offs.

## Recruiter Feedback
Would advance.

## Overall Recommendation
(you pick)`;

/* Claude's field mapping, trying to fill everything, including what must never be filled. */
const greedyMap = async () =>
  JSON.stringify({
    1: 'Overwrite attempt',
    2: 'Brooklyn, NY',
    3: '4',
    4: 'Yes',
    5: 'Strong yes',
    6: 'San Francisco',
  });

/* A pretend Playwright page over that form. Records every click, fill, paste and navigation. */
function fakeRobot(fields, { url = 'about:blank' } = {}) {
  const log = [];
  let at = url;
  const field = n => ({
    first: () => ({
      fill: async v => {
        log.push(['fill', n, v]);
        fields[n].current = v;
      },
      click: async () => log.push(['click', n]),
      evaluate: async (_fn, [, plain]) => {
        log.push(['paste', n, plain]);
        fields[n].current = plain;
      },
    }),
  });
  const wrappers = {
    first: () => ({ waitFor: async () => {}, scrollIntoViewIfNeeded: async () => {} }),
    count: async () => fields.length,
    nth: n => ({ locator: () => field(n), scrollIntoViewIfNeeded: async () => {} }),
  };
  const page = {
    url: () => at,
    goto: async u => {
      log.push(['goto', u]);
      at = u;
    },
    bringToFront: async () => {},
    waitForTimeout: async () => {},
    locator: sel => {
      assert.equal(sel, '.input-wrapper', 'only form fields are ever looked up');
      return wrappers;
    },
    getByText: text => ({
      first: () => ({
        count: async () => 0,
        click: async () => log.push(['click-text', text]),
      }),
    }),
    /* readForm and markOpenForm run in the browser; here they answer from the fake form. */
    evaluate: async fn => {
      const src = String(fn);
      if (src.includes('data-ds-open')) return fields.length; // markOpenForm: fields marked
      assert.ok(src.includes('.input-wrapper'), 'only the form reader runs in the page');
      return fields.map((f, n) => ({ n, hint: '', options: [], ...f }));
    },
  };
  let closed = false;
  const context = { pages: () => (at === 'about:blank' ? [] : [page]), newPage: async () => page };
  const attach = async () => ({ browser: { close: async () => (closed = true) }, context });
  return { log, attach, closed: () => closed };
}

function assertSafeFill(fields, robot, result) {
  const typed = robot.log.filter(([kind]) => kind === 'fill' || kind === 'paste');
  assert.deepEqual(
    typed.map(([, n]) => n).sort(),
    [0, 2],
    'only the empty text fields were typed into',
  );
  assert.match(fields[0].current, /Led the storage rewrite/, 'its own section went in');
  assert.equal(fields[2].current, 'Brooklyn, NY', 'an answer went to the matching text field');
  assert.equal(fields[1].current, 'Already typed by the recruiter', 'a filled field is left alone');
  assert.equal(fields[3].current, '', 'a score is never picked');
  assert.equal(fields[4].current, '', 'the overall recommendation is never picked');
  assert.equal(fields[5].current, '', 'nothing recommendation-like is ever written');
  assert.equal(fields[6].current, '', 'a dropdown is never picked');
  assert.ok(
    !robot.log.some(([kind, what]) => kind === 'click-text' || /submit/i.test(String(what))),
    'nothing but the editors is ever clicked, and never Submit',
  );
  assert.deepEqual(result.filled.sort(), ['Candidate Location', 'Feedback / Raw Notes']);
  assert.ok(result.skipped.some(s => /^Recruiter Feedback \(already had something/.test(s)));
  assert.ok(result.skipped.some(s => /^Office \(a dropdown/.test(s)));
  assert.ok(robot.closed(), 'Robot Chrome is let go of afterwards');
}

test('Fill on a briefing types into the fake form and keeps every safety rule', async () => {
  const fields = newForm(),
    robot = fakeRobot(fields);
  const result = await fillAshby(BRIEFING, WRITEUP, greedyMap, CLIENT, robot.attach);
  assert.deepEqual(robot.log[0], ['goto', BRIEFING + '/feedback'], 'it opens the feedback page');
  assertSafeFill(fields, robot, result);
  assert.ok(result.notes.some(s => /^Technical Depth: a choice, left for you/.test(s)));
});

test('Fill on an open form (no briefing) keeps the same rules', async () => {
  const fields = newForm(),
    robot = fakeRobot(fields, { url: 'https://app.ashbyhq.com/candidates/xyz' });
  const result = await fillOpenForm(WRITEUP, greedyMap, CLIENT, robot.attach);
  assert.ok(!robot.log.some(([kind]) => kind === 'goto'), 'it uses the tab that is already open');
  assertSafeFill(fields, robot, result);
});

test('Fill refuses a briefing link that is not Ashby, before touching Robot Chrome', async () => {
  const robot = fakeRobot(newForm());
  await assert.rejects(
    fillAshby('https://example.com/x', WRITEUP, greedyMap, CLIENT, robot.attach),
    /No valid Ashby briefing link/,
  );
  assert.equal(robot.log.length, 0);
});
