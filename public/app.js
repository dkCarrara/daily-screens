// The Today page: its state, the rail of screens, getting today's screens, the job details dialog,
// saving drafts, and every click, key and form event on the page.
import { $, api, message, esc, listItems } from './common.js';
import { dayLabel, timeMinutes, isSubmitted, finishSteps } from './metrics.js';
import { flipbook, toggleChecklistItem } from './flipbook.js';
import {
  writeup,
  updateWritingTimer,
  screenActions,
  carraraPage,
  settingsData,
  openPreview,
} from './writeup.js';
import * as editor from './prompts.js';

const query = new URLSearchParams(location.search);
function readView() {
  const view = new URLSearchParams(location.hash.slice(1)).get('view') || query.get('view');
  return {
    embed: query.get('embed') === '1',
    demo: query.get('demo') === '1',
    view: ['flipbook', 'writeup', 'carrara', 'prompts'].includes(view) ? view : null,
  };
}

export const state = {
  day: null, // { date, candidates } from /api/day
  config: null,
  clients: [],
  promptData: null,
  logs: [], // recent saves to Carrara's Ashby
  jobList: [],
  scriptList: [],
  /* The sample candidate is picked first until you choose someone. With your own screens it only wins if it is still
     there, so it is kept on purpose: dropping it would change which screen opens first while sample data exists. */
  selected: 'riley',
  page: 'today', // today | prompts | carrara
  tab: 'flipbook', // flipbook | writeup
  resumeView: 'resume', // resume | linkedin
  source: 'note', // note | paste
  model: 'sonnet',
  fetchClient: '', // client key "Get today's screens" last used
  fetchProgress: '',
  fetching: false,
  viewState: readView(),
};
export const scripts = new Map(); // script slug -> markdown text
const openDays = new Set(); // collapsed day groups the user opened in the rail

const effDate = c => (c.live && c.screenDate ? c.screenDate : state.day.date); // sample screens count as today
const byTime = (x, y) =>
  timeMinutes(x.time || x.timeRange) - timeMinutes(y.time || y.timeRange) ||
  (x.start || '').localeCompare(y.start || '');

/* The screen you're on, or, if none is chosen yet: today's first, else the next one coming up, else the most recent. */
export function candidate() {
  const hit = state.day.candidates.find(c => c.id === state.selected);
  if (hit) return hit;
  const today = state.day.date,
    list = state.day.candidates
      .slice()
      .sort((a, b) => effDate(a).localeCompare(effDate(b)) || byTime(a, b));
  return list.find(c => effDate(c) === today) || list.find(c => effDate(c) > today) || list.at(-1);
}

export function setDay(value) {
  state.day = value;
  if (state.viewState.demo)
    state.day.candidates = state.day.candidates.filter(c => c.demo && !c.live);
}

export async function loadScripts() {
  state.scriptList = (await api('/api/scripts')).scripts;
  for (const s of state.scriptList) scripts.set(s.slug, s.text);
}

/* ───────── how each client looks ───────── */
const HEX = /^#[0-9a-f]{6}$/i;
export const brand = name =>
  state.clients.find(b => b.key === String(name || '').toLowerCase() || b.name === name) || {
    key: 'other',
    name: name || 'Other',
    color: '#595959',
  };
const brandAttrs = b =>
  `data-brand="${esc(b.key)}" style="--brand:${esc(HEX.test(b.color) ? b.color : '#595959')};--chrome:${esc(HEX.test(b.chrome || '') ? b.chrome : '#1B2436')}"`;
export const mark = b =>
  `<span class="brand-mark ${b.logoFill ? 'fill' : ''}" ${brandAttrs(b)}>${b.logo ? `<img src="${esc(b.logo)}" alt="${esc(b.name)}">` : esc(b.name[0])}</span>`;
export const sameClient = (item, client) => brand(item.client).key === brand(client).key;

/* ───────── page, tab and screen live in the #hash, so Back, refresh and links work ───────── */
/* The last screen you looked at in this tab. With storage switched off there is simply no memory. */
function lastSelected(value) {
  try {
    if (value === undefined) return sessionStorage.getItem('ds-selected');
    sessionStorage.setItem('ds-selected', value);
  } catch {
    return null;
  }
}

