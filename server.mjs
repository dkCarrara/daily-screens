// Daily Screens: a local web app for a recruiter's phone-screen day. This file only wires things
// together: the local-only guard, the API route modules, and the page files.
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { resolve, extname, sep } from 'node:path';
import { dayRoutes } from './lib/routes.mjs';
import { setupRoutes } from './lib/setup-routes.mjs';
import { carraraRoutes } from './lib/carrara-ashby.mjs';
import { autoCheckRoutes, startScheduler } from './lib/scheduler.mjs';
import { ensureData, getConfig, fail } from './lib/store.mjs';

/* The port saved at install time, so the user's bookmark keeps working. */
function savedPort() {
  try {
    const file = new URL('./data/config.local.json', import.meta.url);
    return Number(JSON.parse(readFileSync(file, 'utf8')).port) || 0;
  } catch {
    return 0;
  }
}
const PORT = Number(process.env.PORT) || savedPort() || 4301;
const PUBLIC = resolve(fileURLToPath(new URL('./public/', import.meta.url)));
const LOCAL_HOSTS = [`localhost:${PORT}`, `127.0.0.1:${PORT}`];
const PAGES = { '/': '/index.html', '/setup': '/setup.html', '/calendar': '/calendar.html' };
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.webp': 'image/webp',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
};
const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'Content-Security-Policy':
    "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; frame-src 'self'; media-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'self'",
};

/* Only this computer's browser, on this app's own address, may talk to it. Blocks other websites
   (via Origin) and DNS-rebinding tricks (via Host). */
function requireLocal(req) {
  if (!LOCAL_HOSTS.includes(req.headers.host)) fail(`Use http://localhost:${PORT}.`, 403);
  if (req.headers.origin && !LOCAL_HOSTS.map(h => 'http://' + h).includes(req.headers.origin))
    fail('This request must come from the local app.', 403);
}

async function sendPage(req, res, url) {
  if (!['GET', 'HEAD'].includes(req.method)) fail('Method not allowed.', 405);
  if (url.pathname === '/' && !url.search && !(await getConfig()).setupDone) {
    res.writeHead(302, { Location: '/setup' });
    return res.end();
  }
  const file = resolve(PUBLIC, '.' + (PAGES[url.pathname] || decodeURIComponent(url.pathname)));
  if (!file.startsWith(PUBLIC + sep)) fail('File not found.', 404);
  const data = await readFile(file);
  res.writeHead(200, {
    'Content-Type': MIME[extname(file)] || 'application/octet-stream',
    'Cache-Control': 'no-cache',
  });
  res.end(req.method === 'HEAD' ? undefined : data);
}

async function readJsonBody(req, limit = 2_000_000) {
  let raw = '';
  for await (const chunk of req) {
    raw += chunk;
    if (Buffer.byteLength(raw) > limit) fail('Request is too large.', 413);
  }
  let body;
  try {
    body = raw ? JSON.parse(raw) : {};
  } catch {
    fail('Send a valid JSON object.');
  }
  if (!body || typeof body !== 'object' || Array.isArray(body)) fail('Send a JSON object.');
  return body;
}
function sendJson(res, data, status = 200) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(JSON.stringify(data));
}
/* What the browser sees when a request fails. Our own errors (with a status, or Claude's sign-in
   error) carry a message meant for the user. System errors may hold file paths, so they are
   logged here and replaced with a plain message. */
export function errorReply(e, log = console.error) {
  const status = e.status || (e.code === 'ENOENT' ? 404 : 500);
  if (e.status || e.code === 'claude-auth' || !e.code)
    return { status, error: e.message || 'The request failed.' };
  if (e.code === 'ENOENT') return { status, error: 'File not found.' };
  log(`[request] ${e.code}: ${e.message}`);
  return { status, error: 'The local request failed. Check your settings and try again.' };
}

// Each route module answers the paths it owns and returns undefined for the rest.
const ROUTES = [autoCheckRoutes, setupRoutes, ...dayRoutes, carraraRoutes];
function createHandler() {
  const ready = ensureData();
  return async (req, res) => {
    await ready;
    for (const [k, v] of Object.entries(SECURITY_HEADERS)) res.setHeader(k, v);
    try {
      requireLocal(req);
      const url = new URL(req.url, `http://localhost:${PORT}`);
      const path = decodeURIComponent(url.pathname);
      if (!path.startsWith('/api/')) return await sendPage(req, res, url);
      const body = req.method === 'POST' ? await readJsonBody(req) : {};
      for (const route of ROUTES) {
        const result = await route(req.method, path, body);
        if (result !== undefined) return sendJson(res, result);
      }
      fail('Route not found.', 404);
    } catch (e) {
      const { status, error } = errorReply(e);
      sendJson(res, { error }, status);
    }
  };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const server = http.createServer(createHandler());
  server.on('error', e => {
    console.error(
      e.code === 'EADDRINUSE'
        ? `\nPort ${PORT} is already in use. Daily Screens is probably already running: open http://localhost:${PORT} in your browser.`
        : '\nDaily Screens could not start: ' + e.message,
    );
    process.exit(1);
  });
  server.listen(PORT, '127.0.0.1', () => {
    console.log(`Daily Screens · http://localhost:${PORT}`);
    startScheduler();
  });
}
