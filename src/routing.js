import { dist, DIFF_PL, fmtDist, fmtMin } from './geo.js';

// Prędkości średnie (m/s) z przerwami, dla poziomu "średnio".
const PISTE_SPEED = { novice: 4, easy: 5, intermediate: 5.5, advanced: 4.5, expert: 4, freeride: 3, unknown: 4.5 };
const LEVEL = { wolno: 0.65, srednio: 1, szybko: 1.35 };
const DRAG = new Set(['drag_lift', 't-bar', 'j-bar', 'platter', 'rope_tow']);
const HARD = new Set(['advanced', 'expert', 'freeride']);
const RED = new Set(['intermediate']);

export class Router {
  constructor(graph) {
    this.g = graph;
    const n = graph.nodes.length;
    this.adj = Array.from({ length: n }, () => []);
    graph.edges.forEach((e, i) => this.adj[e[0]].push(i));
    this.inDeg = new Uint16Array(n);
    graph.edges.forEach((e) => this.inDeg[e[1]]++);
  }

  // punkty na trasie/wyciągu do przyklejenia pozycji: najbliższy i inne niewiele dalej
  // zwraca [[węzeł, metry, metry_do_najbliższego]]
  snapCandidates(coord) {
    const [best, d0] = this.nearestNode(coord);
    if (best < 0) return [];
    const r = Math.max(d0 + 60, 120);
    const out = [];
    this.g.nodes.forEach((c, i) => {
      if (!this.adj[i].length && !this.inDeg[i]) return;
      const d = dist(coord, c);
      if (d <= r) out.push([i, d, d0]);
    });
    out.sort((a, b) => a[1] - b[1]);
    return out.slice(0, 16);
  }

  // najbliższy punkt na trasie lub wyciągu (bez limitu odległości): [indeks węzła, metry]
  nearestNode(coord) {
    let best = -1, bd = Infinity;
    this.g.nodes.forEach((c, i) => {
      if (!this.adj[i].length && !this.inDeg?.[i]) return;
      const d = dist(coord, c);
      if (d < bd) { bd = d; best = i; }
    });
    return [best, bd];
  }

  edgeCost(e, o) {
    const [, , len, kind, ref, liftSecs] = e;
    if (kind === 0) {
      const r = this.g.refs[ref];
      let s = len / (PISTE_SPEED[r.diff] || 4.5) / (LEVEL[o.level] || 1);
      if (o.avoid === 'hard' && HARD.has(r.diff)) s *= 25;
      if (o.avoid === 'redblack' && (HARD.has(r.diff) || RED.has(r.diff))) s *= 25;
      return s;
    }
    if (kind === 1) {
      const r = this.g.refs[ref];
      let s = liftSecs + (o.wait ?? 120);
      if (o.noDrag && DRAG.has(r.type)) s *= 6;
      return s;
    }
    // narciarnia hotelu <-> trasa Pelinche (jedyne połączenie poza trasami i wyciągami)
    if (kind === 2 && (e[0] === this.g.hotel || e[1] === this.g.hotel)) return 15 + len / 1.2;
    // nigdy pieszo: żadnych przejść z trasy na trasę ani podchodzenia pod górę
    return Infinity;
  }

