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
  features.push({ type: 'Feature', properties: { kind: 'piste', r: p.refIdx, name, ref, diff, label: name || ref }, geometry: { type: 'LineString', coordinates: p.coords } });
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
const grid = new Map(); // komórka -> [idx]
const CELL = 0.001;
const cellKey = (lon, lat) => `${Math.floor(lon / CELL)}:${Math.floor(lat / CELL)}`;
const nodeWay = []; // idx -> Set(wayKey)
function addNode(key, c, wayKey) {
  let i = nodeIndex.get(key);
  if (i === undefined) {
    i = nodes.push(c) - 1;
    nodeIndex.set(key, i);
    const k = cellKey(c[0], c[1]);
    if (!grid.has(k)) grid.set(k, []);
    grid.get(k).push(i);
    nodeWay[i] = new Set();
  }
  nodeWay[i].add(wayKey);
  return i;
}
function near(c, radius) {
  const out = [];
  const cx = Math.floor(c[0] / CELL), cy = Math.floor(c[1] / CELL);
  const span = Math.ceil(radius / 80) + 1;
  for (let x = cx - span; x <= cx + span; x++)
    for (let y = cy - span; y <= cy + span; y++)
      for (const i of grid.get(`${x}:${y}`) || []) {
        const d = dist(c, nodes[i]);
        if (d <= radius) out.push([i, d]);
      }
  return out.sort((a, b) => a[1] - b[1]);
}

// krawędź: [z, do, długość_m, rodzaj, refIdx]  rodzaj: 0 zjazd, 1 wyciąg, 2 dojście, 3 podejście pod prąd
const edges = [];
const edgeSet = new Set();
function addEdge(a, b, len, kind, ref) {
  if (a === b) return;
  const key = `${a}>${b}>${kind}>${ref}`;
  if (edgeSet.has(key)) return;
  edgeSet.add(key);
  edges.push([a, b, Math.round(len), kind, ref]);
}

const pisteNodes = [];
for (const p of pistes) {
  const idxs = p.coords.map((c, k) => addNode(String(p.ids[k]), c, 'p' + p.id));
  pisteNodes.push({ p, idxs });
  for (let k = 0; k + 1 < idxs.length; k++) {
    const d = dist(p.coords[k], p.coords[k + 1]);
    addEdge(idxs[k], idxs[k + 1], d, 0, p.refIdx);
    addEdge(idxs[k + 1], idxs[k], d, 3, p.refIdx);
  }
}

const liftOut = [];
for (const l of lifts) {
  const a = addNode('lb' + l.id, l.coords[0], 'l' + l.id);
  const b = addNode('lt' + l.id, l.coords[l.coords.length - 1], 'l' + l.id);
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

// Połączenia piesze / na nartach między obiektami, które w OSM się nie stykają
function connect(from, radius, dir, minD = 0) {
  const ws = nodeWay[from];
  const best = new Map();
  for (const [i, d] of near(nodes[from], radius)) {
    if (i === from || d < minD) continue;
    for (const w of nodeWay[i]) {
      if (ws.has(w)) continue;
      if (!best.has(w) || best.get(w)[1] > d) best.set(w, [i, d]);
    }
  }
  for (const [, [i, d]] of best) {
    if (dir === 'out') addEdge(from, i, d, 2, -1);
    else if (dir === 'in') addEdge(i, from, d, 2, -1);
    else { addEdge(from, i, d, 2, -1); addEdge(i, from, d, 2, -1); }
  }
}
for (const l of liftOut) {
  connect(l.bottom, 80, 'in');
  connect(l.top, 80, 'out');
}
for (const { idxs } of pisteNodes) {
  connect(idxs[idxs.length - 1], 40, 'out');
  connect(idxs[0], 40, 'in');
}

// Hotel
// Narciarnia jest tuż przy zielonej Pelinche: z hotelu wjeżdża się na nią od razu
// i nią się wraca. Bez skrótów pieszych na przełaj do innych tras.
const HOTEL_PISTE = 'Pelinche';
const hotel = addNode('hotel', [HOTEL.lon, HOTEL.lat], 'hotel');
const hotelPiste = pisteNodes.filter(({ p }) => refs[p.refIdx].name === HOTEL_PISTE).flatMap(({ idxs }) => idxs);
if (!hotelPiste.length) throw new Error(`Brak trasy ${HOTEL_PISTE} przy hotelu`);
const hp = hotelPiste.map((i) => [i, dist(nodes[hotel], nodes[i])]).sort((a, b) => a[1] - b[1]);
const [entry, entryD] = hp[0];
addEdge(hotel, entry, entryD, 2, -1); // wyjście z narciarni na trasę
addEdge(entry, hotel, entryD, 2, -1); // zjazd trasą pod hotel
console.log(`hotel: wejście na ${HOTEL_PISTE} ${Math.round(entryD)} m od hotelu`);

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
