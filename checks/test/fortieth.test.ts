import { expect, it } from 'vitest';
import { twoRecords, stepsKept, twoCards } from '../src/changes.ts';
import { partOutage } from '../src/figures.ts';
import { numberIn } from '../src/index.ts';
import { twoLimits } from '../src/limits.ts';
import { eachOnly } from '../src/ports.ts';
import { returnTerms } from '../src/terms.ts';

it('keeps the last letters of an IBAN whose check digits fit', () => {
  expect(numberIn('A business in Qatar supplied QA58 DOHB 0000 1234 5678 90AB CDEF G as its IBAN.')).toBe('QA58 DOHB 0000 1234 5678 90AB CDEF G'); expect(numberIn('Is DE89 3704 0044 0532 0130 00 OK?')).toBe('DE89 3704 0044 0532 0130 00');
});
it('reads "only" for the whole list of ports', () => { expect(eachOnly('The hub may receive measurements over UDP 5683 and UDP 5684 only. Its register shows 5683/udp open.')).toContain('Policy: only 5683/udp, 5684/udp'); });
it('pays one of two cards', () => {
  const q = 'My US credit card has a $5,000 limit and a $1,000 reported balance. A second card has a $3,000 limit and a $1,400 balance. If I pay $600 toward the second card, how many percentage points will my combined utilization decrease?';
  expect(twoCards(q)).toMatchObject({ utilization_before_pct: 30, utilization_pct: 22.5, change_points: -7.5 }); expect(twoCards(q.replace('$600', '$1,600'))).toBeNull(); for (const x of ['My first card has a $5,000 limit and a $1,000 balance. My second card has a $3,000 limit and a $1,400 balance. If I pay $600 toward the second card and pay off the first card in full, what is my utilization?', 'My second card has a $3,000 limit and a $1,400 balance. My first card has a $5,000 limit and a $1,000 balance. If I pay $600 toward the second card, what is my utilization?']) expect(twoCards(x), x).toBeNull(); expect(twoCards(q.replace('If I', 'A third card has a $100 balance. If I'))).toBeNull();
});
it('keeps a share of each step', () => {
  const q = "I paid GBP 180 for an unused canal boat transfer. The cancellation terms say, 'Retain 15% of the first GBP 100 and 25% of the amount above GBP 100. Refund the remainder.' How much will the operator retain and return?";
  expect(stepsKept(q)).toMatchObject({ kept: 35, amount_back: 145 }); expect(stepsKept(q.replace('paid GBP 180', 'paid GBP 80'))).toMatchObject({ kept: 12, amount_back: 68 }); expect(stepsKept(q.replace('above GBP 100', 'above GBP 120'))).toBeNull(); expect(stepsKept(q.replace("'Retain", "'Per ticket, retain"))).toBeNull();
});
it('follows a redirect only when nothing matched before it', () => {
  const q = "Our complete SPF record is 'v=spf1 ip4:192.0.2.19 redirect=example.net'. The destination publishes 'v=spf1 ip4:198.51.100.61 -all'. How should receivers evaluate connections from 192.0.2.19, 198.51.100.61 and 203.0.113.5?";
  expect(twoRecords(q)!.results).toEqual([{ ip: '192.0.2.19', spf_result: 'pass', dns_lookups: 0 }, { ip: '198.51.100.61', spf_result: 'pass', dns_lookups: 1 }, { ip: '203.0.113.5', spf_result: 'fail', dns_lookups: 1 }]); expect(twoRecords(q.replace('ip4:198.51.100.61 -all', 'mx -all'))).toBeNull(); expect(twoRecords(q.replace('ip4:192.0.2.19 redirect', 'ip4:192.0.2.256 redirect'))).toBeNull();
});
it('reads a member without a fee, a check that was never done, and a shutdown', () => {
  const r = 'Westfield Kitchen accepts unused kettles within 14 calendar days after delivery, excluding delivery day. Refunds incur a 10% restocking fee unless the customer is a registered member. My unused $130 kettle arrived on 18 December 2026. As a registered member, what refund qualifies on 1 January 2027?', now = Date.parse('2027-01-01T10:00:00Z');
  expect(returnTerms(r, now)!.answer).toContain('Refund: $130.00'); expect(returnTerms(r.replace('As a registered member, what', 'What'), now)?.answer ?? '').not.toContain('Refund: $130.00');
  expect(twoLimits('An animal shelter verifies adopters using minimum scores of 0.86 for liveness and 0.91 for facial matching. The applicant scored 0.92 and 0.94 respectively. Image quality passed and spoof screening was clear, but the compulsory identity-document comparison was never performed. Can adoption clearance be automated?')).toMatchObject({ verdict: 'fail', liveness_score: 0.92 });
  expect(partOutage('A remote laboratory booking platform guarantees 99.975% availability over 80000 eligible minutes. Its only incidents were a nine-minute shutdown and separate periods of degraded access lasting 16 and 24 minutes, each weighted at 25%. Which accounting methods satisfy the guarantee?')).toMatchObject({ weighted_minutes: 19, full_minutes: 49 });
});
it('does not pass a check that is open, and reads "no comparison failed" as no failure', () => {
  const q = 'We require minimum scores of 0.90 for liveness and 0.85 for face matching. The applicant scored 0.95 and 0.92. ';
  expect(twoLimits(`${q}The required ID check was never attempted. Can we approve automatically?`)?.verdict ?? 'review').not.toBe('pass'); expect(twoLimits(`${q}No required comparison failed. Do the scores pass?`)?.verdict ?? 'review').not.toBe('fail');
});
