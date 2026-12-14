import test from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, existsSync, rmSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
const root = fileURLToPath(new URL('../', import.meta.url));
test('the sample is seeded once, and never comes back after you remove it', async () => {
  const tmp = mkdtempSync(join(tmpdir(), 'ds-data-'));
  try {
    cpSync(join(root, 'lib'), join(tmp, 'lib'), { recursive: true });
    cpSync(join(root, 'public'), join(tmp, 'public'), { recursive: true });
    cpSync(join(root, 'sample-data'), join(tmp, 'sample-data'), { recursive: true });
    writeFileSync(join(tmp, 'package.json'), '{"type":"module"}');
    const { ensureData } = await import(
      pathToFileURL(join(tmp, 'lib/store.mjs')).href + '?t=' + Date.now()
    );
    await ensureData();
    assert.ok(existsSync(join(tmp, 'data/clients.json')), 'fresh install gets the sample');
    assert.ok(readdirSync(join(tmp, 'data/prompts')).length > 0);
    // the person removes the sample
    rmSync(join(tmp, 'data/prompts'), { recursive: true });
    rmSync(join(tmp, 'data/scripts'), { recursive: true });
    rmSync(join(tmp, 'data/jobs'), { recursive: true });
    await ensureData();
    assert.ok(
      !existsSync(join(tmp, 'data/prompts')) || readdirSync(join(tmp, 'data/prompts')).length === 0,
      'removed sample files stay removed after a restart',
    );
    // an existing setup with no marker is respected, not overwritten
    rmSync(join(tmp, 'data/.seeded'));
    writeFileSync(join(tmp, 'data/clients.json'), '[{"key":"mine"}]');
    await ensureData();
    assert.equal(readdirSync(join(tmp, 'data')).includes('.seeded'), true);
    assert.equal(
      JSON.parse((await import('node:fs')).readFileSync(join(tmp, 'data/clients.json'), 'utf8'))[0]
        .key,
      'mine',
    );
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});
