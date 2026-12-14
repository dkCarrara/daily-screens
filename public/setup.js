const $ = s => document.querySelector(s);
const esc = s =>
  String(s ?? '').replace(
    /[&<>"']/g,
    c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  );
async function api(path, body) {
  const r = await fetch(
    path,
    body === undefined
      ? {}
      : {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        },
  );
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || 'Something went wrong.');
  return j;
}

const robotExplainer = c =>
  `<div class="help"><b>What is Robot Chrome?</b> A second Chrome window that only Daily Screens uses. You sign in to ${esc(c.name)}'s Ashby in it, once, with your own login. After that the app reads your screens and types your feedback into the form. It <b>never clicks Submit</b> and never touches your regular Chrome.</div>`;
const recordPrompt = `Set up Carrara Ashby saving in Daily Screens for me. Read CLAUDE.md first (the Carrara Ashby section). Check whether my Claude account has the Ashby connector for Carrara's Ashby and set the connector name in the app, or have me paste an API key into the Carrara Ashby page myself (never into chat). Then turn the switch on, run Test connection, and do one preview of a save with me so I can see what goes in as a note. Never send anything I haven't confirmed.`;

const autoTimes = (t0, n) => {
  const [h, m] = t0.split(':').map(Number);
  const start = h * 60 + m,
    gap = Math.max(60, Math.min(180, Math.floor(540 / Math.max(1, n - 1))));
  return Array.from({ length: n }, (_, k) => start + k * gap)
    .filter(x => x < 1440)
    .map(x => `${String(Math.floor(x / 60)).padStart(2, '0')}:${String(x % 60).padStart(2, '0')}`);
};
const fmt12 = t => {
  const [h, m] = t.split(':').map(Number);
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
};
/* One-click sign-in to Claude Code: starts its own browser sign-in, then notices when it's done. */
async function signInFlow(msgEl, onDone) {
  const say = t => {
    if (msgEl) msgEl.textContent = t;
  };
  say('Opening your browser. Approve the sign-in there, then come back. This page will notice.');
  try {
    await api('/api/setup/claude-sign-in', {});
  } catch (e) {
    say(e.message);
    return;
  }
  const start = Date.now();
  clearInterval(S.signTimer);
  S.signTimer = setInterval(async () => {
    try {
      const st = await api('/api/setup/claude-status', {});
      if (st.loggedIn) {
        clearInterval(S.signTimer);
        say('Signed in ✓');
        onDone(true);
        return;
      }
    } catch {}
    if (Date.now() - start > 180000) {
      clearInterval(S.signTimer);
      say('Still waiting. If no browser tab opened, use the Terminal steps below.');
      onDone(false);
    }
  }, 3000);
}

/* The doctor: one checklist of everything this computer needs, each with the exact fix. Used in the wizard and in Settings. */
async function loadDoctor(sel, machineOnly = false) {
  const box = $(sel);
  if (!box) return;
  box.className = 'muted';
  box.textContent = 'Checking this computer…';
  let r;
  try {
    r = await api('/api/setup/doctor', { machineOnly });
  } catch {
    box.textContent = "Couldn't check this computer. You can still continue.";
    return;
  }
  const ico = { ok: '✓', warn: '!', fail: '✕' };
  const rows = r.checks
    .map(c => {
      const fix = c.status === 'ok' ? '' : `<div class="doc-fix">${esc(c.fix || '').trim()}</div>`;
      const btns =
        c.action === 'sign-in'
          ? '<button type="button" class="st-btn primary" data-doc="sign">Sign in</button><div class="st-signmsg" data-docmsg></div>'
          : /-connector$/.test(c.id) && c.status !== 'ok' && c.state !== 'error'
            ? '<a class="st-btn" href="https://claude.ai/settings/connectors" target="_blank" rel="noopener">Open connectors</a>'
            : '';
      return `<div class="ready-row ${c.status === 'ok' ? 'ok' : 'warn'}" data-check="${esc(c.id)}" data-status="${esc(c.status)}"><i>${ico[c.status]}</i><div><b>${esc(c.title)}</b><span>${esc(c.detail)}</span>${fix}</div>${btns}</div>`;
    })
    .join('');
  box.className = '';
  box.innerHTML = `<div class="doc-sum ${r.ok ? 'ok' : 'bad'}" role="status">${esc(r.summary)}</div>${rows}<div style="margin-top:10px"><button type="button" class="st-btn" data-doc="again">Check again</button></div>`;
  box.querySelector('[data-doc=again]').onclick = () => loadDoctor(sel, machineOnly);
  const sign = box.querySelector('[data-doc=sign]');
  if (sign)
    sign.onclick = e => {
      e.target.disabled = true;
      signInFlow(box.querySelector('[data-docmsg]'), ok => {
        if (ok) loadDoctor(sel, machineOnly);
        else e.target.disabled = false;
      });
    };
}
const loadReadiness = () => loadDoctor('#readyrows', true);

const NOTSTEP = ['claudepath'];
const atsPrompt = () =>
  `Add auto-fill support for ${S.client.ats} to Daily Screens, for my client ${S.client.name}. Read CLAUDE.md (the section on other applicant tracking systems) first. Open a feedback form in the Robot Chrome window, work out how its fields are built, and write an adapter that follows the same safety rules: never click Submit, never fill scores or the overall recommendation, never overwrite a filled field. Test it on a throwaway form, not a real candidate, and show me before you finish.`;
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
const S = {
  i: 0,
  me: {},
  client: null,
  job: null,
  script: null,
  format: null,
  screen: null,
  err: '',
  busy: false,
  win: null,
  pollTimer: null,
  sample: false,
};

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

function nav() {
  $('#steps').innerHTML =
    S.i === -2
      ? '<div class="on"><b>★</b>Let Claude Code do it</div><div><a href="/setup" style="color:inherit">← All options</a></div>'
      : STEPS.map(
          ([k, t], n) =>
            `<div class="${n === S.i ? 'on' : ''} ${n < S.i ? 'done' : ''}"><b>${n < S.i ? '✓' : n + 1}</b>${esc(t)}</div>`,
        ).join('');
}
const go = n => {
  S.i = n;
  S.err = '';
  clearInterval(S.pollTimer);
  render();
  window.scrollTo(0, 0);
};
const after = n => (S.edit ? showManage() : go(n));
const val = id => ($('#' + id)?.value || '').trim();
const errBox = () => `<div class="err" id="err">${esc(S.err)}</div>`;
async function run(fn) {
  if (S.busy) return;
  S.busy = true;
  S.err = '';
  document.querySelectorAll('#card button').forEach(b => (b.disabled = true));
  try {
    await fn();
  } catch (e) {
    S.err = e.message;
    S.busy = false;
    render();
    return;
  }
  S.busy = false;
}

