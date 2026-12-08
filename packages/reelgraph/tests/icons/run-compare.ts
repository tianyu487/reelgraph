/** Command line for compare.mts: icons drawn as written vs as the figure draws them. */
import fs from 'node:fs';
import { compareIcons } from './compare';

const args = process.argv.slice(2);
const outAt = args.indexOf('--out');
const report = outAt >= 0 ? args.splice(outAt, 2)[1] : null;
const files = args.flatMap((a) => (a.endsWith('.json') ? JSON.parse(fs.readFileSync(a, 'utf8')) : [a]));
const res = await compareIcons(files);
const bad = res.filter((r) => r.differing > 0);
console.log(`${res.length} 个图标，${bad.length} 个有像素不同`);
for (const b of bad.sort((x, y) => y.differing - x.differing).slice(0, 20)) console.log(`  ${b.differing} 像素（最大差 ${b.maxDiff}）${b.file}`);
if (report) fs.writeFileSync(report, JSON.stringify(res, null, 1));
