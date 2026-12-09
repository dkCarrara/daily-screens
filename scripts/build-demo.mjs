/* Builds demo-site/: the real pages, plus a small in-browser fake of the local server, filled with the sample data.
   Nothing is saved or sent anywhere. Deploy the demo-site folder to any static host (Vercel, GitHub Pages, ...). */
import {readFile,writeFile,readdir,mkdir,rm,cp} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {scriptFields} from '../lib/assignments.mjs';
import {HOUSE_RULES} from '../lib/writeup.mjs';
const R=new URL('../',import.meta.url),SAMPLE=new URL('../sample-data/',import.meta.url),OUT=new URL('../demo-site/',import.meta.url);
const j=async p=>JSON.parse(await readFile(new URL(p,SAMPLE),'utf8'));
const t=async p=>readFile(new URL(p,SAMPLE),'utf8').catch(()=>'');
const list=async d=>(await readdir(new URL(d,SAMPLE))).filter(f=>!f.startsWith('.'));

const clients=await j('clients.json');
const jobs=await Promise.all((await list('jobs/')).map(f=>j('jobs/'+f)));
const prompts=await Promise.all((await list('prompts/')).map(f=>j('prompts/'+f)));
const scripts=await Promise.all((await list('scripts/')).map(async f=>{const text=await t('scripts/'+f);return {...scriptFields(text),slug:f.replace(/\.md$/,''),text};}));
const seeds=await j('candidates.json');
const candidates=await Promise.all(seeds.map(async c=>{
 const transcript=await t(`demo/${c.id}.transcript.txt`),writeup=await t(`demo/${c.id}.writeup.md`);
 const job=jobs.find(x=>x.client===c.client&&(x.roles||[]).includes(c.role));
 const {fictional,...rest}=c; // the demo lets Fill "work", so drop the sample-only lock
 return {...rest,sampleCandidate:true,briefingUrl:'https://app.ashbyhq.com/interview-briefings/demo',status:writeup?'Drafted':'Scheduled',transcript,writeup,transcriptSource:transcript?'Granola':'',checklist:{},jobSlug:job?.slug};
}));
const date=new Intl.DateTimeFormat('en-CA',{timeZone:'America/New_York'}).format(new Date());
candidates.forEach(c=>{c.screenDate=date;});
const data={date,clients,jobs,prompts,scripts,candidates,houseRules:HOUSE_RULES};

await rm(OUT,{recursive:true,force:true});await mkdir(OUT,{recursive:true});
await cp(new URL('public/',R),OUT,{recursive:true});
await writeFile(new URL('demo-data.json',OUT),JSON.stringify(data));
await cp(new URL('scripts/demo-api.js',R),new URL('demo-api.js',OUT));
const inject='<script src="/demo-api.js"></script>';
for(const f of ['index.html','setup.html']){
 let h=await readFile(new URL(f,OUT),'utf8');
 h=h.replace('<head>','<head>'+inject).replace(/<title>[^<]*<\/title>/,'<title>Daily Screens · Demo</title>');
 await writeFile(new URL(f,OUT),h);
}
await writeFile(new URL('robots.txt',OUT),'User-agent: *\nDisallow: /\n');
console.log('demo-site built:',fileURLToPath(OUT),`(${candidates.length} candidates, ${clients.length} clients)`);
