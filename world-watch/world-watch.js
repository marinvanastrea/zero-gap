/* World Watch: conflicts, geopolitics and cybersecurity on a 3D globe.
   Self-contained on purpose, so it can become its own app: everything it needs from the app around it comes in
   through `host` (theme, saved pins, optional private text). See README.md. */
const V = new URL(import.meta.url).search;
const url = (p) => new URL(p, import.meta.url).href;
const TOPICS = ['Conflict', 'Cyber', 'Politics', 'Tech'], HOUR = 36e5, DAY = 24 * HOUR, RECHECK = 15 * 60000, MAX_PINS = 500;
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const safe = (u) => { try { const x = new URL(u); return x.protocol === 'https:' || x.protocol === 'http:' ? x.href : ''; } catch { return ''; } };
const low = (s) => String(s || '').toLowerCase();
const has = (text, word) => { const w = low(word).trim(); if (!w) return false; return new RegExp('(?<![\\p{L}\\p{N}])' + w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + (w.length < 4 ? '(?![\\p{L}\\p{N}])' : ''), 'u').test(low(text)); };
function ago(t) { const m = Math.max(0, Math.round((Date.now() - t) / 60000)); return m < 1 ? 'just now' : m < 60 ? m + ' min ago' : m < 48 * 60 ? Math.round(m / 60) + ' h ago' : Math.round(m / 1440) + ' days ago'; }
const day = (d) => { const x = typeof d === 'number' ? new Date(d) : new Date(d + 'T12:00:00'); return isNaN(x) ? '' : x.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: x.getFullYear() === new Date().getFullYear() ? undefined : 'numeric' }); };
const plural = (n, w) => n + ' ' + w + (n === 1 ? '' : 's');
async function json(path, live) { const r = await fetch(url(path + (live ? '' : V)), { cache: 'no-cache' }); if (!r.ok) throw new Error(path + ' ' + r.status); return r.json(); }

