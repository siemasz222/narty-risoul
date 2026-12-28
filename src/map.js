import maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { MAP_STYLE, CENTER, HOTEL, BBOX } from './config.js';
import { DIFF_COLOR, personColor, shortAgo } from './geo.js';
import { liftDesc } from './routing.js';
import { BARS } from './bars.js';

export function createMap(el) {
  const map = new maplibregl.Map({
    container: el,
    style: MAP_STYLE,
    center: CENTER,
    zoom: 13.2,
    maxBounds: [[BBOX[0] - 0.08, BBOX[1] - 0.06], [BBOX[2] + 0.08, BBOX[3] + 0.06]],
    attributionControl: { compact: true },
    pitchWithRotate: false,
  });
  map.addControl(new maplibregl.NavigationControl({ showCompass: true, visualizePitch: false }), 'top-right');
  map.addControl(new maplibregl.ScaleControl({ unit: 'metric' }), 'bottom-left');
  return map;
}

// Strzałka (szewron) skierowana w prawo = w kierunku linii
function arrowImage(fill, stroke, size = 28) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  g.lineJoin = 'round'; g.lineCap = 'round';
  const path = () => { g.beginPath(); g.moveTo(size * 0.3, size * 0.2); g.lineTo(size * 0.72, size * 0.5); g.lineTo(size * 0.3, size * 0.8); };
  path(); g.strokeStyle = stroke; g.lineWidth = size * 0.28; g.stroke();
  path(); g.strokeStyle = fill; g.lineWidth = size * 0.14; g.stroke();
  return g.getImageData(0, 0, size, size);
}

// Opisy z mapy bazowej (miejscowości, szczyty, drogi) na czarno z białą obwódką
function darkenBaseLabels(map) {
  for (const l of map.getStyle().layers) {
    if (l.type !== 'symbol' || !l.layout?.['text-field']) continue;
    try {
      map.setPaintProperty(l.id, 'text-color', '#111111');
      map.setPaintProperty(l.id, 'text-halo-color', '#ffffff');
      map.setPaintProperty(l.id, 'text-halo-width', 1.6);
    } catch { /* warstwa bez tekstu */ }
  }
}

