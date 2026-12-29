import { Address, beginCell, type Transaction } from '@ton/core';
import { describe, expect, it } from 'vitest';
import { classify, jettonVerdict, nativeVerdict, overall, type Hop, type Node } from '../src/landing';
import { compare, normalHash, payAgain } from '../src/verify';

const desc = (d: object) => ({ description: { type: 'generic', ...d } }) as unknown as Transaction;
const skipped = { type: 'skipped', reason: 'no-state' };
const vm = (success: boolean, exitCode: number) => ({ type: 'vm', success, exitCode });

describe('classify', () => {
  it('counts coins as arrived when the contract failed but did not bounce', () => {
    expect(nativeVerdict(n('r', 'failed', null), n('a', 'accepted', null)).verdict).toBe('landed');
  });
  it('reads a skipped compute phase as accepted, unless it bounced', () => {
    expect(classify(desc({ computePhase: skipped })).outcome).toBe('accepted');
    expect(classify(desc({ computePhase: skipped, bouncePhase: { type: 'ok' } })).outcome).toBe('returned');
  });
  it('separates a returned message from a failed one that kept the coins', () => {
    expect(classify(desc({ computePhase: vm(false, 9), bouncePhase: { type: 'ok' } })).outcome).toBe('returned');
    expect(classify(desc({ computePhase: vm(false, 9) })).outcome).toBe('failed');
    expect(classify(desc({ computePhase: vm(true, 0), actionPhase: { success: false } })).outcome).toBe('failed');
    expect(classify(desc({ computePhase: vm(true, 0), actionPhase: { success: true } })).outcome).toBe('accepted');
  });
});

const SENDER = 'sender-token-wallet';
const credit = (amount: bigint) => ({ body: beginCell().storeUint(0x178d4519, 32).storeUint(0, 64).storeCoins(amount).endCell() });
const n = (account: string, outcome: Hop['outcome'], inMessage: object | null, children: Node[] = [], missing = { pending: 0, limited: 0 }): Node =>
  ({ tx: { inMessage } as unknown as Transaction, hop: { account, outcome, compute: 'exit code 0' } as Hop, children, missing });

it('sees coins that a contract sends back in an ordinary message', () => {
  const coins = (c: bigint) => ({ info: { type: 'internal', value: { coins: c } } });
  const paid = (back: bigint) => nativeVerdict(n('shop', 'accepted', coins(1000n), [n('buyer', 'accepted', coins(back))]), n('buyer', 'accepted', null));
  expect(paid(990n)).toMatchObject({ verdict: 'returned', returned: '0.00000099' });
  expect(paid(100n).returned).toBe('0.0000001');
  expect(paid(5000n)).toMatchObject({ verdict: 'landed' }); // a prize
  expect(paid(5000n).returned).toBe('0.000005'); // shown, so that a caller does not take it as clean
  expect(nativeVerdict(n('shop', 'accepted', coins(1000n), [n('buyer', 'failed', coins(990n))]), n('buyer', 'accepted', null)).verdict).toBe('returned'); // the wallet failed, but it holds the coins
  const bounce = { values: () => [{ info: { type: 'internal', bounced: true, dest: 'buyer', value: { coins: 980n } } }] };
  expect(nativeVerdict({ ...n('shop', 'returned', coins(1000n)), tx: { inMessage: coins(1000n), outMessages: bounce } as unknown as Transaction }, n('buyer', 'accepted', null))).toMatchObject({ verdict: 'returned', returning: '0.00000098' });
  expect(paid(100n).verdict).toBe('landed'); // change, not a refund
  const cut = n('shop', 'accepted', coins(1000n), [], { pending: 0, limited: 1 });
  const out = (c: bigint) => ({ values: () => [{ info: { type: 'internal', bounced: false, dest: 'buyer', value: { coins: c } } }] });
  const seen = (c: bigint) => nativeVerdict({ ...cut, tx: { ...cut.tx, outMessages: out(c) } as unknown as Transaction }, n('buyer', 'accepted', null));
  expect(seen(990n).verdict).toBe('returned'); // the refund message exists, its delivery was not followed
  expect(seen(10n).reason).toContain('cannot be ruled out');
  expect(seen(10n)).toMatchObject({ verdict: 'landed', returning: '0.00000001' });
  // The buyer gets 500 back, spends 490 elsewhere and gets 480 of that back. Only the first 500 came from the shop.
  const loop = n('buyer', 'accepted', coins(500n), [n('other', 'accepted', coins(490n), [n('buyer', 'accepted', coins(480n))])]);
  expect(nativeVerdict(n('shop', 'accepted', coins(1000n), [loop]), n('buyer', 'accepted', null))).toMatchObject({ verdict: 'landed', returned: '0.0000005' });
  const rejected = n('buyer', 'returned', { info: { type: 'internal', createdLt: 7n, value: { coins: 990n } } });
  const sent = { values: () => [{ info: { type: 'internal', bounced: false, createdLt: 7n, dest: 'buyer', value: { coins: 990n } } }] };
  const bounced = { ...cut, children: [rejected], tx: { ...cut.tx, outMessages: sent } as unknown as Transaction };
  expect(nativeVerdict(bounced, n('buyer', 'accepted', null)).verdict).toBe('landed'); // the refund itself bounced
});

