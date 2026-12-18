// The Write up tab (where the screen stands, the transcript, the drafted feedback, getting it into
// Ashby), what its buttons do, and the Carrara Ashby page with the save preview.
import { $, api, message, esc, newTab, statusP, listItems } from './common.js';
import { endsAt, isSubmitted, finishSteps } from './metrics.js';
import { state, render, candidate, setDay, flush, savePatch } from './app.js';
import { roleBanner } from './flipbook.js';
import { editorState } from './prompts.js';

const writing = new Map(), // candidate id -> when Claude started writing
  expandedTranscripts = new Set(),
  editingDraft = new Set(),
  justWritten = new Set();

/* Renders a write-up's markdown-ish text: "## " headings, signal lines, (+)/(–) lines, and plain lines. */
function docView(text) {
  const out = [];
  let lines = [];
  const flushLines = () => {
    if (lines.length) out.push(`<p>${lines.join('<br>')}</p>`);
    lines = [];
  };
  for (const raw of String(text || '').split(/\r?\n/)) {
    const line = raw.trimEnd(),
      heading = line.match(/^##\s+(.*)$/),
      signal = line.match(/^(Interesting|Not interesting|Unclear):\s*(.*)$/),
      plusMinus = line.match(/^\((\+|–|-)\)/);
    if (!heading && !signal && !plusMinus && line.trim()) {
      lines.push(esc(line));
      continue;
    }
    flushLines();
    if (heading) out.push(`<h3>${esc(heading[1])}</h3>`);
    else if (signal)
      out.push(
        `<p class="sig sig-${signal[1] === 'Interesting' ? 'good' : signal[1] === 'Unclear' ? 'unclear' : 'bad'}"><b>${signal[1]}</b> ${esc(signal[2])}</p>`,
      );
    else if (plusMinus)
      out.push(`<p class="${plusMinus[1] === '+' ? 'pos' : 'neg'}">${esc(line)}</p>`);
  }
  flushLines();
  return out.join('');
}

/* The five steps of a screen; `states` is one of done / now / todo per step. */
const stepper = (transcriptStep, states) =>
  `<ol class="wu-steps">${[
    'Call done',
    transcriptStep,
    'Feedback drafted',
    'You review',
    'Into Ashby',
  ]
    .map((label, i) => {
      const s = states.split(' ')[i];
      return `<li class="${s}"><i>${s === 'done' ? '✓' : s === 'now' ? '●' : '○'}</i>${esc(label)}</li>`;
    })
    .join('')}</ol>`;

const sentence = text => esc(text).replace(/[.!?]*$/, '.');
const clock = d => d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });

/* What the automatic after-call fetch is doing for this screen, in one sentence. */
function autoLine(c) {
  const a = c.auto || {},
    ends = endsAt(c),
    src = esc(state.config.noteTakerName || 'your note-taker');
  if (state.config.afterCall?.fetch === false || !ends || c.fictional)
    return `Fetch the transcript from ${src} or paste it in below. Then Claude drafts your feedback.`;
  const ready = new Date(+ends + 600000);
  if (new Date() < ready)
    return `Daily Screens will look for it in ${src} about 10 minutes after your call ends (around ${clock(ready)}), then draft your feedback for you to review. Or fetch it or paste it below any time.`;
  if (a.error)
    return `${sentence(a.error)} ${a.tries >= 6 ? 'I stopped trying, so fetch it or paste it below.' : "I'll try again in a few minutes. Or fetch it or paste it below."}`;
  return `Looking for your transcript in ${src}…`;
}

/* The drafted card's headline and the line under it: by status once it is final, filled or in
   Ashby, before that by who drafted it. */
