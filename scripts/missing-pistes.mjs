// PRÓBA: trasy i wyciąg, których nie ma w OpenStreetMap, a są na oficjalnej liście ośrodków (Lumiplan).
// Przebieg PRZYBLIŻONY: odczytany z oficjalnego planu panoramicznego Vars–Risoul (vars.com / risoul.com)
// i ustawiony względem wyciągów, przełęczy i tras, które w OSM są (np. Col des Saluces, Pointe de Razis).
// pewność: 'średnia' = wiadomo, przy którym wyciągu/zboczu; 'niska' = tylko przybliżona okolica.
// Wynik: public/data/missing.geojson (tylko do pokazania na mapie, nie trafia do nawigacji).
import { writeFile } from 'node:fs/promises';

const P = [
  // ---- Risoul ----
  { name: 'Route des Florins', diff: 'easy', rs: 'R', conf: 'średnia', note: 'z Pointe de Razis wzdłuż grzbietu do Col de Valbelle',
    c: [[6.64675, 44.59515], [6.6445, 44.5951], [6.6420, 44.5956], [6.6398, 44.5962], [6.6381, 44.59665]] },
  { name: 'Route à Carlos', diff: 'easy', rs: 'R', conf: 'niska', note: 'z Pointe de Razis poniżej Route des Florins w stronę Col de Valbelle',
    c: [[6.6467, 44.5957], [6.6450, 44.5965], [6.6428, 44.5972], [6.6405, 44.5980], [6.6392, 44.5992]] },
  { name: 'Florins Supérieur', diff: 'easy', rs: 'R', conf: 'niska', note: '570 m, 2445→2380 m, ostatni odcinek do Col de Valbelle / Peyrefolle',
    c: [[6.6425, 44.5946], [6.6408, 44.5950], [6.6392, 44.5957], [6.6381, 44.59665]] },
  { name: 'La Grande Bleue', diff: 'easy', rs: 'R', conf: 'niska', note: '3,3 km z Col de Valbelle do Risoul 1850; na planie biegnie obok Valbelle, prawdopodobnie częściowo się z nią pokrywa',
    c: [[6.6381, 44.5970], [6.6386, 44.5990], [6.6388, 44.6020], [6.6385, 44.6050], [6.6372, 44.6072], [6.6355, 44.6092], [6.6342, 44.6115], [6.6338, 44.6140], [6.6337, 44.6170], [6.6336, 44.6195]] },
  { name: 'Hysope', diff: 'novice', rs: 'R', conf: 'niska', note: 'zielona przy Pra Mouton, nad stacją',
    c: [[6.6318, 44.6127], [6.6322, 44.6145], [6.6326, 44.6165], [6.6330, 44.6185]] },
  { name: 'Débutants', diff: 'novice', rs: 'R', conf: 'średnia', note: 'strefa dla początkujących przy wyciągu Exercice, 1945→1915 m',
    c: [[6.6297, 44.6181], [6.6303, 44.6187], [6.6309, 44.6193], [6.6313, 44.6198]] },
  { name: 'Piou-Piou', diff: 'novice', rs: 'R', conf: 'średnia', note: 'przy taśmie Piou Piou (ESF), 195 m',
    c: [[6.6286, 44.6182], [6.6293, 44.6187], [6.6300, 44.6192], [6.6304, 44.6196]] },
  { name: 'Edelweiss', diff: 'novice', rs: 'R', conf: 'niska', note: 'zielona przy samej stacji, po stronie Clos Fournier',
    c: [[6.6305, 44.6197], [6.6312, 44.6204], [6.6320, 44.6210]] },
  { name: 'Opoualand', diff: 'easy', rs: 'R', conf: 'niska', note: 'strefa zabaw (750 m, 1965→1880 m) – położenie zgadywane z wysokości',
    c: [[6.6322, 44.6150], [6.6326, 44.6165], [6.6331, 44.6180], [6.6334, 44.6196]] },
  // ---- Vars ----
  { name: 'Stade de Vitesse', diff: 'advanced', rs: 'V', conf: 'średnia', note: 'stadion KL wzdłuż wyciągu Vars Speed Master z Pic de Chabrières',
    c: [[6.6450, 44.5699], [6.6500, 44.5701], [6.6550, 44.5701], [6.6600, 44.5700], [6.6625, 44.5698]] },
  { name: 'Accès Vars', diff: 'easy', rs: 'V', conf: 'średnia', note: '780 m z Pointe de Razis przez Col des Saluces na stronę Vars',
    c: [[6.6470, 44.5951], [6.6485, 44.5935], [6.6500, 44.5917], [6.6512, 44.5898], [6.6525, 44.5884]] },
  { name: 'Accès Risoul', diff: 'easy', rs: 'V', conf: 'średnia', note: '910 m ze strony Vars przez Col des Saluces na stronę Risoul',
    c: [[6.6547, 44.5877], [6.6533, 44.5881], [6.6518, 44.5887], [6.6505, 44.5896], [6.6492, 44.5906]] },
  { name: 'Crêtes de Pategous', diff: 'easy', rs: 'V', conf: 'niska', note: 'grzbietem Pategous od Col des Saluces w stronę Vars, 1105 m',
    c: [[6.6560, 44.5841], [6.6585, 44.5836], [6.6612, 44.5828], [6.6638, 44.5818], [6.6660, 44.5808]] },
  { name: 'Pategous', diff: 'intermediate', rs: 'V', conf: 'niska', note: 'trasa slalomowa obok Lièvre, 1365 m',
    c: [[6.6578, 44.5852], [6.6605, 44.5840], [6.6635, 44.5827], [6.6665, 44.5812], [6.6695, 44.5798], [6.6715, 44.5788]] },
  { name: 'Blanchons', diff: 'intermediate', rs: 'V', conf: 'niska', note: 'krótka czerwona przy górze Peyrol V16',
    c: [[6.6549, 44.5872], [6.6562, 44.5866], [6.6574, 44.5858]] },
  { name: 'Rochette', diff: 'intermediate', rs: 'V', conf: 'niska', note: 'trasa slalomowa przy Sainte-Marie (1769→1699 m)',
    c: [[6.6845, 44.5952], [6.6860, 44.5960], [6.6878, 44.5967]] },
  { name: 'Stade Slalom Ubac', diff: 'intermediate', rs: 'V', conf: 'niska', note: 'trasa slalomowa nad Les Claux (2100→1880 m) – położenie zgadywane',
    c: [[6.6748, 44.5788], [6.6760, 44.5772], [6.6772, 44.5756], [6.6783, 44.5740]] },
  { name: 'Baby Écrins', diff: 'novice', rs: 'V', conf: 'średnia', note: 'przy taśmie Écrins V3 (w OSM jest tu krótka trasa bez nazwy)',
    c: [[6.68150, 44.56795], [6.68155, 44.56840], [6.68165, 44.56880]] },
  { name: 'Claux', diff: 'novice', rs: 'V', conf: 'średnia', note: 'przy taśmie Claux V1 (w OSM jest tu krótka trasa bez nazwy)',
    c: [[6.6789, 44.5709], [6.6788, 44.5717], [6.6787, 44.5724], [6.6783, 44.5731]] },
];
const L = [
  { name: 'Accueil Bas R18', type: 'orczyk', rs: 'R', conf: 'niska', note: 'orczyk w strefie dla początkujących (risoul.com), obok wyciągu Exercice',
    c: [[6.6309, 44.6197], [6.6295, 44.6184]] },
];

