/* Shows a plain "this is sample data" bar until the user removes it. */
(async () => {
  if (/[?&]embed=1/.test(location.search)) return;
  try {
    const st = await (await fetch('/api/setup')).json();
    if (!st.hasSample) return;
    const bar = document.createElement('div');
    bar.className = 'sample-bar';
    bar.innerHTML =
      '<span><b>You\'re looking at sample data</b> (the made-up client Pied Piper and two made-up candidates). Your own clients and screens are not affected.</span><a class="sample-cta" href="/setup">Set up my own →</a><button type="button">Remove sample data</button>';
    document.querySelector('.topbar')?.after(bar);
    bar.querySelector('button').addEventListener('click', async () => {
      if (
        !confirm(
          'Remove the sample client, job, script and candidates?\n\nAnything you added yourself stays.',
        )
      )
        return;
      await fetch('/api/setup/clear-sample', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: '{}',
      });
      location.reload();
    });
  } catch {}
})();
