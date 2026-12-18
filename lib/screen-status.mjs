// How a screen looks to the app: its one status, which script, prompt and job apply, role
// warnings, and its Carrara status. Pure: no files, no clock.
import { assignedSlug, roleWarnings } from './role-match.mjs';
import { fail, pick, check, isText } from './request-checks.mjs';

// One status per screen, in the order a screen moves through them. Older data kept two extra
// true/false flags (final, fillCompleted) beside the status; statusOf folds them in.
const STATUSES = ['Scheduled', 'Screened', 'Drafted', 'Final', 'Filled', 'In Ashby', 'Confirmed'];
// Feedback the recruiter submitted in the client's Ashby: "In Ashby" is their word for it (shown as
// "Marked submitted"); "Confirmed" is only set when Ashby shows their score on the interview.
export const SUBMITTED = ['In Ashby', 'Confirmed'];
const rank = status => STATUSES.indexOf(status);
// A screen that didn't happen. It leaves the normal order: no transcript fetch, no draft, no Fill.
// "Not a screen" is a meeting that was pulled or caught as a screen but wasn't one (a debrief, say).
export const DID_NOT_HAPPEN = ['No show', 'Rescheduled', 'Not a screen'];

/* Words the candidate said, from a note-taker transcript ("System audio" is the candidate side).
   Under a few dozen words means nobody really talked: most likely a no-show. */
export function looksLikeNoShow(transcript) {
  const text = String(transcript || '');
  // Only note-taker transcripts are judged: pasted text without speaker labels can't be.
  if (!/^\s*(microphone|system audio)[^:\n]*:/im.test(text)) return false;
  // Split into speaker turns; a turn runs until the next "Microphone:" or "System audio…:" label.
  const turns = text.split(/^(?=\s*(?:microphone|system audio)[^:\n]*:)/im);
  const theirWords = turns
    .filter(t => /^\s*system audio/i.test(t))
    .map(t => t.replace(/^\s*system audio[^:\n]*:/i, ''))
    .join(' ')
    .split(/\s+/)
    .filter(Boolean).length;
  return theirWords < 40;
}

export function statusOf(c) {
  if (DID_NOT_HAPPEN.includes(c.status)) return c.status;
  const stored = STATUSES.includes(c.status) ? c.status : '';
  if (SUBMITTED.includes(stored)) return stored;
  if (c.fillCompleted && rank(stored) < rank('Filled')) return 'Filled';
  if (c.final && rank(stored) < rank('Final')) return 'Final';
  if (stored) return stored;
  return (c.writeup || '').trim() ? 'Drafted' : 'Scheduled';
}

// Every status change goes through here. Returns the patch to save, or throws a plain message.
export function changeStatus(c, to) {
  const from = statusOf(c);
  if (DID_NOT_HAPPEN.includes(to)) {
    if (from === 'Filled' || SUBMITTED.includes(from))
      fail(
        "This feedback is already in the client's Ashby, so it can't be marked as not happening.",
      );
    // Any draft is set aside (kept, so Undo can bring it back), since there was no real call.
    return {
      status: to,
      final: undefined,
      fillCompleted: undefined,
      writeup: '',
      setAsideWriteup: (c.writeup || '').trim() ? c.writeup : c.setAsideWriteup,
    };
  }
  if (DID_NOT_HAPPEN.includes(from)) {
    if (to !== 'Scheduled') fail(`Undo "${from}" first.`);
    const writeup = c.setAsideWriteup || '';
    return {
      status: writeup.trim() ? 'Drafted' : 'Scheduled',
      writeup,
      setAsideWriteup: undefined,
      final: undefined,
      fillCompleted: undefined,
      // Undoing "Not a screen" is the recruiter saying it was one: the transcript check won't ask again.
      ...(from === 'Not a screen' ? { auto: { ...(c.auto || {}), screenCheck: 'screen' } } : {}),
    };
  }
  const hasWriteup = !!(c.writeup || '').trim();
  const ok = {
    Screened: rank(from) <= rank('Screened'),
    Drafted: hasWriteup && !SUBMITTED.includes(from),
    Final: hasWriteup && rank(from) <= rank('Final'),
    Filled: hasWriteup && !SUBMITTED.includes(from),
    'In Ashby': from === 'Filled' || SUBMITTED.includes(from),
    Confirmed: from === 'Filled' || SUBMITTED.includes(from),
  }[to];
  if (!ok) {
    const why = {
      Final: 'A draft is needed to mark final.',
      'In Ashby': 'Fill the form before marking it submitted.',
    }[to];
    fail(why || `Can't move this screen from ${from} to ${to}.`);
  }
  // Marking submitted again never undoes a confirmation.
  if (to === 'In Ashby' && from === 'Confirmed') to = 'Confirmed';
  // Clearing the old flags means the stored status is the only source of truth.
  return { status: to, final: undefined, fillCompleted: undefined };
}

/* The browser's edit to one screen, checked, as the patch to save. Status moves only through
   changeStatus. */
