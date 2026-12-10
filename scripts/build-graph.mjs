// Buduje z danych OSM: mapę tras (GeoJSON) i graf do nawigacji.
// Wejście: data-raw/osm.json (Overpass, "out body geom").
// Wyjście: public/data/ski.geojson, public/data/graph.json
import { readFile, writeFile, mkdir } from 'node:fs/promises';

const HOTEL = { name: 'MMV Le Silvana', lon: 6.629002, lat: 44.622421 };
const input = process.argv[2] || 'data-raw/osm.json';
const osm = JSON.parse(await readFile(input, 'utf8'));

const R = 6371000;
const rad = (d) => (d * Math.PI) / 180;
function dist(a, b) {
  const dLat = rad(b[1] - a[1]), dLon = rad(b[0] - a[0]);
  const x = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a[1])) * Math.cos(rad(b[1])) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(x));
}
const r5 = (n) => Math.round(n * 1e5) / 1e5;

const LIFT_TYPES = {
  cable_car: 6, gondola: 5, mixed_lift: 5, chair_lift: 4, drag_lift: 3, 't-bar': 3,
  'j-bar': 3, platter: 3, rope_tow: 2, magic_carpet: 0.8, zip_line: 0,
};
const LIFT_NAMES_PL = {
  cable_car: 'kolej linowa', gondola: 'gondola', mixed_lift: 'kolej mieszana', chair_lift: 'krzesełko',
  drag_lift: 'orczyk', 't-bar': 'orczyk', 'j-bar': 'orczyk', platter: 'talerzyk', rope_tow: 'wyciąg linowy',
  magic_carpet: 'taśma',
};
const DIFF = ['novice', 'easy', 'intermediate', 'advanced', 'expert', 'freeride'];

// Tagi dziedziczone z relacji tras
const inherited = new Map();
for (const el of osm.elements) {
  if (el.type !== 'relation' || el.tags?.['piste:type'] !== 'downhill') continue;
  for (const m of el.members || []) {
    if (m.type !== 'way') continue;
    const prev = inherited.get(m.ref) || {};
    inherited.set(m.ref, { ...el.tags, ...prev });
  }
}

const ways = osm.elements.filter((e) => e.type === 'way' && e.geometry?.length >= 2);
const pistes = [], lifts = [];
const seen = new Set();
for (const w of ways) {
  if (seen.has(w.id)) continue;
  seen.add(w.id);
  const t = { ...(inherited.get(w.id) || {}), ...(w.tags || {}) };
  const coords = w.geometry.map((g) => [r5(g.lon), r5(g.lat)]);
  const ids = w.nodes || coords.map((c) => c.join(','));
  if (w.tags?.aerialway && LIFT_TYPES[w.tags.aerialway]) {
    lifts.push({ id: w.id, t: w.tags, coords, ids });
  } else if (t['piste:type'] === 'downhill') {
    if (t.area === 'yes' || (coords.length > 3 && ids[0] === ids[ids.length - 1])) continue;
    pistes.push({ id: w.id, t, coords, ids });
  }
}

// ---------- GeoJSON do mapy ----------
const features = [];
const refs = []; // opis odcinków: trasy i wyciągi
for (const p of pistes) {
  const diff = p.t['piste:difficulty'] || 'unknown';
  const name = p.t['piste:name'] || p.t.name || '';
  const ref = p.t['piste:ref'] || p.t.ref || '';
  p.refIdx = refs.push({ k: 'p', name, ref, diff }) - 1;
  // Kopia przebiegu z OSM: sklejanie niżej wstawia do p.coords punkty innych tras i stacji wyciągów
  // (do 35–60 m obok linii). Dla nawigacji to potrzebne, ale narysowane dawało zygzaki i „gwiazdy”
  // przy stacjach. Na mapie rysujemy więc trasę tak, jak jest w OSM.
  features.push({ type: 'Feature', properties: { kind: 'piste', r: p.refIdx, name, ref, diff, label: name || ref }, geometry: { type: 'LineString', coordinates: [...p.coords] } });
}
for (const l of lifts) {
  const type = l.t.aerialway;
  const name = l.t.name || l.t.ref || LIFT_NAMES_PL[type] || 'wyciąg';
  const seats = parseInt(l.t['aerialway:occupancy'], 10) || null;
  l.refIdx = refs.push({ k: 'l', name, ref: l.t.ref || '', type, seats }) - 1;
  const label = seats > 1 ? `${name} · ${seats} os.` : name;
  features.push({ type: 'Feature', properties: { kind: 'lift', r: l.refIdx, name, type, seats, typePl: LIFT_NAMES_PL[type] || type, label }, geometry: { type: 'LineString', coordinates: l.coords } });
}