function route() {
  const previous = state.selected;
  state.viewState = readView();
  const p = new URLSearchParams(location.hash.slice(1));
  state.selected = p.get('candidate') || lastSelected() || state.selected;
  const t = state.viewState.embed && state.viewState.view ? state.viewState.view : p.get('tab');
  if (['prompts', 'carrara'].includes(t)) {
    if (t === 'prompts' && (state.page !== 'prompts' || state.selected !== previous))
      editor.scopePrompts(candidate()?.client || editor.activePromptClient().name);
    state.page = t;
  } else {
    state.page = 'today';
    state.tab = t === 'writeup' || t === 'write-up' ? 'writeup' : 'flipbook';
    if (candidate()) state.fetchClient = brand(candidate().client).key;
  }
  render();
}

/* Writes the next page and tab into the #hash (which triggers route), or just redraws if it is already there. */
function navigate(nextPage = state.page, nextTab = state.tab) {
  state.page = nextPage;
  state.tab = nextTab;
  lastSelected(state.selected || '');
  const { embed, view } = state.viewState;
  const next = `${embed ? 'candidate=' + encodeURIComponent(state.selected) + '&' : ''}tab=${state.page === 'today' ? state.tab : state.page}${embed && view ? '&view=' + view : ''}`;
  if (location.hash.slice(1) === next) render();
  else location.hash = next;
}

/* ───────── the rail: today's screens as cards, then "Coming up" and "Earlier" by day ───────── */
const STATUS_LABEL = { 'In Ashby': 'Marked submitted', Confirmed: 'Confirmed ✓' };
const statusBadge = c =>
  `<span class="status ${isSubmitted(c) ? 'done' : ['No show', 'Rescheduled', 'Not a screen'].includes(c.status) ? 'outcome' : ''}">${esc(STATUS_LABEL[c.status] || c.status)}</span>`;
const finished = c => finishSteps(c, state.config.carraraEnabled).done;

/* Client → Carrara → Done, on a card whose call has happened but isn't finished. */
function steps(c) {
  const s = finishSteps(c, state.config.carraraEnabled);
  if (!s.started || s.done) return '';
  const step = (ok, label) => `<span class="${ok ? 'ok' : ''}">${ok ? '✓' : '○'} ${label}</span>`;
  return `<div class="finish-steps">${step(s.client, 'Client')}${state.config.carraraEnabled ? step(s.carrara, 'Carrara') : ''}${step(false, 'Done')}</div>`;
}

function card(c, sel) {
  const b = brand(c.client);
  return `<button class="screen ${c.id === sel ? 'selected' : ''}" ${brandAttrs(b)} data-select="${esc(c.id)}" aria-pressed="${c.id === sel}"><div class="screen-time">${esc(c.timeRange || c.time)}</div><div class="screen-person">${mark(b)}<strong>${esc(c.name)}</strong></div><div class="role">${esc(c.role)} · ${esc(c.client)}</div>${statusBadge(c)}${c.demo ? `<span class="demo-tag">${c.fictional ? 'Fictional' : 'Demo'}</span>` : ''}${steps(c)}</button>`;
}

function mini(c, sel) {
  return `<button class="screen mini ${c.id === sel ? 'selected' : ''}" ${brandAttrs(brand(c.client))} data-select="${esc(c.id)}" aria-pressed="${c.id === sel}"><span class="mini-time">${esc((c.time || c.timeRange || '').replace(/\s*[–-].*$/, ''))}</span><span class="mini-who"><strong>${esc(c.name)}</strong><small>${esc(c.client)}</small></span>${statusBadge(c)}</button>`;
}

function dayGroups(dates, groups, kind, sel) {
  return dates
    .map(d => {
      const list = groups[d],
        open = openDays.has(d) || list.some(c => c.id === sel);
      const body = open
        ? `<div class="day-group">${list.map(c => mini(c, sel)).join('')}</div>`
        : '';
      return `<button class="day-group-head ${kind}" data-day="${d}" aria-expanded="${open}"><span>${esc(dayLabel(d, state.day.date))}</span><b>${list.length}</b><i>${open ? '▾' : '▸'}</i></button>${body}`;
    })
    .join('');
}

