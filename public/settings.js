// Settings (/setup#manage): the next step to take, whether everything works, this computer's
// checklist ("Check this computer", also on the wizard's welcome page), and one client at a time
// with its jobs. Buttons carry data-act, which names their handler below.
import { $, api, esc, autoTimes, fmt12, removeSampleData, copyText, options } from './common.js';
import {
  S,
  STEP,
  renderWizard,
  atsPrompt,
  lookCard,
  watchLogoLink,
  previewTimes,
} from './setup.js';

export const CONNECT_HELP =
  "Open <b>claude.ai</b>, then <b>Settings</b>, then <b>Connectors</b>. Find <b>Ashby</b> (the official one) and click <b>Connect</b>. Sign in to Carrara's Ashby when it asks. Then click <b>Check again</b>.";
const OPEN_CONNECTORS =
  '<a class="st-btn" href="https://claude.ai/settings/connectors" target="_blank" rel="noopener">Open connectors</a>';

/* ───────── building blocks: a status row, a chip, a button ───────── */
const chip = (kind, text) => `<span class="st-chip ${kind}">${esc(text)}</span>`;

/* One "Is everything working?" row: icon, title, help, a chip (in the row's own kind) and buttons
   on the side, and a "What's this?" note. */
const stRow = o =>
  `<div class="st-row"><div class="st-ico ${o.kind}">${o.ico}</div><div class="st-main"><div class="st-title">${o.title}</div><div class="st-help">${o.help}</div>${o.extra || ''}${o.why ? `<details class="st-why"><summary>What's this?</summary><p>${o.why}</p></details>` : ''}</div><div class="st-side">${chip(o.kind, o.chip)}${(o.actions || []).join('')}</div></div>`;

const btn = (act, label, data = '', cls = '') =>
  `<button type="button" class="st-btn ${cls}" data-act="${act}" ${data}>${label}</button>`;

/* A row that is on (✓, good) or off (○, idle). */
const onOffRow = (on, o) =>
  stRow({ kind: on ? 'good' : 'idle', ico: on ? '✓' : '○', chip: on ? 'On' : 'Off', ...o });

const keyRole = (c, j) => `data-key="${esc(c.key)}" data-role="${esc(j.role)}"`;

/* ───────── the Ashby connector row (Settings and the wizard's record step) ───────── */
const CONNECTOR_TITLE = "Ashby connector (for Carrara's Ashby)";

/* Fills `into` with the Ashby connector's state, checking through Claude Code. */
export async function loadConnector(into) {
  const el = $(into);
  if (!el) return;
  el.innerHTML = stRow({
    kind: 'idle',
    ico: '…',
    title: CONNECTOR_TITLE,
    help: 'Checking…',
    chip: 'Checking',
  });
  const r = await api('/api/setup/connectors', {}).catch(() => ({
    checked: false,
    ashby: { state: 'missing' },
  }));
  const st = r.ashby?.state,
    good = st === 'connected';
  el.innerHTML = stRow({
    kind: good ? 'good' : 'warn',
    ico: good ? '✓' : '!',
    title: CONNECTOR_TITLE,
    help: good
      ? "Connected. The app can add candidates and match jobs in Carrara's Ashby."
      : st === 'needs-auth'
        ? 'Found, but it needs you to sign in. ' + CONNECT_HELP
        : r.checked === false
          ? "Couldn't check. Is Claude Code installed? Then click Check again."
          : "Not connected yet. Without it, nothing can be saved to Carrara's Ashby. " +
            CONNECT_HELP,
    chip: good ? 'Connected' : 'Not connected',
    actions: [
      good ? '' : OPEN_CONNECTORS,
      '<button type="button" class="st-btn" id="connagain">Check again</button>',
    ],
    why: "Candidates and write-ups are saved to Carrara's Ashby through your own Claude account. Each person connects the Ashby connector once.",
  });
  el.querySelector('#connagain').onclick = () => loadConnector(into);
}

