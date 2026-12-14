import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, chmodSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, delimiter } from 'node:path';
const fakeClaude = script => {
  const dir = mkdtempSync(join(tmpdir(), 'ds-claude-'));
  const f = join(dir, 'claude');
  writeFileSync(f, '#!/bin/sh\ncat >/dev/null\n' + script);
  chmodSync(f, 0o755);
  return dir;
};
async function withFake(script, fn) {
  const dir = fakeClaude(script),
    old = process.env.PATH;
  process.env.PATH = dir + delimiter + old;
  try {
    return await fn(await import('../lib/claude.mjs?t=' + Math.random()));
  } finally {
    process.env.PATH = old;
    rmSync(dir, { recursive: true, force: true });
  }
}
test('"Not logged in" becomes a plain sign-in message, with steps, and never echoes the CLI text', async () => {
  await withFake(
    'echo "Not logged in · Please run /login: secret-connector-detail"; exit 1',
    async m => {
      await assert.rejects(m.runClaude({ prompt: 'hi', model: 'haiku' }), e => {
        assert.equal(e.code, 'claude-auth');
        assert.match(e.message, /type claude.*\/login/);
        assert.ok(!/secret-connector-detail/.test(e.message));
        return true;
      });
    },
  );
});
test('an expired OAuth session is recognised too (printed on stderr)', async () => {
  await withFake(
    'echo "Failed to authenticate: OAuth session expired and could not be refreshed" 1>&2; exit 1',
    async m => {
      await assert.rejects(
        m.runClaude({ prompt: 'hi', model: 'haiku' }),
        e => e.code === 'claude-auth',
      );
    },
  );
});
test('other failures stay generic and do not claim a sign-in problem', async () => {
  await withFake('echo "something unrelated broke" 1>&2; exit 2', async m => {
    await assert.rejects(m.runClaude({ prompt: 'hi', model: 'haiku' }), e => {
      assert.notEqual(e.code, 'claude-auth');
      assert.match(e.message, /Claude failed/);
      return true;
    });
  });
});
test('a working claude returns its text', async () => {
  await withFake('echo ok', async m => {
    assert.equal(await m.runClaude({ prompt: 'hi', model: 'haiku' }), 'ok');
  });
});

test("claude auth status is read locally (no model call) and sign-in starts Claude Code's own login", async () => {
  const marker = join(tmpdir(), 'ds-signin-marker-' + Date.now());
  process.env.DS_MARK = marker;
  await withFake(
    'if [ \"$1\" = auth ] && [ \"$2\" = status ]; then echo \'{\"loggedIn\":true,\"authMethod\":\"claude.ai\"}\'; exit 0; fi\nif [ \"$1\" = auth ] && [ \"$2\" = login ]; then echo \"$@\" > \"$DS_MARK\"; exit 0; fi\nexit 1',
    async m => {
      assert.deepEqual(await m.authStatus(), { loggedIn: true, method: 'claude.ai' });
      m.startSignIn();
      const fs = await import('node:fs');
      for (let i = 0; i < 30 && !fs.existsSync(marker); i++)
        await new Promise(r => setTimeout(r, 100));
      assert.equal(fs.readFileSync(marker, 'utf8').trim(), 'auth login --claudeai');
      fs.rmSync(marker, { force: true });
    },
  );
  delete process.env.DS_MARK;
});
test('a missing claude command is reported as not installed, not as signed out', async () => {
  const old = process.env.PATH;
  process.env.PATH = '/nonexistent-dir';
  try {
    const m = await import('../lib/claude.mjs?t=' + Math.random());
    assert.equal((await m.authStatus()).missing, true);
  } finally {
    process.env.PATH = old;
  }
});
