/**
 * Regenerates src/core/diagram/geodata/ (the bundled Natural Earth outlines and the ISO 3166-1 table).
 *
 *   cd $(mktemp -d) && npm pack world-atlas@2.0.2 i18n-iso-countries@7.14.0
 *   mkdir wa iso && tar xzf world-atlas-2.0.2.tgz -C wa && tar xzf i18n-iso-countries-7.14.0.tgz -C iso
 *   node tests/geo/make-geodata.mjs <that folder>/wa/package <that folder>/iso/package
 *
 * countries-110m.json and countries-50m.json are copied byte for byte from world-atlas 2.0.2 (Natural Earth
 * 4.1.0 admin-0 countries, TopoJSON with objects `countries` and `land`); tests/geo.test.ts checks their SHA-256.
 * iso3166.json maps the numeric codes used there to [alpha-2, alpha-3], from i18n-iso-countries' codes.json.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const [wa, iso] = process.argv.slice(2);
if (!wa || !iso) {
  console.error('usage: node tests/geo/make-geodata.mjs <world-atlas package dir> <i18n-iso-countries package dir>');
  process.exit(1);
}
const out = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../src/core/diagram/geodata');
const waVersion = JSON.parse(fs.readFileSync(path.join(wa, 'package.json'), 'utf8')).version;
const isoVersion = JSON.parse(fs.readFileSync(path.join(iso, 'package.json'), 'utf8')).version;
if (waVersion !== '2.0.2') throw new Error(`world-atlas ${waVersion}: expected 2.0.2`);
const ids = new Set();
for (const f of ['countries-110m.json', 'countries-50m.json']) {
  const bytes = fs.readFileSync(path.join(wa, f));
  fs.writeFileSync(path.join(out, f), bytes);
  console.log(f, bytes.length, crypto.createHash('sha256').update(bytes).digest('hex'));
  for (const g of JSON.parse(bytes).objects.countries.geometries) if (g.id !== undefined) ids.add(g.id);
}
const codes = {};
const table = JSON.parse(fs.readFileSync(path.join(iso, 'codes.json'), 'utf8'));
for (const [a2, a3, n3] of table) if (ids.has(n3)) codes[n3] = [a2, a3];
const missing = [...ids].filter((id) => !codes[id]);
if (missing.length) throw new Error(`no ISO codes for ${missing.join(', ')}`);
const sorted = Object.fromEntries(Object.keys(codes).sort().map((k) => [k, codes[k]]));
fs.writeFileSync(
  path.join(out, 'iso3166.json'),
  JSON.stringify({ source: `ISO 3166-1 codes from i18n-iso-countries ${isoVersion} (MIT), for the numeric ids of world-atlas ${waVersion}`, codes: sorted }, null, 0) + '\n',
);
console.log('iso3166.json', Object.keys(sorted).length, 'codes');