/* ───────── "Check this computer": everything Daily Screens needs, each with the exact fix ───────── */
/* Starts Claude Code's own browser sign-in, then checks every 3 seconds (for up to 3 minutes) whether it worked. */
async function signInFlow(msgEl, onDone) {
  const say = t => {
    if (msgEl) msgEl.textContent = t;
  };
  say('Opening your browser. Approve the sign-in there, then come back. This page will notice.');
  try {
    await api('/api/setup/claude-sign-in', {});
  } catch (e) {
    return say(e.message);
  }
  const start = Date.now();
  clearInterval(S.signTimer);
  S.signTimer = setInterval(async () => {
    try {
      if ((await api('/api/setup/claude-status', {})).loggedIn) {
        clearInterval(S.signTimer);
        say('Signed in ✓');
        return onDone(true);
      }
    } catch {
      console.warn('[claude-sign-in] Could not check the sign-in yet; trying again.');
    }
    if (Date.now() - start > 180000) {
      clearInterval(S.signTimer);
      say('Still waiting. If no browser tab opened, use the Terminal steps below.');
      onDone(false);
    }
  }, 3000);
}

const ICON = { ok: '✓', warn: '!', fail: '✕' };

function checkRow(c) {
  const ok = c.status === 'ok';
  const buttons =
    c.action === 'sign-in'
      ? '<button type="button" class="st-btn primary" data-doc="sign">Sign in</button><div class="st-signmsg" data-docmsg></div>'
      : /-connector$/.test(c.id) && !ok && c.state !== 'error'
        ? OPEN_CONNECTORS
        : '';
  return `<div class="ready-row ${ok ? 'ok' : 'warn'}" data-check="${esc(c.id)}" data-status="${esc(c.status)}"><i>${ICON[c.status]}</i><div><b>${esc(c.title)}</b><span>${esc(c.detail)}</span>${ok ? '' : `<div class="doc-fix">${esc(c.fix || '').trim()}</div>`}</div>${buttons}</div>`;
}

export async function loadDoctor(sel, machineOnly = false) {
  const box = $(sel);
  if (!box) return;
  box.className = 'muted';
  box.textContent = 'Checking this computer…';
  let r;
  try {
    r = await api('/api/setup/doctor', { machineOnly });
  } catch {
    box.textContent = "Couldn't check this computer. You can still continue.";
    return;
  }
  box.className = '';
  box.innerHTML = `<div class="doc-sum ${r.ok ? 'ok' : 'bad'}" role="status">${esc(r.summary)}</div>${r.checks.map(checkRow).join('')}<div style="margin-top:10px"><button type="button" class="st-btn" data-doc="again">Check again</button></div>`;
  box.querySelector('[data-doc=again]').onclick = () => loadDoctor(sel, machineOnly);
  const sign = box.querySelector('[data-doc=sign]');
  if (sign)
    sign.onclick = e => {
      e.target.disabled = true;
      signInFlow(box.querySelector('[data-docmsg]'), ok => {
        if (ok) loadDoctor(sel, machineOnly);
        else e.target.disabled = false;
      });
    };
}

/* ───────── the rows of "Is everything working?" ───────── */
/* The one thing to do next: sign in to Claude Code, connect a client's Ashby, or add a job's script or questions. */
function nextStep({ real, mine, wins, jobsOf }) {
  if (S.claudeOk === false)
    return S.claudeMissing
      ? {
          text: "Claude Code isn't installed",
          help: 'Daily Screens uses it to read résumés and write your feedback. Ask Claude Code to install it.',
          btn: '',
        }
      : {
          text: 'Claude Code needs you to sign in',
          help: "Without it, Daily Screens can't read résumés or write your feedback. One click, then approve in your browser.",
          btn: btn('claudesignin', 'Sign in', '', 'primary'),
        };
  const unconnected = real.find(
    c => (c.ats || 'ashby') === 'ashby' && wins[c.key]?.signedIn !== true,
  );
  if (unconnected)
    return {
      text: `Connect ${esc(unconnected.name)}'s Ashby`,
      help: 'You sign in once, in a separate window. That lets Daily Screens read your screens.',
      btn: btn('connect', 'Connect', `data-key="${esc(unconnected.key)}"`, 'primary'),
    };
  for (const c of mine)
    for (const j of jobsOf(c)) {
      if (!j.sc)
        return {
          text: `Add your interview script for ${esc(j.role)}`,
          help: `This is what shows on the left of your flipbook for ${esc(c.name)}.`,
          btn: btn('script', 'Add script', keyRole(c, j), 'primary'),
        };
      if (!j.pr)
        return {
          text: `Add the feedback questions for ${esc(j.role)}`,
          help: "Daily Screens writes your feedback as an answer to each question on the client's form.",
          btn: btn('format', 'Add questions', keyRole(c, j), 'primary'),
        };
    }
  return null;
}

