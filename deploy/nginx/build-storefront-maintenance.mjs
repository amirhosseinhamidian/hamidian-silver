import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { renderMaintenancePage } from '../../apps/storefront/src/lib/maintenance/maintenance-page.ts';

const output = process.argv[2];
if (!output || process.argv.length !== 3) {
  console.error('Usage: node deploy/nginx/build-storefront-maintenance.mjs <new-dir>');
  process.exit(1);
}

const publicRoot = new URL('../../apps/storefront/public/', import.meta.url);
const paths = {
  'Peyda-Bold.ttf': 'maintenance/Peyda-Bold.ttf',
  'Peyda-Regular.ttf': 'maintenance/Peyda-Regular.ttf',
  'bale.svg': 'icons/social/bale.svg',
  'hamidian-signature.png': 'brand/hamidian-signature.png',
  'maintenance.css': 'maintenance/maintenance.css',
};
const files = Object.keys(paths)
  .sort()
  .map((name) => [name, readFileSync(new URL(paths[name], publicRoot))]);
const hash = createHash('sha256');
for (const [name, contents] of files) {
  hash.update(name + '\0').update(createHash('sha256').update(contents).digest());
}
const assetPath = '/__maintenance_assets/' + hash.digest('hex').slice(0, 16);
const html = renderMaintenancePage({
  assets: {
    css: assetPath + '/maintenance.css',
    logo: assetPath + '/hamidian-signature.png',
    bale: assetPath + '/bale.svg',
  },
});

mkdirSync(output);
const assetDir = join(output, assetPath);
mkdirSync(assetDir, { recursive: true });
for (const [name, contents] of files) {
  writeFileSync(join(assetDir, name), contents);
}
writeFileSync(join(output, 'storefront-maintenance.html'), html);
