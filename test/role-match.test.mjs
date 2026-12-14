import test from 'node:test';
import assert from 'node:assert/strict';
import { findByRole, assignedSlug, roleWarnings, coreRole } from '../lib/role-match.mjs';
import { carraraStatus } from '../lib/carrara-status.mjs';
import { pickId } from '../lib/carrara-ashby.mjs';
const item = (slug, client, roles, extra = {}) => ({ slug, client, roles, ...extra });
test('level words are ignored when comparing titles', () => {
  assert.equal(coreRole('Staff/Senior Product Manager'), 'product manager');
  assert.equal(coreRole('Sr. Software Engineer II'), 'software engineer');
});
test('exact name wins; same title without levels matches if exactly one item fits', () => {
  const items = [
    item('a', 'January', ['Staff/Senior Product Manager']),
    item('b', 'January', ['Software Engineer']),
    item('c', 'Other', ['Product Manager']),
  ];
  assert.equal(findByRole(items, 'January', 'staff/senior product manager').item.slug, 'a');
  assert.equal(findByRole(items, 'January', 'Senior Product Manager').item.slug, 'a');
  assert.equal(findByRole(items, 'January', 'Principal Product Manager').loose, true);
  assert.deepEqual(findByRole(items, 'January', 'Data Scientist'), {});
  assert.deepEqual(findByRole(items, 'january', 'Product Manager').item.slug, 'a');
});
test('two close matches are never guessed between', () => {
  const items = [
    item('a', 'January', ['Senior Software Engineer']),
    item('b', 'January', ['Staff Software Engineer']),
  ];
  const r = findByRole(items, 'January', 'Software Engineer');
  assert.equal(r.item, undefined);
  assert.equal(r.ambiguous.length, 2);
  assert.equal(findByRole(items, 'January', 'Staff Software Engineer').item.slug, 'b');
});
test("a client is never matched to another client's items", () => {
  assert.deepEqual(
    findByRole([item('a', 'Other', ['Product Manager'])], 'January', 'Product Manager'),
    {},
  );
});
test('a saved slug that no longer exists falls back to matching, not to nothing', () => {
  const items = [item('real', 'January', ['Product Manager'])];
  assert.equal(
    assignedSlug(
      items,
      { client: 'January', role: 'Product Manager', scriptSlug: 'ghost' },
      'scriptSlug',
    ),
    'real',
  );
  assert.equal(
    assignedSlug(
      items,
      { client: 'January', role: 'Other Role', scriptSlug: 'real' },
      'scriptSlug',
    ),
    'real',
  );
});
test("warnings name what is missing and offer this client's items to choose from", () => {
  const lists = {
    scripts: [item('s1', 'January', ['PM'], { role_title: 'PM script' })],
    prompts: [],
    jobs: [],
  };
  const w = roleWarnings({ client: 'January', role: 'Data Scientist' }, lists);
  assert.deepEqual(
    w.map(x => x.kind),
    ['script', 'prompt', 'job'],
  );
  assert.equal(w[0].options[0].slug, 's1');
  assert.match(w[1].message, /Add one for January in Settings/);
  assert.deepEqual(
    roleWarnings(
      { client: 'January', role: 'PM' },
      {
        scripts: lists.scripts,
        prompts: [item('p', 'January', ['PM'])],
        jobs: [item('j', 'January', ['PM'])],
      },
    ),
    [],
  );
});
test('Carrara status only says "attached" when an application really exists', () => {
  const job = { carraraJob: { id: 'j1', title: '[January] PM' } };
  assert.equal(
    carraraStatus(
      { carraraCandidateId: 'c', carraraApplicationId: 'a', carraraJob: '[January] PM' },
      job,
      true,
    ).state,
    'attached',
  );
  const s = carraraStatus({ carraraCandidateId: 'c', carraraError: 'boom' }, job, true);
  assert.equal(s.state, 'not-attached');
  assert.equal(s.retry, true);
  assert.match(s.text, /NOT attached/);
  assert.equal(
    carraraStatus({ carraraCandidateId: 'c', role: 'PM', client: 'January' }, {}, true).state,
    'no-job-match',
  );
  assert.equal(carraraStatus({ carraraError: 'x' }, job, true).state, 'error');
  assert.equal(carraraStatus({}, job, true).state, 'not-added');
  assert.equal(carraraStatus({ carraraCandidateId: 'c' }, job, false).state, 'off');
});
test('pickId accepts the usual spellings and reports key names, never values, when there is none', () => {
  assert.equal(pickId({ candidateId: 'abc-1' }, ['candidateId', 'id']), 'abc-1');
  assert.equal(pickId({ id: 'x1' }, ['candidateId', 'id']), 'x1');
  assert.equal(pickId({ candidate: { id: 'n1' } }, ['candidateId', 'candidate']), 'n1');
  assert.deepEqual(pickId({ error: 'secret name', note: 'x' }, ['candidateId', 'id']), {
    missing: 'error, note',
  });
  assert.deepEqual(pickId({ candidateId: 'has space' }, ['candidateId']), {
    missing: 'candidateId',
  });
});