function nextStepBanner(next) {
  return next
    ? `<div class="st-next"><div class="st-next-tag">NEXT STEP</div><div class="st-next-main"><b>${next.text}</b><span>${next.help}</span></div>${next.btn}</div>`
    : `<div class="st-next ok"><div class="st-next-tag">ALL SET</div><div class="st-next-main"><b>You're set up.</b><span>Nothing needs your attention. Daily Screens is ready for your next screen.</span></div></div>`;
}

function claudeRow() {
  const ok = S.claudeOk,
    needsSignIn = ok === false && !S.claudeMissing;
  const [kind, ico, chipText] =
    ok === true
      ? ['good', '✓', 'Signed in']
      : ok === false
        ? ['warn', '!', S.claudeMissing ? 'Not installed' : 'Needs sign-in']
        : ['idle', '○', 'Not checked yet'];
  return stRow({
    kind,
    ico,
    title: 'Claude Code',
    help: S.claudeMissing
      ? 'Not installed on this computer. Ask Claude Code (in the Claude app) to install it for you.'
      : 'Reads résumés and writes your feedback, using your own Claude sign-in.',
    chip: chipText,
    actions: [
      needsSignIn ? btn('claudesignin', 'Sign in', '', 'primary') : '',
      btn('claudecheck', S.claudeChecking ? 'Checking…' : 'Check'),
    ],
    extra: needsSignIn
      ? '<div id="signmsg" class="st-signmsg"></div><details class="st-why"><summary>Prefer Terminal?</summary><ol class="st-steps"><li>Open the <b>Terminal</b> app.</li><li>Type <code>claude</code> and press Return.</li><li>Type <code>/login</code> and sign in.</li><li>Come back here and click <b>Check</b>.</li></ol></details>'
      : '',
    why: 'Daily Screens runs on your laptop and borrows your Claude Code sign-in to do its thinking. Nothing is sent anywhere except to your own Claude. If your sign-in expires, this row turns orange and one click signs you back in. Signing in opens your browser; Daily Screens never sees your password.',
  });
}

/* A client's Robot Chrome window, as a row. */
function clientAshbyRow(c, w) {
  const key = `data-key="${esc(c.key)}"`,
    name = esc(c.name);
  if ((c.ats || 'ashby') !== 'ashby')
    return stRow({
      kind: 'idle',
      ico: '–',
      title: `${name}'s Ashby`,
      help: `Auto-fill is built for Ashby. ${name} uses ${esc(c.ats)}.`,
      chip: 'Not built yet',
      actions: [btn('atsprompt', 'Copy prompt for Claude Code', key)],
      why: `Your flipbook and write-ups already work with ${esc(c.ats)}. Filling the form automatically needs Claude Code to add support. The button copies the exact request to give it.`,
    });
  const [kind, ico, text] =
    w.signedIn === true
      ? ['good', '✓', 'Connected']
      : w.open && w.signedIn === false
        ? ['warn', '!', 'Needs sign-in']
        : w.open
          ? ['warn', '•', 'Window open. Click Connect to check']
          : ['idle', '○', 'Not connected'];
  return stRow({
    kind,
    ico,
    title: `${name}'s Ashby`,
    help: 'Lets Daily Screens read your screens and fill the feedback form.',
    chip: text,
    actions: [btn('connect', w.signedIn === true ? 'Reconnect' : 'Connect', key)],
    why: `Daily Screens uses a separate Chrome window (called <b>Robot Chrome</b>) that only it uses. You sign in to ${name}'s Ashby in it once, with your own login. It reads your screens and types your feedback, and it <b>never clicks Submit</b>. Your regular Chrome is never touched.`,
  });
}

