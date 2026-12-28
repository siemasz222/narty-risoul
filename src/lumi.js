// Stan wyciągów i tras (otwarte / zamknięte) z oficjalnego systemu ośrodków (Lumiplan,
// to samo źródło co strona risoul.labellemontagne.com). Dopasowanie nazw do mapy OSM.
// Moduł bez zależności: używa go aplikacja i skrypt scripts/fetch-status.mjs.

export const LUMI_API = 'https://lbm-lumiplan-api.vercel.app/pois?resort=';
export const RESORTS = { R: 765, V: 750 }; // Risoul, Vars

// OPEN, FORECAST (otworzą dziś wg planu), DELAYED – traktujemy jako czynne
const CLOSED = new Set(['CLOSED', 'OUT_OF_PERIOD']);
const LEVEL = { GREEN: 'novice', BLUE: 'easy', RED: 'intermediate', BLACK: 'advanced' };
const STOP = new Set(['le', 'la', 'les', 'l', 'de', 'du', 'des', 'd', 'a', 'au', 'aux']);
const ABBR = { inf: 'inferieure', inferieur: 'inferieure', sup: 'superieure', superieur: 'superieure' };
// skróty typów wyciągów przed nazwą (Vars: „TSD PEYROL”, „TK CREVOUX 1”, „TAPIS CLAUX”)
const LIFT_PREFIX = /^(TSD|TS|TK|TMX|TC|TPH|TAPIS)\s+/i;
const DIFF_ORDER = ['novice', 'easy', 'intermediate', 'advanced', 'expert', 'freeride'];
// trudność z ośrodka i z mapy może się różnić o jeden stopień, ale zielona to nie czarna
const diffOk = (a, b) => { const x = DIFF_ORDER.indexOf(a), y = DIFF_ORDER.indexOf(b); return x < 0 || y < 0 || Math.abs(x - y) <= 1; };
// nazwy, które w OSM i w ośrodku brzmią inaczej
const ALIAS = { 'jardin g2': 'baby g2', 'telepulse': 'clos fournier' };
const PISTE_ALIAS = { 'stade vitese': 'kl' }; // klucz po norm(); Vars: stadion szybkości, w OSM „KL” (kilomètre lancé)

export function norm(s) {
  return String(s || '')
    .toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/\([^)]*\)/g, ' ') // „(accès les Claux)”, „(ESF)”, „(stade)”
    .replace(/[^a-z0-9]+/g, ' ')
    .split(' ').filter((w) => w && !STOP.has(w))
    .map((w) => ABBR[w] || w)
    .map((w) => (w.length > 3 && w.endsWith('s') ? w.slice(0, -1) : w)) // liczba mnoga: Eperviers = Epervier
    .map((w) => w.replace(/(.)\1+/g, '$1')) // Platte = Plate
    .join(' ');
}
const codeOf = (s) => /\b([RV]\d{1,2})\b/i.exec(s || '')?.[1].toUpperCase() || '';

// Surowa odpowiedź API → płaska lista {k:'l'|'p', name, rs, code, diff, carpet, st, mod}
export function parsePois(pois, rs) {
  const out = [];
  for (const p of Array.isArray(pois) ? pois : []) {
    for (const l of p.lifts || []) out.push({ k: 'l', name: l.name, rs, code: codeOf(l.name), carpet: l.liftType === 'MAGIC_CARPET', st: l.openingStatus, mod: l.lastModified });
    for (const t of p.trails || []) {
      if (t.trailType !== 'DOWNHILL_SKIING') continue;
      out.push({ k: 'p', name: t.name, rs, diff: LEVEL[t.trailLevel] || '', st: t.openingStatus, mod: t.lastModified });
    }
  }
  return out;
}

const liftBase = (name) => {
  const b = norm(name.replace(LIFT_PREFIX, '').replace(/\b[RV]\d{1,2}\b/gi, ' '));
  return ALIAS[b] || b;
};

