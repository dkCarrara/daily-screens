import { scriptFields, validateAssignment } from './assignments.mjs';
import { readJSON, readText, writeText, scripts, getDay } from './store.mjs';
import { clientWindow } from './client-window.mjs';
import { createDayFetcher, sharedFetcher } from './day-fetch.mjs';
import { addPulledToCarrara } from './carrara-ashby.mjs';
const fail = (message, status = 400) => {
  throw Object.assign(new Error(message), { status });
};
export function createClientRoutes({
  read = readJSON,
  text = readText,
  write = writeText,
  listScripts = scripts,
  day = getDay,
  window = clientWindow,
  fetcher = sharedFetcher,
  afterFetch = addPulledToCarrara,
  now = Date.now,
} = {}) {
  const statuses = new Map();
  async function status(c) {
    let entry = statuses.get(c.key);
    if (!entry || now() >= entry.expires) {
      entry = { expires: now() + 30000, result: Promise.resolve().then(() => window(c).status()) };
      statuses.set(c.key, entry);
      entry.result.catch(() => {
        if (statuses.get(c.key) === entry) statuses.delete(c.key);
      });
    }
    return await entry.result;
  }
  async function client(key) {
    const c = (await read('clients.json')).find(c => c.key === key);
    if (!c) fail('Client not found.', 404);
    return c;
  }
  return async (method, path, b) => {
    const match = path.match(/^\/api\/window\/([\w-]+)(\/open)?$/);
    if (match) {
      const c = await client(match[1]);
      if (method === 'GET' && !match[2]) return await status(c);
      if (method === 'POST' && match[2]) {
        await window(c).open();
        statuses.delete(c.key);
        return await status(c);
      }
      fail('Method not allowed.', 405);
    }
    if (path === '/api/day/fetch') {
      if (method !== 'POST') fail('Method not allowed.', 405);
      if (typeof b.client !== 'string') fail('Choose a client.');
      if ('includeTomorrow' in b && typeof b.includeTomorrow !== 'boolean')
        fail('Include tomorrow must be true or false.');
      const c = await client(b.client);
      await fetcher.fetchDay(c, b.includeTomorrow === true);
      const today = await day();
      Promise.resolve(afterFetch(today.candidates.filter(x => x.client === c.name))).catch(
        () => {},
      );
      return today;
    }
    if (path.startsWith('/api/day/fetch/')) {
      if (method !== 'GET') fail('Method not allowed.', 405);
      const c = await client(path.split('/').at(-1));
      return fetcher.progress(c.key);
    }
    if (path === '/api/scripts') {
      if (method !== 'GET') fail('Method not allowed.', 405);
      return { scripts: await listScripts() };
    }
    const script = path.match(/^\/api\/scripts\/([^/]+)$/);
    if (script) {
      const slug = script[1];
      if (!/^[\w-]+$/.test(slug)) fail('Invalid script.');
      if (method === 'GET') {
        if (!(await listScripts()).some(s => s.slug === slug)) fail('Script not found.', 404);
        return { text: await text(`scripts/${slug}.md`) };
      }
      if (method === 'POST') {
        if (typeof b.text !== 'string' || b.text.length > 200000) fail('Enter script markdown.');
        const fields = scriptFields(b.text);
        try {
          validateAssignment(fields, await read('clients.json'));
        } catch (e) {
          fail(e.message);
        }
        if (!fields.role_title?.trim() || 'calendar_match' in fields)
          fail('Include role_title, client and a roles list in the script frontmatter.');
        await write(`scripts/${slug}.md`, b.text);
        return { ok: true };
      }
      fail('Method not allowed.', 405);
    }
  };
}