function autoCheckRow(a) {
  return onOffRow(a.enabled, {
    title: 'Automatic checks',
    help: a.enabled
      ? `Looks for new screens at about ${esc(a.times.map(fmt12).join(', '))}, on weekdays.`
      : "Off. You click Get today's screens yourself.",
    actions: [
      btn('toggleauto', a.enabled ? 'Turn off' : 'Turn on'),
      btn('edittimes', 'Change times'),
    ],
    extra: S.editTimes
      ? `<div class="st-inline"><label>First check <input type="time" id="stt0" value="${esc(a.times[0] || '07:00')}"></label><label>Checks a day <select id="stn">${options([2, 3, 4, 5], a.times.length)}</select></label><span id="stprev" class="muted"></span>${btn('savetimes', 'Save', '', 'primary')}</div>`
      : '',
    why: "Each check reads your clients' Ashby for screens that have been added. It happens a few minutes after the set time (a little random on purpose), on weekdays only. It only works while Daily Screens is running and your laptop is awake.",
  });
}

function afterCallRow(ac, cfg) {
  return onOffRow(ac.fetch || ac.draft, {
    title: 'After each call',
    help: `${ac.fetch ? 'Fetches your transcript' : "Doesn't fetch your transcript"}${ac.draft ? ' and drafts your feedback' : ac.fetch ? ", but doesn't draft" : ''}.`,
    actions: [
      btn('aftercall', ac.fetch ? 'Stop fetching' : 'Fetch transcripts', 'data-turn="fetch"'),
      btn('aftercall', ac.draft ? 'Stop drafting' : 'Draft my feedback', 'data-turn="draft"'),
    ],
    why: `About 10 minutes after a call ends, Daily Screens can get your transcript from ${esc(cfg.noteTakerName || 'your note-taker')} and write a first draft of your feedback for you to review. Nothing is sent anywhere. Drafting uses a little of your Claude plan for each screen.`,
  });
}

function carraraRow(cfg) {
  const on = cfg.carraraEnabled;
  return onOffRow(on, {
    title: "Record in Carrara's Ashby",
    help: "Keeps a copy of each write-up as a note in <b>Carrara's own Ashby</b>, not a client's.",
    actions: [`<a class="st-btn" href="/#tab=carrara">${on ? 'Open settings' : 'Set up'}</a>`],
    why: "This is separate from the client's feedback form. It gives the team a record that outlasts any laptop. You preview and confirm every save, and nothing is sent without that.",
  });
}

