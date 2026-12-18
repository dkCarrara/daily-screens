// The write-up: the instructions the wizard builds for a job, the prompt that drafts feedback from
// a transcript, fetching the transcript from the note-taker, and doing both by itself after a
// call. Nothing here touches Ashby or sends anything anywhere.
import { runClaude, explainConnector } from './claude.mjs';
import { DID_NOT_HAPPEN, SUBMITTED, looksLikeNoShow, changeStatus } from './screen-status.mjs';
import { screenCheckPrompt, transcriptVerdict } from './screen-check.mjs';
import {
  getConfig,
  getDay,
  updateCandidate,
  prompts,
  dateToday,
  notify,
  logBackgroundError,
} from './store.mjs';
import { addDays, endsAt, fmtDate } from '../public/metrics.js';

export const HOUSE_RULES =
  'House rules (always apply):\n- Write only from the transcript. Never invent signal, numbers, titles or quotes. If something wasn\'t covered, say "Not covered in the screen."\n- Leave every score and the Overall Recommendation blank: write "(you pick)" there. For a scored field, still write the evidence comment.\n- Compensation goes only under Compensation Expectations, never anywhere else.\n- No phone numbers, emails, Zoom links or passcodes.\n- Output Markdown only: one "## <Ashby field name>" heading per form field, in form order, then the text for that field. No preamble, no sign-off.';
export function buildWritePrompt(p, w, transcript) {
  return [
    `You are drafting the recruiter's interview feedback for a ${w.client} recruiter screen. The recruiter reviews it before anything goes into the ATS.`,
    `Candidate: ${w.name}\nRole: ${w.role ?? 'unknown'}\nInterview: ${w.interview ?? 'unknown'}\nDate: ${w.screenDate ?? 'unknown'}`,
    `# Job instructions (${p.name})\n\n${p.instructions}`,
    p.reference.trim() ? `# Reference\n\n${p.reference}` : '',
    HOUSE_RULES,
    `# Transcript (${w.transcriptSource || 'Note taker'}; "Microphone" is the recruiter, "System audio" is the candidate)\n\n${transcript}`,
    `Now write the feedback for ${w.name}.`,
  ]
    .filter(Boolean)
    .join('\n\n');
}

/* Draft the write-up for screen c with prompt p and save it as a draft. */
export async function draftWriteup(
  c,
  p,
  { model = 'sonnet', source, extra = {}, write = runClaude },
) {
  const text = await write({
    prompt: buildWritePrompt(p, { ...c, transcriptSource: source }, c.transcript),
    model,
  });
  const status = SUBMITTED.includes(c.status)
    ? {}
    : changeStatus({ ...c, writeup: text }, 'Drafted');
  return { text, patch: { writeup: text, ...status, ...extra } };
}

/* The form's question titles, one per line. A line ending in "(score)" is a scored field:
   evidence comment only, never a score. */
const SCORED = /\s*\((score|scored|you pick)\)\s*$/i;
export const parseFields = raw =>
  String(raw || '')
    .split(/\r?\n/)
    .map(s => s.trim())
    .filter(Boolean)
    .slice(0, 40)
    .map(line => ({ name: line.replace(SCORED, '').trim(), scored: SCORED.test(line) }))
    .filter(f => f.name);

const guide = f =>
  /compensation|salary|\bcomp\b/i.test(f.name)
    ? '[Their target as they said it, base or total, and what you said about the range. Nothing else.]'
    : /location|city/i.test(f.name)
      ? '[Where they are, as they said it, or "Not confirmed".]'
      : /authoriz|visa|sponsor/i.test(f.name)
        ? '[Status as stated, and whether sponsorship was asked.]'
        : '[The evidence from the call for this question, in your own words, with a quote or a number where there is one.]';

/* The write-up instructions the wizard saves for a job: the form's fields and, optionally, the
   recruiter's own style (pasted text, or a skill file's text). */
