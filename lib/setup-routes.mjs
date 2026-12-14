/* Get-started wizard routes: create the first client, job, script and feedback prompt from plain answers,
   so nobody edits JSON by hand. Everything is written into data/ on this laptop. */
import { readdir, rm, writeFile, mkdir } from 'node:fs/promises';
import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import {
  readJSON,
  readText,
  getCandidate,
  writeText,
  mutate,
  getConfig,
  DATA,
  dateToday,
  jobs as listJobs,
} from './store.mjs';
import { validateAssignment } from './assignments.mjs';
import { previewOpenForm } from './ashby-fill.mjs';
import { runClaude, authStatus, startSignIn, connectorList } from './claude.mjs';
import { chromeInstalled } from './client-window.mjs';
import { addPulledToCarrara, listCarraraJobs } from './carrara-ashby.mjs';
import { autoStatus, validateAuto } from './scheduler.mjs';
import { parseFields, buildInstructions } from './prompt-builder.mjs';
import { runDoctor, syncConnectorPrefixes } from './doctor.mjs';
import { matchesClient } from './role-match.mjs';
const fail = (message, status = 400) => {
  throw Object.assign(new Error(message), { status });
};
const slug = s =>
  String(s || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
const text = (v, label, max = 200) => {
  if (typeof v !== 'string' || !v.trim() || v.length > max) fail(`Enter ${label}.`);
  return v.trim();
};
const hex = v => (/^#[0-9a-f]{6}$/i.test(v || '') ? v : '#2563EB');
function darken(color, amount = 0.45) {
  const n = parseInt(color.slice(1), 16);
  const ch = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map(x => Math.round(x * (1 - amount)));
  return '#' + ch.map(x => x.toString(16).padStart(2, '0')).join('');
}
const yamlStr = v => JSON.stringify(v);

/* Download a client's logo from a public https link into public/brands/. Careful on purpose: https only, public hosts only,
   small images only. Returns the local path, or null if it can't be used (the app then shows the client's first letter). */
const BRANDS = new URL('../public/brands/', import.meta.url);
const privateIp = ip =>
  /^(10\.|127\.|169\.254\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|0\.|::1|fc|fd|fe80)/i.test(ip);
export async function publicHttps(raw) {
  const u = new URL(raw);
  // Only a plain public https address on the normal port: no raw IP addresses, no sign-in details
  // in the link, nothing on this computer or the local network.
  if (u.protocol !== 'https:' || u.port || u.username || u.password) return null;
  const host = u.hostname;
  if (isIP(host.replace(/^\[|\]$/g, '')) || !host.includes('.')) return null;
  if (host === 'localhost' || host.endsWith('.local') || host.endsWith('.internal')) return null;
  const addrs = isIP(host) ? [{ address: host }] : await lookup(host, { all: true });
  if (!addrs.length || addrs.some(a => privateIp(a.address))) return null;
  return u;
}
async function fetchLogo(url) {
  try {
    let u = await publicHttps(url),
      r;
    for (let hop = 0; u && hop <= 3; hop++) {
      r = await fetch(u, {
        redirect: 'manual',
        signal: AbortSignal.timeout(8000),
        headers: { Accept: 'image/*', 'User-Agent': 'daily-screens-local-app' },
      });
      if (r.status >= 300 && r.status < 400 && r.headers.get('location')) {
        u = await publicHttps(new URL(r.headers.get('location'), u).href);
        r = null;
        continue;
      }
      break;
    }
    if (!u || !r || !r.ok) return null;
    const type = (r.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
    const ext = {
      'image/png': 'png',
      'image/jpeg': 'jpg',
      'image/webp': 'webp',
      'image/svg+xml': 'svg',
      'image/gif': 'gif',
    }[type];
    if (!ext) return null;
    const buf = Buffer.from(await r.arrayBuffer());
    if (!buf.length || buf.length > 1500000) return null;
    return { buf, ext, type };
  } catch {
    return null;
  }
}
async function saveLogo(key, url) {
  const f = await fetchLogo(url);
  if (!f) return null;
  try {
    await mkdir(BRANDS, { recursive: true });
    await writeFile(new URL(`${key}.${f.ext}`, BRANDS), f.buf);
    return `/brands/${key}.${f.ext}`;
  } catch {
    return null;
  }
}

const VERSION = JSON.parse(
  (await import('node:fs')).readFileSync(new URL('../package.json', import.meta.url), 'utf8'),
).version;
export async function setupStatus() {
  const [config, clients] = await Promise.all([getConfig(), readJSON('clients.json', [])]);
  const mine = clients.filter(c => !c.sample && c.key !== 'carrara');
  const files = async d =>
    (await readdir(DATA + d).catch(() => [])).filter(f => !f.startsWith('.'));
  const [scripts, prompts, jobs] = await Promise.all([
    files('scripts'),
    files('prompts'),
    files('jobs'),
  ]);
  return {
    done: !!config.setupDone,
    hasSample: clients.some(c => c.sample),
    clients: mine,
    counts: { scripts: scripts.length, prompts: prompts.length, jobs: jobs.length },
    recruiter: config.recruiter || '',
    noteTakerName: config.noteTakerName,
    platform: process.platform,
    version: VERSION,
  };
}

export function createSetupRoutes() {
  return async (method, path, b) => {
    if (path === '/api/autopull') {
      if (method === 'GET') return autoStatus();
      if (method !== 'POST') fail('Method not allowed.', 405);
      let patch;
      try {
        patch = validateAuto(b);
      } catch (e) {
        fail(e.message);
      }
      let after = null;
      if (b.afterCall !== undefined) {
        if (
          !b.afterCall ||
          typeof b.afterCall !== 'object' ||
          ['fetch', 'draft'].some(k => k in b.afterCall && typeof b.afterCall[k] !== 'boolean')
        )
          fail('After-call settings must be on or off.');
        after = {};
        for (const k of ['fetch', 'draft']) if (k in b.afterCall) after[k] = b.afterCall[k];
      }
      await mutate('config.local.json', c => {
        c.autoPull = { ...(c.autoPull || {}), ...patch };
        if (after) c.afterCall = { ...(c.afterCall || {}), ...after };
      });
      return autoStatus();
    }
    if (!path.startsWith('/api/setup')) return undefined;
    if (path === '/api/setup' && method === 'GET') return setupStatus();
    if (method !== 'POST') fail('Method not allowed.', 405);

    if (path === '/api/setup/me') {
      const recruiter = text(b.recruiter, 'your name', 100);
      const noteTakerName = text(b.noteTakerName || 'Granola', 'your note-taker', 100);
      await mutate('config.local.json', c => Object.assign(c, { recruiter, noteTakerName }));
      return { ok: true };
    }

    if (path === '/api/setup/client') {
      const name = text(b.name, 'the client name', 80);
      const key = slug(name);
      if (!key) fail('Use letters or numbers in the client name.');
      const color = hex(b.color);
      const ats = ['ashby', 'greenhouse', 'lever', 'workday', 'other'].includes(b.ats)
        ? b.ats
        : 'ashby';
      const logoPath = b.logoUrl ? await saveLogo(key, String(b.logoUrl)) : null;
      let result;
      await mutate('clients.json', list => {
        const arr = Array.isArray(list) ? list : [];
        if (arr.some(c => c.key === key || c.name.toLowerCase() === name.toLowerCase()))
          fail('You already added that client.');
        const used = new Set(arr.map(c => c.windowPort));
        let port = 9340;
        while (used.has(port)) port++;
        result = {
          key,
          name,
          color,
          logo: '',
          logoFill: false,
          chrome: darken(color),
          windowPort: port,
          ashbyUrl: 'https://app.ashbyhq.com',
          ats,
        };
        if (logoPath) result.logo = logoPath;
        arr.push(result);
        return Object.assign(list, {});
      }).catch(e => {
        throw e;
      });
      return result;
    }

    if (path === '/api/setup/logo-preview') {
      const f = await fetchLogo(String(b.url || ''));
      return f
        ? { ok: true, dataUrl: `data:${f.type};base64,${f.buf.toString('base64')}` }
        : { ok: false };
    }

    if (path === '/api/setup/client-brand') {
      const clients = await readJSON('clients.json', []);
      const c = clients.find(x => x.name === b.client || x.key === b.client);
      if (!c || c.key === 'carrara') fail('Choose a client.');
      const patch = {};
      if (b.color !== undefined) {
        if (!/^#[0-9a-f]{6}$/i.test(b.color)) fail('Use a color like #2563EB.');
        patch.color = b.color;
        patch.chrome = darken(b.color);
      }
      let logoSaved = null;
      if (b.logoUrl) {
        logoSaved = await saveLogo(c.key, String(b.logoUrl));
        if (logoSaved) patch.logo = logoSaved;
      }
      await mutate('clients.json', l => {
        const t = l.find(x => x.key === c.key);
        Object.assign(t, patch);
        return l;
      });
      return {
        ok: true,
        color: patch.color || c.color,
        logo: patch.logo || c.logo || '',
        logoFound: b.logoUrl ? !!logoSaved : undefined,
      };
    }

    if (path === '/api/setup/read-form') {
      const clients = await readJSON('clients.json', []);
      const client = clients.find(c => c.name === b.client || c.key === b.client);
      if (!client || client.key === 'carrara') fail('Choose a client.');
      let form;
      try {
        form = await previewOpenForm(client);
      } catch (e) {
        fail(
          `${client.name}'s Ashby isn't connected yet. Click Connect Ashby on this client's page first.`,
        );
      }
      if (!form)
        fail(
          "No open feedback form found. In the Robot Chrome window, open this job's feedback form (Add Feedback or Edit), then try again.",
        );
      const titles = form.fields.map(f => String(f.label || '').trim()).filter(Boolean);
      if (!titles.length)
        fail('Found the form but could not read its questions. Paste them instead.');
      return { titles, count: titles.length };
    }

    if (path === '/api/setup/job') {
      const clients = await readJSON('clients.json', []);
      const client = clients.find(c => c.name === b.client);
      if (!client) fail('Choose a client.');
      const title = text(b.title, 'the job title', 120);
      const key = slug(client.key + '-' + title);
      const needs = String(b.needs || '')
        .split(/\r?\n/)
        .map(s => s.replace(/^[-*•\s]+/, '').trim())
        .filter(Boolean)
        .slice(0, 12);
      const job = {
        slug: key,
        client: client.name,
        roles: [title],
        title,
        url: null,
        location: String(b.location || '').slice(0, 120),
        type: '',
        department: '',
        reportsTo: '',
        comp: String(b.comp || '').slice(0, 80),
        summary: String(b.summary || '').slice(0, 800),
        needs,
        process: [],
      };
      await mutate(`jobs/${key}.json`, j => {
        for (const k of Object.keys(j)) delete j[k];
        Object.assign(j, job);
      });
      return { slug: key, role: title };
    }

    if (path === '/api/setup/connectors') {
      const list = await connectorList();
      const pick = re => {
        const m = list.filter(x => re.test(x.name));
        return (
          m.find(x => x.connected) ||
          m.find(x => x.needsAuth && /official/i.test(x.name)) ||
          m[0] ||
          null
        );
      };
      const state = x => (!x ? 'missing' : x.connected ? 'connected' : 'needs-auth');
      const a = pick(/ashby.*official|ashby/i),
        g = pick(/granola/i);
      if (a?.connected) {
        const cfg = await getConfig();
        if (cfg.connectorPrefix !== a.prefix)
          await mutate('config.local.json', c => {
            c.connectorPrefix = a.prefix;
          });
      }
      return {
        ashby: { state: state(a), name: a?.name || '', prefix: a?.prefix || '' },
        granola: { state: state(g), name: g?.name || '' },
        checked: list.length > 0,
      };
    }
    if (path === '/api/setup/carrara-jobs') return { jobs: await listCarraraJobs() };
    if (path === '/api/setup/job-carrara') {
      const clients = await readJSON('clients.json', []);
      const client = clients.find(c => c.name === b.client || c.key === b.client);
      if (!client) fail('Choose a client.');
      const role = text(b.role, 'the role', 120);
      const found = (await listJobs()).find(
        j => j.client === client.name && (j.roles || [j.title]).includes(role),
      );
      if (!found) fail('That job was not found.', 404);
      const key = found.slug;
      const id = b.jobId ? String(b.jobId) : '';
      if (id && !/^[\w-]+$/.test(id)) fail('That Carrara job is not valid.');
      await mutate(`jobs/${key}.json`, j => {
        if (!j.slug) fail('That job was not found.', 404);
        if (id) j.carraraJob = { id, title: String(b.jobTitle || '').slice(0, 160) };
        else delete j.carraraJob;
      });
      return { ok: true };
    }

    if (path === '/api/setup/script') {
      const clients = await readJSON('clients.json', []);
      const client = clients.find(c => c.name === b.client);
      if (!client) fail('Choose a client.');
      const role = text(b.role, 'the role', 120);
      const body = text(b.text, 'your interview script', 200000);
      const key = slug(role);
      if (!key) fail('Use letters or numbers in the role.');
      const front = `---\nrole_title: ${yamlStr(role)}\nclient: ${yamlStr(client.name)}\nroles:\n  - ${yamlStr(role)}\njob_title_in_ashby: ${yamlStr(role)}\n---\n\n`;
      const content = /^---\r?\n/.test(body) ? body : front + body;
      await writeText(`scripts/${client.key}-${key}.md`, content);
      return { slug: `${client.key}-${key}` };
    }

    if (path === '/api/setup/prompt-exists') {
      const clients = await readJSON('clients.json', []);
      const client = clients.find(c => c.name === b.client);
      if (!client) fail('Choose a client.');
      const key = slug(client.key + '-' + text(b.role, 'the role', 120));
      const p = await readJSON(`prompts/${key}.json`, null);
      return { exists: !!p, chars: p ? String(p.instructions || '').length : 0 };
    }

    if (path === '/api/setup/prompt' || path === '/api/setup/prompt-preview') {
      const clients = await readJSON('clients.json', []);
      const client = clients.find(c => c.name === b.client);
      if (!client) fail('Choose a client.');
      const role = text(b.role, 'the role', 120);
      const fields = parseFields(b.fields);
      if (!fields.length) fail('Add at least one question from the feedback form.');
      const instructions = buildInstructions({
        role,
        clientName: client.name,
        fields,
        rules: String(b.rules || '').slice(0, 3000),
        styleText: String(b.styleText || '').slice(0, 20000),
      });
      if (path.endsWith('-preview')) return { instructions };
      const key = slug(client.key + '-' + role);
      const old = await readJSON(`prompts/${key}.json`, null);
      if (old && b.replace !== true)
        fail(
          'You already have a write-up style for this job. Tick "Replace it" to overwrite it (the old one is kept in data/removed).',
          409,
        );
      if (old) {
        await mkdir(DATA + 'removed', { recursive: true });
        await writeFile(`${DATA}removed/${key}-${Date.now()}.json`, JSON.stringify(old, null, 2), {
          mode: 0o600,
        });
      }
      const value = {
        slug: key,
        name: `${role} screen`,
        client: client.name,
        roles: [role],
        instructions,
        reference: String(b.reference || old?.reference || '').slice(0, 4000),
      };
      await mutate(`prompts/${key}.json`, p => {
        for (const k of Object.keys(p)) delete p[k];
        Object.assign(p, value);
      });
      return { slug: key };
    }

    if (path === '/api/setup/candidate') {
      const clients = await readJSON('clients.json', []);
      const client = clients.find(c => c.name === b.client);
      if (!client) fail('Choose a client.');
      const name = text(b.name, 'the candidate name', 100);
      const role = text(b.role, 'the role', 120);
      const parts = name.split(/\s+/);
      const id = slug(name + '-' + Date.now().toString(36).slice(-4));
      const today = dateToday();
      const cand = {
        id,
        name,
        firstName: parts[0],
        lastInitial: (parts.at(-1) || '')[0] || '',
        time: String(b.time || '').slice(0, 20) || '—',
        timeRange: String(b.time || '').slice(0, 40),
        title: String(b.title || role).slice(0, 120),
        company: String(b.company || '').slice(0, 120),
        recentCompany: String(b.company || '').slice(0, 120),
        city: String(b.city || '').slice(0, 80),
        location: String(b.city || '').slice(0, 80),
        email: null,
        phone: null,
        source: 'Added by hand',
        linkedin: /^https:\/\/([\w-]+\.)?linkedin\.com\//.test(b.linkedin || '')
          ? b.linkedin
          : null,
        linkedinSource: 'resume',
        ashby: null,
        summary: '',
        experience: [],
        education: [],
        skills: [],
        extra: String(b.resume || '').slice(0, 20000),
        role,
        briefingUrl: null,
        noteTakerMeetingId: null,
        client: client.name,
        interview: 'Initial Phone Screen',
        screenDate: /^\d{4}-\d{2}-\d{2}$/.test(b.date || '') ? b.date : today,
        start: null,
        end: null,
        live: true,
      };
      await mutate('candidates.json', l => {
        l.push(cand);
        return l;
      });
      addPulledToCarrara([cand]).catch(() => {});
      return { id };
    }

    if (path === '/api/setup/remove-client') {
      const clients = await readJSON('clients.json', []);
      const c = clients.find(x => x.name === b.client || x.key === b.client);
      if (!c) fail('Choose a client.');
      if (c.key === 'carrara') fail("Carrara is the house account and can't be removed.");
      const files = async d => await readdir(DATA + d).catch(() => []);
      const { readText } = await import('./store.mjs');
      const jobsOf = [],
        promptsOf = [],
        scriptsOf = [];
      for (const f of await files('jobs')) {
        const v = await readJSON('jobs/' + f, {}).catch(() => ({}));
        if (v.client === c.name) jobsOf.push({ f, v });
      }
      for (const f of await files('prompts')) {
        const v = await readJSON('prompts/' + f, {}).catch(() => ({}));
        if (v.client === c.name) promptsOf.push({ f, v });
      }
      for (const f of await files('scripts')) {
        const t = await readText('scripts/' + f);
        const m = t.match(/^client:\s*"?([^"\n]+)"?/m);
        if (m && m[1].trim() === c.name) scriptsOf.push({ f, t });
      }
      const screens = (await readJSON('candidates.json', [])).filter(
        x => x.client === c.name,
      ).length;
      const counts = {
        jobs: jobsOf.length,
        scripts: scriptsOf.length,
        prompts: promptsOf.length,
        screensKept: screens,
      };
      if (b.confirm !== true) return { needsConfirm: true, client: c.name, ...counts }; // a plain "what would go" answer; nothing is removed
      // keep a copy of everything removed, so it can be put back by hand
      const { mkdir, writeFile: wf } = await import('node:fs/promises');
      const stamp = new Date().toISOString().replace(/[:.]/g, '-');
      await mkdir(DATA + 'removed', { recursive: true });
      await wf(
        DATA + `removed/${c.key}-${stamp}.json`,
        JSON.stringify(
          {
            removedAt: new Date().toISOString(),
            client: c,
            jobs: jobsOf.map(x => x.v),
            prompts: promptsOf.map(x => x.v),
            scripts: scriptsOf.map(x => ({ file: x.f, text: x.t })),
          },
          null,
          2,
        ),
        { mode: 0o600 },
      );
      for (const x of jobsOf) await rm(DATA + 'jobs/' + x.f, { force: true });
      for (const x of promptsOf) await rm(DATA + 'prompts/' + x.f, { force: true });
      for (const x of scriptsOf) await rm(DATA + 'scripts/' + x.f, { force: true });
      await mutate('clients.json', l => {
        const keep = l.filter(x => x.key !== c.key);
        l.length = 0;
        l.push(...keep);
        return l;
      });
      return {
        ok: true,
        removed: c.name,
        ...counts,
        backup: `data/removed/${c.key}-${stamp}.json`,
      };
    }

    if (path === '/api/setup/role-alias') {
      /* One-click fix for "no script / write-up style / job for this role": add the candidate's role as another name for the item the user picks. */
      const c = await getCandidate(String(b.id || ''));
      const kind = String(b.kind || ''),
        slugIn = String(b.slug || '');
      if (!['script', 'prompt', 'job'].includes(kind) || !/^[\w-]+$/.test(slugIn))
        fail('Choose which one to use.');
      const role = String(c.role || '').trim();
      if (!role) fail('This screen has no role to match.');
      const addRole = roles => {
        const list = Array.isArray(roles) ? roles.slice() : [];
        if (!list.some(r => String(r).trim().toLowerCase() === role.toLowerCase())) list.push(role);
        return list;
      };
      if (kind === 'script') {
        const text = await readText(`scripts/${slugIn}.md`, null);
        if (text === null) fail('That script was not found.', 404);
        const fields = (await import('./assignments.mjs')).scriptFields(text);
        if (!matchesClient({ client: fields.client }, c.client))
          fail('That script belongs to a different client.');
        const roles = addRole(fields.roles);
        const block = 'roles:\n' + roles.map(r => '  - ' + yamlStr(r)).join('\n') + '\n';
        const next = /^roles:[ \t]*\r?\n(?:[ \t]+-[^\n]*\r?\n?)*/m.test(text)
          ? text.replace(/^roles:[ \t]*\r?\n(?:[ \t]+-[^\n]*\r?\n?)*/m, block)
          : text.replace(/^---\r?\n/, '---\n' + block);
        await writeText(`scripts/${slugIn}.md`, next);
      } else {
        const file = kind === 'prompt' ? `prompts/${slugIn}.json` : `jobs/${slugIn}.json`;
        const cur = await readJSON(file, null);
        if (!cur) fail('That was not found.', 404);
        if (!matchesClient(cur, c.client)) fail('That belongs to a different client.');
        await mutate(file, v => {
          v.roles = addRole(v.roles || (v.title ? [v.title] : []));
        });
      }
      return { ok: true, role };
    }
    if (path === '/api/setup/doctor') {
      const report = await runDoctor({}, { machineOnly: b.machineOnly === true });
      report.fixed = await syncConnectorPrefixes(report);
      return report;
    }
    if (path === '/api/setup/readiness') {
      const a = await authStatus();
      return {
        claude: { loggedIn: a.loggedIn, missing: !!a.missing },
        chrome: { found: chromeInstalled() },
        node: process.version,
      };
    }
    if (path === '/api/setup/claude-status') return authStatus();
    if (path === '/api/setup/claude-sign-in') {
      startSignIn();
      return { started: true };
    }

    if (path === '/api/setup/check-claude') {
      try {
        await runClaude({ prompt: 'Reply with exactly: ok', model: 'haiku', timeoutMs: 90000 });
        return { ok: true };
      } catch (e) {
        return { ok: false, message: e.message, needsSignIn: e.code === 'claude-auth' };
      }
    }

    if (path === '/api/setup/clear-sample') {
      const clients = await readJSON('clients.json', []);
      const keep = clients.filter(c => !c.sample);
      await mutate('clients.json', l => {
        l.length = 0;
        l.push(...keep);
        return l;
      });
      // Sample files are the ones that belong to a sample client or are marked fictional
      const sampleNames = new Set(clients.filter(c => c.sample).map(c => c.name));
      for (const d of ['prompts', 'jobs']) {
        for (const f of await readdir(DATA + d).catch(() => [])) {
          const v = await readJSON(`${d}/${f}`, {}).catch(() => ({}));
          if (v.fictional || sampleNames.has(v.client))
            await rm(DATA + d + '/' + f, { force: true });
        }
      }
      const { readText } = await import('./store.mjs');
      for (const f of await readdir(DATA + 'scripts').catch(() => [])) {
        const t = await readText('scripts/' + f);
        const m = t.match(/^client:\s*"?([^"\n]+)"?/m);
        if (/Fictional sample script/.test(t) || (m && sampleNames.has(m[1].trim())))
          await rm(DATA + 'scripts/' + f, { force: true });
      }
      const cands = await readJSON('candidates.json', []);
      await mutate('candidates.json', l => {
        const keepers = l.filter(c => !c.fictional);
        l.length = 0;
        l.push(...keepers);
        return l;
      });
      for (const c of cands.filter(c => c.fictional)) {
        await rm(DATA + `demo/${c.id}.transcript.txt`, { force: true });
        await rm(DATA + `demo/${c.id}.writeup.md`, { force: true });
      }
      return { ok: true };
    }

    if (path === '/api/setup/finish') {
      await mutate('config.local.json', c => Object.assign(c, { setupDone: true }));
      return { ok: true };
    }
    if (path === '/api/setup/reopen') {
      await mutate('config.local.json', c => Object.assign(c, { setupDone: false }));
      return { ok: true };
    }
    fail('Route not found.', 404);
  };
}