/* Three piles: today's calls still to come (full cards), screens to process (the call happened but the
   steps aren't done: full cards with what's left, any day), and finished ones (one line each, by day).
   Later days fold under "Coming up". */
function renderRail() {
  const rail = $('#rail-cards');
  if (!rail) return;
  const sel = candidate()?.id,
    today = state.day.date,
    sorted = state.day.candidates.slice().sort(byTime);
  const done = sorted.filter(finished),
    upcoming = sorted.filter(c => !finished(c) && effDate(c) > today),
    toProcess = sorted
      .filter(c => !finished(c) && effDate(c) <= today)
      .filter(c => finishSteps(c, state.config.carraraEnabled).started || effDate(c) < today),
    todayNext = sorted.filter(c => !finished(c) && effDate(c) === today && !toProcess.includes(c));
  const byDay = list => {
    const groups = {};
    for (const c of list) (groups[effDate(c)] ??= []).push(c);
    return groups;
  };
  const later = byDay(upcoming),
    past = byDay(done);
  const section = (title, html) => (html ? `<div class="rail-sub">${title}</div>${html}` : '');
  rail.innerHTML =
    (todayNext.map(c => card(c, sel)).join('') ||
      `<p class="rail-empty">${toProcess.length || done.some(c => effDate(c) === today) ? 'No more calls today.' : 'Nothing on today. Enjoy the quiet.'}</p>`) +
    section(
      'To process',
      toProcess
        .slice()
        .sort((a, b) => effDate(b).localeCompare(effDate(a)) || byTime(a, b))
        .map(c => card(c, sel))
        .join(''),
    ) +
    section('Coming up', dayGroups(Object.keys(later).sort(), later, 'future', sel)) +
    section('Finished', dayGroups(Object.keys(past).sort().reverse(), past, 'past', sel));
}

/* ───────── "Get today's screens": read a client's Ashby Upcoming page through Robot Chrome ───────── */
/* Clients you can pull from: connected ones, or ones that already have screens. Never Carrara itself. */
const fetchClients = () =>
  state.clients.filter(
    c =>
      c.key !== 'carrara' &&
      (c.windowPort || state.day.candidates.some(x => sameClient(x, c.name))),
  );
const fetchPopoverOpen = () => !!$('#fetch-popover') && !$('#fetch-popover').hidden;

function closeFetchPopover(restoreFocus = false) {
  const popover = $('#fetch-popover'),
    button = $('[data-action="fetch-day"]');
  if (popover) popover.hidden = true;
  button?.setAttribute('aria-expanded', 'false');
  if (restoreFocus) button?.focus();
}

function railControls() {
  if (state.viewState.embed) return '';
  const choices = fetchClients();
  return `<div class="calendar-load"><div class="fetch-picker"><button class="secondary" data-action="fetch-day" aria-expanded="false" aria-controls="fetch-popover" ${state.fetching ? 'disabled' : ''}>Get today's screens</button><div id="fetch-popover" class="fetch-popover" hidden><p>Choose a client</p><label><input id="include-tomorrow" type="checkbox"> Include tomorrow</label>${choices.map(c => `<button class="secondary" data-fetch-client="${esc(c.key)}">${mark(c)}${esc(c.name)}</button>`).join('')}${choices.length ? '' : '<p>No clients configured yet.</p>'}</div></div><p id="calendar-message" role="status">${esc(state.fetchProgress)}</p>${removedLine()}</div>`;
}

/* Meetings marked "Not a screen" are off the list; this one line brings one back if it was a mistake. */
function removedLine() {
  const removed = state.day.removed || [];
  if (!removed.length) return '';
  return `<p class="removed-line">Removed, not screens: ${removed.map(r => `${esc(r.name)} <button class="text-button" data-restore-screen="${esc(r.id)}">Undo</button>`).join(' · ')}</p>`;
}

