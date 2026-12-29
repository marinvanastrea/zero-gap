/* World Watch data. Run by .github/workflows/world-watch.yml every 3 hours: reads the free sources and writes
   data/events.json. Needs Node 20+ and nothing else. If one source is down the others still run, and events
   already saved stay until they are 14 days old. */
import { readFile, writeFile } from 'node:fs/promises';
import { COUNTRIES, findCountry, countryFromPlace } from './places.mjs';
import { TOPICS, brief, clean, dedupe, eventId, parseFeed, parseGeoHtml, safeUrl, topicOf } from './lib.mjs';

const ROOT = new URL('../', import.meta.url), OUT = new URL('data/events.json', ROOT);
const NOW = Date.now(), DAY = 864e5, KEEP = 14 * DAY, MAX_EVENTS = 800, PER_TOPIC = 260;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const sources = {};

async function get(url, { json = false, tries = 2, wait = 6000 } = {}) {
  let err;
  for (let i = 0; i < tries; i++) {
    if (i) await sleep(wait);
    try {
      const r = await fetch(url, { signal: AbortSignal.timeout(30000), headers: { 'User-Agent': 'Mozilla/5.0 (compatible; world-watch-feed-reader/1.0)', Accept: json ? 'application/json' : 'application/rss+xml, application/atom+xml, application/xml, text/xml, */*' } });
      if (!r.ok) { const e = new Error('HTTP ' + r.status); e.final = r.status >= 400 && r.status < 500 && r.status !== 429; throw e; }
      const text = await r.text();
      if (text.length > 12e6) throw new Error('reply too large');
      if (!json) return text;
      try { return JSON.parse(text); } catch { throw new Error('not JSON: ' + clean(text, 80)); }
    } catch (e) { err = e; if (e.final) break; }
  }
  throw err;
}
/* Runs one source on its own, so a failure never stops the rest. */
async function source(name, fn) {
  try { const list = await fn(); sources[name] = { ok: true, n: list.length }; console.log('ok   ' + name + ': ' + list.length); return list; }
  catch (e) { const msg = clean((e && (e.cause?.code || e.message)) || 'failed', 120); sources[name] = { ok: false, n: 0, err: msg }; console.log('FAIL ' + name + ': ' + msg); return []; }
}
function event({ title, url, source, time, topic, country, lat, lng, summary }) {
  url = safeUrl(url); title = clean(title, 220);
  if (!url || title.length < 12 || !TOPICS.includes(topic)) return null;
  if (!(time > 0) || time > NOW + 36e5) time = NOW;
  if (NOW - time > KEEP) return null;
  const c = COUNTRIES[country];
  if (!(Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180)) { lat = c ? c.lat : null; lng = c ? c.lng : null; }
  return { id: eventId(url), title, source: clean(source, 60), url, country: c ? c.code : '', lat: lat == null ? null : +(+lat).toFixed(2), lng: lng == null ? null : +(+lng).toFixed(2), topic, time, summary: summary || '' };
}
const host = (u) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return ''; } };

/* GDELT asks for at most one request every 5 seconds. */
const GDELT = [
  ['Conflict', '(airstrike OR shelling OR "drone attack" OR ceasefire OR "armed clashes")'],
  ['Cyber', '(cyberattack OR ransomware OR "data breach" OR "state-sponsored hackers")'],
  ['Politics', '(sanctions OR "peace talks" OR "foreign minister" OR coup)'],
  ['Tech', '("export controls" OR semiconductor OR "undersea cable" OR "AI regulation")']
];
let lastGdelt = 0;
async function gdelt(url) { const w = lastGdelt + 6000 - Date.now(); if (w > 0) await sleep(w); try { return await get(url, { json: true, tries: 2, wait: 15000 }); } finally { lastGdelt = Date.now(); } }
async function gdeltGeo() {
  const out = []; let err, ok = 0;
  for (const [topic, q] of GDELT) {
    try {
      const j = await gdelt('https://api.gdeltproject.org/api/v2/geo/geo?format=geojson&mode=pointdata&timespan=1d&maxpoints=60&query=' + encodeURIComponent(q + ' sourcelang:english'));
      ok++;
      for (const f of j.features || []) {
        const p = f.properties || {}, g = (f.geometry || {}).coordinates || [], country = countryFromPlace(p.name);
        for (const a of parseGeoHtml(p.html).slice(0, 2)) if (country) out.push(event({ ...a, source: host(a.url), time: NOW, topic, country, lat: +g[1], lng: +g[0] }));
      }
    } catch (e) { err = e; if (!ok) break; }
  }
  if (!ok) throw err || new Error('no reply');
  return out.filter(Boolean);
}
async function gdeltDoc() {
  const out = []; let err, ok = 0;
  for (const [topic, q] of GDELT) {
    try {
      const j = await gdelt('https://api.gdeltproject.org/api/v2/doc/doc?mode=artlist&format=json&timespan=1d&maxrecords=75&sort=hybridrel&query=' + encodeURIComponent(q + ' sourcelang:english'));
      ok++;
      for (const a of j.articles || []) {
        const m = /^(\d{4})(\d\d)(\d\d)T(\d\d)(\d\d)/.exec(a.seendate || ''), country = findCountry(a.title);
        if (country) out.push(event({ title: String(a.title).replace(/\s+([,.:;?!])/g, '$1'), url: a.url, source: a.domain, time: m ? Date.UTC(m[1], m[2] - 1, m[3], m[4], m[5]) : NOW, topic, country }));
      }
    } catch (e) { err = e; if (!ok) break; }
  }
  if (!ok) throw err || new Error('no reply');
  return out.filter(Boolean);
}
/* The ReliefWeb API only answers approved app names (since November 2025). Set the repo variable RELIEFWEB_APPNAME
   to use it; without one, its public RSS feed is read instead. */
