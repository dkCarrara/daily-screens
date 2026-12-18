# Daily Screens: notes for Claude Code

This is a small local app (Node 20+, no hosting) for a recruiter's phone-screen day. The person using it may be new to
local apps, so explain plainly and do the work for them.

## Starting it
- Mac: `./start.command`. Windows: `start.bat`. Both install packages if needed, open the page, and run the app.
- The port is saved in `data/config.local.json` as `{"port": N}`. The first time, pick a free port, save it there (`mkdir -p data` first), and
  tell the user the address. Reuse it every time so their bookmark keeps working.
- If the user says "start Daily Screens", run the launcher (in the background if you are in a Claude Code session, and
  say the app stops when they quit Claude Code; the launcher file keeps working without it).
- Offer once to put a shortcut to the launcher on their Desktop. Create it yourself so Mac doesn't block it.
- Auto-start at login is optional. Ask before setting it up (Mac: a launchd agent; Windows: Task Scheduler).

## First run and settings
- On first run the app opens a **Get started** wizard at `/setup` (you: name, client, connect their Ashby, job, script, feedback
  form questions, first screen). Walk the user through it; offer to do any step for them.
- **Settings** (top bar) is where settings live: each client has its own page (color, Ashby connection) and each job sits
  under its client (script, feedback form questions). Robot Chrome is set up there with **Connect Ashby**, not from the top bar.
- If the user asks you to connect a client's Ashby: `POST /api/window/<client-key>/open` on the running app opens Robot Chrome
  (a separate Chrome window). They sign in to that client's Ashby themselves. Never type their password.
- The setup API creates things from plain answers; use it instead of editing JSON by hand. The app runs on the port in
  `data/config.local.json`; all calls are `POST` with a JSON body to `http://localhost:<port>`:
  - `/api/setup/me` `{recruiter, noteTakerName}`
  - `/api/setup/client` `{name, color: "#RRGGBB"}` (returns the client, including its `key`)
  - `/api/setup/client-brand` `{client, color: "#RRGGBB", logoUrl: "https://…"}` (sets or changes a client's color and logo)
  - `/api/setup/job` `{client: "<client name>", title, needs: "one per line", summary}`
  - `/api/setup/script` `{client, role, text}` (role = the job title; `[name]`, `[company]`, `[city]` fill per candidate)
  - `/api/setup/prompt` `{client, role, fields: "Ashby form question titles, one per line", rules}`
  - `/api/setup/candidate` `{client, role, name, time, company, city, resume}` (adds a screen by hand)
  - `/api/setup/remove-client` `{client, confirm}`: without `confirm:true` it only reports what would be removed (jobs, scripts, prompts, and how many saved screens stay). With it, it removes the client and its jobs, scripts and prompts, and keeps a copy in `data/removed/`. Saved screens and write-ups stay. Carrara can't be removed. Always show the user what would go and get their yes first.
  - `/api/setup/clear-sample` removes the made-up sample data (the Pied Piper client, its job, script, prompt and the two sample candidates; anything the user added stays). The app also shows a "Remove sample data" bar and button. If the user says "delete the sample data", call this, `/api/setup/finish` marks setup done.
  The app reads its files on every request, so changes show up when the user refreshes. No restart needed.
- If the user pastes their client, job, script and form questions into Claude Code, do all of it through these calls, then tell
  them what you created and to click **Connect Ashby** on the Settings page.

## Finding a client's logo and color
- When you add a client, find its logo and brand color yourself. Don't ask the user for them.
- Look at the client's public website (the user may give it, or search). Logo: the header logo image, else the `og:image`, else the
  favicon; pick a direct `https` link to a PNG, SVG, JPG or WebP. Color: the `theme-color` meta tag, else the main button/brand color.
  Use a color that is dark enough for white text; if the brand color is very light, use a darker shade of it.
- Send both to `/api/setup/client` (when creating) or `/api/setup/client-brand` (later). The app downloads the logo itself.
  If `logoFound` comes back false, try one other link, then stop.
- **Defaults if you can't find them:** color `#2563EB`, no logo (the app shows the client's first letter). Say plainly that you
  used defaults so the user can fix them. Use only public pages. Never sign in anywhere to get a logo.

## Getting today's screens and transcripts working
Two different things, with different needs. Explain them plainly and do the checking for the user.

