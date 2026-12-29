// Makes yaml/cities.json from cities15000.txt of GeoNames (CC BY 4.0). Usage: node scripts/cities.ts <cities15000.txt>
import { readFileSync, writeFileSync } from 'node:fs';
const zones: string[] = [];
const rows = readFileSync(process.argv[2], 'utf8').trim().split('\n').map((l) => l.split('\t')).filter((c) => !['PPLX', 'PPLH', 'PPLQ', 'PPLW'].includes(c[7])).map((c) => {
  let z = zones.indexOf(c[17]); if (z < 0) z = zones.push(c[17]) - 1;
  return [c[1], Number(Number(c[4]).toFixed(3)), Number(Number(c[5]).toFixed(3)), c[8], ['US', 'GB'].includes(c[8]) ? c[10] : '', Math.round(Number(c[14]) / 1000), z];
});
if (rows.length < 20_000) throw new Error(`only ${rows.length} rows`);
writeFileSync(new URL('../yaml/cities.json', import.meta.url), JSON.stringify({ source: 'GeoNames, CC BY 4.0', zones, rows }));
console.log(rows.length, zones.length);
