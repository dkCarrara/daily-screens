import { changeStatus } from './lib/screen-status.mjs';
import { validatePrompt } from './lib/assignments.mjs';
import { createClientRoutes } from './lib/client-routes.mjs';
import { createSetupRoutes } from './lib/setup-routes.mjs';
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { resolve, extname, sep } from 'node:path';
import { startScheduler } from './lib/scheduler.mjs';
import {
  ensureData,
  allScreens,
  dateToday,
  getDay,
  getCandidate,
  readJSON,
  mutate,
  updateCandidate,
  getConfig,
  publicConfig,
  prompts,
  jobs,
} from './lib/store.mjs';
import { runClaude } from './lib/claude.mjs';
import { buildWritePrompt, HOUSE_RULES } from './lib/writeup.mjs';
import { fetchTranscript } from './lib/notetaker.mjs';
import { fillAshby, fillOpenForm } from './lib/ashby-fill.mjs';
import {
  preview,
  testConnection,
  saveCandidate,
  addPulledToCarrara,
  pullBusy,
} from './lib/carrara-ashby.mjs';
const savedPort = (() => {
  try {
    return (
      Number(
        JSON.parse(readFileSync(new URL('./data/config.local.json', import.meta.url), 'utf8')).port,
      ) || 0
    );
  } catch (e) {
    return 0;
  }
})();
const PORT = Number(process.env.PORT) || savedPort || 4301;
const PUBLIC = resolve(fileURLToPath(new URL('./public/', import.meta.url)));
const bad = (message, status = 400) => {
  throw Object.assign(new Error(message), { status });
};
async function body(req) {
  let raw = '';
  for await (const chunk of req) {
    raw += chunk;
    if (Buffer.byteLength(raw) > 2000000) bad('Request is too large.', 413);
  }
  try {
    return raw ? JSON.parse(raw) : {};
  } catch {
    bad('Send a valid JSON object.');
  }
}
const json = (res, data, status = 200) => {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(JSON.stringify(data));
};
const busyWrites = new Set();
async function api(req, res, path, clientRoutes) {
  const method = req.method;
  const b = method === 'POST' ? await body(req) : {};
  if (!b || typeof b !== 'object' || Array.isArray(b)) bad('Send a JSON object.');
  const extra = await clientRoutes(method, path, b);
  if (extra !== undefined) return json(res, extra);
  if (path === '/api/day' && method === 'GET') return json(res, await getDay());
  if (path === '/api/calendar' && method === 'GET')
    return json(res, { today: dateToday(), screens: await allScreens() });
  if (path === '/api/jobs' && method === 'GET') return json(res, { jobs: await jobs() });
  if (path === '/api/clients' && method === 'GET') return json(res, await readJSON('clients.json'));
  if (path === '/api/prompts' && method === 'GET') {
    const candidates = [
        ...(await readJSON('candidates.json')),
        ...((await readJSON('state.json', {})).calendarCandidates || []),
      ],
      clientRoles = {};
    for (const c of candidates)
      if (c.client && c.role) {
        const roles = (clientRoles[c.client] ||= []);
        if (!roles.includes(c.role)) roles.push(c.role);
      }
    return json(res, { prompts: await prompts(), houseRules: HOUSE_RULES, clientRoles });
  }
  if (path.startsWith('/api/prompts/') && method === 'POST') {
    const slug = path.slice('/api/prompts/'.length);
    if (!/^[a-z0-9-]+$/.test(slug)) bad('Use a short name with letters, numbers and hyphens.');
    let value;
    try {
      value = validatePrompt(b, await readJSON('clients.json'));
    } catch (e) {
      bad(e.message);
    }
    await mutate(`prompts/${slug}.json`, p => {
      delete p.match;
      Object.assign(p, { slug, ...value });
    });
    return json(res, { ok: true });
  }
  if (path === '/api/config') {
    if (method === 'POST') {
      const patch = {};
      for (const k of ['carraraEnabled', 'autoSave', 'addOnPull'])
        if (k in b) {
          if (typeof b[k] !== 'boolean') bad('Switch values must be true or false.');
          patch[k] = b[k];
        }
      for (const k of ['connectorPrefix', 'noteTakerPrefix'])
        if (k in b) {
          if (typeof b[k] !== 'string' || !/^mcp__[A-Za-z0-9_]+$/.test(b[k]))
            bad('Use a valid MCP tool prefix.');
          patch[k] = b[k];
        }
      for (const k of ['noteTakerName', 'recruiter'])
        if (k in b) {
          if (typeof b[k] !== 'string' || !b[k].trim() || b[k].length > 100)
            bad('Enter a short name.');
          patch[k] = b[k].trim();
        }
      if ('connectionMode' in b) {
        if (!['connector', 'apiKey'].includes(b.connectionMode)) bad('Choose a connection mode.');
        patch.connectionMode = b.connectionMode;
      }
      if ('apiKey' in b) {
        if (typeof b.apiKey !== 'string' || b.apiKey.length > 1000 || b.apiKey.trim().length < 4)
          bad('Enter a valid API key.');
        patch.apiKey = b.apiKey.trim();
      }
      if ('chromePort' in b) {
        if (!Number.isInteger(b.chromePort) || b.chromePort < 1024 || b.chromePort > 65535)
          bad('Choose a Chrome port from 1024 to 65535.');
        patch.chromePort = b.chromePort;
      }
      await mutate('config.local.json', c => Object.assign(c, patch));
    } else if (method !== 'GET') bad('Method not allowed.', 405);
    return json(res, publicConfig(await getConfig()));
  }
  if (path === '/api/carrara/log' && method === 'GET')
    return json(res, (await readJSON('state.json', {})).saves || []);
  if (path.startsWith('/api/carrara/preview/') && method === 'GET')
    return json(res, await preview(path.split('/').at(-1)));
  if (path === '/api/carrara/add' && method === 'POST') {
    const c = await getCandidate(String(b.id || ''));
    if (!(await getConfig()).carraraEnabled) bad('Turn on Save to Carrara Ashby first.');
    for (let i = 0; i < 300 && pullBusy(c.id); i++) await new Promise(r => setTimeout(r, 200));
    await addPulledToCarrara([c], { force: true });
    return json(res, (await getCandidate(c.id)).carrara);
  }
  if (path === '/api/carrara/test' && method === 'POST') return json(res, await testConnection());
  if (path === '/api/carrara/save' && method === 'POST')
    return json(res, await saveCandidate(b.id, b.confirmationToken));
  if (path.startsWith('/api/state/') && method === 'POST') {
    const id = path.split('/').at(-1);
    const c = await getCandidate(id),
      patch = {};
    for (const k of ['transcript', 'writeup'])
      if (k in b) {
        if (typeof b[k] !== 'string') bad('Text must be a string.');
        patch[k] = b[k];
      }
    if ('writeup' in patch) {
      if (patch.writeup.trim() && c.status !== 'In Ashby')
        Object.assign(patch, changeStatus({ ...c, writeup: patch.writeup }, 'Drafted'));
    }
    if ('transcript' in patch) patch.transcriptSource = 'Paste';
    if ('checklist' in b) {
      if (
        !b.checklist ||
        typeof b.checklist !== 'object' ||
        Array.isArray(b.checklist) ||
        Object.entries(b.checklist).some(
          ([k, v]) => !/^section-\d+$/.test(k) || typeof v !== 'boolean',
        )
      )
        bad('Invalid checklist.');
      patch.checklist = { ...c.checklist, ...b.checklist };
    }
    if ('status' in b) {
      if (!['Screened', 'In Ashby'].includes(b.status)) bad('Invalid status.');
      Object.assign(patch, changeStatus(c, b.status));
    }
    if ('final' in b) {
      if (typeof b.final !== 'boolean') bad('A draft is needed to mark final.');
      Object.assign(patch, changeStatus(c, b.final ? 'Final' : 'Drafted'));
    }
    return json(res, await updateCandidate(id, patch));
  }
  if (path === '/api/transcript' && method === 'POST') {
    const c = await getCandidate(b.id),
      config = await getConfig();
    const text = await fetchTranscript(c, config);
    await updateCandidate(b.id, { transcript: text, transcriptSource: config.noteTakerName });
    return json(res, { chars: text.length, text });
  }
  if (path === '/api/writeup' && method === 'POST') {
    const c = await getCandidate(b.id);
    if (!c.transcript.trim()) bad('Load a transcript first.');
    if (!['sonnet', 'opus', 'haiku'].includes(b.model || 'sonnet'))
      bad('Choose Sonnet, Opus or Haiku.');
    const p = (await prompts()).find(p => p.slug === c.promptSlug);
    if (!p) bad('No prompt is assigned to this screen.');
    if (busyWrites.has(c.id)) bad('Claude is already writing this draft.', 409);
    busyWrites.add(c.id);
    try {
      const text = await runClaude({
        prompt: buildWritePrompt(p, c, c.transcript),
        model: b.model || 'sonnet',
      });
      await updateCandidate(c.id, {
        writeup: text,
        ...(c.status === 'In Ashby' ? {} : changeStatus({ ...c, writeup: text }, 'Drafted')),
      });
      return json(res, { text });
    } finally {
      busyWrites.delete(c.id);
    }
  }
  if (path === '/api/fill-ashby' && method === 'POST') {
    const c = await getCandidate(b.id);
    if (!c.writeup.trim()) bad('Write a draft first.');
    const client = (await readJSON('clients.json')).find(
      x => x.name === c.client || x.key === c.client,
    );
    if (!client) bad('Choose a known client window.');
    if (c.fictional)
      bad(
        'This is a sample candidate, so there is no real Ashby form to fill. Add your own screen (Settings, or the setup page) to try Fill.',
      );
    if (client.ats && client.ats !== 'ashby')
      bad(
        `Auto-fill is built for Ashby. ${client.name} uses ${client.ats}. Ask Claude Code to add support (see CLAUDE.md, "Other applicant tracking systems"). Your flipbook and write-up still work, and you can copy the write-up in by hand.`,
      );
    const result = await (c.fillMode === 'open-form' ||
    !/^https:\/\/app\.ashbyhq\.com\/interview-briefings\/[\w-]+\/?$/.test(c.briefingUrl || '')
      ? fillOpenForm(c.writeup, undefined, client)
      : fillAshby(c.briefingUrl, c.writeup, undefined, client));
    await updateCandidate(c.id, {
      fillResult: result,
      ...(c.status === 'In Ashby' ? {} : changeStatus(c, 'Filled')),
    });
    return json(res, result);
  }
  bad('Route not found.', 404);
}
const mime = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.mp3': 'audio/mpeg',
  '.webp': 'image/webp',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.mp4': 'video/mp4',
};
export function createHandler({
  clientRoutes = createClientRoutes(),
  setupRoutes = createSetupRoutes(),
} = {}) {
  const ready = ensureData();
  return async (req, res) => {
    await ready;
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; frame-src 'self'; media-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'self'",
    );
    try {
      if (![`localhost:${PORT}`, `127.0.0.1:${PORT}`].includes(req.headers.host))
        bad(`Use http://localhost:${PORT}.`, 403);
      if (
        req.headers.origin &&
        ![`http://localhost:${PORT}`, `http://127.0.0.1:${PORT}`].includes(req.headers.origin)
      )
        bad('This request must come from the local app.', 403);
      const path = decodeURIComponent(new URL(req.url, `http://localhost:${PORT}`).pathname);
      if (path.startsWith('/api/setup') || path === '/api/autopull') {
        const setup = await setupRoutes(
          req.method,
          path,
          req.method === 'POST' ? await body(req) : {},
        );
        return json(res, setup);
      }
      if (path.startsWith('/api/')) return await api(req, res, path, clientRoutes);
      if (!['GET', 'HEAD'].includes(req.method)) bad('Method not allowed.', 405);
      if (
        path === '/' &&
        !new URL(req.url, `http://localhost:${PORT}`).search &&
        !process.env.HOME_PAGE &&
        !(await getConfig()).setupDone
      ) {
        res.writeHead(302, { Location: '/setup' });
        return res.end();
      }
      const bareHome =
        path === '/' &&
        !new URL(req.url, `http://localhost:${PORT}`).search &&
        process.env.HOME_PAGE === 'present';
      const file = resolve(
        PUBLIC,
        '.' +
          (bareHome
            ? '/present.html'
            : path === '/'
              ? '/index.html'
              : path === '/present'
                ? '/present.html'
                : path === '/setup'
                  ? '/setup.html'
                  : path === '/calendar'
                    ? '/calendar.html'
                    : path),
      );
      if (!file.startsWith(PUBLIC + sep)) bad('File not found.', 404);
      const data = await readFile(file);
      res.writeHead(200, {
        'Content-Type': mime[extname(file)] || 'application/octet-stream',
        'Cache-Control': 'no-cache',
      });
      res.end(req.method === 'HEAD' ? undefined : data);
    } catch (e) {
      const status = e.status || (e.code === 'ENOENT' ? 404 : 500);
      json(
        res,
        {
          error:
            e.code === 'ENOENT'
              ? 'File not found.'
              : e.code
                ? 'The local request failed. Check your settings and try again.'
                : e.message || 'The request failed.',
        },
        status,
      );
    }
  };
}
export const server = http.createServer(createHandler());
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  server.on('error', e => {
    if (e.code === 'EADDRINUSE')
      console.error(
        `\nPort ${PORT} is already in use. Daily Screens is probably already running: open http://localhost:${PORT} in your browser.`,
      );
    else console.error('\nDaily Screens could not start: ' + e.message);
    process.exit(1);
  });
  server.listen(PORT, '127.0.0.1', () => {
    console.log(`Daily Screens · http://localhost:${PORT}`);
    startScheduler();
  });
}