export function mount(host) {
  const st = { data: null, conflicts: [], personal: null, topic: '', hours: 24, q: '', tab: 'globe', more: 12, kev: 15, stack: [], err: '', checked: 0 };
  let names = new Map(), centers = new Map(), globe = null, brief = null, pickStories = null, globeState = 'idle', shown = false, seen = true, timer = 0, clock = 0, back = null;

  const root = document.createElement('div'); root.className = 'ww';
  root.innerHTML = '<div class="ww-head"><div><h1>World Watch</h1><p class="ww-up" id="ww-up" role="status"></p></div>' +
    '<div class="ww-seg" role="group" aria-label="View"><button type="button" data-ww="tab" data-v="globe">Globe</button><button type="button" data-ww="tab" data-v="cyber">Cyber</button></div></div>' +
    '<div class="ww-g"><form class="ww-find" role="search"><label class="ww-sr" for="ww-q">Search a country or keyword</label><input id="ww-q" type="search" placeholder="Country or keyword" autocomplete="off" autocapitalize="off" spellcheck="false" enterkeyhint="search"><div class="ww-seg" role="group" aria-label="Time"><button type="button" data-ww="hours" data-v="24">24h</button><button type="button" data-ww="hours" data-v="168">7d</button></div></form>' +
    '<div class="ww-topics" role="group" aria-label="Topic"></div><div class="ww-hintrow"></div>' +
    '<div class="ww-stage"><div class="ww-load">Loading the globe</div><button type="button" class="ww-play" data-ww="brief" hidden><i aria-hidden="true"></i>Play briefing</button><div class="ww-zoom"><button type="button" data-ww="zoom" data-v="0.55" aria-label="Zoom in">+</button><button type="button" data-ww="zoom" data-v="1.8" aria-label="Zoom out">−</button></div></div>' +
    '<p class="ww-key"><i class="ww-k1"></i>Major conflict<i class="ww-k2"></i>More events, stronger color</p>' +
    '<div class="ww-cols"><section class="ww-card ww-digest"></section><section class="ww-card ww-conf"></section></div><section class="ww-card ww-latest"></section></div>' +
    '<div class="ww-c" hidden></div>';
  const $ = (s) => root.querySelector(s), stage = $('.ww-stage'), input = $('#ww-q');
  const sheet = document.createElement('aside'); sheet.className = 'ww-sheet'; sheet.hidden = true; sheet.setAttribute('role', 'dialog'); sheet.setAttribute('aria-labelledby', 'ww-st');

  /* ---- data ---- */
  const events = () => (st.data && st.data.events) || [];
  const cname = (c) => names.get(c) || '';
  const pins = () => host.getPins();
  const text = (e) => e.title + ' ' + e.summary + ' ' + cname(e.country);
  const pinned = (e, list = pins()) => list.some((p) => (p[0] === 'c' ? e.country === p.slice(2) : has(text(e), p.slice(2))));
  const conflict = (id) => st.conflicts.find((c) => c.id === id);
  const about = (c) => events().filter((e) => c.outline.includes(e.country) || c.keywords.some((k) => has(e.title, k)));
  function codeFor(q) { const w = low(q).trim(); if (w.length < 2) return ''; let start = ''; for (const [c, n] of names) { if (low(n) === w) return c; if (w.length > 3 && !start && low(n).startsWith(w)) start = c; } return start; }
  function filtered() {
    const q = st.q.trim(), code = codeFor(q), since = Date.now() - st.hours * HOUR;
    return events().filter((e) => e.time >= since && (!st.topic || e.topic === st.topic) && (!q || (code && e.country === code) || has(text(e) + ' ' + e.source, q)));
  }
  async function load(first) {
    try {
      const d = await json('data/events.json', true); st.checked = Date.now(); st.err = '';
      if (!st.data || d.updated !== st.data.updated) { st.data = { ...d, events: (d.events || []).filter((e) => e && e.title && safe(e.url) && TOPICS.includes(e.topic)) }; if (!first) draw(); }
    } catch (e) { st.err = navigator.onLine === false ? 'No connection.' : 'Could not load the latest events.'; if (!first) drawHead(); }
  }
  async function start() {
    const [geo, borders, list, conf] = await Promise.all([json('geo/countries-50m.geojson'), json('geo/borders-50m.json'), json('geo/countries.json'), json('conflicts.json'), load(true)]);
    for (const [c, n, lat, lng, size] of list) { names.set(c, n); centers.set(c, { lat, lng, size }); }
    st.conflicts = conf.conflicts || [];
    draw(); openGlobe(geo, borders);
    /* The app may hold private "How it could affect you" text for its owner. Everyone else sees the public one. */
    Promise.resolve(host.loadPersonal ? host.loadPersonal() : null).then((p) => { if (p && p.forMe && typeof p.forMe === 'object') { st.personal = p; drawSheet(); } }).catch(() => {});
  }
  async function openGlobe(geo, borders) {
    globeState = 'loading';
    try {
      const [{ createGlobe }, B] = await Promise.all([import('./globe.js' + V), import('./briefing.js' + V)]);
      globe = await createGlobe(stage, { geo, borders, sizes: new Map([...centers].map(([c, v]) => [c, v.size])), onPick, onLost: () => { globeState = 'lost'; stageNote('The globe stopped. Reload the page to bring it back. The lists below still work.'); } });
      globeState = 'on'; $('.ww-load').hidden = true; globe.setTheme(colors()); globe.outlines([...new Set(st.conflicts.flatMap((c) => c.outline))]); drawGlobe(); live(); globe.spin();
      pickStories = B.pickStories;
      brief = B.createBriefing({ stage, globe, esc, dot, ago, nameOf: cname, sizeOf: (c) => (centers.get(c) || {}).size, onEnd: (id) => { drawGlobe(); live(); if (id) acts.event(id, root); else { const v = centers.get(codeFor(st.q)); globe.fly(v ? v.lat : 22, v ? v.lng : 20, innerWidth < 700 ? 2.5 : 1.9, 1200); } } });
      $('.ww-play').hidden = false; root.__globe = globe; root.__brief = brief;
    } catch (e) { console.warn('[world watch]', e); globeState = 'off'; stageNote('This browser could not draw the 3D globe. The lists below still work.'); }
  }
  const stageNote = (t) => { const n = $('.ww-load'); n.hidden = false; n.classList.add('ww-still'); n.textContent = t; };
  /* The planet looks the same in every theme. Busy countries glow in the theme's own accent color. */
  const HEAT = { forest: '#b5d46a', plum: '#f2a0c4' };
  const colors = () => ({ heat: (host.theme() !== 'light' && HEAT[host.skin ? host.skin() : '']) || '#f29b4b', alarm: '#ff545c' });

  /* ---- drawing ---- */
  function put(sel, html) { const n = typeof sel === 'string' ? $(sel) : sel; if (n.__h !== html) { n.innerHTML = html; n.__h = html; } }
  const dot = (t) => '<i class="ww-dot ww-' + low(t) + '" aria-hidden="true"></i>';
  const row = (e, mine) => '<li><button type="button" class="ww-row" data-ww="event" data-v="' + esc(e.id) + '">' + dot(e.topic) + '<span class="ww-rt"><b>' + esc(e.title) + '</b><span>' + (mine ? '<em class="ww-badge">Pinned</em>' : '') + esc([cname(e.country), e.source, ago(e.time)].filter(Boolean).join(' · ')) + '</span></span></button></li>';
  const tally = (list) => { const n = {}; for (const e of list) n[e.topic] = (n[e.topic] || 0) + 1; return n; };
  const countsHTML = (list) => { const n = tally(list); return '<dl class="ww-counts">' + TOPICS.map((t) => '<div>' + '<dt>' + dot(t) + t + '</dt><dd>' + (n[t] || 0) + '</dd></div>').join('') + '</dl>'; };

  function drawHead() {
    const d = st.data, late = d && d.updated && Date.now() - d.updated > 8 * HOUR;
    put('#ww-up', st.err ? esc(st.err) + ' <button type="button" class="ww-link" data-ww="retry">Try again</button>' : !d ? 'Loading' : !d.updated ? 'Waiting for the first update' : 'Updated ' + ago(d.updated) + (late ? '. New data is running late.' : ''));
    root.querySelectorAll('.ww-seg button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.ww === 'tab' ? st.tab === b.dataset.v : st.hours === +b.dataset.v)));
  }
  function drawGlobe(list = filtered()) {
    if (globeState !== 'on') return;
    const n = new Map(), mine = pins(); for (const e of list) if (e.country) n.set(e.country, (n.get(e.country) || 0) + 1);
    const placed = list.filter((e) => e.lat != null && e.lng != null).map((e) => ({ id: e.id, lat: e.lat, lng: e.lng, country: e.country, topic: e.topic, title: e.title, time: e.time, pinned: pinned(e, mine) }));
    placed.sort((a, b) => b.pinned - a.pinned || b.time - a.time);
    globe.setCounts(n); if (!brief || !brief.isOpen()) globe.setPins(placed.slice(0, MAX_PINS));
  }
  function draw() {
    drawHead();
    const mine = pins(), list = filtered(), all = events(), last24 = all.filter((e) => Date.now() - e.time < DAY), q = st.q.trim(), code = codeFor(q);
    put('.ww-topics', ['', ...TOPICS].map((t) => '<button type="button" data-ww="topic" data-v="' + t + '" aria-pressed="' + (st.topic === t) + '">' + (t ? dot(t) : '') + (t || 'All') + '</button>').join(''));
    const pinKey = code ? 'c:' + code : 'k:' + low(q);
    put('.ww-hintrow', q.length < 2 ? '' : (code ? '<button type="button" class="ww-btn" data-ww="country" data-v="' + code + '">Go to ' + esc(cname(code)) + '</button>' : '') + (mine.includes(pinKey) ? '<span class="ww-dim">On your watchlist</span>' : '<button type="button" class="ww-btn" data-ww="pin" data-v="' + esc(pinKey) + '">Pin “' + esc(code ? cname(code) : q) + '”</button>'));

    const hits = mine.length ? all.filter((e) => pinned(e, mine)).slice(0, 5) : [];
    put('.ww-digest', '<h2>Last 24 hours</h2>' + countsHTML(last24) + '<h3>Watchlist</h3>' +
      (mine.length ? '<div class="ww-pins">' + mine.map((p) => { const n = p[0] === 'c' ? cname(p.slice(2)) || p.slice(2) : p.slice(2); return '<span><button type="button" data-ww="' + (p[0] === 'c' ? 'country' : 'search') + '" data-v="' + esc(p.slice(2)) + '">' + esc(n) + '</button><button type="button" data-ww="pin" data-v="' + esc(p) + '" aria-label="Unpin ' + esc(n) + '">✕</button></span>'; }).join('') + '</div>' + (hits.length ? '<ul class="ww-list">' + hits.map((e) => row(e)).join('') + '</ul>' : '<p class="ww-dim">Nothing new for your pins yet.</p>')
        : '<p class="ww-dim">Pin a country from its panel, or search a word above and pin it. The newest matches show here.</p>'));
    put('.ww-conf', '<h2>Major conflicts</h2><ul class="ww-clist">' + st.conflicts.map((c) => '<li><button type="button" data-ww="conflict" data-v="' + esc(c.id) + '"><b>' + esc(c.name) + '</b><span>' + about(c).filter((e) => Date.now() - e.time < st.hours * HOUR).length + '</span></button></li>').join('') + '</ul>');
    const order = [...list.filter((e) => pinned(e, mine)), ...list.filter((e) => !pinned(e, mine))], cut = order.slice(0, st.more);
    put('.ww-latest', '<h2>Latest <small>' + plural(list.length, 'event') + ', ' + (st.hours === 24 ? '24 hours' : '7 days') + '</small></h2>' + (cut.length ? '<ul class="ww-list">' + cut.map((e) => row(e, pinned(e, mine))).join('') + '</ul>' + (order.length > cut.length ? '<button type="button" class="ww-btn" data-ww="more">Show more</button>' : '')
      : '<p class="ww-dim">' + (!all.length ? 'No events yet. They arrive with the next update.' : 'Nothing matches. ' + (st.hours === 24 ? 'Try 7d or another word.' : 'Try another word or topic.')) + '</p>'));
    $('.ww-g').hidden = st.tab !== 'globe'; $('.ww-c').hidden = st.tab !== 'cyber';
    if (st.tab === 'cyber') drawCyber();
    drawGlobe(list); drawSheet();
  }
  const product = (v) => (low(v.product).startsWith(low(v.vendor)) ? v.product : v.vendor + ' ' + v.product);
  function drawCyber() {
    const k = (st.data && st.data.kev) || [], today = new Date().toLocaleDateString('en-CA');
    put('.ww-c', '<section class="ww-card"><h2>Exploited right now</h2><p class="ww-dim">Flaws CISA has confirmed attackers are using, newest first. The due date is when US federal agencies must have the fix in place.</p>' +
      (k.length ? '<ul class="ww-kev">' + k.slice(0, st.kev).map((v) => '<li><button type="button" class="ww-krow" data-ww="kev" data-v="' + esc(v.cve) + '"><span class="ww-kh"><em>' + esc(v.cve) + '</em><span class="' + (v.due && v.due < today ? 'ww-dim' : 'ww-due') + '">' + (v.due ? 'Due ' + day(v.due) : 'No due date') + '</span></span><b>' + esc(product(v)) + '</b>' + (v.summary ? '<span class="ww-ks">' + esc(v.summary) + '</span>' : '') + '<span class="ww-dim">Added ' + day(v.added) + (v.ransomware ? ' · used in ransomware attacks' : '') + '</span></button></li>').join('') + '</ul>' + (k.length > st.kev ? '<button type="button" class="ww-btn" data-ww="morekev">Show more</button>' : '') : '<p class="ww-dim">No entries yet. They arrive with the next update.</p>') + '</section>');
  }

  /* ---- side panel, a bottom sheet on phones ---- */
  function whyHTML(c, titled) {
    const mine = st.personal && typeof st.personal.forMe[c.id] === 'string' ? st.personal.forMe[c.id] : '', at = (mine && st.personal.reviewed) || c.reviewed;
    return '<section class="ww-why">' + (titled ? '<h3 class="ww-cn">' + esc(c.name) + '</h3><p>' + esc(c.now) + '</p>' : '') + '<h3>Why it matters</h3><h4>How it could affect you' + (mine ? ' <em class="ww-badge">Written for you</em>' : '') + '</h4><p>' + esc(mine || c.forMe) + '</p><h4>The next few years</h4><p>' + esc(c.future) + '</p><p class="ww-dim">Analysis, not news. Last reviewed ' + day(at) + '.</p></section>';
  }
  const listHTML = (list, n = 12) => (list.length ? '<ul class="ww-list">' + list.slice(0, n).map((e) => row(e, pinned(e))).join('') + '</ul>' : '<p class="ww-dim">No events in the last 14 days.</p>');
  function sheetHTML(p) {
    if (p.type === 'country') {
      const list = events().filter((e) => e.country === p.code), key = 'c:' + p.code, on = pins().includes(key), since = Date.now() - st.hours * HOUR;
      return { t: cname(p.code) || p.code, b: '<button type="button" class="ww-btn ww-main" data-ww="pin" data-v="' + esc(key) + '" aria-pressed="' + on + '">' + (on ? 'Unpin from watchlist' : 'Pin to watchlist') + '</button>' + countsHTML(list.filter((e) => e.time >= since)) + '<p class="ww-dim">Counts cover the last ' + (st.hours === 24 ? '24 hours' : '7 days') + '.</p>' + '<h3>Latest events</h3>' + listHTML(list, 6) + st.conflicts.filter((c) => c.countries.includes(p.code)).map((c) => whyHTML(c, true)).join('') + (list.length > 6 ? '<h3>Earlier events</h3>' + listHTML(list.slice(6), 14) : '') };
    }
    if (p.type === 'conflict') {
      const c = conflict(p.id); if (!c) return null;
      return { t: c.name, b: '<p>' + esc(c.now) + '</p>' + whyHTML(c) + '<h3>Latest events</h3>' + listHTML(about(c), 8) + '<h3>Background</h3><ul class="ww-src">' + (c.sources || []).filter((s) => safe(s.url)).map((s) => '<li><a href="' + esc(safe(s.url)) + '" target="_blank" rel="noopener noreferrer">' + esc(s.title) + ' ↗</a></li>').join('') + '</ul>' };
    }
    if (p.type === 'kev') {
      const v = ((st.data && st.data.kev) || []).find((x) => x.cve === p.id); if (!v) return null;
      const link = (u, t, main) => '<a class="ww-btn' + (main ? ' ww-main' : '') + '" href="' + esc(u) + '" target="_blank" rel="noopener noreferrer">' + esc(t) + ' ↗</a>', own = (v.notices || []).map(safe).filter(Boolean);
      return { t: product(v), cls: 'ww-long', b: '<p class="ww-meta">' + dot('Cyber') + esc(v.cve) + '</p><p class="ww-dim">Added ' + day(v.added) + (v.due ? ' · due ' + day(v.due) : '') + (v.ransomware ? ' · used in ransomware attacks' : '') + '</p><h3>The flaw</h3><p>' + esc(v.detail || v.summary || v.name) + '</p>' + (v.action ? '<h3>What CISA tells agencies to do</h3><p>' + esc(v.action) + '</p>' : '') +
        '<h3>Read more</h3><div class="ww-btns">' + own.map((u) => link(u, 'Maker’s notice at ' + new URL(u).hostname.replace(/^www\./, ''))).join('') + link('https://www.cve.org/CVERecord?id=' + encodeURIComponent(v.cve), 'Official CVE record') + '</div>' };
    }
    if (p.type === 'events') {
      const list = p.ids.map((i) => events().find((e) => e.id === i)).filter(Boolean).sort((a, b) => b.time - a.time); if (!list.length) return null;
      if (list.length > 1) return { t: plural(list.length, 'event') + ' here', b: listHTML(list, 60) };
      const e = list[0], cs = st.conflicts.filter((c) => c.outline.includes(e.country) || c.keywords.some((k) => has(e.title, k)));
      return { t: e.title, cls: 'ww-long', b: '<p class="ww-meta">' + dot(e.topic) + esc([e.topic, cname(e.country)].filter(Boolean).join(' · ')) + '</p><p class="ww-dim">' + esc(e.source) + ' · ' + esc(ago(e.time)) + ' · ' + esc(new Date(e.time).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })) + '</p>' + (e.summary ? '<p>' + esc(e.summary) + '</p>' : '<p class="ww-dim">This source gives no summary.</p>') +
        '<a class="ww-btn ww-main" href="' + esc(safe(e.url)) + '" target="_blank" rel="noopener noreferrer">Read at ' + esc(e.source) + ' ↗</a><div class="ww-btns">' + (e.country ? '<button type="button" class="ww-btn" data-ww="country" data-v="' + e.country + '">' + esc(cname(e.country)) + '</button>' : '') + cs.slice(0, 2).map((c) => '<button type="button" class="ww-btn" data-ww="conflict" data-v="' + esc(c.id) + '">Why it matters: ' + esc(c.name) + '</button>').join('') + '</div>' };
    }
    return null;
  }
  function drawSheet(top) {
    const p = st.stack[st.stack.length - 1], s = p && sheetHTML(p);
    if (!s) { st.stack = []; if (!sheet.hidden) { sheet.hidden = true; sheet.__h = ''; if (back && back.isConnected) back.focus({ preventScroll: true }); back = null; } return; }
    const html = '<div class="ww-sh"><h2 id="ww-st" class="' + (s.cls || '') + '">' + esc(s.t) + '</h2>' + (st.stack.length > 1 ? '<button type="button" class="ww-x" data-ww="back" aria-label="Back">←</button>' : '') + '<button type="button" class="ww-x" data-ww="close" aria-label="Close">✕</button></div><div class="ww-sb">' + s.b + '</div>';
    const y = top ? 0 : sheet.querySelector('.ww-sb')?.scrollTop || 0, was = sheet.hidden, focus = !was && sheet.contains(document.activeElement) ? document.activeElement.dataset.ww : '';
    if (sheet.__h !== html) { sheet.innerHTML = html; sheet.__h = html; const b = sheet.querySelector('.ww-sb'); b.scrollTop = y; if (focus) (sheet.querySelector('[data-ww="' + focus + '"]') || sheet.querySelector('[data-ww="close"]')).focus({ preventScroll: true }); }
    if (was) { back = root.contains(document.activeElement) ? document.activeElement : null; sheet.hidden = false; sheet.querySelector('[data-ww="close"]').focus({ preventScroll: true }); }
  }
  const same = (a, b) => a && a.type === b.type && a.code === b.code && a.id === b.id && String(a.ids) === String(b.ids);
  function open(p, reset) {
    if (reset) st.stack = [];
    if (!same(st.stack[st.stack.length - 1], p)) st.stack.push(p);
    drawSheet(true);
  }
  /* The app decides what scrolls: the window, or a box around this section. */
  const scroller = () => { for (let n = root.parentElement; n && n !== document.body; n = n.parentElement) if (/auto|scroll/.test(getComputedStyle(n).overflowY)) return n; return window; };
  /* Keep the target in the part of the globe the panel leaves free. On phones, bring the globe up to the top first. */
  function flyTo(lat, lng, alt) {
    if (globeState !== 'on' || lat == null || st.tab !== 'globe') return;
    const s = stage.getBoundingClientRect(), p = sheet.getBoundingClientRect();
    if (!matchMedia('(max-width:899.98px)').matches) { globe.fly(lat, lng, alt, 1100, sheet.hidden ? 0 : Math.max(0, s.right - p.left)); return; }
    const head = parseFloat(getComputedStyle(stage).scrollMarginTop) || 0;
    scroller().scrollBy({ top: s.top - head, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' });
    globe.fly(lat, lng, alt, 1100, 0, Math.max(0, head + s.height - (innerHeight - sheet.offsetHeight)));
  }
  const altFor = (size) => Math.max(0.35, Math.min(1.7, 0.25 + (size || 4) / 22));
  function goCountry(code, reset) { const c = centers.get(code); if (!c) return; open({ type: 'country', code }, reset); flyTo(c.lat, c.lng, altFor(c.size)); }
  function onPick(p) {
    if (p.type === 'country') goCountry(p.code, true);
    else { open(p, true); if (p.ids.length === 1) { const e = events().find((x) => x.id === p.ids[0]); if (e) flyTo(e.lat, e.lng, 0.7); } }
  }
  function togglePin(key) {
    const now = pins(), next = now.includes(key) ? now.filter((p) => p !== key) : [...now, key].slice(-40);
    host.setPins(next); draw();
  }

  /* ---- input ---- */
  const acts = {
    tab: (v) => { st.tab = v; st.stack = []; draw(); live(); scroller().scrollTo(0, 0); }, hours: (v) => { st.hours = +v; st.more = 12; draw(); }, topic: (v) => { st.topic = st.topic === v ? '' : v; st.more = 12; draw(); },
    zoom: (v) => globe && globe.zoom(+v), retry: () => (names.size ? load().then(draw) : boot()), more: () => { st.more += 24; draw(); }, morekev: () => { st.kev += 25; draw(); },
    pin: togglePin, search: (v) => { st.q = input.value = v; draw(); }, country: (v, el) => goCountry(v, !sheet.contains(el)),
    conflict: (v, el) => { const c = conflict(v); if (c) { open({ type: 'conflict', id: v }, !sheet.contains(el)); flyTo(c.lat, c.lng, 0.8); } },
    event: (v, el) => { const e = events().find((x) => x.id === v); if (e) { open({ type: 'events', ids: [v] }, !sheet.contains(el)); if (e.lat != null) flyTo(e.lat, e.lng, 0.7); } },
    kev: (v) => open({ type: 'kev', id: v }, true),
    brief: () => { if (!brief) return; acts.close(); const hot = new Set(st.conflicts.flatMap((c) => c.outline)), mine = pins(); brief.start(pickStories(events(), { pinned: (e) => pinned(e, mine), isConflict: (c) => hot.has(c) })); live(); },
    back: () => { st.stack.pop(); drawSheet(true); }, close: () => { st.stack = []; drawSheet(); }
  };
  const click = (ev) => { const b = ev.target.closest('[data-ww]'); if (b && acts[b.dataset.ww]) acts[b.dataset.ww](b.dataset.v, b); };
  root.addEventListener('click', click); sheet.addEventListener('click', click);
  let typing = 0; input.addEventListener('input', () => { clearTimeout(typing); typing = setTimeout(() => { st.q = input.value; st.more = 12; draw(); }, 180); });
  $('.ww-find').addEventListener('submit', (ev) => { ev.preventDefault(); clearTimeout(typing); st.q = input.value; draw(); const c = codeFor(st.q); if (c) goCountry(c, true); input.blur(); });
  const key = (ev) => { if (ev.key === 'Escape' && !sheet.hidden) acts.close(); };

  /* ---- only work while someone is looking ---- */
  function live() { if (globeState === 'on') globe.run(shown && (seen || (brief && brief.isOpen())) && st.tab === 'globe' && document.visibilityState === 'visible'); }
  new IntersectionObserver((e) => { seen = e[e.length - 1].isIntersecting; live(); }).observe(stage);
  const visible = () => { live(); if (shown && document.visibilityState === 'visible' && names.size) { drawHead(); if (Date.now() - st.checked > RECHECK) load(); } };
  document.addEventListener('visibilitychange', visible);
  new MutationObserver(() => { if (globeState === 'on') globe.setTheme(colors()); }).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'data-skin'] });
  function boot() { st.err = ''; drawHead(); start().catch((e) => { console.warn('[world watch]', e); st.err = 'World Watch needs a connection to load.'; stageNote('No globe yet.'); drawHead(); }); }
  boot();

  return {
    show(el) {
      if (root.parentNode !== el) el.appendChild(root);
      if (shown) return; shown = true; document.body.appendChild(sheet); document.addEventListener('keydown', key);
      if (names.size) { draw(); if (Date.now() - st.checked > RECHECK) load(); }
      timer = setInterval(() => { if (document.visibilityState === 'visible') load(); }, RECHECK); clock = setInterval(drawHead, 30000); live();
    },
    hide() { if (!shown) return; if (brief) brief.end(); shown = false; st.stack = []; drawSheet(); sheet.remove(); root.remove(); document.removeEventListener('keydown', key); clearInterval(timer); clearInterval(clock); live(); },
    refresh() { if (shown && names.size) draw(); }
  };
}
