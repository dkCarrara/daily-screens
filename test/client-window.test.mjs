import test from 'node:test';
import assert from 'node:assert/strict';
import { clientWindow } from '../lib/client-window.mjs';
const client = { key: 'acme', name: 'Acme', windowPort: 9399, ashbyUrl: 'https://app.ashbyhq.com' };
function fakeChrome({ pages = [], createWorks = true } = {}) {
  const calls = [],
    state = { pages: [...pages] };
  const request = async (url, opts = {}) => {
    calls.push((opts.method || 'GET') + ' ' + url.replace('http://127.0.0.1:9399', ''));
    if (url.endsWith('/json/version'))
      return { ok: true, json: async () => ({ webSocketDebuggerUrl: 'ws://x' }) };
    if (url.endsWith('/json/list')) return { ok: true, json: async () => state.pages };
    if (url.includes('/json/new')) {
      if (createWorks) state.pages.push({ type: 'page', url: 'https://app.ashbyhq.com/' });
      return { ok: true, json: async () => ({}) };
    }
    return { ok: false };
  };
  const connect = async () => {
    if (!state.pages.length) throw new Error('Browser context management is not supported.');
    return { contexts: () => [{}], close: async () => {} };
  };
  return { request, connect, calls, state };
}
const win = f =>
  clientWindow(client, { fetch: f.request, connect: f.connect, pause: async () => {} });
test('a Robot Chrome with no window gets one opened, then attaches', async () => {
  const f = fakeChrome();
  const c = await win(f).attach();
  assert.ok(c.context);
  assert.ok(
    f.calls.some(x => x.startsWith('PUT /json/new?https://app.ashbyhq.com')),
    "asked Chrome for a tab on the client's Ashby",
  );
});
test('a Robot Chrome that already has a window is left alone', async () => {
  const f = fakeChrome({ pages: [{ type: 'page', url: 'https://app.ashbyhq.com/home' }] });
  await win(f).attach();
  assert.ok(!f.calls.some(x => x.startsWith('PUT')), 'no new tab when one exists');
});
test('Connect Ashby on a windowless Chrome opens a window', async () => {
  const f = fakeChrome();
  await win(f).open();
  assert.equal(f.state.pages.length, 1);
});
test('status says when Chrome is running with no window', async () => {
  const f = fakeChrome();
  const s = await win(f).status();
  assert.equal(s.open, true);
  assert.equal(s.hasWindow, false);
  const g = fakeChrome({ pages: [{ type: 'page', url: 'https://app.ashbyhq.com/home' }] });
  const t = await win(g).status();
  assert.equal(t.hasWindow, true);
  assert.equal(t.signedIn, true);
});
test('if Chrome will not open a window, the error says what to do', async () => {
  const f = fakeChrome({ createWorks: false });
  await assert.rejects(win(f).attach(), /Click Connect Ashby on Acme's page/);
});