// Dopasowanie do grafu. items: wynik parsePois dla obu ośrodków.
// Zwraca: closed – zbiór indeksów refs (odcinków) zamkniętych,
// list – pozycje ośrodka z nazwą z mapy, gdy się udało dopasować, i stanem,
// running – czy w danym ośrodku cokolwiek dziś kursuje (gdy nic: ośrodek nieczynny, nie oznaczamy).
export function matchStatus(graph, items) {
  const closed = new Set();
  const running = {};
  for (const rs of Object.keys(RESORTS)) running[rs] = items.some((i) => i.rs === rs && i.k === 'l' && !CLOSED.has(i.st));
  const isClosed = (i) => CLOSED.has(i.st) && running[i.rs];

  const lumiLifts = items.filter((i) => i.k === 'l').map((i) => ({ ...i, base: liftBase(i.name) }));
  const lumiPistes = items.filter((i) => i.k === 'p').map((i) => { const base = norm(i.name); return { ...i, base: PISTE_ALIAS[base] || base }; });
  const hits = new Map(); // pozycja ośrodka -> [refIdx]
  const hit = (item, idx) => { if (!hits.has(item)) hits.set(item, []); hits.get(item).push(idx); };

  graph.refs.forEach((r, idx) => {
    if (!r.rs) return;
    if (r.k === 'l') {
      const code = /\bR\d{1,2}\b/.test(r.name) ? codeOf(r.name) : ''; // numery R w OSM zgadzają się z ośrodkiem
      const base = liftBase(r.name);
      const carpet = r.type === 'magic_carpet';
      let cands = code ? lumiLifts.filter((i) => i.code === code) : [];
      if (!cands.length) cands = lumiLifts.filter((i) => i.rs === r.rs && (i.base === base || i.base === base.replace(/ \d$/, '')));
      // taśma to taśma: „TAPIS ECRINS” to inny wyciąg niż „TK ECRINS”
      if (!code) cands = cands.filter((i) => i.carpet === carpet);
      if (cands.length === 1) hit(cands[0], idx);
      return;
    }
    const base = norm(r.name);
    if (!base) return;
    // dokładnie ta sama nazwa, a gdy brak: ośrodek podaje ogólniej („Pinatiaux” = „Pinatiaux Supérieure”).
    // Najpierw w tym samym ośrodku; trasy przy granicy Risoul/Vars szukamy też w drugim.
    const find = (pool) => {
      let c = pool.filter((i) => i.base === base);
      if (!c.length && pool[0]?.rs === r.rs) c = pool.filter((i) => base.startsWith(i.base + ' '));
      return c.filter((i) => diffOk(i.diff, r.diff));
    };
    let cands = find(lumiPistes.filter((i) => i.rs === r.rs));
    if (!cands.length && r.border) cands = find(lumiPistes.filter((i) => i.rs !== r.rs));
    if (cands.length > 1) { const d = cands.filter((i) => i.diff === r.diff); if (d.length) cands = d; }
    if (cands.length > 1) { const longest = Math.max(...cands.map((i) => i.base.length)); cands = cands.filter((i) => i.base.length === longest); }
    if (cands.length === 1) hit(cands[0], idx);
  });

  const list = [];
  for (const i of [...lumiLifts, ...lumiPistes]) {
    const refs = hits.get(i) || [];
    const c = isClosed(i);
    if (c) refs.forEach((x) => closed.add(x));
    const mapName = refs.length ? graph.refs[refs[0]].name : '';
    list.push({ k: i.k, rs: i.rs, name: prettyName(i, mapName), diff: i.k === 'p' ? i.diff : '', closed: c, st: i.st, refs });
  }
  const updated = items.reduce((m, i) => (i.mod && i.mod > m ? i.mod : m), '');
  return { closed, list, running, updated };
}

// Trasy i wyciąg dorysowane w przybliżeniu (missing.geojson): dokłada stan z ośrodka (shut)
// i pomija te, które w międzyczasie pojawiły się w OSM pod tą samą nazwą.
export function missingState(missing, graph, list = []) {
  const key = (k, rs, name) => `${k}|${rs}|${k === 'l' ? liftBase(name) : norm(name)}`;
  const known = new Set((graph?.refs || []).map((r) => key(r.k, r.rs, r.name)));
  const shut = new Set(list.filter((i) => i.closed).map((i) => key(i.k, i.rs, i.name)));
  const features = missing.features
    .map((f) => ({ f, id: key(f.properties.kind === 'lift' ? 'l' : 'p', f.properties.rs, f.properties.name) }))
    .filter(({ id }) => !known.has(id))
    .map(({ f, id }) => ({ ...f, properties: { ...f.properties, shut: shut.has(id) } }));
  return { ...missing, features };
}

// Nazwa do listy: jak na mapie, gdy pasuje (Vars podaje WIELKIMI literami)
function prettyName(i, mapName) {
  if (i.k === 'l') {
    if (mapName) return mapName;
    const code = codeOf(i.name);
    const n = i.name.replace(/\b[RV]\d{1,2}\b/i, '').replace(/\([^)]*\)/, '').trim().replace(LIFT_PREFIX, '');
    return title(n) + (code ? ` ${code}` : '');
  }
  if (mapName && norm(mapName) === norm(i.name)) return mapName;
  return title(i.name.replace(/\([^)]*\)/, '').trim());
}
const title = (s) => (s === s.toUpperCase() ? s.toLowerCase().replace(/(^|[\s'-])(\p{L})/gu, (m, a, b) => a + b.toUpperCase()) : s);

export const isClosedStatus = (st) => CLOSED.has(st);