const pages = {
  welcome() {
    return `<h1>Let's set up Daily Screens.</h1>
  <div class="ready" id="ready"><div class="ready-h">Before you start <small>(about 30 seconds)</small></div><div id="readyrows" class="muted">Checking this computer…</div></div>
  <p class="lead">Everything you type stays on this laptop. You'll set it up the way your day works: <b>a client</b>, then <b>a job</b> for that client, then your <b>interview script</b> and the <b>feedback form questions</b> for that job. Pick whichever way feels easier:</p>
  <div class="choice three"><button class="primary" id="mine">Fill in a short form<small>Answer a few questions here. About 5 minutes.</small></button>
   <button id="claude">Tell Claude Code<small>Paste your details into Claude Code and it sets everything up for you.</small></button>
   <button id="sample">Look at the sample first<small>Two made-up candidates to click around.</small></button></div>`;
  },
  claudepath() {
    const prompt = `Set up Daily Screens for me, using the app that's running in this folder. Do it for me and don't make me edit any files.

My name: [your name]
My client: [client name]  (website: [their website, if you know it])
The job: [job title, exactly as it appears in Ashby]
My interview script (paste it below, or say "write me a draft"):
[paste your script]

The Ashby feedback form questions, one per line (copy the titles from the form):
[paste them]

Steps: use the app's setup API (see CLAUDE.md) to create the client, the job, the script and the feedback prompt. Find the client's logo and brand color yourself from their public website. If you can't find them, don't ask me: use the neutral default and tell me. Then tell me what you set up and ask me to click Connect Ashby on Settings so I can sign in to the client's Ashby myself. Don't open Ashby for me and never type a password.`;
    return `<h2>Let Claude Code set it up</h2><p class="lead">This app is just files on your laptop, so Claude Code can fill it in for you. You give it your details in plain words, it creates the client, job, script and feedback questions, and the app updates right away. No form needed.</p>
  <ol class="try"><li><b>Open Claude Code in the Daily Screens folder.</b> <span class="muted">(If you installed with Claude Code, it's the same window.)</span></li><li><b>Copy this and paste it in.</b> Fill in the [brackets].</li><li><b>Come back and refresh this page.</b> Your client and jobs will be under <b>Settings</b>.</li></ol>
  <textarea id="cp" readonly style="min-height:300px">${esc(prompt)}</textarea>
  <div class="actions"><button id="back">Back</button><button class="primary" id="copyp">Copy this prompt</button><button class="grow" id="gomanage">Open Settings</button></div>
  <div class="help ok"><b>Either way works, and you can mix them.</b> Start with the form, then ask Claude Code later: "add another job for [client]" or "change my script". It's your app, so it can change it however you like.</div>`;
  },
  you() {
    return `<h2>About you</h2><p class="lead">Two quick things so the write-ups sound like you.</p>
  <label>Your name <small>used as the author of write-ups</small></label><input type="text" id="rec" value="${esc(S.me.recruiter || '')}" placeholder="e.g. Jordan Lee">
  <label>Where do your call transcripts come from?</label><select id="nt"><option ${S.me.noteTakerName === 'Granola' || !S.me.noteTakerName ? 'selected' : ''}>Granola</option><option ${S.me.noteTakerName === 'I paste them in' ? 'selected' : ''}>I paste them in</option></select>
  <div class="help">Granola, or any note-taker, works. If you pick "I paste them in", you paste the transcript after the call. That always works.</div>${errBox()}
  <div class="actions"><button id="back">Back</button><button class="primary grow" id="next">Next: add your client</button></div>`;
  },
  client() {
    return `${S.client ? crumb() : ''}<h2>Client page</h2><p class="lead">Add the company you're recruiting for. Each client gets its own color, its own jobs and its own Ashby sign-in, so you can always tell them apart.</p>
  <label>Client name</label><input type="text" id="cn" value="${esc(S.client?.name || '')}" placeholder="e.g. Acme">
  <label>Which applicant tracking system (ATS) do they use?</label><select id="cats"><option value="ashby">Ashby</option><option value="greenhouse">Greenhouse</option><option value="lever">Lever</option><option value="workday">Workday</option><option value="other">Something else</option></select>
  <div class="help">Auto-fill is built for <b>Ashby</b>. The flipbook and write-up work with <b>any</b> ATS. For another one, Claude Code can add auto-fill later, and we'll give you the exact prompt.</div>
  <label>Client color <small>the app turns this color whenever you're working on this client</small></label><div class="row"><input type="color" id="cc" value="${esc(S.client?.color || '#2563EB')}"></div>
  <label>Logo image link <small>optional. Right-click their logo on their website and copy the image address. Skip it and the app shows the first letter.</small></label><input type="text" id="cl" placeholder="https://…">
  <div class="lp-box" id="wzprev"></div><div class="st-msg" id="wzmsg"></div>
  <div class="help">Don't want to hunt for the logo and color? Use <b>Tell Claude Code</b> on the first screen. It finds them for you, and falls back to a neutral blue if it can't.</div>
  ${errBox()}<div class="actions"><button id="back">Back</button><button class="primary grow" id="next">${S.client ? 'Next' : 'Create this client'}</button></div>`;
  },
  ashby() {
    const w = S.win || {};
    if (S.client.ats && S.client.ats !== 'ashby')
      return `${crumb()}${where('client', S.client.name)}<h2>${esc(S.client.name)} uses ${esc(S.client.ats)}</h2><p class="lead">Auto-fill is built for <b>Ashby</b>, so it won't fill ${esc(S.client.ats)} forms yet. Everything else works now: your flipbook, the draft write-up, and copying the write-up in by hand.</p><div class="help"><b>Want auto-fill for ${esc(S.client.ats)}?</b> That takes <b>Claude Code</b>: it looks at the form and adds support to this app. It's a small job. Here's what to say:</div><textarea id="atsp" readonly style="min-height:130px">${esc(atsPrompt())}</textarea><div class="actions"><button id="back">Back</button><button id="copyats">Copy this prompt</button><button class="primary grow" id="next">Next: add a job</button></div>`;
    return `${crumb()}${where('client', S.client.name)}<h2>Connect ${esc(S.client.name)}'s Ashby</h2>
  <p class="lead">Daily Screens reads your screens from ${esc(S.client.name)}'s Ashby and types your feedback into its form. For that it uses a separate Chrome window. You sign in once.</p>${robotExplainer(S.client)}<ol class="try"><li><b>Open Robot Chrome.</b> <button id="open" ${S.busy ? 'disabled' : ''}>Open Robot Chrome</button></li>
  <li><b>In that window, sign in to ${esc(S.client.name)}'s Ashby</b> with the login they gave you.</li>
  <li><b>Come back here.</b> It checks for you: <span class="status ${w.signedIn ? 'good' : ''}" id="win">${w.signedIn ? '✓ Signed in to Ashby' : w.open ? 'Window open, waiting for you to sign in…' : 'Robot Chrome not open yet'}</span></li></ol>
  <div class="help">This needs <b>Google Chrome</b> installed. If you don't have this client's Ashby login yet, skip it for now. You can do it later from the top of the app.</div>${errBox()}
  <div class="actions"><button id="back">Back</button><button id="skipwin">Skip for now</button><button class="primary grow" id="next">${w.signedIn ? 'Next: add a job' : 'Next'}</button></div>`;
  },
  job() {
    return `${crumb()}${where('client', S.client.name)}<h2>Add a job for ${esc(S.client.name)}</h2><p class="lead">One job per role you screen for. You'll get a separate script and feedback format for each job.</p>
  <label>Job title <small>exactly as it appears in Ashby</small></label><input type="text" id="jt" value="${esc(S.job?.role || '')}" placeholder="e.g. Software Engineer">
  <label>What are they looking for? <small>one per line, optional</small></label><textarea id="jn" style="min-height:100px" placeholder="Finds root causes before proposing fixes&#10;Has owned a product end to end">${esc(S.job?.needs || '')}</textarea>
  <label>One-line summary <small>optional</small></label><input type="text" id="js" value="${esc(S.job?.summary || '')}">
  ${errBox()}<div class="actions"><button id="back">Back</button><button class="primary grow" id="next">Create this job</button></div>`;
  },
  script() {
    return `${crumb()}${where('job', S.job.role)}<h2>Your interview script</h2><p class="lead">Paste the script you read from, just as it is (from Notion, Google Docs or anywhere; no cleanup needed). Each heading line starting with <b>##</b> becomes a section and a checkbox in your flipbook. Tables, notes (&gt;), sub-headings (###), bullets and **bold** show up nicely too. Use [name], [company] and [city] where you'd say them: the app fills them in for each candidate.</p>
  <textarea id="st" placeholder="## Open&#10;&quot;Hi [name], thanks for making the time.&quot;&#10;&#10;## Question 1&#10;&quot;Tell me about…&quot;">${esc(S.script?.text || '')}</textarea>
  <div class="help">No script yet? Skip this. You can paste one later from the Settings page. Or ask Claude Code: "write me a phone-screen script for ${esc(S.job.role)}".</div>${errBox()}
  <div class="actions"><button id="back">Back</button><button id="skipst">Skip for now</button><button class="primary grow" id="next">Save script</button></div>`;
  },
  format() {
    const ex = `Feedback / Raw Notes
Recruiter Feedback
Technical Depth (score)
Compensation Expectations
Candidate Location
Work Authorization`;
    return `${crumb()}${where('job', S.job.role)}<h2>How you write feedback</h2><p class="lead">After a call, the app drafts your write-up as <b>one answer per question on ${esc(S.client.name)}'s Ashby feedback form</b>, in your style. Two quick things to set: the form's questions, and how you like to write.</p>
  <div id="exist"></div>
  <h3 class="st-h">1. The form's questions</h3>
  <div class="help">Every client's form is different, and so is every job's, so each job keeps its own list. The easy way: in the <b>Robot Chrome</b> window, open this job's feedback form in ${esc(S.client.name)}'s Ashby (click <b>Add Feedback</b> or <b>Edit</b>), then click the button. It reads the question titles. It doesn't type anything or submit.<div style="margin-top:10px"><button type="button" id="readform">Read the questions from Ashby</button> <span id="rfmsg" class="muted"></span></div></div>
  <label>The question titles <small>one per line, in form order. Add <b>(score)</b> to the end of a scored field and the app writes the evidence but leaves the score to you.</small></label>
  <textarea id="ft" style="min-height:150px">${esc(S.format?.fields || ex)}</textarea>
  ${S.format?.fields ? '' : '<div class="help">That list is only an example. Replace it with your form\'s questions, or click the button above to read them.</div>'}
  <h3 class="st-h">2. How you like to write</h3>
  <label class="chk"><input type="radio" name="sty" value="template" ${S.format?.style === 'mine' ? '' : 'checked'}> <span><b>Start from a template.</b> Plain, direct recruiter-screen feedback: evidence over opinion, quotes word for word, (+) and (–) lines, scores left to you. A good default.</span></label>
  <label class="chk"><input type="radio" name="sty" value="mine" ${S.format?.style === 'mine' ? 'checked' : ''}> <span><b>Use my own style.</b> Paste how you write (your rules, an example write-up, or the text of a Claude skill), or drop the file here.</span></label>
  <div id="stybox" style="display:${S.format?.style === 'mine' ? 'block' : 'none'}"><textarea id="fst" style="min-height:140px" placeholder="e.g. First person. Short sentences. Lead with the one thing the hiring manager needs. Here is an example of a write-up I like: …">${esc(S.format?.styleText || '')}</textarea>
   <div class="row"><input type="file" id="fsf" accept=".md,.txt,.skill,.markdown"> <span id="fsm" class="muted"></span></div><div class="help">Accepts .md, .txt or a Claude <b>.skill</b> file. Don't paste a candidate's name or notes. This is your style, not a screen.</div></div>
  <label>Any extra rules? <small>optional, in plain words</small></label><textarea id="fr" style="min-height:70px" placeholder="e.g. Always quote the candidate's comp number exactly.">${esc(S.format?.rules || '')}</textarea>
  <details class="st-more"><summary>Preview what Claude will be told</summary><div class="help" id="fpmsg">Click "Preview" to see the exact instructions.</div><button type="button" id="fprev">Preview</button><pre id="fpre" class="st-pre"></pre></details>
  ${errBox()}<div class="actions"><button id="back">Back</button><button id="skipft">Skip for now</button><button class="primary grow" id="next">Save my write-up style</button></div>`;
  },
  screen() {
    return `${crumb()}${where('job', S.job.role)}<h2>Add your first screen</h2><p class="lead">Add one candidate by hand to see your flipbook with your own script. (Later, "Fetch my day" can pull them from your calendar if you've connected it in Claude.)</p>
  <div class="row"><div style="flex:1"><label>Candidate name</label><input type="text" id="an"></div><div style="flex:1"><label>Call time <small>optional</small></label><input type="text" id="at" placeholder="10:00 AM"></div></div>
  <div class="row"><div style="flex:1"><label>Current company</label><input type="text" id="ac"></div><div style="flex:1"><label>City</label><input type="text" id="ay"></div></div>
  <label>Résumé <small>paste the text</small></label><textarea id="ar"></textarea>${errBox()}
  <div class="actions"><button id="back">Back</button><button id="skipsc">Skip for now</button><button class="primary grow" id="next">Add this screen</button></div>`;
  },
  record() {
    return `${crumb()}<h2>Keep your records in Carrara Ashby</h2><span class="mtag good" style="margin-left:0">Strongly recommended</span>
  <p class="lead" style="margin-top:12px">Your write-ups would otherwise live only on this laptop. Carrara Ashby gives the team a record that outlasts any laptop, and anyone can find it later.</p>
  <ul class="check"><li>Each write-up is saved as a <b>note</b> on the candidate in Carrara's Ashby. It is <b>not</b> a custom feedback form. That's how client forms work, and it's separate.</li><li>You <b>preview and confirm</b> every save. Nothing is sent automatically.</li><li><b>Candidates are added automatically</b> when you pull Today (or add a screen), with their LinkedIn, email and a résumé note. The <b>write-up</b> goes in after the call, once you confirm.</li></ul>
  <div class="help"><b>What you need:</b> access to Carrara's Ashby, either through your Claude account's Ashby connector or an API key from a Carrara admin. Claude Code can walk you through it. You click Allow or paste the key yourself.</div>
  <div id="ashbyconn"></div><div class="help">The connector is a one-time step: ${CONNECT_HELP}</div>
  <textarea id="recp" readonly style="min-height:110px">${esc(recordPrompt)}</textarea>
  <div class="actions"><button id="back">Back</button><button id="copyrec">Copy this prompt</button><a class="button-link" href="/#tab=carrara" id="openrec">Open the Carrara Ashby page</a><button class="grow" id="next">I'll do it later</button></div>
  <p class="muted" style="margin-top:10px">If you skip it now, the app keeps reminding you at the top of the page until it's on.</p>`;
  },
  auto() {
    const a = S.auto || { time: '07:00', n: 4 };
    return `${crumb()}<h2>When should it check for your screens?</h2><p class="lead">Daily Screens can read your clients' Ashby <b>by itself</b>, a few times a day, so your screens and résumés are ready before you ask. Pick when the first check should happen each morning.</p>
  <div class="row"><div style="flex:1"><label>First check each morning</label><input type="time" id="at0" value="${esc(a.time)}"></div><div style="flex:1"><label>Checks per day</label><select id="an0">${[2, 3, 4, 5].map(n => `<option ${a.n === n ? 'selected' : ''} value="${n}">${n}</option>`).join('')}</select></div></div>
  <div class="help" id="autoprev"></div>
  <ul class="check"><li>Each check lands a <b>random 0 to 10 minutes after</b> the set time, different every day, so it never hits at the same second.</li><li>It reads at most one list page per client, plus each new candidate once. That's less than you'd click by hand.</li><li>Weekdays only. It needs the app running and your laptop awake. If the laptop was asleep, it checks when it wakes.</li><li>It opens the Robot Chrome window itself if it's closed. If a sign-in has expired, it tells you.</li></ul>
  <label><input type="checkbox" id="aon" ${a.off ? '' : 'checked'}> Check for my screens automatically</label>
  <h3 style="margin:22px 0 4px">After each call</h3><p class="muted" style="margin:0 0 8px">About 10 minutes after a call ends, Daily Screens can have your feedback waiting. Nothing is sent anywhere. You review it first. It uses a little of your Claude plan for each screen.</p>
  <label><input type="checkbox" id="af" ${a.nofetch ? '' : 'checked'}> Fetch my transcript from ${esc(S.me.noteTakerName && S.me.noteTakerName !== 'I paste them in' ? S.me.noteTakerName : 'my note-taker')}</label>
  <label><input type="checkbox" id="ad" ${a.nodraft ? '' : 'checked'}> Draft my feedback for me to review</label>${errBox()}
  <div class="actions"><button id="back">Back</button><button class="primary grow" id="next">Save</button></div>`;
  },
  done() {
    return `${crumb()}<h1>You're set up.</h1><p class="lead">Here's what's on this laptop now:</p>
  <ul class="check"><li>You: ${esc(S.me.recruiter || '—')}</li>${S.client ? `<li>Client: ${esc(S.client.name)}</li>` : ''}${S.job ? `<li>Job: ${esc(S.job.role)}</li>` : ''}${S.script ? '<li>Interview script</li>' : ''}${S.format ? '<li>Feedback form questions</li>' : ''}${S.screen ? '<li>First screen: ' + esc(S.screen) + '</li>' : ''}</ul>
  <div class="help ok"><b>Each day:</b> open Daily Screens, click a screen, read the flipbook, take the call. After it, open <b>Write up</b>. Fill in Ashby with one click, review it, and submit it yourself.</div>
  <div class="help"><b>Optional, for later:</b> pull transcripts straight from your note-taker. Tell Claude Code: <i>"Connect my note-taker so transcripts fetch automatically. Follow CLAUDE.md."</i> It walks you through it. You'll click Allow on your own account. Pasting a transcript always works too.</div>
  <label style="margin-top:20px"><input type="checkbox" id="clr" checked> Remove the sample candidates and sample client so I only see mine</label>${errBox()}
  <div class="actions"><button id="addmore">Add another job or client</button><button class="primary grow" id="finish">Open my day</button></div>`;
  },
};

