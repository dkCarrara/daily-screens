// Talking to the Claude Code CLI: running a prompt, its sign-in, and the claude.ai connectors it
// can use. Raw CLI text is never passed on: it can contain connector or candidate data.
import { spawn } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const AUTH =
  /not logged in|please run \/login|oauth|failed to authenticate|session expired|could not be refreshed|invalid api key|unauthorized/i;
const SIGN_IN_MESSAGE =
  "Claude Code isn't signed in on this computer. Open Settings and click Sign in on the Claude Code row. (Or in Terminal: type claude, press Return, then type /login.) Then try again.";
const signInError = () => Object.assign(new Error(SIGN_IN_MESSAGE), { code: 'claude-auth' });
/* Without removing CLAUDECODE, a claude started from inside a Claude Code session refuses to run. */
function claudeEnv() {
  const env = { ...process.env };
  delete env.CLAUDECODE;
  return env;
}

export async function runClaude({
  prompt,
  model = 'sonnet',
  allowedTools,
  captureToolResults = false,
  timeoutMs = 600000,
}) {
  if (!['sonnet', 'opus', 'haiku'].includes(model))
    throw new Error('Choose Sonnet, Opus or Haiku.');
  if (allowedTools && !/^mcp__[A-Za-z0-9_]*$/.test(allowedTools))
    throw new Error('Use a valid MCP tool prefix.');
  const cwd = await mkdtemp(join(tmpdir(), 'daily-screens-'));
  const format = captureToolResults ? ['stream-json', '--verbose'] : ['text'];
  const args = ['-p', '--output-format', ...format, '--model', model, '--no-session-persistence'];
  const env = claudeEnv();
  // Connector tools are "deferred": Claude Code only loads them through its tool search, so that
  // one built-in tool must stay on.
  if (allowedTools)
    args.push('--tools', 'ToolSearch', '--allowedTools', allowedTools, 'ToolSearch');
  else {
    args.push('--tools', '', '--strict-mcp-config', '--mcp-config', '{"mcpServers":{}}');
    env.ENABLE_CLAUDEAI_MCP_SERVERS = 'false';
  }
  try {
    return await new Promise((resolve, reject) => {
      const child = spawn('claude', args, { cwd, env, stdio: ['pipe', 'pipe', 'pipe'] });
      let out = '',
        buffer = '',
        head = '',
        size = 0;
      const results = [],
        uses = new Map();
      const finish = (error, value) => {
        clearTimeout(timer);
        error ? reject(error) : resolve(value);
      };
      const failed = (text, message) =>
        finish(AUTH.test(text.slice(0, 2000)) ? signInError() : new Error(message));
      const timer = setTimeout(() => {
        child.kill('SIGTERM');
        setTimeout(() => child.kill('SIGKILL'), 2000).unref();
        finish(new Error('Claude timed out. Try again.'));
      }, timeoutMs);
      const event = line => {
        let ev;
        try {
          ev = JSON.parse(line);
        } catch {
          return;
        }
        for (const b of ev.message?.content ?? []) {
          if (b.type === 'tool_use') uses.set(b.id, b.name);
          if (b.type === 'tool_result')
            results.push({
              name: uses.get(b.tool_use_id) || '',
              isError: !!b.is_error,
              text: Array.isArray(b.content)
                ? b.content.map(c => c.text ?? '').join('\n')
                : String(b.content ?? ''),
            });
        }
        if (ev.type === 'result' && ev.is_error)
          failed(
            String(ev.result || ''),
            'Claude could not complete the request. Check your CLI sign-in and connectors.',
          );
      };
      child.stdout.on('data', d => {
        if (head.length < 2000) head += d;
        size += d.length;
        if (size > 20000000) {
          child.kill();
          return finish(new Error('Claude returned too much data.'));
        }
        if (!captureToolResults) return (out += d);
        buffer += d;
        let i;
        while ((i = buffer.indexOf('\n')) >= 0) {
          event(buffer.slice(0, i));
          buffer = buffer.slice(i + 1);
        }
      });
      // Never echo CLI stderr: connectors can include credentials or candidate data in errors.
      child.stderr.on('data', d => {
        if (head.length < 2000) head += d;
      });
      child.stdin.on('error', () => {});
      child.on('error', () =>
        finish(new Error('Could not start Claude. Install and sign in to the Claude Code CLI.')),
      );
      child.on('close', code => {
        if (buffer) event(buffer);
        if (code !== 0)
          return failed(head, 'Claude failed. Check your CLI sign-in and connectors.');
        if (captureToolResults) return finish(null, results);
        out = out.trim();
        finish(out ? null : new Error('Claude returned nothing.'), out);
      });
      child.stdin.end(prompt);
    });
  } finally {
    await rm(cwd, { recursive: true, force: true });
  }
}

/* A short claude command with a time limit. Resolves { code, out }, { missing } if claude can't
   start, or { timedOut }. Only the first max characters of output are kept. */
