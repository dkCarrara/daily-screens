/* Builds demo-site/: the real pages plus a small in-browser fake of the local server, filled with made-up data.
   Nothing is saved or sent anywhere except the visitor's own browser. Deploy demo-site/ to any static host (Vercel, GitHub Pages, ...). */
import { readFile, writeFile, readdir, mkdir, rm, cp } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { scriptFields } from '../lib/store.mjs';
import { HOUSE_RULES } from '../lib/writeup.mjs';
const R = new URL('../', import.meta.url),
  SAMPLE = new URL('../sample-data/', import.meta.url),
  OUT = new URL('../demo-site/', import.meta.url);
const j = async p => JSON.parse(await readFile(new URL(p, SAMPLE), 'utf8'));
const t = async p => readFile(new URL(p, SAMPLE), 'utf8').catch(() => '');
const list = async d => (await readdir(new URL(d, SAMPLE))).filter(f => !f.startsWith('.'));
const pkg = JSON.parse(await readFile(new URL('package.json', R), 'utf8'));

const clients = await j('clients.json');
const jobs = await Promise.all((await list('jobs/')).map(f => j('jobs/' + f)));
const prompts = await Promise.all((await list('prompts/')).map(f => j('prompts/' + f)));
const scripts = await Promise.all(
  (await list('scripts/')).map(async f => {
    const text = await t('scripts/' + f);
    return { ...scriptFields(text), slug: f.replace(/\.md$/, ''), text };
  }),
);
const seeds = await j('candidates.json');
const CLIENT = 'Pied Piper',
  ROLE = 'Software Engineer, Compression',
  SLUG = prompts[0].slug;

/* The sample's two candidates, plus a week of made-up screens so the Calendar and Screen-a-lytics have something to show. dayOffset = days from today. */
const base = await Promise.all(
  seeds.map(async c => {
    const { fictional, ...rest } = c;
    const transcript = await t(`demo/${c.id}.transcript.txt`),
      writeup = await t(`demo/${c.id}.writeup.md`);
    return {
      ...rest,
      live: true,
      dayOffset: 0,
      sampleCandidate: true,
      transcript,
      writeup,
      status: writeup ? 'Drafted' : 'Scheduled',
      transcriptSource: transcript ? 'Granola (demo)' : '',
      briefingUrl: 'https://app.ashbyhq.com/interview-briefings/demo',
    };
  }),
);
const HEAD = (await t('demo/riley.writeup.md'))
  .split('\n')
  .filter(l => l.startsWith('## '))
  .map(l => l.slice(3));
const stubWriteup = name =>
  HEAD.map(
    h =>
      `## ${h}\n${/Recommendation/.test(h) ? '(you pick)' : `(Demo) The drafted answer for ${name} would appear here, written from the transcript.`}`,
  ).join('\n\n');
const stubTranscript = name =>
  `[DEMO TRANSCRIPT. ${name} is made up.]\n\nMicrophone: Hi ${name.split(' ')[0]}, thanks for making the time.\n\nSystem audio (${name}): Thanks for having me. Happy to talk about my compression work.\n`;
