import {runClaude} from './claude.mjs';
export function transcriptFromResults(results) {
 const pages=results.filter(r=>!r.isError&&/transcript/i.test(r.name)).map(r=>{
  try {const j=JSON.parse(r.text); const value=j.transcript??j.meetings?.[0]?.transcript??j.data?.transcript??j.text;return typeof value==='string'?value:Array.isArray(value)?value.map(x=>typeof x==='string'?x:x.text??'').join('\n'):'';} catch {return r.text;}
 });
 const text=pages.join('\n').trim();if(!text)throw new Error('No transcript returned. Check the note-taker connector and meeting.');return text;
}
export async function fetchTranscript(candidate,config) {
 const prefix=config.noteTakerPrefix;
 const prompt=`Use only the ${prefix} connector. Find the meeting with ${JSON.stringify(candidate.name)} on ${JSON.stringify(candidate.originalScreenDate||candidate.screenDate)}, or use meeting id ${JSON.stringify(candidate.noteTakerMeetingId||'not known')}. Fetch the full raw transcript. Request all pages, using next_offset or pagination until not truncated. Do not use summaries. Then reply DONE. Do not summarize or repeat the transcript.`;
 return transcriptFromResults(await runClaude({prompt,model:'haiku',allowedTools:prefix,captureToolResults:true,timeoutMs:180000}));
}
