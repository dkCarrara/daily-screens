// Tests for bugs found in the principal-engineer review.
import test from 'node:test';
import assert from 'node:assert/strict';
import { pickExistingCandidate } from '../lib/carrara-ashby.mjs';
import { checkValues } from '../lib/ashby-fill.mjs';
import { errorReply } from '../server.mjs';

test('Carrara: a different person with the same name is never reused', () => {
  const ada = { name: 'Ada Lovelace', email: 'ada@x.com', linkedin: 'https://linkedin.com/in/ada' };
  const other = {
    id: 'o',
    name: 'Ada Lovelace',
    primaryEmailAddress: { value: 'someone@else.com' },
  };
  assert.equal(pickExistingCandidate([[other]], ada), undefined);
  const same = { id: 's', name: 'ada lovelace', primaryEmailAddress: { value: 'ADA@x.com' } };
  assert.equal(pickExistingCandidate([[other, same]], ada).id, 's');
  const byLink = {
    id: 'l',
    name: 'Ada Lovelace',
    socialLinks: [{ url: 'https://www.linkedin.com/in/ada/' }],
  };
  assert.equal(pickExistingCandidate([{ candidates: [byLink] }], ada).id, 'l');
  const bare = { id: 'b', name: 'Ada Lovelace' };
  assert.equal(pickExistingCandidate([[bare]], ada).id, 'b', 'nothing to contradict');
});

test('Fill: choice buttons (where scores live) are never filled, in either mode', () => {
  const fields = [
    { n: 0, label: 'Technical depth', kind: 'radio', options: ['1', '2', '3', '4'] },
    { n: 1, label: 'Notes', kind: 'text', options: [] },
  ];
  const { values, notes } = checkValues({ 0: '3', 1: 'Strong call.' }, fields);
  assert.equal(values.has(0), false);
  assert.equal(values.get(1), 'Strong call.');
  assert.match(notes.join(' '), /Technical depth: a choice, left for you/);
});

test("Claude's sign-in message reaches the user; system errors are logged, not shown", () => {
  const signIn = Object.assign(new Error('Click Sign in.'), { code: 'claude-auth' });
  assert.deepEqual(errorReply(signIn), { status: 500, error: 'Click Sign in.' });
  const logged = [];
  const sys = Object.assign(new Error('EACCES /Users/x/data'), { code: 'EACCES' });
  const r = errorReply(sys, m => logged.push(m));
  assert.doesNotMatch(r.error, /Users/);
  assert.equal(logged.length, 1);
});