const fetchDay = {
  target: '#calendar-message',
  /* Before saving drafts: with several clients, the first click only opens the client picker. */
  before(b) {
    if (state.viewState.embed || state.fetching) return true;
    if (b.dataset.fetchClient || fetchClients().length === 1) return false;
    const popover = $('#fetch-popover');
    popover.hidden = !popover.hidden;
    b.setAttribute('aria-expanded', String(!popover.hidden));
    if (!popover.hidden) popover.querySelector('button')?.focus();
    return true;
  },
  /* After saving drafts: another pull may have started meanwhile. */
  stillWanted: () => !state.fetching,
  async run({ b, target }) {
    const client = b.dataset.fetchClient || fetchClients()[0].key,
      includeTomorrow = !!b.dataset.fetchClient && !!$('#include-tomorrow')?.checked;
    state.fetchClient = client;
    closeFetchPopover();
    state.fetching = true;
    const trigger = $('[data-action="fetch-day"]');
    if (trigger) trigger.disabled = true;
    const progress = text => message(target, (state.fetchProgress = text));
    progress('Reading Ashby…');
    /* Progress comes from the local server only; it never adds a page load in Ashby. */
    const timer = setInterval(async () => {
      try {
        progress((await api('/api/day/fetch/' + encodeURIComponent(client))).message);
      } catch {
        console.warn(
          '[fetch-day progress] Could not read progress; the next check will try again.',
        );
      }
    }, 800);
    try {
      setDay(await api('/api/day/fetch', { client, includeTomorrow }));
      await loadScripts();
      state.fetchProgress = 'Today’s screens are ready.';
    } finally {
      clearInterval(timer);
      state.fetching = false;
      render();
    }
  },
};

/* ───────── the "Job details" dialog on the flipbook ───────── */
let jobOpener = null; // the button that opened the dialog, so focus can go back to it

function jobDetails(job) {
  const facts = [
    ['Location', job.location],
    ['Comp', job.comp],
    ['Type', job.type],
    ['Department', job.department],
    ['Reports to', job.reportsTo],
  ];
  const url = /^https?:\/\//i.test(job.url || '') ? job.url : null;
  return `<header class="job-details-heading">${mark(brand(job.client))}<div><h2 id="job-title">${esc(job.title)}</h2><p>${esc(job.client)}</p></div></header>
 <dl class="job-facts">${facts.map(([label, value]) => `<div><dt>${label}</dt><dd>${esc(value || 'Not supplied')}</dd></div>`).join('')}</dl>
 <section><h3>About the role</h3><p class="job-summary">${esc(job.summary)}</p></section>
 <section><h3>What they need</h3><ul class="job-needs">${listItems(job.needs || [])}</ul></section>
 <section><h3>Interview process</h3><ol class="job-timeline">${(job.process || []).map(([stage, length, focus], i) => `<li><div><strong>${esc(stage)}</strong>${length ? ` <span class="job-length">· ${esc(length)}</span>` : ''}${i === 0 ? ' <span class="job-this-call">This call</span>' : ''}</div>${focus && !(i === 0 && focus === 'This call') ? `<p>${esc(focus)}</p>` : ''}</li>`).join('')}</ol></section>
 ${url ? `<a class="job-post" href="${esc(url)}" target="_blank" rel="noopener noreferrer">View job post ↗</a>` : ''}${job.fictional ? '<p class="job-fictional">Fictional demo</p>' : ''}`;
}

function closeJobDetails() {
  const dialog = $('#job-details');
  if (dialog?.open) dialog.close();
  jobOpener?.focus();
  jobOpener = null;
}

/* Escape closes the dialog; Tab and Shift+Tab stay inside it. Returns true when the key is handled. */
function jobDetailsKey(e) {
  const dialog = $('#job-details');
  if (!dialog?.open) return false;
  if (e.key === 'Escape') {
    e.preventDefault();
    closeJobDetails();
    return true;
  }
  if (e.key === 'Tab') {
    const items = [...dialog.querySelectorAll('button, a[href]')],
      wrapTo = e.shiftKey
        ? document.activeElement === items[0] && items.at(-1)
        : document.activeElement === items.at(-1) && items[0];
    if (wrapTo) {
      e.preventDefault();
      wrapTo.focus();
    }
  }
  return false;
}

