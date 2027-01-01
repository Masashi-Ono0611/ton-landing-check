import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { settle } from '../src/asks.ts';
import { credited, refundClause } from '../src/clauses.ts';
import { carrier } from '../src/policies.ts';
import { twoLimits } from '../src/limits.ts';

describe('a refund by its own clause', () => {
  const back = (q: string) => refundClause(q)?.amount_back;
  it('does the sum of each usual form', () => {
    expect(back("I paid EUR 2,960 for an unused boat tour. The clause says, 'Refund 80% of the fare.' What refund is due?")).toBe(2368);
    expect(back("I paid USD 180 for an unused bus tour. The clause says, 'Refund 85% of the fare, rounded down to the nearest whole USD 10.' How much should be refunded?")).toBe(150);
    expect(back("My unused rickshaw tour cost INR 2,400. The policy states, 'Refund the fare after deducting INR 150 for every completed day since booking.' Exactly four days have elapsed. What refund is due?")).toBe(1800);
    expect(back('My ticket cost USD 1,000. The terms keep a cancellation charge of 20% of the fare plus a fixed fee of USD 5. How much do I get back?')).toBe(795);
    expect(back("Our gondola booking cost EUR 150 for five passengers. Two passengers cancel. The terms say, 'Divide the booking price equally among passengers and refund 80% of each cancelled passenger’s share. Remaining reservations are unaffected.' How much should we receive?")).toBe(48);
    expect(back('My fare was INR 1360. I cancelled in time. The rule is a flat cancellation fee of INR 40. What refund should arrive?')).toBe(1320);
  });
  it('is silent when something else is in the clause', () => {
    for (const q of ["I paid EUR 200 for a tour. The clause says, 'Refund 80% of the fare unless the boat is full.' What refund is due?", "I paid EUR 200 for a tour. The clause says, 'Refund 80% of the fare, at most EUR 100.' What refund is due?", "I paid EUR 200 for a tour and EUR 30 for lunch. The clause says, 'Refund 80% of the fare.' What refund is due?", "I paid EUR 200 for a tour. The clause says, 'Refund 80% of the fare less a fee of USD 5.' What refund is due?", "I paid EUR 200 for two tours. The clause says, 'Refund 80% of the fare.' What refund is due?", "I paid EUR 200 for a tour. The clause says, 'No refund.' What refund is due?", 'I paid $500. Refund 80% of the fare before departure. My flight has departed. How much will I get back?', 'I paid $500. The cancellation fee of $100 is waived. How much will I get back?', 'I paid $900 for a family booking. Refund 80% of the fare for the cancelled passenger only. One passenger cancelled. How much will I receive?']) expect(refundClause(q), q).toBeNull();
  });
  it('stays fast on long text', () => { for (const x of ['paid USD 5 '.repeat(400), 'refund 5% of the fare '.repeat(300), `Original by Ann Lee: '${'word '.repeat(600)}`]) { const t = performance.now(); refundClause(`${x}?`); credited(x); expect(performance.now() - t).toBeLessThan(300); } });
});
describe('a sentence beside its original', () => {
  const S = 'Each silver thread followed the winding course of an imaginary river.', q = (text: string) => `Is the borrowed wording acknowledged? Original by Fiona Marsh: '${S}' Tutorial: '${text}'`;
  it('looks at the quotation marks and at the name', () => {
    expect(credited(q(`Fiona Marsh writes, “${S}”`))).toMatchObject({ status: 'credited' });
    expect(credited(q(`Welcome to our page. ${S}`))).toMatchObject({ status: 'not_credited' });
    expect(credited(q(`As Fiona Marsh put it, ${S}`))).toMatchObject({ status: 'partly_credited', in_quotation_marks: false });
    expect(credited(q(`A writer said: “${S}”`))).toMatchObject({ status: 'partly_credited', maker_named: false });
    expect(credited(q('Fiona Marsh writes, “Each silver thread followed” the winding course of an imaginary river.'))!.answer).toMatch(/only 4 of the 11 words stand in quotation marks/);
    expect(credited(q(`James Marsh writes, “${S}”`))).toMatchObject({ status: 'partly_credited', maker_named: false }); expect(credited(q(`Fiona Marsh wrote, ‘${S}’ in her diary.`))).toMatchObject({ status: 'credited' });
    const two = (a: string, b: string) => credited(`Is this credited? Original by Hazel Wood: "${a}" Blog: "${b}"`), R = 'The river runs through the old town.';
    expect(two('Wood burns much faster in dry weather.', '“Wood burns much faster in dry weather.”')).toMatchObject({ maker_named: false });
    expect(two(R, `Hazel Wood called it ‘home’. ${R} The boys’ school is nearby.`)).toMatchObject({ in_quotation_marks: false });
    expect(two(R, `James McWood wrote, “${R}”`)).toMatchObject({ maker_named: false }); for (const x of ['HAZEL WOOD wrote', 'Quoting Wood']) expect(two(R, `${x}, “${R}”`), x).toMatchObject({ status: 'credited' });
    expect(settle('/overlap', q(`Fiona Marsh writes, “${S}”`))!.answer).toMatch(/^Yes, it is credited correctly/);
  });
  it('leaves a changed sentence to a reader', () => { expect(credited(q('Fiona Marsh says that silver threads followed a river.'))).toBeNull(); });
});
it('does not approve a person while a demanded check is open', () => {
  const q = (a: string, b: string, gate: string) => `A library requires liveness of at least 0.90 and facial similarity of at least 0.87. An applicant scored ${a} and ${b} respectively. Image quality passed and mandatory spoof screening ${gate}. Can the account be approved automatically?`;
  expect(twoLimits(q('0.96', '0.92', 'returned an inconclusive result'))!.answer).toMatch(/^No, not automatically: the mandatory spoof screening is inconclusive\./);
  expect(twoLimits(q('0.89', '0.92', 'is still pending'))!.answer).toMatch(/^No, not automatically: the mandatory spoof screening is pending, and the liveness misses its limit/);
  expect(twoLimits(q('0.90', '0.87', 'found nothing suspicious'))!.answer).toMatch(/^Yes, both limits are met/);
  expect(twoLimits(q('0.96', '0.92', 'is still pending').replace('mandatory', 'optional'))).toBeNull();
});
it('takes a named domestic service as the country of two towns', () => {
  const cities = JSON.parse(readFileSync(new URL('../yaml/cities.json', import.meta.url), 'utf8')), go = (service: string) => carrier({ carrier: service, area: 'San Diego to Sacramento', question: `Can ${service} take a box of 30 pounds, 20 by 10 by 10 inches, from San Diego to Sacramento?` }, cities);
  expect(go('USPS Ground Advantage')).toMatchObject({ status: 'served' });
});
it('reads an SPF record without quotation marks', () => {
  expect(settle('/mail', 'SPF record: v=spf1 ip4:203.0.113.0/25 -all. Is 203.0.113.57 an authorised sender?')!.answer).toMatch(/^SPF result for 203\.0\.113\.57: pass/);
  expect(settle('/mail', 'SPF record: v=spf1 ip4:203.0.113.0/25 -all. Is 203.0.113.157 an authorised sender?')!.answer).toMatch(/: fail/);
});
