// What the browser may send: one small declarative checker, the field rules it uses, and the
// settings the browser may change. Pure (no files, no clock), so the public demo uses it too.

/* Throw an error whose message is meant for the user, with an HTTP status. */
export const fail = (message, status = 400) => {
  throw Object.assign(new Error(message), { status });
};

/* Field rules: each takes the value sent and returns it cleaned, or fails with the user's message. */
export const check =
  (ok, why, clean = v => v) =>
  v =>
    ok(v) ? clean(v) : fail(why);
export const isText = v => typeof v === 'string';
/* A required short text, trimmed, or a plain "Enter …" message. */
export const text = (label, max = 200) =>
  check(
    v => isText(v) && v.trim() && v.length <= max,
    `Enter ${label}.`,
    v => v.trim(),
  );
/* Optional text, cut to a length. */
export const upTo = max => v => String(v || '').slice(0, max);
export const bool = why => check(v => typeof v === 'boolean', why);

/* Each rule applied to its field of body, in order. With { sent: true }, only the fields the body
   has (so a patch never clears what it didn't mention). */
export function pick(body, rules, { sent = false } = {}) {
  const out = {};
  for (const [k, rule] of Object.entries(rules)) if (!sent || k in body) out[k] = rule(body[k]);
  return out;
}

const SWITCH = bool('Switch values must be true or false.'),
  PREFIX = check(v => isText(v) && /^mcp__[A-Za-z0-9_]+$/.test(v), 'Use a valid MCP tool prefix.'),
  SHORT_NAME = check(
    v => isText(v) && v.trim() && v.length <= 100,
    'Enter a short name.',
    v => v.trim(),
  );
/* Which settings the browser may change, and what counts as a valid value. */
export const settingsPatch = b =>
  pick(
    b,
    {
      carraraEnabled: SWITCH,
      autoSave: SWITCH,
      addOnPull: SWITCH,
      connectorPrefix: PREFIX,
      noteTakerPrefix: PREFIX,
      noteTakerName: SHORT_NAME,
      recruiter: SHORT_NAME,
      connectionMode: check(v => ['connector', 'apiKey'].includes(v), 'Choose a connection mode.'),
      apiKey: check(
        v => isText(v) && v.length <= 1000 && v.trim().length >= 4,
        'Enter a valid API key.',
        v => v.trim(),
      ),
      chromePort: check(
        v => Number.isInteger(v) && v >= 1024 && v <= 65535,
        'Choose a Chrome port from 1024 to 65535.',
      ),
    },
    { sent: true },
  );
