/* Auto-pull: reads each Ashby client's Upcoming page a few times a day so the screens are ready before the recruiter asks.
   Gentle by design: each run is one list load per client plus a read of any NEW screen (each candidate is read once), runs are
   spread over the day with a random 0-10 minute offset after each set time (fresh every day), weekends are skipped by default,
   and clients are visited one at a time with a pause between them. The app must be running (and the laptop awake). */
import { execFile } from 'node:child_process';
import { getConfig, getDay, mutate, readJSON } from './store.mjs';
import { clientWindow } from './client-window.mjs';
import { sharedFetcher, pause } from './day-fetch.mjs';
import { addPulledToCarrara } from './carrara-ashby.mjs';
import { afterCallTick, AFTER_DEFAULT } from './after-call.mjs';

export const AUTO_DEFAULT = {
  enabled: true,
  times: ['07:00', '10:30', '13:30', '16:30'],
  weekdaysOnly: true,
  tomorrowAfter: '15:00',
  openRobotChrome: true,
};
export const JITTER_MIN = 10;
export const toMin = t => {
  const [h, m] = String(t).split(':').map(Number);
  return h * 60 + m;
};
const fmt = m =>
  `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
export const dayKey = d =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/* A different offset each day for each slot, 0..10 minutes. Deterministic within a day so a restart doesn't re-roll it. */
export function jitterFor(key, time, rand) {
  let h = 0;
  for (const ch of key + time) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return Math.floor((rand ?? (h % 1000) / 1000) * (JITTER_MIN + 1));
}

export function validateAuto(b) {
  const out = {};
  if ('enabled' in b) {
    if (typeof b.enabled !== 'boolean') throw new Error('Enabled must be on or off.');
    out.enabled = b.enabled;
  }
  if ('weekdaysOnly' in b) {
    if (typeof b.weekdaysOnly !== 'boolean') throw new Error('Weekdays only must be on or off.');
    out.weekdaysOnly = b.weekdaysOnly;
  }
  if ('openRobotChrome' in b) {
    if (typeof b.openRobotChrome !== 'boolean') throw new Error('Choose on or off.');
    out.openRobotChrome = b.openRobotChrome;
  }
  if ('tomorrowAfter' in b) {
    if (!/^\d{1,2}:\d{2}$/.test(b.tomorrowAfter) || toMin(b.tomorrowAfter) > 1439)
      throw new Error('Use a time like 15:00.');
    out.tomorrowAfter = b.tomorrowAfter;
  }
  if ('times' in b) {
    const t = (Array.isArray(b.times) ? b.times : String(b.times).split(/[,\s]+/))
      .map(s => String(s).trim())
      .filter(Boolean);
    if (!t.length || t.length > 8) throw new Error('Use between 1 and 8 times a day.');
    if (t.some(x => !/^\d{1,2}:\d{2}$/.test(x) || toMin(x) > 1439))
      throw new Error('Use times like 07:00 and 13:30.');
    const m = [...new Set(t.map(toMin))].sort((a, b) => a - b);
    for (let i = 1; i < m.length; i++)
      if (m[i] - m[i - 1] < 60)
        throw new Error(
          'Keep the times at least an hour apart. Fewer, spread-out checks are gentler on Ashby.',
        );
    out.times = m.map(fmt);
  }
  return out;
}

/* Which slot (if any) should run now. Runs the latest slot that is due, once; earlier missed slots (laptop was asleep) are skipped. */
export function dueSlot({ now, cfg, lastSlot, rand }) {
  if (!cfg.enabled) return null;
  const dow = now.getDay();
  if (cfg.weekdaysOnly && (dow === 0 || dow === 6)) return null;
  const key = dayKey(now),
    nowMin = now.getHours() * 60 + now.getMinutes();
  const slots = [...cfg.times]
    .map(toMin)
    .sort((a, b) => a - b)
    .map(m => ({ m, time: fmt(m), at: m + jitterFor(key, fmt(m), rand?.(key, fmt(m))) }));
  const due = slots.filter(s => s.at <= nowMin);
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
    const key = dayKey(d);
    const nowMin = add === 0 ? now.getHours() * 60 + now.getMinutes() : -1;
    const slot = [...cfg.times]
      .map(toMin)
      .sort((a, b) => a - b)
      .map(m => ({ time: fmt(m), at: m + jitterFor(key, fmt(m)) }))
      .find(s => s.at > nowMin);
    if (slot) {
      const when = new Date(d);
      when.setHours(0, slot.at, 0, 0);
      return when;
    }
  }
  return null;
}

const notify = (title, msg) => {
  if (process.platform !== 'darwin') return;
  try {
    execFile(
      'osascript',
      ['-e', `display notification ${JSON.stringify(msg)} with title ${JSON.stringify(title)}`],
      () => {},
    );
  } catch {}
};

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
      if (r.found) {
        Promise.resolve(carrara((await day()).candidates.filter(x => x.client === c.name))).catch(
          () => {},
        );
      }
    } catch (e) {
      r.error = String(e.message || e).slice(0, 200);
    }
    results.push(r);
  }
  const total = results.reduce((a, r) => a + r.found, 0);
  if (total) note('Daily Screens', `${total} new screen${total === 1 ? '' : 's'} ready`);
  const bad = results.find(r => r.error);
  if (bad && !total) note('Daily Screens', bad.error);
  return results;
}

let timer = null,
  running = false;
export async function autoConfig() {
  const c = await getConfig();
  return { ...AUTO_DEFAULT, ...(c.autoPull || {}) };
}
export async function autoStatus() {
  const cfg = await autoConfig(),
    st = (await readJSON('state.json', {})).autoPull || {};
  const after = { ...AFTER_DEFAULT, ...((await getConfig()).afterCall || {}) };
  return {
    config: cfg,
    afterCall: { fetch: after.fetch, draft: after.draft },
    last: st.last || null,
    next: nextRun({ now: new Date(), cfg })?.toISOString() || null,
    running,
  };
}
export async function tick(now = new Date()) {
  if (running) return;
  const config = await getConfig();
  if (!config.setupDone) return;
  const cfg = { ...AUTO_DEFAULT, ...(config.autoPull || {}) };
  const st = (await readJSON('state.json', {})).autoPull || {};
  const slot = dueSlot({ now, cfg, lastSlot: st.lastSlot });
  if (!slot) return;
  running = true;
  try {
    await mutate('state.json', s => {
      s.autoPull = { ...(s.autoPull || {}), lastSlot: slot.id };
    });
    const results = await runAutoPull({ includeTomorrow: slot.includeTomorrow, cfg });
    await mutate('state.json', s => {
      s.autoPull = {
        ...(s.autoPull || {}),
        last: { when: new Date().toISOString(), slot: slot.time, results },
      };
    });
  } catch {
  } finally {
    running = false;
  }
}
export function startScheduler() {
  if (timer || process.env.DAILY_SCREENS_SCHEDULER === 'off') return; // the env switch is for tests and demos
  timer = setInterval(() => {
    tick().catch(() => {});
    afterCallTick().catch(() => {});
  }, 60000);
  timer.unref?.();
  setTimeout(() => tick().catch(() => {}), 15000).unref?.();
}
