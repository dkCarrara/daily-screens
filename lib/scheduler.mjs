/* Auto-pull: reads each Ashby client's Upcoming page a few times a day so the screens are ready before the recruiter asks.
   Gentle by design: each run is one list load per client plus a read of any NEW screen (each candidate is read once), runs are
   spread over the day with a random 0-10 minute offset after each set time (fresh every day), weekends are skipped by default,
   and clients are visited one at a time with a pause between them. The app must be running (and the laptop awake). */
import { getConfig, getDay, mutate, readJSON, notify, logBackgroundError } from './store.mjs';
import { fail, pick, bool, check } from './request-checks.mjs';
import { clientWindow } from './client-window.mjs';
import { sharedFetcher, pause } from './day-fetch.mjs';
import { addPulledToCarrara } from './carrara-ashby.mjs';
import { confirmSweep } from './ashby-confirm.mjs';
import { afterCallTick, AFTER_DEFAULT } from './writeup.mjs';
import { fmtDate } from '../public/metrics.js';

export const AUTO_DEFAULT = {
  enabled: true,
  times: ['07:00', '10:30', '13:30', '16:30'],
  weekdaysOnly: true,
  tomorrowAfter: '15:00',
  openRobotChrome: true,
};
const JITTER_MIN = 10;
const toMin = t => {
  const [h, m] = String(t).split(':').map(Number);
  return h * 60 + m;
};
const fmt = m =>
  `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
const dayKey = fmtDate;
const isTime = t => /^\d{1,2}:\d{2}$/.test(t) && toMin(t) <= 1439;

/* A different offset each day for each slot, 0..10 minutes. Deterministic within a day so a restart doesn't re-roll it. */
export function jitterFor(key, time, rand) {
  let h = 0;
  for (const ch of key + time) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return Math.floor((rand ?? (h % 1000) / 1000) * (JITTER_MIN + 1));
}

/* The browser's changes to the auto-check settings, checked. Throws a plain message. */
export function validateAuto(b) {
  const out = pick(
    b,
    {
      enabled: bool('Enabled must be on or off.'),
      weekdaysOnly: bool('Weekdays only must be on or off.'),
      openRobotChrome: bool('Choose on or off.'),
      tomorrowAfter: check(isTime, 'Use a time like 15:00.'),
    },
    { sent: true },
  );
  if ('times' in b) {
    const t = (Array.isArray(b.times) ? b.times : String(b.times).split(/[,\s]+/))
      .map(s => String(s).trim())
      .filter(Boolean);
    if (!t.length || t.length > 8) fail('Use between 1 and 8 times a day.');
    if (!t.every(isTime)) fail('Use times like 07:00 and 13:30.');
    const m = [...new Set(t.map(toMin))].sort((a, b) => a - b);
    if (m.some((x, i) => i && x - m[i - 1] < 60))
      fail('Keep the times at least an hour apart. Fewer, spread-out checks are gentler on Ashby.');
    out.times = m.map(fmt);
  }
  if (b.afterCall !== undefined) {
    const a = b.afterCall;
    if (
      !a ||
      typeof a !== 'object' ||
      ['fetch', 'draft'].some(k => k in a && typeof a[k] !== 'boolean')
    )
      fail('After-call settings must be on or off.');
    out.afterCall = {};
    for (const k of ['fetch', 'draft']) if (k in a) out.afterCall[k] = a[k];
  }
  return out;
}

/* The day's check times in order, each with its jittered minute of the day (`at`). */
const slotsFor = (cfg, key, rand) =>
  [...cfg.times]
    .map(toMin)
    .sort((a, b) => a - b)
    .map(m => ({ time: fmt(m), at: m + jitterFor(key, fmt(m), rand?.(key, fmt(m))) }));

/* Which slot (if any) should run now. Runs the latest slot that is due, once; earlier missed slots (laptop was asleep) are skipped. */
export function dueSlot({ now, cfg, lastSlot, rand }) {
  if (!cfg.enabled) return null;
  const dow = now.getDay();
  if (cfg.weekdaysOnly && (dow === 0 || dow === 6)) return null;
  const key = dayKey(now),
    nowMin = now.getHours() * 60 + now.getMinutes();
  const due = slotsFor(cfg, key, rand).filter(s => s.at <= nowMin);
  if (!due.length) return null;
  const latest = due.at(-1),
    id = `${key}T${latest.time}`;
  if (lastSlot && lastSlot >= id) return null; // ISO-ish strings compare in time order
  return {
    id,
    time: latest.time,
    at: latest.at,
    includeTomorrow: nowMin >= toMin(cfg.tomorrowAfter),
  };
}
export function nextRun({ now, cfg }) {
  if (!cfg.enabled) return null;
  for (let add = 0; add < 8; add++) {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + add, 0, 0, 0);
    if (cfg.weekdaysOnly && (d.getDay() === 0 || d.getDay() === 6)) continue;
    const nowMin = add === 0 ? now.getHours() * 60 + now.getMinutes() : -1;
    const slot = slotsFor(cfg, dayKey(d)).find(s => s.at > nowMin);
    if (slot) {
      const when = new Date(d);
      when.setHours(0, slot.at, 0, 0);
      return when;
    }
  }
  return null;
}

export async function runAutoPull({
  includeTomorrow = false,
  fetcher = sharedFetcher,
  windowFor = clientWindow,
  readClients = () => readJSON('clients.json', []),
  carrara = addPulledToCarrara,
  day = getDay,
  wait = pause,
  note = notify,
  cfg,
} = {}) {
  const clients = (await readClients()).filter(
    c => !c.sample && c.key !== 'carrara' && (!c.ats || c.ats === 'ashby'),
  );
  const results = [];
  for (const [i, c] of clients.entries()) {
    if (i) await wait(4000, 9000);
    const r = { key: c.key, name: c.name, found: 0, error: null };
    try {
      const w = windowFor(c);
      let st = await w.status();
      // A client that was never connected is skipped quietly (the Settings page already shows it as not connected).
      if (!st.open && w.hasProfile?.() === false) {
        r.skipped = 'not connected';
        results.push(r);
        continue;
      }
      // Only reopen a window the person has connected before. Never open Chrome for a client that was never set up.
      if (!st.open && cfg?.openRobotChrome !== false && (w.hasProfile?.() ?? true)) {
        await w.open();
        st = await w.status();
      }
      if (!st.open)
        throw new Error(
          w.hasProfile?.() === false
            ? `${c.name}'s Ashby isn't connected yet. Settings → Connect Ashby.`
            : `Robot Chrome isn't open for ${c.name}. Open it from Settings.`,
        );
      if (st.signedIn === false)
        throw new Error(`Sign in to ${c.name}'s Ashby again (Settings → Connect Ashby).`);
      const p = await fetcher.fetchDay(c, includeTomorrow);
      r.found = p.completed || 0;
      r.asking = p.asking || 0;
      if (r.found) {
        const mine = (await day()).candidates.filter(x => x.client === c.name);
        Promise.resolve(carrara(mine)).catch(logBackgroundError('carrara add'));
      }
    } catch (e) {
      r.error = String(e.message || e).slice(0, 200);
    }
    results.push(r);
  }
  const total = results.reduce((a, r) => a + r.found, 0);
  if (total) note('Daily Screens', `${total} new screen${total === 1 ? '' : 's'} ready`);
  const asking = results.reduce((a, r) => a + (r.asking || 0), 0);
  if (asking)
    note(
      'Daily Screens',
      `${asking} interview${asking === 1 ? '' : 's'} to check: is it a screen?`,
    );
  const bad = results.find(r => r.error);
  if (bad && !total) note('Daily Screens', bad.error);
  return results;
}

