// /setup: the Get started wizard, one step at a time, each step saving through the setup API
// before moving on. Settings (/setup#manage) is in settings.js; a step opened from Settings
// (S.edit) goes back there when it is done.
import { $, api, esc, autoTimes, fmt12, copyText, options } from './common.js';
import { showManage, loadDoctor, loadConnector, CONNECT_HELP } from './settings.js';

const STEPS = [
  ['welcome', 'Welcome'],
  ['you', 'About you'],
  ['client', 'Client'],
  ['ashby', 'Connect their Ashby'],
  ['job', 'Job'],
  ['script', 'Interview script'],
  ['format', 'Feedback form questions'],
  ['screen', 'Your first screen'],
  ['record', 'Keep your records'],
  ['auto', 'Auto-check for screens'],
  ['done', 'All set'],
];
export const STEP = Object.fromEntries(STEPS.map(([key], n) => [key, n]));
const CLAUDE_PATH = -2; // the "Tell Claude Code" page; Settings is -1

/* What the wizard and Settings share: where you are, and what you've created so far. */
export const S = {
  i: 0, // current step (index into STEPS), or CLAUDE_PATH / -1 for Settings
  me: {},
  client: null,
  job: null,
  script: null,
  format: null,
  screen: null,
  auto: null,
  err: '',
  busy: false,
  win: null, // Robot Chrome status while connecting a client's Ashby
  pollTimer: null,
  signTimer: null,
  edit: false, // true when a wizard step was opened from Settings: finishing it goes back there
  /* Settings only */
  sel: null, // selected client key
  carPick: null, // { key, role, jobs, msg } while matching a job to a Carrara job
  claudeOk: undefined,
  claudeMissing: false,
  claudeChecking: false,
  editTimes: false,
  lookOpen: null,
  lookScroll: 0,
  lookMsg: null,
  lv: 0, // logo cache-buster after saving a new logo
};

/* ───────── long text: the prompts people paste into Claude Code ───────── */
const RECORD_PROMPT = `Set up Carrara Ashby saving in Daily Screens for me. Read CLAUDE.md first (the Carrara Ashby section). Check whether my Claude account has the Ashby connector for Carrara's Ashby and set the connector name in the app, or have me paste an API key into the Carrara Ashby page myself (never into chat). Then turn the switch on, run Test connection, and do one preview of a save with me so I can see what goes in as a note. Never send anything I haven't confirmed.`;

/* What to tell Claude Code to add auto-fill for a client on another applicant tracking system. */
export const atsPrompt = client =>
  `Add auto-fill support for ${client.ats} to Daily Screens, for my client ${client.name}. Read CLAUDE.md (the section on other applicant tracking systems) first. Open a feedback form in the Robot Chrome window, work out how its fields are built, and write an adapter that follows the same safety rules: never click Submit, never fill scores or the overall recommendation, never overwrite a filled field. Test it on a throwaway form, not a real candidate, and show me before you finish.`;

const CLAUDE_SETUP_PROMPT = `Set up Daily Screens for me, using the app that's running in this folder. Do it for me and don't make me edit any files.

My name: [your name]
My client: [client name]  (website: [their website, if you know it])
The job: [job title, exactly as it appears in Ashby]
My interview script (paste it below, or say "write me a draft"):
[paste your script]

The Ashby feedback form questions, one per line (copy the titles from the form):
[paste them]

Steps: use the app's setup API (see CLAUDE.md) to create the client, the job, the script and the feedback prompt. Find the client's logo and brand color yourself from their public website. If you can't find them, don't ask me: use the neutral default and tell me. Then tell me what you set up and ask me to click Connect Ashby on Settings so I can sign in to the client's Ashby myself. Don't open Ashby for me and never type a password.`;

const EXAMPLE_FORM_FIELDS = `Feedback / Raw Notes
Recruiter Feedback
Technical Depth (score)
Compensation Expectations
Candidate Location
Work Authorization`;

/* ───────── how a client will look (wizard Client step and Settings → Look and more) ───────── */
export const lookCard = (name, color, logo) =>
  `<div class="lp"><span class="lp-tile">${logo ? `<img src="${esc(logo)}" alt="">` : ''}<b>${esc((name || '?').trim().charAt(0).toUpperCase())}</b></span><span class="lp-name" style="color:${esc(color)}">${esc(name || '')}</span><span class="lp-chip" style="background:${esc(color)}">Scheduled</span></div>`;

/* The live preview of a client's look (wizard Client step and Settings → Look and more). It
   repaints when the color (or anything in `also`) changes, and checks the logo link 600 ms after
   typing stops, through the local server. `look(picture)` gives the [name, logo] to show; a logo
   that fails to load is removed, so the first letter shows instead. */
