/* The briefing: the globe fills the screen and flies from one top story to the next, with a card for each. */
const STORIES = 6, PER_TOPIC = 3, DAY = 864e5;
const COLORS = { Conflict: '#ff545c', Cyber: '#5b9dff', Politics: '#a98bff', Tech: '#4fd0a2' };
const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

/* One story per country, busiest countries first. Pinned matches lead, major conflicts get a small push, and no topic takes more than half. */
export function pickStories(events, { pinned, isConflict, now = Date.now() }) {
  const pick = (since) => {
    const by = new Map(), mine = new Set(events.filter((e) => e.time >= since && e.country && e.lat != null && pinned(e)).map((e) => e.id));
    for (const e of events) if (e.time >= since && e.time <= now + 36e5 && e.country && e.lat != null) { if (!by.has(e.country)) by.set(e.country, []); by.get(e.country).push(e); }
    const worth = (e) => (mine.has(e.id) ? 1e3 : 0) + (e.summary ? 10 : 0) - ((now - e.time) / 36e5) / 4;
    const all = [...by.entries()].map(([c, list]) => { const lead = [...list].sort((a, b) => worth(b) - worth(a))[0]; return { ...lead, count: list.length, score: (mine.has(lead.id) ? 1e3 : 0) + Math.min(list.length, 15) + (isConflict(c) ? 5 : 0) + (lead.summary ? 3 : 0) }; }).sort((a, b) => b.score - a.score);
    const n = {}, out = []; for (const s of all) { if (out.length === STORIES) break; if (s.score < 1e3 && (n[s.topic] || 0) >= PER_TOPIC) continue; n[s.topic] = (n[s.topic] || 0) + 1; out.push(s); }
    return out;
  };
  const day = pick(now - DAY); return day.length >= 3 ? { list: day, span: 'Last 24 hours' } : { list: pick(now - 7 * DAY), span: 'Last 7 days' };
}