const HERO = {
  Confirmed: first => [
    `Done. ${first}'s feedback is in Ashby.`,
    'Ashby shows your score on the interview, so it went through.',
  ],
  'In Ashby': first => [
    `${first}'s feedback is marked submitted.`,
    'The app checks Ashby for your score on the interview to confirm it went through.',
  ],
  Filled: first => [
    `${first}'s feedback is filled in. Read it, then submit.`,
    "It's typed into the Ashby form. You read it, you submit it.",
  ],
  Final: first => [
    `${first}'s feedback is final.`,
    "Marked final. Send it into Ashby whenever you're ready.",
  ],
  auto: (first, client) => [
    `${first}'s feedback is ready for your review.`,
    `The call ended, your transcript came in from ${esc(state.config.noteTakerName || 'your note-taker')}, and Claude drafted your ${client} feedback. Nothing has been sent anywhere. Read it, change anything, then send it to Ashby.`,
  ],
  drafted: (first, client) => [
    `Nice work. ${first}'s feedback is ready.`,
    `Your screen is complete and the transcript has been processed. Your ${client} feedback is drafted below. Read it, change anything, then send it to Ashby.`,
  ],
};

function draftedHero(c, first) {
  const { status, autoDrafted } = c;
  const [head, sub] = (HERO[status] || HERO[autoDrafted ? 'auto' : 'drafted'])(
    first,
    esc(c.client),
  );
  const review = ['Final', 'Filled', 'In Ashby', 'Confirmed'].includes(status) ? 'done' : 'now',
    ashby = isSubmitted(c) ? 'done' : status === 'Filled' ? 'now' : 'todo',
    pop = justWritten.has(c.id);
  const confetti = pop
    ? `<div class="wu-confetti" aria-hidden="true">${Array.from({ length: 22 }, (_, i) => `<span style="--i:${i}"></span>`).join('')}</div>`
    : '';
  return `<section class="wu-hero done ${pop ? 'pop' : ''}">${confetti}<div class="wu-badge">✓</div><div class="wu-body"><div class="wu-eyebrow">${autoDrafted && status === 'Drafted' ? 'DRAFTED FOR YOU' : 'SCREEN COMPLETE'}</div><h2>${head}</h2><p>${sub}</p>${stepper('Transcript processed', `done done done ${review} ${ashby}`)}</div></section>`;
}

/* The big card at the top: writing now, drafted, transcript ready, or waiting for the conversation. */
function wuHero(c, p) {
  const first = esc(c.firstName || c.name.split(' ')[0]);
  if (writing.has(c.id))
    return `<section class="wu-hero working"><div class="wu-badge">✍️</div><div><div class="wu-eyebrow">WRITING</div><h2>Writing ${first}'s feedback…</h2><p>Claude is reading the transcript and drafting your ${esc(c.client)} feedback. <span id="writing-timer"></span></p></div></section>`;
  if (c.writeup) return draftedHero(c, first);
  if (c.transcript)
    return `<section class="wu-hero ready"><div class="wu-badge">📝</div><div class="wu-body"><div class="wu-eyebrow">TRANSCRIPT READY</div><h2>Ready to write ${first} up.</h2><p>The transcript is in. ${c.auto?.error ? sentence(c.auto.error) + ' ' : ''}One click and Claude drafts your ${esc(c.client)} feedback from it, in your format.</p>${stepper('Transcript in', 'done done now todo todo')}<button class="wu-cta" data-action="write" ${!p ? 'disabled' : ''}>Write it up</button></div></section>`;
  return `<section class="wu-hero start"><div class="wu-badge">🎧</div><div class="wu-body"><div class="wu-eyebrow">AFTER THE CALL</div><h2>Bring in the conversation.</h2><p>${autoLine(c)}</p>${stepper('Transcript in', 'done now todo todo todo')}</div></section>`;
}

function fillResult(r) {
  if (!r) return '';
  const lead = r.skipped.length
    ? '<p class="form-help">Check Ashby before you submit. Anything under "Left for you to do" is yours to fill: dropdowns (like Location) are never picked for you, and a field that already had something is never overwritten. Nothing is submitted until you click Submit in Ashby.</p>'
    : '';
  const part = (k, title) =>
    `<div class="result"><strong>${title}</strong>${r[k].length ? `<ul>${listItems(r[k])}</ul>` : ' · None'}</div>`;
  return (
    lead +
    part('filled', 'Filled in for you') +
    part('skipped', 'Left for you to do') +
    part('notes', 'Notes')
  );
}

