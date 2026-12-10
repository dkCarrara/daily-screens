import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,chmodSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,delimiter} from 'node:path';
const fakeClaude=(script)=>{const dir=mkdtempSync(join(tmpdir(),'ds-claude-'));const f=join(dir,'claude');writeFileSync(f,'#!/bin/sh\ncat >/dev/null\n'+script);chmodSync(f,0o755);return dir;};
async function withFake(script,fn){const dir=fakeClaude(script),old=process.env.PATH;process.env.PATH=dir+delimiter+old;try{return await fn((await import('../lib/claude.mjs?t='+Math.random())));}finally{process.env.PATH=old;rmSync(dir,{recursive:true,force:true});}}
test('"Not logged in" becomes a plain sign-in message, with steps, and never echoes the CLI text',async()=>{
 await withFake('echo "Not logged in · Please run /login: secret-connector-detail"; exit 1',async m=>{
  await assert.rejects(m.runClaude({prompt:'hi',model:'haiku'}),e=>{assert.equal(e.code,'claude-auth');assert.match(e.message,/type claude.*\/login/);assert.ok(!/secret-connector-detail/.test(e.message));return true;});});});
test('an expired OAuth session is recognised too (printed on stderr)',async()=>{
 await withFake('echo "Failed to authenticate: OAuth session expired and could not be refreshed" 1>&2; exit 1',async m=>{
  await assert.rejects(m.runClaude({prompt:'hi',model:'haiku'}),e=>e.code==='claude-auth');});});
test('other failures stay generic and do not claim a sign-in problem',async()=>{
 await withFake('echo "something unrelated broke" 1>&2; exit 2',async m=>{
  await assert.rejects(m.runClaude({prompt:'hi',model:'haiku'}),e=>{assert.notEqual(e.code,'claude-auth');assert.match(e.message,/Claude failed/);return true;});});});
test('a working claude returns its text',async()=>{
 await withFake('echo ok',async m=>{assert.equal(await m.runClaude({prompt:'hi',model:'haiku'}),'ok');});});