/* ───────── clients and their jobs ───────── */
/* Carrara names jobs "[Client] Title". Compare the title only, ignoring level words, so "Senior Software Engineer" finds "[January] Software Engineer". */
const coreTitle = t =>
  String(t || '')
    .replace(/^\s*\[[^\]]*\]\s*/, '')
    .toLowerCase()
    .replace(/\b(senior|sr|staff|lead|principal|junior|jr)\b/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

/* Picking which Carrara job a client's role adds candidates to. Suggests the closest match; never creates a job. */
function carPicker(sel, j) {
  const p = S.carPick;
  if (!p || p.key !== sel.key || p.role !== j.role) return '';
  if (!p.jobs)
    return `<div class="st-car"><span class="muted">${esc(p.msg || "Loading Carrara's jobs…")}</span></div>`;
  const mine = x =>
    new RegExp('^\\s*\\[' + sel.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\]', 'i').test(
      x.title,
    );
  const list = [...p.jobs].sort((x, y) => mine(y) - mine(x) || x.title.localeCompare(y.title));
  const want = [j.role, ...(j.roles || [])].map(coreTitle);
  const found =
    list.find(x => mine(x) && want.includes(coreTitle(x.title))) ||
    list.find(x => want.includes(coreTitle(x.title)));
  const cur = j.cj?.id || found?.id || '',
    choices = options(
      list,
      cur,
      x => x.id,
      x => x.title,
    );
  return `<div class="st-car"><label>Which Carrara job is this role? <select id="carsel"><option value="">Choose a job…</option>${choices}</select></label>
  ${btn('savecar', 'Save match', keyRole(sel, j), 'primary')} ${j.cj ? btn('clearcar', 'Remove match', keyRole(sel, j)) : ''} ${btn('carjob', 'Refresh list', keyRole(sel, j))}
  ${cur ? '' : `<div class="help">There's no job for <b>${esc(j.role)}</b> in Carrara's Ashby. The app never creates jobs, so create it there first (Jobs, then New job, named like <b>[${esc(sel.name)}] ${esc(j.role)}</b>), then click <b>Refresh list</b>.</div>`}</div>`;
}

function jobCard(sel, j) {
  const saved = x => (x ? chip('good', 'Saved') : chip('warn', 'Missing'));
  return `<div class="st-job"><div class="st-job-title">${esc(j.role)}</div><div class="st-job-parts">
     <div><span>Interview script</span>${saved(j.sc)}${btn('script', j.sc ? 'Edit' : 'Add', keyRole(sel, j))}</div>
     <div><span>Feedback questions</span>${saved(j.pr)}${btn('format', j.pr ? 'Edit' : 'Add', keyRole(sel, j))}</div>
     <div><span>Carrara job <i class="st-tip" tabindex="0" title="Candidates you pull for this role are added to this job in Carrara's Ashby. The app never creates a job. If it isn't there, create it in Carrara's Ashby first (Jobs, then New job), then match it here.">?</i></span>${j.cj ? chip('good', j.cj.title) : chip('warn', 'Not matched')}${btn('carjob', j.cj ? 'Change' : 'Match', keyRole(sel, j))}</div></div>${carPicker(sel, j)}</div>`;
}

const logoOf = c => (c.logo ? c.logo + '?v=' + (S.lv || 0) : '');

/* Color, logo and removing the client, folded under "Look and more". */
function lookAndMore(sel) {
  const key = `data-key="${esc(sel.key)}"`,
    name = esc(sel.name);
  return `<details class="st-more" ${S.lookOpen === sel.key ? 'open' : ''}><summary>Look and more</summary><div class="st-more-body">
     <p class="st-sub">How ${name} looks in your app. Paste a link to their logo (right-click it on their website, choose Copy image address), pick a color, and check the preview before you save.</p><div id="lookprev" class="lp-box">${lookCard(sel.name, sel.color, logoOf(sel))}</div>
     <div class="st-inline"><label>Color <input type="color" id="stcol" value="${esc(sel.color)}"></label><label>Logo link <input type="text" id="stlogo" placeholder="${sel.logo ? 'A new link replaces the current logo' : 'https://…'}" size="30"></label>${btn('savebrand', 'Save look', key)}</div><p id="lookmsg" class="st-msg ${S.lookMsg?.bad ? 'bad' : ''}" role="status">${esc(S.lookMsg?.t || '')}</p>
     <div class="st-danger"><b>Remove ${name}</b><span>Takes it, its jobs, scripts and feedback questions out of the app. Your saved screens and write-ups stay, and a copy is kept. It never touches ${name}'s Ashby.</span>${btn('rmclient', 'Remove ' + name + '…', key, 'danger')}</div></div></details>`;
}

