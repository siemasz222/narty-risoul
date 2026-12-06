// Generuje ikony aplikacji (PNG) z jednego rysunku SVG.
// Uruchom: node scripts/make-icons.mjs  (wynik w public/icons, commitujemy gotowe pliki)
import { Resvg } from '@resvg/resvg-js';
import { writeFile, mkdir } from 'node:fs/promises';

const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#1f5bff"/><stop offset=".55" stop-color="#7b2ff7"/><stop offset="1" stop-color="#ff3d8b"/>
    </linearGradient>
    <linearGradient id="sun" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#fff3a8"/><stop offset="1" stop-color="#ffb627"/>
    </linearGradient>
    <linearGradient id="m1" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#ffffff"/><stop offset="1" stop-color="#cfe0ff"/>
    </linearGradient>
  </defs>
  <rect width="512" height="512" fill="url(#bg)"/>
  <circle cx="352" cy="168" r="58" fill="url(#sun)"/>
  <path d="M40 390 L170 210 L230 290 L300 190 L472 390 Z" fill="#ffffff" opacity=".35"/>
  <path d="M60 400 L196 232 L256 306 L318 228 L452 400 Z" fill="url(#m1)"/>
  <path d="M196 232 L226 270 L208 262 L196 280 L182 262 L166 270 Z" fill="#7b2ff7" opacity=".25"/>
  <path d="M318 228 L350 270 L332 262 L318 282 L304 262 L288 268 Z" fill="#7b2ff7" opacity=".25"/>
  <text x="256" y="452" text-anchor="middle" font-family="Arial Black, Segoe UI Black, Arial" font-weight="900" font-size="46" fill="#ffffff" letter-spacing="3">DREAM TEAM</text>
  <text x="256" y="112" text-anchor="middle" font-family="Arial Black, Segoe UI Black, Arial" font-weight="900" font-size="40" fill="#ffffff" opacity=".9" letter-spacing="10">SKI</text>
</svg>`;

await mkdir('public/icons', { recursive: true });
for (const [file, size] of [['icon-512.png', 512], ['icon-192.png', 192], ['apple-touch-icon.png', 180]]) {
  const png = new Resvg(svg, { fitTo: { mode: 'width', value: size }, font: { loadSystemFonts: true } }).render().asPng();
  await writeFile(`public/icons/${file}`, png);
}
await writeFile('public/icons/icon.svg', svg);
console.log('ikony gotowe');
