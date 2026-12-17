// One client's scripts, feedback prompts, jobs and Ashby sign-in must never be used for another client's screen.
import test from 'node:test';
import assert from 'node:assert/strict';
import { assignedSlug, findByRole, roleWarnings } from '../lib/role-match.mjs';
import { clientWindow } from '../lib/client-window.mjs';

const scripts = [
  { slug: 'acme-eng', client: 'Acme', roles: ['Software Engineer'] },
  { slug: 'globex-eng', client: 'Globex', roles: ['Software Engineer'] },
];
const globexScreen = { client: 'Globex', role: 'Software Engineer' };

test("role matching only looks inside the screen's own client", () => {
  assert.equal(findByRole(scripts, 'Globex', 'Software Engineer').item.slug, 'globex-eng');
  assert.equal(findByRole(scripts, 'Initech', 'Software Engineer').item, undefined);
});

test('a remembered item from another client is ignored', () => {
  // Attack: a screen for Globex saved (or edited) to point at Acme's script.
  const tampered = { ...globexScreen, scriptSlug: 'acme-eng' };
  assert.equal(assignedSlug(scripts, tampered, 'scriptSlug'), 'globex-eng');
  const onlyAcme = [scripts[0]];
  assert.equal(assignedSlug(onlyAcme, tampered, 'scriptSlug'), null);
});

test("the fix-it choices never offer another client's items", () => {
  const w = roleWarnings(
    { client: 'Initech', role: 'Software Engineer' },
    {
      scripts,
      prompts: [],
      jobs: [],
    },
  );
  assert.ok(w.every(x => x.options.length === 0));
});

test('a Robot Chrome window refuses unsafe client settings', () => {
  const fake = { fetch: async () => ({ ok: false }) };
  assert.throws(() =>
    clientWindow({ key: '../acme', windowPort: 9301, ashbyUrl: 'https://app.ashbyhq.com' }, fake),
  );
  assert.throws(() =>
    clientWindow({ key: 'evil', windowPort: 9303, ashbyUrl: 'https://evil.example' }, fake),
  );
});

import { mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { auditCarrara, CARRARA_AUDIT_FILE } from '../lib/carrara-ashby.mjs';

test('the Carrara audit log records ids and outcomes, never personal details', async () => {
  const dir = (await mkdtemp(join(tmpdir(), 'audit-'))) + '/';
  await auditCarrara('write-up note saved', { screenId: 's1', carraraId: 'c-9', ok: true }, dir);
  await auditCarrara(
    'write-up note saved',
    { screenId: 's2', ok: false, error: new Error('Jane Testperson already exists') },
    dir,
  );
  const raw = await readFile(dir + CARRARA_AUDIT_FILE, 'utf8');
  assert.ok(!raw.includes('Jane'), 'an error message never reaches the log');
  const lines = raw.trim().split('\n').map(JSON.parse);
  assert.equal(lines.length, 2);
  assert.deepEqual(Object.keys(lines[0]).sort(), ['action', 'at', 'carraraId', 'ok', 'screenId']);
  assert.equal(lines[1].error, 'Error');
});

import { publicHttps } from '../lib/clients.mjs';

test('the logo download refuses anything but a plain public https address', async () => {
  for (const bad of [
    'http://example.com/logo.png',
    'https://127.0.0.1/logo.png',
    'https://[::1]/logo.png',
    'https://localhost/logo.png',
    'https://user:pw@example.com/logo.png',
    'https://example.com:8443/logo.png',
    'https://printer.local/logo.png',
    'https://intranet/logo.png',
  ])
    assert.equal(await publicHttps(bad), null, bad);
});

import { findClient } from '../lib/store.mjs';

test('a client is found only by its exact name or key, never by a near match', () => {
  const clients = [
    { key: 'acme', name: 'Acme' },
    { key: 'acme-labs', name: 'Acme Labs' },
  ];
  assert.equal(findClient(clients, 'Acme').key, 'acme');
  assert.equal(findClient(clients, 'acme-labs').name, 'Acme Labs');
  assert.equal(findClient(clients, 'acme labs'), undefined);
  assert.equal(findClient(clients, ''), undefined);
  assert.equal(findClient(clients, { name: 'Acme' }), undefined);
});