function clientDetail(sel, jobsOf) {
  if (!sel) return '<p class="muted">Add your first client to get started.</p>';
  return `<div class="st-client" style="--c:${esc(sel.color)}"><div class="st-client-head"><span class="st-dot"></span><h3>${esc(sel.name)}</h3></div>
   <p class="st-sub">One job per role you recruit for. Each job has its own interview script and its own list of feedback questions.</p>
   ${
     jobsOf(sel)
       .map(j => jobCard(sel, j))
       .join('') || '<p class="muted">No jobs yet.</p>'
   }
   ${btn('addjob', '+ Add a job for ' + esc(sel.name), `data-key="${esc(sel.key)}"`, 'primary')}
   ${lookAndMore(sel)}</div>`;
}

/* ───────── what each Settings button (data-act) does ───────── */
/* Each handler gets { b, c, role, ctx }: the button, its client (data-key), its role (data-role),
   and what Settings loaded. Settings is redrawn after each one unless it returns STAY. */
const STAY = Symbol('stay');
const plural = (n, word) => n && `${n} ${word}${n === 1 ? '' : 's'}`;
const matchesJob = (c, role) => x => x.client === c.name && (x.roles || []).includes(role);

/* Opens a wizard step for this client and job, prefilled. */
const openStep = (step, c, job, edit = S.edit) => {
  Object.assign(S, { client: c, job, i: step, edit });
  renderWizard();
  return STAY;
};
const jobFor = role => ({ role, slug: '', needs: '', summary: '' });

