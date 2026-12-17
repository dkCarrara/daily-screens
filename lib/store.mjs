// The recruiter's data on disk (data/, git-ignored), their settings, and the small helpers every
// module shares. Reads are plain; writes are queued and atomic.
import {
  readFile,
  writeFile,
  rename,
  mkdir,
  readdir,
  cp,
  access,
  appendFile,
} from 'node:fs/promises';
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { screensForDay, screenView, statusOf, byStartTime } from './screen-status.mjs';
import { addDays, fmtDate } from '../public/metrics.js';
import { fail } from './request-checks.mjs';

export const DATA = fileURLToPath(new URL('../data/', import.meta.url));

export { fail } from './request-checks.mjs';

/* Work nobody waits on must not crash the app, nor fail silently. Error messages can contain
   candidate names, so only the kind of error is logged. */
export const logBackgroundError = tag => e =>
  console.warn(`[${tag}] failed: ${e?.code || e?.name || 'error'}`);

/* One JSON line per sensitive action (writes to Carrara's Ashby, removals) in data/<file>: ids,
   keys and outcomes only. A failure is recorded by its kind, because error messages can name people. */
export async function writeAudit(file, action, fields, dir = DATA) {
  const line = { at: new Date().toISOString(), action, ...fields };
  if ('error' in line) line.error = line.error?.code || line.error?.name || 'error';
  try {
    await mkdir(dir, { recursive: true });
    await appendFile(dir + file, JSON.stringify(line) + '\n');
  } catch (e) {
    console.error(`Could not write the audit log ${file}: ${e.code || e.name}`);
  }
}
export const AUDIT_FILE = 'audit.log';

/* A Mac notification banner (no-op elsewhere). Best effort. */
export function notify(title, message) {
  if (process.platform !== 'darwin') return;
  const script = `display notification ${JSON.stringify(message)} with title ${JSON.stringify(title)}`;
  execFile('osascript', ['-e', script], err => {
    if (err) console.warn(`[notification] ${err.message}`);
  });
}

/* A client by its exact name or key, so a request can never land on a different client. */
export const findClient = (clients, ref) =>
  typeof ref === 'string' && ref ? clients.find(c => c.name === ref || c.key === ref) : undefined;

/* On first start, copy the shipped sample-data/ into data/ (never overwriting). After that, what's
   in data/ is the user's, even if they delete the sample. */
export async function ensureData() {
  const exists = p =>
    access(p).then(
      () => true,
      () => false,
    );
  await mkdir(DATA, { recursive: true });
  if (await exists(DATA + '.seeded')) return;
  if (!(await exists(DATA + 'clients.json')))
    await cp(fileURLToPath(new URL('../sample-data/', import.meta.url)), DATA, {
      recursive: true,
      force: false,
      errorOnExist: false,
    });
  await writeFile(DATA + '.seeded', new Date().toISOString());
}

export const readText = (file, fallback = '') =>
  readFile(DATA + file, 'utf8').catch(e => {
    if (e.code === 'ENOENT') return fallback;
    throw e;
  });
export const readJSON = (file, fallback) =>
  readFile(DATA + file, 'utf8').then(JSON.parse, e => {
    if (e.code === 'ENOENT' && fallback !== undefined) return fallback;
    throw e;
  });

/* Writes are queued so two requests never interleave, and land atomically via a temp file. */
let queue = Promise.resolve();
function queued(fn) {
  const op = queue.then(fn);
  queue = op.catch(() => {}); // the caller gets the error from op; the queue just moves on
  return op;
}
async function save(file, text) {
  await mkdir(DATA, { recursive: true });
  await writeFile(DATA + file + '.tmp', text, { mode: 0o600 });
  await rename(DATA + file + '.tmp', DATA + file);
}
export const writeText = (file, text) => queued(() => save(file, text));
/* Read a data file, let fn change it in place, write it back. fallback is the starting value. */
export const mutate = (file, fn, fallback = {}) =>
  queued(async () => {
    const data = await readJSON(file, fallback);
    const result = await fn(data);
    await save(file, JSON.stringify(data, null, 2) + '\n');
    return result;
  });

const DEFAULTS = {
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
  const c = { ...DEFAULTS, ...(await readJSON('config.local.json', {})) };
  if (c.connectorPrefix === 'mcp__claude_ai_Ashby') c.connectorPrefix = DEFAULTS.connectorPrefix;
  return c;
}
export function publicConfig({ apiKey, ...safe }) {
  return { ...safe, hasKey: !!apiKey, keyLast4: apiKey ? apiKey.slice(-4) : '' };
}

/* "Today" is the day on the recruiter's own computer, in their own time zone. */
export const dateToday = () => fmtDate(new Date());
export const tzName = () => Intl.DateTimeFormat().resolvedOptions().timeZone;

