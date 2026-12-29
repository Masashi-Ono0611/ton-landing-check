// Builds src/macro-data.json, our dated copy of the yearly World Bank series (CC BY 4.0).
// The World Bank stops answering after about six quick requests, so the service uses this copy when the live read is slow.
// Usage: node scripts/macro.ts
import { writeFileSync } from 'node:fs';
import { INDICATORS, isOf, PLACES, type Copy } from '../src/macro.ts';

const copy: Copy = {};
for (const { id } of INDICATORS) {
  const res = await fetch(`https://api.worldbank.org/v2/country/all/indicator/${id}?format=json&per_page=20000`, { signal: AbortSignal.timeout(60_000) });
  const [head, rows] = await res.json() as any;
  if (!res.ok || head.pages !== 1 || rows.length !== head.total || !/^\d{4}-\d\d-\d\d$/.test(head.lastupdated)) throw new Error(`${id}: not the whole series.`);
  const places: Copy[string]['places'] = {};
  for (const { iso3 } of PLACES) {
    const own = rows.filter((r: any) => isOf(r, iso3) && r.indicator.id === id);
    if (!own.length) throw new Error(`${id}: no rows for ${iso3}.`);
    places[iso3] = own.filter((r: any) => typeof r.value === 'number').map((r: any) => [Number(r.date), Number(r.value.toPrecision(10))]).sort((a: any, b: any) => b[0] - a[0]);
  }
  await new Promise((r) => setTimeout(r, 3000));
  copy[id] = { updated: head.lastupdated, places };
  console.log(id, head.lastupdated, Object.values(places).filter((p) => p.length).length, 'places with values');
}
writeFileSync(new URL('../src/macro-data.json', import.meta.url), JSON.stringify(copy));
