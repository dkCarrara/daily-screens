const $=s=>document.querySelector(s);
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
async function api(path,body){const r=await fetch(path,body===undefined?{}:{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});const j=await r.json().catch(()=>({}));if(!r.ok)throw new Error(j.error||'Something went wrong.');return j;}


const methodPrompt=(c,m)=>`Add a ${m==='mcp'?'Claude Ashby connector (MCP)':'client Ashby API key'} fill method to Daily Screens for my client ${c.name}. Read CLAUDE.md first (the section on fill methods). Keep every safety rule: never submit for me, never fill scores or the overall recommendation, never overwrite a filled field. ${m==='api'?'Ashby\'s API may submit feedback instead of leaving a draft, so only build this if you can leave it for me to review and submit myself, and tell me plainly if you can\'t. ':''}Tell me what ${m==='mcp'?'connector access':'API key'} you need from me and where to paste it, and never ask me to paste a key into chat.`;
const methodCards=c=>`<div class="methods"><div class="mhead">How feedback gets into ${esc(c.name)}'s Ashby</div>
 <div class="method on"><div class="mtop"><b>Robot Chrome (Playwright)</b><span class="mtag good">In use · recommended</span></div>
  <p>A second Chrome window, driven by <b>Playwright</b> (a free browser-automation tool). You sign in with <b>your own login</b>; nothing is needed from the client's admin. It types into the form and <b>never clicks Submit</b>: you read it, then submit it yourself.</p></div>
 <div class="method off"><div class="mtop"><b>Ashby connector (MCP)</b><span class="mtag">Not built</span></div>
  <p>Uses the Ashby connector in your Claude account. That connects to <b>your own</b> Ashby (your company's), usually not the client's, so it rarely fits a client's Ashby.</p><button type="button" class="mp" data-method="mcp">Copy prompt for Claude Code</button></div>
 <div class="method off"><div class="mtop"><b>Client's Ashby API key</b><span class="mtag">Not built</span></div>
  <p>Needs the client's admin to create a key and give it to you. Ashby's API may <b>submit</b> feedback instead of leaving a draft, so it needs care.</p><button type="button" class="mp" data-method="api">Copy prompt for Claude Code</button></div>
</div>`;
const bindMethods=c=>document.querySelectorAll('.mp').forEach(b=>b.onclick=async()=>{const t=methodPrompt(c,b.dataset.method);try{await navigator.clipboard.writeText(t);b.textContent='Copied ✓';}catch{alert(t);}});


const recordPrompt=`Set up Carrara Ashby saving in Daily Screens for me. Read CLAUDE.md first (the Carrara Ashby section). Check whether my Claude account has the Ashby connector for Carrara's Ashby and set the connector name in the app, or have me paste an API key into the Carrara Ashby page myself (never into chat). Then turn the switch on, run Test connection, and do one preview of a save with me so I can see what goes in as a note. Never send anything I haven't confirmed.`;

const autoTimes=(t0,n)=>{const [h,m]=t0.split(':').map(Number);const start=h*60+m,gap=Math.max(60,Math.min(180,Math.floor(540/Math.max(1,n-1))));return Array.from({length:n},(_,k)=>start+k*gap).filter(x=>x<1440).map(x=>`${String(Math.floor(x/60)).padStart(2,'0')}:${String(x%60).padStart(2,'0')}`);};
const fmt12=t=>{const [h,m]=t.split(':').map(Number);return `${((h+11)%12)+1}:${String(m).padStart(2,'0')} ${h<12?'AM':'PM'}`;};
const NOTSTEP=['claudepath'];
const atsPrompt=()=>`Add auto-fill support for ${S.client.ats} to Daily Screens, for my client ${S.client.name}. Read CLAUDE.md (the section on other applicant tracking systems) first. Open a feedback form in the Robot Chrome window, work out how its fields are built, and write an adapter that follows the same safety rules: never click Submit, never fill scores or the overall recommendation, never overwrite a filled field. Test it on a throwaway form, not a real candidate, and show me before you finish.`;
const STEPS=[['welcome','Welcome'],['you','About you'],['client','Client'],['ashby','Connect their Ashby'],['job','Job'],['script','Interview script'],['format','Feedback form questions'],['screen','Your first screen'],['record','Keep your records'],['auto','Auto-check for screens'],['done','All set']];
const S={i:0,me:{},client:null,job:null,script:null,format:null,screen:null,err:'',busy:false,win:null,pollTimer:null,sample:false};

