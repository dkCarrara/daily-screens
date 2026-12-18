/* Simple, honest numbers for the Calendar tab. One file, used by the browser and by the tests.
   A "screen" here is { id, name, client, role, date:'YYYY-MM-DD', time, status, hasTranscript, hasWriteup }.
   status is one of: Scheduled, Screened, Drafted, Final, Filled, In Ashby (marked submitted),
   Confirmed (Ashby shows the score), or No show / Rescheduled /
   Not a screen (screens that didn't happen: counted on their own, never as held or still ahead). */
// Feedback submitted in the client's Ashby: marked by the recruiter, or confirmed in Ashby.
export const isSubmitted = s => s.status === 'In Ashby' || s.status === 'Confirmed';
/* A screen's last three steps: the client's copy submitted, Carrara's copy saved (or Carrara is off),
   and done. A screen that didn't happen has nothing left to do. */
export function finishSteps(c, carraraOn) {
  if (didNotHappen(c)) return { client: true, carrara: true, done: true, started: false };
  const client = isSubmitted(c),
    carrara = !carraraOn || !!c.savedToCarrara;
  return { client, carrara, done: client && carrara, started: c.status !== 'Scheduled' };
}
export const didNotHappen = s =>
  s.status === 'No show' || s.status === 'Rescheduled' || s.status === 'Not a screen';
// It happened if you've marked it or have a transcript/write-up, and it wasn't a no-show or reschedule.
export const isHeld = s =>
  !didNotHappen(s) && (s.status !== 'Scheduled' || !!s.hasWriteup || !!s.hasTranscript);
const isPending = s => !isHeld(s) && !didNotHappen(s);
const pct = (a, b) => (b ? Math.round((a / b) * 100) : null);

export function summarize(screens, { from = null, to = null, today }) {
  const rows = screens.filter(s => (!from || s.date >= from) && (!to || s.date <= to));
  const held = rows.filter(isHeld);
  const out = {
    total: rows.length,
    held: held.length,
    ahead: rows.filter(s => isPending(s) && s.date >= today).length, // still to come (today or later)
    unmarked: rows.filter(s => isPending(s) && s.date < today).length, // date has passed, never marked screened
    noShows: rows.filter(s => s.status === 'No show').length,
    rescheduled: rows.filter(s => s.status === 'Rescheduled').length,
    written: held.filter(s => s.hasWriteup).length,
    inAshby: held.filter(isSubmitted).length,
    needWriteup: held.filter(s => !s.hasWriteup).length, // happened, no feedback drafted yet
    toSubmit: held.filter(s => s.hasWriteup && !isSubmitted(s)).length, // drafted, not marked submitted in Ashby yet
  };
  out.writtenPct = pct(out.written, out.held);
  out.inAshbyPct = pct(out.inAshby, out.held);
  const byClient = new Map(),
    byDay = new Map();
  for (const s of rows) {
    const c = byClient.get(s.client) || {
      client: s.client,
      total: 0,
      held: 0,
      written: 0,
      inAshby: 0,
    };
    c.total++;
    if (isHeld(s)) {
      c.held++;
      if (s.hasWriteup) c.written++;
      if (isSubmitted(s)) c.inAshby++;
    }
    byClient.set(s.client, c);
    const d = byDay.get(s.date) || { date: s.date, total: 0, held: 0 };
    d.total++;
    if (isHeld(s)) d.held++;
    byDay.set(s.date, d);
  }
  out.byClient = [...byClient.values()].sort(
    (a, b) => b.total - a.total || a.client.localeCompare(b.client),
  );
  out.byDay = [...byDay.values()].sort((a, b) => a.date.localeCompare(b.date));
  return out;
}

/* ---- dates (local, no time-zone surprises) ---- */
export const parseDate = s => {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y, m - 1, d);
};
export const fmtDate = d =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
export const addDays = (s, n) => {
  const d = parseDate(s);
  d.setDate(d.getDate() + n);
  return fmtDate(d);
};
export const weekStart = s => {
  const d = parseDate(s);
  const dow = (d.getDay() + 6) % 7;
  d.setDate(d.getDate() - dow);
  return fmtDate(d);
}; // Monday
export const monthStart = s => s.slice(0, 8) + '01';
export const monthEnd = s => {
  const d = parseDate(monthStart(s));
  d.setMonth(d.getMonth() + 1);
  d.setDate(0);
  return fmtDate(d);
};
const WD = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'],
  MO = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const shortDate = s => {
  const d = parseDate(s);
  return `${WD[d.getDay()]} ${MO[d.getMonth()]} ${d.getDate()}`;
};
export function dayLabel(s, today) {
  if (s === today) return 'Today';
  if (s === addDays(today, 1)) return 'Tomorrow · ' + shortDate(s);
  if (s === addDays(today, -1)) return 'Yesterday · ' + shortDate(s);
  return shortDate(s);
}
export const timeMinutes = t => {
  const m = String(t || '').match(/(\d{1,2}):(\d{2})\s*([AP]M)?/i);
  if (!m) return 9999;
  let h = +m[1] % 12;
  if (/pm/i.test(m[3] || '')) h += 12;
  else if (!m[3] && +m[1] === 12) h = 12;
  return h * 60 + +m[2];
};
export const sortScreens = list =>
  [...list].sort(
    (a, b) =>
      a.date.localeCompare(b.date) ||
      timeMinutes(a.time) - timeMinutes(b.time) ||
      a.name.localeCompare(b.name),
  );

/* When a call ends: the real end time if we have it, else start + 45 minutes. null = can't tell. */
export function endsAt(c) {
  if (c.end) {
    const d = new Date(c.end);
    if (!isNaN(d)) return d;
  }
  const date = c.live && c.screenDate ? c.screenDate : null;
  if (!date) return null;
  const t = timeMinutes(String(c.time || c.timeRange || '').replace(/\s*[–-].*$/, ''));
  if (t === 9999) return null;
  const [y, mo, d] = date.split('-').map(Number);
  return new Date(y, mo - 1, d, 0, t + 45);
}
