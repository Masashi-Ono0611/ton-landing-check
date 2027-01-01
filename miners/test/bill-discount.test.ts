import { expect, it } from 'vitest';
import { billWithDiscount, recoup, stake } from '../src/records.js';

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
it('gives the hours until a cost is earned', () => {
  const q = 'At Bitcoin block 895000, a mining facility dedicated 320 TH/s to recovering an equipment expense of 250,000 satoshis. Assuming unchanged network conditions, how many continuous operating hours would expected gross rewards require to reach that amount?';
  expect(recoup(q, '320 TH/s', 0.00016)!.more).toEqual({ hours_to_recover: 375, cost_sats: 250000 }); expect(recoup(q.replace('250,000 satoshis', '0.0025 BTC'), '320 TH/s', 0.00016)!.more).toMatchObject({ hours_to_recover: 375 });
  for (const x of [q.replace('Assuming', 'After a 2% pool fee and assuming'), q.replace('equipment expense', 'equipment expense of 100,000 satoshis and a shipping cost'), q.replace('how many continuous operating hours', 'how much income'), 'How many hours would 320 TH/s take to earn 1/4 BTC?', 'My 320 TH/s miner runs only on weekends. How many calendar days to recover 14,000 sats?', 'At 320 TH/s, how many hours to earn double my investment of 12,000 sats?', 'At 320 TH/s, how many hours to recover 12 500 sats?', 'My 320 TH/s miner runs 8 hours daily. How many days to recover 120,000 sats?', 'I have two 320 TH/s miners running together. How many hours to earn 120,000 sats?', 'My 320 TH/s miner needs to recover 120,000 sats. How much will it earn in 8 hours? How many hours are in a day?']) expect(recoup(x, '320 TH/s', 0.00016), x).toBeNull();
});
it('stays quick without a question mark', () => { const t = performance.now(); recoup(`earn 120,000 sats How many ${'hours '.repeat(50000)}`, '1 TH/s', 0.1); expect(performance.now() - t).toBeLessThan(1000); });
