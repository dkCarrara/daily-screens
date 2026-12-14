import test from 'node:test';
import assert from 'node:assert/strict';
import { ensureApplication } from '../lib/carrara-ashby.mjs';
const cfg = { connectionMode: 'apiKey', apiKey: 'test' };
function fakeAshby(apps) {
  const calls = [];
  globalThis.fetch = async (url, { body }) => {
    const m = url.split('/').pop(),
      b = JSON.parse(body);
    calls.push([m, b]);
    const out =
      m === 'candidate.info'
        ? { applicationIds: Object.keys(apps) }
        : m === 'application.info'
          ? { job: { id: apps[b.applicationId] } }
          : m === 'application.create'
            ? { id: 'new-app' }
            : {};
    return { ok: true, status: 200, json: async () => ({ success: true, results: out }) };
  };
  return calls;
}
test('reuses an existing application on the matched job', async () => {
  const calls = fakeAshby({ a1: 'job-other', a2: 'job-pm' });
  assert.equal(await ensureApplication(cfg, 'cand1', 'job-pm'), 'a2');
  assert.ok(!calls.some(([m]) => m === 'application.create'));
});
test('creates one application when none is on that job, and never creates a job', async () => {
  const calls = fakeAshby({ a1: 'job-other' });
  assert.equal(await ensureApplication(cfg, 'cand1', 'job-pm'), 'new-app');
  assert.deepEqual(calls.find(([m]) => m === 'application.create')[1], {
    candidateId: 'cand1',
    jobId: 'job-pm',
  });
  assert.ok(!calls.some(([m]) => /^job\.(create|update)/.test(m)));
});