/* The truth about this screen in Carrara's Ashby (computed on the server from what was really saved), with a retry when it isn't attached. */
function carraraLine(c) {
  const k = c.carrara;
  if (!k || k.state === 'off') return '';
  const ok = k.state === 'attached';
  const link =
    c.carraraUrl && c.carraraCandidateId
      ? ' ' + newTab(c.carraraUrl, 'Open in Carrara Ashby ↗')
      : '';
  return `<p class="form-help carrara-status ${ok ? 'ok' : 'bad'}" data-carrara-state="${esc(k.state)}">${ok ? '✓' : '⚠'} ${esc(k.text)}${link}${k.retry ? ` <button type="button" class="secondary" data-action="carrara-retry">Try again</button>` : ''}</p>`;
}

function transcriptCard(c) {
  const { config, source } = state,
    expanded = expandedTranscripts.has(c.id),
    folded = c.transcript && !expanded;
  return `<section class="card transcript-card ${folded ? 'collapsed' : ''}"><div class="card-head"><div><h2>Transcript</h2><small>${c.transcript ? `Loaded from ${esc(c.transcriptSource || config.noteTakerName)} · ${c.transcript.length.toLocaleString()} characters` : 'Bring the conversation in.'}</small></div><span class="eyebrow-house">01 · Source</span></div>${c.transcript ? `<button class="secondary transcript-toggle" data-action="toggle-transcript" aria-expanded="${expanded}">${expanded ? 'Hide' : 'Show'}</button>` : ''}<div class="transcript-body" ${folded ? 'hidden' : ''}><div class="seg-light"><button data-source="note" class="${source === 'note' ? 'active' : ''}">Note taker</button><button data-source="paste" class="${source === 'paste' ? 'active' : ''}">Paste</button></div>${source === 'paste' ? `<textarea id="paste-transcript" rows="7" aria-label="Paste transcript" placeholder="Paste the full transcript here">${esc(c.transcript)}</textarea><div class="actions" style="margin-top:12px"><button data-action="use-transcript">Use this transcript</button></div>` : `<p>${esc(config.noteTakerName)} <span class="muted">· full transcript, in the candidate's words</span></p>${c.transcript ? `<div class="transcript-preview">${esc(c.transcript.slice(0, 950))}</div>` : ''}<button data-action="fetch-transcript" class="secondary">Fetch transcript</button>`}${statusP('transcript-message')}</div></section>`;
}

function draftCard(c, p) {
  const editing = editingDraft.has(c.id);
  const controls = `<div class="actions"><select id="model" aria-label="Claude model">${['sonnet', 'opus', 'haiku'].map(m => `<option value="${m}" ${state.model === m ? 'selected' : ''}>${m[0].toUpperCase() + m.slice(1)}</option>`).join('')}</select><button data-action="write" ${writing.has(c.id) || !p ? 'disabled' : ''}>${c.writeup ? 'Write it again' : 'Write it up'}</button><span id="writing-timer" class="muted"></span></div>`;
  const docActions = `<span class="doc-actions"><button class="secondary" data-action="toggle-edit">${editing ? 'Done editing' : 'Edit'}</button> <button class="secondary" data-action="copy">Copy</button> ${['Final', 'Filled', 'In Ashby', 'Confirmed'].includes(c.status) ? '<button class="secondary" disabled>✓ Final</button>' : '<button data-action="final">Mark final</button>'}</span>`;
  const promptLine = p
    ? `${esc(p.client)} · ${esc(p.name)} · <button class="text-button" data-edit-prompt="${esc(p.slug)}">Edit feedback prompt</button>`
    : `No feedback prompt for ${esc(c.client)} · ${esc(c.role)} yet.<button class="secondary" data-setup="prompt">Set one up</button>`;
  const doc = c.writeup
    ? `<div class="doc-bar"><small>${c.demo ? 'Drafted by Claude · edited by you' : c.autoDrafted ? 'Drafted for you automatically · your edits autosave' : 'Drafted by Claude · your edits autosave'}</small>${docActions}</div>${editing ? `<textarea id="draft" class="draft-editor" aria-label="Editable write-up" ${writing.has(c.id) ? 'disabled' : ''}>${esc(c.writeup)}</textarea>` : `<article class="doc" aria-label="Your feedback">${docView(c.writeup)}</article>`}<div class="doc-bar doc-bar-bottom"><span id="draft-message" class="autosave" role="status">${editing ? 'Saved locally' : ''}</span>${docActions}</div><details class="again"><summary>Not quite right? Write it again</summary>${controls}</details>`
    : '';
  return `<section class="card writeup-card ${c.writeup ? 'has-doc' : ''}"><div class="card-head"><div><h2>${c.writeup ? 'Your feedback' : 'Write-up'}</h2><small>${promptLine}</small></div><span class="eyebrow-house">02 · Feedback</span></div>${c.writeup ? '' : controls}${statusP('write-message')}${doc}</section>`;
}

