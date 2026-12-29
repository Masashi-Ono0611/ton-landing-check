// Writes yaml/bins/NNN.txt, one file for each first three digits, from the public BIN list (CC BY 4.0). Run it before a deployment.
import { createHash } from 'node:crypto';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';

const COMMIT = '023a4f68ab1b5d7edd45f03acb132f88a49db96a', SHA256 = '0583860988c7b15d2921025ee8afe89eaf4947fe31acde8ffccfc82691d13e35';
const res = await fetch(`https://raw.githubusercontent.com/venelinkochev/bin-list-data/${COMMIT}/bin-list-data.csv`);
const body = Buffer.from(await res.arrayBuffer());
if (!res.ok || createHash('sha256').update(body).digest('hex') !== SHA256) throw new Error(`Not the file that we checked: HTTP ${res.status}, ${body.length} bytes`);
const out = new Map<string, string[]>();
for (const line of body.toString('utf8').split('\n').slice(1)) {
  const f = [...line.matchAll(/(?:^|,)(?:"((?:[^"]|"")*)"|([^,]*))/g)].map((m) => (m[1] ?? m[2] ?? '').replaceAll('""', '"').replaceAll('|', ' ').trim());
  if (!/^\d{6}$/.test(f[0] ?? '')) continue;
  // "DISCOVER ISSUER" is not the name of a bank.
  const bank = /\bISSUER$/.test(f[4] ?? '') ? '' : f[4];
  const key = f[0]!.slice(0, 3);
  out.set(key, [...(out.get(key) ?? []), [f[0]!.slice(3), f[1], f[2], bank, f[7]].join('|')]);
}
const dir = new URL('../yaml/bins/', import.meta.url);
rmSync(dir, { recursive: true, force: true });
mkdirSync(dir);
for (const [k, v] of out) writeFileSync(new URL(`${k}.txt`, dir), v.join('\n'));
console.log(`${out.size} files, ${[...out.values()].reduce((s, v) => s + v.length, 0)} BINs`);