**1. "Get today's screens" (fills Today from a client's Ashby).** No connector and **no calendar needed.**
- How it builds the flipbook's candidate profile: Robot Chrome opens the client's Ashby **Upcoming** page (`/home/upcoming`) and takes the
  interviews under Today (and Tomorrow if asked). For each one it opens that interview's **briefing** page and its **résumé** page, copies the
  visible text and links, and Claude (no connectors, text only) turns that into the candidate: name, role, time, experience, education,
  skills. It never invents facts. LinkedIn, email and the Ashby profile link come from links on those pages. A screen with no résumé text is
  marked "no résumé on file". The script is matched by client + role, and [name], [company] and [city] fill in per candidate.
- So it sees whatever **that client's Ashby shows the signed-in user** under Upcoming. A calendar (including Reclaim-copied events on a
  Carrara calendar) is not read. If a screen isn't in the client's Upcoming, add it by hand.
- It needs the client's Ashby connected in Robot Chrome (Settings → the client → **Connect Ashby**, then they sign in) and the
  user's Claude Code signed in. That's all.
- **Only screens become screens** (`lib/screen-check.mjs`). Claude also reads the interview's own name. Debriefs, onsites, panels and similar are skipped (rows saying "Debrief" before any page opens); names with "screen" go through; anything else is held in `data/held-screens.json` and Today asks "Is <name> a screen?" (`GET`/`POST /api/screen-check`). Answers are remembered per client (`screenInterviews`, `notScreenInterviews` in `clients.json`). Nothing held goes to Carrara until the recruiter says Yes. Never loosen this to "everything on Upcoming".
- Which day a screen belongs to comes from its row: rows after tomorrow carry their own date, today's and tomorrow's come from the heading, past rows ("14h ago") and rows with no clear day are skipped. Never guess a day. "Include tomorrow" reads up to the next weekday (a Friday check also reads Monday).
- If it fails: check Robot Chrome is open and signed in (`GET /api/window/<client-key>`), and that Claude Code works (`claude -p "hi"`).
- It only works for Ashby clients. Other ATSs: see "Other applicant tracking systems". Adding a screen by hand always works.

**2. Transcripts from a note-taker (Granola or similar). Optional.** This does use a connector. Pasting a transcript always works.
- The connector must be added to the user's own Claude account first. **You cannot sign in for them.** Tell them: in claude.ai go to
  Settings → Connectors, add their note-taker, and click Connect/Allow. (In Claude Code, `/mcp` also shows connectors that need signing in.)
  Whether they can add it depends on their Claude plan and their company's admin settings. If the option is missing, say so and
  point them to their admin.
- Then check it's visible to Claude Code: list the available tools or run `claude mcp list`. Connector tools are named
  `mcp__claude_ai_<Name>__...`. The prefix is `mcp__claude_ai_<Name>` (for example `mcp__claude_ai_Granola`).
- Save it in the app: `POST /api/config {"noteTakerName": "Granola", "noteTakerPrefix": "mcp__claude_ai_Granola"}`.
- Test it with the user on one real call: Write up tab → **Fetch transcript**. If it can't find the meeting, say what it searched for
  (name and date) and offer to have them paste the transcript instead.

**3. Saving write-ups to Carrara's own Ashby — STRONGLY RECOMMENDED for Carrara staff.** This is the team's record of every write-up, so it
outlives anyone's laptop. It is separate from filling a client's feedback form. Each write-up goes in as a **note** on the candidate
in Carrara's Ashby (the candidate is created if needed). It is **not** a custom feedback form. The user previews and confirms every save.
Nothing is sent without their confirmation, with one exception that is part of the standard flow: **when Today is pulled from a client's Ashby (or a
screen is added by hand), the candidate is added to Carrara's Ashby automatically** with their LinkedIn, email and a résumé note (setting
`addOnPull`, on by default). The **write-up** goes in later, as a note, only after they preview and confirm. Encourage them to set it up, and offer to walk them through it:
- Pick how to reach Carrara's Ashby: the Ashby connector in their own Claude account (set `connectorPrefix`, for example
  `mcp__claude_ai_Ashby_Official`; they connect **Ashby (Official)** once in claude.ai, Settings, Connectors, and click Allow themselves), or an API key from a Carrara admin.
- **Never ask for the API key in chat and never type it.** Have them paste it into the **Carrara Ashby** page themselves.
- Set their name as the recruiter (`recruiter`), turn the switch on (`carraraEnabled`), click **Test connection** (`POST /api/carrara/test`),
  then do one preview save together so they see exactly what goes in as a note. Never send without their confirmation.
