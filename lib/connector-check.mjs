/* When a connector call comes back with nothing usable, say WHY in plain words instead of "Claude did not return a usable answer".
   The cause is almost always one of: connector not added, added but not signed in, or the saved tool prefix doesn't match its real name. */
import { connectorList } from './claude.mjs';
import { parseReply } from './ashby-fill.mjs';
export async function explainConnector(prefix, { list = connectorList } = {}) {
  let all = [];
  try {
    all = await list();
  } catch {}
  const name = /ashby/i.test(prefix)
    ? 'Ashby (Official)'
    : /granola/i.test(prefix)
      ? 'Granola'
      : 'the connector';
  const steps = `In your browser open claude.ai, go to Settings, then Connectors, connect ${name} and click Allow. Then come back and try again. (Settings in Daily Screens has a "Check this computer" box that shows what is connected.)`;
  if (!all.length)
    return `Daily Screens couldn't read your Claude connectors, so it can't tell if ${name} is connected. Check Claude Code is signed in, then try again.`;
  const family = all.filter(c =>
    (/ashby/i.test(prefix) ? /ashby/i : /granola/i.test(prefix) ? /granola/i : /./).test(c.name),
  );
  const exact = all.find(c => c.prefix === prefix);
  if (exact?.connected)
    return `Claude reached ${name} but did not return a usable answer. Try again in a moment.`;
  if (exact?.needsAuth || family.some(c => c.needsAuth && !c.connected))
    return `${name} is added to your Claude account but isn't signed in. ${steps}`;
  const live = family.find(c => c.connected);
  if (live)
    return `${name} is connected as "${live.name}", but Daily Screens is set to use ${prefix}. Open Settings and click Check again on "Check this computer" and it will fix that itself.`;
  return `${name} isn't connected in your Claude account. ${steps}`;
}
/* Run a connector call and parse its JSON answer; if there isn't one, throw the real reason. */
export async function connectorJson(prefix, run, deps) {
  const raw = await run();
  try {
    return parseReply(raw);
  } catch {
    throw new Error(await explainConnector(prefix, deps));
  }
}