const mk = (id, name, off, time, company, title, status, o = {}) => {
  const [first, ...rest] = name.split(' ');
  return {
    id,
    name,
    firstName: first,
    lastInitial: rest.at(-1)[0],
    time,
    timeRange: time,
    title,
    company,
    recentCompany: company,
    city: o.city || 'Brooklyn',
    location: (o.city || 'Brooklyn') + ', NY',
    email: null,
    phone: null,
    source: 'Sourced (made up)',
    linkedin: null,
    linkedinSource: 'resume',
    ashby: null,
    summary: 'Made-up demo candidate.',
    experience: [
      {
        title,
        company,
        note: '',
        dates: '2021 – Present',
        bullets: [
          'Worked on data compression and performance.',
          'Wrote benchmarks the whole team used.',
        ],
      },
    ],
    education: [
      { school: 'State University', degree: 'B.S., Computer Science', dates: '2014 – 2018' },
    ],
    skills: ['C++', 'Rust', 'Benchmarking'],
    extra: '',
    role: ROLE,
    scriptSlug: SLUG,
    promptSlug: SLUG,
    briefingUrl: 'https://app.ashbyhq.com/interview-briefings/demo',
    client: CLIENT,
    interview: 'Initial Phone Screen',
    live: true,
    dayOffset: off,
    start: null,
    end: null,
    demo: false,
    sampleCandidate: true,
    status,
    transcript: o.t ? stubTranscript(name) : '',
    writeup: o.w ? stubWriteup(name) : '',
    transcriptSource: o.t ? 'Granola (demo)' : '',
  };
};
const extra = [
  mk('alex-rivera', 'Alex Rivera', -1, '10:00 AM', 'Packwell', 'Staff Engineer', 'In Ashby', {
    t: 1,
    w: 1,
  }),
  mk('priya-nair', 'Priya Nair', -2, '2:00 PM', 'Tidewater Systems', 'Senior Engineer', 'Drafted', {
    t: 1,
    w: 1,
  }),
  mk(
    'marcus-webb',
    'Marcus Webb',
    -2,
    '3:30 PM',
    'Northfield Media',
    'Software Engineer',
    'Screened',
    { t: 1 },
  ),
  mk('dana-ortiz', 'Dana Ortiz', -1, '1:00 PM', 'Harbor Labs', 'Software Engineer', 'Scheduled'),
  mk('jordan-ellis', 'Jordan Ellis', 1, '11:00 AM', 'Brightwave', 'Senior Engineer', 'Scheduled'),
  mk('mei-tanaka', 'Mei Tanaka', 1, '3:30 PM', 'Packwell', 'Software Engineer', 'Scheduled', {
    city: 'Queens',
  }),
  mk(
    'omar-haddad',
    'Omar Haddad',
    2,
    '10:00 AM',
    'Entropy Works',
    'Principal Engineer',
    'Scheduled',
  ),
  mk(
    'lena-fischer',
    'Lena Fischer',
    4,
    '1:30 PM',
    'Northfield Media',
    'Software Engineer',
    'Scheduled',
  ),
];
const data = {
  version: pkg.version,
  clients,
  jobs,
  prompts,
  scripts,
  candidates: [...base, ...extra],
  houseRules: HOUSE_RULES,
  headings: HEAD,
};

await rm(OUT, { recursive: true, force: true });
await mkdir(OUT, { recursive: true });
await cp(new URL('public/', R), OUT, { recursive: true });
await writeFile(new URL('demo-data.json', OUT), JSON.stringify(data));
await cp(new URL('scripts/demo-api.js', R), new URL('demo-api.js', OUT));
// The pretend server uses the app's own pure rules (status changes, edits, settings), not copies.
for (const f of ['screen-status.mjs', 'role-match.mjs', 'request-checks.mjs'])
  await cp(new URL('lib/' + f, R), new URL('lib/' + f, OUT), { recursive: true });
// The demo has no setup or settings: those happen in the real app on your laptop.
// /setup (the Settings link and "Set up my own") points to the install guide instead.
const GUIDE = 'https://app.notion.com/p/4316b1a6e6e7817f9079c70970dbaf0d';
await writeFile(
  new URL('setup.html', OUT),
  `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Daily Screens · Live demo</title><link rel="icon" href="/icon.svg" type="image/svg+xml"><link rel="stylesheet" href="/app.css"></head><body><header class="topbar"><div class="wordmark"><span>Daily Screens</span></div><nav aria-label="Main"><a class="navlink" href="/">Today</a><a class="navlink" href="/calendar">Calendar</a></nav></header><main id="root"><section class="card" style="max-width:560px;margin:48px auto;padding:28px"><h2>Set it up on your own laptop</h2><p>This is a live demo with made-up people, so there's nothing to set up here. Your real Daily Screens runs on your own laptop, with your clients and candidates kept there.</p><p><a class="sample-cta" href="${GUIDE}" target="_blank" rel="noopener">Open the install guide →</a></p><p class="form-help"><a href="/">Back to the demo</a></p></section></main></body></html>`,
);
for (const f of ['index.html', 'calendar.html']) {
  let h = await readFile(new URL(f, OUT), 'utf8');
  h = h
    .replace('<head>', '<head><script src="/demo-api.js"></script>')
    .replace(/<title>[^<]*<\/title>/, '<title>Daily Screens · Live demo</title>');
  await writeFile(new URL(f, OUT), h);
}
await writeFile(new URL('robots.txt', OUT), 'User-agent: *\nDisallow: /\n');
console.log(
  `demo-site built: ${fileURLToPath(OUT)} (${data.candidates.length} made-up screens, v${pkg.version})`,
);