// Trasy i wyciąg, których brakuje w OSM, w przybliżonym przebiegu z oficjalnego planu.
// Przerywane pomarańczowo i w kolorze trudności (wyciąg: czarnym), zamknięte szare z „×”.
// Tylko do oglądania: nawigacja ich nie używa. Kolejne wywołania podmieniają dane.
export function setMissing(map, data) {
  if (!map?.getLayer('pistes')) return; // mapa jeszcze się wczytuje
  const src = map.getSource('missing');
  if (src) { src.setData(data); return; }
  map.addSource('missing', { type: 'geojson', data });
  const shut = ['==', ['get', 'shut'], true];
  const color = ['case', shut, CLOSED_GRAY, ['==', ['get', 'kind'], 'lift'], '#111111', ['match', ['get', 'diff'], ...Object.entries(DIFF_COLOR).flat(), '#7d8590']];
  const w = (a, b) => ['interpolate', ['linear'], ['zoom'], 12, a, 16, b];
  const add = (layer) => map.addLayer({ source: 'missing', ...layer }, 'route-glow'); // pod trasą przejazdu
  add({ id: 'missing-casing', type: 'line', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#ffffff', 'line-width': w(5, 11), 'line-opacity': 0.9 } });
  add({ id: 'missing-orange', type: 'line', layout: { 'line-join': 'round' }, paint: { 'line-color': '#ff7a00', 'line-width': w(3, 7) } });
  add({ id: 'missing-dash', type: 'line', layout: { 'line-join': 'round' }, paint: { 'line-color': color, 'line-width': w(3, 7), 'line-dasharray': [1.4, 1.4] } });
  add({
    id: 'missing-labels', type: 'symbol', minzoom: 13.5,
    layout: { 'symbol-placement': 'line', 'text-field': ['case', shut, ['concat', '× ', ['get', 'name']], ['get', 'name']], 'text-size': ['interpolate', ['linear'], ['zoom'], 13.5, 12, 16, 15], 'text-font': ['Noto Sans Bold'], 'text-offset': [0, -1.1], 'text-max-angle': 35, 'symbol-spacing': 300 },
    paint: { 'text-color': ['case', shut, '#c4161c', '#b84f00'], 'text-halo-color': '#ffffff', 'text-halo-width': 2.2 },
  });
}

export function addSkiLayers(map, ski) {
  darkenBaseLabels(map);
  // strzałki: biały szewron w obwódce koloru trasy (widać go na linii tego samego koloru)
  const img = (id, fill, stroke, size) => { if (!map.hasImage(id)) map.addImage(id, arrowImage(fill, stroke, size), { pixelRatio: 2 }); };
  img('sdt-arrow', '#ffffff', '#1b1840', 34);
  img('sdt-arrow-lift', '#111111', '#ffffff', 30);
  for (const [d, col] of Object.entries(DIFF_COLOR)) img(`sdt-arrow-${d}`, '#ffffff', col, 30);
  map.addSource('ski', { type: 'geojson', data: ski, attribution: '© OpenStreetMap contributors (ODbL)' });
  const diffColor = ['match', ['get', 'diff'], ...Object.entries(DIFF_COLOR).flat(), '#7d8590'];
  map.addLayer({
    id: 'pistes-casing', type: 'line', source: 'ski', filter: ['==', ['get', 'kind'], 'piste'],
    layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: { 'line-color': '#ffffff', 'line-width': ['interpolate', ['linear'], ['zoom'], 12, 4, 16, 10], 'line-opacity': 0.9 },
  });
  map.addLayer({
    id: 'pistes', type: 'line', source: 'ski', filter: ['==', ['get', 'kind'], 'piste'],
    layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: { 'line-width': ['interpolate', ['linear'], ['zoom'], 12, 2.4, 16, 6.5] },
  });
  map.addLayer({
    id: 'lifts-casing', type: 'line', source: 'ski', filter: ['==', ['get', 'kind'], 'lift'],
    paint: { 'line-color': '#ffffff', 'line-width': ['interpolate', ['linear'], ['zoom'], 12, 3, 16, 6], 'line-opacity': 0.8 },
  });
  map.addLayer({
    id: 'lifts', type: 'line', source: 'ski', filter: ['==', ['get', 'kind'], 'lift'],
    paint: { 'line-width': ['interpolate', ['linear'], ['zoom'], 12, 1.4, 16, 3] },
  });
  // kierunki: zjazdu na trasach (w OSM linia trasy biegnie w dół) i wjazdu na wyciągach (z dołu do góry)
  const arrowLayout = (icon, spacing) => ({
    'symbol-placement': 'line', 'symbol-spacing': spacing, 'icon-image': icon, 'icon-size': ['interpolate', ['linear'], ['zoom'], 13, 0.75, 16, 1.1],
    'icon-rotation-alignment': 'map', 'icon-allow-overlap': true, 'icon-ignore-placement': true,
  });
  const diffKeys = Object.keys(DIFF_COLOR);
  map.addLayer({
    id: 'piste-arrows', type: 'symbol', source: 'ski', filter: ['==', ['get', 'kind'], 'piste'], minzoom: 13,
    layout: arrowLayout(['match', ['get', 'diff'], diffKeys, ['concat', 'sdt-arrow-', ['get', 'diff']], 'sdt-arrow-unknown'], 150),
  });
  map.addLayer({
    id: 'lift-arrows', type: 'symbol', source: 'ski', filter: ['==', ['get', 'kind'], 'lift'], minzoom: 13,
    layout: arrowLayout('sdt-arrow-lift', 120),
  });
  map.addLayer({
    id: 'piste-labels', type: 'symbol', source: 'ski', filter: ['all', ['==', ['get', 'kind'], 'piste'], ['!=', ['get', 'label'], '']],
    minzoom: 13.5,
    // napis obok linii trasy, nie na niej (inaczej kolor trasy przebija przez litery)
    layout: { 'symbol-placement': 'line', 'text-field': ['get', 'label'], 'text-size': ['interpolate', ['linear'], ['zoom'], 13.5, 14, 16, 16], 'text-font': ['Noto Sans Bold'],
      'text-offset': [0, -1.05], 'text-max-angle': 35, 'symbol-spacing': 320 },
    paint: { 'text-halo-color': '#ffffff', 'text-halo-width': 2.2 },
  });
  map.addLayer({
    id: 'lift-labels', type: 'symbol', source: 'ski', filter: ['==', ['get', 'kind'], 'lift'],
    minzoom: 12.5,
    // nazwy wyciągów większe niż tras: to po nich się orientujemy na stoku
    layout: { 'symbol-placement': 'line', 'text-field': ['get', 'label'], 'text-size': ['interpolate', ['linear'], ['zoom'], 12.5, 15, 15, 17, 17, 19], 'text-font': ['Noto Sans Bold'],
      'text-offset': [0, -1.1], 'text-max-angle': 35, 'symbol-spacing': 360 },
    paint: { 'text-halo-color': '#ffffff', 'text-halo-width': 2.6 },
  });
  paintClosed(map);

  // trasa przejazdu: różowa poświata pod spodem, biała obwódka, a środek w kolorze stoku,
  // więc widać, czy jedziesz zieloną, niebieską, czerwoną czy czarną; wyciągi czarne przerywane jak na mapie
  map.addSource('route', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
  const kind = (k) => ['==', ['get', 'kind'], k];
  const round = { 'line-cap': 'round', 'line-join': 'round' };
  map.addLayer({ id: 'route-glow', type: 'line', source: 'route', layout: round, paint: { 'line-color': '#ff00b8', 'line-width': ['interpolate', ['linear'], ['zoom'], 12, 16, 16, 26], 'line-opacity': 0.55, 'line-blur': 2 } });
  map.addLayer({ id: 'route-casing', type: 'line', source: 'route', layout: round, paint: { 'line-color': '#ffffff', 'line-width': ['interpolate', ['linear'], ['zoom'], 12, 9, 16, 14] } });
  map.addLayer({ id: 'route-ski', type: 'line', source: 'route', filter: kind('ski'), layout: round, paint: { 'line-color': diffColor, 'line-width': ['interpolate', ['linear'], ['zoom'], 12, 5, 16, 8] } });
  map.addLayer({ id: 'route-walk', type: 'line', source: 'route', filter: kind('walk'), layout: round, paint: { 'line-color': '#55536e', 'line-width': 4, 'line-dasharray': [0.6, 1.6] } });
  map.addLayer({ id: 'route-lift', type: 'line', source: 'route', filter: kind('lift'), paint: { 'line-color': '#111111', 'line-width': ['interpolate', ['linear'], ['zoom'], 12, 4, 16, 6], 'line-dasharray': [1.6, 0.8] } });
  map.addLayer({ id: 'route-arrows', type: 'symbol', source: 'route', layout: { ...arrowLayout('sdt-arrow', 60), 'icon-size': ['interpolate', ['linear'], ['zoom'], 12, 0.9, 16, 1.2] } });

  const hotelEl = document.createElement('div');
  hotelEl.className = 'marker hotel';
  hotelEl.innerHTML = '<span>🏨</span><b>Hotel</b>';
  new maplibregl.Marker({ element: hotelEl, anchor: 'bottom' }).setLngLat([HOTEL.lon, HOTEL.lat]).addTo(map);

  map.on('click', (e) => {
    if (picking || Date.now() - pickOffAt < 400) return; // w trybie wskazywania celu stuknięcie wybiera cel, nie opis trasy
    const layers = ['missing-orange', 'pistes', 'lifts'].filter((id) => map.getLayer(id));
    const f = map.queryRenderedFeatures(e.point, { layers })[0];
    if (!f) return;
    const p = f.properties;
    const approx = f.source === 'missing' ? `<br><span class="pop-approx">⚠️ Przebieg przybliżony${p.conf === 'niska' ? ', niepewny' : ''}. Nawigacja tędy nie prowadzi.</span>` : '';
    const shut = p.shut || closedRefs.includes(p.r) ? '<br><span class="pop-closed">❌ zamknięty</span>' : '';
    const html = p.kind === 'lift'
      ? `<b>${esc(p.name)}</b><br>${esc(liftDesc({ type: p.type, seats: +p.seats || null }))}${shut}${approx}`
      : `<b>${esc(p.name || p.ref || 'Trasa')}</b><br>${esc(diffPl(p.diff))}${shut}${approx}`;
    new maplibregl.Popup({ closeButton: false }).setLngLat(e.lngLat).setHTML(html).addTo(map);
  });
}

// Bary i restauracje: pomarańczowe kółka z numerem i krótką nazwą. Stuknięcie: dymek z „Prowadź tutaj”.
// Nazwy chowają się przy dużym oddaleniu, numery zostają.
export class Bars {
  // onPick(n): stuknięcie baru w trybie wskazywania punktu (A / B / cel) – bar staje się tym punktem
  constructor(map, onRoute, { isPicking, onPick } = {}) {
    this.map = map;
    this.markers = BARS.map((b) => {
      const el = document.createElement('div');
      el.className = 'marker bar' + (b.left ? ' left' : '');
      el.dataset.n = b.n;
      el.innerHTML = `<i>${b.n}</i><b>${esc(b.name)}</b>`;
      const popup = new maplibregl.Popup({ closeButton: false, offset: 18 }).setHTML(
        `<div class="bar-pop"><b><i>${b.n}</i> ${esc(b.name)}</b><span>${esc(b.where)}</span><button class="primary" data-bar="${b.n}">🧭 Prowadź tutaj</button></div>`);
      popup.on('open', () => {
        const btn = popup.getElement()?.querySelector('[data-bar]');
        if (btn) btn.onclick = () => { popup.remove(); onRoute?.(b.n); };
      });
      // własna obsługa stuknięcia: bez przepuszczania do mapy (opis trasy pod spodem, wskazywanie celu)
      el.addEventListener('click', (ev) => {
        ev.stopPropagation();
        if (isPicking?.()) { popup.remove(); onPick?.(b.n); return; }
        if (popup.isOpen()) popup.remove(); else popup.setLngLat([b.lon, b.lat]).addTo(map);
      });
      const mk = new maplibregl.Marker({ element: el, anchor: b.left ? 'right' : 'left', offset: [b.left ? 15 : -15, 0] }).setLngLat([b.lon, b.lat]).addTo(map);
      mk.popup = popup;
      return mk;
    });
    const zoomClass = () => this.markers.forEach((m) => m.getElement().classList.toggle('far', map.getZoom() < 12.6));
    map.on('zoomend', zoomClass); zoomClass();
  }
  setVisible(on) {
    this.markers.forEach((m) => { m.getElement().style.display = on ? '' : 'none'; if (!on) m.popup.remove(); });
  }
}

// Zamknięte wyciągi i trasy (indeksy odcinków z graph.refs): szare, przerywane, „×” przed nazwą
let closedRefs = [];
const CLOSED_GRAY = '#9a99a8';
export function setClosed(map, refs) {
  closedRefs = [...refs];
  if (map?.getLayer('pistes')) paintClosed(map);
}
function paintClosed(map) {
  const shut = ['in', ['get', 'r'], ['literal', closedRefs]];
  const diffColor = ['match', ['get', 'diff'], ...Object.entries(DIFF_COLOR).flat(), '#7d8590'];
  const label = ['case', shut, ['concat', '× ', ['get', 'label']], ['get', 'label']];
  map.setPaintProperty('pistes', 'line-color', ['case', shut, CLOSED_GRAY, diffColor]);
  map.setPaintProperty('pistes', 'line-dasharray', ['case', shut, ['literal', [1.2, 1.4]], ['==', ['get', 'diff'], 'freeride'], ['literal', [2, 2]], ['literal', [1, 0]]]);
  map.setPaintProperty('lifts', 'line-color', ['case', shut, CLOSED_GRAY, '#111111']);
  map.setPaintProperty('lifts', 'line-dasharray', ['case', shut, ['literal', [1, 2]], ['literal', [3, 1]]]);
  // strzałki kierunku tylko na czynnych
  map.setPaintProperty('piste-arrows', 'icon-opacity', ['case', shut, 0, 1]);
  map.setPaintProperty('lift-arrows', 'icon-opacity', ['case', shut, 0, 1]);
  for (const id of ['piste-labels', 'lift-labels']) {
    map.setLayoutProperty(id, 'text-field', label);
    map.setPaintProperty(id, 'text-color', ['case', shut, '#c4161c', '#000000']);
  }
}

// Tryb „wskaż cel na mapie”
let picking = false, pickOffAt = 0;
export function setPicking(map, on) {
  picking = on;
  if (!on) pickOffAt = Date.now(); // to samo stuknięcie nie otwiera już opisu trasy
  map.getCanvas().style.cursor = on ? 'crosshair' : '';
}

const DPL = { novice: 'zielona', easy: 'niebieska', intermediate: 'czerwona', advanced: 'czarna', expert: 'czarna', freeride: 'freeride' };
const diffPl = (d) => DPL[d] || 'trasa';
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

// Znacznik „A” w trakcie wskazywania trasy A → B (null = usuń)
let pickMark = null;
export function setPickMark(map, coord) {
  pickMark?.remove(); pickMark = null;
  if (!coord) return;
  const el = document.createElement('div');
  el.className = 'rmark start';
  el.innerHTML = '<b>A</b><i></i>';
  pickMark = new maplibregl.Marker({ element: el, anchor: 'right' }).setLngLat(coord).addTo(map);
}

// Rysuje trasę (wynik Router.route) albo czyści ją, gdy route = null
let routeMarkers = [];
export function setRoute(map, route, opts = {}) {
  const src = map.getSource('route');
  if (!src) return;
  routeMarkers.forEach((m) => m.remove());
  routeMarkers = [];
  const segs = route?.segs || [];
  src.setData({ type: 'FeatureCollection', features: segs.map((s) => ({ type: 'Feature', properties: { kind: s.kind, diff: s.diff || 'unknown' }, geometry: { type: 'LineString', coordinates: s.coords } })) });
  if (!segs.length) return;
  const pin = (coord, cls, html) => {
    const el = document.createElement('div');
    el.className = `rmark ${cls}`;
    el.innerHTML = html;
    // tabliczki wyciągów na prawo od punktu, „Start” na lewo, żeby się nie zasłaniały
    const anchor = { board: 'left', start: 'right', finish: 'bottom' }[cls];
    routeMarkers.push(new maplibregl.Marker({ element: el, anchor }).setLngLat(coord).addTo(map));
  };
  const first = segs[0].coords[0], lastSeg = segs[segs.length - 1], last = lastSeg.coords[lastSeg.coords.length - 1];
  (route.boards || []).forEach((b, i) => pin(b.coord, 'board', `<i>${i + 1}</i><span><b>${esc(b.name)}</b><small>${esc(b.desc)}</small></span>`));
  pin(first, 'start', '<b>Start</b><i></i>');
  pin(last, 'finish', '<b>🏁 Cel</b>');
  if (opts.fit !== false) {
    const all = segs.flatMap((s) => s.coords);
    const b = all.reduce((bb, c) => bb.extend(c), new maplibregl.LngLatBounds(all[0], all[0]));
    map.fitBounds(b, { padding: { top: 100, bottom: opts.bottom ?? 260, left: 80, right: 70 }, maxZoom: 15.5 });
  }
}


// Znaczniki osób i mojej pozycji
// Przy kropce: ksywa + krótki czas ostatniej pozycji („5 min”, „14:30”, „wczoraj 14:30”); starsze niż 10 min szare.
// Stuknięcie: dymek z pełną datą i godziną, miejscem i przyciskiem „Wyznacz trasę” (trasa już nie wyznacza się sama).
export const STALE_MS = 10 * 60 * 1000;
export class Markers {
  // onRoute(id): „Wyznacz trasę” w dymku; info(id) → { when, place, eta } do dymku; onTap(): np. wyjście z trybu wskazywania
  constructor(map, { onRoute, info, onTap } = {}) {
    this.map = map; this.onRoute = onRoute; this.info = info; this.onTap = onTap;
    this.people = new Map(); this.me = null;
    this.popup = new maplibregl.Popup({ closeButton: false, offset: [0, -34], maxWidth: '260px' });
    this.popup.on('close', () => { this.popupId = null; });
  }
  setPeople(list, myId) {
    const keep = new Set();
    for (const m of list) {
      if (!m.pos || m.id === myId) continue;
      keep.add(m.id);
      const stale = Date.now() - new Date(m.pos.t).getTime() > STALE_MS;
      let mk = this.people.get(m.id);
      if (!mk) {
        const el = document.createElement('div');
        el.className = 'marker person';
        el.title = 'Szczegóły i trasa';
        el.addEventListener('click', (ev) => { ev.stopPropagation(); this.onTap?.(); this.toggle(el.dataset.id); });
        mk = new maplibregl.Marker({ element: el, anchor: 'bottom' }).setLngLat([m.pos.lon, m.pos.lat]).addTo(this.map);
        this.people.set(m.id, mk);
      }
      mk.person = m;
      const el = mk.getElement();
      el.dataset.id = m.id;
      el.classList.toggle('stale', stale);
      el.style.setProperty('--pc', personColor(m.nick));
      el.innerHTML = `<b>${esc(m.nick)}<small>${esc(shortAgo(m.pos.t))}</small></b><i></i>`;
      mk.setLngLat([m.pos.lon, m.pos.lat]);
    }
    for (const [id, mk] of this.people) if (!keep.has(id)) { mk.remove(); this.people.delete(id); }
    if (this.popupId) { if (this.people.has(this.popupId)) this.open(this.popupId); else this.popup.remove(); }
  }
  toggle(id) { if (this.popupId === id && this.popup.isOpen()) this.popup.remove(); else this.open(id); }
  open(id) {
    const mk = this.people.get(id);
    if (!mk) return;
    const m = mk.person, i = this.info?.(id) || {};
    const stale = Date.now() - new Date(m.pos.t).getTime() > STALE_MS;
    this.popup.setLngLat([m.pos.lon, m.pos.lat]).setHTML(
      `<div class="person-pop${stale ? ' stale' : ''}" style="--pc:${personColor(m.nick)}"><b>${esc(m.nick)}</b>
        <span class="pp-when">📍 ${esc(i.when || '')}</span>${stale ? '<span class="pp-old">Pozycja może być nieaktualna</span>' : ''}
        ${i.place ? `<span class="pp-place">${esc(i.place)}</span>` : ''}
        <button class="primary" data-proute>🧭 Wyznacz trasę${i.eta ? ` · ${esc(i.eta)}` : ''}</button></div>`);
    if (!this.popup.isOpen()) this.popup.addTo(this.map);
    this.popupId = id;
    this.popup.getElement().querySelector('[data-proute]').onclick = () => { this.popup.remove(); this.onRoute?.(id); };
  }
  setMe(pos) {
    if (!pos) return;
    if (!this.me) {
      const el = document.createElement('div');
      el.className = 'marker me';
      this.me = new maplibregl.Marker({ element: el }).setLngLat([pos.lon, pos.lat]).addTo(this.map);
    }
    this.me.setLngLat([pos.lon, pos.lat]);
  }
}

// Pobranie kafelków mapy obszaru do pamięci (cache Service Workera)
function tileXY(lon, lat, z) {
  const n = 2 ** z;
  const x = Math.floor(((lon + 180) / 360) * n);
  const r = (lat * Math.PI) / 180;
  const y = Math.floor(((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * n);
  return [x, y];
}
export async function downloadOffline(map, onProgress) {
  const style = map.getStyle();
  const urls = new Set();
  for (const src of Object.values(style.sources)) {
    if (src.type !== 'vector' || !src.url) continue;
    const tj = await (await fetch(src.url)).json();
    const tmpl = tj.tiles[0];
    const maxz = Math.min(tj.maxzoom ?? 14, 14);
    for (let z = 8; z <= maxz; z++) {
      const [x0, y0] = tileXY(BBOX[0], BBOX[3], z);
      const [x1, y1] = tileXY(BBOX[2], BBOX[1], z);
      for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) urls.add(tmpl.replace('{z}', z).replace('{x}', x).replace('{y}', y));
    }
  }
  // czcionki etykiet
  if (style.glyphs) for (const f of ['Noto Sans Regular', 'Noto Sans Bold', 'Noto Sans Italic'])
    for (const r of ['0-255', '256-511', '8192-8447']) urls.add(style.glyphs.replace('{fontstack}', encodeURIComponent(f)).replace('{range}', r));
  const list = [...urls];
  let done = 0, failed = 0;
  const worker = async () => {
    while (list.length) {
      const u = list.shift();
      try { const r = await fetch(u); if (!r.ok) failed++; } catch { failed++; }
      done++;
      onProgress?.(done, urls.size);
    }
  };
  await Promise.all([worker(), worker(), worker(), worker()]);
  if (!failed) localStorage.setItem('offlineAt', new Date().toISOString()); // przy błędach przycisk zostaje
  return { total: urls.size, failed };
}
