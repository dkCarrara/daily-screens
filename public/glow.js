/* Deck: ?#glow=fill makes the Fill client Ashby button pulse and centers it */
if (typeof MutationObserver !== 'undefined')
  (function glowFill() {
    const want = () => new URLSearchParams(location.hash.slice(1)).get('glow') === 'fill';
    const apply = () => {
      if (!want()) return;
      const b = document.querySelector('[data-action="fill"]');
      if (!b || b.classList.contains('glow')) return;
      b.classList.add('glow');
      b.scrollIntoView({ block: 'center' });
    };
    if (typeof MutationObserver !== 'undefined')
      new MutationObserver(apply).observe(document.documentElement, {
        childList: true,
        subtree: true,
      });
    if (typeof addEventListener !== 'undefined') addEventListener('hashchange', apply);
    apply();
  })();

/* Deck tour: ?tour=1 puts numbered badges on what the presenter clicks */
if (
  typeof MutationObserver !== 'undefined' &&
  new URLSearchParams(location.search).get('tour') === '1'
)
  (function tourBadges() {
    const targets = [
      [
        '1',
        () =>
          [...document.querySelectorAll('h1,h2,h3')].find(h =>
            /today.s screens/i.test(h.textContent),
          ),
      ],
      [
        '2',
        () =>
          [...document.querySelectorAll('button')].find(b => b.textContent.trim() === 'Flipbook'),
      ],
      [
        '3',
        () =>
          [...document.querySelectorAll('button')].find(
            b => b.textContent.trim() === 'Feedback prompts',
          ),
      ],
      [
        '4',
        () =>
          [...document.querySelectorAll('button')].find(b => b.textContent.trim() === 'Write up'),
      ],
    ];
    const layer = document.createElement('div');
    layer.className = 'tour-badges';
    document.body.appendChild(layer);
    const place = () => {
      layer.innerHTML = '';
      for (const [n, find] of targets) {
        const el = find();
        if (!el) continue;
        const r = el.getBoundingClientRect();
        if (!r.width) continue;
        const b = document.createElement('span');
        b.className = 'tour-badge';
        b.textContent = n;
        let left = r.left - 34;
        if (n === '4') left = r.right + 8;
        else if (left < 4) {
          const rg = document.createRange();
          rg.selectNodeContents(el);
          const tr = rg.getBoundingClientRect();
          left = tr.right + 10;
        }
        b.style.left = left + 'px';
        b.style.top = r.top + r.height / 2 - 15 + 'px';
        layer.appendChild(b);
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
  })();
