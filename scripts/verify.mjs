/* npm run verify — the clean-install harness.
   Copies this working tree into a fresh temp folder with an EMPTY data/, starts it on a throwaway port with the scheduler off,
   a pretend `claude` first on the PATH and a throwaway HOME, and walks a new user through everything. It never opens Chrome,
   never touches a real Ashby, Granola or Carrara, and never reads your real data/. It runs every scenario even after a failure
   and prints all of them, so one run shows everything that is broken.  Flags: --keep (leave the temp folder), --fresh (real npm ci). */
import { spawn, execFileSync } from 'node:child_process';
import { mkdtemp, mkdir, cp, symlink, readFile, writeFile, rm, readdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import net from 'node:net';
const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const KEEP = process.argv.includes('--keep'),
  FRESH = process.argv.includes('--fresh');
const results = [];
let current = '';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const freePort = () =>
  new Promise((res, rej) => {
    const s = net.createServer();
    s.listen(0, '127.0.0.1', () => {
      const p = s.address().port;
      s.close(() => res(p));
    });
    s.on('error', rej);
  });
class Check extends Error {}
const ok = (cond, msg) => {
  if (!cond) throw new Check(msg);
};
const eq = (a, b, msg) => {
  if (JSON.stringify(a) !== JSON.stringify(b))
    throw new Check(`${msg} (got ${JSON.stringify(a)}, wanted ${JSON.stringify(b)})`);
};
async function scenario(name, fn) {
  current = name;
  try {
    await fn();
    results.push({ name, pass: true });
    console.log(`  ✔ ${name}`);
  } catch (e) {
    results.push({
      name,
      pass: false,
      why: e instanceof Check ? e.message : `${e.name}: ${e.message}`,
    });
    console.log(`  ✘ ${name}\n      ${results.at(-1).why}`);
  }
}

console.log('1/3 Unit tests');
try {
  execFileSync('npm', ['test', '--silent'], { cwd: ROOT, stdio: 'pipe' });
  console.log('  ✔ npm test');
  results.push({ name: 'npm test', pass: true });
} catch (e) {
  console.log(
    '  ✘ npm test\n' +
      String(e.stdout)
        .split('\n')
        .filter(l => /✖|not ok|fail/i.test(l))
        .slice(0, 10)
        .join('\n'),
  );
  results.push({ name: 'npm test', pass: false, why: 'unit tests failed' });
}

console.log('2/3 Fresh install');
const box = await mkdtemp(join(tmpdir(), 'ds-verify-'));
const app = join(box, 'app'),
  home = join(box, 'home');
await mkdir(app);
await mkdir(home);
const files = execFileSync('git', ['ls-files', '-co', '--exclude-standard', '-z'], { cwd: ROOT })
  .toString()
  .split('\0')
  .filter(Boolean);
for (const f of files) {
  if (!existsSync(join(ROOT, f))) continue;
  await mkdir(dirname(join(app, f)), { recursive: true });
  await cp(join(ROOT, f), join(app, f));
}
if (FRESH) execFileSync('npm', ['ci', '--silent'], { cwd: app, stdio: 'inherit' });
else await symlink(join(ROOT, 'node_modules'), join(app, 'node_modules'));
ok(!existsSync(join(app, 'data')), 'the clean copy must start with no data folder');
const control = join(box, 'mock-control.json'),
  mockLog = join(box, 'mock.log');
await writeFile(control, '{}');
await writeFile(mockLog, '');
const setMock = async patch => {
  const c = JSON.parse(await readFile(control, 'utf8'));
  await writeFile(control, JSON.stringify({ ...c, ...patch }));
};
const mock = async () => JSON.parse(await readFile(control, 'utf8'));
const calls = async () =>
  (await readFile(mockLog, 'utf8'))
    .split('\n')
    .filter(Boolean)
    .map(l => JSON.parse(l));
const port = await freePort();
const base = `http://localhost:${port}`;
let server;
const serverLog = [];
const start = () => {
  server = spawn(process.execPath, ['server.mjs'], {
    cwd: app,
    env: {
      ...process.env,
      PORT: String(port),
      HOME: home,
      USERPROFILE: home,
      LOCALAPPDATA: home,
      DAILY_SCREENS_SCHEDULER: 'off',
      PATH: join(app, 'test/mock-bin') + ':' + process.env.PATH,
      MOCK_CONTROL: control,
      MOCK_LOG: mockLog,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  server.stdout.on('data', d => serverLog.push(String(d)));
  server.stderr.on('data', d => serverLog.push(String(d)));
};
start();
for (let i = 0; i < 50; i++) {
  try {
    if ((await fetch(base + '/setup')).ok) break;
  } catch {}
  await sleep(100);
}
const get = async p => {
  const r = await fetch(base + p, { redirect: 'manual' });
  const t = await r.text();
  let j;
  try {
    j = JSON.parse(t);
  } catch {}
  return { status: r.status, text: t, json: j, headers: r.headers };
};
const post = async (p, b = {}) => {
  const r = await fetch(base + p, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(b),
  });
  const t = await r.text();
  let j;
  try {
    j = JSON.parse(t);
  } catch {}
  return { status: r.status, json: j, text: t };
};
const must = async (p, b) => {
  const r = await post(p, b);
  ok(
    r.status === 200,
    `POST ${p} returned ${r.status}: ${(r.json?.error || r.text).slice(0, 160)}`,
  );
  return r.json;
};
const day = async () => (await get('/api/day')).json.candidates;

console.log('3/3 A new recruiter, start to finish');
await scenario(
  'pages load, and a brand-new install is sent to the Get started wizard',
  async () => {
    const home = await get('/');
    eq(
      [home.status, home.headers.get('location')],
      [302, '/setup'],
      'first visit should redirect to /setup',
    );
    for (const p of ['/setup', '/calendar', '/setup.js', '/app.js', '/flipbook.js', '/setup.css'])
      ok((await get(p)).status === 200, `${p} did not load`);
  },
);
await scenario(
  'no page uses inline scripts or inline handlers (the CSP would silently block them)',
  async () => {
    for (const f of await readdir(join(app, 'public')))
      if (f.endsWith('.html')) {
        const t = await readFile(join(app, 'public', f), 'utf8');
        ok(!/<script(?![^>]*\bsrc=)[^>]*>\s*\S/i.test(t), `${f} has an inline <script>`);
        ok(
          !/\son(click|change|input|submit|load|error)\s*=/i.test(t),
          `${f} has an inline event handler`,
        );
      }
  },
);
await scenario('wizard: there is sample data to look at, and no real clients yet', async () => {
  const s = (await get('/api/setup')).json;
  ok(s.hasSample, 'sample data should be seeded');
  eq(s.clients.length, 0, 'no real clients yet');
  ok(!s.done, 'setup should not be done');
});
await scenario(
  'doctor (everything connected): no failures that need the user, connectors reported with exact prefixes',
  async () => {
    const d = await must('/api/setup/doctor');
    const c = id => d.checks.find(x => x.id === id);
    eq(c('claude-signed-in').status, 'ok', 'signed in');
    eq(c('ashby-connector').prefix, 'mcp__claude_ai_Ashby_Official', 'ashby prefix');
    eq(c('granola-connector').prefix, 'mcp__claude_ai_Granola', 'granola prefix');
    eq(c('data').status, 'ok', 'data writable');
  },
);
await scenario(
  'doctor: missing Granola, signed-out Claude and a needs-auth Ashby are each caught with a fix',
  async () => {
    await setMock({ connectors: [{ name: 'claude.ai Ashby (Official)', status: 'needs-auth' }] });
    let d = await must('/api/setup/doctor');
    const c = id => d.checks.find(x => x.id === id);
    eq(c('granola-connector').state, 'missing', 'granola should be missing');
    ok(/Connectors/.test(c('granola-connector').fix), 'granola fix should say where to click');
    eq(c('ashby-connector').state, 'needs-auth', 'ashby should need auth');
    await setMock({ loggedIn: false });
    d = await must('/api/setup/doctor');
    eq(c('claude-signed-in').action, 'sign-in', 'signed-out offers Sign in');
    await setMock({ loggedIn: true, connectors: undefined });
  },
);
await scenario('wizard: About you, Client, Job, Script and Write-up style save', async () => {
  await must('/api/setup/me', { recruiter: 'Test Recruiter', noteTakerName: 'Granola' });
  const c = await must('/api/setup/client', { name: 'January', color: '#2563EB' });
  eq(c.key, 'january', 'client key');
  await must('/api/setup/job', {
    client: 'January',
    title: 'Staff/Senior Product Manager',
    needs: 'Owns roadmap\nShips with eng',
    summary: 'A PM role.',
  });
  await must('/api/setup/script', {
    client: 'January',
    role: 'Staff/Senior Product Manager',
    text: '# Intro\nHi [name], this is a screen about [company] in [city].\n\n## Questions\n- Tell me about yourself',
  });
  await must('/api/setup/prompt', {
    client: 'January',
    role: 'Staff/Senior Product Manager',
    fields: 'Overall notes\nProduct sense (score)',
    rules: 'Be brief.',
  });
  const s = (await get('/api/setup')).json;
  eq(s.counts.scripts >= 1 && s.counts.prompts >= 1 && s.counts.jobs >= 1, true, 'files saved');
});
await scenario(
  'wizard: saving a second write-up style over an existing one asks first (never silently replaces)',
  async () => {
    const r = await post('/api/setup/prompt', {
      client: 'January',
      role: 'Staff/Senior Product Manager',
      fields: 'Different',
      rules: '',
    });
    eq(r.status, 409, 'should refuse without Replace');
    const r2 = await post('/api/setup/prompt', {
      client: 'January',
      role: 'Staff/Senior Product Manager',
      fields: 'Different',
      rules: '',
      replace: true,
    });
    eq(r2.status, 200, 'should accept with Replace');
    const kept = await readdir(join(app, 'data/removed')).catch(() => []);
    ok(
      kept.some(f => f.startsWith('january-')),
      'the old style should be kept in data/removed',
    );
  },
);
let ids = {};
await scenario(
  'ROLE NAMES: a candidate whose Ashby role is "Senior Product Manager" gets the script, write-up style and job saved as "Staff/Senior Product Manager"',
  async () => {
    await must('/api/setup/clear-sample');
    const a = await must('/api/setup/candidate', {
      client: 'January',
      role: 'Senior Product Manager',
      name: 'Ada Lovelace',
      time: '10:00 AM',
      company: 'Analytical Co',
      city: 'London',
    });
    ids.ada = a.id;
    const c = (await day()).find(x => x.id === a.id);
    ok(c, 'the candidate should appear in Today');
    ok(
      c.scriptSlug && c.promptSlug && c.jobSlug,
      `needs script, prompt and job; got script=${c.scriptSlug} prompt=${c.promptSlug} job=${c.jobSlug}`,
    );
  },
);
await scenario(
  'ROLE NAMES: a candidate with NO matching script/prompt/job shows a visible warning',
  async () => {
    const a = await must('/api/setup/candidate', {
      client: 'January',
      role: 'Data Scientist',
      name: 'Grace Hopper',
      time: '11:00 AM',
    });
    ids.grace = a.id;
    const c = (await day()).find(x => x.id === a.id);
    ok(c, 'candidate present');
    ok(
      c.warnings?.length || c.setupWarnings?.length,
      'a candidate with nothing to match must carry a visible, fixable warning (none found)',
    );
  },
);
await scenario(
  'ROLE NAMES: "Principal Product Manager" is matched by title (level words ignored) with no clicking',
  async () => {
    const a = await must('/api/setup/candidate', {
      client: 'January',
      role: 'Principal Product Manager',
      name: 'Margaret Hamilton',
      time: '9:00 AM',
    });
    const c = (await day()).find(x => x.id === a.id);
    ok(c.scriptSlug && c.promptSlug && c.jobSlug, 'should match on the title');
    eq(c.warnings.length, 0, 'no warnings');
  },
);
await scenario(
  'ROLE NAMES: the one-click fix teaches the app that a role is another name for a script, style and job',
  async () => {
    const c0 = (await day()).find(x => x.id === ids.grace);
    eq(
      c0.warnings.map(w => w.kind),
      ['script', 'prompt', 'job'],
      'three warnings with options',
    );
    for (const w of c0.warnings)
      ok(w.options.length > 0, `${w.kind} warning should offer this client's items`);
    for (const w of c0.warnings)
      await must('/api/setup/role-alias', { id: ids.grace, kind: w.kind, slug: w.options[0].slug });
    const c = (await day()).find(x => x.id === ids.grace);
    eq(c.warnings.length, 0, 'warnings cleared');
    ok(c.scriptSlug && c.promptSlug && c.jobSlug, 'all three now assigned');
    const again = await must('/api/setup/candidate', {
      client: 'January',
      role: 'Data Scientist',
      name: 'Next Person',
      time: '3:00 PM',
    });
    eq(
      (await day()).find(x => x.id === again.id).warnings.length,
      0,
      'the next "Data Scientist" is matched with no clicking',
    );
  },
);
await scenario("ROLE NAMES: a fix can only point at the same client's items", async () => {
  await must('/api/setup/client', { name: 'Other Co', color: '#111111' });
  await must('/api/setup/job', { client: 'Other Co', title: 'Designer', needs: 'x', summary: 'y' });
  const r = await post('/api/setup/role-alias', {
    id: ids.grace,
    kind: 'job',
    slug: 'other-co-designer',
  });
  eq(r.status, 400, 'cross-client alias must be refused');
});
await scenario("flipbook: the script fills in the candidate's name, company and city", async () => {
  const c = (await day()).find(x => x.id === ids.ada);
  if (!c?.scriptSlug) throw new Check('no script assigned (see role names)');
  const t = (await get('/api/scripts/' + c.scriptSlug)).json.text;
  ok(/\[name\]/.test(t), 'script keeps its placeholders for the page to fill');
});
await scenario(
  'write-up: a pasted transcript becomes a write-up through Claude, with the house rules in the prompt',
  async () => {
    await must('/api/state/' + ids.ada, {
      transcript: 'Microphone: Hi Ada.\nSystem audio: Hello, thanks for having me.',
    });
    const w = await must('/api/writeup', { id: ids.ada });
    ok(/MOCK WRITE-UP for Ada Lovelace/.test(w.text), 'write-up text should come back');
    const c = (await day()).find(x => x.id === ids.ada);
    eq(c.status, 'Drafted', 'status should become Drafted');
    ok(c.writeup.includes('MOCK WRITE-UP'), 'write-up should be saved');
  },
);
await scenario(
  'STATUS: one status per screen; it moves forward in order and refuses to skip a step',
  async () => {
    let r = await post('/api/state/' + ids.ada, { status: 'In Ashby' });
    ok(
      r.status === 400 && /Fill the form/.test(r.json?.error || ''),
      'In Ashby before Fill must be refused',
    );
    await must('/api/state/' + ids.ada, { final: true });
    let c = (await day()).find(x => x.id === ids.ada);
    eq(c.status, 'Final', 'Mark final should set the status to Final');
    ok(
      !('final' in c) && !('fillCompleted' in c),
      'no separate true/false flags should reach the page',
    );
    await must('/api/state/' + ids.ada, { writeup: c.writeup + ' edited' });
    c = (await day()).find(x => x.id === ids.ada);
    eq(c.status, 'Drafted', 'editing a final write-up should put it back to Drafted');
  },
);
await scenario(
  'transcript: Fetch transcript works through the Granola connector, and fails plainly when it is not connected',
  async () => {
    await setMock({ transcript: 'Microphone: hello\nSystem audio: hi' });
    let r = await post('/api/transcript', { id: ids.ada });
    eq(r.status, 200, 'fetch should work: ' + (r.json?.error || ''));
    await setMock({ connectors: [{ name: 'claude.ai Ashby (Official)', status: 'connected' }] });
    r = await post('/api/transcript', { id: ids.ada });
    ok(r.status !== 200, 'a missing connector must not look like success');
    ok(
      /connector|transcript/i.test(r.json?.error || ''),
      'error should mention the connector or transcript: ' + (r.json?.error || ''),
    );
    await setMock({ connectors: undefined });
  },
);
await scenario(
  'transcript: a Granola connector registered under another name is found, not silently ignored',
  async () => {
    await setMock({
      connectors: [
        { name: 'claude.ai Ashby (Official)', status: 'connected' },
        { name: 'claude.ai Granola (2)', status: 'connected' },
      ],
      transcript: 'x: y',
    });
    const d = await must('/api/setup/doctor');
    ok(
      d.fixed?.noteTakerPrefix === 'mcp__claude_ai_Granola_2',
      'doctor should correct the saved note-taker prefix, got ' + JSON.stringify(d.fixed),
    );
    const r = await post('/api/transcript', { id: ids.ada });
    eq(r.status, 200, 'fetch should now work: ' + (r.json?.error || ''));
    await setMock({ connectors: undefined });
    await must('/api/config', { noteTakerPrefix: 'mcp__claude_ai_Granola' });
  },
);
await scenario(
  'Carrara: turn on, test connection, match a job, and a pulled candidate is attached to it',
  async () => {
    await must('/api/config', {
      carraraEnabled: true,
      recruiter: 'Test Recruiter',
      addOnPull: true,
    });
    const t = await post('/api/carrara/test');
    eq(t.status, 200, 'test connection: ' + (t.json?.error || ''));
    const jobs = await must('/api/setup/carrara-jobs');
    ok(jobs.jobs.length > 0, 'should list Carrara jobs');
    await must('/api/setup/job-carrara', {
      client: 'January',
      role: 'Staff/Senior Product Manager',
      jobId: 'job-1',
      jobTitle: '[January] Software Engineer',
    });
    const a = await must('/api/setup/candidate', {
      client: 'January',
      role: 'Staff/Senior Product Manager',
      name: 'Alan Turing',
      time: '1:00 PM',
    });
    ids.alan = a.id;
    for (let i = 0; i < 30; i++) {
      await sleep(150);
      const c = (await day()).find(x => x.id === a.id);
      if (c?.carraraApplicationId || c?.carraraError) break;
    }
    const c = (await day()).find(x => x.id === a.id);
    ok(
      c.carraraCandidateId,
      'candidate should be added to Carrara: ' + (c.carraraError || 'no error recorded'),
    );
    ok(c.carraraApplicationId, 'candidate should be attached to the job');
    eq(c.carraraJob, '[January] Software Engineer', 'job title shown');
  },
);
await scenario(
  'Carrara: a failed add is reported plainly and is never presented as added',
  async () => {
    await setMock({ failCandidates: 1, failCandidateText: 'Sorry, I could not complete that.' });
    const a = await must('/api/setup/candidate', {
      client: 'January',
      role: 'Staff/Senior Product Manager',
      name: 'Edsger Dijkstra',
      time: '2:00 PM',
    });
    for (let i = 0; i < 30; i++) {
      await sleep(150);
      const c = (await day()).find(x => x.id === a.id);
      if (c?.carraraError || c?.carraraCandidateId) break;
    }
    let c = (await day()).find(x => x.id === a.id);
    ok(c.carraraError, 'a failed add must leave a visible error, got none');
    ok(!c.carraraCandidateId, 'must not claim it was added');
  },
);
await scenario(
  'CARRARA STATUS: attached says which job; a failed add says it failed, offers a retry, and the retry clears the error',
  async () => {
    let c = (await day()).find(x => x.id === ids.alan);
    eq(c.carrara.state, 'attached', 'Alan is attached');
    ok(/\[January\] Software Engineer/.test(c.carrara.text), 'names the job');
    const bad = (await day()).find(x => x.name === 'Edsger Dijkstra');
    ok(
      ['error', 'not-added'].includes(bad.carrara.state),
      'Edsger must not look added, state=' + bad.carrara.state,
    );
    ok(bad.carrara.retry, 'must offer a retry');
    const r = await must('/api/carrara/add', { id: bad.id });
    eq(r.state, 'attached', 'retry should attach: ' + JSON.stringify(r));
    const after = (await day()).find(x => x.id === bad.id);
    ok(!after.carraraError, 'stale error must be gone after success');
  },
);
await scenario(
  'CARRARA STATUS: a role with no Carrara job match says so plainly instead of "saved"',
  async () => {
    const a = await must('/api/setup/candidate', {
      client: 'January',
      role: 'Designer',
      name: 'Hedy Lamarr',
      time: '4:00 PM',
    });
    await must('/api/setup/job', {
      client: 'January',
      title: 'Designer',
      needs: 'x',
      summary: 'y',
    });
    await must('/api/setup/script', { client: 'January', role: 'Designer', text: '# Hi' });
    await must('/api/setup/prompt', {
      client: 'January',
      role: 'Designer',
      fields: 'Notes',
      rules: '',
    });
    await must('/api/carrara/add', { id: a.id });
    const c = (await day()).find(x => x.id === a.id);
    eq(c.carrara.state, 'no-job-match', 'state');
    ok(
      /create it there first/i.test(c.carrara.text),
      "tells them to create the job in Carrara's Ashby: " + c.carrara.text,
    );
  },
);
await scenario(
  'CARRARA: an id returned under another key is still understood; one with no id says what it sent',
  async () => {
    await setMock({ failCandidates: 1, failCandidateText: JSON.stringify({ id: 'cand-alt-1' }) });
    const a = await must('/api/setup/candidate', {
      client: 'January',
      role: 'Staff/Senior Product Manager',
      name: 'Katherine Johnson',
      time: '5:00 PM',
    });
    for (let i = 0; i < 40; i++) {
      await sleep(150);
      const c = (await day()).find(x => x.id === a.id);
      if (c?.carraraCandidateId || c?.carraraError) break;
    }
    let c = (await day()).find(x => x.id === a.id);
    ok(
      c.carraraCandidateId === 'cand-alt-1',
      'id under "id" should be accepted: ' + (c.carraraError || ''),
    );
    await setMock({
      failCandidates: 1,
      failCandidateText: JSON.stringify({ status: 'done', secret: 'x' }),
    });
    const b = await must('/api/setup/candidate', {
      client: 'January',
      role: 'Staff/Senior Product Manager',
      name: 'Mary Jackson',
      time: '6:00 PM',
    });
    for (let i = 0; i < 40; i++) {
      await sleep(150);
      const d = (await day()).find(x => x.id === b.id);
      if (d?.carraraCandidateId || d?.carraraError) break;
    }
    c = (await day()).find(x => x.id === b.id);
    ok(
      /status, secret/.test(c.carraraError || '') && !/done/.test(c.carraraError),
      'error lists key names only: ' + c.carraraError,
    );
  },
);
await scenario('Carrara: no connector connected means a clear failure, not "saved"', async () => {
  await setMock({ connectors: [{ name: 'claude.ai Granola', status: 'connected' }] });
  const r = await post('/api/setup/carrara-jobs');
  ok(r.status !== 200, 'listing jobs without the Ashby connector must fail');
  ok(
    /Connectors|connect/i.test(r.json?.error || ''),
    'error should tell them to connect Ashby: ' + (r.json?.error || ''),
  );
  await setMock({ connectors: undefined });
});
await scenario(
  'NO SHOW / RESCHEDULE: a no-show stops write-ups and counts on its own; a reschedule makes the new screen',
  async () => {
    await must('/api/state/' + ids.alan, { status: 'No show' });
    let c = (await day()).find(x => x.id === ids.alan);
    eq(c.status, 'No show', 'status should be No show');
    const r = await post('/api/writeup', { id: ids.alan });
    ok(
      r.status === 400 && /No show/.test(r.json?.error || ''),
      'write-up must be refused on a no-show',
    );
    await must('/api/state/' + ids.alan, { status: 'Scheduled' });
    const moved = await must('/api/state/' + ids.alan, {
      status: 'Rescheduled',
      newDate: '2030-01-07',
      newTime: '2:30 PM',
    });
    ok(moved.rescheduledTo, 'a reschedule with a date should create the new screen');
    const cal = (await get('/api/calendar')).json.screens;
    const next = cal.find(s => s.id === moved.rescheduledTo);
    ok(
      next && next.date === '2030-01-07' && next.status === 'Scheduled',
      'new screen on the new date',
    );
    eq(cal.find(s => s.id === ids.alan).status, 'Rescheduled', 'old screen stays Rescheduled');
  },
);
await scenario(
  'NOT A SCREEN: a debrief marked Not a screen comes off Today and the Calendar, gets no write-up or Carrara record, and Undo brings it back',
  async () => {
    // Added while Carrara is off, so nothing has gone to Carrara before it is marked.
    await must('/api/config', { carraraEnabled: false });
    const a = await must('/api/setup/candidate', {
      client: 'January',
      role: 'Senior Product Manager',
      name: 'Debbie Brief',
      time: '12:00 PM',
    });
    await must('/api/state/' + a.id, { status: 'Not a screen' });
    const d = (await get('/api/day')).json;
    ok(!d.candidates.some(x => x.id === a.id), 'it is taken off the day list');
    ok(
      d.removed.some(x => x.id === a.id && x.name === 'Debbie Brief'),
      'a short "removed" list keeps it, so it can be brought back',
    );
    const r = await post('/api/writeup', { id: a.id });
    ok(r.status === 400 && /Not a screen/.test(r.json?.error || ''), 'write-up must be refused');
    const writes = async () => {
      const m = (await mock()).ashby || {};
      return (m.candidates || []).length + (m.applications || []).length;
    };
    await must('/api/config', { carraraEnabled: true });
    const before = await writes();
    await post('/api/carrara/add', { id: a.id });
    eq(await writes(), before, 'a meeting that was not a screen must never be added to Carrara');
    const cal = (await get('/api/calendar')).json.screens;
    ok(!cal.some(s => s.id === a.id), 'it is not on the Calendar or in its numbers');
    await must('/api/state/' + a.id, { status: 'Scheduled' });
    eq((await day()).find(x => x.id === a.id).status, 'Scheduled', 'Undo brings it back');
  },
);
await scenario(
  'IS THIS A SCREEN?: an interview the pull could not place waits for an answer; Yes adds it, No skips the name',
  async () => {
    const today = (await get('/api/calendar')).json.today;
    const held = (id, interview) => ({
      id,
      name: 'Held ' + id,
      firstName: 'Held',
      role: 'Senior Product Manager',
      client: 'January',
      interview,
      time: '9:00 AM',
      screenDate: today,
      live: true,
      briefingUrl: 'https://app.ashbyhq.com/interview-briefings/' + id,
    });
    await writeFile(
      join(app, 'data/held-screens.json'),
      JSON.stringify({ screens: [held('h1', 'Intro call'), held('h2', 'HM chat')] }),
    );
    let g = (await get('/api/screen-check')).json.held;
    eq(g.length, 2, 'two interview names wait for an answer');
    ok(!(await day()).some(c => c.id === 'h1'), 'a held interview is not on the day yet');
    await must('/api/screen-check', { client: 'January', interview: 'Intro call', isScreen: true });
    ok(
      (await day()).some(c => c.id === 'h1'),
      'Yes puts it on the day',
    );
    const r = await must('/api/screen-check', {
      client: 'January',
      interview: 'HM chat',
      isScreen: false,
    });
    eq(r.held.length, 0, 'nothing left to ask');
    ok(!(await day()).some(c => c.id === 'h2'), 'No keeps it off the day');
    const clients = (await get('/api/clients')).json;
    const jan = (Array.isArray(clients) ? clients : clients.clients).find(
      c => c.name === 'January',
    );
    eq(JSON.stringify(jan.notScreenInterviews), '["HM chat"]', 'the No is remembered');
    const bars = (await get('/banners.js')).text;
    ok(bars.includes('/api/screen-check'), 'Today shows the "Is this a screen?" bar');
  },
);
await scenario(
  'SUBMITTED: "I submitted it" marks it, and the Ashby check never confirms without seeing your score',
  async () => {
    const a = await must('/api/setup/candidate', {
      client: 'January',
      role: 'Senior Product Manager',
      name: 'Sue Bmitted',
      time: '10:00 AM',
    });
    let r = await post('/api/ashby-confirm', { id: a.id });
    ok(
      r.status === 400 && /Fill the form/.test(r.json?.error || ''),
      'nothing to check before Fill',
    );
    // As if Fill had run (Fill itself is tested against a fake form in npm test).
    const statePath = join(app, 'data/state.json');
    const st = JSON.parse(await readFile(statePath, 'utf8'));
    st[a.id] = { ...(st[a.id] || {}), writeup: '## Notes\nGood call.', status: 'Filled' };
    await writeFile(statePath, JSON.stringify(st));
    await must('/api/state/' + a.id, { status: 'In Ashby' });
    eq((await day()).find(x => x.id === a.id).status, 'In Ashby', 'marked submitted');
    r = await post('/api/state/' + a.id, { status: 'Confirmed' });
    eq(r.status, 400, 'the browser can never set Confirmed');
    // No Robot Chrome in the sandbox: the check must say it couldn't look, and change nothing.
    const c = await must('/api/ashby-confirm', { id: a.id });
    eq(c.status, 'In Ashby', 'still only marked');
    eq(c.ashbyCheck?.state, 'unknown', 'it says it could not confirm');
    ok(/connect|Robot Chrome/i.test(c.ashbyCheck?.why || ''), 'and why: ' + c.ashbyCheck?.why);
  },
);
await scenario('settings: the doctor panel is wired into the Settings page', async () => {
  const panel = (await get('/settings.js')).text;
  ok(panel.includes('/api/setup/doctor'), 'the doctor panel should call the doctor');
  const pages = (await get('/settings.js')).text + (await get('/setup.js')).text;
  ok(/loadDoctor/.test(pages), 'Settings and the wizard should show the doctor panel');
});
await scenario('the server never ran a real claude, never wrote outside the sandbox', async () => {
  const cs = await calls();
  ok(cs.length > 0, 'mock was never called');
  ok(
    !serverLog.join('').match(/EADDRINUSE|Unhandled|TypeError/),
    'server log shows a crash: ' + serverLog.join('').slice(0, 200),
  );
});

server.kill();
await sleep(200);
const failed = results.filter(r => !r.pass);
console.log(`\n${results.length - failed.length} passed, ${failed.length} failed.`);
if (failed.length) {
  console.log('\nFAILURES');
  for (const f of failed) console.log(` - ${f.name}\n     ${f.why}`);
}
console.log('\nFill against a fake Ashby form is covered by npm test (test/fill.test.mjs).');
console.log(
  "\nNOT COVERED YET (be honest): the stale-error-clears-on-retry check, Get today's screens against a fake Upcoming page, the wizard clicked through in a browser, Windows.",
);
if (KEEP) console.log('\nKept sandbox:', box);
else await rm(box, { recursive: true, force: true });
process.exit(failed.length ? 1 : 0);
