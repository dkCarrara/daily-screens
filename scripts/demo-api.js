/* The live demo's pretend server. It stands in for the local app's /api/* calls so the real pages work in a browser with made-up
   data. Everything lives in this browser (localStorage) and nothing is sent anywhere. "Reset demo" puts it all back. */
(() => {
  const KEY = 'ds-demo-v2',
    real = window.fetch.bind(window);
  const pad = n => String(n).padStart(2, '0'),
    fmt = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const today = () => fmt(new Date()),
    plus = n => {
      const d = new Date();
      d.setDate(d.getDate() + n);
      return fmt(d);
    };
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const slug = s =>
    String(s || '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 40);
  let D, S, rules; // rules: the real app's pure modules (lib/screen-status, lib/request-checks)
  const save = () => {
    try {
      localStorage.setItem(KEY, JSON.stringify(S));
    } catch {}
  };
  const init = () => ({
    clients: structuredClone(D.clients),
    jobs: structuredClone(D.jobs),
    prompts: structuredClone(D.prompts),
    scripts: structuredClone(D.scripts),
    candidates: D.candidates.map(c => ({
      ...structuredClone(c),
      screenDate: plus(c.dayOffset || 0),
      checklist: {},
    })),
    config: {
      carraraEnabled: false,
      connectionMode: 'connector',
      connectorPrefix: 'mcp__claude_ai_Ashby_Official',
      autoSave: false,
      recruiter: '',
      noteTakerName: 'Granola',
      noteTakerPrefix: 'mcp__claude_ai_Granola',
      chromePort: 9333,
      setupDone: true,
      addOnPull: true,
    },
    auto: {
      enabled: true,
      times: ['07:00', '10:00', '13:00', '16:00'],
      weekdaysOnly: true,
      tomorrowAfter: '15:00',
      openRobotChrome: true,
    },
    afterCall: { fetch: true, draft: true },
  });
  const ready = (async () => {
    const [status, checks] = await Promise.all([
      import('/lib/screen-status.mjs'),
      import('/lib/request-checks.mjs'),
    ]);
    rules = { ...status, ...checks };
    D = await (await real('/demo-data.json')).json();
    try {
      S = JSON.parse(localStorage.getItem(KEY) || 'null');
    } catch {
      S = null;
    }
    if (!S || S.v !== D.version) {
      S = init();
      S.v = D.version;
      save();
    }
  })();
  window.__demoReset = () => {
    try {
      localStorage.removeItem(KEY);
    } catch {}
    location.href = '/';
  };

  const clientRoles = () => {
    const m = {};
    for (const c of S.candidates)
      if (c.client && c.role) (m[c.client] ??= []).includes(c.role) || m[c.client].push(c.role);
    return m;
  };
  const publicConfig = () => ({ ...S.config, afterCall: S.afterCall, hasKey: false, keyLast4: '' });
  const cand = id => S.candidates.find(c => c.id === id);
  const view = c => ({ ...c, demo: false });
  const sortKey = c => (c.screenDate || '') + (c.time || '');
  const err = (m, status = 400) => [status, { error: m }];
  /* The same status rules as the real app: every change goes through changeStatus. */
  const changeStatus = (c, to) => Object.assign(c, rules.changeStatus(c, to));
  const real_ = () => S.clients.filter(c => !c.sample && c.key !== 'carrara');
  const draftFor = c => {
    if (c.writeup) return c.writeup;
    const p = S.prompts.find(p => p.slug === c.promptSlug);
    const heads =
      (p?.instructions.split(/^## Output\s*$/m)[1] || '')
        .match(/^## .+$/gm)
        ?.map(h => h.slice(3)) || D.headings;
    return heads
      .map(
        h =>
          `## ${h}\n${/Recommendation/.test(h) ? '(you pick)' : `(Demo) The drafted answer for ${c.firstName} would appear here, written from the transcript.`}`,
      )
      .join('\n\n');
  };

  async function route(method, path, b) {
    const q = path.replace(/^\/api\//, '');
    // ---------- reads ----------
    if (method === 'GET') {
      if (q === 'day')
        return [
          200,
          {
            date: today(),
            candidates: S.candidates
              .slice()
              .sort((a, b) => sortKey(a).localeCompare(sortKey(b)))
              .map(view),
          },
        ];
      if (q === 'config') return [200, publicConfig()];
      if (q === 'clients') return [200, S.clients];
      if (q === 'jobs') return [200, { jobs: S.jobs }];
      if (q === 'prompts')
        return [200, { prompts: S.prompts, houseRules: D.houseRules, clientRoles: clientRoles() }];
      if (q === 'scripts') return [200, { scripts: S.scripts }];
      if (q.startsWith('scripts/')) {
        const s = S.scripts.find(x => x.slug === q.slice(8));
        return s ? [200, { text: s.text }] : err('Script not found.', 404);
      }
      if (q === 'carrara/log') return [200, []];
      if (q.startsWith('window/')) return [200, { open: true, signedIn: true }];
      if (q.startsWith('day/fetch/'))
        return [
          200,
          {
            running: false,
            completed: 0,
            total: 0,
            message: "Demo: the real app reads your client's Ashby here.",
          },
        ];
      if (q === 'calendar')
        return [
          200,
          {
            today: today(),
            screens: S.candidates.map(c => ({
              id: c.id,
              name: c.name,
              client: c.client,
              role: c.role,
              date: c.screenDate,
              time: c.time || '',
              status: c.status,
              hasTranscript: !!(c.transcript || '').trim(),
              hasWriteup: !!(c.writeup || '').trim(),
              sample: false,
            })),
          },
        ];
      if (q === 'autopull') {
        const n = new Date(Date.now() + 3600e3);
        return [
          200,
          {
            config: S.auto,
            afterCall: S.afterCall,
            last: {
              when: new Date().toISOString(),
              slot: '07:00',
              results: [{ key: 'pied-piper', name: 'Pied Piper', found: 0, error: null }],
            },
            next: n.toISOString(),
            running: false,
          },
        ];
      }
      if (q === 'setup')
        return [
          200,
          {
            done: true,
            hasSample: S.clients.some(c => c.sample),
            clients: real_(),
            counts: { scripts: S.scripts.length, prompts: S.prompts.length, jobs: S.jobs.length },
            recruiter: S.config.recruiter || '',
            noteTakerName: S.config.noteTakerName,
            platform: 'demo',
            version: D.version,
          },
        ];
      if (q.startsWith('carrara/preview/')) {
        const c = cand(q.split('/').pop());
        if (!c || !c.writeup) return err('Write a draft before saving.');
        return [
          200,
          {
            name: c.name,
            linkedInUrl: c.linkedin,
            email: c.email,
            role: c.role,
            client: c.client,
            date: c.screenDate,
            recruiter: S.config.recruiter || 'You',
            writeup: c.writeup,
            confirmationToken: 'demo',
          },
        ];
      }
      return err('Not available in the demo.', 404);
    }
    // ---------- writes ----------
    if (q.startsWith('state/')) {
      const c = cand(q.slice(6));
      if (!c) return err('Candidate not found.', 404);
      Object.assign(c, rules.screenEdit(c, b));
      save();
      return [200, view(c)];
    }
    if (q === 'transcript') {
      const c = cand(b.id);
      if (!c) return err('Candidate not found.', 404);
      await sleep(1200);
      const t =
        c.transcript ||
        D.candidates.find(x => x.id === 'riley')?.transcript ||
        'Microphone: Hi.\n\nSystem audio: Hello.';
      c.transcript = t;
      c.transcriptSource = 'Granola (demo)';
      if (c.status === 'Scheduled') changeStatus(c, 'Screened');
      save();
      return [200, { chars: t.length, text: t }];
    }
    if (q === 'writeup') {
      const c = cand(b.id);
      if (!c) return err('Candidate not found.', 404);
      if (!(c.transcript || '').trim()) return err('Load a transcript first.');
      await sleep(2600);
      const t = draftFor(c);
      c.writeup = t;
      if (c.status !== 'In Ashby') changeStatus(c, 'Drafted');
      save();
      return [200, { text: t }];
    }
    if (q === 'fill-ashby') {
      const c = cand(b.id);
      if (!c || !(c.writeup || '').trim()) return err('Write a draft first.');
      await sleep(1800);
      const heads = (c.writeup.match(/^## .+$/gm) || []).map(h => h.slice(3));
      c.fillResult = {
        filled: heads.filter(h => !/Recommendation/i.test(h)),
        skipped: heads
          .filter(h => /Recommendation/i.test(h))
          .map(h => h + ' (left for you, never filled)'),
        notes: [
          "DEMO: nothing was typed anywhere. In the real app this types into your client's Ashby form in Robot Chrome and never clicks Submit. You read it, then you submit it.",
        ],
      };
      if (c.status !== 'In Ashby') changeStatus(c, 'Filled');
      save();
      return [200, c.fillResult];
    }
    if (q === 'day/fetch') {
      await sleep(1500);
      return [200, { date: today(), candidates: S.candidates.map(view) }];
    }
    if (q.startsWith('window/')) return [200, { open: true, signedIn: true }];
    if (q === 'config') {
      const { apiKey, ...patch } = rules.settingsPatch(b); // the demo never keeps a key
      Object.assign(S.config, patch);
      save();
      return [200, publicConfig()];
    }
    if (q === 'autopull') {
      if ('times' in b)
        S.auto.times = (Array.isArray(b.times) ? b.times : String(b.times).split(/[,\s]+/)).filter(
          Boolean,
        );
      for (const k of ['enabled', 'weekdaysOnly', 'openRobotChrome'])
        if (k in b) S.auto[k] = !!b[k];
      if (b.afterCall) S.afterCall = { ...S.afterCall, ...b.afterCall };
      save();
      return route('GET', '/api/autopull');
    }
    if (q.startsWith('prompts/')) {
      const sl = q.slice(8);
      const i = S.prompts.findIndex(p => p.slug === sl);
      const v = {
        ...(S.prompts[i] || {}),
        slug: sl,
        name: b.name,
        client: b.client,
        roles: b.roles,
        instructions: b.instructions,
        reference: b.reference || '',
      };
      if (i < 0) S.prompts.push(v);
      else S.prompts[i] = v;
      save();
      return [200, { ok: true }];
    }
    if (q.startsWith('scripts/')) {
      const sl = q.slice(8);
      const s = S.scripts.find(x => x.slug === sl);
      if (s) s.text = b.text;
      save();
      return [200, { ok: true }];
    }
    if (q === 'carrara/test') return [200, { ok: true }];
    if (q === 'carrara/save') {
      const c = cand(b.id);
      if (c) {
        c.savedToCarrara = true;
        c.carraraUrl = '#';
        save();
      }
      return [200, { candidateId: 'demo', url: '#' }];
    }
    // ---------- setup wizard ----------
    if (q === 'setup/candidate') {
      const c = S.clients.find(x => x.name === b.client);
      if (!c) return err('Choose a client.');
      const name = String(b.name || '').trim();
      if (!name) return err('Enter the candidate name.');
      const role = String(b.role || '');
      const parts = name.split(/\s+/);
      const id = slug(name) + '-' + Math.random().toString(36).slice(2, 6);
      const k = `${c.key}-${slug(role)}`;
      S.candidates.push({
        id,
        name,
        firstName: parts[0],
        lastInitial: (parts.at(-1) || '')[0] || '',
        time: String(b.time || '—').slice(0, 20),
        timeRange: String(b.time || '').slice(0, 40),
        title: role,
        company: String(b.company || ''),
        recentCompany: String(b.company || ''),
        city: String(b.city || ''),
        location: String(b.city || ''),
        email: null,
        phone: null,
        source: 'Added by hand',
        linkedin: null,
        linkedinSource: 'resume',
        ashby: null,
        summary: '',
        experience: [],
        education: [],
        skills: [],
        extra: String(b.resume || ''),
        role,
        scriptSlug: k,
        promptSlug: k,
        briefingUrl: 'https://app.ashbyhq.com/interview-briefings/demo',
        client: c.name,
        interview: 'Initial Phone Screen',
        screenDate: /^\d{4}-\d{2}-\d{2}$/.test(b.date || '') ? b.date : today(),
        live: true,
        status: 'Scheduled',
        transcript: '',
        writeup: '',
        checklist: {},
      });
      save();
      return [200, { id }];
    }
    if (q === 'setup/clear-sample') {
      S.clients = S.clients.filter(c => !c.sample);
      S.jobs = S.jobs.filter(j => S.clients.some(c => c.name === j.client));
      S.prompts = S.prompts.filter(p => S.clients.some(c => c.name === p.client));
      S.scripts = S.scripts.filter(s => S.clients.some(c => c.name === s.client));
      S.candidates = S.candidates.filter(c => !c.sampleCandidate);
      save();
      return [200, { ok: true }];
    }
    return err('Not available in the demo.', 404);
  }

  window.fetch = async (url, opts = {}) => {
    const u = new URL(typeof url === 'string' ? url : url.url, location.href);
    if (!u.pathname.startsWith('/api/')) return real(url, opts);
    await ready;
    const method = (opts.method || 'GET').toUpperCase();
    let body = {};
    try {
      body = opts.body ? JSON.parse(opts.body) : {};
    } catch {}
    /* The real rules throw their plain message (with a status), as the real server sends it. */
    const [status, data] = await route(method, u.pathname, body).catch(e => [
      e.status || 400,
      { error: e.message },
    ]);
    return new Response(JSON.stringify(data), {
      status,
      headers: { 'Content-Type': 'application/json' },
    });
  };

  // A bar so nobody mistakes this for the real thing.
  const bar = () => {
    if (document.getElementById('ds-demo-bar')) return;
    const el = document.createElement('div');
    el.id = 'ds-demo-bar';
    el.innerHTML =
      '<span><b>LIVE DEMO</b> · made-up people, nothing is saved or sent anywhere. The real app runs on your own laptop.</span><a href="https://github.com/dkCarrara/daily-screens" target="_blank" rel="noopener">Get the real app</a><button type="button">Reset demo</button>';
    el.querySelector('button').onclick = () => window.__demoReset();
    document.body.appendChild(el);
    document.body.style.paddingBottom = '46px';
  };
  const css = document.createElement('style');
  css.textContent =
    '#ds-demo-bar{position:fixed;left:0;right:0;bottom:0;z-index:9999;display:flex;gap:16px;align-items:center;background:#2E2B2B;color:#f5f1ea;padding:10px 22px;font:14px system-ui,sans-serif}#ds-demo-bar span{flex:1}#ds-demo-bar b{background:#EB4C18;color:#fff;border-radius:6px;padding:2px 8px;margin-right:6px;letter-spacing:.06em}#ds-demo-bar a{color:#ffd9cb;font-weight:700}#ds-demo-bar button{background:#fff;color:#2E2B2B;border:0;border-radius:8px;padding:6px 12px;font-weight:700;cursor:pointer}';
  document.head.appendChild(css);
  if (document.body) bar();
  else document.addEventListener('DOMContentLoaded', bar);
})();
