/**
 * How fast is /verify, how often does it fail, and does it get real payments right? Asks the live service about payments from census.ts.
 * "to" sends the address of the receiver with the hash, "from" the address of the sender.
 * The expected answer comes from the census: the flag on the payment itself, read from a node in another run.
 * Usage: bun scripts/measure.ts <census.jsonl> <number of payments> <out.jsonl> [to|from] [base URL]
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { Address } from '@ton/core';

const [file, count, out, side = 'to', base = 'https://ton-direct-miners.ton-direct-miners.workers.dev'] = process.argv.slice(2);
type Row = { h: string; to: string; from: string; v: number; aborted: boolean; outcome: string };
const all = readFileSync(file, 'utf8').trim().split('\n').map((l) => JSON.parse(l) as Row).filter((r) => r.v >= 0.1);
// Half of the questions are the hard ones: payments that carry the "aborted" flag.
const hard = all.filter((r) => r.aborted), easy = all.filter((r) => !r.aborted), half = Math.floor(Number(count) / 2);
const pick = [...hard.slice(0, half), ...easy.slice(0, Number(count) - Math.min(half, hard.length))];

const rows: object[] = [];
let next = 0;
await Promise.all([0, 1, 2].map(async () => {
  while (next < pick.length) {
    const r = pick[next++], began = performance.now();
    const q = new URLSearchParams({ chain: 'ton', tx_hash: r.h, ...(side === 'to' ? { to: new Address(0, Buffer.from(r.to, 'hex')).toString() } : { from: Address.parseRaw(r.from).toString() }) });
    const res = await fetch(`${base}/verify?${q}`, { signal: AbortSignal.timeout(60_000) }).then(async (x) => ({ http: x.status, body: await x.json().catch(() => ({})) as any }), (e) => ({ http: 0, body: { error: String(e) } }));
    rows.push({ tx_hash: r.h, amount: r.v, aborted: r.aborted, first_step: r.outcome, http: res.http, status: res.body.status ?? null, error: res.body.error ?? null, ms: Math.round(performance.now() - began) });
  }
}));
writeFileSync(out, rows.map((r) => JSON.stringify(r)).join('\n') + '\n');
const ms = rows.map((r: any) => r.ms).sort((a, b) => a - b), at = (p: number) => ms[Math.min(ms.length - 1, Math.floor(ms.length * p))];
const tally = (k: string) => rows.reduce<Record<string, number>>((s, r: any) => { const x = `${r.first_step}${r.aborted ? '+aborted' : ''} -> ${r[k]}`; s[x] = (s[x] ?? 0) + 1; return s; }, {});
console.log({ asked: rows.length, http_ok: rows.filter((r: any) => r.http === 200).length, median_ms: at(0.5), p95_ms: at(0.95), max_ms: ms.at(-1), answers: tally('status') });
