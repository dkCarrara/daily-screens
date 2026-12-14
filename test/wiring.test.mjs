// Every module loads, and the routes that only look things up resolve. Catches a name that was
// renamed or removed in a cleanup (an undefined fetchLogo once slipped through this way).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';

const lib = new URL('../lib/', import.meta.url);

test('every lib module imports cleanly', async () => {
  const files = readdirSync(lib).filter(f => f.endsWith('.mjs'));
  assert.ok(files.length > 10);
  for (const f of files) await assert.doesNotReject(import(new URL(f, lib).href), f);
  await assert.doesNotReject(import('../server.mjs'), 'server.mjs (it only listens when run)');
});

test('the logo preview route resolves, and refuses links it must never fetch', async () => {
  const { setupRoutes } = await import('../lib/setup-routes.mjs');
  for (const url of [
    'http://example.com/logo.png',
    'https://127.0.0.1/logo.png',
    'https://user:pw@example.com/logo.png',
    'https://localhost/logo.png',
    '',
  ])
    assert.deepEqual(
      await setupRoutes('POST', '/api/setup/logo-preview', { url }),
      { ok: false },
      url || '(empty)',
    );
});
