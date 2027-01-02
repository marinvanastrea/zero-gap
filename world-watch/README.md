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

- `globe.js` draws the planet with one shader: map, clouds, day and night (the sun's real position now), country colors and the rim glow. globe.gl handles the camera and the pins.
- `briefing.js` is **Play briefing**: up to 6 top stories, one per country, on a full-screen globe. `pickStories` decides which: pinned matches first, then the countries with the most events.
- `img/`: the map is baked from [Natural Earth](https://www.naturalearthdata.com/) 1:50m shaded relief and ocean bottom; the clouds are "fair weather" from [Natural Earth III](https://www.shadedrelief.com/natural3/). Both are public domain. The clouds are decoration, not live weather. The 4096 px map only loads after zooming in or on a big screen.
- `geo/`: Natural Earth 1:50m countries and borders, simplified. One change was made: Crimea is drawn as part of Ukraine, in line with UN General Assembly resolution 68/262.
- `vendor/`: globe.gl 2.46.2 and three.js 0.188.0 (both MIT) in one file. To rebuild: `npm i globe.gl@2.46.2 esbuild`, then `npx esbuild entry.js --bundle --minify --format=esm --target=safari16 --legal-comments=none`.
