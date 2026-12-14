import { readView } from './view.js';
import { dayLabel, timeMinutes, endsAt } from './metrics.js';
import { escapeHtml as esc, renderResume, renderLinkedIn } from './flipbook.js';
const $ = s => document.querySelector(s);
const root = $('#root');
let day,
  config,
  clients = [],
  promptData,
  logs = [],
  selected = 'riley',
  page = 'today',
  tab = 'flipbook',
  resumeView = 'resume',
  source = 'note',
  promptSlug = 'pied-piper-software-engineer-compression',
  model = 'sonnet';
let fetchClient = 'pied-piper',
  windowState = null,
  fetchProgress = '',
  fetching = false,
  scriptList = [],
  jobList = [];
let viewState = readView(location.search, location.hash);
const expandedTranscripts = new Set(),
  editingDraft = new Set(),
  justWritten = new Set();
const scripts = new Map(),
  pending = new Map(),
  inflight = new Map(),
  writing = new Map();
const h = (tag, attrs = '', body = '') => `<${tag} ${attrs}>${body}</${tag}>`;
const message = (target, text, error = false) => {
  const el = $(target);
  if (el) {
    el.textContent = text;
    el.classList.toggle('error', error);
  }
};
async function api(path, data) {
  const r = await fetch(
    path,
    data === undefined
      ? {}
      : {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(data),
        },
  );
  const result = await r.json();
  if (!r.ok) throw new Error(result.error || 'The request failed.');
  return result;
}
/* The screen you're on, or, if none is chosen yet: today's first, else the next one coming up, else the most recent. */
const candidate = () => {
  const hit = day.candidates.find(c => c.id === selected);
  if (hit) return hit;
  const t = day.date,
    list = day.candidates
      .slice()
      .sort((a, b) => effDate(a).localeCompare(effDate(b)) || byTime(a, b));
  return list.find(c => effDate(c) === t) || list.find(c => effDate(c) > t) || list.at(-1);
};
const brand = name =>
  clients.find(b => b.key === String(name || '').toLowerCase() || b.name === name) || {
    key: 'other',
    name: name || 'Other',
    color: '#595959',
  };
const brandAttrs = b =>
  `data-brand="${esc(b.key)}" style="--brand:${esc(/^#[0-9a-f]{6}$/i.test(b.color) ? b.color : '#595959')};--chrome:${esc(/^#[0-9a-f]{6}$/i.test(b.chrome || '') ? b.chrome : '#1B2436')}"`;
const mark = b =>
  `<span class="brand-mark ${b.logoFill ? 'fill' : ''}" ${brandAttrs(b)}>${b.logo ? `<img src="${esc(b.logo)}" alt="${esc(b.name)}">` : esc(b.name[0])}</span>`;
const status = c =>
  `<span class="status ${c.status === 'In Ashby' ? 'done' : ''}">${esc(c.status)}</span>`;
