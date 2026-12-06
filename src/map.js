import maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { MAP_STYLE, CENTER, HOTEL, BBOX } from './config.js';
import { DIFF_COLOR } from './geo.js';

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

export function addSkiLayers(map, ski) {
  map.addSource('ski', { type: 'geojson', data: ski, attribution: '© OpenStreetMap contributors (ODbL)' });
  const diffColor = ['match', ['get', 'diff'], ...Object.entries(DIFF_COLOR).flat(), '#8a8f98'];
  map.addLayer({
    id: 'pistes-casing', type: 'line', source: 'ski', filter: ['==', ['get', 'kind'], 'piste'],
    paint: { 'line-color': '#ffffff', 'line-width': ['interpolate', ['linear'], ['zoom'], 12, 3, 16, 8], 'line-opacity': 0.8 },
  });
  map.addLayer({
    id: 'pistes', type: 'line', source: 'ski', filter: ['==', ['get', 'kind'], 'piste'],
    layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: {
      'line-color': diffColor,
      'line-width': ['interpolate', ['linear'], ['zoom'], 12, 1.6, 16, 5],
      'line-dasharray': ['case', ['==', ['get', 'diff'], 'freeride'], ['literal', [2, 2]], ['literal', [1, 0]]],
    },
  });
  map.addLayer({
    id: 'lifts', type: 'line', source: 'ski', filter: ['==', ['get', 'kind'], 'lift'],
    paint: { 'line-color': '#222', 'line-width': ['interpolate', ['linear'], ['zoom'], 12, 1.2, 16, 2.5], 'line-dasharray': [3, 1] },
  });
  map.addLayer({
    id: 'piste-labels', type: 'symbol', source: 'ski', filter: ['all', ['==', ['get', 'kind'], 'piste'], ['!=', ['get', 'label'], '']],
    minzoom: 13.5,
    layout: { 'symbol-placement': 'line', 'text-field': ['get', 'label'], 'text-size': 12, 'text-font': ['Noto Sans Regular'] },
    paint: { 'text-color': diffColor, 'text-halo-color': '#fff', 'text-halo-width': 1.6 },
  });
  map.addLayer({
    id: 'lift-labels', type: 'symbol', source: 'ski', filter: ['==', ['get', 'kind'], 'lift'],
    minzoom: 12.5,
    layout: { 'symbol-placement': 'line', 'text-field': ['get', 'label'], 'text-size': 12, 'text-font': ['Noto Sans Bold'] },
    paint: { 'text-color': '#111', 'text-halo-color': '#fff', 'text-halo-width': 1.8 },
  });
  map.addSource('route', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
  map.addLayer({ id: 'route-casing', type: 'line', source: 'route', paint: { 'line-color': '#fff', 'line-width': 9, 'line-opacity': 0.9 }, layout: { 'line-cap': 'round', 'line-join': 'round' } });
  map.addLayer({ id: 'route', type: 'line', source: 'route', paint: { 'line-color': '#ff00aa', 'line-width': 5 }, layout: { 'line-cap': 'round', 'line-join': 'round' } });

  const hotelEl = document.createElement('div');
  hotelEl.className = 'marker hotel';
  hotelEl.innerHTML = '<span>🏨</span><b>Hotel</b>';
  new maplibregl.Marker({ element: hotelEl }).setLngLat([HOTEL.lon, HOTEL.lat]).addTo(map);

  map.on('click', (e) => {
    const f = map.queryRenderedFeatures(e.point, { layers: ['pistes', 'lifts'] })[0];
    if (!f) return;
    const p = f.properties;
    const html = p.kind === 'lift'
      ? `<b>${esc(p.name)}</b><br>${esc(p.typePl)}`
      : `<b>${esc(p.name || p.ref || 'Trasa')}</b><br>${esc(diffPl(p.diff))}`;
    new maplibregl.Popup({ closeButton: false }).setLngLat(e.lngLat).setHTML(html).addTo(map);
  });
}

const DPL = { novice: 'zielona', easy: 'niebieska', intermediate: 'czerwona', advanced: 'czarna', expert: 'czarna', freeride: 'freeride' };
const diffPl = (d) => DPL[d] || 'trasa';
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

export function setRoute(map, coords) {
  const src = map.getSource('route');
  if (!src) return;
  src.setData({ type: 'FeatureCollection', features: coords?.length ? [{ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: coords } }] : [] });
  if (coords?.length) {
    const b = coords.reduce((bb, c) => bb.extend(c), new maplibregl.LngLatBounds(coords[0], coords[0]));
    map.fitBounds(b, { padding: 60, maxZoom: 15.5 });
  }
}

// Znaczniki osób, zbiórki i mojej pozycji
export class Markers {
  constructor(map) { this.map = map; this.people = new Map(); this.meet = null; this.me = null; }
  setPeople(list, myId) {
    const keep = new Set();
    for (const m of list) {
      if (!m.pos || m.id === myId) continue;
      keep.add(m.id);
      const stale = Date.now() - new Date(m.pos.t).getTime() > 10 * 60 * 1000;
      let mk = this.people.get(m.id);
      if (!mk) {
        const el = document.createElement('div');
        el.className = 'marker person';
        mk = new maplibregl.Marker({ element: el, anchor: 'bottom' }).setLngLat([m.pos.lon, m.pos.lat]).addTo(this.map);
        this.people.set(m.id, mk);
      }
      mk.getElement().classList.toggle('stale', stale);
      mk.getElement().innerHTML = `<b>${esc(m.nick)}</b><i></i>`;
      mk.setLngLat([m.pos.lon, m.pos.lat]);
    }
    for (const [id, mk] of this.people) if (!keep.has(id)) { mk.remove(); this.people.delete(id); }
  }
  setMeet(mp) {
    if (this.meet) { this.meet.remove(); this.meet = null; }
    if (!mp) return;
    const el = document.createElement('div');
    el.className = 'marker meet';
    el.innerHTML = `<span>📍</span><b>${esc(mp.title)}</b>`;
    this.meet = new maplibregl.Marker({ element: el, anchor: 'bottom' }).setLngLat([mp.lon, mp.lat]).addTo(this.map);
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
  localStorage.setItem('offlineAt', new Date().toISOString());
  return { total: urls.size, failed };
}