- Until it's on, the app shows a "Strongly recommended" bar at the top. Someone outside Carrara can click "Not at Carrara" to hide it.

## How feedback gets into a client's Ashby
- **One way is built: Robot Chrome (Playwright).** A second Chrome window driven by Playwright, signed in with the user's own login. It needs
  nothing from the client. It never submits; the user reviews and submits.
- **Not built:** a client's own Ashby API key. The client's admin would have to create it, and Ashby's API may submit instead of leaving a draft.
  Only add it if it can keep every safety rule (never submit for them, never fill scores or the overall recommendation, never overwrite a
  filled field) and say plainly if it can't. Keys are pasted into the app's own settings page by the user, never into chat.
- **The Ashby connector (MCP) is not a way to fill a client's form.** It reaches the Ashby that the user's own Claude account is connected to,
  which is Carrara's own, so it is only for the Carrara Ashby record. Don't offer it for a client.
- The Fill button is labeled with the method in use ("Fill with Robot Chrome"). Keep it that way.

## Other applicant tracking systems (Greenhouse, Lever, Workday, …)
- **Auto-fill and day-fetch are built for Ashby only.** The flipbook, write-ups, Settings and copying a write-up by hand work
  with any ATS. A client's `ats` field in `data/clients.json` says which system it uses (`ashby` by default).
- If a client uses another ATS, the user needs Claude Code (you) to add support. Do it like this:
  1. Ask which ATS and which feedback form. Have them connect the client's login in Robot Chrome and open a feedback form.
  2. Inspect the open form with Playwright (read-only) and work out how its fields are built.
  3. Write an adapter next to `lib/ashby-fill.mjs`. The Ashby-specific parts are: the `.input-wrapper` / `.ProseMirror` selectors,
     the Submit-button detection in `markOpenForm`, the `app.ashbyhq.com` URL checks in `lib/client-window.mjs`
     (`ashbyUrl`), `lib/day-fetch.mjs`, and the UI wording.
  4. Keep every safety rule: never click Submit, never fill scores or the overall recommendation, never overwrite a filled field.
  5. Route to the new adapter by `client.ats` in `lib/routes.mjs` (`fillTarget` and the `/api/fill-ashby` route), and lift the "built for Ashby" guard for that ATS only.
  6. Test on a throwaway or test form, never a real candidate, and show the user before finishing.
- Until that's done, the Fill button explains this plainly. The user can still copy the write-up in by hand.

