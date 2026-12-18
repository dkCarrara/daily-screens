// The Calendar page: screens by week, month or all time, Screen-a-lytics, and adding a screen.
import {
  summarize,
  isHeld,
  didNotHappen,
  isSubmitted,
  weekStart,
  monthStart,
  monthEnd,
  addDays,
  parseDate,
  fmtDate,
  shortDate,
  sortScreens,
} from './metrics.js';
import { $, api, esc, options } from './common.js';
let data,
  clients = [],
  jobs = [],
  today,
  view = 'week',
  anchor;
const color = name => clients.find(c => c.name === name)?.color || '#6b645b';
const badge = s => {
  if (didNotHappen(s)) return [s.status, 'b-out'];
  if (isHeld(s)) {
    if (s.status === 'Confirmed') return ['Confirmed ✓', 'b-ashby'];
    if (s.status === 'In Ashby') return ['Marked submitted', 'b-ashby'];
    if (s.hasWriteup) return ['Drafted', 'b-draft'];
    return ['Needs write-up', 'b-need'];
  }
  return s.date < today ? ['Not marked', 'b-miss'] : ['Scheduled', 'b-sched'];
};
const open = s => {
  location.href = `/#candidate=${encodeURIComponent(s.id)}&tab=${isHeld(s) ? 'writeup' : 'flipbook'}`;
};
const range = () =>
  view === 'week'
    ? { from: weekStart(anchor), to: addDays(weekStart(anchor), 6) }
    : view === 'month'
      ? { from: monthStart(anchor), to: monthEnd(anchor) }
      : { from: null, to: null };
const title = () => {
  const { from, to } = range();
  if (view === 'all') return 'All time';
  if (view === 'month')
    return parseDate(from).toLocaleDateString([], { month: 'long', year: 'numeric' });
  const a = parseDate(from),
    b = parseDate(to);
  return `${a.toLocaleDateString([], { month: 'short', day: 'numeric' })} – ${b.toLocaleDateString([], { month: 'short', day: 'numeric' })}`;
};

