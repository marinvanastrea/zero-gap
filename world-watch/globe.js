/* The 3D globe. globe.gl (three.js inside) gives the camera and the pins; the planet itself is drawn here with one shader,
   so the map, clouds, country colors and day and night cost a single draw. Loaded only when World Watch opens.
   Clicks and hover are worked out here from the map data, because letting the library test every shape on
   every frame is slow on phones. */
import * as T from './vendor/globe.gl-2.46.2-three-0.188.0.js';
const R = Math.PI / 180, img = (f) => new URL('./img/' + f, import.meta.url).href;
const ROTATE_FOR = 30000, IDLE_AFTER = 33000, MIN_ALT = 0.07, MAX_ALT = 3.4;

const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
/* Latitude and longitude to a place on the globe (radius 100), the way globe.gl counts. */
const xyz = (lat, lng, r = 100) => { const p = (90 - lat) * R, t = (90 - lng) * R; return [r * Math.sin(p) * Math.cos(t), r * Math.cos(p), r * Math.sin(p) * Math.sin(t)]; };
/* Where the sun is overhead right now, close enough for a picture (about a degree). */
function sunNow(d = new Date()) {
  const day = (Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) - Date.UTC(d.getUTCFullYear(), 0, 0)) / 864e5, b = (360 / 365) * (day - 81) * R;
  const eq = 9.87 * Math.sin(2 * b) - 7.53 * Math.cos(b) - 1.5 * Math.sin(b), h = d.getUTCHours() + d.getUTCMinutes() / 60;
  return xyz(23.44 * Math.sin(b), -15 * (h - 12 + eq / 60), 1);
}

const VERT = 'varying vec2 u; varying vec3 w; void main(){ u = uv; vec4 p = modelMatrix * vec4(position, 1.); w = p.xyz; gl_Position = projectionMatrix * viewMatrix * p; }';
/* mark: red channel = how busy a country is, green = major conflict, blue = the country in focus */
const PLANET = `uniform sampler2D map, clouds, mark; uniform vec3 sun, heat, alarm, spot; uniform float t, sky, beat, focus; varying vec2 u; varying vec3 w;
void main(){
  vec3 n = normalize(w), v = normalize(cameraPosition - w), c = texture2D(map, u).rgb, m = texture2D(mark, u).rgb;
  float land = smoothstep(-.03, .05, c.r - c.b * .72), s = dot(n, sun), day = smoothstep(-.2, .25, s), dusk = exp(-s * s * 26.);
  c *= mix(.66, 1.15, day) * (1. - .35 * focus);
  float glint = pow(max(dot(n, normalize(sun + v)), 0.), 90.) * (1. - land) * day;
  c += vec3(1., .86, .62) * glint * .55;
  float k = texture2D(clouds, vec2(u.x + t, u.y)).r * sky;
  vec3 kc = mix(vec3(.90, .95, 1.), vec3(.98, .66, .42), dusk) * mix(.5, .97, day);
  c = mix(c, kc, k * .82);
  float lum = .55 + 1.1 * dot(c, vec3(.33));
  c = mix(c, heat * lum, m.r * .46);
  c = mix(c, alarm * lum, m.g * (.13 + .1 * beat));
  c = mix(c, spot * (lum + .15), m.b * focus * (.42 + .12 * beat));
  float rim = pow(1. - max(dot(n, v), 0.), 3.2), side = clamp(.5 + .75 * dot(n, normalize(cross(vec3(0., 1., 0.), v))), 0., 1.);
  c += mix(vec3(.20, .48, 1.), vec3(1., .46, .24), side * side) * rim * mix(.35, .8, day);
  gl_FragColor = vec4(c, 1.);
}`;
/* Glow around the edge: how close each line of sight passes to the planet, so it stays right at any zoom. */
const AIR = `uniform vec3 sun; uniform float glow; varying vec2 u; varying vec3 w;
void main(){
  vec3 d = normalize(w - cameraPosition), q = cameraPosition - d * dot(cameraPosition, d); float h = (length(q) - 100.) / 16.; if (h < -.02) discard;
  vec3 n = normalize(q); float side = clamp(.5 + .6 * dot(n, normalize(cross(vec3(0., 1., 0.), -d))), 0., 1.);
  float a = (exp(-h * 16.) * .95 + exp(-h * 4.2) * .34) * smoothstep(1., .55, h) * mix(.45, 1., smoothstep(-.5, .4, dot(n, sun))) * glow;
  gl_FragColor = vec4(mix(vec3(.24, .55, 1.), vec3(1., .47, .25), side * side) * a, 0.);
}`;

const cosAngle = (aLat, aLng, bLat, bLng) => Math.sin(aLat * R) * Math.sin(bLat * R) + Math.cos(aLat * R) * Math.cos(bLat * R) * Math.cos((aLng - bLng) * R);

