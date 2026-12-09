# Testing Daily Screens (early testers)

Thanks for trying this. You're among the first, so some things will be rough. The goal is to find what breaks or confuses you **before** the whole team uses it.

## Before you start
- A **Mac** with **Google Chrome**, **Node 20+** (the installer can add it) and **Claude Code signed in**. Windows hasn't been tested yet.
- A real **Ashby login** for at least one client, and a script you already use.
- **Be a quiet visitor.** The app talks to your client's Ashby with your login. Don't refresh or re-run things over and over to "see if it works", and don't test on lots of candidates at once. A handful of pulls a day is normal.
- **Never paste candidate names, résumés or transcripts** into a bug report. Describe what happened and use a screenshot with names hidden.

## The order to try things (stop and tell us if something fails)
1. **Install.** Paste the install prompt into Claude Code. Note anything confusing. *Expect:* it picks a free port, starts the app, opens the Get started page.
2. **Look around the sample.** Choose "Look at the sample first". Click both candidates, the flipbook, Write up, and Clients & jobs. Then **Remove sample data** (or run the setup wizard).
3. **Set up one real client.** Use the short form or tell Claude Code. Connect that client's Ashby in the Robot Chrome window. *Check:* the client's color shows, and the Ashby connection says Connected.
4. **Add your job, script and feedback questions.** Try **Read the questions from Ashby** with a real feedback form open. *Check:* the question titles match the form.
5. **Get today's screens** (try including tomorrow). *Check against Ashby:* the same people, the right times, the right résumé, the LinkedIn link. If a screen is missing, tell us what Ashby shows under Upcoming.
6. **Run a real screen from the flipbook.** *Check:* [name], [company] and [city] fill in correctly, and the sections tick off.
7. **Write it up.** Paste the transcript (or fetch it), click Write it up. *Check:* does it follow your feedback prompt, and does it avoid inventing anything?
8. **Fill the form.** Open that candidate's feedback form in Ashby (Add Feedback or Edit) and click **Fill with Robot Chrome**. *Check:* each answer lands in the right field, nothing is overwritten, and **Overall Recommendation and scores are left alone**. Read it, then submit it yourself. The app should never submit for you.
9. **Carrara Ashby (Carrara staff).** Set it up from the Carrara Ashby page, preview one save, confirm it. *Check in Carrara's Ashby:* the candidate exists once, and your write-up is a **note** (not a feedback form).
10. **Auto-check.** In setup you pick a first-check time. Next morning, look at the status line at the top of the app. *Check:* did it run (within about 10 minutes of the time), and are new screens ready?
11. **Close it and reopen it** with `start.command`. *Check:* your data is still there.

## What to report
Please send, for each problem:
- Which step above, what you did, what you expected, what happened.
- A screenshot with candidate names hidden. The version (shown on **Clients & jobs**, bottom of the left side).
- Anything the app showed in red. If it won't start, the last lines of `data/server.log` (if you turned on auto-start) or the terminal window.

Also tell us what **confused** you even if it worked, and anything you'd change about the order of setup.

## Known limits
- Pulling screens and auto-fill are built for **Ashby** only. Other ATSs need Claude Code to add support.
- It reads **Today and Tomorrow** from Upcoming, so Monday screens won't appear until they're under one of those.
- Auto-check only runs while the app is running and the laptop is awake.
