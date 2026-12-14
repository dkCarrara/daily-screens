/* After a call ends: fetch the transcript from the recruiter's note-taker, then draft the feedback for them to review.
   Nothing here touches Ashby, and nothing is sent anywhere. Drafts stay on this computer until the recruiter acts.
   Gentle on purpose: it waits a few minutes after the call ends, tries a handful of times, and then stops and says so. */
import { execFile } from 'node:child_process';
import { getConfig, getDay, updateCandidate, prompts, dateToday } from './store.mjs';
import { fetchTranscript } from './notetaker.mjs';
import { runClaude } from './claude.mjs';
import { buildWritePrompt } from './writeup.mjs';
import { addDays, endsAt } from '../public/metrics.js';
export { endsAt };

export const AFTER_DEFAULT = {
  fetch: true,
  draft: true,
  waitMin: 10,
  everyMin: 10,
  maxTries: 6,
  maxDraftsPerDay: 20, // a ceiling on automatic drafts, so a glitch can't run up Claude usage
};
const ms = m => m * 60000;
/* What should happen next for this screen? Pure, so it can be tested. */
export function nextStep(c, { now, cfg, today, hasPrompt }) {
  if (c.fictional || c.status === 'In Ashby')
    return { do: 'skip', why: 'sample or already in Ashby' };
  const ends = endsAt(c);
  if (!ends) return { do: 'skip', why: 'no time to go on' };
  const date = c.screenDate || today;
  if (date < addDays(today, -1) || date > today)
    return { do: 'skip', why: 'only today and yesterday' };
  const a = c.auto || {};
  if (now < new Date(+ends + ms(cfg.waitMin)))
    return { do: 'wait', why: 'call not over yet', at: new Date(+ends + ms(cfg.waitMin)) };
  const hasT = !!(c.transcript || '').trim(),
    hasW = !!(c.writeup || '').trim();
  if (hasW) return { do: 'skip', why: 'already has a write-up' };
  if (!hasT) {
    if (!cfg.fetch) return { do: 'skip', why: 'auto-fetch is off' };
    if ((a.tries || 0) >= cfg.maxTries)
      return { do: 'skip', why: 'gave up after ' + cfg.maxTries + ' tries' };
    if (a.lastTry && now - new Date(a.lastTry) < ms(cfg.everyMin))
      return { do: 'wait', why: 'tried a moment ago' };
    return { do: 'fetch' };
  }
  if (!cfg.draft) return { do: 'skip', why: 'auto-draft is off' };
  if (!hasPrompt)
    return { do: 'skip', why: 'no feedback prompt for this client and job yet', needsPrompt: true };
  return { do: 'draft' };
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
const plain = e =>
  String(e?.message || e)
    .replace(/\s+/g, ' ')
    .slice(0, 160);

export async function afterCallSweep({
  now = new Date(),
  cfg,
  day = getDay,
  config = getConfig,
  promptList = prompts,
  get = fetchTranscript,
  write = runClaude,
  save = updateCandidate,
  note = notify,
  today = dateToday,
  max = 3,
} = {}) {
  const conf = await config();
  const c0 = { ...AFTER_DEFAULT, ...(conf.afterCall || {}), ...(cfg || {}) };
  if (!c0.fetch && !c0.draft) return [];
  const list = await promptList(),
    d = await day(),
    done = [];
  let n = 0;
  const localDay = iso => (iso ? new Intl.DateTimeFormat('en-CA').format(new Date(iso)) : '');
  let draftsToday = d.candidates.filter(c => localDay(c.auto?.drafted) === today()).length;
  for (const c of d.candidates) {
    if (n >= max) break;
    const p = list.find(p => p.slug === c.promptSlug);
    const step = nextStep(c, { now, cfg: c0, today: today(), hasPrompt: !!p });
    if (step.needsPrompt && c.auto?.error !== step.why)
      await save(c.id, { auto: { ...(c.auto || {}), error: step.why } }).catch(() => {});
    if (step.do === 'fetch') {
      n++;
      const a = c.auto || {};
      try {
        const text = await get(c, conf);
        await save(c.id, {
          transcript: text,
          transcriptSource: conf.noteTakerName + ' (auto)',
          status: c.status === 'Scheduled' ? 'Screened' : c.status,
          auto: {
            ...a,
            tries: (a.tries || 0) + 1,
            lastTry: now.toISOString(),
            fetched: now.toISOString(),
            error: '',
          },
        });
        done.push({ id: c.id, did: 'fetched' });
        c.transcript = text;
        c.auto = { ...a, fetched: now.toISOString() };
      } catch (e) {
        await save(c.id, {
          auto: {
            ...a,
            tries: (a.tries || 0) + 1,
            lastTry: now.toISOString(),
            error: `Couldn't find your transcript yet: ${plain(e)}`,
          },
        }).catch(() => {});
        done.push({ id: c.id, did: 'fetch-failed' });
        continue;
      }
    }
    const again =
      (c.transcript || '').trim() &&
      !(c.writeup || '').trim() &&
      c0.draft &&
      p &&
      (step.do === 'draft' || step.do === 'fetch');
    if (again && draftsToday >= c0.maxDraftsPerDay) {
      done.push({ id: c.id, did: 'draft-limit' });
      continue;
    }
    if (again) {
      n++;
      draftsToday++;
      try {
        const text = await write({
          prompt: buildWritePrompt(
            p,
            { ...c, transcriptSource: c.transcriptSource || conf.noteTakerName },
            c.transcript,
          ),
          model: 'sonnet',
        });
        await save(c.id, {
          writeup: text,
          status: 'Drafted',
          final: undefined,
          fillCompleted: undefined,
          autoDrafted: true,
          auto: { ...(c.auto || {}), drafted: now.toISOString(), error: '' },
        });
        done.push({ id: c.id, did: 'drafted' });
        note('Daily Screens', `${c.firstName || c.name}'s feedback is ready to review`);
      } catch (e) {
        await save(c.id, {
          auto: { ...(c.auto || {}), error: `Couldn't draft the feedback: ${plain(e)}` },
        }).catch(() => {});
        done.push({ id: c.id, did: 'draft-failed' });
      }
    }
  }
  return done;
}
let running = false;
export async function afterCallTick() {
  if (running) return;
  running = true;
  try {
    await afterCallSweep();
  } catch {
  } finally {
    running = false;
  }
}
