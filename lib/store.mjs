import { statusOf } from './screen-status.mjs';
import { assignedSlug, roleWarnings } from './role-match.mjs';
import { carraraStatus } from './carrara-status.mjs';
import { scriptFields } from './assignments.mjs';
import { readFile, writeFile, rename, mkdir, readdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
export const DATA = fileURLToPath(new URL('../data/', import.meta.url));
/* The repo ships sample data in sample-data/. Your own data lives in data/, which git ignores, so updates never touch it
   and it can never be committed by accident. On start, any sample file you don't have yet is copied in; nothing is overwritten. */
export async function ensureData() {
  const { cp, access, writeFile } = await import('node:fs/promises');
  const dir = new URL('../data/', import.meta.url),
    marker = new URL('.seeded', dir);
  const has = async u => {
    try {
      await access(u);
      return true;
    } catch {
      return false;
    }
  };
  await mkdir(dir, { recursive: true });
  if (await has(marker)) return; // seeded once. After that, what's in data/ is yours, even if you delete the sample.
  if (!(await has(new URL('clients.json', dir))))
    await cp(new URL('../sample-data/', import.meta.url), dir, {
      recursive: true,
      force: false,
      errorOnExist: false,
    });
  await writeFile(marker, new Date().toISOString());
}
export async function readJSON(file, fallback) {
  try {
    return JSON.parse(await readFile(DATA + file, 'utf8'));
  } catch (e) {
    if (e.code === 'ENOENT' && fallback !== undefined) return fallback;
    throw e;
  }
}
export async function readText(file, fallback = '') {
  try {
    return await readFile(DATA + file, 'utf8');
  } catch (e) {
    if (e.code === 'ENOENT') return fallback;
    throw e;
  }
}
let queue = Promise.resolve();
export function mutate(file, fn) {
  const op = queue.then(async () => {
    const data = await readJSON(file, {});
    const result = await fn(data);
    const path = DATA + file;
    await mkdir(new URL('../data/', import.meta.url), { recursive: true });
    await writeFile(path + '.tmp', JSON.stringify(data, null, 2) + '\n', { mode: 0o600 });
    await rename(path + '.tmp', path);
    return result;
  });
  queue = op.catch(() => {});
  return op;
}
export const defaults = {
  carraraEnabled: false,
  connectionMode: 'connector',
  connectorPrefix: 'mcp__claude_ai_Ashby_Official',
  autoSave: false,
  recruiter: '',
  noteTakerName: 'Granola',
  noteTakerPrefix: 'mcp__claude_ai_Granola',
  chromePort: 9333,
  setupDone: false,
  addOnPull: true,
};
export async function getConfig() {
  const c = { ...defaults, ...(await readJSON('config.local.json', {})) };
  if (c.connectorPrefix === 'mcp__claude_ai_Ashby') c.connectorPrefix = defaults.connectorPrefix;
  return c;
}
export function publicConfig(config) {
  const { apiKey, ...safe } = config;
  return { ...safe, hasKey: !!apiKey, keyLast4: apiKey ? apiKey.slice(-4) : '' };
}
/* "Today" is the day on the recruiter's own computer, in their own time zone. */
export const dateToday = () =>
  new Intl.DateTimeFormat('en-CA', { year: 'numeric', month: '2-digit', day: '2-digit' }).format(
    new Date(),
  );
export const daysAgo = n => {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return new Intl.DateTimeFormat('en-CA', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(d);
};
export const tzName = () => Intl.DateTimeFormat().resolvedOptions().timeZone;
export async function getDay() {
  const [scriptList, promptList, jobList] = await Promise.all([scripts(), prompts(), jobs()]);
  const carraraOn = !!(await getConfig()).carraraEnabled;
  const state = await readJSON('state.json', {});
  const seeds = await readJSON('candidates.json');
  const live = (state.calendarCandidates || []).filter(c => c.screenDate === dateToday());
  const candidates = await Promise.all(
    [
      ...seeds.filter(c => !c.live || c.screenDate >= daysAgo(14)),
      ...live.filter(c => !seeds.some(s => s.id === c.id)),
    ].map(async c => {
      const transcript = await readText(`demo/${c.id}.transcript.txt`);
      const writeup = await readText(`demo/${c.id}.writeup.md`);
      const x = {
        ...c,
        status: writeup ? 'Drafted' : 'Scheduled',
        transcript,
        writeup,
        transcriptSource: transcript ? 'Granola' : '',
        checklist: {},
        ...state[c.id],
        demo: !c.live,
        scriptSlug: assignedSlug(scriptList, { ...c, ...state[c.id] }, 'scriptSlug'),
        promptSlug: assignedSlug(promptList, { ...c, ...state[c.id] }, 'promptSlug'),
        jobSlug: assignedSlug(jobList, { ...c, ...state[c.id] }, 'jobSlug'),
        warnings: roleWarnings(
          { ...c, ...state[c.id] },
          { scripts: scriptList, prompts: promptList, jobs: jobList },
        ),
      };
      x.status = statusOf(x);
      delete x.final;
      delete x.fillCompleted;
      return {
        ...x,
        carrara: carraraStatus(
          x,
          jobList.find(j => j.slug === x.jobSlug),
          carraraOn,
        ),
      };
    }),
  );
  return {
    date: dateToday(),
    candidates: candidates.sort((a, b) => (a.start || '').localeCompare(b.start || '')),
  };
}
export async function getCandidate(id) {
  const c = (await getDay()).candidates.find(c => c.id === id);
  if (!c) throw Object.assign(new Error('Candidate not found.'), { status: 404 });
  return c;
}
export const updateCandidate = (id, patch) =>
  mutate('state.json', s => {
    s[id] = { ...s[id], ...patch };
    return s[id];
  });
export async function prompts() {
  return Promise.all(
    (await readdir(DATA + 'prompts'))
      .filter(f => /^[\w-]+\.json$/.test(f))
      .map(f => readJSON('prompts/' + f)),
  );
}

export function writeText(file, text) {
  const op = queue.then(async () => {
    const path = DATA + file;
    await writeFile(path + '.tmp', text, { mode: 0o600 });
    await rename(path + '.tmp', path);
  });
  queue = op.catch(() => {});
  return op;
}
export async function scripts() {
  return Promise.all(
    (await readdir(DATA + 'scripts'))
      .filter(f => /^[\w-]+\.md$/.test(f))
      .map(async f => {
        const text = await readText('scripts/' + f);
        return { ...scriptFields(text), slug: f.slice(0, -3), text };
      }),
  );
}

export async function jobs() {
  return Promise.all(
    (await readdir(DATA + 'jobs'))
      .filter(f => /^[\w-]+\.json$/.test(f))
      .map(f => readJSON('jobs/' + f)),
  );
}

/* Every screen on record (all dates), lightweight, for the Calendar tab and its numbers. */
export async function allScreens() {
  const state = await readJSON('state.json', {}),
    seeds = await readJSON('candidates.json', []),
    today = dateToday();
  const extra = (state.calendarCandidates || []).filter(c => !seeds.some(s => s.id === c.id));
  return Promise.all(
    [...seeds, ...extra].map(async c => {
      const st = state[c.id] || {};
      const transcript = st.transcript ?? (await readText(`demo/${c.id}.transcript.txt`)),
        writeup = st.writeup ?? (await readText(`demo/${c.id}.writeup.md`));
      return {
        id: c.id,
        name: c.name,
        client: c.client,
        role: c.role,
        date: c.live ? c.screenDate : today,
        time: c.time || '',
        status: statusOf({ ...st, writeup }),
        hasTranscript: !!(transcript || '').trim(),
        hasWriteup: !!(writeup || '').trim(),
        sample: !!c.fictional,
      };
    }),
  );
}
