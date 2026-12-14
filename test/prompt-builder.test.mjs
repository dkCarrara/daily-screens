import test from 'node:test';
import assert from 'node:assert/strict';
import { parseFields, buildInstructions } from '../lib/prompt-builder.mjs';
test('parseFields reads scored lines', () => {
  const f = parseFields(
    'Recruiter Feedback\nTechnical Depth (score)\n\n  Compensation Expectations ',
  );
  assert.deepEqual(f, [
    { name: 'Recruiter Feedback', scored: false },
    { name: 'Technical Depth', scored: true },
    { name: 'Compensation Expectations', scored: false },
  ]);
});
test('buildInstructions lists fields in order, blanks scores and recommendation, includes style', () => {
  const t = buildInstructions({
    role: 'PM',
    clientName: 'Acme',
    fields: parseFields(
      'Overall Recommendation\nNotes\nOwnership (score)\nCompensation Expectations',
    ),
    styleText: 'Write like a friend.',
  });
  const heads = [...t.split('## Output')[1].matchAll(/^## (.+)$/gm)].map(m => m[1]);
  assert.deepEqual(heads.slice(0, 4), [
    'Overall Recommendation',
    'Notes',
    'Ownership',
    'Compensation Expectations',
  ]);
  assert.match(t, /## Overall Recommendation\n\(you pick\)/);
  assert.match(t, /## Ownership\n\(you pick\)\n\[Evidence comment only/);
  assert.match(t, /## My own style[\s\S]*Write like a friend\./);
  assert.doesNotMatch(t, /—/);
});
