// Clients: adding one, its look (brand color and logo), removing one, and removing the made-up
// sample data. Removals keep a copy in data/removed/; saved screens and write-ups always stay.
import { readdir, rm, mkdir, writeFile } from 'node:fs/promises';
import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import { readJSON, readText, mutate, DATA, findClient, writeAudit, AUDIT_FILE } from './store.mjs';
import { fail, text } from './request-checks.mjs';

const HEX = /^#[0-9a-f]{6}$/i;
/* A darker shade of the brand color, for text on it. */
function darken(color, amount = 0.45) {
  const n = parseInt(color.slice(1), 16);
  const ch = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map(x => Math.round(x * (1 - amount)));
  return '#' + ch.map(x => x.toString(16).padStart(2, '0')).join('');
}
export const slug = s =>
  String(s || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);

/* Logos are downloaded carefully on purpose: a plain public https address on the normal port, no
   raw IP addresses, no sign-in details in the link, nothing on this computer or the local
   network, and small images only. */
const BRANDS = new URL('../public/brands/', import.meta.url);
const privateIp = ip =>
  /^(10\.|127\.|169\.254\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|0\.|::1|fc|fd|fe80)/i.test(ip);
export async function publicHttps(raw) {
  const u = new URL(raw);
  if (u.protocol !== 'https:' || u.port || u.username || u.password) return null;
  const host = u.hostname;
  if (isIP(host.replace(/^\[|\]$/g, '')) || !host.includes('.')) return null;
  if (host === 'localhost' || host.endsWith('.local') || host.endsWith('.internal')) return null;
  const addrs = await lookup(host, { all: true });
  if (!addrs.length || addrs.some(a => privateIp(a.address))) return null;
  return u;
}
const IMAGE_TYPES = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
  'image/svg+xml': 'svg',
  'image/gif': 'gif',
};
/* The logo at a public link, following at most 3 redirects (each checked again), or null. */
export async function fetchLogo(url) {
  try {
    let u = await publicHttps(url),
      r;
    for (let hop = 0; u && hop <= 3; hop++) {
      r = await fetch(u, {
        redirect: 'manual',
        signal: AbortSignal.timeout(8000),
        headers: { Accept: 'image/*', 'User-Agent': 'daily-screens-local-app' },
      });
      const next = r.status >= 300 && r.status < 400 && r.headers.get('location');
      if (!next) break;
      u = await publicHttps(new URL(next, u).href);
      r = null;
    }
    if (!u || !r?.ok) return null;
    const type = (r.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
    const buf = Buffer.from(await r.arrayBuffer());
    if (!IMAGE_TYPES[type] || !buf.length || buf.length > 1500000) return null;
    return { buf, ext: IMAGE_TYPES[type], type };
  } catch {
    return null;
  }
}
/* Save a client's logo into public/brands/. Returns its local path, or null (the app then shows
   the client's first letter). */
async function saveLogo(key, url) {
  const f = await fetchLogo(url);
  if (!f) return null;
  try {
    await mkdir(BRANDS, { recursive: true });
    await writeFile(new URL(`${key}.${f.ext}`, BRANDS), f.buf);
    return `/brands/${key}.${f.ext}`;
  } catch {
    return null;
  }
}

export async function addClient(b) {
  const name = text('the client name', 80)(b.name);
  const key = slug(name);
  if (!key) fail('Use letters or numbers in the client name.');
  const color = HEX.test(b.color || '') ? b.color : '#2563EB';
  const ats = ['ashby', 'greenhouse', 'lever', 'workday', 'other'].includes(b.ats)
    ? b.ats
    : 'ashby';
  const logo = (b.logoUrl && (await saveLogo(key, String(b.logoUrl)))) || '';
  return mutate(
    'clients.json',
    list => {
      if (list.some(c => c.key === key || c.name.toLowerCase() === name.toLowerCase()))
        fail('You already added that client.');
      const used = new Set(list.map(c => c.windowPort));
      let windowPort = 9340;
      while (used.has(windowPort)) windowPort++;
      const client = {
        key,
        name,
        color,
        logo,
        logoFill: false,
        chrome: darken(color),
        windowPort,
        ashbyUrl: 'https://app.ashbyhq.com',
        ats,
      };
      list.push(client);
      return client;
    },
    [],
  );
}

export async function setBrand(b) {
  const c = findClient(await readJSON('clients.json', []), b.client);
  if (!c || c.key === 'carrara') fail('Choose a client.');
  const patch = {};
  if (b.color !== undefined) {
    if (!HEX.test(b.color)) fail('Use a color like #2563EB.');
    Object.assign(patch, { color: b.color, chrome: darken(b.color) });
  }
  const logo = b.logoUrl ? await saveLogo(c.key, String(b.logoUrl)) : null;
  if (logo) patch.logo = logo;
  await mutate('clients.json', l =>
    Object.assign(
      l.find(x => x.key === c.key),
      patch,
    ),
  );
  return {
    ok: true,
    color: patch.color || c.color,
    logo: patch.logo || c.logo || '',
    logoFound: b.logoUrl ? !!logo : undefined,
  };
}

/* The jobs, prompts and scripts that belong to a client (by name), read from data/. */
async function filesFor(belongs) {
  const found = [];
  for (const dir of ['jobs', 'prompts', 'scripts'])
    for (const f of await readdir(DATA + dir).catch(() => [])) {
      const file = `${dir}/${f}`;
      if (dir === 'scripts') {
        const t = await readText(file);
        const client = t.match(/^client:\s*"?([^"\n]+)"?/m)?.[1].trim();
        if (belongs({ client, script: t })) found.push({ dir, file, f, t });
      } else {
        const v = await readJSON(file, {}).catch(() => ({}));
        if (belongs(v)) found.push({ dir, file, f, v });
      }
    }
  return found;
}
const removeFiles = list => Promise.all(list.map(x => rm(DATA + x.file, { force: true })));
const keepOnly = (file, keep) => mutate(file, l => l.splice(0, l.length, ...l.filter(keep)), []);

