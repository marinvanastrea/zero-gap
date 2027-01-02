# ZERØ GAP

A personal task app for ADHD brains, styled like a covert-ops console: ops board, notes, a Proton Calendar schedule, guided stretch routines, a focus timer and a ledger of everything you closed.

It installs to your phone's home screen and works with no internet. Your data stays on your device and never goes to this repo or any server.

**Open it:** https://marinvanastrea.github.io/zero-gap/

## Install on your phone

- **iPhone (Safari):** open the link → Share → **Add to Home Screen**.
- **Android (Chrome):** open the link → ⋮ menu → **Install app** (or **Add to Home screen**).

Open it once while online. After that it runs offline. Everyone who opens the link gets their own blank copy; nobody can see anyone else's data.

## Tasks and setup

Tasks are sorted by how they feel: **Urgent**, **Deadline**, **Admin** and **Fun**. New ones wait in **Unsorted**, and **Recurring** ones come back on the days you pick.

On OPS, each task is one short row. Tap the circle to finish it, or the title to see details, edit it or do it now. HQ shows what to do next. Things you set up once (deadline alerts, the Proton Calendar import and Canvas course names) are in **Settings**.

**Find an op** sits at the top of HQ and OPS. Type any part of a task, course or note, and finish the task right from the results. **FILTER** narrows by category or changes the order (due date, easiest, newest). Tapping a category on the HQ board shows just that category. Searches and filters are never saved or synced.

**Settings → Theme on this device** switches between navy (the default), black (true black for OLED screens), forest, plum, light, and matching the device. Matching uses light, or the last dark theme picked. The choice stays on that device and is not synced.

## Why it matters

Every op shows which part of your life it moves forward (School, Career, Money, Health, Home, People, Peace of mind), how big a win it is, and what finishing it does for you. Suggestions come from the title, offline; tap one to make it yours. LEDGER adds up your results per area each week and compares them to last week.

## DAILY: everyday routines

The DAILY tab holds small routines that look after you. Each is one card with a START button and its own page: stretching and brushing your teeth for now, with room for more such as chores.

### Brushing your teeth

A two-minute guide with a 3D picture of the teeth and brush for each step, spoken cues, and MORNING and NIGHT ticks if you would rather brush without it. The page also shows the technique step by step (from the American Dental Association and the NHS) and four toothpaste picks with their ingredients, the fluoride trade-off and sources. The picks were checked in December 2026; check them again before changing `PASTES` in `index.html`.

### Stretch routines

Eight guided routines, 3 to 5 minutes each: morning wake-up, desk reset, hands & wrists, neck & shoulders, lower back, hips & legs, bedtime wind-down and a quick reset. Each stretch has a 3D body figure that eases into the pose during GET READY, holds it with you, mirrors for the other side, and glows orange where you should feel it. A ring timer counts each hold, and spoken cues name every stretch and tell you when to switch sides, so you can keep your eyes off the screen. Works offline.

INFIL routes add a quick stretch as a waypoint, and the 15-minute stand-down break offers the desk routine.

## WATCH: World Watch

A 3D globe of conflicts, geopolitics and cybersecurity news. Countries get a stronger color with more events, major conflicts have a pulsing red outline, and pins group together until you zoom in. Tap a country, pin or conflict to see its events and why it matters. **Play briefing** fills the screen with the globe and flies through up to 6 top stories. The **Cyber** view lists the flaws CISA says attackers are using now.

It lives in its own folder and nothing in it loads until the tab opens. See [`world-watch/README.md`](world-watch/README.md) for the sources, the files to edit by hand, and how the data stays up to date. It needs a connection; the rest of the app still works offline.

## This week: mini deadlines

Each assignment due this week (from Canvas, or ops in the School area) gets one mini deadline: a single day from Monday to Friday, before the real deadline, to finish it in one go. Different assignments land on different days, bigger ones spread out first, so the work is scattered across the week instead of piling up on the weekend. Tick it on HQ when it's done (that closes the op). Unfinished ones move to today, and REPLAN rebuilds the rest of the week. Tap **DAY OFF** on any day (or **PLAN DAYS OFF** for holidays further ahead) and nothing gets planned there; anything already on it moves to other days before its deadline.

Canvas tags each class with a section number. Tap **NAME THEM** on HQ (or a course chip in Settings) to give each one a short name; the screen lists a few assignments under each number so you can tell which class it is. Old copies of a Canvas assignment (from an earlier import, or typed by hand with the same title and due date) are merged into the one coming from Canvas, keeping anything already done on them.

With an optional Canvas access token (see [`sync-template/`](sync-template/)), HQ also shows a **Grades** panel with each class's current grade and missing work, recent **Announcements**, classes get their real names, and assignments you already turned in are marked done on their own. If your school limits tokens to 30 days, the app reminds you two days before yours runs out.

## Your data