export function buildInstructions({ role, clientName, fields, rules = '', styleText = '' }) {
  const list = fields
    .map(f => {
      if (/overall|recommend/i.test(f.name)) return `## ${f.name}\n(you pick)`;
      if (f.scored) return `## ${f.name}\n(you pick)\n[Evidence comment only. No score.]`;
      return `## ${f.name}\n${guide(f)}`;
    })
    .join('\n\n');
  const style = String(styleText || '').trim();
  return `# ${role} screen write-up

Write my feedback for a ${clientName} recruiter screen from the transcript, laid out like the Ashby feedback form so I can check it field by field. The reader that matters most is the hiring manager. They read it cold, so each answer should tell them what was said, what it shows, and what to probe next.

The transcript is below. Do not look anything up and do not ask me anything.

## Hard rules
1. **Zero questions.** No clarifying question, no closing menu. Finish in one pass. If something is missing, say so inside that field ("Not covered in the screen").
2. **Never invent signal.** Every claim traces to something said in the transcript. Quotes are word for word, trimmed to what matters. Thin evidence is "Not enough signal", never a guess.
3. **Scores and Overall Recommendation stay blank.** Write "(you pick)". For a scored field, still write the evidence.
4. **Compensation only under the compensation field.** Never anywhere else.
5. If the transcript has no candidate audio, or the call ended early, write what is there and say what is missing.

## Voice
- First person, as the recruiter. Short plain sentences. Direct. Say it once.
- No hype words (strong, solid, impressive, great). No hedging. No corporate phrasing. Nothing that sounds like AI.
- No em dashes. Use commas, periods and colons.
- Evidence over opinion. If a line would read true for any candidate, cut it.

## Strengths and concerns
Where a field asks about a story or a skill, write two to four sentences of what they said, then "(+)" lines for what was strong and "(–)" lines for what was thin or missing. One finding per line, with the evidence inside it. Questions that were not asked are not negatives; say "Not asked".
${style ? `\n## My own style\nThis is how I write feedback. Follow it wherever it does not conflict with the rules above.\n\n${style}\n` : ''}${rules.trim() ? `\n## My own rules\n${rules.trim()}\n` : ''}
## Output
One "## <field name>" heading per form field, in exactly this order, using exactly these names. No preamble, no sign-off.

${list}

## Before you finish
- Every field is there, in order, with the names above.
- Scores and Overall Recommendation say "(you pick)".
- Compensation appears once, in the compensation field.
- Every quote appears in the transcript.
`;
}

/* The full transcript from the note-taker connector's get-meeting-transcript results. */
function transcriptFromResults(results) {
  const pages = results
    .filter(r => !r.isError && /get_meeting_transcript$/i.test(r.name))
    .map(r => {
      try {
        const j = JSON.parse(r.text);
        const value = j.transcript ?? j.meetings?.[0]?.transcript ?? j.data?.transcript ?? j.text;
        if (typeof value === 'string') return value;
        if (!Array.isArray(value)) return '';
        return value.map(x => (typeof x === 'string' ? x : (x.text ?? ''))).join('\n');
      } catch {
        return r.text;
      }
    });
  return pages.join('\n').trim();
}
export async function fetchTranscript(candidate, config) {
  const prefix = config.noteTakerPrefix;
  const date = candidate.originalScreenDate || candidate.screenDate;
  const prompt = `Use only the ${prefix} connector. Step 1: find the meeting with ${JSON.stringify(candidate.name)} on ${JSON.stringify(date)} using its meeting search (by title or participant and date), or use meeting id ${JSON.stringify(candidate.noteTakerMeetingId || 'not known')}. Step 2: call its get-meeting-transcript tool for that meeting to fetch the full verbatim transcript. If the result is truncated, call it again with next_offset until it is not. Never use the transcript search tool (it only returns short fragments) and never use summaries. Then reply DONE. Do not summarize or repeat the transcript.`;
  const results = await runClaude({
    prompt,
    model: 'haiku',
    allowedTools: prefix,
    captureToolResults: true,
    timeoutMs: 180000,
  });
  const text = transcriptFromResults(results);
  if (text) return text;
  const why = await explainConnector(prefix);
  if (/^Claude reached/.test(why))
    throw new Error(
      `${config.noteTakerName || 'Your note-taker'} is connected, but no transcript was found for ${candidate.name} on ${date}. If the call was saved under another title, paste the transcript in instead.`,
    );
  throw new Error(why);
}

/* ---- After a call: fetch the transcript, then draft the feedback for the recruiter to review.
   Gentle on purpose: it waits a few minutes after the call ends, tries a handful of times, and
   then stops and says so. ---- */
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
  if (c.fictional || SUBMITTED.includes(c.status))
    return { do: 'skip', why: 'sample or already in Ashby' };
  if (DID_NOT_HAPPEN.includes(c.status)) return { do: 'skip', why: c.status.toLowerCase() };
  const ends = endsAt(c);
  if (!ends) return { do: 'skip', why: 'no time to go on' };
  const date = c.screenDate || today;
  if (date < addDays(today, -1) || date > today)
    return { do: 'skip', why: 'only today and yesterday' };
  const a = c.auto || {};
  const ready = new Date(+ends + ms(cfg.waitMin));
  if (now < ready) return { do: 'wait', why: 'call not over yet', at: ready };
  if ((c.writeup || '').trim()) return { do: 'skip', why: 'already has a write-up' };
  if (!(c.transcript || '').trim()) {
    if (!cfg.fetch) return { do: 'skip', why: 'auto-fetch is off' };
    if ((a.tries || 0) >= cfg.maxTries)
      return { do: 'skip', why: 'gave up after ' + cfg.maxTries + ' tries' };
    if (a.lastTry && now - new Date(a.lastTry) < ms(cfg.everyMin))
      return { do: 'wait', why: 'tried a moment ago' };
    return { do: 'fetch' };
  }
  if (!cfg.draft) return { do: 'skip', why: 'auto-draft is off' };
  if (a.screenCheck === 'unsure') return { do: 'skip', why: 'waiting for you: was this a screen?' };
  if (!hasPrompt)
    return { do: 'skip', why: 'no feedback prompt for this client and job yet', needsPrompt: true };
  return { do: 'draft' };
}

/* Check 2: does the opening of the transcript read like a screen with this candidate? A quick,
   text-only Claude call. If Claude can't be reached the answer is "unsure", so nothing is drafted
   until the recruiter decides. */
export async function isItAScreen(c, write = runClaude) {
  try {
    return transcriptVerdict(
      await write({ prompt: screenCheckPrompt(c, c.transcript), model: 'haiku' }),
    );
  } catch (e) {
    return { verdict: 'unsure', reason: `Couldn't check the transcript: ${plain(e)}` };
  }
}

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
  check = c => isItAScreen(c, write),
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
  const saveQuietly = (id, patch) => save(id, patch).catch(logBackgroundError('after-call save'));
  let n = 0;
  let draftsToday = d.candidates.filter(
    c => c.auto?.drafted && fmtDate(new Date(c.auto.drafted)) === today(),
  ).length;
  for (const c of d.candidates) {
    if (n >= max) break;
    const p = list.find(p => p.slug === c.promptSlug);
    const step = nextStep(c, { now, cfg: c0, today: today(), hasPrompt: !!p });
    if (step.needsPrompt && c.auto?.error !== step.why)
      await saveQuietly(c.id, { auto: { ...(c.auto || {}), error: step.why } });
    if (step.do === 'fetch') {
      n++;
      const a = c.auto || {};
      const tried = { ...a, tries: (a.tries || 0) + 1, lastTry: now.toISOString() };
      try {
        const text = await get(c, conf);
        await save(c.id, {
          transcript: text,
          transcriptSource: conf.noteTakerName + ' (auto)',
          ...(c.status === 'Scheduled' ? changeStatus(c, 'Screened') : {}),
          auto: { ...tried, fetched: now.toISOString(), error: '' },
        });
        done.push({ id: c.id, did: 'fetched' });
        c.transcript = text;
        c.auto = { ...a, fetched: now.toISOString() };
      } catch (e) {
        await saveQuietly(c.id, {
          auto: { ...tried, error: `Couldn't find your transcript yet: ${plain(e)}` },
        });
        done.push({ id: c.id, did: 'fetch-failed' });
        continue;
      }
    }
    const draft =
      (c.transcript || '').trim() &&
      !(c.writeup || '').trim() &&
      c0.draft &&
      p &&
      (step.do === 'draft' || step.do === 'fetch');
    if (!draft) continue;
    // A transcript with almost nothing from the candidate is most likely a no-show: don't draft
    // feedback from it. The screen shows "Looks like a no-show" with a button to mark it.
    if (looksLikeNoShow(c.transcript)) {
      await saveQuietly(c.id, { auto: { ...(c.auto || {}), noShowSuspected: true, error: '' } });
      done.push({ id: c.id, did: 'no-show-suspected' });
      continue;
    }
    if (draftsToday >= c0.maxDraftsPerDay) {
      done.push({ id: c.id, did: 'draft-limit' });
      continue;
    }
    n++;
    draftsToday++;
    // Check 2: draft only from a transcript that reads like a screen with this candidate.
    if (c.auto?.screenCheck !== 'screen') {
      const { verdict, reason } = await check(c);
      const auto = {
        ...(c.auto || {}),
        screenCheck: verdict,
        screenCheckReason: reason,
        error: '',
      };
      if (verdict !== 'screen') {
        const status = verdict === 'not_screen' ? changeStatus(c, 'Not a screen') : {};
        await saveQuietly(c.id, { ...status, auto });
        done.push({ id: c.id, did: verdict === 'not_screen' ? 'not-a-screen' : 'screen-unsure' });
        continue;
      }
      c.auto = auto;
    }
    try {
      const { patch } = await draftWriteup(c, p, {
        source: c.transcriptSource || conf.noteTakerName,
        write,
        extra: {
          autoDrafted: true,
          auto: { ...(c.auto || {}), drafted: now.toISOString(), error: '' },
        },
      });
      await save(c.id, patch);
      done.push({ id: c.id, did: 'drafted' });
      note('Daily Screens', `${c.firstName || c.name}'s feedback is ready to review`);
    } catch (e) {
      await saveQuietly(c.id, {
        auto: { ...(c.auto || {}), error: `Couldn't draft the feedback: ${plain(e)}` },
      });
      done.push({ id: c.id, did: 'draft-failed' });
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
  } finally {
    running = false;
  }
}