/* ───────── saving a screen's changes, and autosaving the write-up 600 ms after the last key ───────── */
const pending = new Map(), // candidate id -> { text, timer } not yet sent
  inflight = new Map(); // candidate id -> the save that is on its way

export async function savePatch(id, patch) {
  const c = state.day.candidates.find(c => c.id === id);
  const result = await api('/api/state/' + encodeURIComponent(id), patch);
  Object.assign(c, result);
  renderRail();
  return result;
}

function scheduleDraft(c, text) {
  c.writeup = text;
  clearTimeout(pending.get(c.id)?.timer);
  const timer = setTimeout(
    () => flushOne(c.id).catch(e => message('#draft-message', e.message, true)),
    600,
  );
  pending.set(c.id, { text, timer });
  message('#draft-message', 'Saving…');
}

async function flushOne(id) {
  if (inflight.has(id)) await inflight.get(id);
  const entry = pending.get(id);
  if (!entry) return;
  clearTimeout(entry.timer);
  pending.delete(id);
  const op = savePatch(id, { writeup: entry.text });
  inflight.set(id, op);
  try {
    await op;
    if (!pending.has(id)) message('#draft-message', 'Saved locally');
  } catch (e) {
    if (!pending.has(id)) pending.set(id, entry);
    throw e;
  } finally {
    if (inflight.get(id) === op) inflight.delete(id);
  }
}

/* Sends every unsaved draft now. Called before anything that leaves or reloads the current screen. */
export const flush = () =>
  Promise.all([...new Set([...pending.keys(), ...inflight.keys()])].map(flushOne));

/* ───────── clicks ───────── */
const { editorState: E, settingsTransition: leaveEditor } = editor;

/* Buttons that move around or open things, by their data- attribute: (its value, the button).
   Checked in this order; the first attribute the button has wins. */
