// Bary i restauracje na stoku: miejsca spotkań (numery jak w zestawieniu z 9.12.2026).
// left: nazwa po lewej stronie kółka (K2 stoi tuż obok Tétras).
// Położenie: GPS z oficjalnych stron risoul.com i vars.com, najbliższy wyciąg z mapy tras.
export const BARS = [
  { n: 1, name: 'Auberge Homme de Pierre', lat: 44.610913, lon: 6.612528, where: 'szczyt Homme de Pierre, przy górnej stacji Homme de Pierre i Combals R15' },
  { n: 2, name: 'Panoramique', lat: 44.596644, lon: 6.647933, where: 'szczyt Razis, przy górnej stacji Platte de la Nonne R5' },
  { n: 3, name: 'Valbelle', lat: 44.590799, lon: 6.63258, where: 'Clos Chardon (2200 m), obok dolnej stacji Clos Chardon R9' },
  { n: 4, name: 'Pra Rond', lat: 44.588945, lon: 6.637239, where: 'przy trasach Pra Rond i Saluces, niedaleko dolnej stacji Razis R7' },
  { n: 5, name: 'Clos Fournier', lat: 44.618194, lon: 6.630101, where: 'przy górnej stacji Clos Fournier R1, ok. 500 m od hotelu' },
  { n: 6, name: 'K2', left: true, lat: 44.609783, lon: 6.635359, where: 'przy trasie Valbelle, niedaleko dolnej stacji Peyrefolle R6' },
  { n: 7, name: 'Tétras', lat: 44.610424, lon: 6.634704, where: 'obok K2, przy dolnej stacji Peyrefolle R6' },
  { n: 8, name: 'Barjo', lat: 44.565859, lon: 6.667886, where: 'Vars, przy dolnej stacji orczyków Crévoux 1 i 2 (2100 m)' },
  { n: 9, name: "Chal'heureux", lat: 44.573151, lon: 6.665569, where: 'Vars, przy trasie Les Heureux nad Les Claux' },
  { n: 10, name: 'Balcons de Peynier', lat: 44.575337, lon: 6.699539, where: 'Vars, przy górnych stacjach Bois Noir V12 i Peyniers V9' },
];
export const barByN = (n) => BARS.find((b) => b.n === +n);