const crumb=()=>{
 const parts=[];
 if(S.client)parts.push(`<span class="chip" style="--c:${esc(S.client.color)}"><i>CLIENT</i>${esc(S.client.name)}</span>`);
 if(S.job)parts.push(`<span class="chip job"><i>JOB</i>${esc(S.job.role)}</span>`);
 return parts.length?`<div class="crumb">${parts.join('<span class="sep">›</span>')}</div>`:'';
};
const where=(kind,name)=>`<div class="where ${kind}"><b>${kind==='client'?'CLIENT PAGE':'JOB PAGE'}</b> You are setting up ${kind==='client'?'the client':'one job'}: <u>${esc(name)}</u>. ${kind==='client'?'Everything here belongs to this client only.':'Its script and feedback questions belong to this job only.'}</div>`;

function nav(){ $('#steps').innerHTML=S.i===-2?'<div class="on"><b>★</b>Let Claude Code do it</div><div><a href="/setup" style="color:inherit">← All options</a></div>':STEPS.map(([k,t],n)=>`<div class="${n===S.i?'on':''} ${n<S.i?'done':''}"><b>${n<S.i?'✓':n+1}</b>${esc(t)}</div>`).join(''); }
const go=n=>{S.i=n;S.err='';clearInterval(S.pollTimer);render();window.scrollTo(0,0);};
const after=n=>S.edit?showManage():go(n);
const val=id=>($('#'+id)?.value||'').trim();
const errBox=()=>`<div class="err" id="err">${esc(S.err)}</div>`;
async function run(fn){if(S.busy)return;S.busy=true;S.err='';document.querySelectorAll('#card button').forEach(b=>b.disabled=true);try{await fn();}catch(e){S.err=e.message;S.busy=false;render();return;}S.busy=false;}

