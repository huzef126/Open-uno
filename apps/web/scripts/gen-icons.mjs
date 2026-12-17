// Renders the original Card Clash logo (SVG) into the PNG icons the PWA manifest needs.
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const outDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'public', 'icons');
mkdirSync(outDir, { recursive: true });

/** Two fanned cards and a bold "C!" on a felt-green tile. `pad` shrinks the art for maskable icons. */
function logo({ pad = 0, round = true } = {}) {
  const s = 512;
  const inner = s - pad * 2;
  const k = inner / 512;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${s}" height="${s}" viewBox="0 0 ${s} ${s}">
  <defs>
    <radialGradient id="felt" cx="50%" cy="38%" r="75%">
      <stop offset="0" stop-color="#14805a"/><stop offset="0.6" stop-color="#083425"/><stop offset="1" stop-color="#04170f"/>
    </radialGradient>
  </defs>
  <rect width="${s}" height="${s}" rx="${round ? 112 : 0}" fill="url(#felt)"/>
  <g transform="translate(${pad} ${pad}) scale(${k})">
    <g transform="rotate(-16 256 280)">
      <rect x="120" y="110" width="190" height="285" rx="26" fill="#fff"/>
      <rect x="132" y="122" width="166" height="261" rx="18" fill="#2b7de9"/>
      <ellipse cx="215" cy="252" rx="62" ry="100" fill="#ffffff44" transform="rotate(-28 215 252)"/>
    </g>
    <g transform="rotate(12 256 280)">
      <rect x="205" y="105" width="190" height="285" rx="26" fill="#fff"/>
      <rect x="217" y="117" width="166" height="261" rx="18" fill="#e5383b"/>
      <ellipse cx="300" cy="248" rx="62" ry="100" fill="#ffffff44" transform="rotate(-28 300 248)"/>
    </g>
    <text x="262" y="330" text-anchor="middle" font-family="Arial Black, Arial, Helvetica, sans-serif" font-weight="900"
      font-style="italic" font-size="190" fill="#ffd23f" stroke="#1b1830" stroke-width="16" paint-order="stroke">C!</text>
  </g>
</svg>`;
}

writeFileSync(path.join(outDir, 'icon.svg'), logo());
const targets = [
  ['icon-192.png', 192, logo()],
  ['icon-512.png', 512, logo()],
  ['icon-maskable-512.png', 512, logo({ pad: 70, round: false })],
  ['apple-touch-icon.png', 180, logo({ pad: 20, round: false })],
  ['favicon-32.png', 32, logo()],
];
for (const [name, size, svg] of targets) {
  await sharp(Buffer.from(svg)).resize(size, size).png({ compressionLevel: 9 }).toFile(path.join(outDir, name));
}
console.log(`Wrote ${targets.length + 1} icons to ${path.relative(process.cwd(), outDir)}`);
