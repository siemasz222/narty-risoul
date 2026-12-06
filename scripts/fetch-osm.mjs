// Pobiera trasy i wyciągi Risoul + Vars z OpenStreetMap (Overpass API).
// Uruchamiane w GitHub Actions. Dane: © OpenStreetMap contributors, ODbL.
import { writeFile, mkdir } from 'node:fs/promises';

const BBOX = '44.54,6.58,44.66,6.73';
const query = `[out:json][timeout:180];
(
  way["piste:type"="downhill"](${BBOX});
  relation["piste:type"="downhill"](${BBOX});
)->.p;
(
  .p;
  way(r.p);
  way["aerialway"](${BBOX});
);
out body geom;`;

const servers = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
  'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Serwery Overpass bywają przeciążone: kilka rund prób z przerwami.
for (let round = 1; round <= 4; round++) {
  for (const url of servers) {
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded', 'user-agent': 'ski-group-pwa/1.0 (GitHub Actions)' },
        body: 'data=' + encodeURIComponent(query),
        signal: AbortSignal.timeout(200000),
      });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const text = await res.text();
      const json = JSON.parse(text);
      if (!json.elements?.length) throw new Error('brak elementów');
      await mkdir('data-raw', { recursive: true });
      await writeFile('data-raw/osm.json', JSON.stringify(json));
      console.log(`OK ${url}: ${json.elements.length} elementów`);
      process.exit(0);
    } catch (e) {
      console.warn(`Runda ${round}, błąd ${url}: ${String(e.message).slice(0, 120)}`);
    }
  }
  await sleep(30000 * round);
}
process.exit(1);
