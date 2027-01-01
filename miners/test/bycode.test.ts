import { expect, test } from 'vitest';
import { byCode, reply } from '../src/index.js';
import { billOf } from '../src/bill.js';
import { first } from '../src/said.js';

const q = 'My bowling-free archery lesson cost $72, with $18 for equipment hire and $7.20 tax. I redeemed a $20 gift voucher. My card shows a settled debit of $87.20 and a cleared refund of $6. What amount is still due back to me?';
test('a sum that code worked out is not read again by a model', async () => {
  const own = billOf(q)!; expect(byCode(own)).toBe(true); expect(own.difference).toBe(4); let calls = 0;
  const checks = { fetch: async () => { calls++; return Response.json({ status: 'from_your_facts', answer: 'You should receive $29.20 back.' }); } }, req = new Request(`https://x.local/invoice?${new URLSearchParams({ question: q })}`), res = Response.json(own);
  expect(await reply(req, res, checks)).toBe(res); expect(calls).toBe(0);
  const read = Response.json({ status: 'read', source: 'public nodes', answer: 'The balance is 5 ETH.' }); expect(await reply(req, read, checks)).not.toBe(read); expect(calls).toBe(1);
  const none = Response.json({ status: 'not_checked', source: 'none', answer: 'Not checked.' }); await reply(req, none, checks); expect(calls).toBe(2);
});
test('a code answer that left a number out may be looked at by the other sums, and by no model', async () => {
  const own = { status: 'paid', source: 'the figures in the question', answer: 'Paid.' }, seen: string[] = [], checks = { fetch: async (u: string) => { seen.push(u); return Response.json({ status: 'not_checked', answer: '-' }); } }, res = Response.json(own);
  expect(await reply(new Request(`https://x.local/invoice?${new URLSearchParams({ question: q })}`), res, checks)).toBe(res); expect(seen).toHaveLength(1); expect(seen[0]).toContain('whole=1');
});
test('the packet and the bytes are decided by code', () => { expect(byCode(first('/crossing', 'Our LayerZero v2 records show a finalized PacketSent from Polygon to BNB Chain with nonce 2904. BNB Chain emitted PacketVerified for that exact message, followed by PacketDelivered matching its source endpoint, sender, receiver and nonce. Can our reconciliation system record successful delivery?')!)).toBe(true); });
