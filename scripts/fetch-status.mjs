// Pobiera liczbę otwartych tras i wyciągów ze strony risoul.com ("En direct").
// Wynik: public/data/status.json. Gdy strona się zmieni, zapisuje ok:false i aplikacja pokaże link.
import { writeFile, mkdir } from 'node:fs/promises';
import { LUMI_API, RESORTS, parsePois } from '../src/lumi.js';

const URL_ = 'https://www.risoul.com/en-direct.html';
const SNOW_URL = 'https://www.skipass.com/neige/risoul.html';
const out = { ok: false, fetched: new Date().toISOString(), source: URL_ };

function toText(html) {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<(br|\/p|\/div|\/li|\/tr|\/h\d)[^>]*>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ').replace(/&#039;|&rsquo;/g, "'").replace(/&eacute;/g, 'é').replace(/&amp;/g, '&')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n\s*/g, '\n');
}

function fractionAfter(text, re, maxGap = 200) {
  const m = re.exec(text);
  if (!m) return null;
  const tail = text.slice(m.index, m.index + maxGap);
  const f = /(\d{1,3})\s*\/\s*(\d{1,3})/.exec(tail);
  if (!f) return null;
  const open = +f[1], total = +f[2];
  return open <= total && total > 0 ? { open, total } : null;
}

// strona ośrodka czasem nie odpowiada: 3 próby z przerwą
async function getText(url) {
  let err;
  for (let i = 0; i < 3; i++) {
    try {
      const res = await fetch(url, { headers: { 'user-agent': 'Mozilla/5.0 (ski-group-pwa)', 'accept-language': 'fr' }, signal: AbortSignal.timeout(20000) });
      if (res.ok) return await res.text();
      err = new Error(`HTTP ${res.status}`);
    } catch (e) { err = e; }
    await new Promise((r) => setTimeout(r, 5000));
  }
  throw err;
}

try {
  const html = await getText(URL_);
  await mkdir('data-raw', { recursive: true });
  await writeFile('data-raw/en-direct.html', html);
  const text = toText(html);
  await writeFile('data-raw/en-direct.txt', text);
  out.pistes = fractionAfter(text, /pistes?/i);
  out.lifts = fractionAfter(text, /remont[ée]es?/i);
  // rozbicie na kolory: V (verte), B (bleue), R (rouge), N (noire)
  const colors = [['V', 'novice'], ['B', 'easy'], ['R', 'intermediate'], ['N', 'advanced']];
  const by = [];
  for (const [l, diff] of colors) {
    const m = new RegExp(`(?:^|\\s)${l}\\s*:?\\s*(\\d{1,2})\\s*/\\s*(\\d{1,2})`).exec(text);
    if (m) by.push({ diff, open: +m[1], total: +m[2] });
  }
  if (by.length === 4) out.byColor = by;
  out.ok = Boolean(out.pistes || out.lifts);
} catch (e) {
  out.error = String(e.message || e);
}

// Pokrywa śnieżna zmierzona w ośrodku (skipass.com): na górze i na dole tras, ostatni opad
try {
  const text = toText(await getText(SNOW_URL)).replace(/&agrave;/g, 'à').replace(/&egrave;/g, 'è');
  const top = /neige en haut des pistes[^.]{0,60}?(\d{1,3})\s*cm/i.exec(text);
  const bottom = /(\d{1,3})\s*cm en bas des pistes/i.exec(text);
  const last = /derni[eè]re chute de neige remonte au (\d{1,2}\/\d{1,2}\/\d{4})\s*\((\d{1,3})\s*cm\)/i.exec(text);
  if (top || bottom) {
    out.snow = { top: top ? +top[1] : null, bottom: bottom ? +bottom[1] : null, source: SNOW_URL };
    if (last) { out.snow.lastFall = last[1]; out.snow.lastFallCm = +last[2]; }
  }
} catch (e) {
  out.snowError = String(e.message || e);
}
// Stan każdego wyciągu i trasy (Risoul + Vars) z systemu ośrodka. Aplikacja pobiera go sama co 15 min;
// ta kopia przydaje się, gdy telefon nie może się połączyć z ośrodkiem.
try {
  const items = [];
  for (const [rs, id] of Object.entries(RESORTS)) {
    items.push(...parsePois(JSON.parse(await getText(LUMI_API + id)), rs));
  }
  if (items.length) out.lumi = { fetched: new Date().toISOString(), items };
} catch (e) {
  out.lumiError = String(e.message || e);
}
await mkdir('public/data', { recursive: true });
await writeFile('public/data/status.json', JSON.stringify(out));
console.log(JSON.stringify({ ...out, lumi: out.lumi && `${out.lumi.items.length} pozycji` }));