function chip(s) {
  const [t, cls] = badge(s);
  return `<button class="chip" style="--c:${esc(color(s.client))}" data-open="${esc(s.id)}"><span class="t">${esc(s.time || 'time tbd')}</span><span class="n">${esc(s.name)}</span><span class="c">${esc(s.client)}</span><span class="badge ${cls}">${t}</span></button>`;
}
function tiles(m) {
  const p = v => (v === null ? '–' : v + '%');
  return `<div class="tiles"><div class="tile"><b>${m.held}</b><span>Screens held</span><small>of ${m.total} in this range</small></div>
 <div class="tile"><b>${m.ahead}</b><span>Still ahead</span><small>scheduled, not yet held</small></div>
 <div class="tile ${m.writtenPct === 100 ? 'good' : ''}"><b>${p(m.writtenPct)}</b><span>Written up</span><small>${m.written} of ${m.held} held</small></div>
 <div class="tile ${m.inAshbyPct === 100 ? 'good' : ''}"><b>${p(m.inAshbyPct)}</b><span>Submitted to client</span><small>${m.inAshby} of ${m.held} held, in the client's Ashby</small></div></div>`;
}
function todo(m) {
  const items = [];
  if (m.needWriteup)
    items.push(
      `<a href="#" data-first="need">${m.needWriteup} need${m.needWriteup === 1 ? 's' : ''} a write-up</a>`,
    );
  if (m.toSubmit)
    items.push(
      `<a href="#" data-first="submit">${m.toSubmit} drafted, not submitted to the client yet</a>`,
    );
  if (m.unmarked)
    items.push(
      `<a class="red" href="#" data-first="unmarked">${m.unmarked} past screen${m.unmarked === 1 ? '' : 's'} not marked</a>`,
    );
  const missed = [
    m.noShows && `${m.noShows} no-show${m.noShows === 1 ? '' : 's'}`,
    m.rescheduled && `${m.rescheduled} rescheduled`,
  ].filter(Boolean);
  if (missed.length) items.push(`<span class="muted-note">${missed.join(' · ')}</span>`);
  return `<div class="todo">${items.length ? items.join('') : m.total ? '<span>✓ Nothing waiting on you</span>' : ''}</div>`;
}
function byClient(m) {
  if (!m.byClient.length) return '';
  const max = Math.max(...m.byClient.map(c => c.total));
  return `<div class="panel"><h2>Screen-a-lytics · by client</h2>${m.byClient.map(c => `<div class="bar-row" style="--c:${esc(color(c.client))}"><b>${esc(c.client)}</b><div class="track" title="${c.held} held of ${c.total}"><i class="held" style="width:${(c.held / max) * 100}%"></i><i class="rest" style="width:${((c.total - c.held) / max) * 100}%"></i></div><span class="muted">${c.held} held · ${c.total} total</span></div>`).join('')}<small class="muted">Solid = held. Lighter = still ahead or not marked.</small></div>`;
}
function weekGrid(rows) {
  const days = Array.from({ length: 7 }, (_, i) => addDays(weekStart(anchor), i)).filter(
    (d, i) => i < 5 || rows.some(s => s.date === d),
  );
  return `<div class="grid week" style="--cols:${days.length}">${days
    .map(d => {
      const list = sortScreens(rows.filter(s => s.date === d)),
        cls = d === today ? 'today' : d < today ? 'past' : 'future';
      const sub =
        d === today ? 'Today' : d === addDays(today, 1) ? 'Tomorrow' : d < today ? '' : 'prep';
      return `<div class="day ${cls}"><div class="dh"><span>${esc(shortDate(d))}</span><small>${sub}</small></div>${list.length ? list.map(chip).join('') : '<div class="none">No screens</div>'}<button class="addday" data-add="${d}">+ Add</button></div>`;
    })
    .join('')}</div>`;
}
function monthGrid(rows) {
  const first = monthStart(anchor),
    last = monthEnd(anchor),
    start = weekStart(first);
  const cells = [];
  for (let d = start; d <= addDays(weekStart(last), 6); d = addDays(d, 1)) {
    const inMonth = d >= first && d <= last,
      list = sortScreens(rows.filter(s => s.date === d));
    cells.push(
      `<div class="day mday ${inMonth ? '' : 'empty-month'} ${d === today ? 'today' : d < today ? 'past' : 'future'}" ${inMonth ? `data-week="${d}"` : ''}>${
        inMonth
          ? `<div class="num">${parseDate(d).getDate()}</div>${list
              .slice(0, 3)
              .map(
                s => `<span class="mini" style="--c:${esc(color(s.client))}">${esc(s.name)}</span>`,
              )
              .join(
                '',
              )}${list.length > 3 ? `<div class="more">+${list.length - 3} more</div>` : ''}`
          : ''
      }</div>`,
    );
  }
  return `<div class="grid month">${['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map(w => `<div class="muted" style="text-align:center;font-weight:700">${w}</div>`).join('')}${cells.join('')}</div>`;
}
function weeksBars(all) {
  const weeks = new Map();
  for (const s of all) {
    const w = weekStart(s.date);
    weeks.set(w, (weeks.get(w) || 0) + 1);
  }
  const keys = [...weeks.keys()].sort().slice(-10);
  if (!keys.length) return '';
  const max = Math.max(...keys.map(k => weeks.get(k)));
  return `<div class="panel"><h2>Screen-a-lytics · screens per week</h2><div class="weeks">${keys.map(k => `<div><i style="height:${(weeks.get(k) / max) * 90}px"></i>${weeks.get(k)}<br>${esc(shortDate(k).replace(/^\w+ /, ''))}</div>`).join('')}</div></div>`;
}