// wygładzenie (Catmull-Rom), żeby przybliżone linie nie wyglądały jak łamane
function smooth(c, n = 6) {
  if (c.length < 3) return c;
  const out = [];
  for (let i = 0; i < c.length - 1; i++) {
    const p0 = c[Math.max(0, i - 1)], p1 = c[i], p2 = c[i + 1], p3 = c[Math.min(c.length - 1, i + 2)];
    for (let k = 0; k < n; k++) {
      const t = k / n, t2 = t * t, t3 = t2 * t;
      out.push([0, 1].map((j) => 0.5 * (2 * p1[j] + (-p0[j] + p2[j]) * t + (2 * p0[j] - 5 * p1[j] + 4 * p2[j] - p3[j]) * t2 + (-p0[j] + 3 * p1[j] - 3 * p2[j] + p3[j]) * t3)));
    }
  }
  out.push(c[c.length - 1]);
  return out.map(([x, y]) => [Math.round(x * 1e5) / 1e5, Math.round(y * 1e5) / 1e5]);
}
const features = [
  ...P.map((p) => ({ type: 'Feature', properties: { kind: 'piste', name: p.name, diff: p.diff, rs: p.rs, conf: p.conf, note: p.note, label: `${p.name} (brak w OSM${p.conf === 'niska' ? ', niepewna' : ''})` }, geometry: { type: 'LineString', coordinates: smooth(p.c) } })),
  ...L.map((l) => ({ type: 'Feature', properties: { kind: 'lift', name: l.name, type: l.type, rs: l.rs, conf: l.conf, note: l.note, label: `${l.name} (brak w OSM)` }, geometry: { type: 'LineString', coordinates: l.c } })),
];
await writeFile('public/data/missing.geojson', JSON.stringify({ type: 'FeatureCollection', features }));
console.log(`brakujące: ${P.length} tras, ${L.length} wyciąg`);
