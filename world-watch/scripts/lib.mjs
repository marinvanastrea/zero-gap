/* Pure helpers for the fetch script: cleaning, sorting into topics, removing repeats. No network here, so they are easy to test. */
import { createHash } from 'node:crypto';

export const TOPICS = ['Conflict', 'Cyber', 'Politics', 'Tech'];
const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“', ndash: '–', mdash: '–', hellip: '…' };
const cp = (n) => { try { return n > 31 && n < 0x110000 ? String.fromCodePoint(n) : ' '; } catch { return ' '; } };
export function decode(s) {
  return String(s ?? '').replace(/&(#x[0-9a-f]{1,6}|#\d{1,7}|[a-z]{2,8});/gi, (m, e) =>
    e[0] === '#' ? cp(e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)) : ENT[e.toLowerCase()] ?? m);
}
/* Feed text is untrusted: keep plain text only. The page escapes it again when it draws it. */
export function clean(s, max = 300) {
  let t = decode(String(s ?? '').replace(/^\s*<!\[CDATA\[|\]\]>\s*$/g, ''));
  t = t.replace(/<(script|style)\b[\s\S]*?<\/\1\s*>/gi, ' ').replace(/<[^>]*>/g, ' ');
  t = decode(t).replace(/<[^>]*>/g, ' ').replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, ' ').replace(/\s+/g, ' ').trim();
  if (t.length <= max) return t;
  return t.slice(0, max).replace(/\s+\S*$/, '') + '…';
}
/* Two sentences at most. */
export function brief(s, title = '') {
  const t = clean(s, 1200).replace(/\s*(Continue reading|Read more|The post .* appeared first on .*)\.*…?$/i, '').replace(/^.{0,160}?Please refer to the attached \w+\.?\s*/i, '').trim();
  if (!t || t.toLowerCase() === title.toLowerCase()) return '';
  const parts = t.match(/[\s\S]+?(?:(?<!\b(?:U\.S|U\.N|U\.K|Mr|Ms|Dr|Gen|Lt|Sgt|St|No|Inc|vs|[A-Z]))[.!?]["”’)]*(?=\s|$)|$)/g) || [t];
  return clean(parts.slice(0, 2).join('').trim(), 320);
}
export function safeUrl(u) {
  try {
    const x = new URL(decode(String(u ?? '').trim()));
    if (x.protocol !== 'https:' && x.protocol !== 'http:') return '';
    if (x.username || x.password) return '';
    x.hash = '';
    for (const k of [...x.searchParams.keys()]) if (/^(utm_|at_|ns_|cmp|ref$|src$|smid$|fbclid|gclid|traffic_source)/i.test(k)) x.searchParams.delete(k);
    return x.href.length <= 600 ? x.href : '';
  } catch { return ''; }
}
export const urlKey = (u) => u.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '').toLowerCase();
export const eventId = (u) => createHash('sha256').update(urlKey(u)).digest('hex').slice(0, 12);

const CYBER = /\b(cyber\w*|hack(?:s|ed|er|ers|ing)?|ransomware|malware|phishing|spyware|botnets?|infostealers?|data (?:breach|leak)|zero[- ]day|vulnerabilit\w+|exploit(?:ed|s|ation)?|CVE-\d+|DDoS|backdoors?|CISA|patch(?:es|ed)? (?:flaw|bug)s?)\b/i;
const WAR = /\b(war|wars|warfare|airstrikes?|air strikes?|air raids?|strikes? (?:on|in|near|kill\w*|hit)|missiles?|drones?|shelling|shelled|bomb(?:s|ed|ing|ings|ardment)?|ceasefire|truce|troops|soldiers?|militants?|militias?|rebels?|insurgen\w+|jihadists?|offensive|frontline|front line|invasion|gunmen|gangs?|armed groups?|clashes|hostages?|massacre|genocide|airspace|blockade|warships?|army|military|Hamas|Hezbollah|Houthis?|M23|RSF|JNIM|al-Shabaab|Islamic State|ISIS|guerrillas?)\b/i;
const TECH = /\b(AI|artificial intelligence|semiconductors?|chips?|chipmakers?|Nvidia|TSMC|OpenAI|Anthropic|Google|Microsoft|Apple|Meta|TikTok|Huawei|satellites?|SpaceX|Starlink|quantum|export controls?|data cent(?:er|re)s?|undersea cables?|5G|social media|robots?|tech (?:giant|firm|compan)\w*)\b/;
const POL = /\b(presidents?|prime minister|ministers?|parliament|congress|senate|elections?|votes?|voters?|sanctions?|tariffs?|treaty|diploma\w+|summit|talks|protests?|coup|opposition|government|cabinet|supreme court|impeach\w+|referendum|U\.?N\.?|United Nations|NATO|EU|European Union|OPEC|embass\w+|foreign policy|trade deal|refugees?|migra\w+|asylum|deport\w+|border|Kremlin|White House|humanitarian|human rights|oil prices?)\b/i;
/* '' means the story fits no topic (sport, celebrity, weather) and is left out. */
export function topicOf(title, summary = '') {
  for (const t of [title, summary]) {
    if (CYBER.test(t)) return 'Cyber';
    if (WAR.test(t)) return 'Conflict';
    if (TECH.test(t)) return 'Tech';
    if (POL.test(t)) return 'Politics';
  }
  return '';
}

const STOP = new Set('a an the of in on at to for and or as is are was were be by with from after over amid says say said new its his her their it that this will has have more than how why what who'.split(' '));
const tokens = (t) => new Set(t.toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, ' ').split(/\s+/).filter((w) => w.length > 1 && !STOP.has(w)));
export function similar(a, b) {
  let n = 0; for (const w of a) if (b.has(w)) n++;
  const min = Math.min(a.size, b.size), all = a.size + b.size - n;
  return min >= 4 && (n / all >= 0.6 || (min >= 6 && n / min >= 0.85));
}
/* Keeps one event per URL and per story. Of two copies the first in the list wins, so pass saved events first. */
export function dedupe(events) {
  const urls = new Set(), kept = [], byWord = new Map();
  for (const e of events) {
    const k = urlKey(e.url); if (urls.has(k)) continue;
    const tk = tokens(e.title), near = new Set();
    for (const w of tk) for (const i of byWord.get(w) || []) near.add(i);
    let dup = null;
    for (const i of near) if (Math.abs(kept[i].e.time - e.time) < 3 * 864e5 && similar(kept[i].tk, tk)) { dup = kept[i].e; break; }
    urls.add(k);
    if (dup) { if (!dup.summary && e.summary) dup.summary = e.summary; continue; }
    const i = kept.push({ e, tk }) - 1;
    for (const w of tk) { if (!byWord.has(w)) byWord.set(w, []); byWord.get(w).push(i); }
  }
  return kept.map((x) => x.e);
}

/* Small RSS and Atom reader. Pattern based on purpose: nothing in a feed is expanded, loaded or run. */
export function parseFeed(xml) {
  const out = [], one = (b, ...names) => { for (const n of names) { const m = b.match(new RegExp('<' + n + '(?:\\s[^>]*)?>([\\s\\S]*?)</' + n + '\\s*>', 'i')); if (m && m[1].trim()) return m[1]; } return ''; };
  for (const m of String(xml).matchAll(/<(item|entry)(?:\s[^>]*)?>([\s\S]*?)<\/\1\s*>/gi)) {
    const b = m[2], alt = b.match(/<link\b(?=[^>]*\bhref=["']([^"']+)["'])(?![^>]*\brel=["'](?!alternate))[^>]*>/i);
    out.push({ title: clean(one(b, 'title'), 220), url: safeUrl(clean(one(b, 'link'), 700)) || safeUrl(alt && alt[1]) || safeUrl(clean(one(b, 'guid', 'id'), 700)),
      time: Date.parse(clean(one(b, 'pubDate', 'published', 'updated', 'dc:date'), 60)) || 0, raw: one(b, 'description', 'summary', 'content:encoded', 'content') });
    if (out.length >= 80) break;
  }
  return out;
}
/* GDELT GEO popups: <a href="…" title="…">…</a> per article */
export function parseGeoHtml(html) {
  const out = [];
  for (const m of String(html ?? '').matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi)) {
    const at = (n) => (m[1].match(new RegExp('\\b' + n + '=(?:"([^"]*)"|\'([^\']*)\')', 'i')) || []).slice(1).find(Boolean) || '';
    const url = safeUrl(at('href')), title = clean(at('title') || m[2], 220);
    if (url && title.length > 12) out.push({ url, title });
  }
  return out;
}
