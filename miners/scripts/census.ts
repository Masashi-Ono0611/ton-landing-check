/**
 * How often does "aborted" disagree with "the coins arrived"? Counts plain coin transfers in sampled basechain blocks.
 * Usage: bun scripts/census.ts <seconds> <out.jsonl> <blocks to skip back>
 */
import { appendFileSync } from 'node:fs';
import { Address, Cell, loadTransaction } from '@ton/core';
import { classify } from '../src/landing';
import { withTon } from '../src/ton';

const [seconds, out, back] = [Number(process.argv[2]), process.argv[3], Number(process.argv[4])];
const until = Date.now() + seconds * 1000;
await Promise.all([0, 1, 2].map(async (lane) => {
  for (let round = lane; Date.now() < until; round += 3) {
    await withTon(async (ton) => {
      const mc = await ton.client.lookupBlockByID({ workchain: -1, shard: ton.block.shard, seqno: ton.block.seqno - 50 - back - round * 997 });
      const { shards } = await ton.client.getAllShardsInfo(mc.id);
      for (const [shard, seqno] of Object.entries(shards['0'] ?? {})) {
        const { id } = await ton.client.lookupBlockByID({ workchain: 0, shard, seqno: Number(seqno) });
        const { ids } = await ton.client.listBlockTransactions(id, { mode: 7, count: 60 });
        await Promise.all(ids.map(async (t) => {
          if (!t.account || !t.lt || !t.hash) return;
          const r = await ton.client.getAccountTransactions(new Address(0, t.account), t.lt, t.hash, 1);
          const tx = loadTransaction(Cell.fromBoc(r.transactions)[0].beginParse());
          const i = tx.inMessage;
          if (i?.info.type !== 'internal' || i.info.bounced || tx.description.type !== 'generic') return;
          const s = i.body.beginParse();
          if (s.remainingBits >= 32 && s.loadUint(32) !== 0) return; // a contract call, not a plain payment
          appendFileSync(out, `${JSON.stringify({ h: tx.hash().toString('hex'), to: t.account.toString('hex'), from: i.info.src.toRawString(), v: Number(i.info.value.coins) / 1e9, aborted: tx.description.aborted, outcome: classify(tx).outcome, time: tx.now })}\n`);
        }));
      }
    }).catch(() => undefined);
  }
}));
process.exit(0);