/* A script's frontmatter: a small, predictable subset of YAML (scalars and a "roles" list). */
export function scriptFields(text) {
  const front = text.match(/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/)?.[1];
  if (front === undefined) return {};
  const fields = {};
  let key;
  const scalar = value => {
    if (!value.startsWith('"')) return value.replace(/^'(.*)'$/, (_, s) => s.replaceAll("''", "'"));
    try {
      return JSON.parse(value);
    } catch {
      return value;
    }
  };
  for (const line of front.split(/\r?\n/)) {
    const field = line.match(/^(\w+):[ \t]*(.*)$/);
    const item = line.match(/^[ \t]*-\s+(.+?)\s*$/);
    if (field) {
      key = field[1];
      fields[key] = key === 'roles' ? [] : scalar(field[2].trim());
    } else if (key === 'roles' && item) fields.roles.push(scalar(item[1]));
  }
  return fields;
}

const filesIn = async (dir, ext) =>
  (await readdir(DATA + dir)).filter(f => /^[\w-]+\.\w+$/.test(f) && f.endsWith(ext));
export const prompts = async () =>
  Promise.all((await filesIn('prompts', '.json')).map(f => readJSON('prompts/' + f)));
export const jobs = async () =>
  Promise.all((await filesIn('jobs', '.json')).map(f => readJSON('jobs/' + f)));
export const scripts = async () =>
  Promise.all(
    (await filesIn('scripts', '.md')).map(async f => {
      const text = await readText('scripts/' + f);
      return { ...scriptFields(text), slug: f.slice(0, -3), text };
    }),
  );

/* The sample screens ship their transcript and write-up as files; edits saved in state win. */
const sampleFiles = async id => ({
  transcript: await readText(`demo/${id}.transcript.txt`),
  writeup: await readText(`demo/${id}.writeup.md`),
});

/* Every screen in the day list's range, including ones marked "Not a screen". */
async function dayViews() {
  const [scriptList, promptList, jobList, config, state, saved] = await Promise.all([
    scripts(),
    prompts(),
    jobs(),
    getConfig(),
    readJSON('state.json', {}),
    readJSON('candidates.json'),
  ]);
  const lists = { scripts: scriptList, prompts: promptList, jobs: jobList };
  const today = dateToday();
  const list = screensForDay({
    saved,
    pulled: state.calendarCandidates || [],
    today,
    since: addDays(today, -14),
  });
  const candidates = await Promise.all(
    list.map(async c =>
      screenView(c, {
        edits: state[c.id],
        sample: await sampleFiles(c.id),
        lists,
        carraraOn: !!config.carraraEnabled,
      }),
    ),
  );
  return { date: today, candidates: candidates.sort(byStartTime) };
}
/* The day list. A meeting marked "Not a screen" is taken off it; a short list of those stays, so
   one marked by mistake can be brought back. */
export async function getDay() {
  const { date, candidates } = await dayViews();
  const notScreen = c => c.status === 'Not a screen';
  return {
    date,
    candidates: candidates.filter(c => !notScreen(c)),
    removed: candidates
      .filter(notScreen)
      .map(c => ({ id: c.id, name: c.name, client: c.client, date: c.screenDate || date })),
  };
}
export async function getCandidate(id) {
  const c = (await dayViews()).candidates.find(c => c.id === id);
  if (!c) fail('Candidate not found.', 404);
  return c;
}
export const updateCandidate = (id, patch) =>
  mutate('state.json', s => (s[id] = { ...s[id], ...patch }));

/* Every screen on record (all dates), lightweight, for the Calendar tab and its numbers. */
export async function allScreens() {
  const state = await readJSON('state.json', {});
  const seeds = await readJSON('candidates.json', []);
  const extra = (state.calendarCandidates || []).filter(c => !seeds.some(s => s.id === c.id));
  const screens = await Promise.all(
    [...seeds, ...extra].map(async c => {
      const st = state[c.id] || {};
      const sample = st.transcript == null || st.writeup == null ? await sampleFiles(c.id) : {};
      const transcript = st.transcript ?? sample.transcript;
      const writeup = st.writeup ?? sample.writeup;
      return {
        id: c.id,
        name: c.name,
        client: c.client,
        role: c.role,
        date: c.live ? c.screenDate : dateToday(),
        time: c.time || '',
        status: statusOf({ ...st, writeup }),
        hasTranscript: !!(transcript || '').trim(),
        hasWriteup: !!(writeup || '').trim(),
        sample: !!c.fictional,
      };
    }),
  );
  return screens.filter(s => s.status !== 'Not a screen'); // not a screen: not on the Calendar
}
