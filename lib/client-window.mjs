import {spawn} from 'node:child_process';
import {homedir} from 'node:os';
import {join} from 'node:path';
import {chromium} from 'playwright-core';
import {existsSync} from 'node:fs';
const winPaths=[process.env.PROGRAMFILES,process.env['PROGRAMFILES(X86)'],process.env.LOCALAPPDATA].filter(Boolean).map(d=>join(d,'Google/Chrome/Application/chrome.exe'));
const CHROME=process.platform==='darwin'?'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome':process.platform==='win32'?(winPaths.find(existsSync)||winPaths[0]||'chrome.exe'):'google-chrome';
const profileRoot=process.platform==='darwin'?join(homedir(),'Library/Application Support/daily-screens/windows'):process.platform==='win32'?join(process.env.LOCALAPPDATA||homedir(),'daily-screens','windows'):join(homedir(),'.config/daily-screens/windows');
export const signedInUrl=(url,client)=>{const u=new URL(url);return u.origin===new URL(client.ashbyUrl).origin&&!/\/(login|signin|sign-in|auth)(\/|$)/i.test(u.pathname);};
export function clientWindow(client,{fetch:request=globalThis.fetch,spawn:launch=spawn,connect=chromium.connectOverCDP.bind(chromium),pause=ms=>new Promise(r=>setTimeout(r,ms))}={}){
 if(!/^[a-z0-9-]+$/.test(client.key)||!Number.isInteger(client.windowPort)||client.windowPort<1024||client.windowPort>65535||client.ashbyUrl!=='https://app.ashbyhq.com')throw new Error('Invalid client window settings.');
 const endpoint=`http://127.0.0.1:${client.windowPort}`;
 const profile=client.windowProfile?client.windowProfile.replace(/^~(?=\/)/,homedir()):join(profileRoot,client.key);
 async function isOpen(){try{const r=await request(endpoint+'/json/version',{signal:AbortSignal.timeout(1500)});return r.ok&&!!(await r.json()).webSocketDebuggerUrl;}catch{return false;}}
 async function open(){if(!await isOpen()){let launchFailed=false;const child=launch(CHROME,[`--user-data-dir=${profile}`,'--profile-directory=Default','--remote-debugging-address=127.0.0.1',`--remote-debugging-port=${client.windowPort}`,'--no-first-run',client.ashbyUrl],{detached:true,stdio:'ignore'});child.once('error',()=>{launchFailed=true;});child.unref();for(let n=0;n<40;n++){if(launchFailed)break;if(await isOpen())return;await pause(250);}throw new Error(`Could not open Robot Chrome for ${client.name}. Check that Chrome is installed.`);}}
 async function attach(){if(!await isOpen())throw new Error(`${client.name}'s Ashby isn't connected yet. Go to Clients & jobs, open ${client.name}, and click Connect Ashby.`);try{const browser=await connect(endpoint,{timeout:5000});const context=browser.contexts()[0];if(!context){await browser.close();throw new Error();}return {browser,context};}catch{throw new Error(`Could not reach Robot Chrome for ${client.name}. Open it and try again.`);}}
 async function status(){
  if(!await isOpen())return {open:false,signedIn:false};
  try{
   const response=await request(endpoint+'/json/list',{signal:AbortSignal.timeout(1500)});
   if(!response.ok)throw new Error('Could not read window pages.');
   const pages=(await response.json()).filter(p=>p.type==='page').filter(p=>{try{return new URL(p.url).origin===new URL(client.ashbyUrl).origin;}catch{return false;}});
   return {open:true,signedIn:pages.length?pages.some(p=>signedInUrl(p.url,client)):null};
  }catch{return {open:true,signedIn:null};}
 }
 /* true once someone has opened Robot Chrome for this client on this computer (its profile folder exists) */
 const hasProfile=()=>existsSync(profile);
 return {open,isOpen,attach,status,hasProfile};
}
