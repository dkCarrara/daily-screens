import { runClaude } from './claude.mjs';
import { explainConnector } from './connector-check.mjs';
export function transcriptFromResults(results) {
  const pages = results
    .filter(r => !r.isError && /get_meeting_transcript$/i.test(r.name))
    .map(r => {
      try {
        const j = JSON.parse(r.text);
        const value = j.transcript ?? j.meetings?.[0]?.transcript ?? j.data?.transcript ?? j.text;
        return typeof value === 'string'
          ? value
          : Array.isArray(value)
            ? value.map(x => (typeof x === 'string' ? x : (x.text ?? ''))).join('\n')
            : '';
      } catch {
        return r.text;
      }
    });
  const text = pages.join('\n').trim();
  if (!text) throw new Error('No transcript returned. Check the note-taker connector and meeting.');
  return text;
}
export async function fetchTranscript(candidate, config) {
  const prefix = config.noteTakerPrefix;
  const prompt = `Use only the ${prefix} connector. Step 1: find the meeting with ${JSON.stringify(candidate.name)} on ${JSON.stringify(candidate.originalScreenDate || candidate.screenDate)} using its meeting search (by title or participant and date), or use meeting id ${JSON.stringify(candidate.noteTakerMeetingId || 'not known')}. Step 2: call its get-meeting-transcript tool for that meeting to fetch the full verbatim transcript. If the result is truncated, call it again with next_offset until it is not. Never use the transcript search tool (it only returns short fragments) and never use summaries. Then reply DONE. Do not summarize or repeat the transcript.`;
  const results = await runClaude({
    prompt,
    model: 'haiku',
    allowedTools: prefix,
    captureToolResults: true,
    timeoutMs: 180000,
  });
  try {
    return transcriptFromResults(results);
  } catch {
    const why = await explainConnector(prefix);
    if (/^Claude reached/.test(why))
      throw new Error(
        `${config.noteTakerName || 'Your note-taker'} is connected, but no transcript was found for ${candidate.name} on ${candidate.originalScreenDate || candidate.screenDate}. If the call was saved under another title, paste the transcript in instead.`,
      );
    throw new Error(why);
  }
}
