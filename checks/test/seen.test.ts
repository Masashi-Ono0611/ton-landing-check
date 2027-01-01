import { describe, expect, it } from 'vitest';
import { span } from '../src/news.ts';
import { shared } from '../src/records.ts';
import { target } from '../src/packages.ts';
import { newLimit } from '../src/sums.ts';
import { basket } from '../src/basket.ts';
import { numbersIn, targetIn } from '../src/uptime.ts';
import { fareTerms, returnTerms } from '../src/terms.ts';
import { delivery } from '../src/policies.ts';
import { after } from '../src/asks.ts';

const at = Date.parse('2027-01-01T00:30:00Z'), day = (n: number) => new Date(n).toISOString().slice(0, 10);
describe('faults of the third set of unseen questions', () => {
  it('reads a range of days and a year that stands apart', () => {
    const a = span('A briefing dated 1 January 2027. Check 30 December through 1 January first', at, 3); expect([day(a.from), day(a.to)]).toEqual(['2026-12-30', '2027-01-01']);
    const b = span('the 2014 World Cup semifinal in Belo Horizonte on 8 July', at, 1); expect(day(b.from)).toBe('2014-07-08');
    const c = span('news between December 3 and December 5', at, 3); expect([day(c.from), day(c.to)]).toEqual(['2026-12-03', '2026-12-05']);
  });
  it('splits a passage at the end of a quotation', () => {
    const r = shared('The salt flats shimmered like a broken mirror. Pink flamingos traced narrow ribbons across the horizon.', 'Nora Bell writes, “The salt flats shimmered like a broken mirror.” Pink flamingos traced narrow ribbons across the horizon.');
    expect(r.map((x) => [x.words, x.in_quotes])).toEqual([[8, true], [8, false]]);
  });
  it('takes the name of a language as a package', () => { expect(target('An inventory includes TypeScript 5.4.5 from npm.')).toEqual({ home: 'npm', name: 'typescript', version: '5.4.5' }); });
  it('works out a new credit limit', () => {
    expect(newLimit('I owe $1,350 on a US credit card with a $4,500 limit. If the issuer raises my limit to $6,000, how much will my utilization fall?')?.change_points).toBe(-7.5);
    expect(newLimit('I owe $1,350 with a $4,500 limit and $200 on a second card. If the issuer raises my limit to $6,000, what is my utilization?')).toBeNull();
  });
  it('adds a line in words', () => { expect(basket('I ordered two desk lamps at $34.95 each and a $12.80 extension cord. Shipping was $7.50, tax was $6.12 and there was no discount. My card has a single posted debit of $96.32.')?.answer).toMatch(/96\.32, and the payment is the same/); });
  it('reads a duty to deliver as the target', () => {
    const q = 'A portal must deliver 99.8% availability over a 31-day cycle. The contract removes 120 minutes of planned maintenance from eligible time. An unrelated failure lasted 89 minutes.';
    expect(targetIn(q)).toBe('99.8'); expect(targetIn('Is a 99.99% SLA four nines?')).toBe('99.99'); expect(targetIn('We promise four nines')).toBe('99.99'); expect(numbersIn(q, q)?.status).toBe('met');
  });
  it('finds the service that the question names', () => { expect(delivery({ carrier: 'USPS', route: 'domestic', question: 'We ship through USPS First-Class Mail as standard letters. How long?' }, null, at).services).toEqual(['USPS First-Class Mail: 1 to 5 days']); });
  it('gives store credit for opened goods, and money for sealed ones', () => {
    const rule = 'The shop takes returns within 20 days after receipt. Sealed lenses qualify for a full refund, but opened lenses receive store credit only. I received a $350 lens on 12 December 2026 and ';
    const a = returnTerms(`${rule}opened it. What can I claim on 1 January 2027?`, at); expect(a?.refund_amount).toBeNull(); expect(a?.answer).toMatch(/\$350\.00 as store credit/);
    expect(returnTerms(`${rule}never opened it. What can I claim on 1 January 2027?`, at)?.answer).not.toMatch(/as store credit/); expect(returnTerms(`${rule}have not used it. It is still sealed. What can I claim on 1 January 2027?`, at)?.answer).not.toMatch(/as store credit/);
  });
  it('keeps its hands off where the words allow more than one reading', () => {
    expect(returnTerms('The shop takes returns within 20 days after receipt. Opened lenses receive store credit or a full refund. I received a $350 lens on 12 December 2026 and opened it. What can I claim on 1 January 2027?', at)?.answer).not.toMatch(/as store credit/);
    expect(newLimit('I owe $1000 on a card with a $5000 limit. If my balance increases to $2000, what is my utilization?')).toBeNull();
    expect(basket('I ordered two lamps at $50 each and a $10 promotional credit. My card was charged $90.')?.answer ?? '').not.toMatch(/110/);
    expect(basket('I ordered two lamps at $50 each and a $10 markdown. My card was charged $90.')?.answer ?? '').not.toMatch(/110/);
    const q = 'A portal must deliver 99.8% availability over a 31-day cycle. The contract does not exclude 120 minutes of planned maintenance from eligible time. An unrelated failure lasted 89 minutes. Did we meet the SLA?'; expect(numbersIn(q, q)).toBeNull();
  });
  it('does not read a refused credit, a trade-in or a second duty the wrong way', () => {
    expect(returnTerms('The shop takes returns within 20 days after receipt. Opened lenses do not qualify for store credit. I received a $350 lens on 12 December 2026 and opened it. What can I claim on 1 January 2027?', at)?.answer ?? '').not.toMatch(/as store credit/);
    expect(basket('I ordered two phones at $500 each and a $100 trade-in applied at checkout. My card was charged $900.')?.answer ?? '').not.toMatch(/1,?100/);
    const q = "A portal must deliver 99.8% availability over a 31-day cycle. The contract doesn't exclude 120 minutes of planned maintenance from eligible time. An unrelated failure lasted 89.1 minutes."; expect(numbersIn(q, q)).toBeNull();
    const r = 'Our 31-day SLA is 99.8%. 120 minutes of planned maintenance are not excluded from eligible time. We had 89.1 minutes of unplanned downtime and no other downtime. Did we meet it?'; expect(numbersIn(r, r)).toBeNull();
    expect(returnTerms('The shop takes returns within 20 days after receipt. Opened lenses receive store credit only if the receipt is missing. With a receipt you get a full refund. I received a $350 lens on 12 December 2026 and opened it. I have the receipt.', at)?.answer ?? '').not.toMatch(/as store credit/);
    expect(newLimit('I owe $1000 with a $5000 limit. If my limit doubles and my balance increases to $2000, what is my utilization?')).toBeNull();
    expect(basket('I ordered two lamps at $50 each and a $10 price break at checkout. My card was charged $90. Is that correct?')).toBeNull();
  });
  it('takes the maintenance out of the period when the contract says so', () => {
    const q = (n: string) => `A portal must deliver 99.8% availability over a 31-day cycle. The contract removes 120 minutes of planned maintenance from eligible time. An unrelated failure lasted ${n} minutes.`;
    expect(numbersIn(q('89.1'), q('89.1'))?.status).toBe('missed'); expect(numbersIn(q('89'), q('89'))).toMatchObject({ status: 'met', period_minutes: 44_520 });
  });
  it('shows the percentage that is under the minimum fee', () => { expect(fareTerms("My unused flight ticket cost AUD 320. The fare conditions say, 'Voluntary cancellation incurs a charge of 20% of the ticket price, subject to a minimum charge of AUD 75. The remaining balance is refunded.' What should I get back?", at)?.answer).toMatch(/245\.00 back.*20% of the price is AUD 64\.00/); });
  it('compares a reserve with the supply on one chain', () => {
    const a = { status: 'covered', answer: 'x', source: 's', as_of: 'n', reserves: '100', supply: '101', supply_by_chain: { Ethereum: '60', Base: '41' } };
    expect(after('/reserves', 'Compare the reserve with the Ethereum token supply. What is the difference?', a).answer).toMatch(/^Against the supply on Ethereum alone \(60\), the reserve of 100 is 40 more/);
    expect(after('/reserves', 'What is the difference between the reserve and the supply?', a).answer).not.toMatch(/alone/);
  });
});
