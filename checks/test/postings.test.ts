import { expect, it } from 'vitest';
import { opposite } from '../src/compare.ts';
import { postings } from '../src/postings.ts';

it('works out each bill with its steps and compares it with the ledger', () => {
  const q = 'A coffee roaster purchased beans under invoice CR81 for $720 and CR82 for $480. Each carries a 5% handling charge followed by 10% tax on the resulting subtotal. Our USD ledger shows $831.60 and $550.80 respectively. Which postings agree?';
  expect(postings(q)!.rows).toEqual([{ id: 'CR81', expected: 831.6, ledger: 831.6, difference: 0 }, { id: 'CR82', expected: 554.4, ledger: 550.8, difference: -3.6 }]);
  const r = 'An advertising agency billed us USD 840 for campaign AD71 and USD 560 for AD72. A 5% rebate applies only to AD71. Our ledger shows AD71 at USD 800 and AD72 at USD 558. Can we close both accounts with zero tolerance?';
  expect(postings(r)).toMatchObject({ reconciled: false, discrepancy: 0 }); expect(postings(r)!.answer).toContain('the differences cancel each other');
  const o = 'An orchard purchased supplies under invoice IR91 for €1,350 and IR92 for €650. Both receive an 8% discount before 15% VAT. The ledger records gross amounts of €1,428.30 and €687.70 respectively. Can we approve these entries together?'; expect(postings(o)).toMatchObject({ reconciled: true });
  for (const x of [q.replace('followed by 10% tax', 'after 10% tax'), q.replace('respectively', 'in some order'), q.replace('Each carries', 'If paid late, each carries'), q.replace('$550.80', '€550.80'), q.replace('Each carries', 'A $3 stamp is on each. Each carries'), r.replace('only to AD71', 'only to AD99'), 'A1 for $100 and A2 for $200. Our ledger shows -$100 and $200 respectively. Do they reconcile?', 'A1 for $100 and A2 for $200. Our ledger shows A2 and A1 as $100 and $200 respectively. Do they reconcile?', 'A1 for $110 and A2 for $220. Both prices include 10% VAT. Our ledger shows $110 and $220 respectively. Do they reconcile?', 'A1 for $100 with a 10% discount and A2 for $200 at full price. Our ledger shows $90 and $180 respectively. Do they reconcile?']) expect(postings(x), x).toBeNull();
});
it('says when one pair of words turns the meaning around', () => {
  expect(opposite('Scan the barcode before sealing the carton', 'Scan the barcode after sealing the carton')).toMatch(/^They do not mean the same/); expect(opposite('Dogs are welcome except on Sundays', 'Dogs are welcome only on Sundays')).toMatch(/leaves out just the case/);
  expect(opposite('The battery lasts up to eight hours', 'The battery lasts at least eight hours')).toMatch(/upper limit/); expect(opposite('Children under twelve enter free', 'Children twelve and under enter free')).toMatch(/leaves out twelve itself/);
  expect(opposite('Shorten the sleeves by three centimetres', 'Shorten the sleeves to three centimetres')).toMatch(/size of the change/);
  expect(opposite('The fountain is north of the statue', 'The statue is south of the fountain')).toMatch(/^They say the same/); expect(opposite('The fountain is north of the statue', 'The statue is north of the fountain')).toMatch(/^They say the opposite/);
  expect(opposite('The door may be open', 'The door may be closed')).toBeNull(); expect(opposite('The shop opens at nine', 'The shop opens at ten')).toBeNull(); expect(opposite('Wash before use and dry', 'Dry after use and wash')).toBeNull();
});
it('reads a tax for one bill only', () => {
  expect(postings('A musical instrument repairer billed us £375 for invoice MR17 and £625 for MR18 before VAT. Only MR18 attracts 20% VAT. Our ledger shows gross amounts of £450 and £675 respectively. Can the accounts be reconciled without adjustments?')!.rows).toEqual([{ id: 'MR17', expected: 375, ledger: 450, difference: 75 }, { id: 'MR18', expected: 750, ledger: 675, difference: -75 }]);
});
