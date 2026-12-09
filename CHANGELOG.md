# Changelog

## 0.1.0 (early test release)
- Flipbook before the call (your script + the candidate's résumé), write-up after, and one-click fill of the client's Ashby feedback form (never submits).
- Get started wizard, or tell Claude Code and it sets everything up. Clients & jobs pages. Sample data you can remove in one click.
- Pulls today's (and, after 3 PM, tomorrow's) screens from each Ashby client's Upcoming page. Automatic checks a few times a day at times you pick, with a random 0 to 10 minute offset, weekdays only.
- Keeps a record in Carrara's Ashby: candidates added when pulled, write-ups saved as notes after you confirm.
- Your data lives in `data/` (git-ignored). Updates with `git pull` never touch it.
- Known limits: auto-fill and pulling are built for Ashby only. Windows is untested. Monday screens appear only once they're under Today or Tomorrow.
