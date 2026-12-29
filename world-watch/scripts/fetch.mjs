/* World Watch data. Run by .github/workflows/world-watch.yml every 3 hours: reads the free sources and writes
   data/events.json. Needs Node 20+ and nothing else. If one source is down the others still run, and events
   already saved stay until they are 14 days old. */
import { readFile, writeFile } from 'node:fs/promises';
import { inflateRawSync } from 'node:zlib';
import { COUNTRIES, findCountry, countryFromPlace } from './places.mjs';
import { TOPICS, brief, clean, dedupe, eventId, parseFeed, parseGeoHtml, safeUrl, topicOf } from './lib.mjs';

const ROOT = new URL('../', import.meta.url), OUT = new URL('data/events.json', ROOT);
const NOW = Date.now(), DAY = 864e5, KEEP = 14 * DAY, MAX_EVENTS = 1600, PER_TOPIC = 500;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const sources = {};

async function get(url, { json = false, tries = 2, wait = 6000, timeout = 30000, bytes = false } = {}) {
  let err;
  for (let i = 0; i < tries; i++) {
    if (i) await sleep(wait);
    try {
      const r = await fetch(url, { signal: AbortSignal.timeout(timeout), headers: { 'User-Agent': 'Mozilla/5.0 (compatible; world-watch-feed-reader/1.0)', Accept: json ? 'application/json' : 'application/rss+xml, application/atom+xml, application/xml, text/xml, */*' } });
      if (!r.ok) { const e = new Error('HTTP ' + r.status); e.final = r.status >= 400 && r.status < 500 && r.status !== 429; throw e; }
      if (bytes) { const b = Buffer.from(await r.arrayBuffer()); if (b.length > 40e6) throw new Error('reply too large'); return b; }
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
  url = safeUrl(url); if (skip.some((d) => ('.' + host(url)).endsWith('.' + d))) return null;
  title = clean(title, 220);
  if (!url || title.length < 12 || !TOPICS.includes(topic)) return null;
  if (!(time > 0) || time > NOW + 36e5) time = NOW;
  if (NOW - time > KEEP) return null;
  const c = COUNTRIES[country];
  if (!(Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180)) { lat = c ? c.lat : null; lng = c ? c.lng : null; }
  return { id: eventId(url), title, source: clean(source, 60), url, country: c ? c.code : '', lat: lat == null ? null : +(+lat).toFixed(2), lng: lng == null ? null : +(+lng).toFixed(2), topic, time, summary: summary || '' };
}
const skip = []; /* sites left out, from feeds.json */
const host = (u) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return ''; } };

/* GDELT asks for at most one request every 5 seconds. */
const GDELT = [
  ['Conflict', '(airstrike OR shelling OR "drone attack" OR ceasefire OR "armed clashes")'],
  ['Cyber', '(cyberattack OR ransomware OR "data breach" OR "state-sponsored hackers")'],
  ['Politics', '(sanctions OR "peace talks" OR "foreign minister" OR coup)'],
  ['Tech', '("export controls" OR semiconductor OR "undersea cable" OR "AI regulation")']
];
let lastGdelt = 0;
async function gdelt(url) { const w = lastGdelt + 6000 - Date.now(); if (w > 0) await sleep(w); try { return await get(url, { json: true, tries: 1, timeout: 20000 }); } finally { lastGdelt = Date.now(); } }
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
/* The GDELT APIs often don't answer GitHub's servers. The same data is published as files every 15 minutes, so read
   those instead: each row has a headline, its places with coordinates, and themes. */
const GDELT_FILES = 'https://storage.googleapis.com/data.gdeltproject.org/gdeltv2/';
function unzip(b) { /* one file per archive */
  if (b.length < 30 || b.readUInt32LE(0) !== 0x04034b50 || b.readUInt16LE(8) !== 8) throw new Error('not a zip file');
  return inflateRawSync(b.subarray(30 + b.readUInt16LE(26) + b.readUInt16LE(28)), { maxOutputLength: 200e6 }).toString('utf8');
}
const THEME = { Conflict: /ARMEDCONFLICT|MILITARY|CEASEFIRE|TERROR|REBEL|INSURGEN/, Cyber: /CYBER_ATTACK|CYBER/, Politics: /SANCTIONS|DIPLOMA|NEGOTIATIONS|ELECTION|COUP|TREATY|TRADE_DISPUTE|WB_2433_CONFLICT_AND_VIOLENCE/, Tech: /EXPORT_CONTROL|WB_667_ICT|ARTIFICIAL_INTELLIGENCE|WB_133_INFORMATION|SCIENCE/ };
async function gdeltFiles() {
  const stamp = /(\d{14})\.gkg/.exec(await get(GDELT_FILES + 'lastupdate.txt')); if (!stamp) throw new Error('no file list');
  const t = stamp[1], end = Date.UTC(+t.slice(0, 4), t.slice(4, 6) - 1, +t.slice(6, 8), +t.slice(8, 10), +t.slice(10, 12)), byTopic = {}; let ok = 0, err;
  for (const back of [0, 45, 90, 135]) {
    const at = end - back * 60000, name = new Date(at).toISOString().replace(/\D/g, '').slice(0, 14);
    try {
      for (const line of unzip(await get(GDELT_FILES + name + '.gkg.csv.zip', { bytes: true, tries: 1, timeout: 60000 })).split('\n')) {
        const f = line.split('\t'), title = clean((/<PAGE_TITLE>([\s\S]*?)<\/PAGE_TITLE>/.exec(f[26] || '') || [])[1], 220).replace(/\s+[|–-]\s+[^|–-]{2,40}$/, '');
        if (title.length < 30) continue;
        const topic = topicOf(title), country = topic && findCountry(title);
        if (!country || !THEME[topic].test(f[7] || '')) continue;
        /* A city or region inside the country the headline names, when the article gives one. */
        const spot = (f[9] || '').split(';').map((l) => l.split('#')).find((l) => l[0] !== '1' && countryFromPlace(l[1]) === country && l[4] && l[5]);
        const e = event({ title, url: f[4], source: f[3], time: at, topic, country, lat: spot ? +spot[4] : NaN, lng: spot ? +spot[5] : NaN });
        if (e) (byTopic[topic] = byTopic[topic] || []).push({ e });
      }
      ok++;
    } catch (x) { err = x; }
  }
  if (!ok) throw err;
  /* A story many outlets carry matters more: rank by how many headlines share its words, then keep a few per topic and country. */
  const out = [];
  for (const list of Object.values(byTopic)) {
    const seen = new Map(), words = (x) => new Set(x.e.title.toLowerCase().match(/[\p{L}\d]{4,}/gu) || []);
    for (const x of list) { x.words = words(x); for (const w of x.words) seen.set(w, (seen.get(w) || 0) + 1); }
    for (const x of list) x.score = [...x.words].reduce((n, w) => n + Math.log(seen.get(w)), 0) / Math.max(5, x.words.size);
    const per = {}; let n = 0;
    for (const x of dedupe(list.sort((a, b) => b.score - a.score).map((x) => x.e))) if (n < 6 && (per[x.country] = (per[x.country] || 0) + 1) <= 2) { out.push(x); n++; }
  }
  return out;
}
/* The ReliefWeb API only answers approved app names (since November 2025). Set the repo variable RELIEFWEB_APPNAME
   to use it; without one, its public RSS feed is read instead. */
