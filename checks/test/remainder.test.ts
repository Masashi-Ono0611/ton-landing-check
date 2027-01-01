import { expect, it } from 'vitest';
import { afterPayments, feeThenShare, spareAllowance } from '../src/changes.ts';
import { settle as whole } from '../src/asks.ts';
import { twoLimits as stated } from '../src/limits.ts';
import { fareTerms, returnTerms } from '../src/terms.ts';

it('refunds a share of what is left after the fee', () => {
  const q = "I paid USD 420 for an unused overnight sailing ticket. The cancellation terms say, 'Deduct a USD 30 processing fee and refund two thirds of the remaining balance. The other third is forfeited.' How much money will I recover?";
  expect(feeThenShare(q)).toMatchObject({ amount_back: 260, kept: 160 }); expect(fareTerms(q)).toBeNull();
  expect(feeThenShare(q.replace('two thirds', '50%').replace('The other third', 'The other half'))).toMatchObject({ amount_back: 195 });
  for (const x of [q.replace('USD 30', 'EUR 30'), q.replace('Deduct', 'Unless it is a holiday, deduct'), q.replace('How much', 'I also paid USD 50 for a cabin. How much')]) expect(feeThenShare(x), x).toBeNull();
  for (const x of ['I paid USD 420 for a ticket. The terms say deduct a USD 30 fee and refund half of the remaining balance only for medical cancellations. I cancelled for work. What do I get back?', 'I paid USD 300. Deduct a USD 30 fee and refund 0% of the remaining balance. Is my fare refundable?']) expect(whole('/fare', x), x).toBeNull();
});
it('works out the card after payments', () => {
  const q = 'My US credit card has a $4,000 limit and a $1,600 statement balance. If I make three payments of $200 each before the next balance is reported, with no other activity, what will my utilization become?';
  expect(afterPayments(q)).toMatchObject({ utilization_pct: 25, utilization_before_pct: 40, balance: 1000 });
  for (const x of [q.replace('with no other activity', 'and I spend $300 more'), q.replace('three payments of $200', 'nine payments of $200'), q.replace('My US credit card has', 'My two cards have')]) expect(afterPayments(x), x).toBeNull();
  expect(whole('/credit', 'I have a $4,000 limit and a $1,600 current balance after making three payments of $200 each. What is my current utilization?')?.utilization_pct ?? 40).toBe(40);
});
it('sees an approval that is far larger than the payment', () => {
  const q = 'A mobile wallet asks me to authorize an ERC-20 approval of 2,000 USDC for a fuel station that will immediately collect 65 USDC. The station can use the remaining allowance indefinitely. How risky is this authorization?';
  expect(spareAllowance(q)!.why).toContain('the other 1,935 USDC');
  for (const x of [q.replace('2,000 USDC', '65 USDC'), q.replace('65 USDC', '65 DAI'), 'I send 2,000 USDC to a shop and 65 USDC to a friend. How risky is this?', q.replace('The station can use the remaining allowance indefinitely', 'The rest is revoked at once'), 'I approved 65 USDC and have 2,000 USDC in my wallet. Is that risky?', 'I approved 65 USDC from my 2,000 USDC balance. Is this risky?', 'My Permit2 allowance is 2,000 USDC and expires tomorrow. The merchant will collect 65 USDC. How long can it spend the rest?']) expect(spareAllowance(x), x).toBeNull();
});
it('takes the minimum of a restocking fee', () => {
  const q = 'Pine Valley Stationers refunds unused fountain pens within 15 calendar days after delivery, excluding delivery day. Refunds incur a 12% restocking fee with a minimum charge of $18. My unused $100 pen arrived on 17 December 2026. How much can I recover on 1 January 2027?', now = Date.parse('2027-01-01T10:00:00Z');
  expect(returnTerms(q, now)).toMatchObject({ refund_amount: 82, restocking_fee: 18, returnable: true }); expect(returnTerms(q.replace('$100', '$300'), now)).toMatchObject({ refund_amount: 264, restocking_fee: 36 });
  expect(returnTerms(q.replace('$18', '$1,000').replace('$100', '$2,000'), now)).toMatchObject({ refund_amount: 1000, restocking_fee: 1000 });
  expect(returnTerms(q.replace('on 1 January', 'on 9 January'), now)?.refund_amount ?? null).toBeNull();
});
it('holds a person whose challenge expired', () => {
  const q = 'A language school requires liveness of at least 0.90, facial similarity of at least 0.86 and a successful randomized smile challenge. An applicant scored 0.95 and 0.89, with clear images and no spoof alerts, but the smile challenge expired. Can enrollment be automated?';
  expect(stated(q)!.answer).toMatch(/^No, not automatically: the randomized smile challenge expired, and your rule demands a successful one/);
  expect(stated(q.replace('the smile challenge expired', 'the voice challenge expired'))).toBeNull();
});
it('reads scores only in the order of the limits', () => {
  for (const x of ['Liveness must be at least 95% and face similarity at least 80%. For similarity and liveness I scored 98% and 85%. Do I pass?', 'We require liveness of at least 0.95 and face similarity of at least 0.80. My scores were 0.97 and 0.85, in the order similarity then liveness. Do I pass?', 'Liveness must be at least 95% and face similarity at least 80%. For similarity and liveness I scored 98% and 85% respectively. Do I pass?']) expect(stated(x), x).toBeNull();
});