/* Checks Ashby for the recruiter's score badge, and shows what it found. */
async function confirmInAshby(c) {
  message('#fill-message', 'Checking Ashby for your score…');
  const after = await api('/api/ashby-confirm', { id: c.id });
  Object.assign(c, after);
  renderIfStillOn(c);
}

/* What Ashby showed when the app last looked. */
function ashbyCheckLine(c) {
  if (c.status === 'Confirmed')
    return '<p class="form-help carrara-status ok">✓ Confirmed in Ashby: your score is on the interview.</p>';
  if (c.status !== 'In Ashby') return '';
  const k = c.ashbyCheck;
  const said = k?.why
    ? esc(k.why)
    : "Not checked in Ashby yet. It's checked when you mark it, and each morning.";
  return `<p class="form-help carrara-status ${k?.state === 'pending' ? 'bad' : ''}">Marked submitted. ${said} <button type="button" class="text-button" data-action="check-ashby">Check Ashby now</button></p>`;
}

/* The last steps, left to right: 1 the client's copy (Robot Chrome types it in, you submit),
   2 Carrara's copy (a note, after you preview), 3 done. */
function ashbyCard(c) {
  const on = state.config.carraraEnabled;
  const s = finishSteps(c, on);
  const fillHelp = c.fictional
    ? 'This is a sample candidate, so there is no real Ashby form to fill. Add your own screen to try it.'
    : !/interview-briefings\//.test(c.briefingUrl || '')
      ? "This screen has no Ashby briefing link. First open this candidate's feedback form in Robot Chrome (click <b>Add Feedback</b> or <b>Edit</b> in Ashby), then click Fill. It types into the form that is open. It can't submit."
      : "Method: <b>Robot Chrome (Playwright)</b>, a second Chrome window you signed into with your own login. It types into the form and can't submit. Other methods are listed on Settings.";
  const head = (n, title, ok) =>
    `<h3 class="step-head ${ok ? 'ok' : ''}"><span class="step-n">${ok ? '✓' : n}</span>${title}</h3>`;
  const client = `<div>${head(1, "Client's copy", s.client)}<button data-action="fill" ${!c.writeup || c.fictional ? 'disabled' : ''} ${c.fictional ? 'title="Sample candidate: nothing to fill"' : ''}>Fill with Robot Chrome</button><p class="form-help">${fillHelp}</p>${fillResult(c.fillResult)}${c.status === 'Filled' ? '<button class="text-button" data-action="submitted">I submitted it</button>' : ''}${ashbyCheckLine(c)}${statusP('fill-message')}</div>`;
  const carrara = `<div>${head(2, "Carrara's copy", on && s.carrara)}<span ${!on ? 'title="Turn on in Carrara Ashby tab"' : ''}><button data-action="preview" ${!on || !c.writeup ? 'disabled' : ''}>Save to Carrara Ashby</button></span><p class="form-help">${on ? 'Preview the candidate and note before sending.' : 'Turn on in Carrara Ashby tab'}</p>${carraraLine(c)}${c.savedToCarrara ? newTab(c.carraraUrl, '✓ Saved to Carrara ↗') : ''}${statusP('save-message')}</div>`;
  const done = `<div class="step-done ${s.done ? 'ok' : ''}">${head(3, 'Done', s.done)}<p class="form-help">${s.done ? 'This screen is finished.' : `Finish ${on ? 'both copies' : "the client's copy"} and this screen moves to Finished.`}</p></div>`;
  return `<section class="card ashby-card"><div class="card-head"><h2>Into Ashby</h2><span class="eyebrow-house">03 · Review & save</span></div><div class="ashby-actions">${client}${carrara}${done}</div></section>`;
}