/* Without confirm, a plain report of what would go; with it, the removal, keeping a copy. */
export async function removeClient(b) {
  const c = findClient(await readJSON('clients.json', []), b.client);
  if (!c) fail('Choose a client.');
  if (c.key === 'carrara') fail("Carrara is the house account and can't be removed.");
  const files = await filesFor(v => v.client === c.name);
  const of = dir => files.filter(x => x.dir === dir);
  const counts = {
    jobs: of('jobs').length,
    scripts: of('scripts').length,
    prompts: of('prompts').length,
    screensKept: (await readJSON('candidates.json', [])).filter(x => x.client === c.name).length,
  };
  if (b.confirm !== true) return { needsConfirm: true, client: c.name, ...counts };
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const backup = `removed/${c.key}-${stamp}.json`;
  const copy = {
    removedAt: new Date().toISOString(),
    client: c,
    jobs: of('jobs').map(x => x.v),
    prompts: of('prompts').map(x => x.v),
    scripts: of('scripts').map(x => ({ file: x.f, text: x.t })),
  };
  await mkdir(DATA + 'removed', { recursive: true });
  await writeFile(DATA + backup, JSON.stringify(copy, null, 2), { mode: 0o600 });
  await removeFiles(files);
  await keepOnly('clients.json', x => x.key !== c.key);
  await writeAudit(AUDIT_FILE, 'client removed', { client: c.key, backup, ...counts, ok: true });
  return { ok: true, removed: c.name, ...counts, backup: 'data/' + backup };
}

/* Remove the made-up sample data (the Pied Piper client and its candidates). Anything the user
   added stays. */
export async function clearSample() {
  const clients = await readJSON('clients.json', []);
  const sampleNames = new Set(clients.filter(c => c.sample).map(c => c.name));
  await keepOnly('clients.json', c => !c.sample);
  await removeFiles(
    await filesFor(
      v => v.fictional || sampleNames.has(v.client) || /Fictional sample script/.test(v.script),
    ),
  );
  const cands = await readJSON('candidates.json', []);
  await keepOnly('candidates.json', c => !c.fictional);
  for (const c of cands.filter(c => c.fictional)) {
    await rm(DATA + `demo/${c.id}.transcript.txt`, { force: true });
    await rm(DATA + `demo/${c.id}.writeup.md`, { force: true });
  }
  await writeAudit(AUDIT_FILE, 'sample data removed', { ok: true });
  return { ok: true };
}
