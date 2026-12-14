/* Builds the write-up instructions the wizard saves for a job. Two inputs: the form's question titles
   (a line ending in "(score)" is a scored field: evidence comment only, never a score), and optionally the
   recruiter's own style (pasted text, or a skill file's text). Pure functions, so they're easy to test. */
export const parseFields = raw =>
  String(raw || '')
    .split(/\r?\n/)
    .map(s => s.trim())
    .filter(Boolean)
    .slice(0, 40)
    .map(line => {
      const scored = /\s*\((score|scored|you pick)\)\s*$/i.test(line);
      return { name: line.replace(/\s*\((score|scored|you pick)\)\s*$/i, '').trim(), scored };
    })
    .filter(f => f.name);

const guide = f =>
  /compensation|salary|\bcomp\b/i.test(f.name)
    ? '[Their target as they said it, base or total, and what you said about the range. Nothing else.]'
    : /location|city/i.test(f.name)
      ? '[Where they are, as they said it, or "Not confirmed".]'
      : /authoriz|visa|sponsor/i.test(f.name)
        ? '[Status as stated, and whether sponsorship was asked.]'
        : /overall|recommend/i.test(f.name)
          ? ''
          : '[The evidence from the call for this question, in your own words, with a quote or a number where there is one.]';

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
