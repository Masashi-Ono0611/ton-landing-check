/**
 * Collect real TON transactions whose outcome is easy to misread, straight from public liteservers.
 * Usage: bun scripts/collect.ts <seconds> <out.jsonl> [blocks to skip back] [cases kept per kind]
 */
import { appendFileSync } from 'node:fs';
import { Address, Cell, loadTransaction } from '@ton/core';
import { classify } from '../src/landing';
import { withTon } from '../src/ton';

const [seconds, out, back] = [Number(process.argv[2]), process.argv[3], Number(process.argv[4] ?? 0)];
const until = Date.now() + seconds * 1000;
const seen: Record<string, number> = {};
const CAP = Number(process.argv[5] ?? 12); // cases kept per kind

await Promise.all([0, 1, 2].map(async (lane) => {
  for (let round = lane; Date.now() < until; round += 3) {
    await withTon(async (ton) => {
      const mc = await ton.client.lookupBlockByID({ workchain: -1, shard: ton.block.shard, seqno: ton.block.seqno - 50 - back - round * 400 });
      const { shards } = await ton.client.getAllShardsInfo(mc.id);
      for (const [shard, seqno] of Object.entries(shards['0'] ?? {})) {
        const { id } = await ton.client.lookupBlockByID({ workchain: 0, shard, seqno: Number(seqno) });
        const { ids } = await ton.client.listBlockTransactions(id, { mode: 7, count: 40 });
        await Promise.all(ids.map(async (t) => {
          if (!t.account || !t.lt || !t.hash) return;
          const account = new Address(0, t.account);
          const r = await ton.client.getAccountTransactions(account, t.lt, t.hash, 1);
          const tx = loadTransaction(Cell.fromBoc(r.transactions)[0].beginParse());
          const i = tx.inMessage;
          if (i?.info.type !== 'internal' || i.info.bounced) return;
          if (i.info.value.coins < 1_000_000n) return; // under 0.001 coin is spam, not a payment
          const s = i.body.beginParse();
          const op = s.remainingBits >= 32 ? s.loadUint(32).toString(16).padStart(8, '0') : 'none';
          const c = classify(tx);
          const kind = `${c.outcome}|${c.compute.startsWith('exit') && c.compute !== 'exit code 0' && c.compute !== 'exit code 1' ? 'error' : c.compute.split(' ')[0]}|${['0f8a7ea5', '178d4519', '7362d09c', '00000000', 'none'].includes(op) ? op : 'other'}`;
          seen[kind] = (seen[kind] ?? 0) + 1;
          if (kind.startsWith('accepted|exit') && seen[kind] > 3) return;
          if (seen[kind] > CAP) return;
          appendFileSync(out, `${JSON.stringify({ kind, account: account.toString(), from: i.info.src.toString(), hash: tx.hash().toString('hex'), op, value: i.info.value.coins.toString(), bounce: i.info.bounce, compute: c.compute, time: tx.now })}\n`);
        }));
      }
    }).catch((e) => console.error('lane', lane, String(e).slice(0, 120)));
  }
}));
console.log(seen);
process.exit(0);