async function reliefweb() {
  const app = process.env.RELIEFWEB_APPNAME;
  const make = (title, url, time, country, summary) => { const topic = topicOf(title, summary); return topic === 'Conflict' || topic === 'Politics' ? event({ title, url, source: 'ReliefWeb', time, topic, country, summary }) : null; };
  if (app) {
    const j = await get('https://api.reliefweb.int/v2/reports?appname=' + encodeURIComponent(app) + '&preset=latest&limit=60&fields[include][]=title&fields[include][]=url&fields[include][]=date.created&fields[include][]=primary_country.iso3&fields[include][]=primary_country.name&fields[include][]=body', { json: true });
    return (j.data || []).map((d) => { const f = d.fields || {}; return make(f.title, f.url, Date.parse((f.date || {}).created), countryFromPlace((f.primary_country || {}).name) || findCountry(f.title), brief(f.body, f.title)); }).filter(Boolean);
  }
  return parseFeed(await get('https://reliefweb.int/updates/rss.xml')).map((x) => {
    const place = clean(x.raw, 400).match(/Countr(?:y|ies):\s*([^.;]+?)(?:\s+(?:Source|Sources|Please)\b|$)/);
    return make(x.title, x.url, x.time, (place && countryFromPlace(place[1].split(',')[0])) || findCountry(x.title), brief(clean(x.raw, 1500).replace(/^Countr(?:y|ies):.*?Sources?:\s*[^.]*?(?=[A-Z][a-z]+ [a-z])/, ''), x.title));
  }).filter(Boolean);
}
async function kev() {
  let j;
  try { j = await get('https://www.cisa.gov/sites/default/files/feeds/known_exploited_vulnerabilities.json', { json: true, tries: 1 }); }
  catch { j = await get('https://raw.githubusercontent.com/cisagov/kev-data/main/known_exploited_vulnerabilities.json', { json: true }); } /* CISA's own mirror */
  const day = (d) => (/^\d{4}-\d\d-\d\d$/.test(d || '') ? d : '');
  const list = (j.vulnerabilities || []).filter((v) => /^CVE-\d{4}-\d{4,}$/.test(v.cveID)).sort((a, b) => (a.dateAdded < b.dateAdded ? 1 : -1)).slice(0, 40)
    .map((v) => ({ cve: v.cveID, vendor: clean(v.vendorProject, 60), product: clean(v.product, 80), name: clean(v.vulnerabilityName, 160), added: day(v.dateAdded), due: day(v.dueDate), ransomware: v.knownRansomwareCampaignUse === 'Known', summary: brief(v.shortDescription) }));
  if (!list.length) throw new Error('empty list');
  return list;
}
async function rss(feed) {
  return parseFeed(await get(feed.url)).map((x) => {
    const summary = brief(x.raw, x.title), topic = TOPICS.includes(feed.topic) ? feed.topic : topicOf(x.title, summary);
    return event({ title: x.title, url: x.url, source: feed.name, time: x.time, topic, country: findCountry(x.title) || findCountry(summary) || feed.country || '', summary });
  }).filter(Boolean);
}

let old = { events: [], kev: [] };
try { old = JSON.parse(await readFile(OUT, 'utf8')); } catch (e) { if (e.code !== 'ENOENT') console.log('Starting fresh: ' + e.message); }
const feeds = JSON.parse(await readFile(new URL('feeds.json', ROOT), 'utf8')).feeds.filter((f) => f && f.name && safeUrl(f.url));

const [fromRss, relief, cisa, geoDoc] = await Promise.all([
  Promise.all(feeds.map((f) => source(clean(f.name, 60), () => rss(f)))),
  source('ReliefWeb', reliefweb),
  source('CISA KEV', kev),
  (async () => [...await source('GDELT GEO', gdeltGeo), ...await source('GDELT DOC', gdeltDoc)])()
]);
if (!Object.values(sources).some((s) => s.ok)) { console.error('Every source failed. Leaving data/events.json as it is.'); process.exit(1); }

/* Saved events go first: they keep their first-seen time. Among new ones, feeds with a summary win over GDELT. */
const all = dedupe([...(old.events || []), ...fromRss.flat(), ...relief, ...geoDoc]).filter((e) => NOW - e.time < KEEP).sort((a, b) => b.time - a.time || (a.id < b.id ? -1 : 1));
const n = {}, events = all.filter((e) => (n[e.topic] = (n[e.topic] || 0) + 1) <= PER_TOPIC).slice(0, MAX_EVENTS);
const kevList = cisa.length ? cisa : old.kev || [];
/* One event per line keeps each commit small. */
const lines = (a) => '[\n' + a.map((x) => JSON.stringify(x)).join(',\n') + '\n]';
await writeFile(OUT, '{"v":1,"updated":' + NOW + ',\n"sources":' + JSON.stringify(sources) + ',\n"events":' + lines(events) + ',\n"kev":' + lines(kevList) + '}\n');
console.log('Saved ' + events.length + ' events (' + TOPICS.map((t) => t + ' ' + Math.min(n[t] || 0, PER_TOPIC)).join(', ') + ') and ' + kevList.length + ' CISA entries.');
