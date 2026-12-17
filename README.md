# Daily Screens

**A small app that runs on your own laptop for a day of recruiter phone screens.**

- **Before the call:** a flipbook with your interview script on the left and the candidate's résumé on the right. Names, companies and cities fill in for you. Tick sections off as you go.
- **After the call:** a write-up drafted from the transcript, in the format of your client's feedback form.
- **One click:** it fills the client's Ashby feedback form for you to review. **It never clicks Submit.** You do.

Everything stays on your laptop. There is no server to host, no account to create, and nothing is sent anywhere except to your own Claude Code login when you ask for a write-up.

![The flipbook: script on the left, résumé on the right](docs/flipbook.png)

> **Early testers:** see [docs/TESTING.md](docs/TESTING.md) for what to try, in what order, and what to report.

> The people and the company in the sample data (Riley Chen, Sam Okafor, "Pied Piper") are made up.

---

## Set it up in 10 minutes (for recruiters)

1. Install **Node.js** (nodejs.org, the one marked LTS) and **Claude Code** (claude.com/claude-code, sign in once).
2. Download this project (green **Code** button, then **Download ZIP**), unzip it somewhere permanent, and double-click **`start.command`** (Mac) or **`start.bat`** (Windows; not yet tested on a real Windows computer).
3. Your browser opens on **Let's set up Daily Screens**. The **Before you start** box checks your computer and tells you, in plain words, what to click if anything is missing (sign in to Claude, connect Granola or Ashby in claude.ai). **Settings, then Check this computer** shows the same list any time.
4. Follow the numbered steps on the left. The step-by-step version, with what you should see at each step, is [docs/FIRST-RUN-CHECKLIST.md](docs/FIRST-RUN-CHECKLIST.md).

You never edit a file. If something is wrong, the app says what and shows the button that fixes it.

## Try it without installing