function bind() {
  const b = (id, fn) => $('#' + id)?.addEventListener('click', fn);
  b('back', () => (S.i === -2 ? go(0) : S.edit ? showManage() : go(Math.max(0, S.i - 1))));
  b('mine', () => go(1));
  b('claude', () => {
    S.i = -2;
    render();
  });
  b('copyp', async () => {
    const t = $('#cp');
    try {
      await navigator.clipboard.writeText(t.value);
      $('#copyp').textContent = 'Copied ✓';
    } catch {
      t.select();
      $('#copyp').textContent = 'Press Cmd/Ctrl+C';
    }
  });
  b('gomanage', () => {
    location.hash = '#manage';
    showManage();
  });
  b('sample', async () => {
    await api('/api/setup/finish', {});
    location.href = '/';
  });
  const next = fn =>
    b('next', () =>
      run(async () => {
        await fn();
      }),
    );
  const step = S.i === -2 ? 'claudepath' : STEPS[S.i][0];
  if (step === 'welcome') loadReadiness();
  if (step === 'you')
    next(async () => {
      const recruiter = val('rec'),
        noteTakerName = val('nt');
      await api('/api/setup/me', { recruiter, noteTakerName });
      S.me = { recruiter, noteTakerName };
      go(2);
    });
  if (step === 'client') {
    let pic = null,
      timer = 0,
      seq = 0;
    const msg = (t, bad) => {
      const m = $('#wzmsg');
      m.className = 'st-msg' + (bad ? ' bad' : '');
      m.textContent = t;
    };
    const paint = () => {
      $('#wzprev').innerHTML = lookCard(val('cn') || 'Your client', $('#cc').value, pic || '');
      document.querySelectorAll('#wzprev .lp-tile img').forEach(i => {
        i.onerror = () => i.remove();
      });
    };
    const check = async () => {
      const url = $('#cl').value.trim(),
        n = ++seq;
      pic = null;
      if (!url) {
        paint();
        msg('');
        return;
      }
      if (!/^https:\/\//i.test(url)) {
        paint();
        msg('The link should start with https://', 1);
        return;
      }
      msg('Checking that link…');
      try {
        const r = await api('/api/setup/logo-preview', { url });
        if (n !== seq) return;
        pic = r.ok ? r.dataUrl : null;
        paint();
        msg(
          r.ok
            ? 'This is how it will look.'
            : "That link doesn't load as a picture. Right-click the logo on their website and choose Copy image address.",
          !r.ok,
        );
      } catch {
        if (n === seq) {
          paint();
          msg("Couldn't check that link.", 1);
        }
      }
    };
    $('#cl').oninput = () => {
      clearTimeout(timer);
      pic = null;
      paint();
      timer = setTimeout(check, 600);
    };
    $('#cc').oninput = paint;
    $('#cn').oninput = paint;
    paint();
  }
  if (step === 'client')
    next(async () => {
      if (S.client && val('cn') === S.client.name) {
        go(3);
        return;
      }
      S.client = await api('/api/setup/client', {
        name: val('cn'),
        color: val('cc'),
        logoUrl: val('cl'),
        ats: val('cats'),
      });
      S.job = null;
      S.script = null;
      S.format = null;
      S.edit ? showManage() : go(3);
    });
  if (step === 'ashby' && S.client.ats && S.client.ats !== 'ashby') {
    b('copyats', async () => {
      const t = $('#atsp');
      try {
        await navigator.clipboard.writeText(t.value);
        $('#copyats').textContent = 'Copied ✓';
      } catch {
        t.select();
      }
    });
    next(async () => go(4));
  } else if (step === 'ashby') {
    b('open', () =>
      run(async () => {
        S.win = await api(`/api/window/${S.client.key}/open`, {});
        S.busy = false;
        render();
        poll();
      }),
    );
    b('skipwin', () => after(4));
    next(async () => after(4));
    if (S.win?.open && !S.win.signedIn) poll();
  }
  if (step === 'job')
    next(async () => {
      const r = await api('/api/setup/job', {
        client: S.client.name,
        title: val('jt'),
        needs: val('jn'),
        summary: val('js'),
      });
      S.job = { role: r.role, slug: r.slug, needs: val('jn'), summary: val('js') };
      S.script = null;
      S.format = null;
      after(5);
    });
  if (step === 'script') {
    b('skipst', () => after(6));
    next(async () => {
      await api('/api/setup/script', { client: S.client.name, role: S.job.role, text: val('st') });
      S.script = { text: val('st') };
      after(6);
    });
  }
  if (step === 'format') {
    let replace = false;
    const pay = () => ({
      client: S.client.name,
      role: S.job.role,
      fields: val('ft'),
      rules: val('fr'),
      styleText:
        document.querySelector('input[name=sty]:checked').value === 'mine' ? val('fst') : '',
      replace,
    });
    api('/api/setup/prompt-exists', { client: S.client.name, role: S.job.role })
      .then(r => {
        if (!r.exists) return;
        $('#exist').innerHTML =
          '<div class="help"><b>You already have a write-up style for this job</b> (' +
          r.chars.toLocaleString() +
          ' characters). Saving here replaces it with a generic one, and the old one is kept in <code>data/removed</code>. <label class="chk"><input type="checkbox" id="repl"> <span>Replace it</span></label><div style="margin-top:8px">If it is already how you want it, click <b>Skip for now</b>.</div></div>';
        $('#repl').onchange = () => {
          replace = $('#repl').checked;
        };
      })
      .catch(() => {});
    document.querySelectorAll('input[name=sty]').forEach(
      r =>
        (r.onchange = () => {
          $('#stybox').style.display =
            document.querySelector('input[name=sty]:checked').value === 'mine' ? 'block' : 'none';
        }),
    );
    $('#fsf').onchange = async () => {
      const file = $('#fsf').files[0];
      if (!file) return;
      try {
        const t = await readStyleFile(file);
        $('#fst').value = t;
        $('#fsm').textContent = 'Loaded ' + file.name + '. Check it below.';
      } catch (e) {
        $('#fsm').textContent = e.message;
      }
    };
    b('readform', async () => {
      const btn = $('#readform'),
        msg = $('#rfmsg');
      btn.disabled = true;
      msg.textContent = 'Reading…';
      try {
        const r = await api('/api/setup/read-form', { client: S.client.name });
        $('#ft').value = r.titles.join('\n');
        msg.textContent = 'Found ' + r.count + ' questions. Check them below.';
      } catch (e) {
        msg.textContent = e.message;
      }
      btn.disabled = false;
    });
    b('fprev', async () => {
      try {
        const r = await api('/api/setup/prompt-preview', pay());
        $('#fpre').textContent = r.instructions;
        $('#fpmsg').textContent = 'This is the exact text Claude gets, plus the transcript.';
      } catch (e) {
        $('#fpmsg').textContent = e.message;
      }
    });
    b('skipft', () => after(7));
    next(async () => {
      const p = pay();
      await api('/api/setup/prompt', p);
      S.format = {
        fields: p.fields,
        rules: p.rules,
        style: p.styleText ? 'mine' : 'template',
        styleText: p.styleText,
      };
      after(7);
    });
  }
  if (step === 'screen') {
    b('skipsc', () => after(8));
    next(async () => {
      await api('/api/setup/candidate', {
        client: S.client.name,
        role: S.job.role,
        name: val('an'),
        time: val('at'),
        company: val('ac'),
        city: val('ay'),
        resume: val('ar'),
      });
      S.screen = val('an');
      after(8);
    });
  }
  if (step === 'record') {
    loadConn('#ashbyconn');
    b('copyrec', async () => {
      const t = $('#recp');
      try {
        await navigator.clipboard.writeText(t.value);
        $('#copyrec').textContent = 'Copied ✓';
      } catch {
        t.select();
      }
    });
    next(async () => go(9));
  }
  if (step === 'auto') {
    const upd = () => {
      const t = autoTimes($('#at0').value || '07:00', +$('#an0').value);
      $('#autoprev').innerHTML = 'Checks at about <b>' + t.map(fmt12).join(', ') + '</b>.';
    };
    upd();
    $('#at0').oninput = upd;
    $('#an0').onchange = upd;
    next(async () => {
      const t0 = $('#at0').value || '07:00',
        n = +$('#an0').value,
        on = $('#aon').checked;
      const fetchOn = $('#af').checked,
        draftOn = $('#ad').checked && fetchOn;
      await api('/api/autopull', {
        enabled: on,
        times: autoTimes(t0, n),
        weekdaysOnly: true,
        afterCall: { fetch: fetchOn, draft: draftOn },
      });
      S.auto = { time: t0, n, off: !on, nofetch: !fetchOn, nodraft: !draftOn };
      go(10);
    });
  }
  if (step === 'done') {
    b('addmore', () => {
      S.client = S.client;
      go(2);
    });
    b('finish', () =>
      run(async () => {
        if ($('#clr')?.checked) await api('/api/setup/clear-sample', {});
        await api('/api/setup/finish', {});
        location.href = '/';
      }),
    );
  }
}
function poll() {
  clearInterval(S.pollTimer);
  S.pollTimer = setInterval(async () => {
    try {
      S.win = await api(`/api/window/${S.client.key}`);
      const el = $('#win');
      if (el) {
        el.textContent = S.win.signedIn
          ? '✓ Signed in to Ashby'
          : S.win.open
            ? 'Window open, waiting for you to sign in…'
            : 'Robot Chrome not open yet';
        el.classList.toggle('good', !!S.win.signedIn);
      }
      if (S.win.signedIn) {
        clearInterval(S.pollTimer);
        $('#next').textContent = 'Next: add a job';
      }
    } catch {}
  }, 2500);
}
function render() {
  nav();
  $('#card').innerHTML =
    `<div class="card">${S.i === -2 ? pages.claudepath() : pages[STEPS[S.i][0]]()}</div>`;
  bind();
  $('#skip').hidden = S.i === 0 || S.i === -2;
}

