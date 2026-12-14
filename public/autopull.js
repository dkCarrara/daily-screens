/* A thin status line: when the app last checked for screens, what it found, and when it checks next. */
(async () => {
  if (/[?&]embed=1/.test(location.search)) return;
  try {
    if ((await (await fetch('/api/setup')).json()).hasSample) return; // sample data: the setup wizard comes first
    const st = await (await fetch('/api/autopull')).json();
    if (!st.config.enabled) return;
    const t = iso => new Date(iso).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
    const bar = document.createElement('div');
    bar.className = 'auto-bar';
    const draw = st => {
      const last = st.last,
        errs = (last?.results || []).filter(r => r.error),
        found = (last?.results || []).reduce((a, r) => a + r.found, 0);
      bar.classList.toggle('warn', errs.length > 0);
      bar.innerHTML = `<b>Auto-check on</b> · ${last ? `last checked ${t(last.when)}${found ? ` · ${found} new` : ' · nothing new'}` : 'waiting for the first check'}${st.next ? ` · next about ${t(st.next)}` : ''}${errs.length ? ` · <span class="auto-err">${errs[0].error.replace(/[<>&]/g, '')}</span>` : ''}`;
    };
    draw(st);
    document.querySelector('.topbar')?.after(bar);
    setInterval(async () => {
      try {
        draw(await (await fetch('/api/autopull')).json());
      } catch {}
    }, 120000); // local app only; never touches Ashby
  } catch {}
})();
