import { describe, expect, it } from 'vitest';
import { byHash, invoice, judge, refunded, slip, type Payment } from '../src/invoice';

const p = (amount: bigint, memo: string | null, more: Partial<Payment> = {}): Payment => ({ hash: 'h', time: 1, from: 'buyer', amount, memo, kept: true, ...more });
const ask = (all: Payment[], whole = true, more = {}) => judge(all, { amount: 100n, memo: 'order-7', from: null, ...more }, whole);

describe('invoice', () => {
  it('pays only with the right memo, sum and result', () => {
    expect(ask([p(100n, 'order-7')])).toMatchObject({ status: 'paid', paid: true });
    expect(ask([p(60n, 'order-7'), p(40n, 'order-7')]).status).toBe('paid');
    expect(ask([p(99n, 'order-7')])).toMatchObject({ status: 'underpaid', paid: false });
    expect(ask([p(100n, 'order-7', { kept: false, returned: true })])).toMatchObject({ status: 'returned', paid: false });
    expect(ask([p(150n, 'order-7')]).status).toBe('overpaid');
    expect(ask([p(100n, 'order-7'), p(100n, 'order-7')]).status).toBe('paid_more_than_once');
  });
  it('asks for a person when only the memo is wrong', () => {
    expect(ask([p(100n, null)])).toMatchObject({ status: 'needs_a_look', paid: null });
    expect(ask([p(100n, ' order-7')])).toMatchObject({ status: 'needs_a_look', paid: null });
    expect(ask([p(100n, 'ORDER 7')])).toMatchObject({ status: 'needs_a_look', paid: null });
    expect(ask([p(100n, 'order-91')])).toMatchObject({ status: 'not_paid' }); // somebody else's order
    expect(slip('UD1CE1F9A5', 'ud1ce1f9a')).toBe(true);
    expect(slip('UD1CE1F9A5', 'UD5492CB0D')).toBe(false);
    expect(ask([p(5n, 'x')])).toMatchObject({ status: 'not_paid', paid: false });
  });
  it('does not say "not paid" when older payments were not read', () => {
    expect(ask([p(5n, 'x')], false)).toMatchObject({ status: 'undetermined', paid: null });
    expect(ask([p(60n, 'order-7')], false).paid).toBeNull();
  });
  it('does not tie a payment to an order by its size alone', () => {
    expect(ask([p(100n, 'z')], true, { memo: '' })).toMatchObject({ status: 'amount_only', paid: null });
    expect(ask([p(100n, null)], true, { memo: '', from: 'buyer', recent: true }).paid).toBe(true);
    expect(ask([p(60n, 'a'), p(40n, 'b')], true, { memo: '', from: 'buyer' })).toMatchObject({ status: 'amount_only', paid: null }); // two older orders
    expect(ask([p(100n, 'order-7', { back: 90n })])).toMatchObject({ status: 'partly_returned', paid: null });
  });
  it('counts what the shop kept', () => {
    expect(ask([p(110n, 'order-7', { back: 10n })])).toMatchObject({ status: 'paid', got: 100n });
    expect(judge([p(100n, 'order-7', { back: 95n })], { amount: 5n, memo: 'order-7', from: null }, true)).toMatchObject({ status: 'paid', paid: true });
    expect(ask([p(100n, 'order-7', { back: 99n })])).toMatchObject({ status: 'returned', paid: false });
    expect(ask([p(100n, 'order-7', { back: 99n })], false).paid).toBeNull();
    const out = [{ to: 'buyer', amount: 99n, time: 20 }];
    expect(judge([p(100n, 'order-7', { time: 10 })], { amount: 100n, memo: 'order-7', from: null }, true, out)).toMatchObject({ status: 'maybe_refunded', paid: null });
  });
  it('adds up change and refunds over several payments', () => {
    const two = [p(100n, 'order-7', { back: 95n, hash: 'a' }), p(100n, 'order-7', { back: 95n, hash: 'b' })];
    expect(judge(two, { amount: 10n, memo: 'order-7', from: null }, true)).toMatchObject({ status: 'paid', paid: true });
    const parts = [p(40n, 'order-7', { hash: 'a' }), p(60n, 'order-7', { hash: 'b' })], want = { amount: 100n, memo: 'order-7', from: null };
    expect(judge(parts, want, true, [{ to: 'buyer', amount: 100n, time: 20 }]).status).toBe('maybe_refunded');
    expect(judge(parts, want, true, [{ to: 'buyer', amount: 58n, time: 20 }]).status).toBe('maybe_refunded');
    expect(judge(parts, want, true, [{ to: 'buyer', amount: 5n, time: 20 }]).paid).toBeNull(); // a part of the price went back
    expect(judge(parts, want, true, [{ to: 'buyer', amount: 500n, time: 20 }]).paid).toBe(true); // a payout, not a refund
    expect(judge([p(1000n, 'order-7', { hash: 'a' })], { ...want, amount: 1000n }, true, [{ to: 'buyer', amount: 1n, time: 20 }]).paid).toBeNull(); // less than the price stays
    expect(judge([p(1000n, 'order-7', { hash: 'a' })], { ...want, amount: 900n }, true, [{ to: 'buyer', amount: 100n, time: 20 }]).paid).toBe(true); // only the surplus went back
    const two55 = [p(55n, 'order-7', { hash: 'a' }), p(55n, 'order-7', { hash: 'b', from: 'other' })];
    expect(judge(two55, want, true, [{ to: 'buyer', amount: 6n, time: 20 }, { to: 'other', amount: 6n, time: 20 }]).status).toBe('maybe_refunded');
    expect(judge([p(110n, 'order-7', { hash: 'a' })], want, true, [6n, 6n, 200n].map((amount) => ({ to: 'buyer', amount, time: 20 }))).status).toBe('maybe_refunded');
    expect(judge([p(10n, 'order-7', { hash: 'a' }), p(100n, 'order-7', { hash: 'b', from: 'other' })], want, true, [{ to: 'buyer', amount: 10n, time: 20 }, { to: 'buyer', amount: 10n, time: 21 }]).paid).toBe(true);
    expect(judge([p(150n, 'order-7', { hash: 'a' })], want, true, [{ to: 'buyer', amount: 1n, time: 20 }])).toMatchObject({ status: 'overpaid', got: 150n, later: 1n });
    // Either transfer can be the refund, and after the larger one the shop has less than the price.
    expect(judge([p(100n, 'order-7', { hash: 'a' })], { ...want, amount: 90n }, true, [{ to: 'buyer', amount: 10n, time: 20 }, { to: 'buyer', amount: 95n, time: 21 }])).toMatchObject({ status: 'maybe_refunded', paid: null, got: 100n });
    // Only 1 had arrived when the shop sent 50, so that was no refund.
    expect(judge([p(1n, 'order-7', { hash: 'a', time: 10 }), p(149n, 'order-7', { hash: 'b', time: 30 })], want, true, [{ to: 'buyer', amount: 50n, time: 20 }])).toMatchObject({ status: 'overpaid', later: 0n });
    const twice = [p(100n, 'order-7', { hash: 'a' }), p(100n, 'order-7', { hash: 'b' })];
    expect(judge(twice, want, true, [{ to: 'buyer', amount: 100n, time: 20 }])).toMatchObject({ status: 'paid', paid: true });
    const payout = [p(100n, 'order-7', { hash: 'a' }), p(1n, 'order-7', { hash: 'b', back: 101n })];
    expect(judge(payout, want, true).paid).not.toBe(true);
    expect(judge([p(100n, 'order-7', { time: 5 })], { ...want, clear: 9 }, false)).toMatchObject({ status: 'arrived', paid: null });
    expect(judge([p(100n, 'order-7', { time: 15 })], { ...want, clear: 9 }, false).paid).toBe(true);
  });
  it('keeps different orders apart', () => {
    expect(ask([p(60n, 'order-A'), p(40n, 'order-B')], true, { memo: '', from: 'buyer', recent: true })).toMatchObject({ status: 'names_an_order', paid: null });
    expect(ask([p(60n, 'A'), p(40n, 'A ')], true, { memo: '', from: 'buyer', recent: true })).toMatchObject({ status: 'names_an_order', paid: null });
    expect(judge([p(100n, 'order-\u2460')], { amount: 100n, memo: 'order-1', from: null }, true)).toMatchObject({ status: 'needs_a_look', paid: null });
  });
  it('does not let a hash skip the time or the memo of the invoice', () => {
    const v = { status: 'landed', amount: '10', time: '2026-12-28T10:00:00Z', answer: '' }, at = (t: string) => Date.parse(t) / 1000;
    expect(byHash({ to: 'shop', memo: '', amount: '10' }, v, at('2026-12-28T09:00:00Z'))).toMatchObject({ status: 'payment_found', paid: null }); // a later refund is another transaction
    expect(byHash({ to: 'shop', memo: '', amount: '10' }, v, at('2026-12-29T09:00:00Z'))).toMatchObject({ status: 'before_the_invoice', paid: null, received: null });
    expect(byHash({ to: 'shop', memo: 'order-7', amount: '10' }, v, null)).toMatchObject({ status: 'payment_found', paid: null });
    const early = at('2026-12-28T09:00:00Z');
    expect(byHash({ to: '', memo: '', amount: '10' }, v, early)).toMatchObject({ status: 'payment_found', paid: null }); // it can be the money of another shop
    expect(byHash({ to: 'shop', memo: '', amount: '10' }, { ...v, trace_complete: false }, early)).toMatchObject({ status: 'payment_found', paid: null });
    expect(byHash({ to: 'shop', memo: '', amount: '10' }, { ...v, status: 'failed' }, null)).toMatchObject({ status: 'failed', paid: null });
  });
  it('refuses a claim that contradicts itself', async () => {
    const q = { to: 'EQDYbN_cdYYanG0aQyMupCsSYoaTLU_fEqWhnWLpsGvNAfIL', amount: '10 USDT', token: 'TON', memo: 'a', from: '', since: '', tx_hash: '', chain: null };
    await expect(invoice(q)).rejects.toThrow('says USDT');
    await expect(invoice({ ...q, token: '', from: 'typo' })).rejects.toThrow('not a TON address');
  });
  it('sees a refund that the shop sent as a separate payment', () => {
    const back = (o: object) => refunded([p(100n, 'order-7', { time: 10 })], [{ to: 'buyer', amount: 100n, time: 20, ...o }]);
    expect(back({})).toBe(true);
    expect(back({ to: 'other' })).toBe(false);
    expect(back({ time: 5 })).toBe(false);
    expect(back({ amount: 20n })).toBe(true);
  });
  it('is honest about shop orders', async () => {
    const a = await invoice({ to: '', amount: '', token: '', memo: '', from: '', since: '', tx_hash: '', chain: null });
    expect(a).toMatchObject({ status: 'undetermined', paid: null });
  });
});
