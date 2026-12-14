import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
const root = new URL('../', import.meta.url);
test('the live demo builds, holds only made-up people, and has no way to reach a real Ashby', () => {
  execFileSync(process.execPath, ['scripts/build-demo.mjs'], { cwd: fileURLToPath(root) });
  const site = p => new URL('demo-site/' + p, root);
  for (const f of [
    'index.html',
    'setup.html',
    'calendar.html',
    'demo-api.js',
    'demo-data.json',
    'robots.txt',
  ])
    assert.ok(existsSync(site(f)), f);
  const d = JSON.parse(readFileSync(site('demo-data.json'), 'utf8'));
  assert.equal(d.candidates.length, 10);
  assert.ok(
    d.candidates.every(c => c.client === 'Pied Piper'),
    'all made-up, all the sample client',
  );
  assert.equal(d.clients.filter(c => c.sample).length, 1);
  const blob =
    readFileSync(site('demo-data.json'), 'utf8') + readFileSync(site('demo-api.js'), 'utf8');
  assert.ok(!/api\.ashbyhq\.com/.test(blob), 'the demo never calls Ashby');
  const setup = readFileSync(site('setup.html'), 'utf8');
  assert.match(setup, /app\.notion\.com/, 'setup points to the install guide');
  assert.ok(!/<script/.test(setup), 'the setup stand-in runs no code');
  for (const f of ['index.html', 'calendar.html'])
    assert.match(
      readFileSync(site(f), 'utf8'),
      /\/demo-api\.js/,
      f + ' loads the pretend server first',
    );
  assert.match(readFileSync(site('robots.txt'), 'utf8'), /Disallow: \//);
});