const pages={
 welcome(){return `<h1>Let's set up Daily Screens.</h1>
  <p class="lead">Everything you type stays on this laptop. You'll set it up the way your day works: <b>a client</b>, then <b>a job</b> for that client, then your <b>interview script</b> and the <b>feedback form questions</b> for that job. Pick whichever way feels easier:</p>
  <div class="choice three"><button class="primary" id="mine">Fill in a short form<small>Answer a few questions here. About 5 minutes.</small></button>
   <button id="claude">Tell Claude Code<small>Paste your details into Claude Code and it sets everything up for you.</small></button>
   <button id="sample">Look at the sample first<small>Two made-up candidates to click around.</small></button></div>`;},
 claudepath(){const prompt=`Set up Daily Screens for me, using the app that's running in this folder. Do it for me and don't make me edit any files.

My name: [your name]
My client: [client name]  (website: [their website, if you know it])
The job: [job title, exactly as it appears in Ashby]
My interview script (paste it below, or say "write me a draft"):
[paste your script]

The Ashby feedback form questions, one per line (copy the titles from the form):
[paste them]

Steps: use the app's setup API (see CLAUDE.md) to create the client, the job, the script and the feedback prompt. Find the client's logo and brand color yourself from their public website. If you can't find them, don't ask me: use the neutral default and tell me. Then tell me what you set up and ask me to click Connect Ashby on Clients & jobs so I can sign in to the client's Ashby myself. Don't open Ashby for me and never type a password.`;
  return `<h2>Let Claude Code set it up</h2><p class="lead">This app is just files on your laptop, so Claude Code can fill it in for you. You give it your details in plain words, it creates the client, job, script and feedback questions, and the app updates right away. No form needed.</p>
  <ol class="try"><li><b>Open Claude Code in the Daily Screens folder.</b> <span class="muted">(If you installed with Claude Code, it's the same window.)</span></li><li><b>Copy this and paste it in.</b> Fill in the [brackets].</li><li><b>Come back and refresh this page.</b> Your client and jobs will be under <b>Clients &amp; jobs</b>.</li></ol>
  <textarea id="cp" readonly style="min-height:300px">${esc(prompt)}</textarea>
  <div class="actions"><button id="back">Back</button><button class="primary" id="copyp">Copy this prompt</button><button class="grow" id="gomanage">Open Clients &amp; jobs</button></div>
  <div class="help ok"><b>Either way works, and you can mix them.</b> Start with the form, then ask Claude Code later: "add another job for [client]" or "change my script". It's your app, so it can change it however you like.</div>`;},
 you(){return `<h2>About you</h2><p class="lead">Two quick things so the write-ups sound like you.</p>
  <label>Your name <small>used as the author of write-ups</small></label><input type="text" id="rec" value="${esc(S.me.recruiter||'')}" placeholder="e.g. Jordan Lee">
  <label>Where do your call transcripts come from?</label><select id="nt"><option ${S.me.noteTakerName==='Granola'||!S.me.noteTakerName?'selected':''}>Granola</option><option ${S.me.noteTakerName==='I paste them in'?'selected':''}>I paste them in</option></select>
  <div class="help">Granola, or any note-taker, works. If you pick "I paste them in", you paste the transcript after the call. That always works.</div>${errBox()}
  <div class="actions"><button id="back">Back</button><button class="primary grow" id="next">Next: add your client</button></div>`;},
 client(){return `${S.client?crumb():''}<h2>Client page</h2><p class="lead">Add the company you're recruiting for. Each client gets its own color, its own jobs and its own Ashby sign-in, so you can always tell them apart.</p>
  <label>Client name</label><input type="text" id="cn" value="${esc(S.client?.name||'')}" placeholder="e.g. Acme">
  <label>Which applicant tracking system (ATS) do they use?</label><select id="cats"><option value="ashby">Ashby</option><option value="greenhouse">Greenhouse</option><option value="lever">Lever</option><option value="workday">Workday</option><option value="other">Something else</option></select>
  <div class="help">Auto-fill is built for <b>Ashby</b>. The flipbook and write-up work with <b>any</b> ATS. For another one, Claude Code can add auto-fill later, and we'll give you the exact prompt.</div>
  <label>Client color <small>the app turns this color whenever you're working on this client</small></label><div class="row"><input type="color" id="cc" value="${esc(S.client?.color||'#2563EB')}"></div>
  <label>Logo image link <small>optional. Right-click their logo on their website and copy the image address. Skip it and the app shows the first letter.</small></label><input type="text" id="cl" placeholder="https://…">
  <div class="help">Don't want to hunt for the logo and color? Use <b>Tell Claude Code</b> on the first screen. It finds them for you, and falls back to a neutral blue if it can't.</div>
  ${errBox()}<div class="actions"><button id="back">Back</button><button class="primary grow" id="next">${S.client?'Next':'Create this client'}</button></div>`;},
 ashby(){const w=S.win||{};
  if(S.client.ats&&S.client.ats!=='ashby')return `${crumb()}${where('client',S.client.name)}<h2>${esc(S.client.name)} uses ${esc(S.client.ats)}</h2><p class="lead">Auto-fill is built for <b>Ashby</b>, so it won't fill ${esc(S.client.ats)} forms yet. Everything else works now: your flipbook, the draft write-up, and copying the write-up in by hand.</p><div class="help"><b>Want auto-fill for ${esc(S.client.ats)}?</b> That takes <b>Claude Code</b>: it looks at the form and adds support to this app. It's a small job. Here's what to say:</div><textarea id="atsp" readonly style="min-height:130px">${esc(atsPrompt())}</textarea><div class="actions"><button id="back">Back</button><button id="copyats">Copy this prompt</button><button class="primary grow" id="next">Next: add a job</button></div>`;
  return `${crumb()}${where('client',S.client.name)}<h2>Connect ${esc(S.client.name)}'s Ashby</h2>
  <p class="lead">Here are the ways feedback can get into their Ashby, and which one this app uses.</p>${methodCards(S.client)}<h3 style="margin:22px 0 6px">Set up Robot Chrome (Playwright)</h3><ol class="try"><li><b>Open Robot Chrome.</b> <button id="open" ${S.busy?'disabled':''}>Open Robot Chrome</button></li>
  <li><b>In that window, sign in to ${esc(S.client.name)}'s Ashby</b> with the login they gave you.</li>
  <li><b>Come back here.</b> It checks for you: <span class="status ${w.signedIn?'good':''}" id="win">${w.signedIn?'✓ Signed in to Ashby':w.open?'Window open, waiting for you to sign in…':'Robot Chrome not open yet'}</span></li></ol>
  <div class="help">This needs <b>Google Chrome</b> installed. If you don't have this client's Ashby login yet, skip it for now. You can do it later from the top of the app.</div>${errBox()}
  <div class="actions"><button id="back">Back</button><button id="skipwin">Skip for now</button><button class="primary grow" id="next">${w.signedIn?'Next: add a job':'Next'}</button></div>`;},
 job(){return `${crumb()}${where('client',S.client.name)}<h2>Add a job for ${esc(S.client.name)}</h2><p class="lead">One job per role you screen for. You'll get a separate script and feedback format for each job.</p>
  <label>Job title <small>exactly as it appears in Ashby</small></label><input type="text" id="jt" value="${esc(S.job?.role||'')}" placeholder="e.g. Software Engineer">
  <label>What are they looking for? <small>one per line, optional</small></label><textarea id="jn" style="min-height:100px" placeholder="Finds root causes before proposing fixes&#10;Has owned a product end to end">${esc(S.job?.needs||'')}</textarea>
  <label>One-line summary <small>optional</small></label><input type="text" id="js" value="${esc(S.job?.summary||'')}">
  ${errBox()}<div class="actions"><button id="back">Back</button><button class="primary grow" id="next">Create this job</button></div>`;},
 script(){return `${crumb()}${where('job',S.job.role)}<h2>Your interview script</h2><p class="lead">Paste the questions you ask on the call. Section headings (lines starting with <b>##</b>) become the checklist in your flipbook. Use [name], [company] and [city] where you'd say them: the app fills them in for each candidate.</p>
  <textarea id="st" placeholder="## Open&#10;&quot;Hi [name], thanks for making the time.&quot;&#10;&#10;## Question 1&#10;&quot;Tell me about…&quot;">${esc(S.script?.text||'')}</textarea>
  <div class="help">No script yet? Skip this. You can paste one later from the Clients &amp; jobs page. Or ask Claude Code: "write me a phone-screen script for ${esc(S.job.role)}".</div>${errBox()}
  <div class="actions"><button id="back">Back</button><button id="skipst">Skip for now</button><button class="primary grow" id="next">Save script</button></div>`;},
 format(){return `${crumb()}${where('job',S.job.role)}<h2>Feedback form questions</h2><p class="lead">After a call, the app drafts your write-up as <b>one answer per question on ${esc(S.client.name)}'s Ashby feedback form</b>. Tell it what those questions are, in order.</p>
  <div class="help"><b>Every client's form is different</b>, and so is every job's. So each job keeps its own list. The easy way: in the <b>Robot Chrome</b> window, open this job's feedback form in ${esc(S.client.name)}'s Ashby (click <b>Add Feedback</b> or <b>Edit</b>), then click the button. The app reads the question titles. It doesn't type anything or submit.<div style="margin-top:10px"><button type="button" id="readform">Read the questions from Ashby</button> <span id="rfmsg" class="muted"></span></div></div>
  <label>The question titles from the Ashby form <small>one per line. Or paste them yourself.</small></label>
  <textarea id="ft" placeholder="Feedback / Raw Notes&#10;Recruiter Feedback&#10;Compensation Expectations&#10;Candidate Location">${esc(S.format?.fields||'')}</textarea>
  <label>Any rules of your own? <small>optional, in plain words</small></label><textarea id="fr" style="min-height:80px" placeholder="e.g. Always quote the candidate's comp number exactly.">${esc(S.format?.rules||'')}</textarea>
  <div class="help">Open any feedback form for this client in Ashby and copy the question titles. Never paste a candidate's name or notes here. These are just the form's labels.</div>${errBox()}
  <div class="actions"><button id="back">Back</button><button id="skipft">Skip for now</button><button class="primary grow" id="next">Save</button></div>`;},
 screen(){return `${crumb()}${where('job',S.job.role)}<h2>Add your first screen</h2><p class="lead">Add one candidate by hand to see your flipbook with your own script. (Later, "Fetch my day" can pull them from your calendar if you've connected it in Claude.)</p>
  <div class="row"><div style="flex:1"><label>Candidate name</label><input type="text" id="an"></div><div style="flex:1"><label>Call time <small>optional</small></label><input type="text" id="at" placeholder="10:00 AM"></div></div>
  <div class="row"><div style="flex:1"><label>Current company</label><input type="text" id="ac"></div><div style="flex:1"><label>City</label><input type="text" id="ay"></div></div>
  <label>Résumé <small>paste the text</small></label><textarea id="ar"></textarea>${errBox()}
  <div class="actions"><button id="back">Back</button><button id="skipsc">Skip for now</button><button class="primary grow" id="next">Add this screen</button></div>`;},
 record(){return `${crumb()}<h2>Keep your records in Carrara Ashby</h2><span class="mtag good" style="margin-left:0">Strongly recommended</span>
  <p class="lead" style="margin-top:12px">Your write-ups would otherwise live only on this laptop. Carrara Ashby gives the team a record that outlasts any laptop, and anyone can find it later.</p>
  <ul class="check"><li>Each write-up is saved as a <b>note</b> on the candidate in Carrara's Ashby. It is <b>not</b> a custom feedback form. That's how client forms work, and it's separate.</li><li>You <b>preview and confirm</b> every save. Nothing is sent automatically.</li><li><b>Candidates are added automatically</b> when you pull Today (or add a screen), with their LinkedIn, email and a résumé note. The <b>write-up</b> goes in after the call, once you confirm.</li></ul>
  <div class="help"><b>What you need:</b> access to Carrara's Ashby, either through your Claude account's Ashby connector or an API key from a Carrara admin. Claude Code can walk you through it. You click Allow or paste the key yourself.</div>
  <textarea id="recp" readonly style="min-height:110px">${esc(recordPrompt)}</textarea>
  <div class="actions"><button id="back">Back</button><button id="copyrec">Copy this prompt</button><a class="button-link" href="/#tab=carrara" id="openrec">Open the Carrara Ashby page</a><button class="grow" id="next">I'll do it later</button></div>
  <p class="muted" style="margin-top:10px">If you skip it now, the app keeps reminding you at the top of the page until it's on.</p>`;},
 auto(){const a=S.auto||{time:'07:00',n:4};
  return `${crumb()}<h2>When should it check for your screens?</h2><p class="lead">Daily Screens can read your clients' Ashby <b>by itself</b>, a few times a day, so your screens and résumés are ready before you ask. Pick when the first check should happen each morning.</p>
  <div class="row"><div style="flex:1"><label>First check each morning</label><input type="time" id="at0" value="${esc(a.time)}"></div><div style="flex:1"><label>Checks per day</label><select id="an0">${[2,3,4,5].map(n=>`<option ${a.n===n?'selected':''} value="${n}">${n}</option>`).join('')}</select></div></div>
  <div class="help" id="autoprev"></div>
  <ul class="check"><li>Each check lands a <b>random 0 to 10 minutes after</b> the set time, different every day, so it never hits at the same second.</li><li>It reads at most one list page per client, plus each new candidate once. That's less than you'd click by hand.</li><li>Weekdays only. It needs the app running and your laptop awake. If the laptop was asleep, it checks when it wakes.</li><li>It opens the Robot Chrome window itself if it's closed. If a sign-in has expired, it tells you.</li></ul>
  <label><input type="checkbox" id="aon" ${a.off?'':'checked'}> Check for my screens automatically</label>
  <h3 style="margin:22px 0 4px">After each call</h3><p class="muted" style="margin:0 0 8px">About 10 minutes after a call ends, Daily Screens can have your feedback waiting. Nothing is sent anywhere. You review it first. It uses a little of your Claude plan for each screen.</p>
  <label><input type="checkbox" id="af" ${a.nofetch?'':'checked'}> Fetch my transcript from ${esc(S.me.noteTakerName&&S.me.noteTakerName!=='I paste them in'?S.me.noteTakerName:'my note-taker')}</label>
  <label><input type="checkbox" id="ad" ${a.nodraft?'':'checked'}> Draft my feedback for me to review</label>${errBox()}
  <div class="actions"><button id="back">Back</button><button class="primary grow" id="next">Save</button></div>`;},
 done(){return `${crumb()}<h1>You're set up.</h1><p class="lead">Here's what's on this laptop now:</p>
  <ul class="check"><li>You: ${esc(S.me.recruiter||'—')}</li>${S.client?`<li>Client: ${esc(S.client.name)}</li>`:''}${S.job?`<li>Job: ${esc(S.job.role)}</li>`:''}${S.script?'<li>Interview script</li>':''}${S.format?'<li>Feedback form questions</li>':''}${S.screen?'<li>First screen: '+esc(S.screen)+'</li>':''}</ul>
  <div class="help ok"><b>Each day:</b> open Daily Screens, click a screen, read the flipbook, take the call. After it, open <b>Write up</b>. Fill in Ashby with one click, review it, and submit it yourself.</div>
  <div class="help"><b>Optional, for later:</b> pull transcripts straight from your note-taker. Tell Claude Code: <i>"Connect my note-taker so transcripts fetch automatically. Follow CLAUDE.md."</i> It walks you through it. You'll click Allow on your own account. Pasting a transcript always works too.</div>
  <label style="margin-top:20px"><input type="checkbox" id="clr" checked> Remove the sample candidates and sample client so I only see mine</label>${errBox()}
  <div class="actions"><button id="addmore">Add another job or client</button><button class="primary grow" id="finish">Open my day</button></div>`;}
};