/* Screens that didn't happen: no-show or rescheduled. ("Not a screen" is taken off the list.) */
const DID_NOT_HAPPEN = ['No show', 'Rescheduled', 'Not a screen'];
const rescheduling = new Set(); // screens whose "new date" form is open

function didNotHappenCard(c) {
  const first = esc(c.firstName || c.name.split(' ')[0]);
  const moved = c.rescheduledTo ? state.day.candidates.find(x => x.id === c.rescheduledTo) : null;
  const head =
    c.status === 'No show' ? `${first} didn't show.` : `${first}'s screen was rescheduled.`;
  const sub =
    c.status === 'No show'
      ? 'Nothing is fetched or drafted for this screen, and nothing goes to Ashby.'
      : moved
        ? `The new screen is on ${esc(moved.screenDate)}${moved.time && moved.time !== '—' ? ' at ' + esc(moved.time) : ''}. It has the same résumé and Ashby link.`
        : 'Nothing is fetched or drafted for this screen. The new time will show up with your next "Get today\'s screens", or add it here.';
  const kept = c.setAsideWriteup
    ? ' The draft made from the call is kept, and comes back if you undo.'
    : '';
  return `<section class="wu-hero did-not-happen"><div class="wu-badge">${c.status === 'No show' ? '∅' : '↻'}</div><div class="wu-body"><div class="wu-eyebrow">${esc(c.status.toUpperCase())}</div><h2>${head}</h2><p>${sub}${kept}</p><div class="outcome-actions">${c.status === 'Rescheduled' && !moved ? rescheduleForm(c, 'Add the new time') : ''}<button class="secondary" data-action="undo-outcome">Undo</button></div>${statusP('outcome-message')}</div></section>`;
}

function rescheduleForm(c, label = 'Save new time') {
  return `<span class="reschedule-form"><input type="date" id="reschedule-date" aria-label="New date"> <input type="text" id="reschedule-time" placeholder="Time, e.g. 2:30 PM" aria-label="New time" maxlength="20"> <button data-action="reschedule-save">${label}</button></span>`;
}

/* A quiet row on every screen that could still be a no-show or move, plus a banner when the
   transcript suggests nobody turned up. */
function outcomeRow(c) {
  if (['Filled', 'In Ashby', 'Confirmed'].includes(c.status) || c.fictional) return '';
  const first = esc(c.firstName || c.name.split(' ')[0]);
  const suspect =
    c.noShowLikely || c.auto?.noShowSuspected
      ? `<div class="noshow-hint"><b>This looks like a no-show.</b> The transcript has almost nothing from ${first}${c.writeup ? ', so the draft below is probably not useful' : ", so it wasn't drafted"}. <button data-action="no-show">Mark as no-show</button></div>`
      : '';
  const unsure =
    c.auto?.screenCheck === 'unsure' && !c.writeup
      ? `<div class="noshow-hint"><b>Was this a screen with ${first}?</b> ${c.auto.screenCheckReason ? sentence(c.auto.screenCheckReason) : ''} Nothing was drafted until you say. <button data-action="write">Yes, write it up</button> <button class="secondary" data-action="not-a-screen">Not a screen</button></div>`
      : '';
  const form = rescheduling.has(c.id)
    ? rescheduleForm(c) +
      ' <button class="text-button" data-action="reschedule-open">Cancel</button>'
    : '';
  return `${suspect}${unsure}<div class="outcome-row"><span>Didn't happen?</span> <button class="text-button" data-action="no-show">No show</button> <button class="text-button" data-action="reschedule-open">Rescheduled</button> <button class="text-button" data-action="not-a-screen">Not a screen</button> ${form}${statusP('outcome-message')}</div>`;
}