/* ───────── Settings ───────── */
const chip = (kind, text) => `<span class="st-chip ${kind}">${esc(text)}</span>`;
const stRow = o =>
  `<div class="st-row"><div class="st-ico ${o.kind}">${o.ico}</div><div class="st-main"><div class="st-title">${o.title}</div><div class="st-help">${o.help}</div>${o.extra || ''}<details class="st-why"><summary>What's this?</summary><p>${o.why}</p></details></div><div class="st-side">${o.chip || ''}${(o.actions || []).join('')}</div></div>`;
const btn = (act, label, data = '', cls = '') =>
  `<button type="button" class="st-btn ${cls}" data-act="${act}" ${data}>${label}</button>`;
const winState = w =>
  w.signedIn === true
    ? { kind: 'good', ico: '✓', text: 'Connected' }
    : w.open && w.signedIn === false
      ? { kind: 'warn', ico: '!', text: 'Needs sign-in' }
      : w.open
        ? { kind: 'warn', ico: '•', text: 'Window open. Click Connect to check' }
        : { kind: 'idle', ico: '○', text: 'Not connected' };
/* Reads a style file the recruiter drops in: plain text, or a Claude .skill (a zip holding SKILL.md). */
async function readStyleFile(file) {
  if (file.size > 2e6) throw new Error('That file is too big.');
  const buf = new Uint8Array(await file.arrayBuffer());
  if (buf[0] !== 0x50 || buf[1] !== 0x4b) return new TextDecoder().decode(buf).slice(0, 20000);
  const dv = new DataView(buf.buffer);
  let i = 0;
  while (i + 30 < buf.length && dv.getUint32(i, true) === 0x04034b50) {
    const method = dv.getUint16(i + 8, true),
      csize = dv.getUint32(i + 18, true),
      nlen = dv.getUint16(i + 26, true),
      xlen = dv.getUint16(i + 28, true);
    const name = new TextDecoder().decode(buf.slice(i + 30, i + 30 + nlen)),
      start = i + 30 + nlen + xlen;
    if (/(^|\/)SKILL\.md$/.test(name)) {
      const data = buf.slice(start, start + csize);
      let out;
      if (method === 0) out = data;
      else if (method === 8)
        out = new Uint8Array(
          await new Response(
            new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw')),
          ).arrayBuffer(),
        );
      else throw new Error("Couldn't open that skill file.");
      return new TextDecoder()
        .decode(out)
        .replace(/^---[\s\S]*?---\s*/, '')
        .slice(0, 20000);
    }
    if (!csize) break;
    i = start + csize;
  }
  throw new Error('No SKILL.md found in that file. Paste the text instead.');
}
const carPicker = (sel, j) => {
  const p = S.carPick;
  if (!p || p.key !== sel.key || p.role !== j.role) return '';
  if (!p.jobs)
    return `<div class="st-car"><span class="muted">${esc(p.msg || "Loading Carrara's jobs…")}</span></div>`;
  /* Carrara names jobs "[Client] Title". Compare the title only, ignoring level words, so "Senior Software Engineer" finds "[January] Software Engineer". */
  const core = t =>
    String(t || '')
      .replace(/^\s*\[[^\]]*\]\s*/, '')
      .toLowerCase()
      .replace(/\b(senior|sr|staff|lead|principal|junior|jr)\b/g, ' ')
      .replace(/[^a-z0-9]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  const mine = x =>
    new RegExp('^\\s*\\[' + sel.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\]', 'i').test(
      x.title,
    );
  const list = [...p.jobs].sort((x, y) => mine(y) - mine(x) || x.title.localeCompare(y.title));
  const want = [j.role, ...(j.roles || [])].map(core);
  const found =
    list.find(x => mine(x) && want.includes(core(x.title))) ||
    list.find(x => want.includes(core(x.title)));
  const cur = j.cj?.id || found?.id || '';
  return `<div class="st-car"><label>Which Carrara job is this role? <select id="carsel"><option value="">Choose a job…</option>${list.map(x => `<option value="${esc(x.id)}" ${x.id === cur ? 'selected' : ''}>${esc(x.title)}</option>`).join('')}</select></label>
  ${btn('savecar', 'Save match', `data-key="${esc(sel.key)}" data-role="${esc(j.role)}"`, 'primary')} ${j.cj ? btn('clearcar', 'Remove match', `data-key="${esc(sel.key)}" data-role="${esc(j.role)}"`) : ''} ${btn('carjob', 'Refresh list', `data-key="${esc(sel.key)}" data-role="${esc(j.role)}"`)}
  ${cur ? '' : `<div class="help">There's no job for <b>${esc(j.role)}</b> in Carrara's Ashby. The app never creates jobs, so create it there first (Jobs, then New job, named like <b>[${esc(sel.name)}] ${esc(j.role)}</b>), then click <b>Refresh list</b>.</div>`}</div>`;
};
const CONNECT_HELP =
  "Open <b>claude.ai</b>, then <b>Settings</b>, then <b>Connectors</b>. Find <b>Ashby</b> (the official one) and click <b>Connect</b>. Sign in to Carrara's Ashby when it asks. Then click <b>Check again</b>.";
