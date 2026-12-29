# World Watch

A world-events tracker on a 3D globe. It is self-contained so it can be split into its own app: `world-watch.js` exports `mount(host)`, and the app around it passes in the theme, the saved pins and, optionally, private text.

## Edit by hand

| File | What it does |
| --- | --- |
| `feeds.json` | RSS feeds. `topic` is `Auto`, `Conflict`, `Cyber`, `Politics` or `Tech`. Saving it on `main` starts a data run. |
| `conflicts.json` | The highlighted conflicts, with "How it could affect you" (`forMe`), "The next few years" (`future`) and `reviewed`. This text is analysis, not news. |
| `profile.json` | The angles `forMe` covers. |

These files are public, so personal details never go in them. The site owner can keep a private version of the `forMe` texts in `world-watch-personal.json` in the private inbox repo: `{"reviewed": "2026-01-31", "forMe": {"<conflict id>": "…"}}`. The app reads it on devices already connected to that repo. Everyone else sees the public text.

## Data

`.github/workflows/world-watch.yml` runs `scripts/fetch.mjs` every 3 hours (or from Actions → World Watch data → Run workflow). It writes `data/events.json`, pulls and commits. GitHub Pages then publishes the change.

- **Sources:** GDELT (the GEO 2.0 and DOC 2.0 APIs, or GDELT's own 15-minute files when the APIs don't answer), ReliefWeb, CISA Known Exploited Vulnerabilities, and the feeds in `feeds.json`. If one fails, the rest still run and saved events stay. CISA entries open in the app with the full text; NVD is not linked because its pages lay out badly on iPhone.
- **ReliefWeb** only answers approved app names. Ask for one at https://apidoc.reliefweb.int/ and save it as the repo variable `RELIEFWEB_APPNAME`. Without it, the public RSS feed is used.
- **Events** are kept for 14 days, up to 1,600. Repeats are removed by address and by similar title. A story that names only a country sits at that country's center, and one that names none is listed but not pinned. Topic and country are guessed from keywords, so some will be wrong.
- Feed text is treated as untrusted: tags are removed, only `http` and `https` links are kept, and the page escapes everything it shows.

## Files

`globe.js` wraps globe.gl. `vendor/globe.gl-2.46.2.min.js` includes three.js; both are MIT. `geo/` comes from [Natural Earth](https://www.naturalearthdata.com/) (public domain): 1:110m borders, plus country centers from the 1:50m set. One change was made: Crimea is drawn as part of Ukraine, in line with UN General Assembly resolution 68/262.
