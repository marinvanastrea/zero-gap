/* The 3D globe: a thin layer over globe.gl (three.js inside). Loaded only when World Watch opens.
   Clicks and hover are worked out here from the map data, because letting the library test every shape on
   every frame is slow on phones. */
const LIB = './vendor/globe.gl-2.46.2.min.js', R = Math.PI / 180;
const ROTATE_FOR = 30000, IDLE_AFTER = 33000, MIN_ALT = 0.07, MAX_ALT = 3.4;

const mix = (a, b, t) => { const p = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)), x = p(a), y = p(b); return '#' + x.map((v, i) => Math.round(v + (y[i] - v) * t).toString(16).padStart(2, '0')).join(''); };
const cosAngle = (aLat, aLng, bLat, bLng) => Math.sin(aLat * R) * Math.sin(bLat * R) + Math.cos(aLat * R) * Math.cos(bLat * R) * Math.cos((aLng - bLng) * R);

export async function createGlobe(el, { geo, sizes, onPick, onLost }) {
  await import(LIB);
  const Globe = globalThis.Globe;
  const small = Math.min(screen.width, screen.height) < 700, reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const box = document.createElement('div'); box.className = 'ww-canvas'; el.appendChild(box);
  const tip = document.createElement('div'); tip.className = 'ww-tip'; tip.hidden = true; el.appendChild(tip);

  const shapes = geo.features.map((f) => {
    const polys = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates;
    const parts = polys.map((p) => { const xs = p[0].map((c) => c[0]), ys = p[0].map((c) => c[1]); return { p, x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) }; });
    return { code: f.properties.c, name: f.properties.n, parts };
  });
  const inRing = (ring, x, y) => { let on = false; for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) { const [xi, yi] = ring[i], [xj, yj] = ring[j]; if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) on = !on; } return on; };
  const countryAt = (lat, lng) => shapes.find((s) => s.parts.some((b) => lng >= b.x0 && lng <= b.x1 && lat >= b.y0 && lat <= b.y1 && inRing(b.p[0], lng, lat) && !b.p.slice(1).some((h) => inRing(h, lng, lat))));

  const g = new Globe(box, { animateIn: false, waitForGlobeReady: false, rendererConfig: { antialias: !small, alpha: true, powerPreference: 'low-power' } })
    .backgroundColor('rgba(0,0,0,0)').enablePointerInteraction(false).showGraticules(false)
    .globeCurvatureResolution(small ? 6 : 4)
    .polygonsData(geo.features).polygonAltitude(0.007).polygonCapCurvatureResolution(small ? 6 : 5).polygonsTransitionDuration(0)
    .pathPoints('ring').pathPointLat((p) => p[1]).pathPointLng((p) => p[0]).pathPointAlt(0.0095).pathStroke(small ? 1.8 : 2.4).pathTransitionDuration(0)
    .htmlLat('lat').htmlLng('lng').htmlAltitude(0.012).htmlElement((d) => d.el).htmlTransitionDuration(0)
    .htmlElementVisibilityModifier((node, on) => { node.style.opacity = on ? '1' : '0'; });
  g.renderer().setPixelRatio(Math.min(devicePixelRatio || 1, small ? 1.5 : 2));
  const ctl = g.controls();
  ctl.minDistance = 100 * (1 + MIN_ALT); ctl.maxDistance = 100 * (1 + MAX_ALT);
  ctl.enablePan = false; ctl.autoRotateSpeed = 0.45;
  g.pointOfView({ lat: 22, lng: 20, altitude: innerWidth < 700 ? 2.5 : 1.9 });

  /* ---- colors ---- */
  let theme = null, counts = new Map(), top = 1;
  function paint() {
    if (!theme) return;
    const m = g.globeMaterial(); m.color.set(theme.sea); if (m.emissive) { m.emissive.set(theme.sea); m.emissiveIntensity = theme.glow; } if ('shininess' in m) m.shininess = 4;
    g.showAtmosphere(true).atmosphereColor(theme.air).atmosphereAltitude(0.13)
      .polygonStrokeColor(() => theme.border).polygonSideColor(() => theme.land) /* solid: see-through sides cost a lot per frame */
      .polygonCapColor((f) => { const n = counts.get(f.properties.c) || 0; return n ? mix(theme.land, theme.heat, 0.16 + 0.74 * Math.log1p(n) / Math.log1p(top)) : theme.land; });
  }

  /* ---- pulsing outlines ---- */
  let lines = [], hot = [];
  function outlines(codes) {
    hot = shapes.filter((s) => codes.includes(s.code)).flatMap((s) => s.parts.filter((b) => b.p[0].length > 7).map((b) => ({ ring: b.p[0] })));
    lines = []; g.pathColor(() => theme.alarm).pathsData(hot);
  }
  function pulse(t) {
    if (!lines.length && hot.length) g.scene().traverse((o) => { if (o.isLine2 && o.material) { o.material.transparent = true; lines.push(o.material); } });
    const v = reduced ? 0.95 : 0.3 + 0.7 * (0.5 + 0.5 * Math.sin(t / 480));
    for (const m of lines) m.opacity = v;
  }

  /* ---- pins and clusters ---- */
  let pins = [], marks = [], markAlt = 0, cache = new Map(), clusterT = 0;
  const perDeg = (alt) => (el.clientHeight * R) / (2 * Math.tan(25 * R) * Math.max(alt, 0.02));
  function setPins(list) {
    /* Events placed at a country's center share one spot. Fan them out, so zooming in can split them. */
    const at = new Map();
    pins = list.map((p) => {
      const k = p.lat + ',' + p.lng, i = at.get(k) || 0; at.set(k, i + 1);
      const r = Math.min(0.42 * Math.sqrt(i), Math.max(0.35, (sizes.get(p.country) || 2) * 0.28)), a = i * 2.39996;
      return { ...p, lat: Math.max(-85, Math.min(85, p.lat + r * Math.sin(a))), lng: p.lng + (r * Math.cos(a)) / Math.max(0.2, Math.cos(p.lat * R)) };
    });
    cluster();
  }
  function cluster() {
    const alt = g.pointOfView().altitude; markAlt = alt;
    const cos = Math.cos(Math.min(40, 34 / perDeg(alt)) * R), groups = [];
    for (const p of pins) {
      const near = groups.find((c) => Math.abs(c.lat - p.lat) < 41 && cosAngle(c.lat, c.lng, p.lat, p.lng) > cos);
      if (near) near.items.push(p); else groups.push({ lat: p.lat, lng: p.lng, items: [p] });
    }
    const next = new Map();
    marks = groups.map((c) => {
      const n = c.items.length, tally = {}; let topic = '';
      for (const i of c.items) { tally[i.topic] = (tally[i.topic] || 0) + 1; if (!topic || tally[i.topic] > tally[topic]) topic = i.topic; }
      const pinned = c.items.some((i) => i.pinned), key = [c.items[0].id, n, topic, pinned].join('|');
      let m = cache.get(key);
      if (!m) {
        const node = document.createElement('div');
        node.className = (n > 1 ? 'ww-clu' : 'ww-pin') + ' ww-' + topic.toLowerCase() + (pinned ? ' ww-mine' : '');
        if (n > 1) { node.textContent = n; const s = Math.round(22 + 5 * Math.log2(n)); node.style.width = node.style.height = Math.min(s, 46) + 'px'; }
        m = { el: node };
      }
      m.lat = c.lat; m.lng = c.lng; m.ids = c.items.map((i) => i.id);
      m.spread = Math.max(...c.items.map((i) => Math.acos(Math.min(1, cosAngle(c.lat, c.lng, i.lat, i.lng))) / R));
      next.set(key, m); return m;
    });
    cache = next; g.htmlElementsData(marks);
  }
  g.onZoom((v) => { if (Math.abs(Math.log(v.altitude / (markAlt || 1))) > 0.13 && !clusterT) clusterT = setTimeout(() => { clusterT = 0; cluster(); wake(); }, 110); });

  /* ---- picking ---- */
  const spot = (ev) => { const b = el.getBoundingClientRect(); return { x: ev.clientX - b.left, y: ev.clientY - b.top }; };
  function hit(x, y, reach) {
    const v = g.pointOfView(), edge = 1 / (1 + v.altitude); let best = null, d0 = reach;
    for (const m of marks) {
      if (cosAngle(v.lat, v.lng, m.lat, m.lng) < edge) continue;
      const s = g.getScreenCoords(m.lat, m.lng, 0.01), d = Math.hypot(s.x - x, s.y - y) - (m.ids.length > 1 ? 9 : 0);
      if (d < d0) { d0 = d; best = m; }
    }
    return best;
  }
  const land = (x, y) => { const c = g.toGlobeCoords(x, y); return c ? countryAt(c.lat, c.lng) : null; };
  let down = null, touches = 0;
  const onDown = (ev) => { touches++; stopSpin(); wake(); down = touches === 1 ? { x: ev.clientX, y: ev.clientY, t: performance.now() } : null; tip.hidden = true; };
  const onUp = (ev) => {
    touches = Math.max(0, touches - 1); wake();
    const d = down; down = null;
    if (!d || ev.type === 'pointercancel' || performance.now() - d.t > 600 || Math.hypot(ev.clientX - d.x, ev.clientY - d.y) > 8) return;
    const p = spot(ev), m = hit(p.x, p.y, ev.pointerType === 'mouse' ? 13 : 22);
    if (m) {
      const alt = g.pointOfView().altitude;
      if (m.ids.length > 1 && m.spread > 0.25 && alt > MIN_ALT * 1.6) { fly(m.lat, m.lng, Math.max(MIN_ALT, Math.min(alt * 0.42, m.spread / 9)), 700); return; }
      onPick({ type: 'events', ids: m.ids }); return;
    }
    const c = land(p.x, p.y); if (c) onPick({ type: 'country', code: c.code });
  };
  let moveQ = 0;
  const onMove = (ev) => {
    if (ev.buttons) { wake(); return; }
    if (ev.pointerType !== 'mouse' || moveQ) return;
    moveQ = setTimeout(() => {
      moveQ = 0; const p = spot(ev), m = hit(p.x, p.y, 13), c = m ? null : land(p.x, p.y);
      box.style.cursor = m || c ? 'pointer' : 'grab';
      const text = m ? (m.ids.length > 1 ? m.ids.length + ' events' : (pins.find((i) => i.id === m.ids[0]) || {}).title) : c ? c.name + (counts.get(c.code) ? ' · ' + counts.get(c.code) : '') : '';
      tip.hidden = !text; tip.textContent = text || ''; tip.style.transform = 'translate(' + Math.min(p.x + 14, el.clientWidth - 230) + 'px,' + (p.y + 16) + 'px)';
    }, 50);
  };
  box.addEventListener('pointerdown', onDown, true); box.addEventListener('pointerup', onUp, true); box.addEventListener('pointercancel', onUp, true);
  box.addEventListener('pointermove', onMove, { passive: true }); box.addEventListener('pointerleave', () => { tip.hidden = true; });
  box.addEventListener('wheel', () => { stopSpin(); wake(); }, { passive: true, capture: true });
  g.renderer().domElement.addEventListener('webglcontextlost', (ev) => { ev.preventDefault(); run(false); onLost(); });

  /* ---- running: full speed while in use, about 10 frames a second when left alone, nothing when hidden ---- */
  let on = false, last = 0, raf = 0, idle = 0, spinT = 0;
  function stopSpin() { ctl.autoRotate = false; clearTimeout(spinT); }
  function frame(t) { if (t - last > IDLE_AFTER) { rest(); return; } pulse(t); raf = requestAnimationFrame(frame); }
  function rest() {
    cancelAnimationFrame(raf); raf = 0; g.pauseAnimation(); clearInterval(idle); idle = 0;
    if (on && !reduced) idle = setInterval(() => { pulse(performance.now()); g.resumeAnimation(); g.pauseAnimation(); }, 100);
  }
  function wake() { last = performance.now(); if (!on || raf) return; clearInterval(idle); idle = 0; g.resumeAnimation(); raf = requestAnimationFrame(frame); }
  function run(v) {
    if (v === on) return; on = v;
    if (v) wake(); else { cancelAnimationFrame(raf); raf = 0; clearInterval(idle); idle = 0; g.pauseAnimation(); }
  }
  function spin() { if (reduced) return; ctl.autoRotate = true; clearTimeout(spinT); spinT = setTimeout(stopSpin, ROTATE_FOR); wake(); }
  /* dx, dy: pixels to leave free on the right and at the bottom, for the panel */
  function fly(lat, lng, altitude, ms = 1100, dx = 0, dy = 0) {
    stopSpin(); wake(); const k = perDeg(altitude);
    lat = Math.max(-80, lat - Math.min(35, dy / 2 / k)); lng += Math.min(35, dx / 2 / k) / Math.max(0.3, Math.cos(lat * R));
    g.pointOfView({ lat, lng, altitude }, reduced ? 0 : ms);
  }
  const fit = () => { if (el.clientWidth && el.clientHeight) { g.width(el.clientWidth).height(el.clientHeight); wake(); } };
  new ResizeObserver(fit).observe(el); fit();

  return {
    cost() { const t = performance.now(); for (let i = 0; i < 30; i++) { g.pauseAnimation(); g.resumeAnimation(); } return (performance.now() - t) / 30; }, /* ms of script per frame */
    run, spin, fly, setPins: (l) => { setPins(l); wake(); }, outlines: (c) => { outlines(c); wake(); },
    setCounts(m) { counts = m; top = Math.max(1, ...m.values()); paint(); wake(); },
    setTheme(t) { theme = t; paint(); lines = []; g.pathColor(() => t.alarm); wake(); },
    zoom(k) { const v = g.pointOfView(); fly(v.lat, v.lng, Math.max(MIN_ALT, Math.min(MAX_ALT, v.altitude * k)), 350); },
    debug: () => ({ pov: g.pointOfView(), marks: marks.length, pins: pins.length, spinning: ctl.autoRotate, mode: !on ? 'off' : raf ? 'full' : 'rest', at: marks.map((m) => ({ n: m.ids.length, ...g.getScreenCoords(m.lat, m.lng, 0.01), front: cosAngle(g.pointOfView().lat, g.pointOfView().lng, m.lat, m.lng) > 1 / (1 + g.pointOfView().altitude) })) })
  };
}