const connRow = r => {
  const st = r?.ashby?.state;
  const good = st === 'connected';
  return stRow({
    kind: good ? 'good' : 'warn',
    ico: good ? '✓' : '!',
    title: "Ashby connector (for Carrara's Ashby)",
    help: good
      ? "Connected. The app can add candidates and match jobs in Carrara's Ashby."
      : st === 'needs-auth'
        ? 'Found, but it needs you to sign in. ' + CONNECT_HELP
        : r?.checked === false
          ? "Couldn't check. Is Claude Code installed? Then click Check again."
          : "Not connected yet. Without it, nothing can be saved to Carrara's Ashby. " +
            CONNECT_HELP,
    chip: chip(good ? 'good' : 'warn', good ? 'Connected' : 'Not connected'),
    actions: [
      good
        ? ''
        : '<a class="st-btn" href="https://claude.ai/settings/connectors" target="_blank" rel="noopener">Open connectors</a>',
      '<button type="button" class="st-btn" id="connagain">Check again</button>',
    ],
    why: "Candidates and write-ups are saved to Carrara's Ashby through your own Claude account. Each person connects the Ashby connector once.",
  });
};
const loadConn = async into => {
  const el = $(into);
  if (!el) return;
  el.innerHTML = stRow({
    kind: 'idle',
    ico: '…',
    title: "Ashby connector (for Carrara's Ashby)",
    help: 'Checking…',
    chip: chip('idle', 'Checking'),
    actions: [],
  });
  let r;
  try {
    r = await api('/api/setup/connectors', {});
  } catch {
    r = { checked: false, ashby: { state: 'missing' } };
  }
  el.innerHTML = connRow(r);
  const b = el.querySelector('#connagain');
  if (b) b.onclick = () => loadConn(into);
};
const lookCard = (name, color, logo) =>
  `<div class="lp"><span class="lp-tile">${logo ? `<img src="${esc(logo)}" alt="">` : ''}<b>${esc((name || '?').trim().charAt(0).toUpperCase())}</b></span><span class="lp-name" style="color:${esc(color)}">${esc(name || '')}</span><span class="lp-chip" style="background:${esc(color)}">Scheduled</span></div>`;
