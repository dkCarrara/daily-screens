// Did the recruiter's feedback reach the client's Ashby? On a candidate's Ashby page, each interview
// under "Interview Progress" lists its interviewers, each with a badge: their score once their
// feedback is submitted, "?" until then. So: find this screen's interview by its date and time, find
// the recruiter's name on it, and read the badge. Nothing is guessed: if any of that can't be found,
// the answer is "couldn't confirm".
//
// A quiet visitor: one page per check (two if the screen has no candidate link yet), only when the
// recruiter clicks "I submitted it", plus once a day for at most 10 unconfirmed screens from the last
// week, with pauses between pages.
import { clientWindow, signedInUrl } from './client-window.mjs';
import { changeStatus, SUBMITTED } from './screen-status.mjs';
import { pause } from './day-fetch.mjs';
import {
  readJSON,
  mutate,
  getCandidate,
  getDay,
  getConfig,
  updateCandidate,
  findClient,
  dateToday,
  fail,
  logBackgroundError,
} from './store.mjs';
import { addDays } from '../public/metrics.js';

const MONTHS = 'jan feb mar apr may jun jul aug sep oct nov dec'.split(' ');
const squash = s =>
  String(s || '')
    .toLowerCase()
    .replace(/\s+/g, '');
const DATE_LINE =
  /\b(?:mon|tue|wed|thu|fri|sat|sun)[a-z]*,?\s+(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+\d{1,2},?\s+\d{4}/i;

/* "2026-12-16" and "11:00 AM" as they appear squashed on the page: "dec16,2026", "11:00am". */
export function interviewWhen(screenDate, time) {
  const [y, m, d] = String(screenDate || '')
    .split('-')
    .map(Number);
  const day = y && m && d ? `${MONTHS[m - 1]}${d},${y}` : '';
  const t = String(time || '').match(/(\d{1,2}):(\d{2})\s*([ap])\.?m/i);
  return { day, clock: t ? `${Number(t[1])}:${t[2]}${t[3].toLowerCase()}m` : null };
}

/* Pure: the page's text -> { state: 'confirmed' | 'pending' | 'unknown', why }. */
export function feedbackOnPage(text, { recruiter, screenDate, time }) {
  const name = squash(recruiter);
  if (!name)
    return { state: 'unknown', why: 'Add your name in Settings so the app can find you in Ashby.' };
  const when = interviewWhen(screenDate, time);
  const lines = String(text || '')
    .split('\n')
    .map(l => l.trim())
    .filter(Boolean);
  const onDay = lines
    .map((l, i) => (DATE_LINE.test(l) && when.day && squash(l).includes(when.day) ? i : -1))
    .filter(i => i >= 0);
  const atTime = when.clock ? onDay.filter(i => squash(lines[i]).includes(when.clock)) : [];
  const rows = atTime.length ? atTime : onDay.length === 1 ? onDay : [];
  if (!rows.length)
    return { state: 'unknown', why: "Couldn't find this interview on the candidate's Ashby page." };
  for (const start of rows) {
    for (let j = start + 1; j < Math.min(lines.length, start + 14); j++) {
      if (DATE_LINE.test(lines[j])) break; // the next interview
      const line = squash(lines[j]);
      if (!line.includes(name)) continue;
      const badge = line.split(name).pop() || squash(lines[j + 1]);
      if (/^\d$/.test(badge)) return { state: 'confirmed', why: '' };
      if (badge === '?')
        return {
          state: 'pending',
          why: 'Ashby still shows "?" next to your name on this interview, so your feedback isn\'t submitted yet.',
        };
      return { state: 'unknown', why: "Found you on the interview, but couldn't read your badge." };
    }
  }
  return { state: 'unknown', why: "Couldn't find your name on this interview in Ashby." };
}

/* A candidate's own Ashby page, from any Ashby link that names the candidate's id. */
const CANDIDATE_ID =
  /\/candidates\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/i;
export const candidatePage = url => {
  const id = String(url || '').match(CANDIDATE_ID)?.[1];
  return id ? `https://app.ashbyhq.com/candidates/${id}` : null;
};

/* Robot Chrome reads the candidate's page (through the briefing if there is no candidate link yet). */
async function readInAshby(c, client, recruiter) {
  const { browser, context } = await clientWindow(client).attach();
  const tab = await context.newPage();
  try {
    const open = async url => {
      await tab.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 });
      if (!signedInUrl(tab.url(), client))
        throw new Error(`Sign in to ${client.name}'s Ashby in Robot Chrome, then check again.`);
    };
    let page = candidatePage(c.ashby);
    if (!page) {
      if (!c.briefingUrl) throw new Error('This screen has no Ashby link to check.');
      await open(c.briefingUrl);
      await tab.waitForTimeout(2500);
      const links = await tab.evaluate(() =>
        [...document.querySelectorAll('a[href]')].map(a => a.href),
      );
      page = links.map(candidatePage).find(Boolean);
      if (!page) throw new Error("Couldn't find the candidate's page from the briefing.");
      await pause();
    }
    await open(page);
    let text = '';
    for (let i = 0; i < 25 && !/interview progress/i.test(text); i++) {
      await tab.waitForTimeout(800);
      text = await tab.evaluate(() => document.body.innerText);
    }
    return {
      ...feedbackOnPage(text, { recruiter, screenDate: c.screenDate, time: c.time || c.timeRange }),
      page,
    };
  } finally {
    await tab.close().catch(logBackgroundError('ashby-confirm: closing the tab'));
    await browser.close();
  }
}

