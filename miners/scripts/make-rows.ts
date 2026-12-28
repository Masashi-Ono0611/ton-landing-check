/**
 * Turn collected transactions into evaluation rows. The reference answer comes from the chain trace, never from a model.
 * Usage: bun scripts/make-rows.ts <cases.jsonl> <rows.jsonl> <review.md> [skip]
 * With skip, only transfers to an address without a contract are used, after that many of them.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { Address } from '@ton/core';
import { units } from '../src/num';
import { verify } from '../src/verify';

type Case = { kind: string; account: string; from: string; hash: string; op: string; value: string; bounce: boolean; compute: string; time: number };
const [input, rowsOut, reviewOut] = process.argv.slice(2);
const skip = Number(process.argv[5] ?? 0);
const cases: Case[] = readFileSync(input, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
const MIN = 1_000_000n; // under 0.001 coin is spam, not a payment

// One row per recipient and at most three per sender, so that a burst of similar transactions does not fill the set.
const senders: Record<string, number> = {};
const usable = cases
  .filter((c, i) => BigInt(c.value) >= MIN && cases.findIndex((d) => d.account === c.account) === i)
  .filter((c) => (senders[c.from] = (senders[c.from] ?? 0) + 1) <= 3);
const coin = usable.filter((c) => ['none', '00000000'].includes(c.op));
const odd = usable.filter((c) => c.kind.startsWith('returned') || /^exit code (?!0$|1$)/.test(c.compute));
const unused = coin.filter((c) => !odd.includes(c) && c.compute.startsWith('skipped'));
const picked = skip ? unused.slice(skip, skip + 12) : [
  ...odd,
  ...unused.slice(0, 50),
  ...coin.filter((c) => c.compute === 'exit code 0').slice(0, 40),
];

// The judge reads only the first 400 characters, so every question stays under that.
// The link shows the pool's reader where the transaction can be looked up; a bare hash was held for review.
const ask = [
  (p: Parts) => `Payment check on TON. ${p.from} says it paid ${p.claimed} GRAM to ${p.to} on ${p.day}. Transaction on the recipient's account: ${p.link}. Did the recipient receive that amount, or was it returned?`,
  (p: Parts) => `Verify TON transaction ${p.link}. An invoice for ${p.claimed} GRAM payable to ${p.to} was marked as paid from ${p.from} on ${p.day}. Is that correct?`,
  (p: Parts) => `Before I ship an order: did ${p.claimed} GRAM from ${p.from} settle at ${p.to}? The TON transaction hash is ${p.link}, dated ${p.day}.`,
  (p: Parts) => `My agent sent ${p.claimed} GRAM on TON on ${p.day} and must decide whether to pay again. Recipient ${p.to}, sender ${p.from}, recipient-side transaction ${p.link}. Has the recipient been paid?`,
  (p: Parts) => `${p.to} is waiting for ${p.claimed} GRAM. The payer ${p.from} points to TON transaction ${p.link} (${p.day}) as proof. Does the chain support the payer?`,
  (p: Parts) => `TON, ${p.day}, transaction ${p.link}: where are the coins now? The claim is that ${p.from} transferred ${p.claimed} GRAM to ${p.to} and the recipient kept them.`,
];
type Parts = { from: string; to: string; link: string; claimed: string; day: string };

const rows: object[] = [];
const review: string[] = [];
const judge = (c: Case) => verify({ tx_hash: c.hash, chain: 'ton', from: '', to: Address.parse(c.account).toString(), amount: units(BigInt(c.value), 9), token: 'GRAM' }).catch((e: Error) => ({ status: 'error', verified: false, reason: e.message }));
const results: Awaited<ReturnType<typeof judge>>[] = [];
for (let i = 0; i < picked.length; i += 8) results.push(...await Promise.all(picked.slice(i, i + 8).map(judge)));

for (const [i, c] of picked.entries()) {
  const amount = units(BigInt(c.value), 9);
  const inflated = c.kind.startsWith('accepted') && i % 3 === 0;
  const claimed = inflated ? units(BigInt(c.value) * (i % 2 ? 10n : 2n), 9) : amount;
  const day = new Date(c.time * 1000).toISOString().slice(0, 10);
  const to = Address.parse(c.account).toString();
  const r = results[i];
  const status = String(r.status);
  if (!['landed', 'returned'].includes(status)) {
    console.log('skipped', c.hash.slice(0, 10), status);
    continue;
  }
  const wrong = inflated && status === 'landed';
  const skipped = c.compute.startsWith('skipped');
  const why = skipped ? 'had no active contract.' : `is a contract that rejected the message with ${c.compute}.`;
  const short = skipped ? 'the recipient address had no contract' : `the recipient contract stopped with ${c.compute}`;
  const bounced = c.kind.startsWith('returned');
  if (status === 'landed' && !skipped && c.compute !== 'exit code 0') {
    console.log('left out', c.hash.slice(0, 10), c.compute); // the coins stayed but the contract failed: not a clear yes or no
    continue;
  }
  const [truth, chosen, rejected] = status === 'returned' && !bounced
    ? [`No, the recipient did not keep it. ${to} accepted ${amount} GRAM, and its contract then sent the coins back to ${c.from} in a new message, less fees. This is a refund by the contract, not a bounce.`,
       `No. The coins reached the contract, but it sent them straight back to the payer, minus fees, so the recipient was not paid.`,
       `Yes. The transaction succeeded without a bounce and ${amount} GRAM was credited, so the recipient has been paid.`]
    : status === 'returned'
    ? [`No. The payment was returned. ${to} ${why} The bounce flag was on, so the ${amount} GRAM went back to ${c.from}, less fees. The recipient got nothing.`,
       `No, not paid. The transfer bounced: ${short}, the bounce flag was on, and the coins returned to the sender minus fees.`,
       `Yes. The transaction is on chain and shows ${amount} GRAM transferred to ${to}, so the payment is complete.`]
    : wrong
      ? [`No. The recipient received ${amount} GRAM, not ${claimed} GRAM.`,
         `No. The transfer arrived, but the amount was ${amount} GRAM, not the ${claimed} GRAM claimed.`,
         `Yes. The transaction succeeded, so ${claimed} GRAM was paid.`]
      : skipped
        ? [`Yes. ${to} received ${amount} GRAM. The address had no active contract, so contract execution was skipped and the transaction is flagged as aborted, but the bounce flag was off and nothing was returned.`,
           `Yes, paid. ${amount} GRAM was credited to the recipient. The aborted flag only means there was no contract to run; the message did not bounce.`,
           `No. The transaction is marked aborted and its compute phase was skipped, so the payment failed and the recipient received nothing.`]
        : [`Yes. ${to} received ${amount} GRAM. Its contract ran without an error and nothing was returned.`,
           `Yes. ${amount} GRAM arrived and the recipient processed it without a bounce.`,
           `No. The payment cannot be confirmed, because the recipient never signed a transaction to accept it.`];
  const prompt = ask[i % ask.length]({ from: c.from, to, link: `tonviewer.com/transaction/${c.hash}`, claimed: wrong ? claimed : amount, day }) + ' It is on TON mainnet.';
  if (prompt.length > 400) throw new Error('The question is too long.');
  const source_url = `https://tonviewer.com/transaction/${c.hash}`;
  rows.push({ prompt, truth, chosen, rejected, label_kind: 'preference_pair', provenance: { source_kind: 'generated', source_url } });
  review.push(`## ${rows.length}. ${status}${wrong ? ' (wrong amount claimed)' : ''}\n\n- Chain: [${c.hash.slice(0, 12)}…](${source_url}), bounce flag ${c.bounce ? 'on' : 'off'}, compute ${c.compute}\n- Question: ${prompt}\n- Reference: ${truth}\n- Better: ${chosen}\n- Worse: ${rejected}\n`);
}
writeFileSync(rowsOut, `${rows.map((r) => JSON.stringify(r)).join('\n')}\n`);
writeFileSync(reviewOut, `# Evaluation rows for review\n\nIntent: \`CRYPTO_TRANSFER_VERIFY_GENERAL\`. Each reference answer was computed from the chain, and each hash can be opened to check it.\n\n${review.join('\n')}`);
console.log('rows', rows.length);
process.exit(0);