- Saved on the device. Each device keeps its own copy until you turn on sync.
- **Settings → Sync between devices** keeps your phone and computer in step through a private GitHub repo you own. Everything is encrypted on the device with your passphrase before it leaves, so the repo only holds unreadable data. Canvas assignments can come in through the same repo (see [the data repo setup](#canvas-and-sync-setup)).
- **Settings → EXPORT BACKUP** saves everything to one `.json` file. Keep it in iCloud Drive or Google Drive.
- **Settings → RESTORE BACKUP** loads a backup onto a device (for example a new phone).

## Privacy

- No accounts, trackers or ads. The app talks to one outside service only: GitHub's API, and only if you turn on sync.
- The font is served from this site, so opening the app sends nothing to Google.
- A Content Security Policy blocks the page from sending data anywhere else, even if something unexpected got into it.
- Synced data is encrypted on your device (AES-256-GCM, key from your passphrase) before it leaves. The passphrase itself is never stored or uploaded.
- The [Claude inbox](#claude-inbox) files (task titles, tiers, due dates, and notes on queued tasks) are not encrypted in the site owner's private inbox repo. They never hold the token or passphrase.
- Canvas data (assignment titles, grades, announcements) is written by the workflow in your private repo and is not encrypted there.

## Canvas and sync setup

1. Create a **private** repo (for example `zero-gap-data`) and copy everything from [`sync-template/`](sync-template/) into it. Its README explains the Canvas part.
2. Make a fine-grained GitHub token with access to that repo only, permission **Contents: Read and write**.
3. In the app: **Settings → Sync between devices**, enter the repo, the token and a passphrase. Use the same passphrase on every device.

The token and passphrase stay on your device. Lose the passphrase and the synced copy can't be read, so keep a backup file too.

## Claude inbox

Lets Claude change tasks and read the task list through two plain JSON files in a second private repo, `<owner>/zero-gap-inbox`. It turns on only when sync is connected to the site owner's own `zero-gap-data` repo, and only if the inbox repo is private. Everyone else's app never contacts it. The sync token needs **Contents: Read and write** on both repos.

The app checks after every sync: when it opens, every 5 minutes while it is on screen, and after any change. Settings → Sync between devices shows the last check.

`inbox.json` (Claude writes, the app removes what it has applied):

```json
{"ops": [
  {"id": "a1", "ts": "2026-01-05T15:00:00Z", "op": "add", "task": {"title": "Call the bank", "tier": 3, "due": "2026-01-09", "notes": ""}},
  {"id": "a2", "ts": "2026-01-05T15:01:00Z", "op": "complete", "taskId": "cla1"},
  {"id": "a3", "ts": "2026-01-05T15:02:00Z", "op": "update", "taskId": "cla1", "fields": {"due": "2026-01-10"}}
]}
```

- Every op needs its own new `id`; a repeated id is ignored. An added task gets the id `cl` + the op id (for ids made of letters, digits, `-` and `_`).
- `tier`: 0 Unsorted, 1 Urgent, 2 Deadline, 3 Admin, 4 Fun. The names work too, and so do the names used before v1.10.0 (Critical, Countdown, Grunt Work, Sandbox, Intake).
- `fields` can hold `title`, `tier`, `due`, `notes` and `done`. An empty `due` clears it.
- Ops that make no sense (no title, unknown task) are skipped, removed, and mentioned in a toast.
- When adding an op, send the file's current `sha`, so an update from the app is never overwritten.

`snapshot.json` (the app writes): `{"updated": …, "tasks": [{"id", "title", "tier", "done", "due"}]}`. Tier 5 is a recurring task, and its `done` means done today.

## Updates

The app is a single `index.html` plus a service worker (`sw.js`) that keeps it available offline.
When a new version is pushed here, the app shows **NEW VERSION READY → UPDATE NOW** the next time it's opened online. Your data is kept.

For every change, bump both version numbers together:

- `APP_VERSION` in `index.html`
- `VERSION` in `sw.js`

On iPhone and iPad the page scrolls inside `#page` and the document itself never scrolls, because iOS can leave fixed bars stuck mid-screen. In `index.html`, read and set the scroll position with `pageY()`, `pageTo()` and `pageBy()`, not `window.scrollTo()`. The root is `100vh` tall in the installed app: with `100%`, iOS leaves the app one status bar short and a gap under the bottom bar.

## Files

| File | What it is |
| --- | --- |
| `index.html` | The whole app: markup, styles and code |
| `sw.js` | Offline cache and update handling |
| `manifest.webmanifest` | Name, colors and icons for installing |
| `icons/` | Home-screen icons |
| `fonts/` | The Exo 2 font (SIL Open Font License) |
| `world-watch/` | The WATCH tab: globe, news data and the script that fetches it |
| `sync-template/` | Files for your private sync repo, including the Canvas workflow |

## License

MIT. Use it, fork it, change it. See [LICENSE](LICENSE).
