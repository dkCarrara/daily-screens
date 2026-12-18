// The day's API: the screen list and calendar, one screen's edits, transcript, write-up and Fill,
// Robot Chrome windows, "Get today's screens", scripts, and settings. Each route function answers
// the paths it owns and returns undefined for the rest.
import { randomUUID } from 'node:crypto';
import {
  changeStatus,
  screenEdit,
  rescheduledCopy,
  DID_NOT_HAPPEN,
  SUBMITTED,
} from './screen-status.mjs';
import { clientWindow } from './client-window.mjs';
import { sharedFetcher, heldInterviews, answerHeld } from './day-fetch.mjs';
import { confirmScreen } from './ashby-confirm.mjs';
import { addPulledToCarrara } from './carrara-ashby.mjs';
import { fillAshby, fillOpenForm, BRIEFING_URL } from './ashby-fill.mjs';
import { fetchTranscript, draftWriteup, HOUSE_RULES } from './writeup.mjs';
import {
  allScreens,
  dateToday,
  getDay,
  getCandidate,
  readJSON,
  readText,
  writeText,
  updateCandidate,
  mutate,
  getConfig,
  publicConfig,
  prompts,
  jobs,
  scripts,
  scriptFields,
  findClient,
  logBackgroundError,
} from './store.mjs';
import { fail, pick, check, bool, isText, settingsPatch } from './request-checks.mjs';

/* The client whose Ashby form this screen's write-up goes into, or a plain reason why not. */
async function fillTarget(c) {
  if (!c.writeup.trim()) fail('Write a draft first.');
  const client = findClient(await readJSON('clients.json'), c.client);
  if (!client) fail('Choose a known client window.');
  if (c.fictional)
    fail(
      'This is a sample candidate, so there is no real Ashby form to fill. Add your own screen (Settings, or the setup page) to try Fill.',
    );
  if (client.ats && client.ats !== 'ashby')
    fail(
      `Auto-fill is built for Ashby. ${client.name} uses ${client.ats}. Ask Claude Code to add support (see CLAUDE.md, "Other applicant tracking systems"). Your flipbook and write-up still work, and you can copy the write-up in by hand.`,
    );
  return client;
}

const writing = new Set(); // screens Claude is drafting right now
async function screenRoutes(method, path, b) {
  if (path === '/api/day' && method === 'GET') return await getDay();
  if (path === '/api/calendar' && method === 'GET')
    return { today: dateToday(), screens: await allScreens() };
  if (method !== 'POST') return;
  if (path.startsWith('/api/state/')) {
    const c = await getCandidate(path.split('/').at(-1));
    const next =
      b.status === 'Rescheduled' && b.newDate
        ? rescheduledCopy(c, { id: randomUUID(), date: b.newDate, time: b.newTime })
        : null;
    const saved = await updateCandidate(c.id, {
      ...screenEdit(c, b),
      ...(next ? { rescheduledTo: next.id } : {}),
    });
    if (next) await mutate('candidates.json', all => all.push(next), []);
    return next ? { ...saved, rescheduledTo: next.id } : saved;
  }
  if (path === '/api/transcript') {
    const c = await getCandidate(b.id),
      config = await getConfig();
    const text = await fetchTranscript(c, config);
    await updateCandidate(c.id, { transcript: text, transcriptSource: config.noteTakerName });
    return { chars: text.length, text };
  }
  if (path === '/api/writeup') {
    const c = await getCandidate(b.id);
    const model = b.model || 'sonnet';
    if (DID_NOT_HAPPEN.includes(c.status))
      fail(`This screen is marked ${c.status}. Undo that to write it up.`);
    if (!c.transcript.trim()) fail('Load a transcript first.');
    if (!['sonnet', 'opus', 'haiku'].includes(model)) fail('Choose Sonnet, Opus or Haiku.');
    const p = (await prompts()).find(p => p.slug === c.promptSlug);
    if (!p) fail('No prompt is assigned to this screen.');
    if (writing.has(c.id)) fail('Claude is already writing this draft.', 409);
    writing.add(c.id);
    try {
      const { text, patch } = await draftWriteup(c, p, { model, source: c.transcriptSource });
      await updateCandidate(c.id, patch);
      return { text };
    } finally {
      writing.delete(c.id);
    }
  }
  // Did the feedback reach the client's Ashby? One look at the candidate's page for the score badge.
  if (path === '/api/ashby-confirm') {
    const { id } = pick(b, { id: check(isText, 'Choose a screen.') });
    return await confirmScreen(id);
  }
  if (path === '/api/fill-ashby') {
    const c = await getCandidate(b.id);
    const client = await fillTarget(c);
    const result = await (c.fillMode === 'open-form' || !BRIEFING_URL.test(c.briefingUrl || '')
      ? fillOpenForm(c.writeup, undefined, client)
      : fillAshby(c.briefingUrl, c.writeup, undefined, client));
    await updateCandidate(c.id, {
      fillResult: result,
      ...(SUBMITTED.includes(c.status) ? {} : changeStatus(c, 'Filled')),
    });
    return result;
  }
}

/* A client's Robot Chrome status is cached for 30 seconds so pages can ask freely. */
const statuses = new Map();
function windowStatus(c) {
  let entry = statuses.get(c.key);
  if (!entry || Date.now() >= entry.expires) {
    entry = {
      expires: Date.now() + 30000,
      result: Promise.resolve().then(() => clientWindow(c).status()),
    };
    statuses.set(c.key, entry);
    entry.result.catch(() => statuses.get(c.key) === entry && statuses.delete(c.key));
  }
  return entry.result;
}
async function clientByKey(key) {
  const c = (await readJSON('clients.json')).find(c => c.key === key);
  return c || fail('Client not found.', 404);
}
function onlyMethod(method, allowed) {
  if (method !== allowed) fail('Method not allowed.', 405);
}

