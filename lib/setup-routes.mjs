// The Get started wizard and Settings: create the client, job, script and feedback prompt from
// plain answers (so nobody edits JSON by hand), plus the checks and sign-in for this computer.
import { randomUUID } from 'node:crypto';
import { readdir, writeFile, mkdir } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { addClient, setBrand, removeClient, clearSample, fetchLogo, slug } from './clients.mjs';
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
  scriptFields,
  findClient,
  logBackgroundError,
} from './store.mjs';
import { previewOpenForm } from './ashby-fill.mjs';
import { runClaude, authStatus, startSignIn, connectorList } from './claude.mjs';
import { addPulledToCarrara, listCarraraJobs } from './carrara-ashby.mjs';
import { parseFields, buildInstructions } from './writeup.mjs';
import { runDoctor, syncConnectorPrefixes, pickConnector } from './doctor.mjs';
import { matchesClient } from './role-match.mjs';
import { fail, text, upTo, pick } from './request-checks.mjs';

const yamlStr = v => JSON.stringify(v);
const ROLE = text('the role', 120);
const VERSION = JSON.parse(
  readFileSync(new URL('../package.json', import.meta.url), 'utf8'),
).version;

async function setupStatus() {
  const [config, clients] = await Promise.all([getConfig(), readJSON('clients.json', [])]);
  const count = async d =>
    (await readdir(DATA + d).catch(() => [])).filter(f => !f.startsWith('.')).length;
  return {
    done: !!config.setupDone,
    hasSample: clients.some(c => c.sample),
    clients: clients.filter(c => !c.sample && c.key !== 'carrara'),
    counts: {
      scripts: await count('scripts'),
      prompts: await count('prompts'),
      jobs: await count('jobs'),
    },
    recruiter: config.recruiter || '',
    noteTakerName: config.noteTakerName,
    platform: process.platform,
    version: VERSION,
  };
}
/* The client a request names, or "Choose a client." (Carrara too, unless allowed). */
async function clientOf(b, { carrara = true } = {}) {
  const c = findClient(await readJSON('clients.json', []), b.client);
  return c && (carrara || c.key !== 'carrara') ? c : fail('Choose a client.');
}
/* Keep a copy of a file about to be replaced in data/removed/. */
async function keepCopy(name, value) {
  await mkdir(DATA + 'removed', { recursive: true });
  await writeFile(`${DATA}removed/${name}-${Date.now()}.json`, JSON.stringify(value, null, 2), {
    mode: 0o600,
  });
}
/* Replace everything in a JSON object (as mutate hands it over) with value. */
const replaceAll = (target, value) => {
  for (const k of Object.keys(target)) delete target[k];
  Object.assign(target, value);
};

