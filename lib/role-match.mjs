/* Matching a candidate's role to a script, a write-up style and a job.
   Ashby's wording ("Senior Product Manager") is rarely identical to how the recruiter saved the job ("Staff/Senior Product Manager"),
   so a match is, in order: the exact name (ignoring case), then the same title once level words are ignored, but only if exactly one
   item fits. Anything else is never guessed: the candidate gets a visible warning with a one-click fix (see roleWarnings). */
const normalized = value =>
  String(value || '')
    .trim()
    .toLowerCase();
const LEVELS = new Set([
  'staff',
  'senior',
  'sr',
  'junior',
  'jr',
  'principal',
  'lead',
  'associate',
  'mid',
  'i',
  'ii',
  'iii',
  'iv',
]);
export const coreRole = value =>
  normalized(value)
    .replace(/[^a-z0-9]+/g, ' ')
    .split(' ')
    .filter(w => w && !LEVELS.has(w))
    .join(' ');
export const matchesRole = (role, roles) =>
  Array.isArray(roles) &&
  !!normalized(role) &&
  roles.some(r => typeof r === 'string' && normalized(r) === normalized(role));
export const matchesClient = (item, client) =>
  !!normalized(client) && normalized(item.client) === normalized(client);
export function findByRole(items, client, role) {
  const mine = items.filter(item => matchesClient(item, client));
  const exact = mine.find(item => matchesRole(role, item.roles));
  if (exact) return { item: exact };
  const core = coreRole(role);
  if (!core) return {};
  const loose = mine.filter(
    item => Array.isArray(item.roles) && item.roles.some(r => coreRole(r) === core),
  );
  if (loose.length === 1) return { item: loose[0], loose: true };
  return loose.length > 1 ? { ambiguous: loose } : {};
}
/* A slug saved on the candidate is only trusted if that item still exists and belongs to the
   candidate's own client. Anything else falls back to matching by role within that client. */
export function assignedSlug(items, candidate, key) {
  const kept =
    candidate[key] &&
    items.find(item => item.slug === candidate[key] && matchesClient(item, candidate.client));
  return kept ? kept.slug : findByRole(items, candidate.client, candidate.role).item?.slug || null;
}
const KINDS = [
  ['script', 'scriptSlug', 'interview script', s => s.role_title || s.slug],
  ['prompt', 'promptSlug', 'write-up style', p => p.name || p.slug],
  ['job', 'jobSlug', 'job', j => j.title || j.slug],
];
/* What is missing for this candidate, in plain words, with the choices that could fix it. Empty list means all three matched. */
export function roleWarnings(candidate, lists) {
  const out = [];
  for (const [kind, key, noun, label] of KINDS) {
    const items = lists[kind === 'script' ? 'scripts' : kind === 'prompt' ? 'prompts' : 'jobs'];
    if (assignedSlug(items, candidate, key)) continue;
    const { ambiguous } = findByRole(items, candidate.client, candidate.role);
    const options = items
      .filter(i => matchesClient(i, candidate.client))
      .map(i => ({ slug: i.slug, label: label(i) }));
    out.push({
      kind,
      noun,
      role: candidate.role,
      options,
      message:
        `No ${noun} is set up for the role "${candidate.role}".` +
        (ambiguous ? ` More than one looks close, so the app didn't guess.` : '') +
        (options.length
          ? ` Pick the one that is the same job and the app will remember it.`
          : ` Add one for ${candidate.client} in Settings.`),
    });
  }
  return out;
}