  // from/to: {node} albo {coord:[lon,lat]}
  // o.closedRefs: zbiór zamkniętych odcinków. Omijamy je (kara 2 h za odcinek), a gdy nie ma
  // innej drogi, trasa przez nie zostaje i wynik ma listę closedUsed do ostrzeżenia.
  route(from, to, o = {}) {
    const n = this.g.nodes.length;
    const S = n, T = n + 1; // węzły wirtualne
    const dists = new Float64Array(n + 2).fill(Infinity);
    const prev = new Int32Array(n + 2).fill(-1);
    const prevEdge = new Array(n + 2);
    const extraOut = new Map(); // node -> [[to, cost, len]]
    const add = (a, b, cost, len) => { if (!extraOut.has(a)) extraOut.set(a, []); extraOut.get(a).push([b, cost, len]); };

    // Pozycja GPS / punkt poza grafem: przyklejamy do najbliższych punktów na trasie lub wyciągu.
    // To nie jest odcinek trasy: nie rysujemy go, nie wliczamy do czasu i nie pokazujemy jako krok.
    // Kilka kandydatów, bo najbliższy punkt bywa np. końcem trasy, z którego nie ma dalszej drogi.
    let start = S, snapFrom = 0, snapTo = 0;
    if (from.node !== undefined) start = from.node;
    else for (const [i, d, d0] of this.snapCandidates(from.coord)) { add(S, i, (d - d0) / 3, 0); snapFrom = d0; }
    let goal = T;
    if (to.node !== undefined) goal = to.node;
    else for (const [i, d, d0] of this.snapCandidates(to.coord)) { add(i, T, (d - d0) / 3, 0); snapTo = d0; }

    dists[start] = 0;
    const heap = [[0, start]];
    const push = (x) => { heap.push(x); let i = heap.length - 1; while (i > 0) { const p = (i - 1) >> 1; if (heap[p][0] <= heap[i][0]) break; [heap[p], heap[i]] = [heap[i], heap[p]]; i = p; } };
    const pop = () => { const top = heap[0]; const last = heap.pop(); if (heap.length) { heap[0] = last; let i = 0; for (;;) { const l = 2 * i + 1, r = l + 1; let m = i; if (l < heap.length && heap[l][0] < heap[m][0]) m = l; if (r < heap.length && heap[r][0] < heap[m][0]) m = r; if (m === i) break; [heap[m], heap[i]] = [heap[i], heap[m]]; i = m; } } return top; };

    while (heap.length) {
      const [d, u] = pop();
      if (d > dists[u]) continue;
      if (u === goal) break;
      if (u < n) {
        for (const ei of this.adj[u]) {
          const e = this.g.edges[ei];
          const c = this.edgeCost(e, o);
          if (!Number.isFinite(c)) continue;
          // wjazd na zamknięty odcinek: kara 2 h (raz na wjazd, nie za każdy kawałek), a jazda nim liczy się 4×
          const cs = o.closedRefs?.has(e[4]) ? c * 4 + (prevEdge[u]?.e[4] === e[4] ? 0 : CLOSED_PENALTY) : c;
          if (d + cs < dists[e[1]]) { dists[e[1]] = d + cs; prev[e[1]] = u; prevEdge[e[1]] = { e, c }; push([d + cs, e[1]]); }
        }
      }
      for (const [v, c, len] of extraOut.get(u) || []) {
        if (d + c < dists[v]) { dists[v] = d + c; prev[v] = u; prevEdge[v] = { e: [u, v, len, -1, -1], c: 0 }; push([d + c, v]); }
      }
    }
    if (!Number.isFinite(dists[goal])) return { error: 'Nie znalazłem drogi. Możliwe, że brakuje danych o połączeniu tras w tym miejscu.' };

    const path = [];
    for (let v = goal; v !== start; v = prev[v]) path.push(prevEdge[v]);
    path.reverse();
    const res = this.describe(path, from, to, o);
    const used = new Set();
    for (const { e } of path) if (e[4] >= 0 && o.closedRefs?.has(e[4])) used.add(this.g.refs[e[4]].name || 'trasa bez nazwy');
    res.closedUsed = [...used];
    res.snapFrom = snapFrom; res.snapTo = snapTo;
    return res;
  }