export function watchLogoLink({ input, msg, box, color, also = [], okText, look }) {
  let pic = null,
    timer = 0,
    seq = 0; // only the latest check may paint
  const paint = () => {
    const [name, logo] = look(pic);
    $(box).innerHTML = lookCard(name, $(color).value, logo);
    $(box)
      .querySelectorAll('.lp-tile img')
      .forEach(img => (img.onerror = () => img.remove()));
  };
  const say = (text, bad) => {
    $(msg).className = 'st-msg' + (bad ? ' bad' : '');
    $(msg).textContent = text;
  };
  const show = (text, bad) => {
    paint();
    say(text, bad);
  };
  const check = async () => {
    const url = $(input).value.trim(),
      n = ++seq;
    pic = null;
    if (!url) return show('');
    if (!/^https:\/\//i.test(url)) return show('The link should start with https://', true);
    say('Checking that link…');
    try {
      const r = await api('/api/setup/logo-preview', { url });
      if (n !== seq) return;
      pic = r.ok ? r.dataUrl : null;
      show(
        r.ok
          ? okText
          : "That link doesn't load as a picture. Right-click the logo on their website and choose Copy image address.",
        !r.ok,
      );
    } catch {
      if (n === seq) show("Couldn't check that link.", true);
    }
  };
  $(input).oninput = () => {
    clearTimeout(timer);
    pic = null;
    paint();
    timer = setTimeout(check, 600);
  };
  for (const sel of [color, ...also]) $(sel).oninput = paint;
  paint();
}

/* "07:00" and 4 checks a day, shown as times while they are being picked. */
export function previewTimes(timeSel, countSel, show) {
  const preview = () =>
    show(
      autoTimes($(timeSel).value || '07:00', +$(countSel).value)
        .map(fmt12)
        .join(', '),
    );
  preview();
  $(timeSel).oninput = preview;
  $(countSel).onchange = preview;
}

/* Reads a style file the recruiter drops in: plain text, or a Claude .skill (a zip holding SKILL.md). */
async function readStyleFile(file) {
  if (file.size > 2e6) throw new Error('That file is too big.');
  const buf = new Uint8Array(await file.arrayBuffer()),
    text = bytes => new TextDecoder().decode(bytes);
  if (buf[0] !== 0x50 || buf[1] !== 0x4b) return text(buf).slice(0, 20000);
  /* Walk the zip's local file headers until SKILL.md. */
  const dv = new DataView(buf.buffer);
  for (let i = 0; i + 30 < buf.length && dv.getUint32(i, true) === 0x04034b50;) {
    const method = dv.getUint16(i + 8, true),
      size = dv.getUint32(i + 18, true),
      nameLength = dv.getUint16(i + 26, true),
      start = i + 30 + nameLength + dv.getUint16(i + 28, true);
    if (/(^|\/)SKILL\.md$/.test(text(buf.slice(i + 30, i + 30 + nameLength)))) {
      const data = buf.slice(start, start + size);
      if (method !== 0 && method !== 8) throw new Error("Couldn't open that skill file.");
      const out =
        method === 0
          ? data
          : await new Response(
              new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw')),
            ).arrayBuffer();
      return text(out)
        .replace(/^---[\s\S]*?---\s*/, '')
        .slice(0, 20000);
    }
    if (!size) break;
    i = start + size;
  }
  throw new Error('No SKILL.md found in that file. Paste the text instead.');
}

/* ───────── the HTML of each step ───────── */
/* Where you are: the client chip, then the job chip. */
const crumb = () => {
  const parts = [];
  if (S.client)
    parts.push(
      `<span class="chip" style="--c:${esc(S.client.color)}"><i>CLIENT</i>${esc(S.client.name)}</span>`,
    );
  if (S.job) parts.push(`<span class="chip job"><i>JOB</i>${esc(S.job.role)}</span>`);
  return parts.length ? `<div class="crumb">${parts.join('<span class="sep">›</span>')}</div>` : '';
};

const where = (kind, name) =>
  `<div class="where ${kind}"><b>${kind === 'client' ? 'CLIENT PAGE' : 'JOB PAGE'}</b> You are setting up ${kind === 'client' ? 'the client' : 'one job'}: <u>${esc(name)}</u>. ${kind === 'client' ? 'Everything here belongs to this client only.' : 'Its script and feedback questions belong to this job only.'}</div>`;

const errBox = () => `<div class="err" id="err">${esc(S.err)}</div>`;

const windowStatusText = w =>
  w.signedIn
    ? '✓ Signed in to Ashby'
    : w.open
      ? 'Window open, waiting for you to sign in…'
      : 'Robot Chrome not open yet';

const pages = {
  welcome: () => `<h1>Let's set up Daily Screens.</h1>
  <div class="ready" id="ready"><div class="ready-h">Before you start <small>(about 30 seconds)</small></div><div id="readyrows" class="muted">Checking this computer…</div></div>
  <p class="lead">Everything you type stays on this laptop. You'll set it up the way your day works: <b>a client</b>, then <b>a job</b> for that client, then your <b>interview script</b> and the <b>feedback form questions</b> for that job. Pick whichever way feels easier:</p>
  <div class="choice three"><button class="primary" id="mine">Fill in a short form<small>Answer a few questions here. About 5 minutes.</small></button>
   <button id="claude">Tell Claude Code<small>Paste your details into Claude Code and it sets everything up for you.</small></button>
   <button id="sample">Look at the sample first<small>Two made-up candidates to click around.</small></button></div>`,
  claudepath:
    () => `<h2>Let Claude Code set it up</h2><p class="lead">This app is just files on your laptop, so Claude Code can fill it in for you. You give it your details in plain words, it creates the client, job, script and feedback questions, and the app updates right away. No form needed.</p>
  <ol class="try"><li><b>Open Claude Code in the Daily Screens folder.</b> <span class="muted">(If you installed with Claude Code, it's the same window.)</span></li><li><b>Copy this and paste it in.</b> Fill in the [brackets].</li><li><b>Come back and refresh this page.</b> Your client and jobs will be under <b>Settings</b>.</li></ol>
  <textarea id="cp" readonly style="min-height:300px">${esc(CLAUDE_SETUP_PROMPT)}</textarea>
  <div class="actions"><button id="back">Back</button><button class="primary" id="copyp">Copy this prompt</button><button class="grow" id="gomanage">Open Settings</button></div>
  <div class="help ok"><b>Either way works, and you can mix them.</b> Start with the form, then ask Claude Code later: "add another job for [client]" or "change my script". It's your app, so it can change it however you like.</div>`,
  you: () => `<h2>About you</h2><p class="lead">Two quick things so the write-ups sound like you.</p>
  <label>Your name <small>used as the author of write-ups</small></label><input type="text" id="rec" value="${esc(S.me.recruiter || '')}" placeholder="e.g. Jordan Lee">
  <label>Where do your call transcripts come from?</label><select id="nt"><option ${S.me.noteTakerName === 'Granola' || !S.me.noteTakerName ? 'selected' : ''}>Granola</option><option ${S.me.noteTakerName === 'I paste them in' ? 'selected' : ''}>I paste them in</option></select>
  <div class="help">Granola, or any note-taker, works. If you pick "I paste them in", you paste the transcript after the call. That always works.</div>${errBox()}
  <div class="actions"><button id="back">Back</button><button class="primary grow" id="next">Next: add your client</button></div>`,
  client:
    () => `${S.client ? crumb() : ''}<h2>Client page</h2><p class="lead">Add the company you're recruiting for. Each client gets its own color, its own jobs and its own Ashby sign-in, so you can always tell them apart.</p>
  <label>Client name</label><input type="text" id="cn" value="${esc(S.client?.name || '')}" placeholder="e.g. Acme">
  <label>Which applicant tracking system (ATS) do they use?</label><select id="cats"><option value="ashby">Ashby</option><option value="greenhouse">Greenhouse</option><option value="lever">Lever</option><option value="workday">Workday</option><option value="other">Something else</option></select>
  <div class="help">Auto-fill is built for <b>Ashby</b>. The flipbook and write-up work with <b>any</b> ATS. For another one, Claude Code can add auto-fill later, and we'll give you the exact prompt.</div>
  <label>Client color <small>the app turns this color whenever you're working on this client</small></label><div class="row"><input type="color" id="cc" value="${esc(S.client?.color || '#2563EB')}"></div>
  <label>Logo image link <small>optional. Right-click their logo on their website and copy the image address. Skip it and the app shows the first letter.</small></label><input type="text" id="cl" placeholder="https://…">
  <div class="lp-box" id="wzprev"></div><div class="st-msg" id="wzmsg"></div>
  <div class="help">Don't want to hunt for the logo and color? Use <b>Tell Claude Code</b> on the first screen. It finds them for you, and falls back to a neutral blue if it can't.</div>
  ${errBox()}<div class="actions"><button id="back">Back</button><button class="primary grow" id="next">${S.client ? 'Next' : 'Create this client'}</button></div>`,
  ashby() {
    const w = S.win || {};
    if (S.client.ats && S.client.ats !== 'ashby')
      return `${crumb()}${where('client', S.client.name)}<h2>${esc(S.client.name)} uses ${esc(S.client.ats)}</h2><p class="lead">Auto-fill is built for <b>Ashby</b>, so it won't fill ${esc(S.client.ats)} forms yet. Everything else works now: your flipbook, the draft write-up, and copying the write-up in by hand.</p><div class="help"><b>Want auto-fill for ${esc(S.client.ats)}?</b> That takes <b>Claude Code</b>: it looks at the form and adds support to this app. It's a small job. Here's what to say:</div><textarea id="atsp" readonly style="min-height:130px">${esc(atsPrompt(S.client))}</textarea><div class="actions"><button id="back">Back</button><button id="copyats">Copy this prompt</button><button class="primary grow" id="next">Next: add a job</button></div>`;
    return `${crumb()}${where('client', S.client.name)}<h2>Connect ${esc(S.client.name)}'s Ashby</h2>
  <p class="lead">Daily Screens reads your screens from ${esc(S.client.name)}'s Ashby and types your feedback into its form. For that it uses a separate Chrome window. You sign in once.</p><div class="help"><b>What is Robot Chrome?</b> A second Chrome window that only Daily Screens uses. You sign in to ${esc(S.client.name)}'s Ashby in it, once, with your own login. After that the app reads your screens and types your feedback into the form. It <b>never clicks Submit</b> and never touches your regular Chrome.</div><ol class="try"><li><b>Open Robot Chrome.</b> <button id="open" ${S.busy ? 'disabled' : ''}>Open Robot Chrome</button></li>
  <li><b>In that window, sign in to ${esc(S.client.name)}'s Ashby</b> with the login they gave you.</li>
  <li><b>Come back here.</b> It checks for you: <span class="status ${w.signedIn ? 'good' : ''}" id="win">${windowStatusText(w)}</span></li></ol>
  <div class="help">This needs <b>Google Chrome</b> installed. If you don't have this client's Ashby login yet, skip it for now. You can do it later from the top of the app.</div>${errBox()}
  <div class="actions"><button id="back">Back</button><button id="later">Skip for now</button><button class="primary grow" id="next">${w.signedIn ? 'Next: add a job' : 'Next'}</button></div>`;
  },
  job: () => `${crumb()}${where('client', S.client.name)}<h2>Add a job for ${esc(S.client.name)}</h2><p class="lead">One job per role you screen for. You'll get a separate script and feedback format for each job.</p>
  <label>Job title <small>exactly as it appears in Ashby</small></label><input type="text" id="jt" value="${esc(S.job?.role || '')}" placeholder="e.g. Software Engineer">
  <label>What are they looking for? <small>one per line, optional</small></label><textarea id="jn" style="min-height:100px" placeholder="Finds root causes before proposing fixes&#10;Has owned a product end to end">${esc(S.job?.needs || '')}</textarea>
  <label>One-line summary <small>optional</small></label><input type="text" id="js" value="${esc(S.job?.summary || '')}">
  ${errBox()}<div class="actions"><button id="back">Back</button><button class="primary grow" id="next">Create this job</button></div>`,
  script:
    () => `${crumb()}${where('job', S.job.role)}<h2>Your interview script</h2><p class="lead">Paste the script you read from, just as it is (from Notion, Google Docs or anywhere; no cleanup needed). Each heading line starting with <b>##</b> becomes a section and a checkbox in your flipbook. Tables, notes (&gt;), sub-headings (###), bullets and **bold** show up nicely too. Use [name], [company] and [city] where you'd say them: the app fills them in for each candidate.</p>
  <textarea id="st" placeholder="## Open&#10;&quot;Hi [name], thanks for making the time.&quot;&#10;&#10;## Question 1&#10;&quot;Tell me about…&quot;">${esc(S.script?.text || '')}</textarea>
  <div class="help">No script yet? Skip this. You can paste one later from the Settings page. Or ask Claude Code: "write me a phone-screen script for ${esc(S.job.role)}".</div>${errBox()}
  <div class="actions"><button id="back">Back</button><button id="later">Skip for now</button><button class="primary grow" id="next">Save script</button></div>`,
  format() {
    const mine = S.format?.style === 'mine';
    return `${crumb()}${where('job', S.job.role)}<h2>How you write feedback</h2><p class="lead">After a call, the app drafts your write-up as <b>one answer per question on ${esc(S.client.name)}'s Ashby feedback form</b>, in your style. Two quick things to set: the form's questions, and how you like to write.</p>
  <div id="exist"></div>
  <h3 class="st-h">1. The form's questions</h3>
  <div class="help">Every client's form is different, and so is every job's, so each job keeps its own list. The easy way: in the <b>Robot Chrome</b> window, open this job's feedback form in ${esc(S.client.name)}'s Ashby (click <b>Add Feedback</b> or <b>Edit</b>), then click the button. It reads the question titles. It doesn't type anything or submit.<div style="margin-top:10px"><button type="button" id="readform">Read the questions from Ashby</button> <span id="rfmsg" class="muted"></span></div></div>
  <label>The question titles <small>one per line, in form order. Add <b>(score)</b> to the end of a scored field and the app writes the evidence but leaves the score to you.</small></label>
  <textarea id="ft" style="min-height:150px">${esc(S.format?.fields || EXAMPLE_FORM_FIELDS)}</textarea>
  ${S.format?.fields ? '' : '<div class="help">That list is only an example. Replace it with your form\'s questions, or click the button above to read them.</div>'}
  <h3 class="st-h">2. How you like to write</h3>
  <label class="chk"><input type="radio" name="sty" value="template" ${mine ? '' : 'checked'}> <span><b>Start from a template.</b> Plain, direct recruiter-screen feedback: evidence over opinion, quotes word for word, (+) and (–) lines, scores left to you. A good default.</span></label>
  <label class="chk"><input type="radio" name="sty" value="mine" ${mine ? 'checked' : ''}> <span><b>Use my own style.</b> Paste how you write (your rules, an example write-up, or the text of a Claude skill), or drop the file here.</span></label>
  <div id="stybox" style="display:${mine ? 'block' : 'none'}"><textarea id="fst" style="min-height:140px" placeholder="e.g. First person. Short sentences. Lead with the one thing the hiring manager needs. Here is an example of a write-up I like: …">${esc(S.format?.styleText || '')}</textarea>
   <div class="row"><input type="file" id="fsf" accept=".md,.txt,.skill,.markdown"> <span id="fsm" class="muted"></span></div><div class="help">Accepts .md, .txt or a Claude <b>.skill</b> file. Don't paste a candidate's name or notes. This is your style, not a screen.</div></div>
  <label>Any extra rules? <small>optional, in plain words</small></label><textarea id="fr" style="min-height:70px" placeholder="e.g. Always quote the candidate's comp number exactly.">${esc(S.format?.rules || '')}</textarea>
  <details class="st-more"><summary>Preview what Claude will be told</summary><div class="help" id="fpmsg">Click "Preview" to see the exact instructions.</div><button type="button" id="fprev">Preview</button><pre id="fpre" class="st-pre"></pre></details>
  ${errBox()}<div class="actions"><button id="back">Back</button><button id="later">Skip for now</button><button class="primary grow" id="next">Save my write-up style</button></div>`;
  },
  screen:
    () => `${crumb()}${where('job', S.job.role)}<h2>Add your first screen</h2><p class="lead">Add one candidate by hand to see your flipbook with your own script. (Later, "Fetch my day" can pull them from your calendar if you've connected it in Claude.)</p>
  <div class="row"><div style="flex:1"><label>Candidate name</label><input type="text" id="an"></div><div style="flex:1"><label>Call time <small>optional</small></label><input type="text" id="at" placeholder="10:00 AM"></div></div>
  <div class="row"><div style="flex:1"><label>Current company</label><input type="text" id="ac"></div><div style="flex:1"><label>City</label><input type="text" id="ay"></div></div>
  <label>Résumé <small>paste the text</small></label><textarea id="ar"></textarea>${errBox()}
  <div class="actions"><button id="back">Back</button><button id="later">Skip for now</button><button class="primary grow" id="next">Add this screen</button></div>`,
  record:
    () => `${crumb()}<h2>Keep your records in Carrara Ashby</h2><span class="mtag good" style="margin-left:0">Strongly recommended</span>
  <p class="lead" style="margin-top:12px">Your write-ups would otherwise live only on this laptop. Carrara Ashby gives the team a record that outlasts any laptop, and anyone can find it later.</p>
  <ul class="check"><li>Each write-up is saved as a <b>note</b> on the candidate in Carrara's Ashby. It is <b>not</b> a custom feedback form. That's how client forms work, and it's separate.</li><li>You <b>preview and confirm</b> every save. Nothing is sent automatically.</li><li><b>Candidates are added automatically</b> when you pull Today (or add a screen), with their LinkedIn, email and a résumé note. The <b>write-up</b> goes in after the call, once you confirm.</li></ul>
  <div class="help"><b>What you need:</b> access to Carrara's Ashby, either through your Claude account's Ashby connector or an API key from a Carrara admin. Claude Code can walk you through it. You click Allow or paste the key yourself.</div>
  <div id="ashbyconn"></div><div class="help">The connector is a one-time step: ${CONNECT_HELP}</div>
  <textarea id="recp" readonly style="min-height:110px">${esc(RECORD_PROMPT)}</textarea>
  <div class="actions"><button id="back">Back</button><button id="copyrec">Copy this prompt</button><a class="button-link" href="/#tab=carrara" id="openrec">Open the Carrara Ashby page</a><button class="grow" id="next">I'll do it later</button></div>
  <p class="muted" style="margin-top:10px">If you skip it now, the app keeps reminding you at the top of the page until it's on.</p>`,
  auto() {
    const a = S.auto || { time: '07:00', n: 4 };
    return `${crumb()}<h2>When should it check for your screens?</h2><p class="lead">Daily Screens can read your clients' Ashby <b>by itself</b>, a few times a day, so your screens and résumés are ready before you ask. Pick when the first check should happen each morning.</p>
  <div class="row"><div style="flex:1"><label>First check each morning</label><input type="time" id="at0" value="${esc(a.time)}"></div><div style="flex:1"><label>Checks per day</label><select id="an0">${options([2, 3, 4, 5], a.n)}</select></div></div>
  <div class="help" id="autoprev"></div>
  <ul class="check"><li>Each check lands a <b>random 0 to 10 minutes after</b> the set time, different every day, so it never hits at the same second.</li><li>It reads at most one list page per client, plus each new candidate once. That's less than you'd click by hand.</li><li>Weekdays only. It needs the app running and your laptop awake. If the laptop was asleep, it checks when it wakes.</li><li>It opens the Robot Chrome window itself if it's closed. If a sign-in has expired, it tells you.</li></ul>
  <label><input type="checkbox" id="aon" ${a.off ? '' : 'checked'}> Check for my screens automatically</label>
  <h3 style="margin:22px 0 4px">After each call</h3><p class="muted" style="margin:0 0 8px">About 10 minutes after a call ends, Daily Screens can have your feedback waiting. Nothing is sent anywhere. You review it first. It uses a little of your Claude plan for each screen.</p>
  <label><input type="checkbox" id="af" ${a.nofetch ? '' : 'checked'}> Fetch my transcript from ${esc(S.me.noteTakerName && S.me.noteTakerName !== 'I paste them in' ? S.me.noteTakerName : 'my note-taker')}</label>
  <label><input type="checkbox" id="ad" ${a.nodraft ? '' : 'checked'}> Draft my feedback for me to review</label>${errBox()}
  <div class="actions"><button id="back">Back</button><button class="primary grow" id="next">Save</button></div>`;
  },
  done: () => `${crumb()}<h1>You're set up.</h1><p class="lead">Here's what's on this laptop now:</p>
  <ul class="check"><li>You: ${esc(S.me.recruiter || '—')}</li>${S.client ? `<li>Client: ${esc(S.client.name)}</li>` : ''}${S.job ? `<li>Job: ${esc(S.job.role)}</li>` : ''}${S.script ? '<li>Interview script</li>' : ''}${S.format ? '<li>Feedback form questions</li>' : ''}${S.screen ? '<li>First screen: ' + esc(S.screen) + '</li>' : ''}</ul>
  <div class="help ok"><b>Each day:</b> open Daily Screens, click a screen, read the flipbook, take the call. After it, open <b>Write up</b>. Fill in Ashby with one click, review it, and submit it yourself.</div>
  <div class="help"><b>Optional, for later:</b> pull transcripts straight from your note-taker. Tell Claude Code: <i>"Connect my note-taker so transcripts fetch automatically. Follow CLAUDE.md."</i> It walks you through it. You'll click Allow on your own account. Pasting a transcript always works too.</div>
  <label style="margin-top:20px"><input type="checkbox" id="clr" checked> Remove the sample candidates and sample client so I only see mine</label>${errBox()}
  <div class="actions"><button id="addmore">Add another job or client</button><button class="primary grow" id="finish">Open my day</button></div>`,
};

/* ───────── each step's buttons and inputs ───────── */
const go = n => {
  S.i = n;
  S.err = '';
  clearInterval(S.pollTimer);
  renderWizard();
  window.scrollTo(0, 0);
};
const after = n => (S.edit ? showManage() : go(n));
const val = id => ($('#' + id)?.value || '').trim();
/* The step's inputs by name: { title: 'jt' } -> { title: <what's typed in #jt> } */
const values = ids => Object.fromEntries(Object.entries(ids).map(([k, id]) => [k, val(id)]));
const thisJob = () => ({ client: S.client.name, role: S.job.role });
const on = (id, fn) => $('#' + id)?.addEventListener('click', fn);

/* Runs one save at a time with the step's buttons disabled; an error re-renders the step with the message. */
async function run(fn) {
  if (S.busy) return;
  S.busy = true;
  S.err = '';
  document.querySelectorAll('#card button').forEach(b => (b.disabled = true));
  try {
    await fn();
  } catch (e) {
    S.err = e.message;
    S.busy = false; // before redrawing, so the step's buttons come back
    renderWizard();
  }
  S.busy = false;
}
const onNext = fn => on('next', () => run(fn));

/* Copies a read-only prompt box; if the clipboard is blocked, selects it instead. */
const copyButton = (buttonId, textId, blockedLabel) =>
  on(buttonId, () =>
    copyText($('#' + textId).value, $('#' + buttonId), () => {
      $('#' + textId).select();
      if (blockedLabel) $('#' + buttonId).textContent = blockedLabel;
    }),
  );

/* Watches Robot Chrome every 2.5 s until the client's Ashby is signed in. Local server only. */
function poll() {
  clearInterval(S.pollTimer);
  S.pollTimer = setInterval(async () => {
    try {
      S.win = await api(`/api/window/${S.client.key}`);
      const el = $('#win');
      if (el) {
        el.textContent = windowStatusText(S.win);
        el.classList.toggle('good', !!S.win.signedIn);
      }
      if (S.win.signedIn) {
        clearInterval(S.pollTimer);
        $('#next').textContent = 'Next: add a job';
      }
    } catch {
      console.warn('[robot-chrome poll] Could not read the window state; trying again.');
    }
  }, 2500);
}

const binders = {
  /* The welcome page only checks this computer, not connectors or clients. */
  welcome: () => loadDoctor('#readyrows', true),
  you() {
    onNext(async () => {
      const me = values({ recruiter: 'rec', noteTakerName: 'nt' });
      await api('/api/setup/me', me);
      S.me = me;
      go(STEP.client);
    });
  },
  client() {
    watchLogoLink({
      input: '#cl',
      msg: '#wzmsg',
      box: '#wzprev',
      color: '#cc',
      also: ['#cn'],
      okText: 'This is how it will look.',
      look: pic => [val('cn') || 'Your client', pic || ''],
    });
    onNext(async () => {
      if (S.client && val('cn') === S.client.name) return go(STEP.ashby);
      S.client = await api(
        '/api/setup/client',
        values({ name: 'cn', color: 'cc', logoUrl: 'cl', ats: 'cats' }),
      );
      S.job = S.script = S.format = null;
      after(STEP.ashby);
    });
  },
  ashby() {
    if (S.client.ats && S.client.ats !== 'ashby') {
      copyButton('copyats', 'atsp');
      return onNext(async () => go(STEP.job));
    }
    on('open', () =>
      run(async () => {
        S.win = await api(`/api/window/${S.client.key}/open`, {});
        S.busy = false;
        renderWizard();
        poll();
      }),
    );
    onNext(async () => after(STEP.job));
    if (S.win?.open && !S.win.signedIn) poll();
  },
  job() {
    onNext(async () => {
      const v = values({ title: 'jt', needs: 'jn', summary: 'js' });
      const r = await api('/api/setup/job', { client: S.client.name, ...v });
      S.job = { role: r.role, slug: r.slug, needs: v.needs, summary: v.summary };
      S.script = S.format = null;
      after(STEP.script);
    });
  },
  script() {
    onNext(async () => {
      await api('/api/setup/script', { ...thisJob(), text: val('st') });
      S.script = { text: val('st') };
      after(STEP.format);
    });
  },
  format: bindFormatStep,
  screen() {
    onNext(async () => {
      const v = values({ name: 'an', time: 'at', company: 'ac', city: 'ay', resume: 'ar' });
      await api('/api/setup/candidate', { ...thisJob(), ...v });
      S.screen = v.name;
      after(STEP.record);
    });
  },
  record() {
    loadConnector('#ashbyconn');
    copyButton('copyrec', 'recp');
    onNext(async () => go(STEP.auto));
  },
  auto() {
    previewTimes('#at0', '#an0', t => ($('#autoprev').innerHTML = `Checks at about <b>${t}</b>.`));
    onNext(async () => {
      const time = $('#at0').value || '07:00',
        n = +$('#an0').value,
        enabled = $('#aon').checked,
        fetchOn = $('#af').checked,
        draftOn = $('#ad').checked && fetchOn;
      await api('/api/autopull', {
        enabled,
        times: autoTimes(time, n),
        weekdaysOnly: true,
        afterCall: { fetch: fetchOn, draft: draftOn },
      });
      S.auto = { time, n, off: !enabled, nofetch: !fetchOn, nodraft: !draftOn };
      go(STEP.done);
    });
  },
  done() {
    on('addmore', () => go(STEP.client));
    on('finish', () =>
      run(async () => {
        if ($('#clr')?.checked) await api('/api/setup/clear-sample', {});
        await api('/api/setup/finish', {});
        location.href = '/';
      }),
    );
  },
};

/* Feedback form questions and write-up style. Warns before replacing a style the job already has. */
function bindFormatStep() {
  let replace = false;
  const usesOwnStyle = () => document.querySelector('input[name=sty]:checked').value === 'mine';
  const payload = () => ({
    ...thisJob(),
    fields: val('ft'),
    rules: val('fr'),
    styleText: usesOwnStyle() ? val('fst') : '',
    replace,
  });
  api('/api/setup/prompt-exists', thisJob())
    .then(r => {
      if (!r.exists) return;
      $('#exist').innerHTML =
        `<div class="help"><b>You already have a write-up style for this job</b> (${r.chars.toLocaleString()} characters). Saving here replaces it with a generic one, and the old one is kept in <code>data/removed</code>. <label class="chk"><input type="checkbox" id="repl"> <span>Replace it</span></label><div style="margin-top:8px">If it is already how you want it, click <b>Skip for now</b>.</div></div>`;
      $('#repl').onchange = () => (replace = $('#repl').checked);
    })
    .catch(() => console.warn('[prompt-exists] Could not check for an existing write-up style.'));
  document.querySelectorAll('input[name=sty]').forEach(r => {
    r.onchange = () => ($('#stybox').style.display = usesOwnStyle() ? 'block' : 'none');
  });
  $('#fsf').onchange = async () => {
    const file = $('#fsf').files[0];
    if (!file) return;
    try {
      $('#fst').value = await readStyleFile(file);
      $('#fsm').textContent = 'Loaded ' + file.name + '. Check it below.';
    } catch (e) {
      $('#fsm').textContent = e.message;
    }
  };
  on('readform', async () => {
    const button = $('#readform'),
      msg = $('#rfmsg');
    button.disabled = true;
    msg.textContent = 'Reading…';
    try {
      const r = await api('/api/setup/read-form', { client: S.client.name });
      $('#ft').value = r.titles.join('\n');
      msg.textContent = 'Found ' + r.count + ' questions. Check them below.';
    } catch (e) {
      msg.textContent = e.message;
    }
    button.disabled = false;
  });
  on('fprev', async () => {
    try {
      $('#fpre').textContent = (await api('/api/setup/prompt-preview', payload())).instructions;
      $('#fpmsg').textContent = 'This is the exact text Claude gets, plus the transcript.';
    } catch (e) {
      $('#fpmsg').textContent = e.message;
    }
  });
  onNext(async () => {
    const p = payload();
    await api('/api/setup/prompt', p);
    S.format = {
      fields: p.fields,
      rules: p.rules,
      style: p.styleText ? 'mine' : 'template',
      styleText: p.styleText,
    };
    after(STEP.screen);
  });
}

export function renderWizard() {
  const claudePath = S.i === CLAUDE_PATH,
    step = claudePath ? 'claudepath' : STEPS[S.i][0];
  $('#steps').innerHTML = claudePath
    ? '<div class="on"><b>★</b>Let Claude Code do it</div><div><a href="/setup" style="color:inherit">← All options</a></div>'
    : STEPS.map(
        ([, title], n) =>
          `<div class="${n === S.i ? 'on' : ''} ${n < S.i ? 'done' : ''}"><b>${n < S.i ? '✓' : n + 1}</b>${esc(title)}</div>`,
      ).join('');
  $('#card').innerHTML = `<div class="card">${pages[step]()}</div>`;
  /* Buttons every step shares, then the current step's own. */
  on('back', () => (claudePath ? go(0) : S.edit ? showManage() : go(Math.max(0, S.i - 1))));
  on('later', () => after(S.i + 1)); // "Skip for now" always moves on to the next step
  on('mine', () => go(1));
  on('claude', () => {
    S.i = CLAUDE_PATH;
    renderWizard();
  });
  copyButton('copyp', 'cp', 'Press Cmd/Ctrl+C');
  on('gomanage', () => {
    location.hash = '#manage';
    showManage();
  });
  on('sample', async () => {
    await api('/api/setup/finish', {});
    location.href = '/';
  });
  binders[step]?.();
  $('#skip').hidden = S.i === 0 || claudePath;
}

if (location.hash === '#manage') showManage();
else
  api('/api/setup')
    .then(st => (S.me = { recruiter: st.recruiter, noteTakerName: st.noteTakerName }))
    .catch(() => console.warn('[setup] Could not load your saved name; starting the wizard blank.'))
    .then(renderWizard);
