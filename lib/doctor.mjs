/* The doctor: one plain-words check of everything a new user needs. Each check says what it found and exactly how to fix it.
   Nothing here touches a client's Ashby: Robot Chrome is only asked "are you running?" on its own local port.
   Every dependency is injectable, so the clean-install harness and the tests can run it against pretend answers. */
import { spawn } from 'node:child_process';
import { writeFile, rm, mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { authStatus, connectorList } from './claude.mjs';
import { chromeInstalled, clientWindow } from './client-window.mjs';
import { readJSON, getConfig, DATA, mutate } from './store.mjs';

const CONNECTOR_STEPS = name =>
  `In your browser open claude.ai, go to Settings, then Connectors. Find ${name}, click Connect, and click Allow when it asks. Then come back here and click Check again.`;

function claudeVersion() {
  return new Promise(resolve => {
    let out = '',
      done = false;
    const end = v => {
      if (done) return;
      done = true;
      clearTimeout(t);
      resolve(v);
    };
    const env = { ...process.env };
    delete env.CLAUDECODE;
    const c = spawn('claude', ['--version'], { stdio: ['ignore', 'pipe', 'ignore'], env });
    const t = setTimeout(() => {
      try {
        c.kill();
      } catch {}
      end(null);
    }, 10000);
    c.stdout.on('data', d => {
      if (out.length < 200) out += d;
    });
    c.on('error', () => end(null));
    c.on('close', code => end(code === 0 ? out.trim() : null));
  });
}
async function dataWritable() {
  try {
    await mkdir(DATA, { recursive: true });
    const f = join(DATA, `.doctor-${process.pid}.tmp`);
    await writeFile(f, 'ok');
    await rm(f, { force: true });
    return true;
  } catch {
    return false;
  }
}

export const defaultDeps = {
  claudeVersion,
  authStatus,
  connectorList,
  chromeInstalled,
  dataWritable,
  nodeVersion: () => process.version,
  getConfig,
  readJSON,
  windowStatus: async client => {
    const w = clientWindow(client);
    return { ...(await w.status()), hasProfile: w.hasProfile() };
  },
};

/* Pick the connector that matches a name pattern, preferring a connected one. */
export function pickConnector(list, re, preferOfficial = false) {
  const m = list.filter(x => re.test(x.name));
  return (
    m.find(x => x.connected) ||
    (preferOfficial && m.find(x => x.needsAuth && /official/i.test(x.name))) ||
    m.find(x => x.needsAuth) ||
    m[0] ||
    null
  );
}

const mk = (id, title, status, detail, fix = '', extra = {}) => ({
  id,
  title,
  status,
  detail,
  fix,
  ...extra,
});

export async function runDoctor(overrides = {}, { machineOnly = false } = {}) {
  const d = { ...defaultDeps, ...overrides };
  const checks = [];
  const config = await d.getConfig().catch(() => ({}));
  const clients = await d.readJSON('clients.json', []).catch(() => []);

  // 1. Node
  const major = Number(String(d.nodeVersion()).replace(/^v/, '').split('.')[0]);
  checks.push(
    major >= 20
      ? mk('node', 'Node.js', 'ok', `Version ${d.nodeVersion()}.`)
      : mk(
          'node',
          'Node.js',
          'fail',
          `This is ${d.nodeVersion()}. Daily Screens needs version 20 or newer.`,
          'Install the current LTS from nodejs.org, then start Daily Screens again.',
        ),
  );

  // 2. Claude Code installed and signed in
  const [version, auth] = await Promise.all([d.claudeVersion(), d.authStatus()]);
  if (!version || auth.missing) {
    checks.push(
      mk(
        'claude-installed',
        'Claude Code',
        'fail',
        'Claude Code is not installed on this computer.',
        'Install it from claude.com/claude-code, then start Daily Screens again.',
      ),
    );
    checks.push(
      mk(
        'claude-signed-in',
        'Claude sign-in',
        'fail',
        'Not checked, because Claude Code is not installed.',
        'Install Claude Code first.',
      ),
    );
  } else {
    checks.push(mk('claude-installed', 'Claude Code', 'ok', `Installed (${version}).`));
    checks.push(
      auth.loggedIn
        ? mk('claude-signed-in', 'Claude sign-in', 'ok', 'Signed in.')
        : mk(
            'claude-signed-in',
            'Claude sign-in',
            'fail',
            'Claude Code is installed but not signed in.',
            'Click Sign in. Your browser opens; approve it there. You never type a password into Daily Screens.',
            { action: 'sign-in' },
          ),
    );
  }

  // 3. Chrome
  checks.push(
    d.chromeInstalled()
      ? mk('chrome', 'Google Chrome', 'ok', 'Found.')
      : mk(
          'chrome',
          'Google Chrome',
          'fail',
          'Google Chrome was not found. Robot Chrome (the separate window that reads and fills Ashby) needs it.',
          'Install Chrome from google.com/chrome, then check again.',
        ),
  );

  // 4. Connectors. Only worth checking if Claude is signed in (the list comes from Claude Code).
  const connectorsCheckable = !!version && !auth.missing && auth.loggedIn;
  let list = [];
  if (connectorsCheckable) list = await d.connectorList();
  const checkedOk = connectorsCheckable && list.length > 0;
  const connectorCheck = (id, title, re, why, prefixKey, preferOfficial) => {
    if (!connectorsCheckable)
      return mk(
        id,
        title,
        'warn',
        'Not checked yet, because Claude Code is not signed in.',
        'Sign in to Claude Code first.',
      );
    if (!checkedOk)
      return mk(
        id,
        title,
        'warn',
        `Could not read your connectors from Claude Code, so ${title} could not be confirmed.`,
        'Click Check again. If it keeps happening, open Terminal and run: claude mcp list',
      );
    const c = pickConnector(list, re, preferOfficial);
    if (!c)
      return mk(
        id,
        title,
        'warn',
        `${title} is not in your Claude account. ${why}`,
        CONNECTOR_STEPS(title),
        { state: 'missing' },
      );
    if (c.needsAuth)
      return mk(
        id,
        title,
        'warn',
        `${title} is added but not signed in. ${why}`,
        CONNECTOR_STEPS(c.name.replace(/^claude\.ai /, '')),
        { state: 'needs-auth', name: c.name },
      );
    if (!c.connected)
      return mk(
        id,
        title,
        'warn',
        `${title} is added but is not responding.`,
        'Click Check again in a minute. If it stays this way, disconnect and reconnect it in claude.ai, Settings, Connectors.',
        { state: 'error', name: c.name },
      );
    const saved = config[prefixKey];
    return mk(id, title, 'ok', `Connected as ${c.name}. Tool prefix: ${c.prefix}.`, '', {
      state: 'connected',
      name: c.name,
      prefix: c.prefix,
      saved,
      prefixMismatch: !!saved && saved !== c.prefix,
    });
  };
  const ashby = connectorCheck(
    'ashby-connector',
    'Ashby connector',
    /ashby.*official|^claude\.ai ashby/i,
    "It is how write-ups are saved to Carrara's own Ashby. Skip it if you are not at Carrara.",
    'connectorPrefix',
    true,
  );
  const granola = connectorCheck(
    'granola-connector',
    'Granola connector',
    /granola/i,
    'It is how the app fetches a call transcript. Without it you can still paste the transcript in by hand.',
    'noteTakerPrefix',
    false,
  );
  checks.push(ashby, granola);

  // 5. Per-client Robot Chrome (local port only, never Ashby itself)
  const mine = machineOnly
    ? []
    : clients.filter(c => !c.sample && c.key !== 'carrara' && c.ats !== 'other');
  if (!machineOnly && !mine.length)
    checks.push(
      mk(
        'clients',
        'Clients',
        'warn',
        'No client has been added yet.',
        'Add your first client in the Get started steps.',
      ),
    );
  for (const c of mine) {
    try {
      const s = await d.windowStatus(c);
      if (!s.open)
        checks.push(
          s.hasProfile
            ? mk(
                `window-${c.key}`,
                `${c.name}: Ashby window`,
                'warn',
                'Robot Chrome is closed. It opens by itself when you pull screens.',
                '',
                { client: c.key },
              )
            : mk(
                `window-${c.key}`,
                `${c.name}: Ashby window`,
                'fail',
                `${c.name}'s Ashby has never been connected on this computer.`,
                `Open Settings, click ${c.name}, then click Connect Ashby and sign in to ${c.name}'s Ashby in the window that opens.`,
                { client: c.key, action: 'connect' },
              ),
        );
      else if (s.signedIn === false)
        checks.push(
          mk(
            `window-${c.key}`,
            `${c.name}: Ashby sign-in`,
            'fail',
            `Robot Chrome is open but is on ${c.name}'s Ashby sign-in page.`,
            `Sign in to Ashby in the Robot Chrome window. You type your own password there.`,
            { client: c.key, action: 'connect' },
          ),
        );
      else
        checks.push(
          mk(
            `window-${c.key}`,
            `${c.name}: Ashby`,
            'ok',
            s.signedIn ? 'Robot Chrome is open and signed in.' : 'Robot Chrome is open.',
            ' ',
            { client: c.key },
          ),
        );
    } catch (e) {
      checks.push(
        mk(
          `window-${c.key}`,
          `${c.name}: Ashby window`,
          'warn',
          'Could not check the window.',
          'Open Settings and click Connect Ashby.',
          { client: c.key },
        ),
      );
    }
  }

  // 6. data/ writable
  checks.push(
    (await d.dataWritable())
      ? mk('data', 'Saving your work', 'ok', 'The data folder can be written to.')
      : mk(
          'data',
          'Saving your work',
          'fail',
          'Daily Screens cannot write to its data folder, so nothing you add would be saved.',
          'Make sure the Daily Screens folder is somewhere you own (not inside a read-only or synced-and-locked location), then start it again.',
        ),
  );

  const fails = checks.filter(c => c.status === 'fail').length,
    warns = checks.filter(c => c.status === 'warn').length;
  return {
    checks,
    ok: fails === 0,
    fails,
    warns,
    summary: fails
      ? `${fails} thing${fails > 1 ? 's' : ''} to fix before this works.`
      : warns
        ? `Ready, with ${warns} optional thing${warns > 1 ? 's' : ''} still to connect.`
        : 'Everything is set up.',
    connectors: {
      ashby: {
        state: ashby.state || 'unknown',
        prefix: ashby.prefix || '',
        name: ashby.name || '',
      },
      granola: {
        state: granola.state || 'unknown',
        prefix: granola.prefix || '',
        name: granola.name || '',
      },
    },
  };
}

/* When a connector is connected under a name different from the one saved, save the real one. Returns what changed. */
export async function syncConnectorPrefixes(report) {
  const changed = {};
  const a = report.checks.find(c => c.id === 'ashby-connector'),
    g = report.checks.find(c => c.id === 'granola-connector');
  await mutate('config.local.json', c => {
    if (a?.state === 'connected' && a.prefixMismatch) {
      c.connectorPrefix = a.prefix;
      changed.connectorPrefix = a.prefix;
    }
    if (g?.state === 'connected' && g.prefixMismatch) {
      c.noteTakerPrefix = g.prefix;
      changed.noteTakerPrefix = g.prefix;
    }
  });
  return changed;
}