  describe(path, from, to, o = {}) {
    const steps = [];
    const coords = [];
    const segs = []; // kawałki do rysowania: 'ski' | 'lift', współrzędne w kierunku jazdy
    const boards = []; // miejsca wsiadania na wyciąg
    const P = (i, fallback) => (i < this.g.nodes.length ? this.g.nodes[i] : fallback);
    let total = 0;
    // kolor zjazdu z/do narciarni hotelu: jak sąsiednia trasa
    const skiDiff = (k) => {
      for (const j of [k - 1, k + 1]) { const x = path[j]?.e; if (x && x[3] === 0) return this.g.refs[x[4]].diff || 'unknown'; }
      return 'unknown';
    };
    for (const [k, { e, c }] of path.entries()) {
      const [a, b, len, kind, ref] = e;
      if (kind < 0) continue; // przyklejenie pozycji do trasy: nie jest częścią trasy
      total += c;
      const ca = P(a, from.coord), cb = P(b, to.coord);
      if (ca) coords.push(ca);
      if (cb) coords.push(cb);
      if (ca && cb) {
        const sk = kind === 1 ? 'lift' : 'ski';
        const diff = kind === 0 ? this.g.refs[ref].diff || 'unknown' : kind === 2 ? skiDiff(k) : null; // zjazd rysujemy w kolorze stoku
        const lastSeg = segs[segs.length - 1];
        const sameLift = lastSeg && lastSeg.kind === 'lift' && lastSeg.ref === ref;
        const sameSki = lastSeg && lastSeg.kind === 'ski' && lastSeg.diff === diff;
        if (lastSeg && lastSeg.kind === sk && (sameLift || sameSki)) lastSeg.coords.push(cb);
        else segs.push({ kind: sk, ref, diff, coords: sk === 'ski' && lastSeg?.kind === 'ski' ? [lastSeg.coords[lastSeg.coords.length - 1], cb] : [ca, cb] });
        if (sk === 'lift' && !sameLift) { const r = this.g.refs[ref]; boards.push({ coord: ca, name: r.name, desc: liftDesc(r) }); }
      }
      // stary graf (do 1.9): osobny krok narciarnia hotelu <-> trasa. Od 1.10 hotel to punkt na Pelinche.
      if (kind === 2 && (a === this.g.hotel || b === this.g.hotel)) { steps.push({ kind, ref: -1, len, secs: c, hotel: a === this.g.hotel ? 'out' : 'in' }); continue; }
      const last = steps[steps.length - 1];
      if (last && !last.hotel && last.kind === kind && last.ref === ref) { last.len += len; last.secs += c; continue; }
      steps.push({ kind, ref, len, secs: c });
    }
    // Scal kolejne odcinki tej samej trasy (OSM dzieli trasy na wiele kawałków)
    // i doklej krótkie, nienazwane kawałki do sąsiedniego zjazdu.
    const R = (s) => (s.ref >= 0 ? this.g.refs[s.ref] : null);
    const merged = [];
    for (const st of steps) {
      const last = merged[merged.length - 1];
      if (last && st.kind === 0 && last.kind === 0) {
        const a = R(last), b = R(st);
        const same = (a.name || a.ref) === (b.name || b.ref) && a.diff === b.diff;
        const noNameB = !(b.name || b.ref), noNameA = !(a.name || a.ref);
        const tinyA = last.len < 60;
        // kawałek bez nazwy doklejamy do poprzedniego zjazdu; poprzedni bez nazwy przejmuje nazwę następnego
        if (same || noNameB) { last.len += st.len; last.secs += st.secs; continue; }
        if (tinyA || noNameA) { last.len += st.len; last.secs += st.secs; last.ref = st.ref; continue; }
      }
      merged.push({ ...st });
    }
    const text = merged
      .filter((s) => s.hotel || !(s.kind === 0 && s.len < 40))
      .map((s) => {
        if (s.hotel === 'out') return { icon: 'walk', text: `Z narciarni na trasę ${this.g.hotelPiste || ''}`.trim(), sub: `${fmtDist(s.len)} · ok. ${fmtMin(s.secs)}` };
        if (s.hotel === 'in') return { icon: 'walk', text: 'Do narciarni hotelu', sub: `${fmtDist(s.len)} · ok. ${fmtMin(s.secs)}` };
        const r = s.ref >= 0 ? this.g.refs[s.ref] : null;
        const shut = o.closedRefs?.has(s.ref) ? '❌ ZAMKNIĘTY · ' : '';
        if (s.kind === 1) return { icon: 'lift', text: `Wjedź: ${r.name}`, sub: `${shut}${liftDesc(r)} · ok. ${fmtMin(s.secs)} z kolejką`, warn: Boolean(shut) };
        if (s.kind === 0) {
          const nm = r.name || r.ref ? `trasą ${r.name || r.ref}` : 'trasą';
          return { icon: 'ski', diff: r.diff, text: `Zjedź ${nm}`, sub: `${shut}${DIFF_PL[r.diff] || ''} · ${fmtDist(s.len)} · ok. ${fmtMin(s.secs)}`, warn: Boolean(shut) };
        }
        return null;
      })
      .filter(Boolean);
    const dedup = coords.filter((c, i) => i === 0 || c !== coords[i - 1]);
    const liftNames = steps.filter((s) => s.kind === 1).map((s) => this.g.refs[s.ref].name);
    const liftList = steps.filter((s) => s.kind === 1).map((s) => ({ name: this.g.refs[s.ref].name, desc: liftDesc(this.g.refs[s.ref]), closed: Boolean(o.closedRefs?.has(s.ref)) }));
    return { secs: total, steps: text, coords: dedup, segs, boards, lifts: liftNames.length, liftNames, liftList };
  }
}

const CLOSED_PENALTY = 7200;

const TYPE_PL = {
  cable_car: 'kolej linowa', gondola: 'gondola', mixed_lift: 'kolej mieszana', chair_lift: 'krzesełko',
  drag_lift: 'orczyk', 't-bar': 'orczyk', 'j-bar': 'orczyk', platter: 'talerzyk', rope_tow: 'wyciąg linowy', magic_carpet: 'taśma',
};
export const typePl = (t) => TYPE_PL[t] || 'wyciąg';
// „kanapa 6-os.”, „gondola 6-os.”, „talerzyk”
export function liftDesc(l) {
  if (!l) return '';
  const base = l.type === 'chair_lift' ? 'kanapa' : typePl(l.type);
  return l.seats > 1 ? `${base} ${l.seats}-os.` : base;
}