const routes = {
  async me(b) {
    const me = pick(b, {
      recruiter: text('your name', 100),
      noteTakerName: v => text('your note-taker', 100)(v || 'Granola'),
    });
    await mutate('config.local.json', c => Object.assign(c, me));
    return { ok: true };
  },
  client: addClient,
  'client-brand': setBrand,
  'remove-client': removeClient,
  'clear-sample': clearSample,
  async 'logo-preview'(b) {
    const f = await fetchLogo(String(b.url || ''));
    return f
      ? { ok: true, dataUrl: `data:${f.type};base64,${f.buf.toString('base64')}` }
      : { ok: false };
  },
  async 'read-form'(b) {
    const client = await clientOf(b, { carrara: false });
    const form = await previewOpenForm(client).catch(() =>
      fail(
        `${client.name}'s Ashby isn't connected yet. Click Connect Ashby on this client's page first.`,
      ),
    );
    if (!form)
      fail(
        "No open feedback form found. In the Robot Chrome window, open this job's feedback form (Add Feedback or Edit), then try again.",
      );
    const titles = form.fields.map(f => String(f.label || '').trim()).filter(Boolean);
    if (!titles.length)
      fail('Found the form but could not read its questions. Paste them instead.');
    return { titles, count: titles.length };
  },
  async job(b) {
    const client = await clientOf(b);
    const title = text('the job title', 120)(b.title);
    const key = slug(client.key + '-' + title);
    const job = {
      slug: key,
      client: client.name,
      roles: [title],
      title,
      url: null,
      location: upTo(120)(b.location),
      type: '',
      department: '',
      reportsTo: '',
      comp: upTo(80)(b.comp),
      summary: upTo(800)(b.summary),
      needs: String(b.needs || '')
        .split(/\r?\n/)
        .map(s => s.replace(/^[-*•\s]+/, '').trim())
        .filter(Boolean)
        .slice(0, 12),
      process: [],
    };
    // Saving the same job again replaces its details but keeps its Carrara job link, and a copy
    // of the old version goes to data/removed/ (as prompts do).
    await mutate(`jobs/${key}.json`, async j => {
      if (Object.keys(j).length) await keepCopy(`job-${key}`, j);
      replaceAll(j, { ...job, ...(j.carraraJob ? { carraraJob: j.carraraJob } : {}) });
    });
    return { slug: key, role: title };
  },
  async connectors() {
    const list = await connectorList();
    const state = x => (!x ? 'missing' : x.connected ? 'connected' : 'needs-auth');
    const a = pickConnector(list, /ashby/i, true),
      g = pickConnector(list, /granola/i);
    if (a?.connected && (await getConfig()).connectorPrefix !== a.prefix)
      await mutate('config.local.json', c => (c.connectorPrefix = a.prefix));
    return {
      ashby: { state: state(a), name: a?.name || '', prefix: a?.prefix || '' },
      granola: { state: state(g), name: g?.name || '' },
      checked: list.length > 0,
    };
  },
  'carrara-jobs': async () => ({ jobs: await listCarraraJobs() }),
  async 'job-carrara'(b) {
    const client = await clientOf(b);
    const role = ROLE(b.role);
    const found = (await listJobs()).find(
      j => j.client === client.name && (j.roles || [j.title]).includes(role),
    );
    if (!found) fail('That job was not found.', 404);
    const id = b.jobId ? String(b.jobId) : '';
    if (id && !/^[\w-]+$/.test(id)) fail('That Carrara job is not valid.');
    await mutate(`jobs/${found.slug}.json`, j => {
      if (!j.slug) fail('That job was not found.', 404);
      if (id) j.carraraJob = { id, title: String(b.jobTitle || '').slice(0, 160) };
      else delete j.carraraJob;
    });
    return { ok: true };
  },
  async script(b) {
    const client = await clientOf(b);
    const role = ROLE(b.role);
    const body = text('your interview script', 200000)(b.text);
    const key = slug(role);
    if (!key) fail('Use letters or numbers in the role.');
    const front = `---\nrole_title: ${yamlStr(role)}\nclient: ${yamlStr(client.name)}\nroles:\n  - ${yamlStr(role)}\njob_title_in_ashby: ${yamlStr(role)}\n---\n\n`;
    await writeText(
      `scripts/${client.key}-${key}.md`,
      /^---\r?\n/.test(body) ? body : front + body,
    );
    return { slug: `${client.key}-${key}` };
  },
  async 'prompt-exists'(b) {
    const client = await clientOf(b);
    const key = slug(client.key + '-' + ROLE(b.role));
    const p = await readJSON(`prompts/${key}.json`, null);
    return { exists: !!p, chars: p ? String(p.instructions || '').length : 0 };
  },
  'prompt-preview': b => buildPrompt(b, true),
  prompt: b => buildPrompt(b, false),
  async candidate(b) {
    const client = await clientOf(b);
    const name = text('the candidate name', 100)(b.name);
    const role = ROLE(b.role);
    const parts = name.split(/\s+/);
    const cut = (v, n) => upTo(n)(v);
    const cand = {
      id: randomUUID(), // never derived from the name: ids end up in logs
      name,
      firstName: parts[0],
      lastInitial: (parts.at(-1) || '')[0] || '',
      time: cut(b.time, 20) || '—',
      timeRange: cut(b.time, 40),
      title: cut(b.title || role, 120),
      company: cut(b.company, 120),
      recentCompany: cut(b.company, 120),
      city: cut(b.city, 80),
      location: cut(b.city, 80),
      email: null,
      phone: null,
      source: 'Added by hand',
      linkedin: /^https:\/\/([\w-]+\.)?linkedin\.com\//.test(b.linkedin || '') ? b.linkedin : null,
      linkedinSource: 'resume',
      ashby: null,
      summary: '',
      experience: [],
      education: [],
      skills: [],
      extra: cut(b.resume, 20000),
      role,
      briefingUrl: null,
      noteTakerMeetingId: null,
      client: client.name,
      interview: 'Initial Phone Screen',
      screenDate: /^\d{4}-\d{2}-\d{2}$/.test(b.date || '') ? b.date : dateToday(),
      start: null,
      end: null,
      live: true,
    };
    await mutate('candidates.json', l => l.push(cand));
    addPulledToCarrara([cand]).catch(logBackgroundError('carrara add'));
    return { id: cand.id };
  },
  /* One-click fix for "no script / write-up style / job for this role": add the candidate's role
     as another name for the item the user picks, which must belong to the screen's own client. */
  async 'role-alias'(b) {
    const c = await getCandidate(String(b.id || ''));
    const kind = String(b.kind || ''),
      item = String(b.slug || '');
    if (!['script', 'prompt', 'job'].includes(kind) || !/^[\w-]+$/.test(item))
      fail('Choose which one to use.');
    const role = String(c.role || '').trim();
    if (!role) fail('This screen has no role to match.');
    const addRole = roles => {
      const list = Array.isArray(roles) ? roles : [];
      const has = list.some(r => String(r).trim().toLowerCase() === role.toLowerCase());
      return has ? list : [...list, role];
    };
    if (kind === 'script') {
      const script = await readText(`scripts/${item}.md`, null);
      if (script === null) fail('That script was not found.', 404);
      const fields = scriptFields(script);
      if (!matchesClient({ client: fields.client }, c.client))
        fail('That script belongs to a different client.');
      const block =
        'roles:\n' +
        addRole(fields.roles)
          .map(r => '  - ' + yamlStr(r))
          .join('\n') +
        '\n';
      const ROLES = /^roles:[ \t]*\r?\n(?:[ \t]+-[^\n]*\r?\n?)*/m;
      const next = ROLES.test(script)
        ? script.replace(ROLES, block)
        : script.replace(/^---\r?\n/, '---\n' + block);
      await writeText(`scripts/${item}.md`, next);
    } else {
      const file = `${kind}s/${item}.json`;
      const cur = await readJSON(file, null);
      if (!cur) fail('That was not found.', 404);
      if (!matchesClient(cur, c.client)) fail('That belongs to a different client.');
      await mutate(file, v => (v.roles = addRole(v.roles || (v.title ? [v.title] : []))));
    }
    return { ok: true, role };
  },
  async doctor(b) {
    const report = await runDoctor({}, { machineOnly: b.machineOnly === true });
    report.fixed = await syncConnectorPrefixes(report);
    return report;
  },
  'claude-status': authStatus,
  'claude-sign-in': () => (startSignIn(), { started: true }),
  async 'check-claude'() {
    try {
      await runClaude({ prompt: 'Reply with exactly: ok', model: 'haiku', timeoutMs: 90000 });
      return { ok: true };
    } catch (e) {
      return { ok: false, message: e.message, needsSignIn: e.code === 'claude-auth' };
    }
  },
  async finish() {
    await mutate('config.local.json', c => (c.setupDone = true));
    return { ok: true };
  },
};

