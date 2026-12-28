const R = 6371000;
const rad = (d) => (d * Math.PI) / 180;
export function dist(a, b) {
  // a, b: [lon, lat]
  const dLat = rad(b[1] - a[1]), dLon = rad(b[0] - a[0]);
  const x = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a[1])) * Math.cos(rad(b[1])) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(x));
}

export const DIFF_PL = {
  novice: 'zielona', easy: 'niebieska', intermediate: 'czerwona', advanced: 'czarna',
  expert: 'czarna (ekspert)', freeride: 'freeride', unknown: 'bez oznaczenia',
};
export const DIFF_COLOR = {
  novice: '#00d25b', easy: '#0a6cff', intermediate: '#ff1f45', advanced: '#000000',
  expert: '#000000', freeride: '#ff8a00', unknown: '#7d8590',
};

export function fmtDist(m) {
  return m < 1000 ? `${Math.round(m / 10) * 10} m` : `${(m / 1000).toFixed(1).replace('.', ',')} km`;
}
export function fmtMin(secs) {
  const m = Math.max(1, Math.round(secs / 60));
  if (m < 60) return `${m} min`;
  return `${Math.floor(m / 60)} h ${m % 60} min`;
}
export function ago(iso, now = Date.now()) {
  if (!iso) return 'brak danych';
  const s = Math.max(0, (now - new Date(iso).getTime()) / 1000);
  if (s < 60) return 'przed chwilą';
  if (s < 3600) return `${Math.round(s / 60)} min temu`;
  if (s < 86400) return `${Math.floor(s / 3600)} h temu`;
  return new Date(iso).toLocaleDateString('pl-PL');
}
// Krótka etykieta przy kropce na mapie: „teraz”, „5 min”, „14:30” (dziś), „wczoraj 14:30”, „12 gru”
export function shortAgo(iso, now = Date.now()) {
  if (!iso) return '';
  const t = new Date(iso).getTime(), s = Math.max(0, (now - t) / 1000);
  if (s < 90) return 'teraz';
  if (s < 3600) return `${Math.round(s / 60)} min`;
  const day = (x) => new Date(x).toLocaleDateString('pl-PL', { timeZone: 'Europe/Paris' });
  if (day(t) === day(now)) return hhmm(iso);
  if (day(t) === day(now - 86400e3)) return `wczoraj ${hhmm(iso)}`;
  return new Date(iso).toLocaleDateString('pl-PL', { day: 'numeric', month: 'short', timeZone: 'Europe/Paris' });
}
export function hhmm(iso) {
  return new Date(iso).toLocaleTimeString('pl-PL', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Paris' });
}

// Opis miejsca: przy którym wyciągu / na której trasie jest dana pozycja.
export function describePlace(pos, graph, ski) {
  if (!graph) return '';
  const p = [pos.lon, pos.lat];
  const hotel = graph.nodes[graph.hotel];
  if (dist(p, hotel) < 120) return 'w hotelu MMV Le Silvana';
  let best = null;
  for (const l of graph.lifts) {
    for (const [node, where] of [[l.bottom, 'dolnej'], [l.top, 'górnej']]) {
      const d = dist(p, graph.nodes[node]);
      if (!best || d < best.d) best = { d, l, where };
    }
  }
  if (best && best.d < 150) return `przy ${best.where} stacji: ${best.l.name}`;
  // najbliższa trasa / wyciąg (odcinek linii)
  let line = null;
  for (const f of ski?.features || []) {
    const c = f.geometry.coordinates;
    for (let i = 0; i + 1 < c.length; i++) {
      const d = segDist(p, c[i], c[i + 1]);
      if (!line || d < line.d) line = { d, f };
    }
  }
  if (line && line.d < 60) {
    const pr = line.f.properties;
    if (pr.kind === 'lift') return `na wyciągu: ${pr.name}`;
    const n = pr.name || pr.ref;
    return n ? `na trasie ${n} (${DIFF_PL[pr.diff] || ''})` : `na trasie (${DIFF_PL[pr.diff] || ''})`;
  }
  if (best) return `ok. ${fmtDist(best.d)} od: ${best.l.name}`;
  return '';
}

// odległość punktu od odcinka (przybliżenie płaskie, wystarczające na kilkaset metrów)
export function segDist(p, a, b) {
  const k = Math.cos(rad(p[1]));
  const ax = (a[0] - p[0]) * k, ay = a[1] - p[1], bx = (b[0] - p[0]) * k, by = b[1] - p[1];
  const dx = bx - ax, dy = by - ay;
  const L = dx * dx + dy * dy;
  let t = L ? -(ax * dx + ay * dy) / L : 0;
  t = Math.max(0, Math.min(1, t));
  const x = ax + t * dx, y = ay + t * dy;
  return Math.sqrt(x * x + y * y) * 111320;
}

// Stały, wesoły kolor dla każdej osoby (z ksywy)
const PEOPLE_COLORS = ['#ff3d8b', '#7b2ff7', '#1f8bff', '#00b894', '#ff8a00', '#e84393', '#00a8c6', '#6c5ce7', '#d35400', '#16a085'];
export function personColor(nick = '') {
  let h = 0;
  for (const ch of nick.toLowerCase()) h = (h * 31 + ch.codePointAt(0)) >>> 0;
  return PEOPLE_COLORS[h % PEOPLE_COLORS.length];
}