const buttonHandlers = {
  async restoreScreen(id) {
    await api('/api/state/' + encodeURIComponent(id), { status: 'Scheduled' });
    state.selected = id;
    setDay(await api('/api/day'));
    render();
  },
  jobDetails(_, b) {
    const job = state.jobList.find(j => j.slug === candidate()?.jobSlug);
    if (!job) return;
    jobOpener = b;
    $('#job-details-body').innerHTML = jobDetails(job);
    $('#job-details').showModal();
  },
  closeJob: closeJobDetails,
  editorChoice: choice => editor.answerEditorQuestion(choice),
  edit: key => leaveEditor(() => editor.beginEditor(key)),
  cancelEditor() {
    E.editor = null;
    render();
  },
  newPrompt: () => leaveEditor(() => editor.createPrompt()),
  newScript: () => leaveEditor(() => editor.createScript()),
  setup: kind =>
    leaveEditor(() =>
      kind === 'script' ? editor.createScript(candidate()) : editor.createPrompt(candidate()),
    ),
  editPrompt: slug =>
    leaveEditor(() => {
      editor.scopePrompts(
        state.promptData.prompts.find(p => p.slug === slug)?.client || candidate()?.client,
      );
      E.promptSlug = slug;
      navigate('prompts');
    }),
  addRole: editor.addRole,
  removeRole: (_, b) => b.closest('[data-role]').remove(),
  promptClient: client =>
    leaveEditor(() => {
      editor.scopePrompts(client);
      render();
    }),
  day(d) {
    if (!openDays.delete(d)) openDays.add(d);
    renderRail();
  },
  async page(page) {
    await flush();
    leaveEditor(() => {
      if (page === 'prompts' && state.page !== 'prompts')
        editor.scopePrompts(candidate()?.client || editor.activePromptClient().name);
      navigate(page);
    });
  },
  async select(id) {
    await flush();
    state.selected = id;
    state.fetchClient = brand(candidate().client).key;
    state.resumeView = 'resume';
    navigate('today', state.tab);
  },
  async tab(tab) {
    await flush();
    navigate('today', tab);
  },
  view(view) {
    state.resumeView = view;
    render();
  },
  async source(source) {
    await flush();
    state.source = source;
    render();
  },
  prompt: slug =>
    leaveEditor(() => {
      E.newPrompt = null;
      E.promptSlug = slug;
      render();
    }),
  scroll(id, b) {
    $('#' + id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    document.querySelectorAll('[data-scroll]').forEach(x => x.classList.toggle('active', x === b));
  },
};

/* data-action buttons: { target: status line (default #global-error), before?, stillWanted?, run }.
   Drafts are saved first, the button is disabled while it runs, and errors go to its status line. */
const ACTIONS = {
  ...screenActions,
  'fetch-day': fetchDay,
  preview: { target: '#save-message', run: () => openPreview() },
  switch: {
    target: '#global-error',
    async run() {
      state.config = await api('/api/config', { carraraEnabled: !state.config.carraraEnabled });
      render();
    },
  },
  test: {
    target: '#connection-message',
    async run({ target }) {
      state.config = await api('/api/config', settingsData());
      $('#connection-form input[name=apiKey]').value = '';
      message(target, 'Testing connection…');
      await api('/api/carrara/test', {});
      message(target, 'Connected to Carrara Ashby.');
    },
  },
};

async function runAction(name, b) {
  const action = ACTIONS[name] || {};
  if (action.before?.(b)) return;
  await flush();
  if (action.stillWanted && !action.stillWanted()) return;
  const target = action.target || '#global-error';
  b.disabled = true;
  try {
    await action.run?.({ b, c: candidate(), target });
  } catch (error) {
    message(target, error.message, true);
  } finally {
    b.disabled = false;
  }
}

document.addEventListener('click', async e => {
  if (fetchPopoverOpen() && !e.target.closest('.fetch-picker')) closeFetchPopover();
  /* A click on the dialog element itself, outside its box, is a click on the backdrop. */
  if (e.target === $('#job-details')) {
    const r = e.target.getBoundingClientRect();
    if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom)
      closeJobDetails();
    return;
  }
  const b = e.target.closest('button');
  if (!b) return;
  try {
    const hit = Object.keys(buttonHandlers).find(k => k in b.dataset);
    if (hit) return await buttonHandlers[hit](b.dataset[hit], b);
    const name = b.dataset.fetchClient ? 'fetch-day' : b.dataset.action;
    if (name) await runAction(name, b);
  } catch (error) {
    message('#global-error', error.message, true);
  }
});

/* ───────── drawing the page ───────── */
const root = $('#root');

function todayPage(c) {
  const { day, tab } = state,
    b = brand(c.client),
    todayCount = day.candidates.filter(x => effDate(x) === day.date).length,
    upcoming = day.candidates.filter(x => effDate(x) > day.date).length,
    zone = new Date().toLocaleTimeString([], { timeZoneName: 'short' }).split(' ').pop(),
    when = effDate(c);
  const dayChip =
    when !== day.date
      ? `<span class="day-chip ${when > day.date ? 'future' : 'past'}">${esc(dayLabel(when, day.date))}${when > day.date ? ' · prep' : ''}</span>`
      : '';
  return `<div class="today"><aside class="rail"><div class="rail-heading"><div class="eyebrow-house">Your day, prepared</div><h2>Today's screens</h2><small>${todayCount} today${upcoming ? ` · ${upcoming} coming up` : ''} · ${zone}</small></div><div id="rail-cards"></div>${railControls()}</aside><section class="candidate-main guest" ${brandAttrs(b)}><header class="candidate-header">${mark(b)}<div><h1>${esc(c.name)}</h1><p>${esc(c.client)} · ${esc(c.role)}</p></div>${dayChip}${statusBadge(c)}</header><nav class="folder-tabs" aria-label="Candidate workspace"><button data-tab="flipbook" class="${tab === 'flipbook' ? 'active' : ''}">Flipbook</button><button data-tab="writeup" class="${tab === 'writeup' ? 'active' : ''}">Write up</button></nav><div class="candidate-content">${tab === 'flipbook' ? flipbook(c) : writeup(c)}</div></section></div>`;
}

