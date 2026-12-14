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