export function createBriefing({ stage, globe, esc, dot, ago, nameOf, sizeOf, onEnd }) {
  const room = document.createElement('div'); room.className = 'ww ww-room'; room.setAttribute('role', 'dialog'); room.setAttribute('aria-modal', 'true'); room.setAttribute('aria-label', 'World briefing');
  room.innerHTML = '<div class="ww-rtop"><p><b>World briefing</b><span></span></p><button type="button" class="ww-x" data-b="close" aria-label="Close the briefing">✕</button></div><div class="ww-intro" aria-hidden="true"></div>' +
    '<section class="ww-story" hidden><div class="ww-prog" aria-hidden="true"></div><div class="ww-sbody" aria-live="polite"></div>' +
    '<div class="ww-sbtns"><button type="button" class="ww-x" data-b="prev" aria-label="Previous story">←</button><button type="button" class="ww-x" data-b="play"></button><button type="button" class="ww-x" data-b="next" aria-label="Next story">→</button><button type="button" class="ww-btn" data-b="more">Full story</button></div></section>';
  const $ = (s) => room.querySelector(s), story = $('.ww-story'), hole = document.createElement('div');
  let list = [], at = -1, open = false, playing = false, timer = 0, left = 0, began = 0, total = 0, home = null, back = null;

  const button = () => { const b = $('[data-b="play"]'), end = at === list.length - 1 && !playing && left <= 0; b.textContent = playing ? '❚❚' : end ? '↻' : '▶'; b.setAttribute('aria-label', playing ? 'Pause' : end ? 'Play again' : 'Play'); room.classList.toggle('ww-held', !playing); };
  const stop = () => { clearTimeout(timer); timer = 0; };
  const count = (ms) => { stop(); left = ms; began = performance.now(); timer = setTimeout(() => { left = 0; if (at < list.length - 1) go(at + 1); else { playing = false; button(); } }, ms); };
  function pause() { if (timer) left = Math.max(300, left - (performance.now() - began)); stop(); playing = false; button(); }
  function play() { if (at === list.length - 1 && left <= 0) { playing = true; go(0); return; } playing = true; count(left || total); button(); }
  function go(i) {
    if (!open || i < 0 || i >= list.length) return;
    at = i; const e = list[i], name = nameOf(e.country), words = (e.title + ' ' + e.summary).split(/\s+/).length;
    $('.ww-intro').hidden = true; story.hidden = false; story.className = 'ww-story ww-' + e.topic.toLowerCase();
    total = Math.min(14000, Math.max(7000, 3200 + words * 210)); left = total; story.style.setProperty('--ms', total + 'ms');
    $('.ww-prog').innerHTML = list.map((_, k) => '<i class="' + (k < i ? 'ww-was' : k === i ? 'ww-now' : '') + '"></i>').join('');
    $('.ww-sbody').innerHTML = '<p class="ww-stag">' + dot(e.topic) + esc(e.topic) + '<span>' + (i + 1) + ' / ' + list.length + '</span></p><h2>' + esc(e.title) + '</h2><p class="ww-smeta">' + esc([name, e.source, ago(e.time)].filter(Boolean).join(' · ')) + '</p>' + (e.summary ? '<p class="ww-ssum">' + esc(e.summary) + '</p>' : '') + (e.count > 1 ? '<p class="ww-smeta">' + (e.count - 1) + ' more in ' + esc(name) + '</p>' : '');
    $('[data-b="prev"]').disabled = i === 0; $('[data-b="next"]').disabled = i === list.length - 1;
    globe.focus(e.country, name, e.lat, e.lng, COLORS[e.topic]);
    const wide = innerWidth >= 900 || innerHeight <= 480, alt = Math.max(0.38, Math.min(1.5, 0.3 + (sizeOf(e.country) || 4) / 24));
    globe.fly(e.lat, e.lng, alt, 1900, wide ? story.offsetWidth : 0, wide ? 0 : story.offsetHeight - 40);
    if (playing) count(total); else stop();
    button();
  }
  const acts = { close: () => end(), prev: () => go(at - 1), next: () => go(at + 1), play: () => (playing ? pause() : play()), more: () => { const id = list[at].id; end(); onEnd(id); } };
  room.addEventListener('click', (ev) => { const b = ev.target.closest('[data-b]'); if (b) acts[b.dataset.b](); });
  function key(ev) {
    if (ev.key === 'Escape') { ev.stopPropagation(); ev.preventDefault(); end(); } else if (at >= 0 && ev.key === 'ArrowRight') go(at + 1); else if (at > 0 && ev.key === 'ArrowLeft') go(at - 1);
    else if (ev.key === 'Tab') { const f = [...room.querySelectorAll('button:not(:disabled)')].filter((b) => b.offsetParent), i = f.indexOf(document.activeElement); if (ev.shiftKey ? i <= 0 : i === f.length - 1) { ev.preventDefault(); f[ev.shiftKey ? f.length - 1 : 0].focus(); } }
  }
  const away = () => { if (document.visibilityState !== 'visible' && playing) pause(); };
  function start({ list: l, span }) {
    if (open || !l.length) return; open = true; list = l; at = -1; playing = !calm(); left = 0; back = document.activeElement;
    /* The globe moves out of the page, so nothing around it can cover or scroll it. */
    home = stage.parentNode; hole.className = 'ww-stage'; home.replaceChild(hole, stage); room.prepend(stage); document.body.appendChild(room);
    const now = new Date(); $('.ww-rtop span').textContent = span;
    story.hidden = true; const intro = $('.ww-intro'); intro.hidden = false;
    intro.innerHTML = '<span>' + esc(now.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })) + '</span><b>World briefing</b><em>' + l.length + (l.length === 1 ? ' story' : ' stories') + '</em>';
    document.addEventListener('keydown', key, true); document.addEventListener('visibilitychange', away);
    globe.setPins([]); globe.focus(''); globe.fly(l[0].lat * 0.5, l[0].lng - 55, 2.5, 900); $('[data-b="close"]').focus({ preventScroll: true });
    timer = setTimeout(() => go(0), calm() ? 50 : 2600);
  }
  function end() {
    if (!open) return; open = false; stop(); playing = false; globe.focus('');
    if (hole.parentNode) hole.parentNode.replaceChild(stage, hole); else home.appendChild(stage);
    room.remove(); document.removeEventListener('keydown', key, true); document.removeEventListener('visibilitychange', away);
    if (back && back.isConnected) back.focus({ preventScroll: true }); onEnd('');
  }
  return { start, end, isOpen: () => open, state: () => ({ at, playing, n: list.length }) };
}
