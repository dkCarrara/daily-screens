// What every page shares: talking to the local server, a status line, HTML escaping, check times.
export const $ = selector => document.querySelector(selector);

/* GET when there is no body, POST with a JSON body otherwise. Throws the server's own error text. */
export async function api(path, body) {
  const response = await fetch(
    path,
    body === undefined
      ? {}
      : {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        },
  );
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(result.error || 'Something went wrong.');
  return result;
}

export function message(target, text, error = false) {
  const el = $(target);
  if (!el) return;
  el.textContent = text;
  el.classList.toggle('error', error);
}

/* Copies text and says so on the button; `blocked()` runs when the clipboard is off limits. */
export async function copyText(text, button, blocked) {
  try {
    await navigator.clipboard.writeText(text);
    button.textContent = 'Copied ✓';
  } catch {
    blocked();
  }
}

/* Asks first, then removes the made-up sample data. Resolves false if the user said no. */
export async function removeSampleData() {
  if (
    !confirm(
      'Remove the sample client, job, script and candidates?\n\nAnything you added yourself stays.',
    )
  )
    return false;
  await api('/api/setup/clear-sample', {});
  return true;
}

/* ───────── small pieces of markup the pages share ───────── */
/* A link that opens in a new tab. */
export const newTab = (href, label, cls = '') =>
  `<a ${cls ? `class="${cls}" ` : ''}href="${esc(href)}" target="_blank" rel="noopener">${label}</a>`;
/* An empty status line that a button's outcome is written into. */
export const statusP = (id, cls = 'inline-message') =>
  `<p id="${id}" class="${cls}" role="status"></p>`;
/* <option>s for a list; `value` and `label` read each item (both default to the item itself). */
export const options = (list, selected, value = x => x, label = value) =>
  list
    .map(
      x =>
        `<option value="${esc(value(x))}" ${value(x) === selected ? 'selected' : ''}>${esc(label(x))}</option>`,
    )
    .join('');
export const listItems = list => list.map(x => `<li>${esc(x)}</li>`).join('');

const ENTITIES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const esc = value => String(value ?? '').replace(/[&<>"']/g, ch => ENTITIES[ch]);

/* The morning auto-check: "07:00", 4 -> ["07:00", "10:00", "13:00", "16:00"], one to three hours
   apart. Times past midnight are dropped. */
export const autoTimes = (firstTime, count) => {
  const [h, m] = firstTime.split(':').map(Number);
  const gap = Math.max(60, Math.min(180, Math.floor(540 / Math.max(1, count - 1))));
  return Array.from({ length: count }, (_, k) => h * 60 + m + k * gap)
    .filter(x => x < 1440)
    .map(x => `${String(Math.floor(x / 60)).padStart(2, '0')}:${String(x % 60).padStart(2, '0')}`);
};

/* "13:05" -> "1:05 PM" */
export const fmt12 = t => {
  const [h, m] = t.split(':').map(Number);
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
};
