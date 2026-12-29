/**
 * Makes yaml/geo from the free DB-IP files (CC BY 4.0, https://db-ip.com). The result has about 230 MB, so it is not in git.
 * Run it once before a deploy: node scripts/geo.ts <dbip-city-lite.csv.gz> <dbip-asn-lite.csv.gz>
 * One file holds 4,000 ranges: a list of places, an empty line, and then "start in base 36, number of the place" for each range.
 */
import { createReadStream, mkdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { basename } from 'node:path';
import { createInterface } from 'node:readline';
import { createGunzip } from 'node:zlib';
import { num } from '../src/ip.ts';

const [city, asn] = process.argv.slice(2), home = new URL('../yaml/geo', import.meta.url), out = new URL('../node_modules/.geo-new/', import.meta.url), SIZE = 4000;
if (!city || !asn) throw new Error('Give the two files.');
const cells = (l: string) => [...l.matchAll(/(?:^|,)(?:"((?:[^"]|"")*)"|([^,]*))/g)].map((m) => (m[1] ?? m[2] ?? '').replace(/""/g, '"').replace(/[\t\n]/g, ' '));
const monthOf = (f: string) => /(20\d\d-\d\d)/.exec(basename(f))?.[1], month = monthOf(city); if (!month || month !== monthOf(asn)) throw new Error('The two files are not from the same month.');
rmSync(out, { recursive: true, force: true }); mkdirSync(out);

async function make(file: string, kind: string, of: (c: string[]) => string) {
  const index: Record<string, string[]> = { 4: [], 6: [] }, count: Record<string, number> = { 4: 0, 6: 0 };
  let rows: string[] = [], places = new Map<string, number>(), last: string | null = null, v = '4', end = -1n;
  const flush = () => { if (!rows.length) return; writeFileSync(new URL(`${kind}${v}-${index[v]!.length - 1}.txt`, out), `${[...places.keys()].join('\n')}\n\n${rows.join('\n')}`); rows = []; places = new Map(); };
  const add = (n: bigint, place: string) => {
    if (place === last && rows.length) return; last = place;
    if (rows.length === SIZE) flush();
    if (!rows.length) index[v]!.push(n.toString(36));
    if (!place) throw new Error('an empty place'); if (!places.has(place)) places.set(place, places.size); rows.push(`${n.toString(36)} ${places.get(place)}`); count[v]!++;
  };
  for await (const l of createInterface({ input: createReadStream(file).pipe(createGunzip()) })) {
    const c = cells(l), a = num(c[0]!), z = num(c[1]!); if (!a || !z || a.bits !== z.bits || z.n < a.n) throw new Error(`a row that is not a range: ${l}`);
    const now = a.bits === 32 ? '4' : '6'; if (now !== v) { if (rows.length) add(end + 1n, '-'); flush(); v = now; last = null; end = -1n; }
    if (a.n <= end) throw new Error(`the rows are not in order: ${l}`);
    // Addresses between two ranges belong to neither of them.
    if (a.n > end + 1n) add(end + 1n, '-');
    add(a.n, of(c)); end = z.n;
  }
  add(end + 1n, '-');
  flush(); return { index, count };
}
const place = await make(city, 'c', (c) => [c[3], c[4], c[5], c[6] && Number(c[6]).toFixed(3), c[7] && Number(c[7]).toFixed(3)].join('\t')), net = await make(asn, 'a', (c) => [c[2], c[3]].join('\t'));
writeFileSync(new URL('index.json', out), JSON.stringify({ month, c4: place.index[4], c6: place.index[6], a4: net.index[4], a6: net.index[6] }));
// The old tables stay until the new ones are complete.
rmSync(home, { recursive: true, force: true }); renameSync(out, home);
console.log(month, place.count, net.count);