/* The write-up instructions for a job from its form questions; saved unless it's a preview. An
   existing one is only replaced when asked, and a copy is kept. */
async function buildPrompt(b, previewOnly) {
  const client = await clientOf(b);
  const role = ROLE(b.role);
  const fields = parseFields(b.fields);
  if (!fields.length) fail('Add at least one question from the feedback form.');
  const instructions = buildInstructions({
    role,
    clientName: client.name,
    fields,
    rules: upTo(3000)(b.rules),
    styleText: upTo(20000)(b.styleText),
  });
  if (previewOnly) return { instructions };
  const key = slug(client.key + '-' + role);
  const old = await readJSON(`prompts/${key}.json`, null);
  if (old && b.replace !== true)
    fail(
      'You already have a write-up style for this job. Tick "Replace it" to overwrite it (the old one is kept in data/removed).',
      409,
    );
  if (old) await keepCopy(key, old);
  const value = {
    slug: key,
    name: `${role} screen`,
    client: client.name,
    roles: [role],
    instructions,
    reference: upTo(4000)(b.reference || old?.reference),
  };
  await mutate(`prompts/${key}.json`, p => replaceAll(p, value));
  return { slug: key };
}

export async function setupRoutes(method, path, b) {
  if (!path.startsWith('/api/setup')) return undefined;
  if (path === '/api/setup' && method === 'GET') return setupStatus();
  if (method !== 'POST') fail('Method not allowed.', 405);
  const route = Object.hasOwn(routes, path.slice('/api/setup/'.length))
    ? routes[path.slice('/api/setup/'.length)]
    : null;
  return route ? await route(b) : fail('Route not found.', 404);
}