// ---------- Graf ----------
const nodes = []; // [lon, lat]
const nodeIndex = new Map(); // osm node id -> idx
function addNode(key, c) {
  let i = nodeIndex.get(key);
  if (i === undefined) {
    i = nodes.push(c) - 1;
    nodeIndex.set(key, i);
  }
  return i;
}

// krawędź: [z, do, długość_m, rodzaj, refIdx]  rodzaj: 0 zjazd, 1 wyciąg
const edges = [];
const edgeSet = new Set();
function addEdge(a, b, len, kind, ref) {
  if (a === b) return;
  const key = `${a}>${b}>${kind}>${ref}`;
  if (edgeSet.has(key)) return;
  edgeSet.add(key);
  edges.push([a, b, Math.round(len), kind, ref]);
}

// ---------- Sklejanie tras ----------
// W OSM koniec jednej trasy często leży NA drugiej trasie (albo kilkanaście metrów od niej),
// ale bez wspólnego punktu, a najbliższy punkt drugiej trasy bywa 100–200 m dalej.
// Wtedy wstawiamy ten koniec jako nowy punkt w środek drugiej trasy: trasy się przecinają
// i nawigacja przejeżdża z jednej na drugą na nartach, bez „przejścia pieszo”.
const SNAP_PISTE = 35; // m: koniec trasy -> inna trasa
const SNAP_LIFT = 60; // m: dolna/górna stacja wyciągu -> trasa
const M_LAT = 111320;
function project(c, a, b) {
  // najbliższy punkt odcinka a–b dla c (lokalnie płasko): [t, odległość_m]
  const kx = M_LAT * Math.cos(rad(c[1]));
  const ax = (a[0] - c[0]) * kx, ay = (a[1] - c[1]) * M_LAT;
  const bx = (b[0] - c[0]) * kx, by = (b[1] - c[1]) * M_LAT;
  const dx = bx - ax, dy = by - ay;
  const L2 = dx * dx + dy * dy;
  let t = L2 ? -(ax * dx + ay * dy) / L2 : 0;
  t = Math.max(0, Math.min(1, t));
  return [t, Math.hypot(ax + t * dx, ay + t * dy)];
}
const ends = [];
for (const p of pistes) {
  ends.push({ key: String(p.ids[0]), c: p.coords[0], own: p, r: SNAP_PISTE });
  ends.push({ key: String(p.ids[p.ids.length - 1]), c: p.coords[p.coords.length - 1], own: p, r: SNAP_PISTE });
}
for (const l of lifts) {
  ends.push({ key: 'lb' + l.id, c: l.coords[0], own: l, r: SNAP_LIFT });
  ends.push({ key: 'lt' + l.id, c: l.coords[l.coords.length - 1], own: l, r: SNAP_LIFT });
}
const inserts = new Map(); // piste -> [{k, t, key, c}]
let snapped = 0;
for (const e of ends) {
  for (const p of pistes) {
    if (p === e.own) continue;
    // szybki odsiew: ramka trasy
    if (!p.bbox) {
      const xs = p.coords.map((c) => c[0]), ys = p.coords.map((c) => c[1]);
      p.bbox = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
    }
    const pad = 0.001;
    if (e.c[0] < p.bbox[0] - pad || e.c[0] > p.bbox[2] + pad || e.c[1] < p.bbox[1] - pad || e.c[1] > p.bbox[3] + pad) continue;
    if (p.ids.some((id) => String(id) === e.key)) continue; // już mają wspólny punkt
    let best = null;
    for (let k = 0; k + 1 < p.coords.length; k++) {
      const [t, d] = project(e.c, p.coords[k], p.coords[k + 1]);
      if (!best || d < best.d) best = { k, t, d };
    }
    if (!best || best.d > e.r) continue;
    if (!inserts.has(p)) inserts.set(p, []);
    inserts.get(p).push({ k: best.k, t: best.t, key: e.key, c: e.c });
    snapped++;
  }
}
for (const [p, list] of inserts) {
  list.sort((a, b) => b.k - a.k || b.t - a.t); // od końca, żeby indeksy się nie przesuwały
  for (const ins of list) {
    p.coords.splice(ins.k + 1, 0, ins.c);
    p.ids.splice(ins.k + 1, 0, ins.key);
  }
}
console.log(`sklejone końce tras/wyciągów: ${snapped}`);

const pisteNodes = [];
for (const p of pistes) {
  const idxs = p.coords.map((c, k) => addNode(String(p.ids[k]), c));
  pisteNodes.push({ p, idxs });
  for (let k = 0; k + 1 < idxs.length; k++) {
    const d = dist(p.coords[k], p.coords[k + 1]);
    addEdge(idxs[k], idxs[k + 1], d, 0, p.refIdx);
  }
}

