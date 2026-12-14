import test from 'node:test';import assert from 'node:assert/strict';
import {parseMcpList,connectorPrefix} from '../lib/claude.mjs';
test('connector prefix matches Claude Code naming',()=>{
 assert.equal(connectorPrefix('claude.ai Ashby (Official)'),'mcp__claude_ai_Ashby_Official');
 assert.equal(connectorPrefix('claude.ai Granola'),'mcp__claude_ai_Granola');});
test('parses claude mcp list, connected vs needs authentication',()=>{
 const l=parseMcpList(`Checking MCP server health…\nclaude.ai Ashby (Official): https://mcp.ashbyhq.com/mcp/v1 - ✔ Connected\nclaude.ai ashby: https://x.example/mcp - ! Needs authentication\nclaude.ai Granola: https://mcp.granola.ai/mcp - ✔ Connected\nplugin:talent:ashby: https://x (HTTP) - ! Needs authentication`);
 assert.deepEqual(l.map(x=>[x.name,x.connected,x.needsAuth]),[['claude.ai Ashby (Official)',true,false],['claude.ai ashby',false,true],['claude.ai Granola',true,false]]);});
