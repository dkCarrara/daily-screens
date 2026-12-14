// A local record of every write the app makes to Carrara's Ashby, one JSON line each, in
// data/carrara-audit.log. It holds ids and outcomes only: no names, emails or note text.
import { appendFile, mkdir } from 'node:fs/promises';
import { DATA } from './store.mjs';

export const AUDIT_FILE = 'carrara-audit.log';

export async function auditCarrara(
  action,
  { screenId, carraraId = '', ok, error = '' },
  dir = DATA,
) {
  const line = {
    at: new Date().toISOString(),
    action,
    screenId,
    carraraId,
    ok,
    ...(error ? { error: String(error).slice(0, 160) } : {}),
  };
  try {
    await mkdir(dir, { recursive: true });
    await appendFile(dir + AUDIT_FILE, JSON.stringify(line) + '\n');
  } catch (e) {
    console.error(`Could not write the Carrara audit log: ${e.message}`);
  }
}
