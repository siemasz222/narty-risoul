// Pobiera liczbę otwartych tras i wyciągów ze strony risoul.com ("En direct").
// Wynik: public/data/status.json. Gdy strona się zmieni, zapisuje ok:false i aplikacja pokaże link.
import { writeFile, mkdir } from 'node:fs/promises';

const URL_ = 'https://www.risoul.com/en-direct.html';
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

try {
  const res = await fetch(URL_, { headers: { 'user-agent': 'Mozilla/5.0 (ski-group-pwa)', 'accept-language': 'fr' } });
  const html = await res.text();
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
await mkdir('public/data', { recursive: true });
await writeFile('public/data/status.json', JSON.stringify(out));
console.log(JSON.stringify(out));