describe('jettonVerdict', () => {
  const root = n('owner', 'accepted', null);
  it('adds up tokens that come back in parts', () => {
    const t = (...back: bigint[]) => jettonVerdict(n(SENDER, 'accepted', null, [n('r', 'accepted', credit(100n), [n('shop', 'accepted', null, back.map((b) => n(SENDER, 'accepted', credit(b))))])]), root, 'r');
    expect(t(50n, 50n)).toMatchObject({ verdict: 'returned', back: 100n });
    expect(t(50n)).toMatchObject({ verdict: 'landed', back: 50n });
    expect(t(150n)).toMatchObject({ verdict: 'landed', back: 150n });
    expect(t().back).toBeUndefined();
  });
  it('needs the credit at the far wallet, not just success at the near one', () => {
    expect(jettonVerdict(n(SENDER, 'accepted', null, [n('r', 'accepted', credit(5n))]), root, 'r').verdict).toBe('landed');
    expect(jettonVerdict(n(SENDER, 'accepted', null, [n('r', 'returned', credit(5n))]), root, 'r').verdict).toBe('returned');
    expect(jettonVerdict(n(SENDER, 'accepted', null, [], { pending: 1, limited: 0 }), root, 'r').verdict).toBe('pending');
    expect(jettonVerdict(n(SENDER, 'accepted', null, [], { pending: 0, limited: 1 }), root, 'r').verdict).toBe('undetermined');
    expect(jettonVerdict(n(SENDER, 'returned', null), root, 'r').verdict).toBe('failed');
  });
  it('rejects a credit to somebody else, and one that never ran', () => {
    expect(jettonVerdict(n(SENDER, 'accepted', null, [n('mallory', 'accepted', credit(5n))]), root, 'r').verdict).toBe('failed');
    const idle = n('r', 'accepted', credit(5n));
    idle.hop.compute = 'skipped (no-state)';
    expect(jettonVerdict(n(SENDER, 'accepted', null, [idle]), root, 'r').verdict).toBe('failed');
    expect(jettonVerdict(n(SENDER, 'accepted', null, [n('r', 'accepted', credit(1n))]), root, 'r').credited).toBe(1n);
  });
  it('picks the credit to the right wallet, and does not call a missing credit pending', () => {
    const two = [n('mallory', 'accepted', credit(1n)), n('r', 'accepted', credit(5n))];
    expect(jettonVerdict(n(SENDER, 'accepted', null, two), root, 'r')).toMatchObject({ verdict: 'landed', credited: 5n });
    expect(jettonVerdict(n(SENDER, 'accepted', null), root, 'r').verdict).toBe('undetermined');
    expect(jettonVerdict(n(SENDER, 'accepted', null, [two[0]], { pending: 0, limited: 1 }), root, 'r').verdict).toBe('undetermined');
  });
  it('sees a refund of the full amount, and ignores a different amount', () => {
    const withBack = (a: bigint) => n(SENDER, 'accepted', null, [n('r', 'accepted', credit(5n), [n('router', 'accepted', null, [n(SENDER, 'accepted', credit(a))])])]);
    expect(jettonVerdict(withBack(5n), root, 'r').verdict).toBe('returned');
    expect(jettonVerdict(withBack(4n), root, 'r').verdict).toBe('landed');
  });
});

