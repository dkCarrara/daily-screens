# Changelog

## 0.9.5
- **Submitted, then confirmed.** "I submitted it" now marks the screen **Marked submitted** (your word), then Robot Chrome opens the candidate's Ashby page once and reads your badge on this interview: a score means **Confirmed ✓**, a "?" means it isn't in yet, and anything it can't find is "couldn't confirm", never a guess. The first morning check each day also checks up to 10 marked or filled screens from the last week. Only Ashby can confirm: the app never sets it from a click.
- **Into Ashby is three steps:** 1 Client's copy, 2 Carrara's copy, 3 Done ✓.
- **The left-hand list shows what's left.** Today's calls still to come, then **To process** (calls that happened but aren't finished, any day, as full cards with Client · Carrara · Done), then Coming up, then **Finished** as compact rows folded by day.
- **Fixes:** a field's label no longer reads "Recruiter NotesSaved" after Fill; a screen no longer keeps a general Ashby page (like /candidates/pipeline) as its candidate link.
- 117 tests, 30 clean-install checks.

## 0.9.4
- **Not a screen now removes it.** A meeting marked Not a screen (by you or by the transcript check) comes off Today and the Calendar, and out of the numbers, instead of staying as a grey card. One small line under the list ("Removed, not screens: … Undo") brings it back if it was a mistake.

## 0.9.3
Screens are screens. A debrief on your Ashby Upcoming page was being pulled in as a screen, fetched, drafted and added to Carrara's Ashby. Two checks now stop that.
- **Check 1, at the pull.** Each interview's own name ("Recruiter Screen", "Debrief (Executive Interview)") is read. Debriefs, onsites, panels, final rounds and similar are skipped, and rows that say "Debrief" are skipped before any page is opened. Names with "screen" in them go through. Anything else is held back: Today shows **"Is <name> a screen?"** with Yes and No, and nothing is added (or sent to Carrara) until you answer. Your answer is remembered for that client.
- **Check 2, before drafting.** After the transcript arrives, Claude reads only its opening and says whether it is a screen with that candidate. Not a screen: the screen is marked **Not a screen**, nothing is drafted. Unsure: it waits for you ("Yes, write it up" or "Not a screen"). If Claude can't be reached, it waits too.
- **New status: Not a screen.** Like No show: no fetch, draft, Fill or Carrara record, not counted as held, its own count on the Calendar, and Undo. If the person was already added to Carrara's Ashby, the screen says so with a link; removing them there is up to you.
- 109 tests, 29 clean-install checks.

## 0.9.2
A final pass against Carrara's engineering standards. Nothing changes in how you use it.
- **No error is swallowed silently.** The few "try, and carry on if it fails" steps in Robot Chrome (scrolling, closing a tab, bringing the form forward) now log what kind of error it was, never candidate details.
- **One audit log for sensitive actions.** Removing a client or the sample data is now recorded in `data/audit.log`, next to the Carrara Ashby log. A failed write records only the kind of error, never its message, because messages can name people. Both are tested.
- **README** now tells an engineer how to configure, test and check the app.
- 98 tests, 27 clean-install checks, `npm audit` clean.

## 0.9.1
- **A tab icon.** Daily Screens now has its own icon (an open flipbook with a check), so you can spot its tab. It also sits next to the name on the Today page, and shows on the demo.

## 0.9.0
- **No-shows and reschedules.** Every screen has "Didn't happen? No show · Rescheduled" (also on the flipbook). A no-show or reschedule stops the transcript fetch and auto-draft, blocks Write it up and Fill, and sets any draft aside (Undo brings it back). Rescheduled can take a new date and time, which adds the new screen with the same résumé, Ashby link and Carrara record (nothing is added to Carrara twice).
- **Likely no-shows are caught.** If a transcript has almost nothing from the candidate (under 40 words from "System audio"), the app doesn't draft from it and shows "This looks like a no-show" with a button. Pasted text without speaker labels is never judged.
- **Calendar:** no-shows and reschedules get a grey badge and their own count, and are neither "held" nor "still ahead", so the numbers still add up. "In Ashby" is now **"Submitted to client"**, so it isn't confused with Carrara's Ashby.
- 98 tests, 27 clean-install checks.

## 0.8.0
A principal-engineer cleanup. Nothing changes in how you use it, except the bug fixes below.
- **Bugs fixed:**
  - Claude's "sign in" message now reaches you, instead of "The local request failed".
  - With an API key, Carrara's Ashby no longer merges two different people who share a name: the email or LinkedIn must match too, the same rule the connector already used.
  - Pulled candidates attach to the same Carrara job the screen shows, so Retry can succeed.
  - Fill never picks choice buttons (where scores and ratings live) in either mode.
  - Saving a job again keeps its Carrara job link and backs up the old version.
  - A first client is no longer lost when there is no clients file yet.
  - Screens added by hand get a random id, so no name ever reaches the audit log.
  - The automatic after-call draft now goes through the one-status rule.
  - The demo's role suggestions work again.
  - Background failures are logged (without candidate data) instead of disappearing.
- **Smaller and simpler:** app code went from 8,100 lines in 71 files to about 7,000 in 26, one file per feature (`lib/routes.mjs`, `lib/writeup.mjs`, `lib/clients.mjs`, `public/settings.js`…). One input checker for every route, one rule for finding a client, one reader for Claude's replies, one helper for running `claude`. Setup and Settings share their pieces. The demo now uses the real app's rules instead of its own copy. Dead code and unused routes removed. No features removed.
- **Tests:** `npm test` now finds every test file by itself (91 tests). New: Fill runs against a fake Ashby form, and every module is checked to load. The clean-install check runs 26 scenarios.

## 0.7.0
Brings the app in line with Carrara's engineering standards for AI coding agents. Nothing changes in how you use it.
- **Readable code.** Everything is reformatted so an engineer can follow it (`.prettierrc.json` holds the style). No behaviour changed.
- **One status per screen.** Scheduled, Screened, Drafted, Final, Filled, In Ashby, in that order (`lib/screen-status.mjs`). The old separate "final" and "filled" switches are folded in automatically, so they can never disagree. Skipping a step (In Ashby before Fill) is refused in plain words.
- **Clients never mix.** Fixed: a screen that remembered a script, feedback prompt or job from a *different* client would still use it. It now only trusts items from its own client. New tests prove one client's items and Robot Chrome settings can't be used for another.
- **A record of writes to Carrara's Ashby.** Every candidate, application and write-up note the app adds there is logged to `data/carrara-audit.log`: ids, time and outcome only, no names or text.
- **A daily ceiling on automatic write-ups** (20 by default), so a glitch can't run up Claude usage.
- **Stricter logo downloads.** Only a plain public https address: no raw IP addresses, other ports or sign-in details in the link.
- **`.env.example`** lists the few settings the environment can change.
- 80 offline tests, 26 clean-install checks.

## 0.6.0
- **Check this computer (the doctor).** The first setup page and Settings now check Node, Claude Code and its sign-in, Chrome, the Ashby and Granola connectors (with their exact tool names), each client's Robot Chrome and Ashby sign-in, and that your data can be saved. Each problem says what is wrong and exactly what to click. `npm run doctor` prints the same list in Terminal. If a connector is connected under a different name than the one saved, it fixes the saved name by itself.
- **Role names no longer have to match exactly.** "Senior Product Manager" now finds a script, write-up style and job saved as "Staff/Senior Product Manager" (level words like Staff, Senior, Principal are ignored, and only if exactly one fits). A screen with nothing that fits shows an orange bar with a dropdown and one button that teaches the app; the next screen for that role needs no clicking. Screens added by hand no longer get made-up script and style names.
- **Carrara status tells the truth.** Each screen says "In Carrara, on the [job] job", or "NOT attached" with the reason, or "isn't matched to a Carrara job" with what to do, with a **Try again** button. The old "Candidate is in Carrara" tick no longer shows when no application exists. A failed attach is no longer hidden.
- **Clear connector errors.** If Granola or Ashby doesn't answer, the message now says whether it isn't connected, needs signing in, or is connected under another name, instead of "did not return a usable field list". An answer that uses another key for the id is understood, and when there is no id the error lists which keys came back (never their values).
- **Fill explains what it leaves.** The result says "Filled in for you" and "Left for you to do", and says that dropdowns such as Location are never picked for you.
- **Launchers** check Node first and explain, instead of closing. A second start says the app is already running.
- **`npm run verify`**: a clean-install test that copies the app to a fresh folder, with a pretend Claude, and walks a new recruiter from start to finish (25 checks).

## 0.5.13
- A candidate being added to Carrara for the first time is attached to the matched job whatever the screen date. Candidates already in Carrara only get attached if their screen is today or later.

## 0.5.12
- The Carrara job picker lists the client's own jobs first (Carrara names them "[Client] Title") and preselects the closest match, ignoring level words, so "Senior Software Engineer" finds "[January] Software Engineer".

## 0.5.11
- **The Ashby connector is now checked, and everyone is told how to connect it.** Settings and the setup wizard show whether the Ashby connector is connected in your Claude account, with the exact steps (claude.ai, Settings, Connectors, connect Ashby) and a Check again button.
- **Fix: the connector's tool name.** Claude Code names the official connector `mcp__claude_ai_Ashby_Official`, not `mcp__claude_ai_Ashby`, so saving to Carrara's Ashby never had permission. The app now uses the right name, and fixes it automatically if it finds the connector under another name.

## 0.5.10
- Matching a Carrara job now says plainly when it can't reach Carrara's Ashby (for example the Ashby connector isn't connected in claude.ai), instead of showing an empty list.

## 0.5.9
- **Match each role to its Carrara job.** In Settings, each job has a "Carrara job" row. Match it to a job in Carrara's Ashby (the app reads the list once, when you click). Candidates pulled for that role are then added to that job, not just saved as a loose candidate. An existing application on that job is reused. The app never creates a job: if it isn't in Carrara's Ashby, the row tells you to create it there first, then click Refresh list. Roles with no match behave as before.

## 0.5.8
- **Guided write-up style step.** The wizard's feedback step now has two parts: the form's questions (a "(score)" tag marks scored fields, which get an evidence comment and no score) and how you like to write. Start from a template, or paste your own style, or drop a .md, .txt or Claude .skill file. A Preview shows the exact instructions Claude will get.
- **Saving over an existing write-up style now asks first.** If the job already has one, you tick "Replace it", and the old one is kept in data/removed.

## 0.5.7
- **Setup wizard: preview the client's logo and color as you add them.** The "Client page" step shows the logo, name and color card as you paste the link, and says if the link isn't a picture.

## 0.5.6
- **Client logo and color: see it before you save.** In Settings, Look and more shows a live preview (logo, name and color) as you paste the link, checks the link really is a picture, and after Save look it stays open, scrolls to the preview and says what happened (or why the logo couldn't be downloaded).

## 0.5.5
- **Fix: later screens were filed under today.** Ashby's Upcoming page has an "Upcoming" section (screens after tomorrow) that the app didn't recognise, so those screens landed on today. Each row's own date is now read ("Mon, Dec 14, 2026"), past rows ("14h ago") are skipped, and a row with no clear day is skipped, never guessed.
- A check that includes tomorrow now reads up to the next weekday, so on a Friday afternoon it picks up Monday's screens.

## 0.5.4
- **Fix: Granola (and the Carrara Ashby connector) never loaded.** Claude Code only loads connector tools through its tool search, and the app had switched that off, so transcripts came back empty. It stays on now, for connector calls only.

## 0.5.3
- **Scripts look good when pasted as they are.** The flipbook now shows tables, notes (`>`), sub-headings (`###`), numbered lists, *italics* and **bold** nicely, and drops the leading `1.` from section names. The setup page says to paste your script as is.

## 0.5.2
- **Sign in with one click.** If Claude Code isn't signed in, Settings (and the first setup page) show a **Sign in** button. It starts Claude Code's own browser sign-in, then notices when you're done. No Terminal needed (Terminal stays as a fallback). Daily Screens never sees your password.
- **"Before you start"** on the first setup page: a 30-second check of Claude Code and Chrome, with a fix button for each.
- A new README and CLAUDE.md section for newcomers: use it, make it yours with Claude Code, and put a made-up-data demo online (Vercel).

## 0.5.1
- Settings shows the made-up sample client when it's the only one, so you can see how a client's page looks. It isn't treated as something to connect.

## 0.5.0
- **A calmer Settings page** (was "Clients & jobs"). One clear **next step** at the top, then a short **"Is everything working?"** checklist: Claude Code, each client's Ashby, automatic checks, after-each-call, and the Carrara Ashby record. Every row has a plain **What's this?**, a green/orange status, and a button that fixes it. Your clients and jobs sit below, one client at a time.
- The confusing "Ashby connector" and "API key" cards are gone from client pages. The Ashby connector reaches your company's own Ashby, so it only appears for the Carrara record. The Carrara Ashby page now says "Carrara's own Ashby, not a client's".
- **Check Claude Code** button: tests your Claude sign-in and, if it needs signing in, shows the exact steps.
- Turn automatic checks, transcript fetching and drafting on or off, and change check times, right in Settings. Change a client's color or logo there too.

## 0.4.2
- When Claude Code isn't signed in (or its sign-in expired), every Claude step now says so in plain words with the exact steps (open Terminal, type claude, type /login), instead of "Claude failed". It never echoes the CLI's own text. A new check (`/api/setup/check-claude`) lets Settings test it on demand.

## 0.4.1
- If the tab the app is reading with gets closed (by Chrome or by the page), it opens a fresh one and tries that page once more, and logs which page it was (no names or IDs). Before, the retry reused the closed tab and failed the same way.

## 0.4.0
- **Robot Chrome repairs itself.** If a client's Robot Chrome is running with every window closed, the app now opens a window on that client's Ashby and carries on, instead of failing with "Could not reach Robot Chrome". **Connect Ashby** does the same. The error, when it still can't, says exactly what to click.
- **Remove a client.** Each client's page has a **Remove [client]…** link. It shows what would go (jobs, scripts, feedback prompts), keeps the screens and write-ups you've saved, and keeps a copy of what it removed in `data/removed/`. It never touches the client's Ashby. Carrara can't be removed.
- Tests: window repair and client removal (35 in all).

## 0.3.4
- `npm run autostart` (Mac): the login item now carries your normal PATH, so the app can find `claude` (for drafts and transcripts) and other tools when it starts at login.

## 0.3.3
- The auto-check skips a client you haven't connected, quietly: no error, no notification.

## 0.3.2
- Fix: after you remove the sample data, restarting the app no longer puts it back. The sample is seeded once on a fresh install, and after that `data/` is yours.
- `public/brands/` (client logos) is git-ignored.

## 0.3.1
- **Live demo.** `npm run demo` builds `demo-site/`: the real pages with a pretend server that runs in the browser, filled with made-up people (a week of screens, so the Calendar and Screen-a-lytics have something to show). Nothing is saved or sent anywhere except the visitor's own browser; "Reset demo" puts it back. `vercel.json` makes importing the repo into Vercel a one-click deploy.

## 0.3.0
- **After each call, the feedback is waiting.** About 10 minutes after a call ends, the app fetches your transcript from your note-taker and drafts your feedback for you to review. It never touches Ashby and sends nothing anywhere. You choose in setup whether it fetches and whether it also drafts (each draft uses a little of your Claude plan). Today and yesterday only, up to 6 tries 10 minutes apart, 3 screens per pass; says plainly if the transcript or a feedback prompt is missing.
- The Write up tab says what's happening: "I'll look for it around 4:55 PM", "couldn't find it yet, trying again", or "DRAFTED FOR YOU".

## 0.2.0
- **Calendar tab** with **Screen-a-lytics**: a Week / Month / All view of every screen (past, today, upcoming) with simple numbers that add up. Numbers come only from the app's own saved data. Add a screen for any day from the calendar.
- **Left side, calmer:** today's screens show as full cards; tomorrow, later days and earlier days fold into one line each ("Tomorrow · Thu Dec 10 (2) ▸"). Opening a future screen shows a "prep" tag. The app now opens on today's first screen.
- Safety: the auto-check only reopens Robot Chrome for a client you have connected before, never for one that was never set up. `DAILY_SCREENS_SCHEDULER=off` turns the scheduler off (for tests and demos).
- Carrara Ashby (connector) save: tool-agnostic instructions, and it only reuses an existing candidate when name AND email/LinkedIn agree. It never creates a job or application.
- Tests: `npm test` (Screen-a-lytics numbers, scheduling).

## 0.1.2
- Write up tab: Edit, Copy and Mark final now appear both above and below the feedback.

## 0.1.1
- Write up tab: a clear "Screen complete" banner when the feedback is drafted (with a progress path and a little confetti the moment it's written), and the feedback shown as a readable document with color-coded notes instead of a text box. Edit, Copy and "Write it again" are one click away. Other states: "Bring in the conversation", "Ready to write them up", "Writing…".
- The Carrara reminder and the auto-check line stay hidden while you're looking at sample data.

## 0.1.0 (early test release)
- Flipbook before the call (your script + the candidate's résumé), write-up after, and one-click fill of the client's Ashby feedback form (never submits).
- Get started wizard, or tell Claude Code and it sets everything up. Settings pages. Sample data you can remove in one click.
- Pulls today's (and, after 3 PM, tomorrow's) screens from each Ashby client's Upcoming page. Automatic checks a few times a day at times you pick, with a random 0 to 10 minute offset, weekdays only.
- Keeps a record in Carrara's Ashby: candidates added when pulled, write-ups saved as notes after you confirm.
- Your data lives in `data/` (git-ignored). Updates with `git pull` never touch it.
- Known limits: auto-fill and pulling are built for Ashby only. Windows is untested. Monday screens appear only once they're under Today or Tomorrow.