function bind(){
 const b=(id,fn)=>$('#'+id)?.addEventListener('click',fn);
 b('back',()=>S.i===-2?go(0):S.edit?showManage():go(Math.max(0,S.i-1)));
 b('mine',()=>go(1));
 b('claude',()=>{S.i=-2;render();});
 b('copyp',async()=>{const t=$('#cp');try{await navigator.clipboard.writeText(t.value);$('#copyp').textContent='Copied ✓';}catch{t.select();$('#copyp').textContent='Press Cmd/Ctrl+C';}});
 b('gomanage',()=>{location.hash='#manage';showManage();});
 b('sample',async()=>{await api('/api/setup/finish',{});location.href='/';});
 const next=(fn)=>b('next',()=>run(async()=>{await fn();}));
 const step=S.i===-2?'claudepath':STEPS[S.i][0];
 if(step==='you')next(async()=>{const recruiter=val('rec'),noteTakerName=val('nt');await api('/api/setup/me',{recruiter,noteTakerName});S.me={recruiter,noteTakerName};go(2);});
 if(step==='client')next(async()=>{if(S.client&&val('cn')===S.client.name){go(3);return;}S.client=await api('/api/setup/client',{name:val('cn'),color:val('cc'),logoUrl:val('cl'),ats:val('cats')});S.job=null;S.script=null;S.format=null;S.edit?showManage():go(3);});
 if(step==='ashby'&&S.client.ats&&S.client.ats!=='ashby'){b('copyats',async()=>{const t=$('#atsp');try{await navigator.clipboard.writeText(t.value);$('#copyats').textContent='Copied ✓';}catch{t.select();}});next(async()=>go(4));}
 else if(step==='ashby'){
  b('open',()=>run(async()=>{S.win=await api(`/api/window/${S.client.key}/open`,{});S.busy=false;render();poll();}));
  bindMethods(S.client);
  b('skipwin',()=>after(4));next(async()=>after(4));
  if(S.win?.open&&!S.win.signedIn)poll();
 }
 if(step==='job')next(async()=>{const r=await api('/api/setup/job',{client:S.client.name,title:val('jt'),needs:val('jn'),summary:val('js')});S.job={role:r.role,slug:r.slug,needs:val('jn'),summary:val('js')};S.script=null;S.format=null;after(5);});
 if(step==='script'){b('skipst',()=>after(6));next(async()=>{await api('/api/setup/script',{client:S.client.name,role:S.job.role,text:val('st')});S.script={text:val('st')};after(6);});}
 if(step==='format'){b('readform',async()=>{const btn=$('#readform'),msg=$('#rfmsg');btn.disabled=true;msg.textContent='Reading…';try{const r=await api('/api/setup/read-form',{client:S.client.name});$('#ft').value=r.titles.join('\n');msg.textContent='Found '+r.count+' questions. Check them below.';}catch(e){msg.textContent=e.message;}btn.disabled=false;});b('skipft',()=>after(7));next(async()=>{await api('/api/setup/prompt',{client:S.client.name,role:S.job.role,fields:val('ft'),rules:val('fr')});S.format={fields:val('ft'),rules:val('fr')};after(7);});}
 if(step==='screen'){b('skipsc',()=>after(8));next(async()=>{await api('/api/setup/candidate',{client:S.client.name,role:S.job.role,name:val('an'),time:val('at'),company:val('ac'),city:val('ay'),resume:val('ar')});S.screen=val('an');after(8);});}
 if(step==='record'){b('copyrec',async()=>{const t=$('#recp');try{await navigator.clipboard.writeText(t.value);$('#copyrec').textContent='Copied ✓';}catch{t.select();}}); next(async()=>go(9));}
 if(step==='auto'){const upd=()=>{const t=autoTimes($('#at0').value||'07:00',+$('#an0').value);$('#autoprev').innerHTML='Checks at about <b>'+t.map(fmt12).join(', ')+'</b>.';};upd();$('#at0').oninput=upd;$('#an0').onchange=upd;
   next(async()=>{const t0=$('#at0').value||'07:00',n=+$('#an0').value,on=$('#aon').checked;const fetchOn=$('#af').checked,draftOn=$('#ad').checked&&fetchOn;await api('/api/autopull',{enabled:on,times:autoTimes(t0,n),weekdaysOnly:true,afterCall:{fetch:fetchOn,draft:draftOn}});S.auto={time:t0,n,off:!on,nofetch:!fetchOn,nodraft:!draftOn};go(10);});}
 if(step==='done'){
  b('addmore',()=>{S.client=S.client;go(2);});
  b('finish',()=>run(async()=>{if($('#clr')?.checked)await api('/api/setup/clear-sample',{});await api('/api/setup/finish',{});location.href='/';}));
 }
}
function poll(){clearInterval(S.pollTimer);S.pollTimer=setInterval(async()=>{try{S.win=await api(`/api/window/${S.client.key}`);const el=$('#win');if(el){el.textContent=S.win.signedIn?'✓ Signed in to Ashby':S.win.open?'Window open, waiting for you to sign in…':'Robot Chrome not open yet';el.classList.toggle('good',!!S.win.signedIn);}if(S.win.signedIn){clearInterval(S.pollTimer);$('#next').textContent='Next: add a job';}}catch{}},2500);}
function render(){nav();$('#card').innerHTML=`<div class="card">${S.i===-2?pages.claudepath():pages[STEPS[S.i][0]]()}</div>`;bind();$('#skip').hidden=S.i===0||S.i===-2;}