async function reliefweb() {
  const app = process.env.RELIEFWEB_APPNAME;
  const make = (title, url, time, country, summary) => { const topic = / (de|du|des|del|para|pour|la|les|el) /i.test(title) ? '' : topicOf(title); return topic === 'Conflict' || topic === 'Politics' ? event({ title, url, source: 'ReliefWeb', time, topic, country, summary }) : null; };
  if (app) {
    const j = await get('https://api.reliefweb.int/v2/reports?appname=' + encodeURIComponent(app) + '&preset=latest&limit=60&fields[include][]=title&fields[include][]=url&fields[include][]=date.created&fields[include][]=primary_country.iso3&fields[include][]=primary_country.name&fields[include][]=body', { json: true });
    return (j.data || []).map((d) => { const f = d.fields || {}; return make(f.title, f.url, Date.parse((f.date || {}).created), countryFromPlace((f.primary_country || {}).name) || findCountry(f.title), brief(f.body, f.title)); }).filter(Boolean);
  }
  return parseFeed(await get('https://reliefweb.int/updates/rss.xml')).map((x) => {
    const place = clean(x.raw, 400).match(/Countr(?:y|ies):\s*([^.;]+?)(?:\s+(?:Source|Sources|Please)\b|$)/);
    return make(x.title, x.url, x.time, (place && countryFromPlace(place[1].split(',')[0])) || findCountry(x.title), brief(clean(x.raw, 1500).replace(/^Countr(?:y|ies):.*?Sources?:\s*[^.]*?(?=[A-Z][a-z]+ [a-z])/, ''), x.title));
  }).filter(Boolean);
}
/* CISA lists the maker's own notices in "notes", followed by its own links and NVD's. Keep the maker's, two at most. */
const notices = (s) => [...new Set((String(s || '').match(/https:\/\/[^\s;]+/g) || []).map(safeUrl))].filter((u) => u && !/(^|\.)(nist|cisa)\.gov$/.test(new URL(u).hostname)).slice(0, 2);
async function kev() {
  let j;
  try { j = await get('https://www.cisa.gov/sites/default/files/feeds/known_exploited_vulnerabilities.json', { json: true, tries: 1 }); }
  catch { j = await get('https://raw.githubusercontent.com/cisagov/kev-data/main/known_exploited_vulnerabilities.json', { json: true }); } /* CISA's own mirror */
  const day = (d) => (/^\d{4}-\d\d-\d\d$/.test(d || '') ? d : '');
  const list = (j.vulnerabilities || []).filter((v) => /^CVE-\d{4}-\d{4,}$/.test(v.cveID)).sort((a, b) => (a.dateAdded < b.dateAdded ? 1 : -1)).slice(0, 40)
    .map((v) => ({ cve: v.cveID, vendor: clean(v.vendorProject, 60), product: clean(v.product, 80), name: clean(v.vulnerabilityName, 160), added: day(v.dateAdded), due: day(v.dueDate), ransomware: v.knownRansomwareCampaignUse === 'Known', summary: brief(v.shortDescription), detail: clean(v.shortDescription, 1000),
      action: clean(v.requiredAction, 700).replace(/\s*\(see URL in Notes\)/gi, ''), notices: notices(v.notes) }));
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
const config = JSON.parse(await readFile(new URL('feeds.json', ROOT), 'utf8')), feeds = config.feeds.filter((f) => f && f.name && safeUrl(f.url));

skip.push(...(config.skipSites || []).map((d) => String(d).toLowerCase()));
const [fromRss, relief, cisa, geoDoc] = await Promise.all([
  Promise.all(feeds.map((f) => source(clean(f.name, 60), () => rss(f)))),
  source('ReliefWeb', reliefweb),
  source('CISA KEV', kev),
  (async () => {
    const api = [...await source('GDELT GEO', gdeltGeo), ...await source('GDELT DOC', gdeltDoc)];
    return api.length ? api : source('GDELT files', gdeltFiles);
  })()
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
