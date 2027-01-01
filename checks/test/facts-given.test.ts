import { expect, it } from 'vitest';
import { companyIn } from '../src/asked.ts';
import { jobCounts, twoRates, usedThenShare, withAllowance } from '../src/changes.ts';
import { partsOff } from '../src/facility.ts';
import { partOutage } from '../src/figures.ts';
import { twoLimits } from '../src/limits.ts';
import { townAndLand } from '../src/place.ts';
import { returnTerms } from '../src/terms.ts';

it('holds a person while a demanded check has no result', () => {
  const q = 'A professional association requires liveness of at least 0.90 and facial similarity of at least 0.85 for accreditation. Scores reached 0.94 and 0.91, but the mandatory capture integrity assessment returned no result. Is automatic accreditation justified?';
  expect(twoLimits(q)!.answer).toMatch(/^No, not automatically: the mandatory capture integrity assessment gave no result/);
  expect(twoLimits(q.replace('assessment returned no result', 'attestation is unavailable'))).toBeNull(); expect(twoLimits(q.replace(', but the mandatory capture integrity assessment returned no result', ''))).toMatchObject({ verdict: 'pass' });
});
it('counts several incidents of one length', () => {
  const q = 'A maritime navigation portal guarantees 99.9% availability during 250 consecutive hours. It experienced seven minutes of complete failure and two separate ten-minute interruptions counted at 40% severity. With no exclusions, does either accounting method establish compliance?';
  expect(partOutage(q)).toMatchObject({ weighted_minutes: 15, full_minutes: 27, status: 'depends_on_the_rule' });
  expect(partOutage('A parking payment service guarantees 99.9% uptime across 20,000 eligible minutes. Its only incidents were eight minutes completely offline and two separate degraded periods of 15 and 25 minutes, weighted at 30% each. Does it comply under weighted and full-duration accounting?')).toMatchObject({ weighted_minutes: 20, full_minutes: 48 });
});
it('adds a fee and a part of the price', () => {
  const q = 'Orchid Sporting Goods refunds unused rackets within 14 calendar days after delivery, excluding delivery day. Returns require a $9 processing fee plus 5% of the purchase price. My unused $160 racket arrived 18 December 2026. What is refundable on 1 January 2027?';
  expect(returnTerms(q, Date.parse('2027-01-01T10:00:00Z'))).toMatchObject({ refund_amount: 143, return_fee: 17 });
  expect(returnTerms('Crescent Music Supplies accepts unused guitars within 21 calendar days after delivery, excluding delivery day. Refunds are reduced by 8% of the purchase price plus $12 for return shipping. My unused $450 guitar arrived on 11 December 2026. How much can I recover on 1 January 2027?', Date.parse('2027-01-01T10:00:00Z'))).toMatchObject({ refund_amount: 402, return_fee: 48 });
  expect(returnTerms('We accept returns within 30 days. The store refunds 80% of the price plus $5 for return shipping. I bought my unused $100 pen 5 days ago. How much do I get back?')?.refund_amount ?? null).not.toBe(15);
});
it('takes off each day that was used and then a share', () => {
  const q = "I paid USD 280 for a four-day sightseeing trolley pass and used one day. The refund clause says, 'Deduct USD 85 for each day used, then refund 80% of the remaining balance.' How much money should I receive?";
  expect(usedThenShare(q)).toMatchObject({ amount_back: 156 }); expect(usedThenShare(q.replace('used one day', 'used two days'))).toMatchObject({ amount_back: 88 });
  for (const x of [q.replace('used one day', 'used part of it'), 'Paid USD 500 and used one day in June and two days in July. Deduct USD 100 per day used, then refund 80% of the remaining balance.', q.replace('Deduct USD 85', 'Deduct EUR 85'), q.replace('How much', 'I also paid USD 20 for a map. How much')]) expect(usedThenShare(x), x).toBeNull();
});
it('counts an allowance as income', () => {
  const q = 'My US salary is $90,000 annually, and I receive an additional guaranteed $6,000 annual allowance that my lender accepts as income. With monthly debt payments totaling $2,800, what is my debt-to-income ratio including that allowance?';
  expect(withAllowance(q)).toMatchObject({ dti_pct: 35, dti_without_allowance_pct: 37.33 }); for (const x of [q.replace('accepts', 'does not accept'), q.replace('accepts', 'might accept'), q.replace('$6,000 annual', '$6,000 monthly'), 'My income is $96,000 annually, including an additional guaranteed $6,000 annual allowance. Monthly debt payments total $2,800. What is my debt-to-income ratio?']) expect(withAllowance(x), x).toBeNull();
});
it('checks two rates and two quantities', () => {
  const q = 'Our private order for carpet fitting specifies GBP 18 per square metre plus GBP 12 per staircase step. The installer completed 42 square metres and 14 steps, billing GBP 960 without tax. What amount is justified?';
  expect(twoRates(q)).toMatchObject({ expected_total: 924, difference: 36 }); for (const x of [q.replace('14 steps', '14 doors'), q.replace('42 square metres', '42 linear metres'), q.replace('without tax', 'with a 5% discount'), q.replace('billing GBP', 'billing EUR')]) expect(twoRates(x), x).toBeNull();
});
it('reads the counts of a run', () => {
  const q = 'Our public GitHub Actions robotics simulation workflow finished with seven successful jobs, two skipped hardware tests and one failed navigation simulation. No jobs are outstanding. What result should our build monitor display, and what counts support that decision?';
  expect(jobCounts(q)).toMatchObject({ status: 'failed', jobs: 10 }); for (const x of [q.replace('No jobs are outstanding', 'Two jobs are running'), q.replace('one failed navigation simulation', 'one failed navigation simulation that is allowed to fail'), 'CI run: 7 successful jobs, 0 failed. No jobs are skipped. Deployment is still pending. Did it pass?']) expect(jobCounts(x), x).toBeNull();
});
it('sees parts that do not give the total', () => {
  const q = 'A data centre draws 2,750 kW overall. Its IT equipment consumes 2,200 kW, refrigeration consumes 420 kW and all remaining infrastructure consumes 160 kW.';
  expect(partsOff(q, 2750, 2200, 'kW')).toContain('30 kW more'); expect(partsOff(q.replace('160', '130'), 2750, 2200, 'kW')).toBeNull(); expect(partsOff(`${q.replace('160', '130')} Another hall draws 3,000 kW.`, 2750, 2200, 'kW')).toBeNull(); expect(partsOff(q.replace('all remaining infrastructure', 'lighting'), 2750, 2200, 'kW')).toBeNull();
});
it('reads a town and a company in a sentence', () => {
  expect(townAndLand('I am planning a walk around the historic centre of Florence, Italy. What is the current outdoor temperature in Celsius?')).toBe('Florence, Italy');
  expect(companyIn('Our database needs a reliable identifier for Deutsche Lufthansa Aktiengesellschaft, incorporated in Germany. Which LEI does GLEIF assign?')).toEqual({ name: 'Deutsche Lufthansa Aktiengesellschaft', where: 'Germany' });
});