it('never turns an incomplete search into a failure', () => {
  expect(nativeVerdict(undefined, n('a', 'accepted', null, [], { pending: 0, limited: 1 })).verdict).toBe('undetermined');
});

it('sums up a batch', () => {
  const ok = { outcome: 'accepted' as const };
  expect(overall(['landed', 'returned'], ok)).toBe('partly_landed');
  expect(overall(['landed', 'undetermined'], ok)).toBe('undetermined');
  expect(overall([], { outcome: 'failed' })).toBe('failed');
});

it('reads hashes in hex and base64', () => {
  const h = '4ed9c5c75f5f17b697d2132953164125c8345cedc0c9f985a2bd08926d92bc65';
  expect(normalHash(`0x${h}`)).toBe(h);
  expect(normalHash(Buffer.from(h, 'hex').toString('base64'))).toBe(h);
  expect(() => normalHash('nope')).toThrow();
  expect(() => normalHash(`a${h}`)).toThrow(); // 65 digits must not become another transaction
});

it('reports what differs from the claim', () => {
  const A = 'EQCxE6mUtQJKFnGfaROTKOt1lZbDiiX1kCixRv7Nw2Id_sDs';
  const OTHER = 'EQCGScrZe1xbyWqWDvdI6mzP-GAcAWFv6ZXuaJOuSqemxku4';
  const t = { from: A, to: A, amount: '5', asset: 'USD₮', asset_address: A, verdict: 'landed' as const, reason: '' };
  const same = (a: string, b: string) => Address.parse(a).equals(Address.parse(b));
  const w = (c: Parameters<typeof compare>[0], x: Parameters<typeof compare>[1][number] = t) => compare(c, [x], same, 'ton')!.w;
  expect(w({ to: A, amount: '5.0', token: 'USDT' })).toEqual([]);
  expect(w({ amount: '6', token: 'jUSDT' })).toHaveLength(2);
  expect(w({ amount: '5.000000000000000001' })).toHaveLength(1); // equal as floating-point numbers
  expect(w({ from: OTHER })).toHaveLength(1);
  expect(w({ token: 'TON' }, { ...t, asset: 'TON' })).toHaveLength(1); // a token named after the native coin
  expect(compare({ amount: '5' }, [t, { ...t, verdict: 'returned' }], same, 'ton')!.mixed).toBe('partly_landed');
  expect(compare({ amount: '5' }, [{ ...t, verdict: 'failed' }, { ...t, verdict: 'returned' }], same, 'ton')!.mixed).toBe('undetermined');
  expect(w({ token: 'USDT' }, { ...t, asset_address: OTHER })).toHaveLength(1); // a fake that calls itself USDT
});

it('allows a second payment only when the first one is known to have failed', () => {
  expect(['landed', 'succeeded', 'returned', 'failed', 'pending', 'undetermined', 'mismatch', 'partly_landed', 'no_transfer'].map((v) => payAgain(v).pay_again))
    .toEqual(['no', 'ask_a_person', 'yes', 'yes', 'wait', 'ask_a_person', 'ask_a_person', 'ask_a_person', 'ask_a_person']);
});
