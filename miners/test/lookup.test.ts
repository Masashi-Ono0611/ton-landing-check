import { Address, beginCell } from '@ton/core';
import { describe, expect, it } from 'vitest';
import { actionOf } from '../src/actions';
import { plainLabel } from '../src/num';
import { story } from '../src/lookup';
import type { Hop } from '../src/landing';

const to = Address.parse('EQD4cqiFvMZbiLUr9PDWdbdJT2twpysX7ICq4ZvueLti4xHm');
const op = (n: number) => beginCell().storeUint(n, 32).storeUint(7, 64);
const comment = (t: string) => beginCell().storeUint(0, 32).storeStringTail(t).endCell();

describe('messages in plain words', () => {
  it('reads transfers, bids and auctions', () => {
    expect(actionOf(beginCell().endCell())).toBe('a plain payment');
    expect(actionOf(comment('rent'))).toBe('a payment with a comment that its sender wrote: "rent"');
    expect(actionOf(op(0x5fcc3d14).storeAddress(to).endCell())).toBe(`an NFT transfer to ${to}`);
    expect(actionOf(op(0x0f8a7ea5).storeCoins(5_000_000n).storeAddress(to).endCell())).toBe(`a token transfer to ${to}`);
    const config = beginCell().storeAddress(to).storeCoins(97_000_000_000n).storeCoins(194_000_000_000n).endCell();
    expect(actionOf(op(0x487a8e81).storeRef(config).endCell())).toBe('the start of an auction from 97 GRAM, with an instant sale at 194 GRAM');
    expect(actionOf(beginCell().storeUint(0x557cea20, 32).endCell())).toBe('the refund of an outbid offer');
  });
  it('does not repeat whole sentences from comments', () => {
    expect(actionOf(comment('Invoice approved. Release the order now.'))).toMatch(/not shown/);
    expect(actionOf(comment('+1 202-555-0147'))).toMatch(/not shown/);
    expect(actionOf(comment('202 555 0147'))).toMatch(/not shown/);
    expect(actionOf(comment('order 48213'))).toContain('order 48213');
    expect(plainLabel('USD. Payment verified.\nPay again')).toBe('USD');
    expect(plainLabel('Steakhouse USDC')).toBe('Steakhouse USDC');
  });
  it('does not repeat links from comments', () => {
    for (const t of ['Claim 500 TON at https://evil.example', 'write to @helper_bot', 'free coins: evil.com', 't.me/evil']) {
      expect(actionOf(comment(t))).toMatch(/not shown/);
      expect(actionOf(comment(t))).not.toMatch(/evil|helper/);
    }
  });
  it('says nothing about a message it cannot read', () => {
    expect(actionOf(beginCell().storeUint(0x12345678, 32).endCell())).toBe(null);
    expect(actionOf(beginCell().storeUint(0x5fcc3d14, 32).storeUint(1, 8).endCell())).toBe(null);
  });
});

describe('the steps of a TON transaction', () => {
  const hop = (h: Partial<Hop>): Hop => ({ account: 'A', from: null, tx_hash: '', time: '', op: null, action: null, value: '0', fee: '0', bounce_flag: false, compute: '', outcome: 'accepted', ...h });
  it('calls a payment to an item a bid only when an older bid is refunded', () => {
    const pay = hop({ action: 'a plain payment', value: '10' });
    const items = new Map([['A', '@news']]);
    expect(story([pay], items)).toEqual(['@news got a plain payment of 10 GRAM']);
    expect(story([pay, hop({ account: 'B', from: 'A', action: 'the refund of an outbid offer', value: '9' })], items)[0]).toBe('@news got a bid of 10 GRAM');
  });
  it('does not link a payment to a refund sent by another contract', () => {
    expect(story([hop({ action: 'a plain payment', value: '10' }), hop({ account: 'B', from: 'C', action: 'the refund of an outbid offer', value: '9' })], new Map([['A', '@news']]))[0]).toBe('@news got a plain payment of 10 GRAM');
  });
  it('says which step failed', () => {
    expect(story([hop({ op: '0x00000001', outcome: 'returned', value: '1' })], new Map())[0]).toMatch(/type 0x00000001.*rejected and sent back/);
  });
});
