import { expect, it } from 'vitest';
import { billWithDiscount, stake } from '../src/records.js';

it('takes a discount off one item only', () => {
  const q = 'A carpet installer billed me $240 for materials and $160 for labour. A 15% discount applied only to materials, followed by $29.12 tax. My card shows a settled debit of $405.12. How much should the installer reimburse me?';
  expect(billWithDiscount(q)).toMatchObject({ amount_due: 393.12, amount_paid: 405.12, difference: 12 }); expect(billWithDiscount(q.replace('to materials', 'to labour'))).toMatchObject({ amount_due: 405.12, difference: 0 });
  for (const x of [q.replace('to materials', 'to delivery'), q.replace('$29.12 tax', '€29.12 tax'), q.replace('How much', 'A refund of $5 is pending. How much'), q.replace('settled debit', 'pending debit'), q.replace('How much', 'The debit was subsequently reversed. How much'), q.replace('My card', 'The discount was later revoked. My card')]) expect(billWithDiscount(x), x).toBeNull();
});
it('gives the part of one owner', () => {
  const q = "At Bitcoin block 845000, a mining partnership operated 900 TH/s and distributed gross rewards in proportion to ownership. What daily BTC income would a partner holding a 35% stake expect, including average transaction fees from blocks 844857 through 845000?";
  expect(stake(q, '900 TH/s', 0.00070307)!.more).toEqual({ stake_pct: 35, stake_btc_per_day: 0.00024607 });
  for (const x of [q.replace('in proportion to ownership', 'by seniority'), q.replace('expect,', 'expect after a 2% pool fee,'), q.replace('gross', 'net'), q.replace('distributed gross', 'distributed half its gross'), 'Our 100 TH/s mine distributes rewards in proportion to ownership. My partner holds a 35% stake and I own the remainder. How much BTC do I receive daily?']) expect(stake(x, '900 TH/s', 0.0007), x).toBeNull();
});