function cli(args, timeoutMs, max = 1e7) {
  return new Promise(resolve => {
    const c = spawn('claude', args, { stdio: ['ignore', 'pipe', 'ignore'], env: claudeEnv() });
    let out = '';
    const t = setTimeout(() => {
      c.kill();
      resolve({ timedOut: true });
    }, timeoutMs);
    c.stdout.on('data', d => {
      if (out.length < max) out += d;
    });
    c.on('error', () => {
      clearTimeout(t);
      resolve({ missing: true });
    });
    c.on('close', code => {
      clearTimeout(t);
      resolve({ code, out });
    });
  });
}

/* A quick local check of the Claude Code sign-in. No model call, so it's free and fast. */
export async function authStatus() {
  const r = await cli(['auth', 'status'], 15000, 4000);
  if (r.missing) return { loggedIn: false, missing: true };
  if (r.timedOut) return { loggedIn: false, unknown: true };
  try {
    const j = JSON.parse(r.out);
    return { loggedIn: !!j.loggedIn, method: j.authMethod || null };
  } catch {
    return { loggedIn: false };
  }
}
export async function claudeVersion() {
  const r = await cli(['--version'], 10000, 200);
  return r.code === 0 ? r.out.trim() : null;
}
/* Start Claude Code's own sign-in. It opens the person's browser; we never see their credentials. */
export function startSignIn() {
  const c = spawn('claude', ['auth', 'login', '--claudeai'], {
    stdio: 'ignore',
    detached: true,
    env: claudeEnv(),
  });
  c.on('error', () => {});
  c.unref();
}

/* Which claude.ai connectors this Claude Code can use, from "claude mcp list". The tool prefix is
   the server name with anything odd turned into "_": "claude.ai Ashby (Official)" ->
   mcp__claude_ai_Ashby_Official. */
export const connectorPrefix = name =>
  'mcp__' +
  String(name)
    .replace(/[^A-Za-z0-9_-]+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_|_$/g, '');
export function parseMcpList(out) {
  return String(out || '')
    .split(/\r?\n/)
    .map(l => l.match(/^(claude\.ai [^:]+?):\s.*?-\s*(.*)$/))
    .filter(Boolean)
    .map(m => ({
      name: m[1],
      connected: /connected/i.test(m[2]) && !/needs auth|fail/i.test(m[2]),
      needsAuth: /needs auth/i.test(m[2]),
      prefix: connectorPrefix(m[1]),
    }));
}
export const connectorList = async () => parseMcpList((await cli(['mcp', 'list'], 30000)).out);

/* The JSON object in a Claude reply. Claude sometimes wraps it in prose or a ```json fence, so
   take everything from the first { to the last }. */
export function jsonFromReply(
  raw,
  failMessage = 'Claude did not return a usable answer. Try again.',
) {
  const text = String(raw || '');
  try {
    return JSON.parse(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1));
  } catch {
    throw new Error(failMessage);
  }
}

/* When a connector call comes back with nothing usable, say why in plain words. The cause is
   almost always: connector not added, added but not signed in, or the saved prefix is wrong. */
export async function explainConnector(prefix, { list = connectorList } = {}) {
  const all = await list().catch(() => []);
  const family = /ashby/i.test(prefix) ? /ashby/i : /granola/i.test(prefix) ? /granola/i : /./;
  const name = /ashby/i.test(prefix)
    ? 'Ashby (Official)'
    : /granola/i.test(prefix)
      ? 'Granola'
      : 'the connector';
  const steps = `In your browser open claude.ai, go to Settings, then Connectors, connect ${name} and click Allow. Then come back and try again. (Settings in Daily Screens has a "Check this computer" box that shows what is connected.)`;
  if (!all.length)
    return `Daily Screens couldn't read your Claude connectors, so it can't tell if ${name} is connected. Check Claude Code is signed in, then try again.`;
  const mine = all.filter(c => family.test(c.name));
  const exact = all.find(c => c.prefix === prefix);
  if (exact?.connected)
    return `Claude reached ${name} but did not return a usable answer. Try again in a moment.`;
  if (exact?.needsAuth || mine.some(c => c.needsAuth && !c.connected))
    return `${name} is added to your Claude account but isn't signed in. ${steps}`;
  const live = mine.find(c => c.connected);
  if (live)
    return `${name} is connected as "${live.name}", but Daily Screens is set to use ${prefix}. Open Settings and click Check again on "Check this computer" and it will fix that itself.`;
  return `${name} isn't connected in your Claude account. ${steps}`;
}

/* Run a prompt through one connector and parse its JSON answer; if there isn't one, throw the
   real reason. */
export async function connectorJson(prefix, prompt, { model = 'sonnet', timeoutMs = 180000 } = {}) {
  const raw = await runClaude({ prompt, model, allowedTools: prefix, timeoutMs });
  try {
    return jsonFromReply(raw);
  } catch {
    throw new Error(await explainConnector(prefix));
  }
}
