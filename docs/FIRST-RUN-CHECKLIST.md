# Daily Screens: first-run checklist

For a teammate setting this up on their own computer. Takes about 20 minutes. You never edit a file or use Terminal. If a step doesn't match what you see, stop and tell Drew which step number.

**Before you start, have ready:** your Claude account, Google Chrome, and your login to each client's Ashby. You'll type those passwords yourself, in the browser. Daily Screens never asks for them.

## 1. Install
1. Install **Node.js** from nodejs.org (the one marked LTS). Skip if you have it.
2. Install **Claude Code** from claude.com/claude-code and sign in once.
3. Download Daily Screens (green **Code** button, then **Download ZIP**, on its GitHub page) and unzip it somewhere permanent, like your Documents folder. Don't move it afterwards.
4. **Mac:** double-click `start.command`. If Mac says it can't be opened, right-click it, choose Open, then Open again. **Windows:** double-click `start.bat` (this has not been tested on Windows yet; tell Drew if it fails).
   - *You should see:* a black window that says "Daily Screens · http://localhost:…", and your browser opens on **Let's set up Daily Screens**. Keep the black window open. Closing it stops the app.

## 2. Check this computer
1. On the first page, look at the **Before you start** box.
   - *You should see:* green ticks for Node.js, Claude Code, Claude sign-in, Chrome and, if connected, the Ashby and Granola connectors.
2. Fix anything orange or red using the sentence under it. **Sign in** opens your browser. **Open connectors** opens claude.ai, where you click **Connect** next to **Ashby (Official)** (Carrara staff) and **Granola**, then **Allow**. Then click **Check again**.
   - Ashby (Official) is only for saving to Carrara's own Ashby. Granola is only for fetching transcripts. You can paste a transcript instead.

## 3. The Get started steps
Go through the steps in order. At each one you should see what's written here.
1. **About you:** your name. *Next* works.
2. **Client:** the client's name. *You should see* a preview card with their color (and logo if you pasted a link).
3. **Connect their Ashby:** click **Connect Ashby**. A separate Chrome window opens on Ashby. Sign in there. *You should see* "Signed in" on the setup page within a few seconds.
4. **Job:** the job title exactly as it appears in the client's Ashby, one need per line.
5. **Interview script:** paste your script as it is. Use `[name]`, `[company]` and `[city]` where they should fill in.
6. **Feedback form questions:** type or paste the form's question titles, one per line. Pick a write-up style template, or paste your own. If you already have a style for this job, you must tick **Replace it** to overwrite it (the old one is kept).
7. **Your first screen:** add one by hand, or skip it.
8. **Keep your records** (Carrara staff): turn on **Save to Carrara Ashby**, then match the job to its Carrara job. If the job isn't in Carrara's Ashby, create it there first, named like `[Client] Title`, then click **Refresh list**.
9. **Auto-check:** choose when to check for screens, or turn it off.

## 4. A real day
1. Open **Settings** and look at **Check this computer**. *You should see* everything green.
2. On **Today**, click **Get today's screens**. *You should see* your screens for the day, each with a script and a résumé. A screen whose role isn't set up shows an orange bar with a dropdown and **Use this one for "…"**. Pick the matching script, style and job once and it's remembered.
3. Open a screen's **Flipbook**. *You should see* the script with the candidate's name, company and city filled in.
4. After a call: **Write up**, then **Fetch transcript** (or paste one), then **Write the draft**. *You should see* a draft in your style.
5. **Fill with Robot Chrome.** *You should see* the client's Ashby feedback form filled in, with a list of "Filled in for you" and "Left for you to do". Dropdowns such as Location are never picked for you. Check it, then click **Submit in Ashby yourself.**
6. **Save to Carrara Ashby** (Carrara staff): check the preview, then confirm. *You should see* the candidate marked "In Carrara, on the [job]" job. If it says anything else, it tells you what's missing and has a **Try again** button.

## What to send Drew
Which step number, what you expected, and what you saw. Don't send screenshots with candidate names in them.