function render() {
  const { from, to } = range(),
    rows = data.filter(s => (!from || s.date >= from) && (!to || s.date <= to)),
    m = summarize(data, { from, to, today });
  $('#app').innerHTML = `<div class="toolbar"><h1>${esc(title())}</h1>
  <div class="seg">${['week', 'month', 'all'].map(v => `<button data-view="${v}" class="${view === v ? 'on' : ''}">${v[0].toUpperCase() + v.slice(1)}</button>`).join('')}</div>
  ${view !== 'all' ? `<button class="ghost" data-nav="-1">◀</button><button class="ghost" data-nav="0">Today</button><button class="ghost" data-nav="1">▶</button>` : ''}
  <button class="primary grow" data-add="${today}">+ Add a screen</button></div>
  <div class="lytics-head"><h2>Screen-a-lytics</h2><small>simple numbers for ${esc(title())}, and they add up</small></div>
  ${tiles(m)}${todo(m)}
  ${view === 'week' ? weekGrid(rows) : view === 'month' ? monthGrid(rows) : weeksBars(data)}
  ${byClient(m)}
  ${data.length ? '' : '<p class="muted">No screens yet. Add one, or use Get today\'s screens on the Today page.</p>'}`;
  const bind = (attr, fn) =>
    document.querySelectorAll(`[data-${attr}]`).forEach(b => (b.onclick = e => fn(b.dataset, e)));
  bind('view', d => {
    view = d.view;
    render();
  });
  bind('nav', d => {
    const n = +d.nav;
    if (!n) anchor = today;
    else if (view === 'week') anchor = addDays(anchor, 7 * n);
    else {
      const m = parseDate(monthStart(anchor));
      m.setMonth(m.getMonth() + n);
      anchor = fmtDate(m);
    }
    render();
  });
  bind('open', d => open(data.find(s => s.id === d.open)));
  bind('week', d => {
    anchor = d.week;
    view = 'week';
    render();
  });
  bind('add', d => addDialog(d.add));
  bind('first', (d, e) => {
    e.preventDefault();
    const t = sortScreens(rows).find(s =>
      d.first === 'need'
        ? isHeld(s) && !s.hasWriteup
        : d.first === 'submit'
          ? isHeld(s) && s.hasWriteup && !isSubmitted(s)
          : !isHeld(s) && !didNotHappen(s) && s.date < today,
    );
    if (t) open(t);
  });
}
function addDialog(date) {
  const real = clients.filter(c => !c.sample && c.key !== 'carrara');
  const dlg = $('#add'),
    f = $('#addform');
  if (!real.length) {
    f.innerHTML =
      '<h2>Add a client first</h2><p class="muted">Screens belong to a client and a job. Set one up in the wizard, then come back.</p><div class="acts"><button class="primary" value="x" id="goset">Open setup</button><button class="ghost" value="x">Close</button></div>';
    dlg.showModal();
    $('#goset').onclick = () => {
      location.href = '/setup';
    };
    return;
  }
  const roles = c => jobs.filter(j => j.client === c).map(j => j.roles?.[0] || j.title);
  f.innerHTML = `<h2>Add a screen</h2><label>Candidate name</label><input id="an" required>
  <div class="row"><div style="flex:1"><label>Date</label><input id="ad" type="date" value="${esc(date)}"></div><div style="flex:1"><label>Time</label><input id="at" placeholder="10:00 AM"></div></div>
  <label>Client</label><select id="ac">${options(real.map(c => c.name))}</select>
  <label>Job</label><select id="ar"></select><div class="err" id="aerr"></div><div class="acts"><button class="ghost" value="cancel" formnovalidate>Cancel</button><button class="primary" id="asave" value="x">Add screen</button></div>`;
  const fill = () => {
    const r = roles($('#ac').value);
    $('#ar').innerHTML = r.length
      ? options(r)
      : '<option value="">(no job yet, add one in Settings)</option>';
  };
  fill();
  $('#ac').onchange = fill;
  $('#asave').onclick = async e => {
    e.preventDefault();
    $('#aerr').textContent = '';
    try {
      if (!$('#an').value.trim()) throw new Error("Enter the candidate's name.");
      if (!$('#ar').value) throw new Error('Pick a job. Add one in Settings first.');
      await api('/api/setup/candidate', {
        client: $('#ac').value,
        role: $('#ar').value,
        name: $('#an').value.trim(),
        date: $('#ad').value,
        time: $('#at').value.trim(),
      });
      dlg.close();
      await load();
      render();
    } catch (er) {
      $('#aerr').textContent = er.message;
    }
  };
  dlg.showModal();
}
async function load() {
  const [cal, cl, jb] = await Promise.all([
    api('/api/calendar'),
    api('/api/clients'),
    api('/api/jobs'),
  ]);
  data = cal.screens;
  today = cal.today;
  clients = cl;
  jobs = jb.jobs;
  anchor = anchor || today;
}
load()
  .then(render)
  .catch(e => {
    $('#app').innerHTML = `<p class="err">${esc(e.message)}</p>`;
  });
