// Renders the original card art (src/components/game/card-art.tsx) to small WebP images in public/cards.
// Chromium draws the SVGs so the text uses the same system fonts as the game; sharp encodes the WebP.
// Run: pnpm --filter @card-clash/web cards
import { mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import sharp from 'sharp';
import { CardArt, allCardFaces, cardImageName } from '../src/components/game/card-art';

/** Output size: 2.5× the 120×180 art, sharp on phones at the largest hand-card size. */
const W = 240;
const H = 360;
const QUALITY = 80;

const outDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'public', 'cards');
mkdirSync(outDir, { recursive: true });
for (const f of readdirSync(outDir)) rmSync(path.join(outDir, f));

const faces = allCardFaces();
const svgs = faces.map((card, i) =>
  renderToStaticMarkup(
    createElement('svg', { id: `c${i}`, xmlns: 'http://www.w3.org/2000/svg', viewBox: '0 0 120 180', width: W, height: H }, createElement(CardArt, { card, uid: `u${i}` })),
  ),
);
const html = `<!doctype html><html><body style="margin:0;background:transparent;font-family:ui-sans-serif,system-ui,-apple-system,'Segoe UI',Roboto,sans-serif">
<div style="display:flex;flex-wrap:wrap">${svgs.join('')}</div></body></html>`;

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: W * 8, height: H * 10 } });
await page.setContent(html);
let total = 0;
for (let i = 0; i < faces.length; i++) {
  const png = await page.locator(`#c${i}`).screenshot({ omitBackground: true });
  const webp = await sharp(png).webp({ quality: QUALITY, alphaQuality: 90, effort: 6 }).toBuffer();
  writeFileSync(path.join(outDir, `${cardImageName(faces[i])}.webp`), webp);
  total += webp.length;
}
await browser.close();
console.log(`${faces.length} cards, ${(total / 1024).toFixed(0)} KB total`);