let timer = null,
  running = false;
/* The saved settings (with defaults) and what the last runs left in state.json. */
async function saved() {
  const config = await getConfig();
  const cfg = { ...AUTO_DEFAULT, ...(config.autoPull || {}) };
  return { config, cfg, st: (await readJSON('state.json', {})).autoPull || {} };
}
async function autoStatus() {
  const { config, cfg, st } = await saved();
  const after = { ...AFTER_DEFAULT, ...(config.afterCall || {}) };
  return {
    config: cfg,
    afterCall: { fetch: after.fetch, draft: after.draft },
    last: st.last || null,
    next: nextRun({ now: new Date(), cfg })?.toISOString() || null,
    running,
  };
}
async function tick(now = new Date()) {
  if (running) return;
  const { config, cfg, st } = await saved();
  if (!config.setupDone) return;
  const slot = dueSlot({ now, cfg, lastSlot: st.lastSlot });
  if (!slot) return;
  running = true;
  try {
    await mutate('state.json', s => {
      s.autoPull = { ...(s.autoPull || {}), lastSlot: slot.id };
    });
    const results = await runAutoPull({ includeTomorrow: slot.includeTomorrow, cfg });
    // Once a day, with the first check: did last week's submitted feedback reach Ashby?
    await confirmSweep().catch(logBackgroundError('ashby confirm'));
    await mutate('state.json', s => {
      s.autoPull = {
        ...(s.autoPull || {}),
        last: { when: new Date().toISOString(), slot: slot.time, results },
      };
    });
  } catch (e) {
    logBackgroundError('morning check')(e);
  } finally {
    running = false;
  }
}
export function startScheduler() {
  if (timer || process.env.DAILY_SCREENS_SCHEDULER === 'off') return; // the env switch is for tests and demos
  timer = setInterval(() => {
    tick().catch(logBackgroundError('morning check'));
    afterCallTick().catch(logBackgroundError('after-call'));
  }, 60000);
  timer.unref?.();
  setTimeout(() => tick().catch(logBackgroundError('morning check')), 15000).unref?.();
}

/* GET shows the settings, the last result and the next run; POST changes them. */
export async function autoCheckRoutes(method, path, b) {
  if (path !== '/api/autopull') return undefined;
  if (method === 'GET') return autoStatus();
  if (method !== 'POST') fail('Method not allowed.', 405);
  const { afterCall, ...patch } = validateAuto(b);
  await mutate('config.local.json', c => {
    c.autoPull = { ...(c.autoPull || {}), ...patch };
    if (afterCall) c.afterCall = { ...(c.afterCall || {}), ...afterCall };
  });
  return autoStatus();
}
