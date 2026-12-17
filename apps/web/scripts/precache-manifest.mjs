// Generates public/precache-manifest.json after `next build`: hashed static assets + sounds + icons
// that the service worker caches on install so the offline game works without a network.
import { existsSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = path.join(root, 'public', 'precache-manifest.json');

function walk(dir, prefix) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    return statSync(full).isDirectory() ? walk(full, `${prefix}/${name}`) : [`${prefix}/${name}`];
  });
}

const assets = [
  ...walk(path.join(root, '.next', 'static'), '/_next/static').filter((f) => /\.(js|css|woff2?|svg|png)$/.test(f)),
  ...walk(path.join(root, 'public', 'sounds'), '/sounds').filter((f) => !f.includes('music')),
  ...walk(path.join(root, 'public', 'cards'), '/cards'),
  ...walk(path.join(root, 'public', 'icons'), '/icons'),
];
const buildIdFile = path.join(root, '.next', 'BUILD_ID');
const version = existsSync(buildIdFile) ? (await import('node:fs')).readFileSync(buildIdFile, 'utf8').trim() : 'dev';
writeFileSync(out, JSON.stringify({ version, assets }, null, 0));
console.log(`precache-manifest.json: ${assets.length} assets (build ${version})`);