## Their data and updates
- **Their data lives in `data/`** (clients, jobs, scripts, prompts, screens, transcripts, write-ups, settings). Git ignores it, so
  updates never touch it and it can never be committed by accident. The repo ships sample data in `sample-data/`; on first start the
  app copies it into `data/` (it never overwrites what's there). Don't edit `sample-data/` for the user's own stuff.
- Everything runs from this folder, so don't move or delete it. **To back up, copy the `data/` folder.** Suggest they do that now
  and then. To move to a new laptop, install fresh and copy `data/` across.
- Sensitive, and why it matters: `data/` holds candidate résumés, transcripts and write-ups; `data/config.local.json` may hold an
  API key. Treat the folder like candidate records. Never paste its contents into chat, an issue or a public repo.
- The Robot Chrome sign-ins (a client's Ashby login) live **outside** this folder, in the user's profile folder
  (Mac: `~/Library/Application Support/daily-screens/`). Deleting that folder signs them out.
- To update: `git pull`. Their data is untouched, so there is nothing to save first. If this folder came from a ZIP (no `.git`),
  download the new ZIP and copy their old `data/` folder into it.
- Never click Submit in Ashby, never fill Overall Recommendation or scores, never overwrite a filled field.

## Auto-check: the morning pull (ask at install)
- The app can read each Ashby client's Upcoming page by itself a few times a day, so screens and résumés are ready before the
  recruiter asks. **During setup, ask the user two things and save their answers:** "What time should I first check each morning?
  (default 7:00 AM)" and "How many checks a day? (default 4)". Spread them at least an hour apart (for example 7:00, 10:00, 1:00,
  4:00) and save with `POST /api/autopull {"enabled": true, "times": ["07:00","10:00","13:00","16:00"], "weekdaysOnly": true}`.
- Each check runs a random 0 to 10 minutes after its set time, fresh every day, so the 7:00 check lands anywhere from 7:00 to 7:10.
  Weekdays only by default. Runs after 3:00 PM also read Tomorrow. If the laptop was asleep, only the latest missed check runs on wake.
- It only works while the app is running and the laptop is awake. **Offer to start the app at login** (ask first; it's a login item):
  `npm run autostart` turns it on, `npm run autostart off` turns it off, `npm run autostart status` shows which. Mac uses launchd. The
  Windows version uses Task Scheduler and has not been tested on a real Windows machine, so say so.
- It opens Robot Chrome itself if it's closed. If a client's Ashby sign-in has expired it skips that client, shows the reason in the status
  line at the top of the app, and sends a Mac notification. Fix it with Settings → **Connect Ashby**.
- To change it later (for example "make my morning check 6:30"), call `POST /api/autopull` again. `GET /api/autopull` shows the settings,
  the last result and the next run. Keep the minimum spacing and the daily cap; don't add faster or extra checks.

## After each call: transcript and draft, automatically
- About 10 minutes after a screen's call ends (its end time, else start + 45 minutes), the app looks for the transcript in the user's note-taker
  and, if it finds it, drafts the feedback for them to **review**. It never touches Ashby and sends nothing anywhere. It only looks at today and yesterday,
  tries at most 6 times 10 minutes apart, handles at most 3 screens per pass, and skips sample screens and screens that already have a write-up.
- Ask during setup (it's two checkboxes in the setup page): "Fetch my transcript after each call?" and "Draft my feedback for me to review?"
  Save with `POST /api/autopull {"afterCall": {"fetch": true, "draft": true}}`. Warn them it uses a little of their Claude plan per screen.
- **Before drafting, a check:** Claude (Haiku, no tools) reads only the opening of the transcript and says whether it is a screen with that candidate. Not a screen: status **Not a screen**, no draft. Unsure (or Claude unreachable): nothing is drafted until the recruiter decides. Keep this fail-safe.
- It needs the note-taker connector (see "Getting today's screens and transcripts working") and a feedback prompt for the client and job.
  If either is missing, the screen says so in plain words. If it can't find a transcript it says so and keeps trying a few more times, then stops.

## Code standards (Carrara engineering standards for AI coding agents)
- Follow Carrara's `carrara-agent-standards.md`. Keep code readable: format with `npx prettier@3.10.3 --write <files>` (style in `.prettierrc.json`); no minified one-liners.
- A screen has **one status** from `lib/screen-status.mjs`; change it only through `changeStatus`. Don't add true/false progress flags. `No show`, `Rescheduled` and `Not a screen` are screens that didn't happen: nothing is fetched, drafted, filled or counted as held for them.
- Scripts, prompts and jobs are matched **within the screen's own client** (`lib/role-match.mjs`). Anything touching client separation ships with a test in `test/client-separation.test.mjs` that proves the cross-client case is refused.
- Every write to Carrara's Ashby calls `auditCarrara` (`lib/carrara-ashby.mjs`): ids and outcomes only, never names or note text.
- Environment settings are listed in `.env.example`. Secrets never go there.
- Where things live: `server.mjs` only wires routes (plus the local-only guard, CSP and JSON plumbing). API routes: `lib/routes.mjs` (day, screen, Fill, windows, scripts, settings), `lib/setup-routes.mjs` (`/api/setup/*`), and the `carraraRoutes` / `autoCheckRoutes` at the end of `lib/carrara-ashby.mjs` and `lib/scheduler.mjs`; each returns `undefined` for paths it doesn't own. Shared plumbing (data files, settings, `logBackgroundError`, `findClient`; it re-exports `fail`) is `lib/store.mjs`. Pure rules (no files, no clock; the public demo imports them too): `lib/screen-status.mjs` (status, a screen's edits, screen view, Carrara status), `lib/role-match.mjs`, `lib/screen-check.mjs` (is it a screen: interview names, the transcript check), and `lib/request-checks.mjs` (`fail`, the declarative `pick` checker and its field rules, which settings the browser may change). Check request bodies with `pick`, keeping each error message word for word. One module per feature: `claude.mjs` (CLI, sign-in, connectors), `writeup.mjs` (prompts, transcript, after-call), `clients.mjs` (add, brand/logo, remove, sample data), `day-fetch.mjs`, `ashby-fill.mjs`, `client-window.mjs`, `carrara-ashby.mjs`, `scheduler.mjs`, `doctor.mjs`. Browser code is ES modules in `public/`: `common.js` (shared helpers and small markup pieces: `newTab`, `statusP`, `options`, `listItems`), `app.js` (Today page, its click maps), `flipbook.js`, `writeup.js`, `prompts.js`, `banners.js`, `calendar.js` + `metrics.js`, and `setup.js` (wizard, plus the client-look preview and check-times preview Settings reuses) + `settings.js` (Settings, doctor panel).
- Keep files under about 400 lines. Put new self-contained logic in a new module named in business words, not in a utils file.
- Background work logs failures with `logBackgroundError(tag)`: never an empty catch, never candidate data in a log.

## Testing without touching anyone's Ashby
- **`npm run verify` before every release.** It copies the working tree to a fresh temp folder with empty `data/`, runs it with a pretend `claude` (`test/mock-bin/claude`, steered by a JSON control file), and walks a new recruiter through the wizard, role matching, write-up, transcript and Carrara. It never opens Chrome or touches a real Ashby, Granola or Carrara. Add a scenario to `scripts/verify.mjs` for every bug you fix. Fill runs against a fake form in `test/fill.test.mjs`. Not covered yet: Get today's screens against a fake page, a browser click-through, Windows.
- **`npm run doctor`** (also Settings, Check this computer) is the preflight; extend `lib/doctor.mjs` when a new outside dependency is added.
- When you start a throwaway copy of the app to test (with fake clients), **always set `DAILY_SCREENS_SCHEDULER=off`, put `test/mock-bin` first on `PATH` (with `MOCK_CONTROL`/`MOCK_LOG` in a scratch folder), and leave Carrara off**, or its auto-check can run
  and try to open Chrome. With the real `claude` on PATH and Carrara on, adding a screen
  writes a real candidate to Carrara's Ashby. Afterwards, check the copy's `data/carrara-audit.log` is empty. The scheduler also never reopens Robot Chrome for a client that was never connected, but don't rely on that.
- `npm test` runs the offline checks (the Screen-a-lytics numbers and the scheduling). Add tests there rather than testing against real Ashby.
- The Calendar tab and its numbers are read only from the app's own data (`/api/calendar`). Never read Ashby to compute them.

## Be a quiet visitor to Ashby (important)
- The user's Ashby logins belong to their clients. Automated-looking traffic could get an account flagged, which could cost them
  the client. **Treat every page load against a client's Ashby as expensive.**
- **Never run loops, repeated reloads, stress tests, "try it 30 times", or extra polling against a client's Ashby.** (The scheduled auto-check is the one allowed automation; don't make it faster.) Not to debug, not to
  measure speed. If something seems flaky, reason about the code or use a fake page, and **ask the user** before touching their
  real Ashby at all. If you must, do it once, one page at a time, with pauses.
- Never open or close tabs in a Chrome window you didn't start. Robot Chrome is for this app only. Don't attach to the user's other
  Chrome windows or other tools' browser profiles.
- The app itself only touches Ashby when the user clicks (Get today's screens, Fill) or at the user's chosen auto-check times (a few a day, jittered, weekdays), reuses one tab, pauses 1.5 to 3.5 seconds between
  pages, waits at least 45 seconds between pulls for a client, and reads at most 20 screens per pull. Keep it that way.
- Don't claim it's undetectable. It's a real Chrome with the user's real login, at human pace, but nobody can promise it won't be noticed.

## Helping a newcomer build on it and put a demo online
- Assume they are new to all of this. One step at a time, plain words, explain any technical word the first time, confirm each step worked.
- **Make it yours:** change the code in this folder, run `npm test`, show them the result in the running app, and only then say it's done.
- **Putting a demo online** means the public demo only (`npm run demo` builds `demo-site/` from `sample-data/`; it contains made-up people and a pretend server that runs in the browser).
  **Never put their real data, clients, candidates, transcripts or settings online.** The real app only runs on their own computer.
- Steps: they fork the repo on GitHub, then either (a) import their fork on vercel.com (`vercel.json` has the build settings), or (b) you deploy for them with the
  Vercel connector (`create_git_project` if the Vercel GitHub app is installed on their account; otherwise `create_deployment` with `gitSource` for a public repo).
  **Ask before publishing anything public**, say what will be visible and at what address, and check afterwards that the page loads, shows LIVE DEMO, and only has made-up people.
- Keep the demo and their real app separate in everything you say and do. The demo never reads their `data/` folder.
- If Claude Code isn't signed in, Settings has a **Sign in** button (it runs Claude Code's own browser sign-in). Don't ask for passwords or codes.

## Never
- Don't touch files outside this folder (except installing Node if it was missing).
- Don't put real candidate data in files that are committed to a shared repository. (`data/` is git-ignored for this reason.)
