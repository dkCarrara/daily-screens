// Robot Chrome: a separate Chrome per client, with its own profile (so the client's Ashby sign-in
// lives outside this folder), driven over its local debugging port only.
import { spawn } from 'node:child_process';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { existsSync } from 'node:fs';
import { chromium } from 'playwright-core';
import { logBackgroundError } from './store.mjs';

const winPaths = [
  process.env.PROGRAMFILES,
  process.env['PROGRAMFILES(X86)'],
  process.env.LOCALAPPDATA,
]
  .filter(Boolean)
  .map(d => join(d, 'Google/Chrome/Application/chrome.exe'));
const CHROME =
  process.platform === 'darwin'
    ? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
    : process.platform === 'win32'
      ? winPaths.find(existsSync) || winPaths[0] || 'chrome.exe'
      : 'google-chrome';
const profileRoot =
  process.platform === 'darwin'
    ? join(homedir(), 'Library/Application Support/daily-screens/windows')
    : process.platform === 'win32'
      ? join(process.env.LOCALAPPDATA || homedir(), 'daily-screens', 'windows')
      : join(homedir(), '.config/daily-screens/windows');
export const chromeInstalled = () =>
  process.platform === 'darwin' || process.platform === 'win32' ? existsSync(CHROME) : true;

export const signedInUrl = (url, client) => {
  const u = new URL(url);
  return (
    u.origin === new URL(client.ashbyUrl).origin &&
    !/\/(login|signin|sign-in|auth)(\/|$)/i.test(u.pathname)
  );
};
const onAshby = (url, client) => {
  try {
    return new URL(url).origin === new URL(client.ashbyUrl).origin;
  } catch {
    return false;
  }
};

export function clientWindow(
  client,
  {
    fetch: request = globalThis.fetch,
    spawn: launch = spawn,
    connect = chromium.connectOverCDP.bind(chromium),
    pause = ms => new Promise(r => setTimeout(r, ms)),
  } = {},
) {
  if (
    !/^[a-z0-9-]+$/.test(client.key) ||
    !Number.isInteger(client.windowPort) ||
    client.windowPort < 1024 ||
    client.windowPort > 65535 ||
    client.ashbyUrl !== 'https://app.ashbyhq.com'
  )
    throw new Error('Invalid client window settings.');
  const endpoint = `http://127.0.0.1:${client.windowPort}`;
  const profile = client.windowProfile
    ? client.windowProfile.replace(/^~(?=\/)/, homedir())
    : join(profileRoot, client.key);
  const ask = async (path, ms = 1500) => {
    const r = await request(endpoint + path, { signal: AbortSignal.timeout(ms) });
    if (!r.ok) throw new Error('Robot Chrome did not answer.');
    return r.json();
  };
  const isOpen = () =>
    ask('/json/version').then(
      v => !!v.webSocketDebuggerUrl,
      () => false,
    );
  /* Robot Chrome's open tabs, or null if it can't say. */
  const pages = () =>
    ask('/json/list').then(
      l => l.filter(p => p.type === 'page'),
      () => null,
    );

  /* Robot Chrome can be running with every window closed (the Mac keeps Chrome alive). Then it
     can't be attached to. Ask it to open a tab on the client's Ashby, which opens a window. */
  async function ensureWindow() {
    if (!(await isOpen())) return false;
    if ((await pages())?.length) return true;
    await request(endpoint + '/json/new?' + client.ashbyUrl, {
      method: 'PUT',
      signal: AbortSignal.timeout(4000),
    }).catch(logBackgroundError('robot-chrome: opening a window'));
    for (let n = 0; n < 20; n++) {
      if ((await pages())?.length) return true;
      await pause(250);
    }
    return false;
  }
  async function open() {
    if (await isOpen()) {
      if (await ensureWindow()) return;
      throw new Error(
        `${client.name}'s Robot Chrome is running but has no window, and it wouldn't open one. Quit that Chrome and click Connect Ashby again.`,
      );
    }
    let launchFailed = false;
    const child = launch(
      CHROME,
      [
        `--user-data-dir=${profile}`,
        '--profile-directory=Default',
        '--remote-debugging-address=127.0.0.1',
        `--remote-debugging-port=${client.windowPort}`,
        '--no-first-run',
        client.ashbyUrl,
      ],
      { detached: true, stdio: 'ignore' },
    );
    child.once('error', () => (launchFailed = true));
    child.unref();
    for (let n = 0; n < 40 && !launchFailed; n++) {
      if (await isOpen()) return;
      await pause(250);
    }
    throw new Error(
      `Could not open Robot Chrome for ${client.name}. Check that Chrome is installed.`,
    );
  }
  async function attach() {
    if (!(await isOpen()))
      throw new Error(
        `${client.name}'s Ashby isn't connected yet. Go to Settings, open ${client.name}, and click Connect Ashby.`,
      );
    await ensureWindow();
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const browser = await connect(endpoint, { timeout: 5000 });
        const context = browser.contexts()[0];
        if (context) return { browser, context };
        await browser.close();
      } catch (e) {
        // Tried twice, then the plain message below tells the user what to do.
        logBackgroundError('robot-chrome: attaching')(e);
      }
      if (attempt === 0) {
        await ensureWindow();
        await pause(500);
      }
    }
    throw new Error(
      `Could not reach Robot Chrome for ${client.name}. Click Connect Ashby on ${client.name}'s page, then try again.`,
    );
  }
  async function status() {
    if (!(await isOpen())) return { open: false, signedIn: false };
    const all = await pages();
    if (!all) return { open: true, hasWindow: null, signedIn: null };
    const ashby = all.filter(p => onAshby(p.url, client));
    return {
      open: true,
      hasWindow: all.length > 0,
      signedIn: ashby.length ? ashby.some(p => signedInUrl(p.url, client)) : null,
    };
  }
  /* true once Robot Chrome has been opened for this client on this computer */
  const hasProfile = () => existsSync(profile);
  return { open, isOpen, attach, status, hasProfile };
}