export function render() {
  const { day, config, page, tab, viewState } = state;
  if (!day) return;
  document.body.classList.toggle('settings-page', page === 'prompts' || page === 'carrara');
  document.body.classList.toggle('focused-view', viewState.embed && !!viewState.view);
  document
    .querySelectorAll('[data-page]')
    .forEach(b => b.classList.toggle('active', b.dataset.page === page));
  $('#switch-pill').textContent = config.carraraEnabled ? 'ON' : 'OFF';
  $('#switch-pill').classList.toggle('on', config.carraraEnabled);
  $('#date').textContent = new Date(day.date + 'T12:00:00').toLocaleDateString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  });
  if (page === 'prompts' || page === 'carrara') {
    root.innerHTML = page === 'prompts' ? editor.promptsPage() : carraraPage();
    return;
  }
  const c = candidate();
  if (!c) {
    root.innerHTML = railControls() + '<p class="empty">No screens today.</p>';
    return;
  }
  state.selected = c.id;
  if (viewState.embed && viewState.view)
    root.innerHTML = `<section class="candidate-main guest focused-content" ${brandAttrs(brand(c.client))}>${tab === 'flipbook' ? flipbook(c) : writeup(c)}</section>`;
  else {
    root.innerHTML = todayPage(c);
    renderRail();
  }
  updateWritingTimer();
}

/* ───────── wiring ───────── */
setInterval(updateWritingTimer, 1000);
$('#cancel-preview').onclick = () => $('#preview').close();

document.addEventListener('keydown', e => {
  if (e.key === 'Escape' && fetchPopoverOpen()) {
    e.preventDefault();
    closeFetchPopover(true);
    return;
  }
  if (jobDetailsKey(e)) return;
  if (e.target.id === 'add-role' && e.key === 'Enter') {
    e.preventDefault();
    editor.addRole();
  }
});

document.addEventListener('input', e => {
  if (e.target.id === 'draft') scheduleDraft(candidate(), e.target.value);
});

document.addEventListener('change', async e => {
  const t = e.target;
  try {
    if (t.dataset.check) await toggleChecklistItem(t);
    if (t.id === 'model') state.model = t.value;
    if (t.id === 'assignment-client')
      $('#role-suggestions').innerHTML = editor.roleSuggestions(t.value);
    if (t.id === 'note-preset') editor.choosePreset(t.value);
    if (t.name === 'connectionMode')
      document
        .querySelectorAll('.connection-option')
        .forEach(el => el.classList.toggle('selected', el.contains(t)));
  } catch (error) {
    message('#global-error', error.message, true);
  }
});

document.addEventListener('submit', async e => {
  if (e.target.id === 'component-form') {
    e.preventDefault();
    await editor.submitComponentForm(e.target);
  } else if (e.target.id === 'connection-form') {
    e.preventDefault();
    try {
      state.config = await api('/api/config', settingsData());
      render();
      message('#connection-message', 'Saved locally.');
    } catch (error) {
      message('#connection-message', error.message, true);
    }
  }
});

window.addEventListener('hashchange', async () => {
  try {
    await flush();
    route();
  } catch (e) {
    message('#global-error', e.message, true);
  }
});

window.addEventListener('beforeunload', e => {
  if (pending.size || inflight.size || editor.editorDirty()) {
    e.preventDefault();
    e.returnValue = '';
  }
});

async function init() {
  if (query.get('embed') === '1') document.body.classList.add('embed');
  try {
    const [day, config, clients, promptData, logs, { jobs }] = await Promise.all([
      api('/api/day'),
      api('/api/config'),
      api('/api/clients'),
      api('/api/prompts'),
      api('/api/carrara/log'),
      api('/api/jobs'),
    ]);
    Object.assign(state, { config, clients, promptData, logs, jobList: jobs });
    setDay(day);
    await loadScripts();
    route();
  } catch (e) {
    root.innerHTML = '<p class="empty">Could not open your day. Reload to try again.</p>';
    message('#global-error', e.message, true);
  }
}
init();