export function writeup(c) {
  if (DID_NOT_HAPPEN.includes(c.status))
    return (
      roleBanner(c) + `<div class="writeup-page">${didNotHappenCard(c)}${transcriptCard(c)}</div>`
    );
  const p = state.promptData.prompts.find(p => p.slug === c.promptSlug);
  const transcript = transcriptCard(c),
    draft = draftCard(c, p),
    ashby = ashbyCard(c);
  const payoffFirst = state.viewState.view === 'writeup';
  return (
    roleBanner(c) +
    `<div class="writeup-page ${payoffFirst ? 'payoff-first' : ''}">${outcomeRow(c)}${payoffFirst ? draft + ashby + transcript : wuHero(c, p) + (c.writeup ? draft + ashby + transcript : transcript + draft + ashby)}</div>`
  );
}

/* Ticks the "Claude is writing… m:ss" clock once a second while a write-up is being drafted. */
export function updateWritingTimer() {
  const el = $('#writing-timer'),
    start = writing.get(state.selected);
  if (!el || !start) return;
  const sec = Math.floor((Date.now() - start) / 1000);
  el.textContent = `Claude is writing… ${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
}

/* ───────── the buttons on one screen ───────── */
const toggle = (set, id) => set.delete(id) || set.add(id);

/* Long jobs finish later: only redraw if you're still on that screen and not mid-edit in the prompt editor. */
const renderIfStillOn = c => {
  if (state.selected === c.id && !(state.page === 'prompts' && editorState.editor)) render();
};

/* Each handler gets { b: the button, c: the screen, target: where its status line goes }. */
export const screenActions = {
  'role-alias': {
    async run({ b, c }) {
      const sel = b.closest('.role-warn-row').querySelector('select');
      await api('/api/setup/role-alias', { id: c.id, kind: b.dataset.kind, slug: sel.value });
      location.reload();
    },
  },
  'carrara-retry': {
    async run({ b, c }) {
      b.textContent = 'Trying…';
      try {
        await api('/api/carrara/add', { id: c.id });
      } catch {
        console.warn(
          "[carrara-retry] Retry didn't attach the candidate; the status line shows why.",
        );
      }
      setDay(await api('/api/day'));
      render();
    },
  },
  'no-show': {
    target: '#outcome-message',
    async run({ c }) {
      await savePatch(c.id, { status: 'No show' });
      render();
    },
  },
  'not-a-screen': {
    target: '#outcome-message',
    async run({ c }) {
      // Not a screen: it comes off the day list (Undo sits under the list).
      await api('/api/state/' + encodeURIComponent(c.id), { status: 'Not a screen' });
      state.selected = null;
      setDay(await api('/api/day'));
      render();
    },
  },
  'reschedule-open': {
    run({ c }) {
      if (rescheduling.has(c.id)) rescheduling.delete(c.id);
      else rescheduling.add(c.id);
      render();
    },
  },
  'reschedule-save': {
    target: '#outcome-message',
    async run({ c }) {
      const newDate = $('#reschedule-date')?.value || '';
      const newTime = $('#reschedule-time')?.value || '';
      // No date yet is fine: the screen is marked rescheduled and the new one arrives with a pull.
      if (c.status === 'Rescheduled' && !newDate) throw new Error('Choose the new date.');
      await api('/api/state/' + encodeURIComponent(c.id), {
        status: 'Rescheduled',
        ...(newDate ? { newDate, newTime } : {}),
      });
      rescheduling.delete(c.id);
      setDay(await api('/api/day'));
      render();
    },
  },
  'undo-outcome': {
    target: '#outcome-message',
    async run({ c }) {
      await savePatch(c.id, { status: 'Scheduled' });
      render();
    },
  },
  screened: {
    async run({ c }) {
      await savePatch(c.id, { status: 'Screened' });
      render();
    },
  },
  'toggle-edit': {
    run({ c }) {
      toggle(editingDraft, c.id);
      render();
    },
  },
  'toggle-transcript': {
    run({ c }) {
      toggle(expandedTranscripts, c.id);
      render();
    },
  },
  'use-transcript': {
    target: '#transcript-message',
    async run({ c }) {
      const text = $('#paste-transcript').value;
      if (!text.trim()) throw new Error('Paste a transcript first.');
      await savePatch(c.id, { transcript: text });
      state.source = 'note';
      render();
    },
  },
  'fetch-transcript': {
    target: '#transcript-message',
    async run({ c, target }) {
      message(target, 'Fetching the full transcript…');
      const result = await api('/api/transcript', { id: c.id });
      Object.assign(c, { transcript: result.text, transcriptSource: state.config.noteTakerName });
      renderIfStillOn(c);
    },
  },
  write: {
    target: '#write-message',
    async run({ c }) {
      writing.set(c.id, Date.now());
      render();
      try {
        const result = await api('/api/writeup', { id: c.id, model: state.model });
        Object.assign(c, {
          writeup: result.text,
          status: isSubmitted(c) ? c.status : 'Drafted',
        });
        justWritten.add(c.id);
        setTimeout(() => justWritten.delete(c.id), 6000);
      } finally {
        writing.delete(c.id);
        renderIfStillOn(c);
      }
    },
  },
  copy: {
    target: '#draft-message',
    async run({ c, target }) {
      await navigator.clipboard.writeText(c.writeup);
      message(target, 'Copied');
    },
  },
  /* Robot Chrome types into the open Ashby form. It never submits; that stays with the recruiter. */
  fill: {
    target: '#fill-message',
    async run({ c, target }) {
      message(target, 'Reading and filling the form. Submit stays yours…');
      const result = await api('/api/fill-ashby', { id: c.id });
      Object.assign(c, {
        fillResult: result,
        status: isSubmitted(c) ? c.status : 'Filled',
      });
      renderIfStillOn(c);
    },
  },
  /* Your word first (Marked submitted), then one look at Ashby for your score. */
  submitted: {
    target: '#fill-message',
    async run({ c, target }) {
      await savePatch(c.id, { status: 'In Ashby' });
      render();
      await confirmInAshby(c);
    },
  },
  'check-ashby': {
    target: '#fill-message',
    run: ({ c }) => confirmInAshby(c),
  },
  final: {
    target: '#draft-message',
    async run({ c }) {
      await savePatch(c.id, { final: true });
      render();
      if (state.config.autoSave && state.config.carraraEnabled) await openPreview();
    },
  },
};

/* ───────── Carrara Ashby: our own record of each write-up, saved as a note only after you confirm ───────── */
export function carraraPage() {
  const { config, logs } = state,
    mode = m => (config.connectionMode === m ? ['selected', 'checked'] : ['', '']);
  const [connectorSel, connectorChecked] = mode('connector'),
    [keySel, keyChecked] = mode('apiKey');
  return `<div class="settings"><div class="eyebrow-house">Our own record</div><h1>Save every candidate you screen to Carrara's Ashby.</h1><p class="intro"><b>This is Carrara's own Ashby, not a client's.</b> <b>Strongly recommended.</b> Client Ashby belongs to the client. This keeps a record of who we met and what we learned, in our own system, so your write-ups outlive your laptop. Each write-up goes in as a <b>note</b> on the candidate (not a custom feedback form, which is how client forms work). You preview and confirm every save. <b>This is separate from writing feedback</b> in a client's Ashby, which always goes through the browser (Robot Chrome) with your own login. The connector or API key below is only for saving to our own Ashby.</p><section class="card switch-row"><div><h2>Save to Carrara Ashby</h2><small>${config.carraraEnabled ? 'ON · Ready when you confirm a preview.' : 'OFF · Turn on when you’re ready.'}</small></div><button class="switch" role="switch" aria-label="Save to Carrara Ashby" aria-checked="${config.carraraEnabled}" data-action="switch"></button></section><section class="card"><h2>Connect</h2><form id="connection-form"><div class="connection-option ${connectorSel}"><label><input type="radio" name="connectionMode" value="connector" ${connectorChecked}>Use my Claude Ashby connector</label><div class="connection-fields"><p class="form-help">No key needed. Uses the connector you already signed into.</p><label>Connector tool prefix<input name="connectorPrefix" value="${esc(config.connectorPrefix)}"></label></div></div><div class="connection-option ${keySel}"><label><input type="radio" name="connectionMode" value="apiKey" ${keyChecked}>Use an API key</label><div class="connection-fields"><label>API key<input type="password" name="apiKey" autocomplete="new-password" placeholder="${config.hasKey ? 'Key saved ••••' + esc(config.keyLast4) : 'Paste your Carrara Ashby API key'}"></label>${config.hasKey ? `<small>Key saved ••••${esc(config.keyLast4)}</small>` : ''}</div></div><div class="two-col"><label>Recruiter<input name="recruiter" value="${esc(config.recruiter)}" required></label></div><label><input name="autoSave" type="checkbox" ${config.autoSave ? 'checked' : ''}>Save automatically when a write-up is final</label><p class="form-help">Mark final opens a preview. You still confirm before sending.</p><div class="actions"><button>Save settings</button><button type="button" data-action="test" class="secondary" ${!config.carraraEnabled ? 'disabled' : ''}>Test connection</button></div>${statusP('connection-message')}</form></section><section class="card"><h2>Last saves</h2>${logs.length ? `<ul class="save-log">${logs.map(l => `<li>${newTab(l.url, esc(l.name) + ' ↗')}<time>${esc(new Date(l.when).toLocaleString())}</time></li>`).join('')}</ul>` : '<p class="muted">Your confirmed saves will appear here.</p>'}</section></div>`;
}

/* The connection form's values. The API key is only sent when one was typed. */
export function settingsData() {
  const d = new FormData($('#connection-form'));
  return {
    connectionMode: d.get('connectionMode'),
    connectorPrefix: d.get('connectorPrefix'),
    recruiter: d.get('recruiter'),
    autoSave: d.has('autoSave'),
    ...(d.get('apiKey') ? { apiKey: d.get('apiKey') } : {}),
  };
}

/* Shows exactly what will be sent, and sends it only when you click Send. */
export async function openPreview() {
  await flush();
  const id = candidate().id;
  const p = await api('/api/carrara/preview/' + encodeURIComponent(id));
  $('#preview-body').innerHTML =
    `<div class="eyebrow-house">Review before sending</div><h2>Save ${esc(p.name)} to Carrara</h2><dl class="preview-meta">${['name', 'linkedInUrl', 'email', 'role', 'client', 'date', 'recruiter'].map(k => `<dt>${esc(k === 'linkedInUrl' ? 'LinkedIn' : k)}</dt><dd>${esc(p[k] || 'Not supplied')}</dd>`).join('')}</dl><p class="form-help">Sent as an HTML note. Notifications are off.</p><pre>${esc(`Screened for ${p.client} · ${p.role} · ${p.date} · by ${p.recruiter}\n\n${p.writeup}`)}</pre>`;
  message('#preview-message', '');
  const send = $('#send-preview');
  send.disabled = false;
  send.textContent = 'Send to Carrara Ashby';
  send.onclick = async () => {
    send.disabled = true;
    send.textContent = 'Sending…';
    try {
      const result = await api('/api/carrara/save', { id, confirmationToken: p.confirmationToken });
      Object.assign(
        state.day.candidates.find(c => c.id === id),
        { savedToCarrara: true, carraraUrl: result.url },
      );
      state.logs = await api('/api/carrara/log');
      $('#preview').close();
      render();
    } catch (e) {
      message('#preview-message', e.message, true);
      send.textContent = 'Close and preview again';
    }
  };
  $('#preview').showModal();
}
