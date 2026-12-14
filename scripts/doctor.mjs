/* npm run doctor: the same check the app shows in Settings, printed in Terminal. Changes nothing. */
import { runDoctor } from '../lib/doctor.mjs';
const r = await runDoctor();
const icon = { ok: '✔', warn: '!', fail: '✘' };
for (const c of r.checks) {
  console.log(`${icon[c.status]} ${c.title}: ${c.detail}`);
  if (c.status !== 'ok' && c.fix.trim()) console.log(`    Fix: ${c.fix}`);
}
console.log('\n' + r.summary);
process.exit(r.ok ? 0 : 1);