const liftOut = [];
for (const l of lifts) {
  const a = addNode('lb' + l.id, l.coords[0]);
  const b = addNode('lt' + l.id, l.coords[l.coords.length - 1]);
  let len = 0;
  for (let k = 0; k + 1 < l.coords.length; k++) len += dist(l.coords[k], l.coords[k + 1]);
  const durTag = parseFloat(l.t['aerialway:duration']);
  let speed = LIFT_TYPES[l.t.aerialway];
  if (l.t.aerialway === 'chair_lift') speed = l.t['aerialway:detachable'] === 'no' ? 2.3 : l.t['aerialway:detachable'] === 'yes' ? 5 : 4;
  const secs = Number.isFinite(durTag) ? durTag * 60 : len / speed;
  l.secs = Math.round(secs);
  edges.push([a, b, Math.round(len), 1, l.refIdx, l.secs]);
  liftOut.push({ name: refs[l.refIdx].name, type: l.t.aerialway, seats: refs[l.refIdx].seats, typePl: LIFT_NAMES_PL[l.t.aerialway] || l.t.aerialway, bottom: a, top: b, len: Math.round(len), secs: l.secs, ref: l.refIdx });
}

// Bez połączeń pieszych: trasy i wyciągi łączą się tylko we wspólnych punktach
// (z OSM albo dosklejonych wyżej). Żadnych przejść z trasy na trasę na piechotę
// ani podchodzenia pod górę.

// Hotel
// Start i powrót do hotelu: punkt na zielonej Pelinche, w którym trasa skręca do hotelu
// (zaznaczony przez Andrzeja 10.12). Trasa zaczyna się i kończy dokładnie tam, bez dojścia.
// Znaczek hotelu na mapie zostaje na budynku (HOTEL w src/config.js).
const HOTEL_PISTE = 'Pelinche';
const HOTEL_POINT = [6.62955, 44.62253];
const hotelPiste = pisteNodes.filter(({ p }) => refs[p.refIdx].name === HOTEL_PISTE).flatMap(({ idxs }) => idxs);
if (!hotelPiste.length) throw new Error(`Brak trasy ${HOTEL_PISTE} przy hotelu`);
const [hotel, hotelD] = hotelPiste.map((i) => [i, dist(HOTEL_POINT, nodes[i])]).sort((a, b) => a[1] - b[1])[0];
if (hotelD > 15) throw new Error(`Punkt hotelu ${Math.round(hotelD)} m od trasy ${HOTEL_PISTE}`);
console.log(`hotel: punkt na ${HOTEL_PISTE} (${nodes[hotel].join(', ')}), ${Math.round(dist([HOTEL.lon, HOTEL.lat], nodes[hotel]))} m od budynku`);

// Ośrodek każdego odcinka (R = Risoul, V = Vars): po najbliższym wyciągu z numerem R.. / V..
// Potrzebne do stanu tras: ta sama nazwa (np. Marmottes, Col Sans Nom) bywa w obu ośrodkach.
const coded = [];
for (const l of lifts) {
  const m = /\b([RV])\d{1,2}\b/.exec(refs[l.refIdx].name);
  if (m) for (const c of [l.coords[0], l.coords[l.coords.length - 1]]) coded.push([c, m[1]]);
}
const near1 = (c, rs) => Math.min(...coded.filter(([, r]) => r === rs).map(([x]) => dist(c, x)));
for (const p of [...pistes, ...lifts]) {
  const m = /\b([RV])\d{1,2}\b/.exec(refs[p.refIdx].name);
  const c = p.coords[Math.floor(p.coords.length / 2)];
  const dR = near1(c, 'R'), dV = near1(c, 'V');
  // dalej niż 3 km od wyciągów Risoul/Vars: inny ośrodek
  refs[p.refIdx].rs = p.t.aerialway && m ? m[1] : Math.min(dR, dV) > 3000 ? '' : dR < dV ? 'R' : 'V';
  // przy granicy ośrodków (oba bliżej niż 1,5 km) trasa może należeć do drugiego
  if (!p.t.aerialway && Math.max(dR, dV) < 1500) refs[p.refIdx].border = 1;
}

await mkdir('public/data', { recursive: true });
await writeFile('public/data/ski.geojson', JSON.stringify({ type: 'FeatureCollection', features }));
await writeFile('public/data/graph.json', JSON.stringify({
  generated: new Date().toISOString(),
  nodes, edges, refs, lifts: liftOut, hotel, hotelName: HOTEL.name, hotelPiste: HOTEL_PISTE,
}));
console.log(`trasy: ${pistes.length}, wyciągi: ${lifts.length}, węzły: ${nodes.length}, krawędzie: ${edges.length}`);
