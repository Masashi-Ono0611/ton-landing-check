// Shows what the network says about our uploaded rows, by batch and by kind of mistake. Reads only, needs no key.
// Usage: node scripts/row-status.ts ../evaldata/uploaded
// The network lists rows by hash, so this program makes the same hash from our private files.
import { readdirSync, readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { keccak256, toBytes } from 'viem';

const WALLET = '0x0e2a6fDd16B57854485FAF2d2Ee524831083F001';
type Row = { prompt: string; chosen: string; rejected: string; truth: string };
/** Four fields as compact JSON, spaces joined, and the signs < > & written as Go writes them. */
export function rowHash(r: Row): string {
  const [prompt, chosen, rejected, truth] = [r.prompt, r.chosen, r.rejected, r.truth].map((s) => s.normalize('NFC').replace(/\s+/g, ' ').trim());
  const text = JSON.stringify({ prompt, chosen, rejected, truth }).replace(/[<>&]/g, (c) => `\\u00${c.charCodeAt(0).toString(16)}`);
  return keccak256(toBytes(text)).slice(2);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const folder = process.argv[2];
  const res = await fetch(`https://devnode.telegraphprotocol.com/api/evalpool/submissions/mine?submitter=${WALLET}&limit=5000`);
  if (!res.ok) throw new Error(`${res.status} ${await res.text()}`);
  const known = new Map(((await res.json()) as { rows: { row_hash: string; status: string; reason_code?: string }[] }).rows.map((r) => [r.row_hash, r]));
  const table: Record<string, Record<string, number>> = {};
  const count = (line: string, state: string) => { (table[line] ??= {})[state] = (table[line][state] ?? 0) + 1; };
  for (const file of readdirSync(folder).filter((f) => f.endsWith('.jsonl') && !f.startsWith('mcp-')).sort()) {
    const batch = file.replace('.jsonl', '');
    let kinds: string[] = [];
    try { kinds = (JSON.parse(readFileSync(`${folder}/${batch}.cases.json`, 'utf8')) as { kind: string }[]).map((c) => c.kind); } catch { /* the first TON batches have no such file */ }
    readFileSync(`${folder}/${file}`, 'utf8').split('\n').filter(Boolean).forEach((line, i) => {
      const found = known.get(rowHash(JSON.parse(line) as Row));
      const state = found ? [found.status, found.reason_code].filter(Boolean).join(': ') : 'not found';
      for (const l of ['all', batch, ...(kinds[i] ? [`${batch} | ${kinds[i]}`] : [])]) count(l, state);
      if (process.argv[3] === '--hashes' && found) console.log(batch, kinds[i] ?? '', found.row_hash, state);
    });
  }
  console.table(table);
}