export async function createGlobe(el, { geo, borders, sizes, onPick, onLost }) {
  const { Globe } = T;
  const load = (f) => new T.TextureLoader().loadAsync(img(f));
  const [earth, sky] = await Promise.all([load('earth-2048.webp'), load('clouds.webp')]);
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

  const g = new Globe(box, { animateIn: false, waitForGlobeReady: false, rendererConfig: { antialias: true, alpha: true, powerPreference: 'low-power' } })
    .backgroundColor('rgba(0,0,0,0)').enablePointerInteraction(false).showGraticules(false)
    .globeCurvatureResolution(3).showAtmosphere(false)
    .htmlLat('lat').htmlLng('lng').htmlAltitude(0.012).htmlElement((d) => d.el).htmlTransitionDuration(0)
    .htmlElementVisibilityModifier((node, on) => { node.style.opacity = on ? '1' : '0'; });
  g.renderer().setPixelRatio(Math.min(devicePixelRatio || 1, 2));
  const ctl = g.controls();
  ctl.minDistance = 100 * (1 + MIN_ALT); ctl.maxDistance = 100 * (1 + MAX_ALT);
  ctl.enablePan = false; ctl.autoRotateSpeed = 0.45;
  g.pointOfView({ lat: 22, lng: 20, altitude: innerWidth < 700 ? 2.5 : 1.9 });

  /* ---- the planet ---- */
  const scene = g.scene(), soft = (x) => { x.anisotropy = small ? 4 : 8; x.wrapS = 1000; return x; }; /* 1000: repeat, so clouds can drift around the seam */
  const paper = document.createElement('canvas'); paper.width = small ? 2048 : 4096; paper.height = paper.width / 2;
  const ink = paper.getContext('2d'), mark = soft(new T.CanvasTexture(paper));
  const look = { map: { value: soft(earth) }, clouds: { value: soft(sky) }, mark: { value: mark }, sun: { value: new T.Vector3(...sunNow()) }, heat: { value: new T.Vector3(1, 0.6, 0.25) }, alarm: { value: new T.Vector3(1, 0.28, 0.3) }, spot: { value: new T.Vector3(1, 0.28, 0.3) },
    t: { value: 0 }, sky: { value: 1 }, beat: { value: 1 }, focus: { value: 0 }, glow: { value: 1 } };
  g.globeMaterial(new T.ShaderMaterial({ uniforms: look, vertexShader: VERT, fragmentShader: PLANET }));
  const air = new T.Mesh(new T.SphereGeometry(116, 64, 48), new T.ShaderMaterial({ uniforms: look, vertexShader: VERT, fragmentShader: AIR, side: T.BackSide, transparent: true, depthWrite: false, blending: T.AdditiveBlending }));
  scene.add(air);
  let sharp = false; /* the detailed map is only fetched once someone zooms in, or on a big screen */
  const sharpen = () => { if (sharp) return; sharp = true; load('earth-4096.webp').then((x) => { const old = look.map.value; look.map.value = soft(x); old.dispose(); wake(); }, () => { sharp = false; }); };

  const points = (list) => new T.BufferGeometry().setAttribute('position', new T.Float32BufferAttribute(list, 3));
  /* Long straight edges would cut through the globe, so split them every 2 degrees. */
  function strokes(rings, r) {
    const out = [];
    for (const ring of rings) for (let i = 1; i < ring.length; i++) {
      const [x0, y0] = ring[i - 1], [x1, y1] = ring[i]; if (Math.abs(x1 - x0) > 180 || (Math.abs(x0) > 179.9 && Math.abs(x1) > 179.9)) continue;
      const n = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0) / 2));
      for (let j = 0; j < n; j++) out.push(...xyz(y0 + ((y1 - y0) * j) / n, x0 + ((x1 - x0) * j) / n, r), ...xyz(y0 + ((y1 - y0) * (j + 1)) / n, x0 + ((x1 - x0) * (j + 1)) / n, r));
    }
    return out;
  }
  const edge = new T.LineBasicMaterial({ color: 0xaebfd8, transparent: true, opacity: 0.3, depthWrite: false });
  scene.add(new T.LineSegments(points(strokes(borders, 100.08)), edge));
  { /* stars, always the same ones */
    let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647, at = [], size = [];
    for (let i = 0; i < 420; i++) { const z = rnd() * 2 - 1, a = rnd() * 6.2832, q = Math.sqrt(1 - z * z) * 900; at.push(q * Math.cos(a), z * 900, q * Math.sin(a)); size.push(0.6 + rnd() * rnd() * 2.2); }
    const geom = points(at); geom.setAttribute('size', new T.Float32BufferAttribute(size, 1));
    scene.add(new T.Points(geom, new T.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { d: { value: g.renderer().getPixelRatio() } },
      vertexShader: 'attribute float size; uniform float d; varying float b; void main(){ b = size / 2.8; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); gl_PointSize = size * d; }',
      fragmentShader: 'varying float b; void main(){ float a = smoothstep(.5, .1, length(gl_PointCoord - .5)) * (.25 + .6 * b); gl_FragColor = vec4(vec3(.85, .9, 1.) * a, a); }' })));
  }
  const fat = (width, opacity) => { const m = new T.LineMaterial({ color: 0xff545c, linewidth: width, transparent: true, opacity, depthWrite: false }), l = new T.LineSegments2(new T.LineSegmentsGeometry(), m); l.visible = false; l.frustumCulled = false; scene.add(l); return l; };
  const hotLine = fat(small ? 1.5 : 1.8, 0.8), focusLine = fat(small ? 2.2 : 2.6, 1);
  const trace = (line, codes) => { const rings = shapes.filter((s) => codes.includes(s.code)).flatMap((s) => { const big = Math.max(...s.parts.map((b) => b.x1 - b.x0)); return s.parts.filter((b) => b.x1 - b.x0 > Math.min(0.6, big)).map((b) => b.p[0]); }); line.visible = rings.length > 0; if (rings.length) { line.geometry.dispose(); line.geometry = new T.LineSegmentsGeometry().setPositions(strokes(rings, 100.1)); } };

  /* ---- country colors, painted on a flat map that the shader lays over the planet ---- */
  let counts = new Map(), top = 1, alarms = [], focusOn = '';
  function paint() {
    const W = paper.width, H = paper.height; ink.globalCompositeOperation = 'source-over'; ink.fillStyle = '#000'; ink.fillRect(0, 0, W, H); ink.globalCompositeOperation = 'lighter';
    for (const s of shapes) {
      const n = counts.get(s.code) || 0, r = n ? Math.round(255 * (0.16 + 0.74 * Math.log1p(n) / Math.log1p(top))) : 0, gr = alarms.includes(s.code) ? 255 : 0, b = s.code === focusOn ? 255 : 0;
      if (!r && !gr && !b) continue;
      ink.fillStyle = 'rgb(' + r + ',' + gr + ',' + b + ')'; ink.beginPath();
      for (const q of s.parts) for (const ring of q.p) { ring.forEach((c, i) => ink[i ? 'lineTo' : 'moveTo'](((c[0] + 180) / 360) * W, ((90 - c[1]) / 180) * H)); ink.closePath(); }
      ink.fill('evenodd');
    }
    mark.needsUpdate = true;
  }
  const outlines = (codes) => { alarms = codes; trace(hotLine, codes); paint(); };
  /* One country in focus, with its name on the map. The rest of the globe dims a little. */
  let label = null;
  function focus(code, name, lat, lng, color = '#ff545c') {
    look.spot.value.set(...rgb(color)); focusLine.material.color.set(color);
    const was = focusOn; focusOn = code || ''; trace(focusLine, focusOn ? [focusOn] : []); look.focus.value = focusOn ? 1 : 0; if (focusOn || was) paint();
    label = null; if (focusOn && name) { const node = document.createElement('div'); node.className = 'ww-name'; node.textContent = name; node.style.setProperty('--c', color); label = { el: node, lat, lng }; }
    g.htmlElementsData(label ? [...marks, label] : marks); wake();
  }
  function pulse(t) {
    const v = reduced ? 1 : 0.5 + 0.5 * Math.sin(t / 480), alt = g.pointOfView().altitude;
    look.beat.value = v; hotLine.material.opacity = (focusOn ? 0.25 : 0.35) + (focusOn ? 0.15 : 0.5) * v; focusLine.material.opacity = 0.8 + 0.2 * v;
    if (!reduced) look.t.value = (t / 9e5) % 1;
    look.sky.value = Math.min(1, Math.max(0, (alt - 0.35) / 1.1)) * (focusOn ? 0.55 : 1); /* clouds clear as you zoom in */
    edge.opacity = Math.min(0.55, 0.2 + 0.18 / Math.max(0.3, alt));
    if (!sharp && (alt < 1.1 || (!small && innerWidth > 1000))) sharpen();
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
    cache = next; g.htmlElementsData(label ? [...marks, label] : marks);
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
    if (v) { look.sun.value.set(...sunNow()); wake(); } else { cancelAnimationFrame(raf); raf = 0; clearInterval(idle); idle = 0; g.pauseAnimation(); }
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
setTheme(t) { look.heat.value.set(...rgb(t.heat)); look.alarm.value.set(...rgb(t.alarm)); hotLine.material.color.set(t.alarm); wake(); },
    focus,
    zoom(k) { const v = g.pointOfView(); fly(v.lat, v.lng, Math.max(MIN_ALT, Math.min(MAX_ALT, v.altitude * k)), 350); },
    debug: () => ({ pov: g.pointOfView(), marks: marks.length, pins: pins.length, spinning: ctl.autoRotate, mode: !on ? 'off' : raf ? 'full' : 'rest', at: marks.map((m) => ({ n: m.ids.length, ...g.getScreenCoords(m.lat, m.lng, 0.01), front: cosAngle(g.pointOfView().lat, g.pointOfView().lng, m.lat, m.lng) > 1 / (1 + g.pointOfView().altitude) })) })
  };
}
