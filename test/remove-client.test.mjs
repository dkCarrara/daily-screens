import test from 'node:test';
import assert from 'node:assert/strict';
import {
  cpSync,
  mkdtempSync,
  existsSync,
  rmSync,
  readdirSync,
  readFileSync,
  writeFileSync,
  mkdirSync,
  symlinkSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
const root = fileURLToPath(new URL('../', import.meta.url));
test('removing a client takes out its jobs, scripts and prompts, keeps a copy, keeps saved screens, and protects Carrara', async () => {
  const tmp = mkdtempSync(join(tmpdir(), 'ds-rm-'));
  try {
    cpSync(join(root, 'lib'), join(tmp, 'lib'), { recursive: true });
    cpSync(join(root, 'public'), join(tmp, 'public'), { recursive: true });
    writeFileSync(join(tmp, 'package.json'), '{"type":"module"}');
    symlinkSync(join(root, 'node_modules'), join(tmp, 'node_modules'));
    for (const d of ['jobs', 'prompts', 'scripts'])
      mkdirSync(join(tmp, 'data', d), { recursive: true });
    writeFileSync(
      join(tmp, 'data/clients.json'),
      JSON.stringify([
        { key: 'carrara', name: 'Carrara', color: '#EB4C18' },
        {
          key: 'acme',
          name: 'Acme',
          color: '#2563EB',
          windowPort: 9340,
          ashbyUrl: 'https://app.ashbyhq.com',
        },
        { key: 'beta', name: 'Beta', color: '#9333EA' },
      ]),
    );
    writeFileSync(
      join(tmp, 'data/jobs/acme-eng.json'),
      JSON.stringify({ slug: 'acme-eng', client: 'Acme', roles: ['Eng'] }),
    );
    writeFileSync(
      join(tmp, 'data/jobs/beta-pm.json'),
      JSON.stringify({ slug: 'beta-pm', client: 'Beta', roles: ['PM'] }),
    );
    writeFileSync(
      join(tmp, 'data/prompts/acme-eng.json'),
      JSON.stringify({
        slug: 'acme-eng',
        client: 'Acme',
        roles: ['Eng'],
        name: 'x',
        instructions: 'i',
        reference: '',
      }),
    );
    writeFileSync(
      join(tmp, 'data/scripts/acme-eng.md'),
      '---\nrole_title: Eng\nclient: Acme\nroles:\n  - Eng\n---\n\n## Open\nhi',
    );
    writeFileSync(
      join(tmp, 'data/scripts/beta-pm.md'),
      '---\nrole_title: PM\nclient: Beta\nroles:\n  - PM\n---\n\n## Open\nhi',
    );
    writeFileSync(
      join(tmp, 'data/candidates.json'),
      JSON.stringify([
        {
          id: 'p1',
          name: 'Pat',
          client: 'Acme',
          role: 'Eng',
          live: true,
          screenDate: '2026-12-09',
        },
      ]),
    );
    writeFileSync(join(tmp, 'data/.seeded'), 'x');
    const { setupRoutes: r } = await import(pathToFileURL(join(tmp, 'lib/setup-routes.mjs')).href);
    // asking is not removing
    const ask = await r('POST', '/api/setup/remove-client', { client: 'Acme' });
    assert.equal(ask.needsConfirm, true);
    assert.deepEqual([ask.jobs, ask.scripts, ask.prompts, ask.screensKept], [1, 1, 1, 1]);
    assert.ok(existsSync(join(tmp, 'data/jobs/acme-eng.json')), 'nothing removed until confirmed');
    // confirmed
    const done = await r('POST', '/api/setup/remove-client', { client: 'Acme', confirm: true });
    assert.equal(done.ok, true);
    assert.deepEqual(
      JSON.parse(readFileSync(join(tmp, 'data/clients.json'), 'utf8')).map(c => c.key),
      ['carrara', 'beta'],
    );
    assert.ok(
      !existsSync(join(tmp, 'data/jobs/acme-eng.json')) &&
        !existsSync(join(tmp, 'data/prompts/acme-eng.json')) &&
        !existsSync(join(tmp, 'data/scripts/acme-eng.md')),
    );
    assert.ok(
      existsSync(join(tmp, 'data/jobs/beta-pm.json')) &&
        existsSync(join(tmp, 'data/scripts/beta-pm.md')),
      'another client is untouched',
    );
    assert.equal(
      JSON.parse(readFileSync(join(tmp, 'data/candidates.json'), 'utf8')).length,
      1,
      'saved screens stay',
    );
    const audit = readFileSync(join(tmp, 'data/audit.log'), 'utf8')
      .trim()
      .split('\n')
      .map(JSON.parse);
    assert.deepEqual(
      audit.map(a => [a.action, a.client]),
      [['client removed', 'acme']],
      'the removal is in the audit log',
    );
    const backup = readdirSync(join(tmp, 'data/removed'));
    assert.equal(backup.length, 1);
    const b = JSON.parse(readFileSync(join(tmp, 'data/removed', backup[0]), 'utf8'));
    assert.equal(b.client.name, 'Acme');
    assert.equal(b.scripts.length, 1);
    await assert.rejects(
      () => r('POST', '/api/setup/remove-client', { client: 'Carrara', confirm: true }),
      /house account/,
    );
    await assert.rejects(
      () => r('POST', '/api/setup/remove-client', { client: 'Nope', confirm: true }),
      /Choose a client/,
    );
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});
