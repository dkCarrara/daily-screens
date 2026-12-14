import { spawn } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
/* The CLI prints its own sign-in problems. We look at a short bounded prefix to recognise them, but never pass raw CLI text on
   (it can contain connector or candidate data). */
const AUTH =
  /not logged in|please run \/login|oauth|failed to authenticate|session expired|could not be refreshed|invalid api key|unauthorized/i;
export const SIGN_IN_MESSAGE =
  "Claude Code isn't signed in on this computer. Open Settings and click Sign in on the Claude Code row. (Or in Terminal: type claude, press Return, then type /login.) Then try again.";
const signInError = () => Object.assign(new Error(SIGN_IN_MESSAGE), { code: 'claude-auth' });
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
  const args = [
    '-p',
    '--output-format',
    captureToolResults ? 'stream-json' : 'text',
    '--model',
    model,
    '--no-session-persistence',
  ];
  if (captureToolResults) args.push('--verbose');
  // Connector tools are "deferred": Claude Code only loads them through its tool search, so that one built-in tool must stay on.
  if (allowedTools)
    args.push('--tools', 'ToolSearch', '--allowedTools', allowedTools, 'ToolSearch');
  else args.push('--tools', '', '--strict-mcp-config', '--mcp-config', '{"mcpServers":{}}');
  const env = { ...process.env };
  delete env.CLAUDECODE;
  if (!allowedTools) env.ENABLE_CLAUDEAI_MCP_SERVERS = 'false';
  try {
    return await new Promise((resolve, reject) => {
      const child = spawn('claude', args, { cwd, env, stdio: ['pipe', 'pipe', 'pipe'] });
      let out = '',
        buffer = '',
        head = '',
        size = 0;
      const results = [],
        uses = new Map();
      let settled = false;
      const finish = (error, value) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        error ? reject(error) : resolve(value);
      };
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
          finish(
            AUTH.test(String(ev.result || '').slice(0, 2000))
              ? signInError()
              : new Error(
                  'Claude could not complete the request. Check your CLI sign-in and connectors.',
                ),
          );
      };
      child.stdout.on('data', d => {
        if (head.length < 2000) head += d;
        size += d.length;
        if (size > 20000000) {
          child.kill();
          finish(new Error('Claude returned too much data.'));
          return;
        }
        if (!captureToolResults) {
          out += d;
          return;
        }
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
          return finish(
            AUTH.test(head.slice(0, 2000))
              ? signInError()
              : new Error('Claude failed. Check your CLI sign-in and connectors.'),
          );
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

/* A quick local check of the Claude Code sign-in. No model call, so it's free and fast. */
export function authStatus() {
  return new Promise(resolve => {
    let out = '',
      done = false;
    const end = v => {
      if (done) return;
      done = true;
      clearTimeout(t);
      resolve(v);
    };
    const env = { ...process.env };
    delete env.CLAUDECODE;
    const c = spawn('claude', ['auth', 'status'], { stdio: ['ignore', 'pipe', 'pipe'], env });
    const t = setTimeout(() => {
      try {
        c.kill();
      } catch {}
      end({ loggedIn: false, unknown: true });
    }, 15000);
    c.stdout.on('data', d => {
      if (out.length < 4000) out += d;
    });
    c.stderr.resume();
    c.on('error', () => end({ loggedIn: false, missing: true }));
    c.on('close', () => {
      try {
        const j = JSON.parse(out);
        end({ loggedIn: !!j.loggedIn, method: j.authMethod || null });
      } catch {
        end({ loggedIn: false });
      }
    });
  });
}
/* Start Claude Code's own sign-in. It opens the person's browser to approve; we never see their credentials. */
export function startSignIn() {
  const env = { ...process.env };
  delete env.CLAUDECODE;
  const c = spawn('claude', ['auth', 'login', '--claudeai'], {
    stdio: 'ignore',
    detached: true,
    env,
  });
  c.on('error', () => {});
  c.unref();
}

/* Which claude.ai connectors this Claude Code can use. Reads "claude mcp list" (nothing is changed).
   The tool prefix Claude Code uses is the server name with anything odd turned into "_": "claude.ai Ashby (Official)" -> mcp__claude_ai_Ashby_Official. */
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
export function connectorList() {
  return new Promise(resolve => {
    const p = spawn('claude', ['mcp', 'list'], {
      stdio: ['ignore', 'pipe', 'ignore'],
      env: { ...process.env },
    });
    let out = '';
    const t = setTimeout(() => {
      p.kill();
      resolve([]);
    }, 30000);
    p.stdout.on('data', d => (out += d));
    p.on('error', () => {
      clearTimeout(t);
      resolve([]);
    });
    p.on('close', () => {
      clearTimeout(t);
      resolve(parseMcpList(out));
    });
  });
}