export function screenEdit(c, b) {
  const string = check(isText, 'Text must be a string.');
  const patch = pick(b, { transcript: string, writeup: string }, { sent: true });
  if (patch.writeup?.trim() && ![...SUBMITTED, ...DID_NOT_HAPPEN].includes(c.status))
    Object.assign(patch, changeStatus({ ...c, writeup: patch.writeup }, 'Drafted'));
  if ('transcript' in patch) patch.transcriptSource = 'Paste';
  if ('checklist' in b) {
    const ok =
      b.checklist &&
      typeof b.checklist === 'object' &&
      !Array.isArray(b.checklist) &&
      Object.entries(b.checklist).every(
        ([k, v]) => /^section-\d+$/.test(k) && typeof v === 'boolean',
      );
    if (!ok) fail('Invalid checklist.');
    patch.checklist = { ...c.checklist, ...b.checklist };
  }
  if ('status' in b) {
    if (!['Screened', 'In Ashby', 'Scheduled', ...DID_NOT_HAPPEN].includes(b.status))
      fail('Invalid status.');
    Object.assign(patch, changeStatus(c, b.status));
  }
  if ('final' in b) {
    if (typeof b.final !== 'boolean') fail('A draft is needed to mark final.');
    Object.assign(patch, changeStatus(c, b.final ? 'Final' : 'Drafted'));
  }
  return patch;
}

/* The new screen for a reschedule: same candidate, role, résumé, Ashby link and Carrara record,
   on the new day, with none of the old screen's call (transcript, draft, checklist, status). */
const CALL_FIELDS = [
  'transcript',
  'transcriptSource',
  'writeup',
  'setAsideWriteup',
  'status',
  'final',
  'fillCompleted',
  'checklist',
  'auto',
  'autoDrafted',
  'fillResult',
  'savedToCarrara',
  'carraraError',
  'warnings',
  'carrara',
  'demo',
  'noShowLikely',
  'start',
  'end',
];
export function rescheduledCopy(c, { id, date, time }) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date || '')) fail('Choose the new date.');
  const copy = { ...c };
  for (const k of CALL_FIELDS) delete copy[k];
  return {
    ...copy,
    id,
    screenDate: date,
    time: String(time || '').slice(0, 20) || '—',
    timeRange: String(time || '').slice(0, 40),
    start: null,
    end: null,
    live: true,
    rescheduledFrom: c.id,
  };
}

/* The truth about one screen's record in Carrara's Ashby, built only from what was really saved
   (candidate id, application id, last error), never from "it probably worked". */
export function carraraStatus(c, job, enabled) {
  if (!enabled || c.fictional) return { state: 'off', text: '', retry: false };
  const target = job?.carraraJob;
  if (c.carraraCandidateId && c.carraraApplicationId)
    return {
      state: 'attached',
      text: `In Carrara, on the "${c.carraraJob || target?.title || 'matched'}" job.`,
      retry: false,
    };
  if (c.carraraCandidateId && !target)
    return {
      state: 'no-job-match',
      text: `In Carrara as a candidate, but with no application: ${c.role ? `"${c.role}"` : 'this role'} isn't matched to a Carrara job. In Settings, open the job and pick its Carrara job. If it isn't in Carrara's Ashby, create it there first, named like "[${c.client}] ${c.role || 'Title'}".`,
      retry: false,
    };
  if (c.carraraCandidateId)
    return {
      state: 'not-attached',
      text: `In Carrara, but NOT attached to the "${target.title}" job yet.${c.carraraError ? ' ' + c.carraraError : ''}`,
      retry: true,
    };
  return {
    state: c.carraraError ? 'error' : 'not-added',
    text: c.carraraError ? `Not added to Carrara: ${c.carraraError}` : 'Not added to Carrara yet.',
    retry: true,
  };
}

/* Which screens belong on the day list: saved ones from the last two weeks (samples always), plus
   any pulled today that aren't saved yet. */
export function screensForDay({ saved, pulled, today, since }) {
  const recent = saved.filter(c => !c.live || c.screenDate >= since);
  const fresh = pulled.filter(c => c.screenDate === today && !saved.some(s => s.id === c.id));
  return [...recent, ...fresh];
}

/* One screen as the browser sees it. sample holds the shipped transcript and write-up for sample
   screens; edits saved in state win over them. */
export function screenView(c, { edits = {}, sample = {}, lists, carraraOn }) {
  const record = { ...c, ...edits };
  const view = {
    ...c,
    transcript: sample.transcript || '',
    writeup: sample.writeup || '',
    transcriptSource: sample.transcript ? 'Granola' : '',
    checklist: {},
    ...edits,
    demo: !c.live,
    scriptSlug: assignedSlug(lists.scripts, record, 'scriptSlug'),
    promptSlug: assignedSlug(lists.prompts, record, 'promptSlug'),
    jobSlug: assignedSlug(lists.jobs, record, 'jobSlug'),
    warnings: roleWarnings(record, lists),
  };
  view.status = statusOf(view);
  view.noShowLikely =
    rank(view.status) >= 0 &&
    rank(view.status) <= rank('Final') &&
    looksLikeNoShow(view.transcript);
  delete view.final; // folded into status
  delete view.fillCompleted;
  const job = lists.jobs.find(j => j.slug === view.jobSlug);
  view.carrara = carraraStatus(view, job, carraraOn);
  return view;
}

export const byStartTime = (a, b) => (a.start || '').localeCompare(b.start || '');
