import {spawn} from 'node:child_process';
import {mkdtemp, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
export async function runClaude({prompt, model='sonnet', allowedTools, captureToolResults=false, timeoutMs=600000}) {
 if (!['sonnet','opus','haiku'].includes(model)) throw new Error('Choose Sonnet, Opus or Haiku.');
 if (allowedTools && !/^mcp__[A-Za-z0-9_]*$/.test(allowedTools)) throw new Error('Use a valid MCP tool prefix.');
 const cwd = await mkdtemp(join(tmpdir(),'daily-screens-'));
 const args=['-p','--output-format',captureToolResults?'stream-json':'text','--model',model,'--no-session-persistence'];
 if (captureToolResults) args.push('--verbose');
 if (allowedTools) args.push('--tools','', '--allowedTools',allowedTools);
 else args.push('--tools','','--strict-mcp-config','--mcp-config','{"mcpServers":{}}');
 const env={...process.env}; delete env.CLAUDECODE;
 if (!allowedTools) env.ENABLE_CLAUDEAI_MCP_SERVERS='false';
 try {
  return await new Promise((resolve,reject)=>{
   const child=spawn('claude',args,{cwd,env,stdio:['pipe','pipe','pipe']});
   let out='',buffer='',size=0; const results=[], uses=new Map(); let settled=false;
   const finish=(error,value)=>{if(settled)return;settled=true;clearTimeout(timer);error?reject(error):resolve(value);};
   const timer=setTimeout(()=>{child.kill('SIGTERM');setTimeout(()=>child.kill('SIGKILL'),2000).unref();finish(new Error('Claude timed out. Try again.'));},timeoutMs);
   const event=line=>{let ev;try{ev=JSON.parse(line);}catch{return;}
    for(const b of ev.message?.content??[]) {
     if(b.type==='tool_use') uses.set(b.id,b.name);
     if(b.type==='tool_result') results.push({name:uses.get(b.tool_use_id)||'',isError:!!b.is_error,text:Array.isArray(b.content)?b.content.map(c=>c.text??'').join('\n'):String(b.content??'')});
    }
    if(ev.type==='result'&&ev.is_error) finish(new Error('Claude could not complete the request. Check your CLI sign-in and connectors.'));
   };
   child.stdout.on('data',d=>{size+=d.length;if(size>20000000){child.kill();finish(new Error('Claude returned too much data.'));return;}
    if(!captureToolResults){out+=d;return;} buffer+=d;let i;while((i=buffer.indexOf('\n'))>=0){event(buffer.slice(0,i));buffer=buffer.slice(i+1);}
   });
   // Never echo CLI stderr: connectors can include credentials or candidate data in errors.
   child.stderr.resume(); child.stdin.on('error',()=>{});
   child.on('error',()=>finish(new Error('Could not start Claude. Install and sign in to the Claude Code CLI.')));
   child.on('close',code=>{if(buffer)event(buffer);if(code!==0)return finish(new Error('Claude failed. Check your CLI sign-in and connectors.'));if(captureToolResults)return finish(null,results);out=out.trim();finish(out?null:new Error('Claude returned nothing.'),out);});
   child.stdin.end(prompt);
  });
 } finally {await rm(cwd,{recursive:true,force:true});}
}