/* Check one screen and save what Ashby showed. Confirmed moves it to "Confirmed"; anything else
   keeps its status and says why. */
export async function confirmScreen(id, { read = readInAshby } = {}) {
  const c = await getCandidate(id);
  if (c.fictional) fail('This is a sample screen: there is nothing in Ashby to check.');
  if (c.status !== 'Filled' && !SUBMITTED.includes(c.status))
    fail('Fill the form and submit it in Ashby first.');
  const client = findClient(await readJSON('clients.json', []), c.client);
  if (!client) fail(`${c.client} isn't set up as a client.`);
  let r;
  try {
    r = await read(c, client, (await getConfig()).recruiter);
  } catch (e) {
    r = {
      state: 'unknown',
      why: String(e.message || e)
        .split('\n')[0]
        .slice(0, 200),
    };
  }
  const patch = {
    ashbyCheck: { state: r.state, why: r.why || '', at: new Date().toISOString() },
    ...(r.page && !candidatePage(c.ashby) ? { ashby: r.page } : {}),
    ...(r.state === 'confirmed' && c.status !== 'Confirmed' ? changeStatus(c, 'Confirmed') : {}),
  };
  await updateCandidate(id, patch);
  return getCandidate(id);
}

/* Once a day, with the first morning check: unconfirmed screens from the last week (marked
   submitted, or filled and never marked), at most 10, only for clients whose Robot Chrome is open
   and signed in. */
export async function confirmSweep({
  max = 10,
  days = 7,
  read = readInAshby,
  wait = pause,
  windowFor = clientWindow,
  today = dateToday(),
} = {}) {
  const st = await readJSON('state.json', {});
  if (st.confirmSweep?.day === today) return [];
  await mutate('state.json', s => {
    s.confirmSweep = { day: today };
  });
  const clients = await readJSON('clients.json', []);
  const ready = new Map();
  const due = (await getDay()).candidates
    .filter(
      c =>
        c.live &&
        !c.fictional &&
        ['Filled', 'In Ashby'].includes(c.status) &&
        (c.screenDate || '') >= addDays(today, -days),
    )
    .slice(0, max);
  const done = [];
  for (const c of due) {
    const client = findClient(clients, c.client);
    if (!client) continue;
    if (!ready.has(client.key)) {
      const s = await windowFor(client)
        .status()
        .catch(() => ({}));
      ready.set(client.key, !!s.open && s.signedIn !== false);
    }
    if (!ready.get(client.key)) continue;
    if (done.length) await wait();
    const after = await confirmScreen(c.id, { read });
    done.push({ id: c.id, state: after.ashbyCheck?.state });
  }
  return done;
}
