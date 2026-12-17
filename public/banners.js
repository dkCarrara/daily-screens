// The bars under the Today page's top bar (sample data, the Carrara Ashby nudge, the auto-check
// line), and two aids for presenting the app in a deck.
import { $, api, esc, removeSampleData } from './common.js';

function addBar(className, html) {
  const bar = document.createElement('div');
  bar.className = className;
  bar.innerHTML = html;
  $('.topbar')?.after(bar);
  return bar;
}

/* Shows a plain "this is sample data" bar until the user removes it. */
function sampleBar() {
  const bar = addBar(
    'sample-bar',
    '<span><b>You\'re looking at sample data</b> (the made-up client Pied Piper and two made-up candidates). Your own clients and screens are not affected.</span><a class="sample-cta" href="/setup">Set up my own →</a><button type="button">Remove sample data</button>',
  );
  bar.querySelector('button').addEventListener('click', async () => {
    try {
      if (!(await removeSampleData())) return;
    } catch {
      console.warn('[sample-bar] Could not remove the sample data.');
    }
    location.reload();
  });
}

/* Strongly recommends turning on Carrara Ashby until it is on. Not at Carrara? Hide it. */
async function carraraNudge() {
  try {
    if (localStorage.getItem('ds-hide-carrara-nudge') === '1') return;
  } catch {
    /* storage is off: the bar shows, as if never hidden */
  }
  try {
    if ((await api('/api/config')).carraraEnabled) return;
  } catch {
    return console.warn('[carrara-nudge] Could not check whether Carrara Ashby is on.');
  }
  const bar = addBar(
    'nudge-bar',
    '<span><b>Strongly recommended:</b> turn on <b>Carrara Ashby</b> so every write-up is kept as a note in our records. You preview and confirm each one.</span><a class="nudge-cta" href="/#tab=carrara">Set it up →</a><button type="button" class="nudge-hide">Not at Carrara</button>',
  );
  bar.querySelector('.nudge-hide').addEventListener('click', () => {
    try {
      localStorage.setItem('ds-hide-carrara-nudge', '1');
    } catch {
      console.warn(
        '[carrara-nudge] Could not remember "Not at Carrara"; it hides for this visit only.',
      );
    }
    bar.remove();
  });
}

/* Interviews the pull held back because it couldn't tell they were screens. One bar per client and
   interview name: Yes adds them (and remembers the name), No skips them from now on. */
async function heldBar() {
  let held;
  try {
    ({ held } = await api('/api/screen-check'));
  } catch {
    return console.warn('[held-bar] Could not load the interviews waiting for an answer.');
  }
  for (const g of held) {
    const who = g.screens
      .map(s => `${s.name} (${s.date}${s.time ? ', ' + s.time : ''})`)
      .join(', ');
    const bar = addBar(
      'nudge-bar held-bar',
      `<span><b>Is "${esc(g.interview || 'an interview with no name')}" a screen?</b> ${esc(g.client)}: ${esc(who)}. It isn't on your day until you say.</span><button type="button" data-answer="yes">Yes, it's a screen</button><button type="button" data-answer="no">No, skip these</button>`,
    );
    bar.addEventListener('click', async e => {
      const button = e.target.closest('button[data-answer]');
      if (!button) return;
      bar.querySelectorAll('button').forEach(b => (b.disabled = true));
      try {
        await api('/api/screen-check', {
          client: g.client,
          interview: g.interview,
          isScreen: button.dataset.answer === 'yes',
        });
        location.reload();
      } catch (err) {
        bar.querySelector('span').textContent = err.message;
        bar.querySelectorAll('button').forEach(b => (b.disabled = false));
      }
    });
  }
}

/* A thin status line: when the app last checked for screens, what it found, and when it checks next. */
async function autoCheckLine() {
  let st;
  try {
    st = await api('/api/autopull');
  } catch {
    return console.warn('[auto-check line] Could not load the auto-check status.');
  }
  if (!st.config.enabled) return;
  const t = iso => new Date(iso).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  const bar = addBar('auto-bar', '');
  const draw = ({ last, next }) => {
    const results = last?.results || [],
      errs = results.filter(r => r.error),
      found = results.reduce((a, r) => a + r.found, 0);
    bar.classList.toggle('warn', errs.length > 0);
    bar.innerHTML = `<b>Auto-check on</b> · ${last ? `last checked ${t(last.when)}${found ? ` · ${found} new` : ' · nothing new'}` : 'waiting for the first check'}${next ? ` · next about ${t(next)}` : ''}${errs.length ? ` · <span class="auto-err">${errs[0].error.replace(/[<>&]/g, '')}</span>` : ''}`;
  };
  draw(st);
  setInterval(async () => {
    try {
      draw(await api('/api/autopull'));
    } catch {
      console.warn('[auto-check line] Could not refresh the status line.');
    }
  }, 120000); // local app only; never touches Ashby
}

async function showBars() {
  if (/[?&]embed=1/.test(location.search)) return;
  let setup;
  try {
    setup = await api('/api/setup');
  } catch {
    return console.warn('[bars] Could not check for sample data.');
  }
  // With sample data, the sample bar shows and the setup wizard comes first.
  if (setup.hasSample) sampleBar();
  else await Promise.all([carraraNudge(), autoCheckLine(), heldBar()]);
}
showBars();

/* Deck: #glow=fill makes the Fill client Ashby button pulse and centers it. */
function glowFill() {
  if (new URLSearchParams(location.hash.slice(1)).get('glow') !== 'fill') return;
  const b = document.querySelector('[data-action="fill"]');
  if (!b || b.classList.contains('glow')) return;
  b.classList.add('glow');
  b.scrollIntoView({ block: 'center' });
}
new MutationObserver(glowFill).observe(document.documentElement, {
  childList: true,
  subtree: true,
});
addEventListener('hashchange', glowFill);
glowFill();

/* Deck tour: ?tour=1 puts numbered badges on what the presenter clicks. */
if (new URLSearchParams(location.search).get('tour') === '1') {
  const byText = (selector, test) => () =>
    [...document.querySelectorAll(selector)].find(el => test(el.textContent.trim()));
  const targets = [
    ['1', byText('h1,h2,h3', t => /today.s screens/i.test(t))],
    ['2', byText('button', t => t === 'Flipbook')],
    ['3', byText('button', t => t === 'Feedback prompts')],
    ['4', byText('button', t => t === 'Write up')],
  ];
  const layer = document.createElement('div');
  layer.className = 'tour-badges';
  document.body.appendChild(layer);
  const place = () => {
    layer.innerHTML = '';
    for (const [n, find] of targets) {
      const el = find(),
        r = el?.getBoundingClientRect();
      if (!r?.width) continue;
      const badge = document.createElement('span');
      badge.className = 'tour-badge';
      badge.textContent = n;
      let left = r.left - 34;
      if (n === '4') left = r.right + 8;
      else if (left < 4) {
        const range = document.createRange();
        range.selectNodeContents(el);
        left = range.getBoundingClientRect().right + 10;
      }
      badge.style.left = left + 'px';
      badge.style.top = r.top + r.height / 2 - 15 + 'px';
      layer.appendChild(badge);
    }
  };
  let raf = 0;
  const soon = () => {
    cancelAnimationFrame(raf);
    raf = requestAnimationFrame(place);
  };
  new MutationObserver(soon).observe(document.body, { childList: true, subtree: true });
  addEventListener('resize', soon);
  addEventListener('scroll', soon, true);
  soon();
}