async function clientRoutes(method, path, b) {
  const win = path.match(/^\/api\/window\/([\w-]+)(\/open)?$/);
  if (win) {
    const c = await clientByKey(win[1]);
    onlyMethod(method, win[2] ? 'POST' : 'GET');
    if (win[2]) {
      await clientWindow(c).open();
      statuses.delete(c.key);
    }
    return await windowStatus(c);
  }
  if (path === '/api/day/fetch') {
    onlyMethod(method, 'POST');
    const { client } = pick(b, { client: check(isText, 'Choose a client.') });
    const { includeTomorrow = false } = pick(
      b,
      { includeTomorrow: bool('Include tomorrow must be true or false.') },
      { sent: true },
    );
    const c = await clientByKey(client);
    await sharedFetcher.fetchDay(c, includeTomorrow);
    const today = await getDay();
    addPulledToCarrara(today.candidates.filter(x => x.client === c.name)).catch(
      logBackgroundError('carrara add'),
    );
    return today;
  }
  // Interviews held back at the pull until the recruiter says whether they are screens.
  if (path === '/api/screen-check' && method === 'GET') return { held: await heldInterviews() };
  if (path === '/api/screen-check') {
    onlyMethod(method, 'POST');
    const a = pick(b, {
      client: check(isText, 'Choose a client.'),
      interview: check(isText, 'Say which interview.'),
      isScreen: bool('Say yes or no.'),
    });
    const added = await answerHeld(a);
    if (added.length) {
      const ids = new Set(added.map(c => c.id));
      addPulledToCarrara((await getDay()).candidates.filter(c => ids.has(c.id))).catch(
        logBackgroundError('carrara add'),
      );
    }
    return { added: added.length, held: await heldInterviews() };
  }
  if (path.startsWith('/api/day/fetch/')) {
    onlyMethod(method, 'GET');
    return sharedFetcher.progress((await clientByKey(path.split('/').at(-1))).key);
  }
  if (path === '/api/scripts') {
    onlyMethod(method, 'GET');
    return { scripts: await scripts() };
  }
  const slug = path.match(/^\/api\/scripts\/([^/]+)$/)?.[1];
  if (!slug) return;
  if (!/^[\w-]+$/.test(slug)) fail('Invalid script.');
  if (method === 'GET') {
    if (!(await scripts()).some(s => s.slug === slug)) fail('Script not found.', 404);
    return { text: await readText(`scripts/${slug}.md`) };
  }
  onlyMethod(method, 'POST');
  if (typeof b.text !== 'string' || b.text.length > 200000) fail('Enter script markdown.');
  const fields = scriptFields(b.text);
  validateAssignment(fields, await readJSON('clients.json'));
  if (!fields.role_title?.trim() || 'calendar_match' in fields)
    fail('Include role_title, client and a roles list in the script frontmatter.');
  await writeText(`scripts/${slug}.md`, b.text);
  return { ok: true };
}

/* A script or prompt belongs to one known client and lists the roles it is for. */
function validateAssignment(value, clients) {
  if (typeof value.client !== 'string' || !clients.some(c => c.name === value.client))
    fail('Choose a client.');
  if (
    !Array.isArray(value.roles) ||
    !value.roles.length ||
    value.roles.some(r => typeof r !== 'string' || !r.trim() || r.length > 200)
  )
    fail('Add at least one role.');
  if (new Set(value.roles.map(r => r.trim().toLowerCase())).size !== value.roles.length)
    fail('Remove duplicate roles.');
}
function validatePrompt(value, clients) {
  validateAssignment(value, clients);
  return pick(value, {
    name: check(
      v => isText(v) && v.trim() && v.length <= 200,
      'Enter a prompt name.',
      v => v.trim(),
    ),
    client: v => v,
    roles: roles => roles.map(r => r.trim()),
    instructions: check(v => isText(v) && v.trim(), 'Enter instructions.'),
    reference: check(isText, 'Reference must be text.'),
  });
}

/* Every role each client has had a screen for, so the prompt editor can suggest them. */
async function rolesByClient() {
  const screens = [
    ...(await readJSON('candidates.json')),
    ...((await readJSON('state.json', {})).calendarCandidates || []),
  ];
  const roles = {};
  for (const c of screens) {
    const list = c.client && c.role ? (roles[c.client] ||= []) : null;
    if (list && !list.includes(c.role)) list.push(c.role);
  }
  return roles;
}

async function settingsRoutes(method, path, b) {
  if (path === '/api/jobs' && method === 'GET') return { jobs: await jobs() };
  if (path === '/api/clients' && method === 'GET') return await readJSON('clients.json');
  if (path === '/api/prompts' && method === 'GET')
    return {
      prompts: await prompts(),
      houseRules: HOUSE_RULES,
      clientRoles: await rolesByClient(),
    };
  if (path.startsWith('/api/prompts/') && method === 'POST') {
    const slug = path.slice('/api/prompts/'.length);
    if (!/^[a-z0-9-]+$/.test(slug)) fail('Use a short name with letters, numbers and hyphens.');
    const value = validatePrompt(b, await readJSON('clients.json'));
    await mutate(`prompts/${slug}.json`, p => {
      delete p.match;
      Object.assign(p, { slug, ...value });
    });
    return { ok: true };
  }
  if (path === '/api/config') {
    if (method === 'POST') {
      const patch = settingsPatch(b);
      await mutate('config.local.json', c => Object.assign(c, patch));
    } else onlyMethod(method, 'GET');
    return publicConfig(await getConfig());
  }
}

export const dayRoutes = [screenRoutes, clientRoutes, settingsRoutes];
