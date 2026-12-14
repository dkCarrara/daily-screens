/* Strongly recommends turning on Carrara Ashby until it is on. Not at Carrara? Hide it. */
(async () => {
  if (/[?&]embed=1/.test(location.search)) return;
  try {
    if (localStorage.getItem('ds-hide-carrara-nudge') === '1') return;
  } catch {}
  try {
    if ((await (await fetch('/api/setup')).json()).hasSample) return; // sample data: the setup wizard comes first
    const config = await (await fetch('/api/config')).json();
    if (config.carraraEnabled) return;
    const bar = document.createElement('div');
    bar.className = 'nudge-bar';
    bar.innerHTML =
      '<span><b>Strongly recommended:</b> turn on <b>Carrara Ashby</b> so every write-up is kept as a note in our records. You preview and confirm each one.</span><a class="nudge-cta" href="/#tab=carrara">Set it up →</a><button type="button" class="nudge-hide">Not at Carrara</button>';
    document.querySelector('.topbar')?.after(bar);
    bar.querySelector('.nudge-hide').addEventListener('click', () => {
      try {
        localStorage.setItem('ds-hide-carrara-nudge', '1');
      } catch {}
      bar.remove();
    });
  } catch {}
})();