async function showManage() {
  S.edit = true;
  clearInterval(S.pollTimer);
  S.i = -1;
  $('#steps').innerHTML =
    '<div class="on"><b>⚙</b>Settings</div><div><a href="/" style="color:inherit">← Back to my day</a></div><div><a href="/setup" style="color:inherit">★ Run the setup wizard</a></div><div id="ver" class="muted" style="font-size:13px"></div>';
  $('#skip').hidden = false;
  $('#card').innerHTML = '<div class="st"><p class="lead">Loading…</p></div>';
  const [clients, { jobs }, { scripts }, { prompts }, auto, cfg, st, cs] = await Promise.all([
    api('/api/clients'),
    api('/api/jobs'),
    api('/api/scripts'),
    api('/api/prompts'),
    api('/api/autopull'),
    api('/api/config'),
    api('/api/setup'),
    api('/api/setup/claude-status', {}).catch(() => ({})),
  ]);
  if (S.claudeOk !== true || cs.loggedIn === false)
    S.claudeOk = cs.missing ? false : cs.loggedIn ? true : cs.unknown ? S.claudeOk : false;
  S.claudeMissing = !!cs.missing;
  const v = $('#ver');
  if (v) v.textContent = 'Daily Screens v' + st.version;
  const real = clients.filter(c => !c.sample && c.key !== 'carrara'),
    sample = clients.filter(c => c.sample);
  const mine = real.length ? real : sample; // with only the made-up client, show it so you can see how a client looks
  const wins = {};
  await Promise.all(
    real.map(async c => {
      try {
        wins[c.key] = await api('/api/window/' + c.key);
      } catch {
        wins[c.key] = { open: false, signedIn: false };
      }
    }),
  );
  if (!S.sel || !mine.some(c => c.key === S.sel)) S.sel = mine[0]?.key;
  const sel = mine.find(c => c.key === S.sel);
  const jobsOf = c =>
    jobs
      .filter(j => j.client === c.name)
      .map(j => {
        const role = j.roles?.[0] || j.title;
        return {
          role,
          cj: j.carraraJob,
          sc: scripts.find(x => x.client === c.name && (x.roles || []).includes(role)),
          pr: prompts.find(x => x.client === c.name && (x.roles || []).includes(role)),
        };
      });
  // ----- the one thing to do next -----
  let next = null;
  if (S.claudeOk === false)
    next = {
      text: S.claudeMissing ? "Claude Code isn't installed" : 'Claude Code needs you to sign in',
      help: S.claudeMissing
        ? 'Daily Screens uses it to read résumés and write your feedback. Ask Claude Code to install it.'
        : "Without it, Daily Screens can't read résumés or write your feedback. One click, then approve in your browser.",
      btn: S.claudeMissing ? '' : btn('claudesignin', 'Sign in', '', 'primary'),
    };
  for (const c of real) {
    if (next) break;
    const w = wins[c.key] || {};
    if ((c.ats || 'ashby') === 'ashby' && w.signedIn !== true)
      next = {
        text: `Connect ${esc(c.name)}'s Ashby`,
        help: 'You sign in once, in a separate window. That lets Daily Screens read your screens.',
        btn: btn('connect', 'Connect', `data-key="${esc(c.key)}"`, 'primary'),
      };
  }
  for (const c of mine) {
    if (next) break;
    for (const j of jobsOf(c)) {
      if (!j.sc) {
        next = {
          text: `Add your interview script for ${esc(j.role)}`,
          help: `This is what shows on the left of your flipbook for ${esc(c.name)}.`,
          btn: btn(
            'script',
            `Add script`,
            `data-key="${esc(c.key)}" data-role="${esc(j.role)}"`,
            'primary',
          ),
        };
        break;
      }
      if (!j.pr) {
        next = {
          text: `Add the feedback questions for ${esc(j.role)}`,
          help: "Daily Screens writes your feedback as an answer to each question on the client's form.",
          btn: btn(
            'format',
            `Add questions`,
            `data-key="${esc(c.key)}" data-role="${esc(j.role)}"`,
            'primary',
          ),
        };
        break;
      }
    }
  }
  const banner = next
    ? `<div class="st-next"><div class="st-next-tag">NEXT STEP</div><div class="st-next-main"><b>${next.text}</b><span>${next.help}</span></div>${next.btn}</div>`
    : `<div class="st-next ok"><div class="st-next-tag">ALL SET</div><div class="st-next-main"><b>You're set up.</b><span>Nothing needs your attention. Daily Screens is ready for your next screen.</span></div></div>`;
  // ----- is everything working? -----
  const claudeRow = stRow({
    kind: S.claudeOk === true ? 'good' : S.claudeOk === false ? 'warn' : 'idle',
    ico: S.claudeOk === true ? '✓' : S.claudeOk === false ? '!' : '○',
    title: 'Claude Code',
    help: S.claudeMissing
      ? 'Not installed on this computer. Ask Claude Code (in the Claude app) to install it for you.'
      : 'Reads résumés and writes your feedback, using your own Claude sign-in.',
    chip: S.claudeMissing
      ? chip('warn', 'Not installed')
      : S.claudeOk === true
        ? chip('good', 'Signed in')
        : S.claudeOk === false
          ? chip('warn', 'Needs sign-in')
          : chip('idle', 'Not checked yet'),
    actions: [
      S.claudeOk === false && !S.claudeMissing ? btn('claudesignin', 'Sign in', '', 'primary') : '',
      btn('claudecheck', S.claudeChecking ? 'Checking…' : 'Check'),
    ],
    extra:
      S.claudeOk === false && !S.claudeMissing
        ? `<div id="signmsg" class="st-signmsg"></div><details class="st-why"><summary>Prefer Terminal?</summary><ol class="st-steps"><li>Open the <b>Terminal</b> app.</li><li>Type <code>claude</code> and press Return.</li><li>Type <code>/login</code> and sign in.</li><li>Come back here and click <b>Check</b>.</li></ol></details>`
        : '',
    why: 'Daily Screens runs on your laptop and borrows your Claude Code sign-in to do its thinking. Nothing is sent anywhere except to your own Claude. If your sign-in expires, this row turns orange and one click signs you back in. Signing in opens your browser; Daily Screens never sees your password.',
  });
  const ashbyRows = real
    .map(c => {
      const w = wins[c.key] || {},
        s2 = winState(w);
      const notAshby = (c.ats || 'ashby') !== 'ashby';
      return stRow({
        kind: notAshby ? 'idle' : s2.kind,
        ico: notAshby ? '–' : s2.ico,
        title: `${esc(c.name)}'s Ashby`,
        help: notAshby
          ? `Auto-fill is built for Ashby. ${esc(c.name)} uses ${esc(c.ats)}.`
          : 'Lets Daily Screens read your screens and fill the feedback form.',
        chip: notAshby ? chip('idle', 'Not built yet') : chip(s2.kind, s2.text),
        actions: [
          notAshby
            ? btn('atsprompt', 'Copy prompt for Claude Code', 'data-key="' + esc(c.key) + '"')
            : btn(
                'connect',
                w.signedIn === true ? 'Reconnect' : 'Connect',
                'data-key="' + esc(c.key) + '"',
              ),
        ],
        why: notAshby
          ? `Your flipbook and write-ups already work with ${esc(c.ats)}. Filling the form automatically needs Claude Code to add support. The button copies the exact request to give it.`
          : `Daily Screens uses a separate Chrome window (called <b>Robot Chrome</b>) that only it uses. You sign in to ${esc(c.name)}'s Ashby in it once, with your own login. It reads your screens and types your feedback, and it <b>never clicks Submit</b>. Your regular Chrome is never touched.`,
      });
    })
    .join('');
  const a = auto.config,
    ac = auto.afterCall,
    times = a.times.map(t => fmt12(t)).join(', ');
  const autoRow = stRow({
    kind: a.enabled ? 'good' : 'idle',
    ico: a.enabled ? '✓' : '○',
    title: 'Automatic checks',
    help: a.enabled
      ? `Looks for new screens at about ${esc(times)}, on weekdays.`
      : "Off. You click Get today's screens yourself.",
    chip: chip(a.enabled ? 'good' : 'idle', a.enabled ? 'On' : 'Off'),
    actions: [
      btn('toggleauto', a.enabled ? 'Turn off' : 'Turn on'),
      btn('edittimes', 'Change times'),
    ],
    extra: S.editTimes
      ? `<div class="st-inline"><label>First check <input type="time" id="stt0" value="${esc(a.times[0] || '07:00')}"></label><label>Checks a day <select id="stn">${[2, 3, 4, 5].map(n => `<option ${n === a.times.length ? 'selected' : ''}>${n}</option>`).join('')}</select></label><span id="stprev" class="muted"></span>${btn('savetimes', 'Save', '', 'primary')}</div>`
      : '',
    why: "Each check reads your clients' Ashby for screens that have been added. It happens a few minutes after the set time (a little random on purpose), on weekdays only. It only works while Daily Screens is running and your laptop is awake.",
  });
  const afterRow = stRow({
    kind: ac.fetch || ac.draft ? 'good' : 'idle',
    ico: ac.fetch || ac.draft ? '✓' : '○',
    title: 'After each call',
    help: `${ac.fetch ? 'Fetches your transcript' : "Doesn't fetch your transcript"}${ac.draft ? ' and drafts your feedback' : ac.fetch ? ", but doesn't draft" : ''}.`,
    chip: chip(ac.fetch || ac.draft ? 'good' : 'idle', ac.fetch || ac.draft ? 'On' : 'Off'),
    actions: [
      btn('togglefetch', ac.fetch ? 'Stop fetching' : 'Fetch transcripts'),
      btn('toggledraft', ac.draft ? 'Stop drafting' : 'Draft my feedback'),
    ],
    why: `About 10 minutes after a call ends, Daily Screens can get your transcript from ${esc(cfg.noteTakerName || 'your note-taker')} and write a first draft of your feedback for you to review. Nothing is sent anywhere. Drafting uses a little of your Claude plan for each screen.`,
  });
  const carRow = stRow({
    kind: cfg.carraraEnabled ? 'good' : 'idle',
    ico: cfg.carraraEnabled ? '✓' : '○',
    title: "Record in Carrara's Ashby",
    help: "Keeps a copy of each write-up as a note in <b>Carrara's own Ashby</b>, not a client's.",
    chip: chip(cfg.carraraEnabled ? 'good' : 'idle', cfg.carraraEnabled ? 'On' : 'Off'),
    actions: [
      `<a class="st-btn" href="/#tab=carrara">${cfg.carraraEnabled ? 'Open settings' : 'Set up'}</a>`,
    ],
    why: "This is separate from the client's feedback form. It gives the team a record that outlasts any laptop. You preview and confirm every save, and nothing is sent without that.",
  });
  // ----- one client at a time -----
  const pills = mine
    .map(
      c =>
        `<button type="button" class="st-pill ${c.key === S.sel ? 'on' : ''}" style="--c:${esc(c.color)}" data-act="selclient" data-key="${esc(c.key)}">${esc(c.name)}${c.sample ? ' (sample)' : ''}</button>`,
    )
    .join('');
  const detail = sel
    ? `<div class="st-client" style="--c:${esc(sel.color)}"><div class="st-client-head"><span class="st-dot"></span><h3>${esc(sel.name)}</h3></div>
   <p class="st-sub">One job per role you recruit for. Each job has its own interview script and its own list of feedback questions.</p>
   ${
     jobsOf(sel)
       .map(
         j => `<div class="st-job"><div class="st-job-title">${esc(j.role)}</div><div class="st-job-parts">
     <div><span>Interview script</span>${j.sc ? chip('good', 'Saved') : chip('warn', 'Missing')}${btn('script', j.sc ? 'Edit' : 'Add', `data-key="${esc(sel.key)}" data-role="${esc(j.role)}"`)}</div>
     <div><span>Feedback questions</span>${j.pr ? chip('good', 'Saved') : chip('warn', 'Missing')}${btn('format', j.pr ? 'Edit' : 'Add', `data-key="${esc(sel.key)}" data-role="${esc(j.role)}"`)}</div>
     <div><span>Carrara job <i class="st-tip" tabindex="0" title="Candidates you pull for this role are added to this job in Carrara's Ashby. The app never creates a job. If it isn't there, create it in Carrara's Ashby first (Jobs, then New job), then match it here.">?</i></span>${j.cj ? chip('good', j.cj.title) : chip('warn', 'Not matched')}${btn('carjob', j.cj ? 'Change' : 'Match', `data-key="${esc(sel.key)}" data-role="${esc(j.role)}"`)}</div></div>${carPicker(sel, j)}</div>`,
       )
       .join('') || '<p class="muted">No jobs yet.</p>'
   }
   ${btn('addjob', '+ Add a job for ' + esc(sel.name), `data-key="${esc(sel.key)}"`, 'primary')}
   <details class="st-more" ${S.lookOpen === sel.key ? 'open' : ''}><summary>Look and more</summary><div class="st-more-body">
     <p class="st-sub">How ${esc(sel.name)} looks in your app. Paste a link to their logo (right-click it on their website, choose Copy image address), pick a color, and check the preview before you save.</p><div id="lookprev" class="lp-box">${lookCard(sel.name, sel.color, sel.logo ? sel.logo + '?v=' + (S.lv || 0) : '')}</div>
     <div class="st-inline"><label>Color <input type="color" id="stcol" value="${esc(sel.color)}"></label><label>Logo link <input type="text" id="stlogo" placeholder="${sel.logo ? 'A new link replaces the current logo' : 'https://…'}" size="30"></label>${btn('savebrand', 'Save look', 'data-key="' + esc(sel.key) + '"')}</div><p id="lookmsg" class="st-msg ${S.lookMsg?.bad ? 'bad' : ''}" role="status">${esc(S.lookMsg?.t || '')}</p>
     <div class="st-danger"><b>Remove ${esc(sel.name)}</b><span>Takes it, its jobs, scripts and feedback questions out of the app. Your saved screens and write-ups stay, and a copy is kept. It never touches ${esc(sel.name)}'s Ashby.</span>${btn('rmclient', 'Remove ' + esc(sel.name) + '…', 'data-key="' + esc(sel.key) + '"', 'danger')}</div></div></details></div>`
    : '<p class="muted">Add your first client to get started.</p>';
  $('#card').innerHTML =
    `<div class="st"><header class="st-head"><h1>Settings</h1><p>Set things up once. Daily Screens does the rest. Anything unclear has a <b>What's this?</b> under it.</p></header>
  ${banner}
  <section class="st-block"><h2>Is everything working?</h2><p class="st-sub">Green means ready. Anything else has a button that fixes it.</p><div class="st-rows">${claudeRow}${ashbyRows}${autoRow}${afterRow}${carRow}<div id="ashbyconn"></div></div></section>
  <section class="st-block"><h2>Check this computer</h2><p class="st-sub">Claude Code, Chrome, your connectors and each client's Ashby, with the exact fix for anything missing.</p><div id="doctor"></div></section>
  <section class="st-block"><h2>Your clients and jobs</h2><div class="st-pills">${pills}${btn('addclient', '+ Add a client', '', 'ghost')}</div>${detail}</section>
  ${sample.length && real.length ? `<section class="st-block st-sample"><b>Sample data is still here</b> (${sample.map(x => esc(x.name)).join(', ')}). ${btn('rmsample', 'Remove sample data')}</section>` : ''}</div>`;
  // ----- behaviour -----
  const byKey = k => mine.find(c => c.key === k);
  const refresh = () => showManage();
  loadConn('#ashbyconn');
  loadDoctor('#doctor');
  const armImgs = () =>
    document.querySelectorAll('.lp-tile img').forEach(i => {
      i.onerror = () => i.remove();
    });
  armImgs();
  if (S.lookScroll) {
    S.lookScroll = 0;
    $('details.st-more')?.scrollIntoView({ block: 'center' });
  }
  if ($('#stlogo')) {
    const sel2 = byKey(S.sel) || mine[0];
    let pic = null,
      timer = 0,
      seq = 0;
    const msg = (t, bad) => {
      const m = $('#lookmsg');
      m.className = 'st-msg' + (bad ? ' bad' : '');
      m.textContent = t;
    };
    const paint = () => {
      const url = $('#stlogo').value.trim();
      $('#lookprev').innerHTML = lookCard(
        sel2.name,
        $('#stcol').value,
        url ? pic || '' : sel2.logo ? sel2.logo + '?v=' + (S.lv || 0) : '',
      );
      armImgs();
    };
    const check = async () => {
      const url = $('#stlogo').value.trim(),
        n = ++seq;
      pic = null;
      if (!url) {
        paint();
        msg('');
        return;
      }
      if (!/^https:\/\//i.test(url)) {
        paint();
        msg('The link should start with https://', 1);
        return;
      }
      msg('Checking that link…');
      try {
        const r = await api('/api/setup/logo-preview', { url });
        if (n !== seq) return;
        pic = r.ok ? r.dataUrl : null;
        paint();
        msg(
          r.ok
            ? 'This is how it will look. Click Save look to keep it.'
            : "That link doesn't load as a picture. Right-click the logo on their website and choose Copy image address.",
          !r.ok,
        );
      } catch {
        if (n === seq) {
          paint();
          msg("Couldn't check that link.", 1);
        }
      }
    };
    $('#stlogo').oninput = () => {
      clearTimeout(timer);
      pic = null;
      paint();
      timer = setTimeout(check, 600);
    };
    $('#stcol').oninput = paint;
  }
  const upd = () => {
    const el = $('#stprev');
    if (el && $('#stt0'))
      el.textContent =
        '→ ' +
        autoTimes($('#stt0').value || '07:00', +$('#stn').value)
          .map(fmt12)
          .join(', ');
  };
  if ($('#stt0')) {
    upd();
    $('#stt0').oninput = upd;
    $('#stn').onchange = upd;
  }
  document.querySelectorAll('#card [data-act]').forEach(
    b =>
      (b.onclick = async () => {
        const act = b.dataset.act,
          c = byKey(b.dataset.key),
          role = b.dataset.role;
        try {
          if (act === 'selclient') {
            S.sel = b.dataset.key;
            return refresh();
          }
          if (act === 'carjob') {
            S.carPick = { key: c.key, role, jobs: null };
            refresh();
            try {
              const r = await api('/api/setup/carrara-jobs', {});
              S.carPick = { key: c.key, role, jobs: r.jobs };
            } catch (e) {
              S.carPick = { key: c.key, role, jobs: null, msg: e.message };
            }
            return refresh();
          }
          if (act === 'savecar') {
            const id = $('#carsel').value;
            if (!id) {
              alert('Choose the Carrara job first.');
              return;
            }
            const t = $('#carsel').selectedOptions[0].textContent;
            await api('/api/setup/job-carrara', { client: c.name, role, jobId: id, jobTitle: t });
            S.carPick = null;
            return refresh();
          }
          if (act === 'clearcar') {
            await api('/api/setup/job-carrara', { client: c.name, role });
            S.carPick = null;
            return refresh();
          }
          if (act === 'claudesignin') {
            b.disabled = true;
            return signInFlow($('#signmsg'), ok => {
              if (ok) {
                S.claudeOk = true;
                refresh();
              } else b.disabled = false;
            });
          }
          if (act === 'claudecheck') {
            S.claudeChecking = true;
            b.textContent = 'Checking…';
            b.disabled = true;
            const r = await api('/api/setup/check-claude', {});
            S.claudeChecking = false;
            S.claudeOk = !!r.ok;
            return refresh();
          }
          if (act === 'toggleauto') {
            await api('/api/autopull', { enabled: !a.enabled });
            return refresh();
          }
          if (act === 'edittimes') {
            S.editTimes = !S.editTimes;
            return refresh();
          }
          if (act === 'savetimes') {
            await api('/api/autopull', {
              times: autoTimes($('#stt0').value || '07:00', +$('#stn').value),
            });
            S.editTimes = false;
            return refresh();
          }
          if (act === 'togglefetch') {
            await api('/api/autopull', {
              afterCall: { fetch: !ac.fetch, draft: ac.fetch ? false : ac.draft },
            });
            return refresh();
          }
          if (act === 'toggledraft') {
            await api('/api/autopull', {
              afterCall: { draft: !ac.draft, fetch: ac.draft ? ac.fetch : true },
            });
            return refresh();
          }
          if (act === 'connect') {
            b.disabled = true;
            b.textContent = 'Opening…';
            await api('/api/window/' + c.key + '/open', {});
            return refresh();
          }
          if (act === 'atsprompt') {
            S.client = c;
            try {
              await navigator.clipboard.writeText(atsPrompt());
              b.textContent = 'Copied ✓';
            } catch {
              alert(atsPrompt());
            }
            return;
          }
          if (act === 'savebrand') {
            const url = $('#stlogo').value.trim();
            b.disabled = true;
            b.textContent = 'Saving…';
            const r = await api('/api/setup/client-brand', {
              client: c.name,
              color: $('#stcol').value,
              logoUrl: url || undefined,
            });
            S.lookOpen = c.key;
            S.lookScroll = 1;
            S.lv = Date.now();
            S.lookMsg =
              url && r.logoFound === false
                ? {
                    bad: 1,
                    t: "Color saved, but I couldn't download a logo from that link. Try another: right-click the logo on their website and choose Copy image address.",
                  }
                : {
                    t: url
                      ? 'Saved. This logo and color are now used for ' +
                        c.name +
                        ' everywhere in the app.'
                      : 'Saved.',
                  };
            return refresh();
          }
          if (act === 'rmsample') {
            if (
              !confirm(
                'Remove the sample client, job, script and candidates?\n\nAnything you added yourself stays.',
              )
            )
              return;
            await api('/api/setup/clear-sample', {});
            return refresh();
          }
          if (act === 'addclient') {
            S.client = null;
            S.job = null;
            S.i = 2;
            S.edit = true;
            return render();
          }
          if (act === 'rmclient') {
            const info = await api('/api/setup/remove-client', { client: c.name });
            const parts = [
              info.jobs && `${info.jobs} job${info.jobs === 1 ? '' : 's'}`,
              info.scripts && `${info.scripts} script${info.scripts === 1 ? '' : 's'}`,
              info.prompts && `${info.prompts} feedback prompt${info.prompts === 1 ? '' : 's'}`,
            ].filter(Boolean);
            if (
              !confirm(
                `Remove ${c.name}?\n\nThis takes ${parts.length ? parts.join(', ') : 'the client'} out of the app.\n${info.screensKept ? `The ${info.screensKept} screen${info.screensKept === 1 ? '' : 's'} and write-ups you've already saved stay.\n` : ''}A copy of what's removed is kept in your data/removed folder, so nothing is lost for good.\nIt doesn't touch ${c.name}'s Ashby.`,
              )
            )
              return;
            await api('/api/setup/remove-client', { client: c.name, confirm: true });
            S.sel = null;
            return refresh();
          }
          S.client = c;
          if (act === 'addjob') {
            S.job = null;
            S.i = 4;
            return render();
          }
          S.job = { role, slug: '', needs: '', summary: '' };
          if (act === 'script') {
            const sc = scripts.find(x => x.client === c.name && (x.roles || []).includes(role));
            S.script = { text: sc ? sc.text.replace(/^---[\s\S]*?---\s*/, '') : '' };
            S.i = 5;
            return render();
          }
          if (act === 'format') {
            const pr = prompts.find(x => x.client === c.name && (x.roles || []).includes(role));
            const out = pr?.instructions.split(/^## Output\s*$/m)[1] || '';
            S.format = {
              fields: [...out.matchAll(/^## (.+)$/gm)].map(m => m[1]).join('\n'),
              rules: '',
            };
            S.i = 6;
            return render();
          }
        } catch (e) {
          alert(e.message);
          refresh();
        }
      }),
  );
}
if (location.hash === '#manage') showManage();

(async () => {
  if (location.hash === '#manage') return;
  try {
    const st = await api('/api/setup');
    S.sample = st.hasSample;
    S.me = { recruiter: st.recruiter, noteTakerName: st.noteTakerName };
  } catch {}
  render();
})();