function route() {
  const previousSelected = selected;
  viewState = readView(location.search, location.hash);
  const p = new URLSearchParams(location.hash.slice(1));
  selected =
    p.get('candidate') ||
    (() => {
      try {
        return sessionStorage.getItem('ds-selected');
      } catch {
        return null;
      }
    })() ||
    selected;
  const t = viewState.embed && viewState.view ? viewState.view : p.get('tab');
  if (['prompts', 'carrara'].includes(t)) {
    if (t === 'prompts' && (page !== 'prompts' || selected !== previousSelected))
      scopePrompts(candidate()?.client || activePromptClient().name);
    page = t;
  } else {
    page = 'today';
    tab = t === 'writeup' || t === 'write-up' ? 'writeup' : 'flipbook';
    if (candidate()) fetchClient = brand(candidate().client).key;
  }
  render();
}
function navigate(nextPage = page, nextTab = tab) {
  page = nextPage;
  tab = nextTab;
  try {
    sessionStorage.setItem('ds-selected', selected || '');
  } catch {}
  const next = `${viewState.embed ? 'candidate=' + encodeURIComponent(selected) + '&' : ''}tab=${page === 'today' ? tab : page}${viewState.embed && viewState.view ? '&view=' + viewState.view : ''}`;
  if (location.hash.slice(1) === next) render();
  else location.hash = next;
}
async function savePatch(id, patch) {
  const c = day.candidates.find(c => c.id === id);
  const result = await api('/api/state/' + encodeURIComponent(id), patch);
  Object.assign(c, result);
  renderRail();
  return result;
}
function scheduleDraft(c, text) {
  c.writeup = text;
  const old = pending.get(c.id);
  if (old) clearTimeout(old.timer);
  const entry = { id: c.id, text };
  entry.timer = setTimeout(
    () => flushOne(c.id).catch(e => message('#draft-message', e.message, true)),
    600,
  );
  pending.set(c.id, entry);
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
async function flush() {
  await Promise.all([...new Set([...pending.keys(), ...inflight.keys()])].map(flushOne));
}
const effDate = c => (c.live && c.screenDate ? c.screenDate : day.date); // sample screens count as today
const openDays = new Set();
const byTime = (x, y) =>
  timeMinutes(x.time || x.timeRange) - timeMinutes(y.time || y.timeRange) ||
  (x.start || '').localeCompare(y.start || '');
function renderRail() {
  const rail = $('#rail-cards');
  if (!rail) return;
  const sel = candidate()?.id,
    today = day.date,
    groups = {};
  for (const c of day.candidates) (groups[effDate(c)] ??= []).push(c);
  const card = c => {
    const b = brand(c.client);
    return `<button class="screen ${c.id === sel ? 'selected' : ''}" ${brandAttrs(b)} data-select="${esc(c.id)}" aria-pressed="${c.id === sel}"><div class="screen-time">${esc(c.timeRange || c.time)}</div><div class="screen-person">${mark(b)}<strong>${esc(c.name)}</strong></div><div class="role">${esc(c.role)} · ${esc(c.client)}</div>${status(c)}${c.demo ? `<span class="demo-tag">${c.fictional ? 'Fictional' : 'Demo'}</span>` : ''}${c.savedToCarrara ? '<div class="saved">✓ Saved to Carrara</div>' : ''}</button>`;
  };
  const mini = c => {
    const b = brand(c.client);
    return `<button class="screen mini ${c.id === sel ? 'selected' : ''}" ${brandAttrs(b)} data-select="${esc(c.id)}" aria-pressed="${c.id === sel}"><span class="mini-time">${esc((c.time || c.timeRange || '').replace(/\s*[–-].*$/, ''))}</span><span class="mini-who"><strong>${esc(c.name)}</strong><small>${esc(c.client)}</small></span>${status(c)}</button>`;
  };
  const dates = Object.keys(groups).sort(),
    future = dates.filter(d => d > today),
    past = dates.filter(d => d < today).reverse();
  const head = (d, list, kind, label) => {
    const open = openDays.has(d) || list.some(c => c.id === sel);
    return `<button class="day-group-head ${kind}" data-day="${d}" aria-expanded="${open}"><span>${esc(label)}</span><b>${list.length}</b><i>${open ? '▾' : '▸'}</i></button>${open ? `<div class="day-group">${list.slice().sort(byTime).map(mini).join('')}</div>` : ''}`;
  };
  let html = groups[today]
    ? groups[today].slice().sort(byTime).map(card).join('')
    : '<p class="rail-empty">Nothing on today. Enjoy the quiet.</p>';
  if (future.length)
    html +=
      '<div class="rail-sub">Coming up</div>' +
      future.map(d => head(d, groups[d], 'future', dayLabel(d, today))).join('');
  if (past.length)
    html +=
      '<div class="rail-sub">Earlier</div>' +
      past.map(d => head(d, groups[d], 'past', dayLabel(d, today))).join('');
  rail.innerHTML = html;
}
function filledMarkdown(text, c) {
  return esc(text)
    .replace(
      /\[(name|company|city)\]/g,
      (_, k) =>
        `<span class="fill">${esc(k === 'name' ? c.firstName : k === 'company' ? c.recentCompany || 'your last role' : c.city || 'your city')}</span>`,
    )
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/(^|[^*\w])\*([^*\n]+?)\*(?![*\w])/g, '$1<em>$2</em>');
}
function scriptSections(text) {
  return text
    .replace(/^---\r?\n[\s\S]*?\r?\n---(?:\r?\n|$)/, '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .split(/^## /m)
    .slice(1)
    .map((s, i) => {
      const n = s.indexOf('\n');
      return { id: 'section-' + i, title: s.slice(0, n).trim(), body: s.slice(n + 1).trim() };
    });
}
const plainTitle = t => t.replace(/^Question \d+ — /, '').replace(/^\d+\.\s+/, '');
const cellHtml = (t, c) => filledMarkdown(t.trim(), c);
function scriptBody(text, c) {
  const q = s => filledMarkdown(s.replace(/^"|"$/g, ''), c);
  return text
    .split(/\n\s*\n/)
    .map(p => {
      const lines = p.split('\n').filter(l => l.trim());
      if (!lines.length) return '';
      const first = lines[0].trim();
      if (/^-{3,}$/.test(first)) return '';
      if (/^###\s/.test(first))
        return (
          `<h4 class="sub">${filledMarkdown(first.replace(/^###\s+/, ''), c)}</h4>` +
          (lines.length > 1 ? scriptBody(lines.slice(1).join('\n'), c) : '')
        );
      if (/^\*\*[^*]+\*\*$/.test(first) && lines.length === 1)
        return `<h4 class="sub">${filledMarkdown(first, c)}</h4>`;
      if (first.startsWith('>'))
        return `<aside class="note">${lines
          .map(l => l.replace(/^>\s?/, ''))
          .join('\n')
          .split(/\n(?=\s*\n)|\n\n/)
          .map(x => x.trim())
          .filter(Boolean)
          .map(x => `<p>${filledMarkdown(x, c).replaceAll('\n', '<br>')}</p>`)
          .join('')}</aside>`;
      if (first.startsWith('|')) {
        const rows = lines
          .filter(l => l.trim().startsWith('|') && !/^\|?[\s:|-]+\|?$/.test(l.trim()))
          .map(l =>
            l
              .trim()
              .replace(/^\||\|$/g, '')
              .split('|'),
          );
        const [head, ...body] = rows;
        return `<table class="stable"><thead><tr>${head.map(h => `<th>${cellHtml(h, c)}</th>`).join('')}</tr></thead><tbody>${body.map(r => `<tr>${r.map(x => `<td>${cellHtml(x, c)}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
      }
      const isLi = l => /^\s*(- |\d+\.\s)/.test(l);
      if (lines.some(isLi)) {
        const ordered = lines.filter(isLi).every(l => /^\s*\d+\.\s/.test(l));
        const tag = ordered ? 'ol' : 'ul';
        return `<div class="followups">${lines
          .filter(l => !isLi(l))
          .map(l => `<span class="fu-label">${filledMarkdown(l, c)}</span>`)
          .join('')}<${tag}>${lines
          .filter(isLi)
          .map(l => `<li>${q(l.replace(/^\s*(- |\d+\.\s)/, ''))}</li>`)
          .join('')}</${tag}></div>`;
      }
      const whole = lines.join('\n');
      if (/^\*[^*].*[^*]\*$/s.test(whole.trim()))
        return `<p class="say meta">${filledMarkdown(whole.trim(), c).replaceAll('\n', '<br>')}</p>`;
      return `<p class="say">${q(whole).replaceAll('\n', '<br>')}</p>`;
    })
    .join('');
}

/* The truth about this screen in Carrara's Ashby (computed on the server from what was really saved), with a retry when it isn't attached. */
function carraraLine(c) {
  const k = c.carrara;
  if (!k || k.state === 'off') return '';
  const ok = k.state === 'attached';
  const link =
    c.carraraUrl && c.carraraCandidateId
      ? ` <a href="${esc(c.carraraUrl)}" target="_blank" rel="noopener">Open in Carrara Ashby ↗</a>`
      : '';
  return `<p class="form-help carrara-status ${ok ? 'ok' : 'bad'}" data-carrara-state="${esc(k.state)}">${ok ? '✓' : '⚠'} ${esc(k.text)}${link}${k.retry ? ` <button type="button" class="secondary" data-action="carrara-retry">Try again</button>` : ''}</p>`;
}
/* A screen with no script, write-up style or job matching its role says so, and offers a one-click fix. */
function roleBanner(c) {
  const w = c.warnings || [];
  if (!w.length) return '';
  return `<div class="role-warn" role="alert">${w.map(x => `<div class="role-warn-row"><b>⚠ ${esc(x.message)}</b>${x.options.length ? ` <select data-role-pick="${esc(x.kind)}" aria-label="Which ${esc(x.noun)}">${x.options.map(o => `<option value="${esc(o.slug)}">${esc(o.label)}</option>`).join('')}</select> <button type="button" class="secondary" data-action="role-alias" data-kind="${esc(x.kind)}">Use this one for "${esc(x.role)}"</button>` : ''}</div>`).join('')}</div>`;
}
function flipbook(c) {
  return roleBanner(c) + flipbookBody(c);
}
function flipbookBody(c) {
  const sections = scriptSections(scripts.get(c.scriptSlug) || '');
  const b = brand(c.client);
  return `<div class="binder"><section class="script-pane"><header class="script-header"><div class="script-topbar">${mark(b)}<div><div class="role-tag">${esc(c.client)} · ${esc(c.role)}</div><div class="now-prepping"><strong>${esc(c.name)}</strong> <span class="time">${esc(c.time)}</span></div></div>${jobList.some(j => j.slug === c.jobSlug) ? '<button type="button" class="secondary job-details-button" data-job-details aria-haspopup="dialog" aria-controls="job-details">Job details</button>' : ''}</div><nav class="section-nav" aria-label="Script sections">${sections.map(s => `<button class="navpill" data-scroll="${s.id}">${esc(plainTitle(s.title))}</button>`).join('')}</nav></header><div class="script-scroll" id="scriptScroll">${sections.length ? sections.map(s => `<section class="sblock ${c.checklist[s.id] ? 'done' : ''}" id="${s.id}"><div class="sblock-head"><span class="eyebrow">${esc(plainTitle(s.title))}</span><label class="check"><input type="checkbox" data-check="${s.id}" ${c.checklist[s.id] ? 'checked' : ''} aria-label="Mark ${esc(s.title)} done"><span class="mark"></span></label></div>${scriptBody(s.body, c)}</section>`).join('') : noAssignment(c, 'script')}</div><footer class="script-footer"><small>${Object.values(c.checklist).filter(Boolean).length} / ${sections.length} sections done</small><button data-action="screened">Mark screened</button></footer></section><div class="spine" aria-hidden="true"><i class="hole"></i><i class="hole"></i><i class="hole"></i></div><section class="candidate-pane"><div class="segrow"><div class="seg"><button class="segbtn ${resumeView === 'resume' ? 'active' : ''}" data-view="resume">Résumé</button><button class="segbtn ${resumeView === 'linkedin' ? 'active' : ''}" data-view="linkedin">LinkedIn</button></div>${c.ashby ? `<a class="ashbylink" href="${esc(c.ashby)}" target="_blank" rel="noopener">Open in Ashby ↗</a>` : ''}</div><div class="candidate-scroll">${resumeView === 'resume' ? renderResume(c) : c.linkedin ? renderLinkedIn(c) : '<p>No LinkedIn URL on file.</p>'}</div></section></div>`;
}
function fillResult(c) {
  if (!c.fillResult) return '';
  const H = { filled: 'Filled in for you', skipped: 'Left for you to do', notes: 'Notes' };
  const lead = c.fillResult.skipped.length
    ? '<p class="form-help">Check Ashby before you submit. Anything under "Left for you to do" is yours to fill: dropdowns (like Location) are never picked for you, and a field that already had something is never overwritten. Nothing is submitted until you click Submit in Ashby.</p>'
    : '';
  return (
    lead +
    ['filled', 'skipped', 'notes']
      .map(
        k =>
          `<div class="result"><strong>${H[k]}</strong>${c.fillResult[k].length ? `<ul>${c.fillResult[k].map(x => `<li>${esc(x)}</li>`).join('')}</ul>` : ' · None'}</div>`,
      )
      .join('')
  );
}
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
 <section><h3>What they need</h3><ul class="job-needs">${(job.needs || []).map(need => `<li>${esc(need)}</li>`).join('')}</ul></section>
 <section><h3>Interview process</h3><ol class="job-timeline">${(job.process || []).map(([stage, length, focus], i) => `<li><div><strong>${esc(stage)}</strong>${length ? ` <span class="job-length">· ${esc(length)}</span>` : ''}${i === 0 ? ' <span class="job-this-call">This call</span>' : ''}</div>${focus && !(i === 0 && focus === 'This call') ? `<p>${esc(focus)}</p>` : ''}</li>`).join('')}</ol></section>
 ${url ? `<a class="job-post" href="${esc(url)}" target="_blank" rel="noopener noreferrer">View job post ↗</a>` : ''}${job.fictional ? '<p class="job-fictional">Fictional demo</p>' : ''}`;
}
let jobOpener = null;
function closeJobDetails() {
  const dialog = $('#job-details');
  if (dialog?.open) dialog.close();
  jobOpener?.focus();
  jobOpener = null;
}
function openJobDetails(button) {
  const job = jobList.find(j => j.slug === candidate()?.jobSlug);
  if (!job) return;
  jobOpener = button;
  $('#job-details-body').innerHTML = jobDetails(job);
  $('#job-details').showModal();
}

const docView = text => {
  const out = [];
  let list = [];
  const flush = () => {
    if (list.length) {
      out.push(`<p>${list.join('<br>')}</p>`);
      list = [];
    }
  };
  for (const raw of String(text || '').split(/\r?\n/)) {
    const line = raw.trimEnd();
    const h = line.match(/^##\s+(.*)$/);
    if (h) {
      flush();
      out.push(`<h3>${esc(h[1])}</h3>`);
      continue;
    }
    if (!line.trim()) {
      flush();
      continue;
    }
    const m = line.match(/^(Interesting|Not interesting|Unclear):\s*(.*)$/);
    if (m) {
      flush();
      out.push(
        `<p class="sig sig-${m[1] === 'Interesting' ? 'good' : m[1] === 'Unclear' ? 'unclear' : 'bad'}"><b>${m[1]}</b> ${esc(m[2])}</p>`,
      );
      continue;
    }
    if (/^\(\+\)/.test(line)) {
      flush();
      out.push(`<p class="pos">${esc(line)}</p>`);
      continue;
    }
    if (/^\((–|-)\)/.test(line)) {
      flush();
      out.push(`<p class="neg">${esc(line)}</p>`);
      continue;
    }
    list.push(esc(line));
  }
  flush();
  return out.join('');
};
const stepper = steps =>
  `<ol class="wu-steps">${steps.map(([label, state]) => `<li class="${state}"><i>${state === 'done' ? '✓' : state === 'now' ? '●' : '○'}</i>${esc(label)}</li>`).join('')}</ol>`;

const clock = d => d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
function autoLine(c) {
  const on = config.afterCall?.fetch !== false,
    a = c.auto || {},
    ends = endsAt(c),
    src = config.noteTakerName || 'your note-taker';
  if (!on || !ends || c.fictional)
    return `Fetch the transcript from ${esc(src)} or paste it in below. Then Claude drafts your feedback.`;
  const ready = new Date(+ends + 600000);
  if (new Date() < ready)
    return `Daily Screens will look for it in ${esc(src)} about 10 minutes after your call ends (around ${clock(ready)}), then draft your feedback for you to review. Or fetch it or paste it below any time.`;
  if (a.error)
    return `${esc(a.error).replace(/[.!?]*$/, '.')} ${a.tries >= 6 ? 'I stopped trying, so fetch it or paste it below.' : "I'll try again in a few minutes. Or fetch it or paste it below."}`;
  return `Looking for your transcript in ${esc(src)}…`;
}
function wuHero(c, p) {
  const first = esc(c.firstName || c.name.split(' ')[0]),
    inAshby = c.status === 'In Ashby',
    filled = c.status === 'Filled',
    final = c.status === 'Final';
  if (writing.has(c.id))
    return `<section class="wu-hero working"><div class="wu-badge">✍️</div><div><div class="wu-eyebrow">WRITING</div><h2>Writing ${first}'s feedback…</h2><p>Claude is reading the transcript and drafting your ${esc(c.client)} feedback. <span id="writing-timer"></span></p></div></section>`;
  if (c.writeup) {
    const head = inAshby
      ? `Done. ${first}'s feedback is in Ashby.`
      : filled
        ? `${first}'s feedback is filled in. Read it, then submit.`
        : final
          ? `${first}'s feedback is final.`
          : c.autoDrafted
            ? `${first}'s feedback is ready for your review.`
            : `Nice work. ${first}'s feedback is ready.`;
    const sub = inAshby
      ? 'Your screen is complete from start to finish.'
      : filled
        ? "It's typed into the Ashby form. You read it, you submit it."
        : final
          ? "Marked final. Send it into Ashby whenever you're ready."
          : c.autoDrafted
            ? `The call ended, your transcript came in from ${esc(config.noteTakerName || 'your note-taker')}, and Claude drafted your ${esc(c.client)} feedback. Nothing has been sent anywhere. Read it, change anything, then send it to Ashby.`
            : `Your screen is complete and the transcript has been processed. Your ${esc(c.client)} feedback is drafted below. Read it, change anything, then send it to Ashby.`;
    const steps = [
      ['Call done', 'done'],
      ['Transcript processed', 'done'],
      ['Feedback drafted', 'done'],
      ['You review', final || filled || inAshby ? 'done' : 'now'],
      ['Into Ashby', inAshby ? 'done' : filled ? 'now' : 'todo'],
    ];
    const confetti = justWritten.has(c.id)
      ? `<div class="wu-confetti" aria-hidden="true">${Array.from({ length: 22 }, (_, i) => `<span style="--i:${i}"></span>`).join('')}</div>`
      : '';
    return `<section class="wu-hero done ${justWritten.has(c.id) ? 'pop' : ''}">${confetti}<div class="wu-badge">✓</div><div class="wu-body"><div class="wu-eyebrow">${c.autoDrafted && c.status === 'Drafted' ? 'DRAFTED FOR YOU' : 'SCREEN COMPLETE'}</div><h2>${head}</h2><p>${sub}</p>${stepper(steps)}</div></section>`;
  }
  if (c.transcript)
    return `<section class="wu-hero ready"><div class="wu-badge">📝</div><div class="wu-body"><div class="wu-eyebrow">TRANSCRIPT READY</div><h2>Ready to write ${first} up.</h2><p>The transcript is in. ${c.auto?.error ? esc(c.auto.error).replace(/[.!?]*$/, '.') + ' ' : ''}One click and Claude drafts your ${esc(c.client)} feedback from it, in your format.</p>${stepper(
      [
        ['Call done', 'done'],
        ['Transcript in', 'done'],
        ['Feedback drafted', 'now'],
        ['You review', 'todo'],
        ['Into Ashby', 'todo'],
      ],
    )}<button class="wu-cta" data-action="write" ${!p ? 'disabled' : ''}>Write it up</button></div></section>`;
  return `<section class="wu-hero start"><div class="wu-badge">🎧</div><div class="wu-body"><div class="wu-eyebrow">AFTER THE CALL</div><h2>Bring in the conversation.</h2><p>${autoLine(c)}</p>${stepper(
    [
      ['Call done', 'done'],
      ['Transcript in', 'now'],
      ['Feedback drafted', 'todo'],
      ['You review', 'todo'],
      ['Into Ashby', 'todo'],
    ],
  )}</div></section>`;
}
function writeup(c) {
  return roleBanner(c) + writeupBody(c);
}
function writeupBody(c) {
  const p = promptData.prompts.find(p => p.slug === c.promptSlug);
  const transcript = `<section class="card transcript-card ${c.transcript && !expandedTranscripts.has(c.id) ? 'collapsed' : ''}"><div class="card-head"><div><h2>Transcript</h2><small>${c.transcript ? `Loaded from ${esc(c.transcriptSource || config.noteTakerName)} · ${c.transcript.length.toLocaleString()} characters` : 'Bring the conversation in.'}</small></div><span class="eyebrow-house">01 · Source</span></div>${c.transcript ? `<button class="secondary transcript-toggle" data-action="toggle-transcript" aria-expanded="${expandedTranscripts.has(c.id)}">${expandedTranscripts.has(c.id) ? 'Hide' : 'Show'}</button>` : ''}<div class="transcript-body" ${c.transcript && !expandedTranscripts.has(c.id) ? 'hidden' : ''}><div class="seg-light"><button data-source="note" class="${source === 'note' ? 'active' : ''}">Note taker</button><button data-source="paste" class="${source === 'paste' ? 'active' : ''}">Paste</button></div>${source === 'paste' ? `<textarea id="paste-transcript" rows="7" aria-label="Paste transcript" placeholder="Paste the full transcript here">${esc(c.transcript)}</textarea><div class="actions" style="margin-top:12px"><button data-action="use-transcript">Use this transcript</button></div>` : `<p>${esc(config.noteTakerName)} <span class="muted">· full transcript, in the candidate's words</span></p>${c.transcript ? `<div class="transcript-preview">${esc(c.transcript.slice(0, 950))}</div>` : ''}<button data-action="fetch-transcript" class="secondary">Fetch transcript</button>`}<p id="transcript-message" class="inline-message" role="status"></p></div></section>`;
  const editing = editingDraft.has(c.id);
  const controls = `<div class="actions"><select id="model" aria-label="Claude model">${['sonnet', 'opus', 'haiku'].map(m => `<option value="${m}" ${model === m ? 'selected' : ''}>${m[0].toUpperCase() + m.slice(1)}</option>`).join('')}</select><button data-action="write" ${writing.has(c.id) || !p ? 'disabled' : ''}>${c.writeup ? 'Write it again' : 'Write it up'}</button><span id="writing-timer" class="muted"></span></div>`;
  const docActions = `<span class="doc-actions"><button class="secondary" data-action="toggle-edit">${editing ? 'Done editing' : 'Edit'}</button> <button class="secondary" data-action="copy">Copy</button> ${['Final', 'Filled', 'In Ashby'].includes(c.status) ? '<button class="secondary" disabled>✓ Final</button>' : '<button data-action="final">Mark final</button>'}</span>`;
  const draft = `<section class="card writeup-card ${c.writeup ? 'has-doc' : ''}"><div class="card-head"><div><h2>${c.writeup ? 'Your feedback' : 'Write-up'}</h2><small>${p ? `${esc(p.client)} · ${esc(p.name)}` : `No feedback prompt for ${esc(c.client)} · ${esc(c.role)} yet.`}${p ? ` · <button class="text-button" data-edit-prompt="${esc(p.slug)}">Edit feedback prompt</button>` : '<button class="secondary" data-setup="prompt">Set one up</button>'}</small></div><span class="eyebrow-house">02 · Feedback</span></div>${c.writeup ? '' : controls}<p id="write-message" class="inline-message" role="status"></p>${c.writeup ? `<div class="doc-bar"><small>${c.demo ? 'Drafted by Claude · edited by you' : c.autoDrafted ? 'Drafted for you automatically · your edits autosave' : 'Drafted by Claude · your edits autosave'}</small>${docActions}</div>${editing ? `<textarea id="draft" class="draft-editor" aria-label="Editable write-up" ${writing.has(c.id) ? 'disabled' : ''}>${esc(c.writeup)}</textarea>` : `<article class="doc" aria-label="Your feedback">${docView(c.writeup)}</article>`}<div class="doc-bar doc-bar-bottom"><span id="draft-message" class="autosave" role="status">${editing ? 'Saved locally' : ''}</span>${docActions}</div><details class="again"><summary>Not quite right? Write it again</summary>${controls}</details>` : ''}</section>`;
  const ashby = `<section class="card ashby-card"><div class="card-head"><h2>Into Ashby</h2><span class="eyebrow-house">03 · Review & save</span></div><div class="ashby-actions"><div><h3>Client's copy</h3><button data-action="fill" ${!c.writeup || c.fictional ? 'disabled' : ''} ${c.fictional ? 'title="Sample candidate: nothing to fill"' : ''}>Fill with Robot Chrome</button><p class="form-help">${c.fictional ? 'This is a sample candidate, so there is no real Ashby form to fill. Add your own screen to try it.' : !/interview-briefings\//.test(c.briefingUrl || '') ? "This screen has no Ashby briefing link. First open this candidate's feedback form in Robot Chrome (click <b>Add Feedback</b> or <b>Edit</b> in Ashby), then click Fill. It types into the form that is open. It can't submit." : "Method: <b>Robot Chrome (Playwright)</b>, a second Chrome window you signed into with your own login. It types into the form and can't submit. Other methods are listed on Settings."}</p>${fillResult(c)}${c.status === 'Filled' ? '<button class="text-button" data-action="submitted">I submitted it</button>' : ''}<p id="fill-message" class="inline-message" role="status"></p></div><div><h3>Carrara's copy</h3><span ${!config.carraraEnabled ? 'title="Turn on in Carrara Ashby tab"' : ''}><button data-action="preview" ${!config.carraraEnabled || !c.writeup ? 'disabled' : ''}>Save to Carrara Ashby</button></span><p class="form-help">${config.carraraEnabled ? 'Preview the candidate and note before sending.' : 'Turn on in Carrara Ashby tab'}</p>${carraraLine(c)}${c.savedToCarrara ? `<a href="${esc(c.carraraUrl)}" target="_blank" rel="noopener">✓ Saved to Carrara ↗</a>` : ''}<p id="save-message" class="inline-message" role="status"></p></div></div></section>`;
  return `<div class="writeup-page ${viewState.view === 'writeup' ? 'payoff-first' : ''}">${viewState.view === 'writeup' ? draft + ashby + transcript : wuHero(c, p) + (c.writeup ? draft + ashby + transcript : transcript + draft + ashby)}</div>`;
}
let promptClient = null;
const sameClient = (item, client) => brand(item.client).key === brand(client).key;
const scopedPrompts = () =>
  promptData.prompts.filter(p => sameClient(p, activePromptClient().name));
const promptClients = () =>
  clients.filter(c => [...promptData.prompts, ...scriptList].some(p => sameClient(p, c.name)));
function activePromptClient() {
  return brand(promptClient || candidate()?.client || promptClients()[0]?.name || clients[0]?.name);
}
function scopePrompts(client) {
  promptClient = brand(client).name;
  newPrompt = null;
  newScript = null;
  promptSlug = scopedPrompts()[0]?.slug || '';
}
let editor = null,
  editorInitial = '',
  editorNext = null,
  settingsSaved = '',
  newPrompt = null,
  newScript = null;
const promptCurrent = () =>
  (newPrompt && sameClient(newPrompt, activePromptClient().name) ? newPrompt : null) ||
  scopedPrompts().find(p => p.slug === promptSlug) ||
  scopedPrompts()[0];
const chips = roles => (roles || []).map(r => `<span class="status">${esc(r)}</span>`).join(' ');
const scriptPreview = text =>
  (text || '')
    .replace(/^\uFEFF?---\r?\n[\s\S]*?\r?\n---(?:\r?\n|$)/, '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .trim();
const preview = text =>
  `<div class="component-preview">${esc((text || '').split('\n').slice(0, 3).join('\n'))}</div><small>${(text || '').trim().split(/\s+/).filter(Boolean).length.toLocaleString()} words</small>`;
function noAssignment(c, type) {
  return `<p class="muted">No ${type} for ${esc(c.client)} · ${esc(c.role)} yet.</p><button class="secondary" data-setup="${type}">Set one up</button>`;
}
function component(key, title, summary, fields) {
  const editing = editor === key;
  return `<section class="card locked-component" data-component="${esc(key)}"><div class="card-head"><h2>${esc(title)}</h2>${editing ? '' : `<button class="secondary" data-edit="${esc(key)}">Edit</button>`}</div>${editing ? `<form id="component-form">${fields}<div class="actions"><button type="submit">Save</button><button type="button" class="secondary" data-cancel-editor>Cancel</button></div><p id="component-message" class="inline-message" role="status"></p></form>` : summary}${settingsSaved === key ? '<span class="autosave" role="status" data-saved>Saved</span>' : ''}</section>`;
}
function assignmentFields(p) {
  return `<label>Client<select name="client" id="assignment-client">${clients.map(c => `<option ${c.name === p.client ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select></label><div id="assignment-roles">${(p.roles || []).map(r => roleChip(r)).join('')}</div><label>Add role<input id="add-role" list="role-suggestions" autocomplete="off"></label><datalist id="role-suggestions">${roleSuggestions(p.client)}</datalist><button type="button" class="secondary" data-add-role>Add role</button>`;
}
const roleChip = r =>
  `<span class="status" data-role="${esc(r)}">${esc(r)} <button type="button" class="text-button" data-remove-role aria-label="Remove ${esc(r)}">×</button></span>`;
const roleSuggestions = client =>
  [
    ...new Set([
      ...(promptData.clientRoles?.[client] || []),
      ...day.candidates.filter(c => c.client === client).map(c => c.role),
    ]),
  ]
    .map(r => `<option value="${esc(r)}"></option>`)
    .join('');
function scriptTemplate(c = { client: clients[0]?.name || '', role: '' }) {
  return `---\nrole_title: ${JSON.stringify(c.role)}\nclient: ${JSON.stringify(c.client)}\nroles:\n  - ${JSON.stringify(c.role)}\njob_title_in_ashby: ${JSON.stringify(c.role)}\n---\n\n## Open\nHi [name], thanks for joining.`;
}
function promptsPage() {
  const client = activePromptClient(),
    p = promptCurrent();
  return `<div class="settings prompts-settings"><h1 class="prompts-title">${mark(client)}Feedback prompts · ${esc(client.name)}</h1><p class="intro">Each prompt turns a screen's transcript into your write-up, in the client's Ashby form order. Edit one and every write-up after follows it.</p><nav class="client-tabs" aria-label="Prompt clients">${promptClients()
    .map(
      c =>
        `<button class="secondary ${c.key === client.key ? 'active' : ''}" data-prompt-client="${esc(c.name)}" aria-pressed="${c.key === client.key}">${mark(c)}${esc(c.name)}</button>`,
    )
    .join('')}</nav><div class="prompt-layout"><aside class="prompt-select">${scopedPrompts()
    .map(
      p =>
        `<button data-prompt="${esc(p.slug)}" class="${p.slug === promptCurrent()?.slug && !newPrompt ? 'active' : ''}">${mark(brand(p.client))}<span>${esc(p.name)}<span class="role-chips">${chips(p.roles)}</span></span></button>`,
    )
    .join(
      '',
    )}<button class="secondary" data-new-prompt>+ New feedback prompt</button></aside><div class="selected-prompt">${
    p
      ? [
          component(
            'assignment',
            'Assigned to',
            `<div class="assignment-summary">${mark(brand(p.client))}<span class="status">${esc(p.client)}</span>${chips(p.roles)}</div>`,
            assignmentFields(p),
          ),
          component(
            'instructions',
            'Instructions',
            preview(p.instructions),
            `<label>Instructions<textarea name="instructions" required>${esc(p.instructions)}</textarea></label>`,
          ),
          component(
            'reference',
            'Reference',
            p.reference
              ? preview(p.reference)
              : '<p class="muted">Optional: hiring manager notes, rubric</p>',
            `<label>Optional: hiring manager notes, rubric<textarea name="reference">${esc(p.reference)}</textarea></label>`,
          ),
          component(
            'name',
            'Name',
            `<p>${esc(p.name)}</p>`,
            `<label>Name<input name="name" value="${esc(p.name)}" maxlength="200" required></label>`,
          ),
        ].join('')
      : ''
  }<section class="card"><h2>Always applies</h2><details><summary>House rules</summary><div class="house-rules">${esc(promptData.houseRules)}</div></details></section>
 ${component('notetaker', 'Note taker', `<p>${esc(config.noteTakerName)} · connector ready</p>`, `<label>Preset<select id="note-preset">${['Granola', 'Fireflies', 'Otter', 'Other'].map(n => `<option ${config.noteTakerName === n ? 'selected' : ''}>${n}</option>`).join('')}</select></label><label>Connector name<input name="noteTakerName" value="${esc(config.noteTakerName)}" required></label><label>Tool prefix<input name="noteTakerPrefix" value="${esc(config.noteTakerPrefix)}" required></label>`)}
 <h2>Scripts</h2><p class="form-help">Assign a client and exact roles in the markdown frontmatter.</p>${[...scriptList.filter(s => sameClient(s, client.name)), ...(newScript ? [newScript] : [])].map(s => component('script:' + s.slug, s.role_title || 'New script', `<p>${esc(s.client || '')} · ${chips(s.roles)}</p>${preview(scriptPreview(s.text))}`, `${s.slug === '' ? '<label>Short name<input name="slug" pattern="[a-z0-9-]+" required></label>' : ''}<label>Markdown<textarea name="text" rows="14" required>${esc(s.text)}</textarea></label>`)).join('')}<button class="secondary" data-new-script>+ New script</button></div></div></div>`;
}
function editorTitle() {
  return (
    {
      assignment: 'Assigned to',
      instructions: 'Instructions',
      reference: 'Reference',
      name: 'Name',
      notetaker: 'Note taker',
    }[editor] || 'Script'
  );
}
function editorValue() {
  const f = $('#component-form');
  if (!f) return {};
  const data = Object.fromEntries(new FormData(f));
  if (editor === 'assignment')
    data.roles = [...document.querySelectorAll('#assignment-roles [data-role]')].map(
      el => el.dataset.role,
    );
  return data;
}
function editorDirty() {
  return (
    !!editor && (JSON.stringify(editorValue()) !== editorInitial || !!$('#add-role')?.value.trim())
  );
}
function beginEditor(key) {
  editor = key;
  render();
  editorInitial = JSON.stringify(editorValue());
  $('#component-form input, #component-form textarea, #component-form select')?.focus();
}
function settingsTransition(next) {
  if (editorDirty()) {
    if (editorNext) return false;
    editorNext = next;
    const modal = document.createElement('dialog');
    modal.id = 'editor-confirm-host';
    modal.className = 'editor-confirm';
    modal.setAttribute('aria-labelledby', 'editor-question');
    modal.innerHTML = `<h2 id="editor-question">Save changes to ${esc(editorTitle())}?</h2><div class="actions"><button data-editor-choice="save">Save</button><button class="secondary" data-editor-choice="discard">Discard</button><button class="secondary" data-editor-choice="keep">Keep editing</button></div><p id="confirm-message" class="inline-message" role="status"></p>`;
    modal.addEventListener('cancel', () => {
      editorNext = null;
      modal.remove();
    });
    root.append(modal);
    modal.showModal();
    return false;
  }
  editor = null;
  next();
  return true;
}
function addRole() {
  const input = $('#add-role'),
    role = input?.value.trim();
  if (!role) return;
  if (
    ![...document.querySelectorAll('#assignment-roles [data-role]')].some(
      el => el.dataset.role.toLowerCase() === role.toLowerCase(),
    )
  )
    $('#assignment-roles').insertAdjacentHTML('beforeend', roleChip(role));
  input.value = '';
}
function createPrompt(c = { client: activePromptClient().name }) {
  scopePrompts(c.client);
  newPrompt = {
    slug: 'prompt-' + Date.now().toString(36),
    name: c?.role ? c.role + ' screen' : 'New feedback prompt',
    client: c?.client || clients[0]?.name || '',
    roles: c?.role ? [c.role] : [],
    instructions: 'Write interview feedback from the transcript in the client’s Ashby form order.',
    reference: '',
  };
  page = 'prompts';
  beginEditor('assignment');
}
function createScript(c = { client: activePromptClient().name }) {
  scopePrompts(c.client);
  newScript = {
    slug: '',
    role_title: c?.role || 'New script',
    client: c?.client || clients[0]?.name,
    roles: c?.role ? [c.role] : [],
    text: scriptTemplate(c),
  };
  page = 'prompts';
  beginEditor('script:');
}
async function saveComponent() {
  if (editor === 'assignment') addRole();
  const key = editor,
    data = editorValue();
  if (key === 'notetaker') config = await api('/api/config', data);
  else if (key.startsWith('script:')) {
    const slug = data.slug || key.slice(7);
    await api('/api/scripts/' + encodeURIComponent(slug), { text: data.text });
    newScript = null;
    await loadScripts();
  } else {
    const p = promptCurrent(),
      updated = { ...p, ...data };
    await api('/api/prompts/' + encodeURIComponent(p.slug), updated);
    const at = promptData.prompts.findIndex(x => x.slug === p.slug);
    if (at < 0) promptData.prompts.push(updated);
    else promptData.prompts[at] = updated;
    promptClient = updated.client;
    promptSlug = p.slug;
    newPrompt = null;
  }
  setDay(await api('/api/day'));
  editor = null;
  settingsSaved = key;
  render();
  setTimeout(() => {
    if (settingsSaved === key) {
      settingsSaved = '';
      document.querySelectorAll('[data-saved]').forEach(el => el.remove());
    }
  }, 2000);
}
function currentClient() {
  return clients.find(b => b.key === fetchClient) || clients.find(b => b.key === 'pied-piper');
}
function renderWindow() {
  const client = currentClient(),
    el = $('#client-window');
  if (!el) return;
  if (viewState.embed) {
    el.innerHTML = '';
    return;
  }
  if (!client) return;
  el.innerHTML = `<span class="window-pill ${windowState?.open ? 'open' : ''}"><i></i>Robot Chrome · ${esc(client.name)} · ${windowState?.open ? 'Open' : 'Closed'}</span><button class="secondary" data-action="open-window" title="Sign in once. It stays signed in.">Open Robot Chrome</button><details class="window-help"><summary>What's this?</summary><div class="window-help-card"><strong>Robot Chrome</strong><p>A second Chrome that Daily Screens is allowed to use, just for ${esc(client.name)}. You sign into their Ashby there once and it stays signed in.</p><p>Daily Screens reads today's screens and résumés there, and types your write-up into the feedback form. It can't click Submit. You do.</p><p class="muted">Free. It uses Playwright, a free Microsoft tool built for software testing, and only in Robot Chrome, never your normal Chrome.</p></div></details><span id="window-message" role="status">${windowState?.open && windowState.signedIn === false ? 'Sign in to Ashby in Robot Chrome.' : ''}</span>`;
}
let windowCheck = 0;
async function refreshWindow() {
  if (viewState.embed) return;
  const client = currentClient();
  if (!client) return;
  const check = ++windowCheck;
  windowState = null;
  renderWindow();
  try {
    const result = await api('/api/window/' + encodeURIComponent(client.key));
    if (check === windowCheck) {
      windowState = result;
      renderWindow();
    }
  } catch (e) {
    message('#window-message', e.message, true);
  }
}
function setDay(value) {
  day = value;
  if (viewState.demo) day.candidates = day.candidates.filter(c => c.demo && !c.live);
}
async function loadScripts() {
  scriptList = (await api('/api/scripts')).scripts;
  for (const s of scriptList) scripts.set(s.slug, s.text);
}
function carraraPage() {
  return `<div class="settings"><div class="eyebrow-house">Our own record</div><h1>Save every candidate you screen to Carrara's Ashby.</h1><p class="intro"><b>This is Carrara's own Ashby, not a client's.</b> <b>Strongly recommended.</b> Client Ashby belongs to the client. This keeps a record of who we met and what we learned, in our own system, so your write-ups outlive your laptop. Each write-up goes in as a <b>note</b> on the candidate (not a custom feedback form, which is how client forms work). You preview and confirm every save. <b>This is separate from writing feedback</b> in a client's Ashby, which always goes through the browser (Robot Chrome) with your own login. The connector or API key below is only for saving to our own Ashby.</p><section class="card switch-row"><div><h2>Save to Carrara Ashby</h2><small>${config.carraraEnabled ? 'ON · Ready when you confirm a preview.' : 'OFF · Turn on when you’re ready.'}</small></div><button class="switch" role="switch" aria-label="Save to Carrara Ashby" aria-checked="${config.carraraEnabled}" data-action="switch"></button></section><section class="card"><h2>Connect</h2><form id="connection-form"><div class="connection-option ${config.connectionMode === 'connector' ? 'selected' : ''}"><label><input type="radio" name="connectionMode" value="connector" ${config.connectionMode === 'connector' ? 'checked' : ''}>Use my Claude Ashby connector</label><div class="connection-fields"><p class="form-help">No key needed. Uses the connector you already signed into.</p><label>Connector tool prefix<input name="connectorPrefix" value="${esc(config.connectorPrefix)}"></label></div></div><div class="connection-option ${config.connectionMode === 'apiKey' ? 'selected' : ''}"><label><input type="radio" name="connectionMode" value="apiKey" ${config.connectionMode === 'apiKey' ? 'checked' : ''}>Use an API key</label><div class="connection-fields"><label>API key<input type="password" name="apiKey" autocomplete="new-password" placeholder="${config.hasKey ? 'Key saved ••••' + esc(config.keyLast4) : 'Paste your Carrara Ashby API key'}"></label>${config.hasKey ? `<small>Key saved ••••${esc(config.keyLast4)}</small>` : ''}</div></div><div class="two-col"><label>Recruiter<input name="recruiter" value="${esc(config.recruiter)}" required></label></div><label><input name="autoSave" type="checkbox" ${config.autoSave ? 'checked' : ''}>Save automatically when a write-up is final</label><p class="form-help">Mark final opens a preview. You still confirm before sending.</p><div class="actions"><button>Save settings</button><button type="button" data-action="test" class="secondary" ${!config.carraraEnabled ? 'disabled' : ''}>Test connection</button></div><p id="connection-message" class="inline-message" role="status"></p></form></section><section class="card"><h2>Last saves</h2>${logs.length ? `<ul class="save-log">${logs.map(l => `<li><a href="${esc(l.url)}" target="_blank" rel="noopener">${esc(l.name)} ↗</a><time>${esc(new Date(l.when).toLocaleString())}</time></li>`).join('')}</ul>` : '<p class="muted">Your confirmed saves will appear here.</p>'}</section></div>`;
}
const fetchClients = () =>
  clients.filter(
    c =>
      c.key !== 'carrara' &&
      (c.windowPort || day.candidates.some(candidate => sameClient(candidate, c.name))),
  );
function closeFetchPopover(restoreFocus = false) {
  const popover = $('#fetch-popover');
  if (popover) popover.hidden = true;
  const button = $('[data-action="fetch-day"]');
  button?.setAttribute('aria-expanded', 'false');
  if (restoreFocus) button?.focus();
}
function railControls() {
  if (viewState.embed) return '';
  const choices = fetchClients();
  return `<div class="calendar-load"><div class="fetch-picker"><button class="secondary" data-action="fetch-day" aria-expanded="false" aria-controls="fetch-popover" ${fetching ? 'disabled' : ''}>Get today's screens</button><div id="fetch-popover" class="fetch-popover" hidden><p>Choose a client</p><label><input id="include-tomorrow" type="checkbox"> Include tomorrow</label>${choices.map(c => `<button class="secondary" data-fetch-client="${esc(c.key)}">${mark(c)}${esc(c.name)}</button>`).join('')}${choices.length ? '' : '<p>No clients configured yet.</p>'}</div></div><p id="calendar-message" role="status">${esc(fetchProgress)}</p></div>`;
}

function render() {
  if (!day) return;
  document.body.classList.toggle('settings-page', page === 'prompts' || page === 'carrara');
  renderWindow();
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
  if (page === 'prompts') {
    root.innerHTML = promptsPage();
    return;
  }
  if (page === 'carrara') {
    root.innerHTML = carraraPage();
    return;
  }
  const c = candidate();
  if (viewState.embed && viewState.view && c) {
    selected = c.id;
    root.innerHTML = `<section class="candidate-main guest focused-content" ${brandAttrs(brand(c.client))}>${tab === 'flipbook' ? flipbook(c) : writeup(c)}</section>`;
    updateTimer();
    return;
  }
  if (!c) {
    root.innerHTML = railControls() + '<p class="empty">No screens today.</p>';
    return;
  }
  selected = c.id;
  const b = brand(c.client);
  root.innerHTML = `<div class="today"><aside class="rail"><div class="rail-heading"><div class="eyebrow-house">Your day, prepared</div><h2>Today's screens</h2><small>${day.candidates.filter(c => effDate(c) === day.date).length} today${day.candidates.some(c => effDate(c) > day.date) ? ` · ${day.candidates.filter(c => effDate(c) > day.date).length} coming up` : ''} · ${new Date().toLocaleTimeString([], { timeZoneName: 'short' }).split(' ').pop()}</small></div><div id="rail-cards"></div>${railControls()}</aside><section class="candidate-main guest" ${brandAttrs(b)}><header class="candidate-header">${mark(b)}<div><h1>${esc(c.name)}</h1><p>${esc(c.client)} · ${esc(c.role)}</p></div>${effDate(c) !== day.date ? `<span class="day-chip ${effDate(c) > day.date ? 'future' : 'past'}">${esc(dayLabel(effDate(c), day.date))}${effDate(c) > day.date ? ' · prep' : ''}</span>` : ''}${status(c)}</header><nav class="folder-tabs" aria-label="Candidate workspace"><button data-tab="flipbook" class="${tab === 'flipbook' ? 'active' : ''}">Flipbook</button><button data-tab="writeup" class="${tab === 'writeup' ? 'active' : ''}">Write up</button></nav><div class="candidate-content">${tab === 'flipbook' ? flipbook(c) : writeup(c)}</div></section></div>`;
  renderRail();
  updateTimer();
}
function updateTimer() {
  const el = $('#writing-timer'),
    start = writing.get(selected);
  if (el && start) {
    const sec = Math.floor((Date.now() - start) / 1000);
    el.textContent = `Claude is writing… ${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
  }
}
setInterval(updateTimer, 1000);
async function openPreview() {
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
        day.candidates.find(c => c.id === id),
        { savedToCarrara: true, carraraUrl: result.url },
      );
      logs = await api('/api/carrara/log');
      $('#preview').close();
      render();
    } catch (e) {
      message('#preview-message', e.message, true);
      send.textContent = 'Close and preview again';
    }
  };
  $('#preview').showModal();
}
$('#cancel-preview').onclick = () => $('#preview').close();
function settingsData() {
  const f = $('#connection-form');
  const d = new FormData(f),
    data = {
      connectionMode: d.get('connectionMode'),
      connectorPrefix: d.get('connectorPrefix'),
      recruiter: d.get('recruiter'),
      autoSave: d.has('autoSave'),
    };
  if (d.get('apiKey')) data.apiKey = d.get('apiKey');
  return data;
}
document.addEventListener('click', async e => {
  const popover = $('#fetch-popover');
  if (popover && !popover.hidden && !e.target.closest('.fetch-picker')) closeFetchPopover();
  if (e.target === $('#job-details')) {
    const r = e.target.getBoundingClientRect();
    if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom)
      closeJobDetails();
    return;
  }
  const b = e.target.closest('button');
  if (!b) return;
  try {
    if ('jobDetails' in b.dataset) {
      openJobDetails(b);
      return;
    }
    if ('closeJob' in b.dataset) {
      closeJobDetails();
      return;
    }
    if (b.dataset.editorChoice) {
      const choice = b.dataset.editorChoice,
        next = editorNext;
      if (choice === 'keep') {
        editorNext = null;
        $('#editor-confirm-host')?.remove();
        return;
      }
      if (choice === 'save') {
        try {
          await saveComponent();
        } catch (error) {
          message('#confirm-message', error.message, true);
          return;
        }
      }
      editor = null;
      editorNext = null;
      $('#editor-confirm-host')?.remove();
      next();
      return;
    }
    if ('edit' in b.dataset) {
      settingsTransition(() => beginEditor(b.dataset.edit));
      return;
    }
    if ('cancelEditor' in b.dataset) {
      editor = null;
      render();
      return;
    }
    if ('newPrompt' in b.dataset) {
      settingsTransition(() => createPrompt());
      return;
    }
    if ('newScript' in b.dataset) {
      settingsTransition(() => createScript());
      return;
    }
    if (b.dataset.setup) {
      settingsTransition(() =>
        b.dataset.setup === 'script' ? createScript(candidate()) : createPrompt(candidate()),
      );
      return;
    }
    if (b.dataset.editPrompt) {
      settingsTransition(() => {
        scopePrompts(
          promptData.prompts.find(p => p.slug === b.dataset.editPrompt)?.client ||
            candidate()?.client,
        );
        promptSlug = b.dataset.editPrompt;
        navigate('prompts');
      });
      return;
    }
    if ('addRole' in b.dataset) {
      addRole();
      return;
    }
    if ('removeRole' in b.dataset) {
      b.closest('[data-role]').remove();
      return;
    }

    if (b.dataset.promptClient) {
      settingsTransition(() => {
        scopePrompts(b.dataset.promptClient);
        render();
      });
      return;
    }
    if (b.dataset.day) {
      const d = b.dataset.day;
      if (openDays.has(d)) openDays.delete(d);
      else openDays.add(d);
      renderRail();
      return;
    }
    if (b.dataset.page) {
      await flush();
      settingsTransition(() => {
        if (b.dataset.page === 'prompts' && page !== 'prompts')
          scopePrompts(candidate()?.client || activePromptClient().name);
        navigate(b.dataset.page);
      });
      return;
    }
    if (b.dataset.select) {
      await flush();
      selected = b.dataset.select;
      fetchClient = brand(candidate().client).key;
      resumeView = 'resume';
      navigate('today', tab);
      return;
    }
    if (b.dataset.tab) {
      await flush();
      navigate('today', b.dataset.tab);
      return;
    }
    if (b.dataset.view) {
      resumeView = b.dataset.view;
      render();
      return;
    }
    if (b.dataset.source) {
      await flush();
      source = b.dataset.source;
      render();
      return;
    }
    if (b.dataset.prompt) {
      settingsTransition(() => {
        newPrompt = null;
        promptSlug = b.dataset.prompt;
        render();
      });
      return;
    }
    if (b.dataset.scroll) {
      $('#' + b.dataset.scroll)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      document
        .querySelectorAll('[data-scroll]')
        .forEach(x => x.classList.toggle('active', x === b));
      return;
    }
    const action = b.dataset.fetchClient ? 'fetch-day' : b.dataset.action;
    if (!action) return;
    if (action === 'fetch-day') {
      if (viewState.embed || fetching) return;
      if (!b.dataset.fetchClient && fetchClients().length !== 1) {
        const popover = $('#fetch-popover');
        popover.hidden = !popover.hidden;
        b.setAttribute('aria-expanded', String(!popover.hidden));
        if (!popover.hidden) popover.querySelector('button')?.focus();
        return;
      }
    }
    await flush();
    if (action === 'fetch-day' && fetching) return;
    const c = candidate();
    b.disabled = true;
    const target =
      {
        'fetch-day': '#calendar-message',
        'open-window': '#window-message',
        'use-transcript': '#transcript-message',
        'fetch-transcript': '#transcript-message',
        write: '#write-message',
        copy: '#draft-message',
        fill: '#fill-message',
        submitted: '#fill-message',
        preview: '#save-message',
        final: '#draft-message',
        test: '#connection-message',
      }[action] || '#global-error';
    try {
      if (action === 'role-alias') {
        const sel = b.closest('.role-warn-row').querySelector('select');
        await api('/api/setup/role-alias', { id: c.id, kind: b.dataset.kind, slug: sel.value });
        location.reload();
        return;
      }
      if (action === 'carrara-retry') {
        b.textContent = 'Trying…';
        try {
          await api('/api/carrara/add', { id: c.id });
        } catch (e) {}
        day = await api('/api/day');
        render();
        return;
      }
      if (action === 'screened') {
        await savePatch(c.id, { status: 'Screened' });
        render();
      }
      if (action === 'toggle-edit') {
        if (editingDraft.has(c.id)) editingDraft.delete(c.id);
        else editingDraft.add(c.id);
        render();
      }
      if (action === 'toggle-transcript') {
        if (expandedTranscripts.has(c.id)) expandedTranscripts.delete(c.id);
        else expandedTranscripts.add(c.id);
        render();
      }
      if (action === 'open-window' && !viewState.embed) {
        const client = currentClient();
        message(target, 'Opening Robot Chrome…');
        windowState = await api('/api/window/' + encodeURIComponent(client.key) + '/open', {});
        renderWindow();
      }
      if (action === 'fetch-day') {
        const client = b.dataset.fetchClient || fetchClients()[0].key,
          includeTomorrow = !!b.dataset.fetchClient && !!$('#include-tomorrow')?.checked;
        fetchClient = client;
        closeFetchPopover();
        refreshWindow();
        fetching = true;
        const trigger = $('[data-action="fetch-day"]');
        if (trigger) trigger.disabled = true;
        fetchProgress = 'Reading Ashby…';
        message(target, fetchProgress);
        const timer = setInterval(async () => {
          try {
            const p = await api('/api/day/fetch/' + encodeURIComponent(client));
            fetchProgress = p.message;
            message(target, fetchProgress);
          } catch {}
        }, 800);
        try {
          setDay(await api('/api/day/fetch', { client, includeTomorrow }));
          await loadScripts();
          fetchProgress = 'Today’s screens are ready.';
        } finally {
          clearInterval(timer);
          fetching = false;
          render();
        }
      }

      if (action === 'use-transcript') {
        const text = $('#paste-transcript').value;
        if (!text.trim()) throw new Error('Paste a transcript first.');
        await savePatch(c.id, { transcript: text });
        source = 'note';
        render();
      }
      if (action === 'fetch-transcript') {
        message(target, 'Fetching the full transcript…');
        const result = await api('/api/transcript', { id: c.id });
        Object.assign(c, { transcript: result.text, transcriptSource: config.noteTakerName });
        if (selected === c.id && !(page === 'prompts' && editor)) render();
      }
      if (action === 'write') {
        writing.set(c.id, Date.now());
        render();
        try {
          const result = await api('/api/writeup', { id: c.id, model });
          Object.assign(c, {
            writeup: result.text,
            status: c.status === 'In Ashby' ? c.status : 'Drafted',
            demo: c.demo,
          });
          justWritten.add(c.id);
          setTimeout(() => {
            justWritten.delete(c.id);
          }, 6000);
        } finally {
          writing.delete(c.id);
          if (selected === c.id && !(page === 'prompts' && editor)) render();
        }
      }
      if (action === 'copy') {
        await navigator.clipboard.writeText(c.writeup);
        message(target, 'Copied');
      }
      if (action === 'fill') {
        message(target, 'Reading and filling the form. Submit stays yours…');
        const result = await api('/api/fill-ashby', { id: c.id });
        Object.assign(c, {
          fillResult: result,
          status: c.status === 'In Ashby' ? c.status : 'Filled',
        });
        if (selected === c.id && !(page === 'prompts' && editor)) render();
      }
      if (action === 'submitted') {
        await savePatch(c.id, { status: 'In Ashby' });
        render();
      }
      if (action === 'preview') await openPreview();
      if (action === 'final') {
        await savePatch(c.id, { final: true });
        render();
        if (config.autoSave && config.carraraEnabled) await openPreview();
      }
      if (action === 'switch') {
        config = await api('/api/config', { carraraEnabled: !config.carraraEnabled });
        render();
      }
      if (action === 'test') {
        config = await api('/api/config', settingsData());
        $('#connection-form input[name=apiKey]').value = '';
        message(target, 'Testing connection…');
        await api('/api/carrara/test', {});
        message(target, 'Connected to Carrara Ashby.');
      }
    } catch (error) {
      message(target, error.message, true);
    } finally {
      b.disabled = false;
    }
  } catch (error) {
    message('#global-error', error.message, true);
  }
});
document.addEventListener('keydown', e => {
  if (e.key === 'Escape' && $('#fetch-popover') && !$('#fetch-popover').hidden) {
    e.preventDefault();
    closeFetchPopover(true);
    return;
  }
  const dialog = $('#job-details');
  if (dialog?.open) {
    if (e.key === 'Escape') {
      e.preventDefault();
      closeJobDetails();
      return;
    }
    if (e.key === 'Tab') {
      const items = [...dialog.querySelectorAll('button, a[href]')],
        first = items[0],
        last = items.at(-1);
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    }
  }
  if (e.target.id === 'add-role' && e.key === 'Enter') {
    e.preventDefault();
    addRole();
  }
});
document.addEventListener('input', e => {
  if (e.target.id === 'draft') scheduleDraft(candidate(), e.target.value);
});
document.addEventListener('change', async e => {
  const t = e.target;
  try {
    if (t.dataset.check) {
      const c = candidate();
      await savePatch(c.id, { checklist: { [t.dataset.check]: t.checked } });
      t.closest('.sblock').classList.toggle('done', t.checked);
      $('.script-footer small').textContent =
        `${Object.values(c.checklist).filter(Boolean).length} / ${scriptSections(scripts.get(c.scriptSlug) || '').length} sections done`;
    }
    if (t.id === 'model') model = t.value;
    if (t.id === 'assignment-client') $('#role-suggestions').innerHTML = roleSuggestions(t.value);
    if (t.id === 'note-preset') {
      const name = t.value;
      $('#component-form [name=noteTakerName]').value = name;
      $('#component-form [name=noteTakerPrefix]').value =
        'mcp__claude_ai_' + (name === 'Other' ? '' : name);
    }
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
    const button = e.target.querySelector('[type=submit]');
    button.disabled = true;
    try {
      await saveComponent();
    } catch (error) {
      message('#component-message', error.message, true);
    } finally {
      button.disabled = false;
    }
    return;
  }
  if (e.target.id !== 'connection-form') return;
  e.preventDefault();
  try {
    config = await api('/api/config', settingsData());
    render();
    message('#connection-message', 'Saved locally.');
  } catch (error) {
    message('#connection-message', error.message, true);
  }
});
window.addEventListener('hashchange', async () => {
  try {
    await flush();
    route();
    if (!viewState.embed) refreshWindow();
  } catch (e) {
    message('#global-error', e.message, true);
  }
});
window.addEventListener('beforeunload', e => {
  if (pending.size || inflight.size || editorDirty()) {
    e.preventDefault();
    e.returnValue = '';
  }
});
async function init() {
  if (new URLSearchParams(location.search).get('embed') === '1')
    document.body.classList.add('embed');
  try {
    [day, config, clients, promptData, logs, { jobs: jobList }] = await Promise.all([
      api('/api/day'),
      api('/api/config'),
      api('/api/clients'),
      api('/api/prompts'),
      api('/api/carrara/log'),
      api('/api/jobs'),
    ]);
    setDay(day);
    await loadScripts();
    route();
    if (!viewState.embed) refreshWindow();
  } catch (e) {
    root.innerHTML = '<p class="empty">Could not open your day. Reload to try again.</p>';
    message('#global-error', e.message, true);
  }
}
init();