A **live demo** runs in your browser with made-up people. Click around the flipbook, the write-up, the fill (it only pretends), the calendar and the numbers. Nothing is saved or sent anywhere except in your own browser, and **Reset demo** puts it all back. **[Open the live demo](https://daily-screens-demo.vercel.app)**

To host your own copy of the demo, run `npm run demo`, then deploy the `demo-site/` folder to any static host. On Vercel, import this repository and it builds itself (see `vercel.json`).

## Make it yours, and put a demo online (for builders, no coding needed)

You don't have to know how to code. **Claude Code does the building.** Think of it as three steps, and you can stop at any one:

1. **Use it.** Install it and set it up (above). Your real data stays on your laptop.
2. **Make it yours.** Open the app folder in Claude Code and say what you want, in plain words: *"Change the colors to our brand."* *"Add a metric to the Calendar for screens per client."* *"Add support for Greenhouse."* Claude Code reads `CLAUDE.md`, which tells it how the app works and what it must never do. It shows you the result before it finishes.
3. **Put a demo online.** A public demo uses **made-up people only**. Your real app, your clients and your candidates never leave your laptop.
   - Make your own copy of this project on GitHub (the **Fork** button).
   - Go to [vercel.com](https://vercel.com), choose **Add New, then Project**, and import your copy. Click **Deploy**. The settings are already in `vercel.json`. (Vercel will ask to connect to GitHub the first time.)
   - Or, with Claude Code and the Vercel connector, just say: *"Deploy the demo of my copy to Vercel."* It will ask you before it publishes anything.

Before you share the link, open it and click around. It should say **LIVE DEMO** at the bottom, and show only made-up people.

## Quick start

You need **[Node.js](https://nodejs.org) 20 or newer** (the free "LTS" download). Google Chrome is needed only for the Ashby part. [Claude Code](https://claude.com/claude-code) is needed only for drafting write-ups.

### The easy way: let Claude Code install it

Open Claude Code (the **Code** tab in the Claude desktop app, or run `claude` in a terminal) and paste:

```text
Install Daily Screens from https://github.com/dkCarrara/daily-screens on this computer. Clone it to a folder called daily-screens on my Desktop, read CLAUDE.md, and follow it. Check Node is v20+, run npm install, pick a free port yourself and save it, start the app, and open it in my browser. Tell me the address and how to start it again next time.
```

### By hand

```bash
git clone https://github.com/dkCarrara/daily-screens.git
cd daily-screens
npm install
npm start
```

Then open **http://localhost:4301**. Prefer double-clicking? Use `start.command` (Mac) or `start.bat` (Windows). They install what's missing, open the page and start the app. Keep that window open while you use it; closing it stops the app.

No git? On GitHub choose **Code → Download ZIP**, unzip it, and run the same `npm install` and `npm start` inside the folder.

### For engineers: configure, test, check

- **Configure:** nothing is required. The optional environment settings (`PORT`, `DAILY_SCREENS_SCHEDULER`) are listed in `.env.example`. Everything else is set in the app and saved in `data/` (git-ignored).
- **Test:** `npm test` runs the offline tests. `npm run verify` installs a clean copy in a temp folder and walks a new user through it against a pretend Claude. Neither touches a real Ashby, Granola or Claude account.
- **Check a machine:** `npm run doctor` checks Node, Claude Code, Chrome and the connectors.
- **Style:** `npx prettier@3.10.3 --check "**/*.mjs" "public/*.js"` (settings in `.prettierrc.json`). `CLAUDE.md` describes how the code is laid out.

---

## First run: Get started

The first time you open it, you land on a short **Get started** page. Pick whichever way feels easier:

![The Get started page](docs/get-started.png)

1. **Fill in a short form.** Your name, then a **client** (name, color, optional logo), then connecting that client's Ashby, then a **job** for that client, your **interview script**, and the **feedback form questions** for that job. About five minutes.
2. **Tell Claude Code.** Paste your client, job, script and form questions into Claude Code and it sets everything up for you. It can even find the client's logo and brand color, and falls back to a neutral blue if it can't. The app is just files on your laptop, so changes show up when you refresh.
3. **Look at the sample first.** Two made-up candidates so you can click around before setting anything up.

Later, **Settings** (top bar) is where settings live. Each client has its own page (color, Ashby connection). Each job sits under its client (interview script, feedback form questions).

## A day with it

1. **Today's screens** lists your calls. Click one to open its flipbook.
2. Run the call from the script. Tick sections as you go.
3. After the call, open **Write up**. Paste the transcript (or fetch it from your note-taker), then **Write it up**.
4. Review and edit the draft. Click **Fill** to put it into the client's Ashby form. **Read it, then submit it yourself.**

## Keeping records in Carrara Ashby (strongly recommended for Carrara staff)

Local data lives on one laptop. For Carrara recruiters, the app can also save every write-up to **Carrara's own Ashby** as a **note** on the candidate, so the team has a durable, searchable record. When Today is pulled from a client's Ashby (or you add a screen by hand), the candidate is added to Carrara's Ashby right away with their LinkedIn, email and a résumé note. After the call, the **write-up** goes in as a note. This is separate from the client's feedback form, which is filled in the client's own Ashby. You preview and confirm every save, and nothing is sent automatically. Set it up from **Carrara Ashby** in the top bar; Claude Code can walk you through it. Not at Carrara? Click "Not at Carrara" on the reminder bar to hide it.

## After each call, the feedback is waiting

About 10 minutes after a call ends, Daily Screens fetches your transcript from your note-taker (such as Granola) and drafts your feedback in your format, so it's waiting for you to review. It never touches Ashby and sends nothing anywhere. You choose during setup whether it fetches, and whether it also drafts, because each draft uses a little of your Claude plan. It only handles today and yesterday, tries a few times, and tells you plainly if it can't find the transcript or if a feedback prompt is missing. It needs the app running.

## Calendar and Screen-a-lytics

The **Calendar** tab shows every screen on one page: a **Week**, **Month** or **All** view, past and upcoming, color-coded by client. Click a screen to open it. Add a screen for any day with **+ Add**. The numbers (**Screen-a-lytics**) come only from the app's own saved data, never from Ashby, and they add up:

| Number | What it counts |
| --- | --- |
| **Screens held** | Screens that happened: marked screened, or they have a transcript or a write-up. |
| **Still ahead** | Scheduled for today or later, not held yet. |
| **Written up** | Of the screens held, how many have a feedback write-up (a % and "n of m"). |
| **In Ashby** | Of the screens held, how many you've marked as in Ashby. |

Under them: what's waiting on you (needs a write-up, drafted but not in Ashby yet, past screens never marked) and a by-client breakdown. Held + still ahead + past-not-marked always equals the total.

## Automatic morning checks

During setup you pick when the app should check for your screens, for example **7:00 AM**, and how many times a day (default 4, spread out). It reads each Ashby client's Upcoming page by itself so your screens and résumés are ready before you ask. A check runs a **random 0 to 10 minutes after** its set time, different every day, on weekdays. Checks after 3 PM also read Tomorrow. It reads one list page per client plus each new candidate once, which is less than you'd click by hand.

It needs the app running and your laptop awake. If the laptop was asleep it checks when it wakes. To have the app start when you log in, run `npm run autostart` (Mac login item; the Windows version is untested). A status line at the top shows when it last checked and what it found. Change the times any time by asking Claude Code.

## Where the flipbook's candidate profile comes from

**Get today's screens** doesn't read your calendar. Robot Chrome opens the client's Ashby **Upcoming** page, takes the interviews under Today, and opens each one's briefing and résumé pages. Claude turns that text into the candidate (name, role, time, experience, education, skills, LinkedIn) and never invents facts. So it sees whatever the client's Ashby shows the account you're signed in with. Screens that aren't there can be added by hand.

## How feedback gets into Ashby

Through **Robot Chrome (Playwright)**: a separate Chrome window, driven by Playwright (a free browser-automation tool), that you sign in to your client's Ashby with, once, using **your own login**. Nothing is needed from the client's admin. It types into the form and **never clicks Submit**: you read it, then submit it yourself.

Not built: using a client's own Ashby API key (the client's admin would have to create one, and Ashby's API may submit feedback instead of leaving a draft for you). The Ashby connector in your Claude account reaches *your company's* Ashby, so it is only used for the Carrara Ashby record below, never for a client's form.

## How the Ashby part works

To fill a client's feedback form, the app uses a **separate Chrome window** (called *Robot Chrome*) that you sign in to the client's Ashby with, once. It's driven with [Playwright](https://playwright.dev), a free browser-automation tool originally built for testing websites. Your normal Chrome is never touched.

What it will and won't do, by design:

- It **never clicks Submit**, Skip or Add Private Note.
- It **never fills Overall Recommendation or any score.** Those are your judgment.
- It **never overwrites** a field that already has text.
- Compensation goes only in the compensation field.
- It reads your write-up as text. Claude decides which text goes in which field; Playwright does the typing.

Set it up from **Settings → your client → Connect Ashby**.

## Which applicant tracking systems (ATS)?

**Auto-fill is built for [Ashby](https://www.ashbyhq.com) today.** Everything else (the flipbook, the write-up, Settings) works with **any** ATS, and you can always copy a write-up in by hand.

Using Greenhouse, Lever, Workday or something else? When you add a client, choose its ATS. The app tells you auto-fill isn't built for it yet and gives you a ready-made prompt for **Claude Code**, which can look at your form and add support. That's a small job, but it does need Claude Code. See "Other applicant tracking systems" in [`CLAUDE.md`](CLAUDE.md). Pull requests that add an ATS are welcome.

Every company's feedback form is different, and so is every job's. That's why each job keeps its own list of feedback form questions. In Ashby you don't have to type them: open the form in Robot Chrome and click **Read the questions from Ashby**.

## Requirements

| Thing | Needed for |
| --- | --- |
| Node.js 20+ | Everything |
| Ashby (for auto-fill) | Filling feedback forms. Other ATSs need a Claude Code adjustment |
| Google Chrome | Filling Ashby (Robot Chrome) |
| Claude Code, signed in | Drafting write-ups, "Get today's screens", Claude-assisted setup |
| A note-taker such as Granola, added as a connector in your Claude account (optional) | Pulling transcripts automatically. Pasting always works. Ask Claude Code to walk you through it |

Mac is the most tested. Windows and Linux paths for Chrome are in the code but have had little testing. Please open an issue if something doesn't work.

## Where your data lives (and updates)

Everything you add, your clients, jobs, scripts, prompts, screens, transcripts and write-ups, is saved in the **`data/`** folder inside the app folder, on your laptop. Nothing is uploaded anywhere. Git ignores `data/`, so **updates never touch it and it can never be committed by accident.**

```bash
cd daily-screens
git pull        # updates the app. Your data/ folder is untouched.
```

- **Back up** by copying the `data/` folder. **New laptop?** Install fresh and copy `data/` across.
- **Don't move or delete the app folder** while you rely on it. Your data is in there.
- `data/` contains candidate résumés, transcripts and write-ups, and `data/config.local.json` may hold an API key. Treat it like candidate records. Don't paste it into an issue or share it.
- The Robot Chrome sign-ins (your client Ashby logins) are stored **outside** the folder, in your user profile (Mac: `~/Library/Application Support/daily-screens/`). Deleting that folder signs you out.
- The repo ships made-up sample data in `sample-data/`. On first start it's copied into `data/`, and **Remove sample data** in the app clears it.

## What's in the folder

```
server.mjs        local server (listens on 127.0.0.1 only)
lib/              write-ups, Ashby filling, setup, storage
public/           the pages you see in the browser
sample-data/      made-up sample data shipped with the app
data/             YOUR data (created on first start, git-ignored)
start.command     double-click launcher for Mac
start.bat         double-click launcher for Windows
CLAUDE.md         instructions Claude Code reads to help you
```

The port is saved in `data/config.local.json` (`{"port": 4301}` by default).

## Privacy and safety

- The server only listens on `127.0.0.1`. Nothing is exposed to your network.
- Candidate data, transcripts and write-ups stay in the `data/` folder on your laptop.
- Drafting uses your own Claude Code login (`claude -p`). Treat transcripts the way your company's policy says to treat candidate data.
- If you fork this, `data/` is git-ignored by default. Keep it that way.

## Not affiliated

This is an independent, unofficial tool. It is **not affiliated with, endorsed by or supported by Ashby, Anthropic, or any note-taker or ATS vendor.** It automates a browser you are already signed in to, the same way you would by hand. Use it in line with your own employer's policies and the terms of the services you use. You are responsible for what you submit.

## Contributing

Bugs, rough edges and ideas are welcome. Open an [issue](https://github.com/dkCarrara/daily-screens/issues) and say what you did, what you expected, and what happened. Screenshots help. Please never paste real candidate information into an issue.

## License

[MIT](LICENSE)