/* ───────── Clients & jobs (settings) ───────── */
async function showManage(){
 S.edit=true;clearInterval(S.pollTimer);S.i=-1;$('#steps').innerHTML='<div class="on"><b>⚙</b>Clients &amp; jobs</div><div><a href="/" style="color:inherit">← Back to my day</a></div><div><a href="/setup" style="color:inherit">★ Run the setup wizard</a></div><div id="ver" class="muted" style="font-size:13px"></div>';
 api('/api/setup').then(st=>{const v=$('#ver');if(v)v.textContent='Daily Screens v'+st.version;}).catch(()=>{});
 $('#skip').hidden=false;
 $('#card').innerHTML='<div class="card"><p class="lead">Loading…</p></div>';
 const [clients,{jobs},{scripts},{prompts}]=await Promise.all([api('/api/clients'),api('/api/jobs'),api('/api/scripts'),api('/api/prompts')]);
 const mine=clients.filter(c=>!c.sample&&c.key!=='carrara'),sample=clients.filter(c=>c.sample);
 const wins={};await Promise.all(mine.map(async c=>{try{wins[c.key]=await api('/api/window/'+c.key);}catch{wins[c.key]={open:false,signedIn:false};}}));
 const card=c=>{const w=wins[c.key]||{};const js=jobs.filter(j=>j.client===c.name);
  return `<section class="clientcard" style="--c:${esc(c.color)}"><div class="chead"><span class="chip" style="--c:${esc(c.color)}"><i>CLIENT PAGE</i>${esc(c.name)}</span><span class="muted">Settings for ${esc(c.name)} only</span></div>
   ${c.ats&&c.ats!=='ashby'?`<div class="srow"><div><b>Auto-fill</b><div class="muted">Built for Ashby. ${esc(c.name)} uses ${esc(c.ats)}, so ask Claude Code to add it. Your flipbook and write-ups already work.</div></div><span class="status">Not built yet</span><button data-act="atsprompt" data-key="${esc(c.key)}">Copy prompt for Claude Code</button></div>`:`${methodCards(c)}<div class="srow"><div><b>Robot Chrome connection</b><div class="muted">Sign in to ${esc(c.name)}'s Ashby once, in the Robot Chrome window.</div></div><span class="status ${w.signedIn?'good':''}">${w.signedIn?'✓ Connected':w.open?'Sign in to Ashby in the window':'Not connected'}</span>
    <button data-act="connect" data-key="${esc(c.key)}">${w.signedIn?'Reopen':'Connect Ashby'}</button></div>`}
   <div class="jobs">${js.length?js.map(j=>{const role=j.roles?.[0]||j.title;const sc=scripts.find(x=>x.client===c.name&&(x.roles||[]).includes(role));const pr=prompts.find(x=>x.client===c.name&&(x.roles||[]).includes(role));
     return `<div class="jobrow"><span class="chip job"><i>JOB PAGE</i>${esc(role)}</span>
      <div class="srow"><div><b>Interview script</b></div><span class="status ${sc?'good':''}">${sc?'✓ Saved':'Missing'}</span><button data-act="script" data-key="${esc(c.key)}" data-role="${esc(role)}">${sc?'Edit':'Add'}</button></div>
      <div class="srow"><div><b>Feedback form questions</b></div><span class="status ${pr?'good':''}">${pr?'✓ Saved':'Missing'}</span><button data-act="format" data-key="${esc(c.key)}" data-role="${esc(role)}">${pr?'Edit':'Add'}</button></div></div>`;}).join(''):'<p class="muted">No jobs yet.</p>'}
    <button class="primary" data-act="addjob" data-key="${esc(c.key)}">+ Add a job for ${esc(c.name)}</button></div>
   <div class="rmrow"><button type="button" class="linkbtn" data-act="rmclient" data-key="${esc(c.key)}">Remove ${esc(c.name)}…</button></div></section>`;};
 $('#card').innerHTML=`<div class="card"><h2>Clients &amp; jobs</h2><p class="lead">Each client has its own page, and each job lives under its client. Pick the one you want to change.</p>
  ${mine.map(card).join('')||'<p class="muted">No clients yet.</p>'}${sample.length?`<div class="clientcard" style="--c:#c9a24a"><div class="chead"><span class="chip" style="--c:#8a6d1f"><i>SAMPLE</i>${sample.map(s=>esc(s.name)).join(', ')}</span><span class="muted">Made-up data so you can look around</span></div><div class="srow"><div><b>Done looking around?</b><div class="muted">Removes the sample client, job, script and candidates. Anything you added stays.</div></div><button id="rmsample">Remove sample data</button></div></div>`:''}
  <div class="actions"><button class="primary" id="addclient">+ Add a client</button></div></div>`;
 const byKey=k=>mine.find(c=>c.key===k);
 document.querySelectorAll('.clientcard').forEach((el,i)=>{const c=mine[i];if(c&&el.querySelector('.mp')){el.querySelectorAll('.mp').forEach(b=>b.onclick=async()=>{const t=methodPrompt(c,b.dataset.method);try{await navigator.clipboard.writeText(t);b.textContent='Copied ✓';}catch{alert(t);}});}});
 const rm=$('#rmsample');if(rm)rm.onclick=async()=>{if(!confirm('Remove the sample client, job, script and candidates?\n\nAnything you added yourself stays.'))return;await api('/api/setup/clear-sample',{});showManage();};
 $('#addclient').onclick=()=>{S.client=null;S.job=null;S.i=2;S.edit=true;render();};
 document.querySelectorAll('[data-act]').forEach(b=>b.onclick=async()=>{
  const c=byKey(b.dataset.key),act=b.dataset.act,role=b.dataset.role;S.client=c;
  if(act==='methodprompt')return;
  if(act==='rmclient'){
   const info=await api('/api/setup/remove-client',{client:c.name});
   const parts=[info.jobs&&`${info.jobs} job${info.jobs===1?'':'s'}`,info.scripts&&`${info.scripts} script${info.scripts===1?'':'s'}`,info.prompts&&`${info.prompts} feedback prompt${info.prompts===1?'':'s'}`].filter(Boolean);
   const msg=`Remove ${c.name}?\n\nThis takes ${parts.length?parts.join(', '):'the client'} out of the app.\n${info.screensKept?`The ${info.screensKept} screen${info.screensKept===1?'':'s'} and write-ups you've already saved stay.\n`:''}A copy of what's removed is kept in your data/removed folder, so nothing is lost for good.\nIt doesn't touch ${c.name}'s Ashby.`;
   if(!confirm(msg))return;
   await api('/api/setup/remove-client',{client:c.name,confirm:true});showManage();return;}
  if(act==='atsprompt'){try{await navigator.clipboard.writeText(atsPrompt());b.textContent='Copied ✓';}catch{alert(atsPrompt());}return;}
  if(act==='connect'){b.disabled=true;b.textContent='Opening…';try{await api('/api/window/'+c.key+'/open',{});}catch(e){alert(e.message);}S.win=null;showManage();return;}
  if(act==='addjob'){S.job=null;S.i=4;render();return;}
  S.job={role,slug:'',needs:'',summary:''};
  if(act==='script'){const sc=scripts.find(x=>x.client===c.name&&(x.roles||[]).includes(role));S.script={text:sc?sc.text.replace(/^---[\s\S]*?---\s*/,''):''};S.i=5;render();return;}
  if(act==='format'){const pr=prompts.find(x=>x.client===c.name&&(x.roles||[]).includes(role));const out=pr?.instructions.split(/^## Output\s*$/m)[1]||'';S.format={fields:[...out.matchAll(/^## (.+)$/gm)].map(m=>m[1]).join('\n'),rules:''};S.i=6;render();return;}
 });
}
if(location.hash==='#manage')showManage();

(async()=>{if(location.hash==='#manage')return;try{const st=await api('/api/setup');S.sample=st.hasSample;S.me={recruiter:st.recruiter,noteTakerName:st.noteTakerName};}catch{}render();})();