const handlers = {
  selclient({ b }) {
    S.sel = b.dataset.key;
  },

  /* Carrara job matching */
  async carjob({ c, role }) {
    S.carPick = { key: c.key, role, jobs: null };
    showManage();
    try {
      S.carPick.jobs = (await api('/api/setup/carrara-jobs', {})).jobs;
    } catch (e) {
      S.carPick = { key: c.key, role, jobs: null, msg: e.message };
    }
  },
  async savecar({ c, role }) {
    const pick = $('#carsel');
    if (!pick.value) return (alert('Choose the Carrara job first.'), STAY);
    await api('/api/setup/job-carrara', {
      client: c.name,
      role,
      jobId: pick.value,
      jobTitle: pick.selectedOptions[0].textContent,
    });
    S.carPick = null;
  },
  async clearcar({ c, role }) {
    await api('/api/setup/job-carrara', { client: c.name, role });
    S.carPick = null;
  },

  /* Claude Code */
  claudesignin({ b }) {
    b.disabled = true;
    signInFlow($('#signmsg'), ok => {
      if (!ok) return (b.disabled = false);
      S.claudeOk = true;
      showManage();
    });
    return STAY;
  },
  async claudecheck({ b }) {
    S.claudeChecking = true;
    b.textContent = 'Checking…';
    b.disabled = true;
    const r = await api('/api/setup/check-claude', {});
    S.claudeChecking = false;
    S.claudeOk = !!r.ok;
  },

  /* Automatic checks and after-call drafts */
  toggleauto: ({ ctx }) => api('/api/autopull', { enabled: !ctx.autoCheck.enabled }),
  edittimes() {
    S.editTimes = !S.editTimes;
  },
  async savetimes() {
    await api('/api/autopull', { times: autoTimes($('#stt0').value || '07:00', +$('#stn').value) });
    S.editTimes = false;
  },
  /* Drafting needs the transcript: turning fetch off turns drafting off, turning drafting on turns fetch on. */
  aftercall({ b, ctx: { afterCall: ac } }) {
    const turn = b.dataset.turn,
      on = !ac[turn],
      afterCall =
        turn === 'fetch'
          ? { fetch: on, draft: on && ac.draft }
          : { draft: on, fetch: on || ac.fetch };
    return api('/api/autopull', { afterCall });
  },

  /* A client's Ashby */
  async connect({ b, c }) {
    b.disabled = true;
    b.textContent = 'Opening…';
    await api('/api/window/' + c.key + '/open', {});
  },
  async atsprompt({ b, c }) {
    S.client = c;
    await copyText(atsPrompt(c), b, () => alert(atsPrompt(c)));
    return STAY;
  },
  async savebrand({ b, c }) {
    const url = $('#stlogo').value.trim();
    b.disabled = true;
    b.textContent = 'Saving…';
    const r = await api('/api/setup/client-brand', {
      client: c.name,
      color: $('#stcol').value,
      logoUrl: url || undefined,
    });
    Object.assign(S, { lookOpen: c.key, lookScroll: 1, lv: Date.now() });
    S.lookMsg =
      url && r.logoFound === false
        ? {
            bad: 1,
            t: "Color saved, but I couldn't download a logo from that link. Try another: right-click the logo on their website and choose Copy image address.",
          }
        : {
            t: url
              ? 'Saved. This logo and color are now used for ' + c.name + ' everywhere in the app.'
              : 'Saved.',
          };
  },

  /* Clients and sample data. Removing always asks first and says what goes. */
  rmsample: async () => (await removeSampleData()) || STAY,
  addclient: () => openStep(STEP.client, null, null, true),
  async rmclient({ c }) {
    const info = await api('/api/setup/remove-client', { client: c.name });
    const parts = [
      plural(info.jobs, 'job'),
      plural(info.scripts, 'script'),
      plural(info.prompts, 'feedback prompt'),
    ].filter(Boolean);
    const kept = info.screensKept
      ? `The ${plural(info.screensKept, 'screen')} and write-ups you've already saved stay.\n`
      : '';
    if (
      !confirm(
        `Remove ${c.name}?\n\nThis takes ${parts.length ? parts.join(', ') : 'the client'} out of the app.\n${kept}A copy of what's removed is kept in your data/removed folder, so nothing is lost for good.\nIt doesn't touch ${c.name}'s Ashby.`,
      )
    )
      return STAY;
    await api('/api/setup/remove-client', { client: c.name, confirm: true });
    S.sel = null;
  },

  /* Jobs: these open the matching wizard step, prefilled */
  addjob: ({ c }) => openStep(STEP.job, c, null),
  script({ c, role, ctx }) {
    const sc = ctx.scripts.find(matchesJob(c, role));
    S.script = { text: sc ? sc.text.replace(/^---[\s\S]*?---\s*/, '') : '' };
    return openStep(STEP.script, c, jobFor(role));
  },
  format({ c, role, ctx }) {
    const out = ctx.prompts.find(matchesJob(c, role))?.instructions.split(/^## Output\s*$/m)[1];
    S.format = {
      fields: [...(out || '').matchAll(/^## (.+)$/gm)].map(m => m[1]).join('\n'),
      rules: '',
    };
    return openStep(STEP.format, c, jobFor(role));
  },
};

/* ───────── drawing Settings ───────── */
export async function showManage() {
  S.edit = true;
  clearInterval(S.pollTimer);
  S.i = -1;
  $('#steps').innerHTML =
    '<div class="on"><b>⚙</b>Settings</div><div><a href="/" style="color:inherit">← Back to my day</a></div><div><a href="/setup" style="color:inherit">★ Run the setup wizard</a></div><div id="ver" class="muted" style="font-size:13px"></div>';
  $('#skip').hidden = false;
  $('#card').innerHTML = '<div class="st"><p class="lead">Loading…</p></div>';
  const [clients, { jobs }, { scripts }, { prompts }, auto, cfg, setup, claude] = await Promise.all(
    [
      api('/api/clients'),
      api('/api/jobs'),
      api('/api/scripts'),
      api('/api/prompts'),
      api('/api/autopull'),
      api('/api/config'),
      api('/api/setup'),
      api('/api/setup/claude-status', {}).catch(() => ({})),
    ],
  );
  /* Keeps a known "signed in" unless Claude Code now says otherwise; "unknown" keeps the last answer. */
  if (S.claudeOk !== true || claude.loggedIn === false)
    S.claudeOk = claude.missing ? false : claude.loggedIn || (claude.unknown ? S.claudeOk : false);
  S.claudeMissing = !!claude.missing;
  $('#ver').textContent = 'Daily Screens v' + setup.version;
  const real = clients.filter(c => !c.sample && c.key !== 'carrara'),
    sample = clients.filter(c => c.sample),
    mine = real.length ? real : sample; // with only the made-up client, show it so you can see how a client looks
  const wins = {};
  await Promise.all(
    real.map(async c => {
      wins[c.key] = await api('/api/window/' + c.key).catch(() => ({
        open: false,
        signedIn: false,
      }));
    }),
  );
  if (!mine.some(c => c.key === S.sel)) S.sel = mine[0]?.key;
  const sel = mine.find(c => c.key === S.sel);
  const jobsOf = c =>
    jobs
      .filter(j => j.client === c.name)
      .map(j => {
        const role = j.roles?.[0] || j.title;
        return {
          role,
          cj: j.carraraJob,
          sc: scripts.find(matchesJob(c, role)),
          pr: prompts.find(matchesJob(c, role)),
        };
      });
  const pills = mine
    .map(
      c =>
        `<button type="button" class="st-pill ${c.key === S.sel ? 'on' : ''}" style="--c:${esc(c.color)}" data-act="selclient" data-key="${esc(c.key)}">${esc(c.name)}${c.sample ? ' (sample)' : ''}</button>`,
    )
    .join('');
  $('#card').innerHTML =
    `<div class="st"><header class="st-head"><h1>Settings</h1><p>Set things up once. Daily Screens does the rest. Anything unclear has a <b>What's this?</b> under it.</p></header>
  ${nextStepBanner(nextStep({ real, mine, wins, jobsOf }))}
  <section class="st-block"><h2>Is everything working?</h2><p class="st-sub">Green means ready. Anything else has a button that fixes it.</p><div class="st-rows">${claudeRow()}${real.map(c => clientAshbyRow(c, wins[c.key] || {})).join('')}${autoCheckRow(auto.config)}${afterCallRow(auto.afterCall, cfg)}${carraraRow(cfg)}<div id="ashbyconn"></div></div></section>
  <section class="st-block"><h2>Check this computer</h2><p class="st-sub">Claude Code, Chrome, your connectors and each client's Ashby, with the exact fix for anything missing.</p><div id="doctor"></div></section>
  <section class="st-block"><h2>Your clients and jobs</h2><div class="st-pills">${pills}${btn('addclient', '+ Add a client', '', 'ghost')}</div>${clientDetail(sel, jobsOf)}</section>
  ${sample.length && real.length ? `<section class="st-block st-sample"><b>Sample data is still here</b> (${sample.map(x => esc(x.name)).join(', ')}). ${btn('rmsample', 'Remove sample data')}</section>` : ''}</div>`;

  loadConnector('#ashbyconn');
  loadDoctor('#doctor');
  if (S.lookScroll) {
    S.lookScroll = 0;
    $('details.st-more')?.scrollIntoView({ block: 'center' });
  }

  /* Live preview while editing the client's look. */
  const look = sel || mine[0];
  if ($('#stlogo'))
    watchLogoLink({
      input: '#stlogo',
      msg: '#lookmsg',
      box: '#lookprev',
      color: '#stcol',
      okText: 'This is how it will look. Click Save look to keep it.',
      look: pic => [look.name, $('#stlogo').value.trim() ? pic || '' : logoOf(look)],
    });
  /* "→ 7:00 AM, 10:00 AM, …" next to the times being edited. */
  if ($('#stt0')) previewTimes('#stt0', '#stn', t => ($('#stprev').textContent = '→ ' + t));

  const ctx = { autoCheck: auto.config, afterCall: auto.afterCall, scripts, prompts };
  document.querySelectorAll('#card [data-act]').forEach(b => {
    b.onclick = async () => {
      const handler = handlers[b.dataset.act];
      if (!handler) return;
      try {
        const c = mine.find(c => c.key === b.dataset.key);
        if ((await handler({ b, c, role: b.dataset.role, ctx })) !== STAY) showManage();
      } catch (e) {
        alert(e.message);
        showManage();
      }
    };
  });
}
