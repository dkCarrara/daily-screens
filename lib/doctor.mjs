/* The doctor: one plain-words check of everything a new user needs. Each check says what it found
   and exactly how to fix it. Nothing here touches a client's Ashby: Robot Chrome is only asked
   "are you running?" on its own local port. Every dependency can be swapped, so the clean-install
   harness and the tests can run it against pretend answers. */
import { writeFile, rm, mkdir } from 'node:fs/promises';
import { authStatus, connectorList, claudeVersion } from './claude.mjs';
import { chromeInstalled, clientWindow } from './client-window.mjs';
import { readJSON, getConfig, DATA, mutate } from './store.mjs';

const CONNECTOR_STEPS = name =>
  `In your browser open claude.ai, go to Settings, then Connectors. Find ${name}, click Connect, and click Allow when it asks. Then come back here and click Check again.`;

async function dataWritable() {
  try {
    await mkdir(DATA, { recursive: true });
    const f = DATA + `.doctor-${process.pid}.tmp`;
    await writeFile(f, 'ok');
    await rm(f, { force: true });
    return true;
  } catch {
    return false;
  }
}

const defaultDeps = {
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

const plural = (n, word) => `${n} ${word}${n > 1 ? 's' : ''}`;

export async function runDoctor(overrides = {}, { machineOnly = false } = {}) {
  const d = { ...defaultDeps, ...overrides };
  const checks = [];
  /* check(id, title)(status, detail, fix, extra) adds one row and returns it. */
  const check =
    (id, title) =>
    (status, detail, fix = '', extra = {}) => {
      const row = { id, title, status, detail, fix, ...extra };
      checks.push(row);
      return row;
    };
  const config = await d.getConfig().catch(() => ({}));
  const clients = await d.readJSON('clients.json', []).catch(() => []);

  const node = d.nodeVersion(),
    nodeRow = check('node', 'Node.js');
  if (Number(String(node).replace(/^v/, '').split('.')[0]) >= 20) nodeRow('ok', `Version ${node}.`);
  else
    nodeRow(
      'fail',
      `This is ${node}. Daily Screens needs version 20 or newer.`,
      'Install the current LTS from nodejs.org, then start Daily Screens again.',
    );

  const [version, auth] = await Promise.all([d.claudeVersion(), d.authStatus()]);
  const installed = !!version && !auth.missing,
    claudeRow = check('claude-installed', 'Claude Code'),
    signInRow = check('claude-signed-in', 'Claude sign-in');
  if (installed) claudeRow('ok', `Installed (${version}).`);
  else
    claudeRow(
      'fail',
      'Claude Code is not installed on this computer.',
      'Install it from claude.com/claude-code, then start Daily Screens again.',
    );
  if (!installed)
    signInRow(
      'fail',
      'Not checked, because Claude Code is not installed.',
      'Install Claude Code first.',
    );
  else if (auth.loggedIn) signInRow('ok', 'Signed in.');
  else
    signInRow(
      'fail',
      'Claude Code is installed but not signed in.',
      'Click Sign in. Your browser opens; approve it there. You never type a password into Daily Screens.',
      { action: 'sign-in' },
    );

  const chromeRow = check('chrome', 'Google Chrome');
  if (d.chromeInstalled()) chromeRow('ok', 'Found.');
  else
    chromeRow(
      'fail',
      'Google Chrome was not found. Robot Chrome (the separate window that reads and fills Ashby) needs it.',
      'Install Chrome from google.com/chrome, then check again.',
    );

  // Connectors: only worth checking if Claude is signed in (the list comes from Claude Code).
  const checkable = installed && auth.loggedIn;
  const list = checkable ? await d.connectorList() : [];
  const connectorCheck = (id, title, re, why, prefixKey, preferOfficial) => {
    const row = check(id, title);
    if (!checkable)
      return row(
        'warn',
        'Not checked yet, because Claude Code is not signed in.',
        'Sign in to Claude Code first.',
      );
    if (!list.length)
      return row(
        'warn',
        `Could not read your connectors from Claude Code, so ${title} could not be confirmed.`,
        'Click Check again. If it keeps happening, open Terminal and run: claude mcp list',
      );
    const c = pickConnector(list, re, preferOfficial);
    if (!c)
      return row('warn', `${title} is not in your Claude account. ${why}`, CONNECTOR_STEPS(title), {
        state: 'missing',
      });
    if (c.needsAuth)
      return row(
        'warn',
        `${title} is added but not signed in. ${why}`,
        CONNECTOR_STEPS(c.name.replace(/^claude\.ai /, '')),
        { state: 'needs-auth', name: c.name },
      );
    if (!c.connected)
      return row(
        'warn',
        `${title} is added but is not responding.`,
        'Click Check again in a minute. If it stays this way, disconnect and reconnect it in claude.ai, Settings, Connectors.',
        { state: 'error', name: c.name },
      );
    const saved = config[prefixKey];
    return row('ok', `Connected as ${c.name}. Tool prefix: ${c.prefix}.`, '', {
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
  );

  // Each client's Robot Chrome (its local port only, never Ashby itself)
  const mine = machineOnly
    ? []
    : clients.filter(c => !c.sample && c.key !== 'carrara' && c.ats !== 'other');
  if (!machineOnly && !mine.length)
    check('clients', 'Clients')(
      'warn',
      'No client has been added yet.',
      'Add your first client in the Get started steps.',
    );
  for (const c of mine) {
    const id = `window-${c.key}`,
      win = check(id, `${c.name}: Ashby window`),
      client = { client: c.key },
      connect = { client: c.key, action: 'connect' };
    const s = await d.windowStatus(c).catch(() => null);
    if (!s)
      win('warn', 'Could not check the window.', 'Open Settings and click Connect Ashby.', client);
    else if (!s.open && s.hasProfile)
      win('warn', 'Robot Chrome is closed. It opens by itself when you pull screens.', '', client);
    else if (!s.open)
      win(
        'fail',
        `${c.name}'s Ashby has never been connected on this computer.`,
        `Open Settings, click ${c.name}, then click Connect Ashby and sign in to ${c.name}'s Ashby in the window that opens.`,
        connect,
      );
    else if (s.signedIn === false)
      check(id, `${c.name}: Ashby sign-in`)(
        'fail',
        `Robot Chrome is open but is on ${c.name}'s Ashby sign-in page.`,
        `Sign in to Ashby in the Robot Chrome window. You type your own password there.`,
        connect,
      );
    else
      check(id, `${c.name}: Ashby`)(
        'ok',
        s.signedIn ? 'Robot Chrome is open and signed in.' : 'Robot Chrome is open.',
        ' ',
        client,
      );
  }

  const dataRow = check('data', 'Saving your work');
  if (await d.dataWritable()) dataRow('ok', 'The data folder can be written to.');
  else
    dataRow(
      'fail',
      'Daily Screens cannot write to its data folder, so nothing you add would be saved.',
      'Make sure the Daily Screens folder is somewhere you own (not inside a read-only or synced-and-locked location), then start it again.',
    );

  const fails = checks.filter(c => c.status === 'fail').length,
    warns = checks.filter(c => c.status === 'warn').length;
  const summaryOf = c => ({
    state: c.state || 'unknown',
    prefix: c.prefix || '',
    name: c.name || '',
  });
  return {
    checks,
    ok: fails === 0,
    fails,
    warns,
    summary: fails
      ? `${plural(fails, 'thing')} to fix before this works.`
      : warns
        ? `Ready, with ${plural(warns, 'optional thing')} still to connect.`
        : 'Everything is set up.',
    connectors: { ashby: summaryOf(ashby), granola: summaryOf(granola) },
  };
}

/* When a connector is connected under a name different from the one saved, save the real one.
   Returns what changed. */
export async function syncConnectorPrefixes(report) {
  const changed = {};
  for (const [id, key] of [
    ['ashby-connector', 'connectorPrefix'],
    ['granola-connector', 'noteTakerPrefix'],
  ]) {
    const c = report.checks.find(c => c.id === id);
    if (c?.state === 'connected' && c.prefixMismatch) changed[key] = c.prefix;
  }
  await mutate('config.local.json', c => Object.assign(c, changed));
  return changed;
}
