import { expect, test } from 'vitest';
import { discountedOrder, monthlyShares } from '../src/changes.ts';
import { unheld } from '../src/policies.ts';

test('a month is a part of the invoice', () => {
  const q = "A language school received software invoices SF21 for €960 and SF22 for €540. Both cover twelve months, with expenses recognised equally each month. Our monthly expense ledger shows SF21 at €75 and SF22 at €50. Does the monthly allocation reconcile?"; expect(monthlyShares(q)).toMatchObject({ status: 'mismatch' }); expect(monthlyShares(q)!.answer).toContain('the errors cancel each other'); expect(monthlyShares(q.replace('€75', '€80').replace('€50', '€45'))).toMatchObject({ status: 'matched' }); expect(monthlyShares(q.replace('recognised equally each month', 'paid at once'))).toBeNull();
});
test('a discount on the goods, and a fixed fee', () => {
  const q = "A private order for firewood specifies USD 95 per cubic metre, with a 10% discount on the entire wood purchase and a fixed USD 25 stacking fee. We received eight cubic metres and were billed USD 785 without tax. What correction is due?"; expect(discountedOrder(q)).toMatchObject({ amount_due: 709, difference: 76 }); expect(discountedOrder(q.replace('785', '709'))).toMatchObject({ status: 'matched' }); expect(discountedOrder(q.replace('10% discount on the entire wood purchase', '10% discount above five cubic metres'))).toBeNull();
});
test('a letter is no parcel', () => {
  const mine = [{ carrier: 'Australia Post', service: 'Parcel Post' }]; expect(unheld('using Australia Post Regular letters.', mine)).toMatchObject({ service: 'Regular letters' }); expect(unheld('with Australia Post Parcel Post.', mine)).toBeNull();
});
test('terms that these sums do not read', () => {
  for (const x of ['$100 per box, 10% discount on the entire purchase and a fixed $20 delivery fee. We ordered 10 boxes but only one box arrived. We were billed $920. What do we owe?', '$100 per pallet, 10% discount on the entire purchase and a fixed $20 handling fee per pallet. We received 5 pallets and were billed $550. Correct?', '$100 per box, 10% discount on the entire order including the flat $50 delivery fee. We received 5 boxes and were billed $495. Correct?']) expect(discountedOrder(x), x).toBeNull();
  for (const x of ['Invoices A1 for $1200 and B2 for $600. Both cover twelve months, recognized evenly each month. Our ledger shows year-to-date totals through June of A1 at $600 and B2 at $300. Both started in January. Is that right?', 'Invoices A1 for $100 and B2 for $200. Both cover three months, recognized evenly each month with rounding differences in the final month. Our ledger shows A1 at $33.34 and B2 at $66.66 for the final month. Correct?']) expect(monthlyShares(x), x).toBeNull();
});
