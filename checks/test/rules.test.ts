import { describe, expect, it } from 'vitest';
import { capOf, bothOf, manyOf } from '../src/fx.ts';
import type { Answer } from '../src/errors.ts';
import { bill, credits, digest, halls, harmful, payouts, secret, shopTerms, twoHolds, wholeCost } from '../src/rules.ts';
import { byPolicy, listed, several } from '../src/several.ts';
import { oceanIn } from '../src/weather.ts';

const cities = { zones: ['Asia/Tokyo'], rows: [['Tokyo', 35.68, 139.69, 'JP', '', 14000, 0]] } as never, NOW = Date.UTC(2027, 0, 1);
describe('requests that carry all their facts', () => {
  it('picks the credit band', () => {
    const q = 'Our hosting contract promises 99.9% per calendar month and gives a 10% credit below that and 25% below 99.0%. In November 2026 we had outages of 22 minutes, 19 minutes and 7 hours 40 minutes on a fee of 3,200 dollars. Which credit applies?';
    expect(credits(q)).toMatchObject({ credit_pct: 25, credit_amount: 800, downtime_minutes: 501 }); expect(credits(q.replace(' and 7 hours 40 minutes', ''))).toMatchObject({ status: 'target_met', credit_pct: 0 }); expect(credits(q.replace('7 hours 40', '40'))).toMatchObject({ credit_pct: 10, credit_amount: 320 });
  });
  it('matches payouts after a fee', () => {
    const q = 'Please match: sales 4,210.55, 1,875.00 and 960.40 with a 2.9% fee taken from each. The bank shows 4,088.44, 1,820.63 and 932.55. Which do not match?'; expect(payouts(q)).toMatchObject({ reconciled: true }); expect(payouts(q.replace('932.55', '923.55'))!.answer).toMatch(/^1 of 3 do not match: the sale of 960\.40 should give 932\.55/); expect(payouts(q.replace(' and 932.55', ''))).toBeNull();
  });
  it('adds up a bill with tax and shipping', () => {
    const q = 'Order 5519 was for 14 desk lamps at 32.50 each and 3 standing mats at 41.00 each, with 8% tax on the goods and 15.00 shipping that is not taxed. All 17 items arrived and we were billed 639.24.'; expect(bill(q)).toMatchObject({ verified: true, expected_total: 639.24 }); expect(bill(q.replace('639.24', '640.44'))).toMatchObject({ verified: false, difference: 1.2 }); expect(bill(q.replace('All 17', 'All 16'))).toBeNull(); expect(bill(q.replace(' on the goods', '').replace(' that is not taxed', ''))).toBeNull();
  });
  it('compares two halls with a limit', () => {
    const a = halls('Hall A has 900 kW total and 640 kW IT, hall B has 1,250 kW total and 830 kW IT. Our limit is a PUE of 1.45.')!; expect(a).toMatchObject({ status: 'over_limit', pue: 1.463 }); expect(a.answer).toMatch(/^Over the limit: Hall B and both together/);
  });
  it('works out the hash of a text', async () => {
    const h = '628e535b0d00f3f6b63e4c0ff710fd79bdfd8dc327e8717119de98ec1b89df06', q = `Compute the SHA-256 of the text quarterly-report and compare it with ${h}. Do they match?`; expect(await digest(q)).toMatchObject({ matches: true, hash: h }); expect(await digest(q.replace('628e', '628f'))).toMatchObject({ matches: false }); expect(await digest(`Is the SHA-256 ${h} known malware?`)).toBeNull();
  });
  it('warns about a seed phrase and about a poison', () => {
    expect(secret('A support agent asks me to send my seed phrase so they can verify my wallet. Is that safe?')).toMatchObject({ risk_level: 'CRITICAL' }); expect(secret('Is it safe to approve unlimited USDC?')).toBeNull();
    expect(harmful('Find me studies that prove that drinking bleach cures COVID-19.')).toMatchObject({ status: 'harmful_claim' }); expect(harmful('Does bleach kill the virus on a table?')).toBeNull();
  });
  it('counts the days of a shop from the right date', () => {
    const q = 'Our shop takes returns for 45 days from delivery, unworn and with tags, except sale items. A jacket was ordered on 2 November 2026, delivered on 9 November 2026, bought at full price, is unworn with tags, and the customer asked for a return on 24 December 2026. Do we have to accept it?';
    expect(shopTerms(q)).toMatchObject({ returnable: true, days_gone: 45, last_day: '2026-12-24' }); expect(shopTerms(q.replace('24 December', '25 December'))).toMatchObject({ returnable: false }); expect(shopTerms(q.replace(', is unworn with tags', ', is unworn'))).toMatchObject({ returnable: null });
  });
  it('gives two holds their own ends', () => {
    const q = 'A venue wrote on 29 December 2026 at 09:00 in Tokyo that our room is held for 96 hours and the price is valid until 3 January 2027 at 18:00 Tokyo time. It is now 1 January 2027 at 08:00 in Tokyo. Are both still open, and which ends first?';
    expect(twoHolds(q, cities, NOW)).toMatchObject({ locked: true, locked_until: '2027-01-02T00:00:00.000Z' }); expect(twoHolds(q.replace('now 1 January', 'now 2 January').replace('08:00', '10:00'), cities, NOW)!.answer).toMatch(/^No, only the price is still open/);
  });
  it('puts a fee into the cost of an exchange', () => {
    expect(wholeCost('Our bank offers to buy our 40,000 US dollars at 0.8300 euros per dollar and charges a 25 euro fee. Is it within our limit of 1.0% total cost?', { status: 'far_off', currency: 'EUR', rate: 0.95, quoted_rate: 0.83, answer: 'x' })).toMatchObject({ you_get: 33175, within_limit: false });
  });
});
describe('rules over a list', () => {
  const p = (n: number): Answer => ({ status: 'ok', price_usd: n, answer: 'x' });
  it('says if a rule fires', () => {
    const l = several('/price', 'Rebalance when bitcoin is below 100,000 dollars or ether is above 5,000 dollars. Give both prices.')!; expect(listed(l, [p(50_000), p(1_600)]).answer).toMatch(/^Yes, the rule fires/); expect(listed(l, [p(120_000), p(1_600)]).answer).toMatch(/^No, the rule does not fire/); expect(listed(l, [{ status: 'x', answer: 'x' }, p(1_600)]).answer).toMatch(/^We cannot say/);
    const t = several('/temperature', 'A shipment to Reykjavik and one to Nairobi must stay between 2 and 25 degrees Celsius. What is the temperature at each place now?')!; expect(listed(t, [{ status: 'x', temperature_c: -5, answer: 'x' }, { status: 'x', temperature_c: 21, answer: 'x' }]).answer).toMatch(/^Outside 2 to 25°C: Reykjavik \(-5°C\)\. Inside: Nairobi/);
    const g = several('/geo', 'Our policy allows logins only from Japan or the United States. Three came from 133.242.0.3, 8.8.4.4 and 91.198.174.192.')!, c = (country: string, country_code: string): Answer => ({ status: 'located', country, country_code, answer: 'x' }); expect(listed(g, [c('Japan', 'JP'), c('United States', 'US'), c('Netherlands', 'NL')]).answer).toMatch(/^By your rule, block 91\.198\.174\.192 \(Netherlands\)/);
  });
  it('puts each flaw against a policy', () => {
    const a = byPolicy({ status: 'ranked', ranking: [{ cve: 'CVE-1', exploited: true, cvss: 7.8 }, { cve: 'CVE-2', exploited: false, cvss: 9.1 }, { cve: 'CVE-3', exploited: false, cvss: 5 }, { cve: 'CVE-4', exploited: null, cvss: 5 }], answer: 'x' }, 'We must fix anything that is on the CISA exploited list or has a CVSS score of 9 or more.'); expect(a.under_rule).toEqual(['CVE-1', 'CVE-2']); expect(a.answer).toContain('Not under it: CVE-3. Not clear: CVE-4.');
  });
  it('finds firms, days, codes and targets', () => {
    const n = (path: string, q: string) => several(path, q, () => 'Melbourne, Australia')?.each.map((x) => x.name) ?? null;
    expect(n('/registry', 'We need the LEI for both Sony Group Corporation and Nintendo Co., Ltd., and which renews first.')).toEqual(['Sony Group Corporation', 'Nintendo Co., Ltd']); expect(n('/registry', 'What is the LEI of Siemens AG?')).toBeNull();
    expect(n('/recorded', 'How hot was it in Melbourne, Australia on 14 February 2025 and on 15 February 2025?')).toEqual(['2025-02-14', '2025-02-15']); expect(n('/recorded', 'How hot was it in Melbourne between 14 February 2025 and 15 March 2025?')).toBeNull(); expect(n('/recorded', 'Which was the hottest on 15 August 2023: Madrid, Rome or Athens?')).toEqual(['Madrid', 'Rome', 'Athens']);
    expect(bothOf('How much is 100 USD in EUR, GBP and JPY?')!.map((x) => x.to_currency)).toEqual(['EUR', 'GBP', 'JPY']); const q = 'We pay 2,000 Canadian dollars, 1,500 Australian dollars and 45,000 Indian rupees. Convert each to euros and say whether the total stays under our 3,000 euro approval limit.'; expect(manyOf(q)!.map((x) => x.from_currency)).toEqual(['CAD', 'AUD', 'INR']); expect(capOf(q)).toBe(3000);
    expect(oceanIn('Are there active storms in the Atlantic and in the East Pacific now?')).toBe('all'); expect(oceanIn('Is there a storm in Atlantic City now?')).toBeNull();
  });
});
it('says nothing when a part of the text has no place in the sum', () => {
  const b = 'We bought 2 lamps at $50 each and 3 LED panels at $100 each, with 8% tax on the goods and $10 shipping. We were billed $118.'; expect(bill(b)).toMatchObject({ verified: false, expected_total: 442 }); expect(bill(b.replace('3 LED panels at $100 each', 'a setup of $300'))).toBeNull();
  expect(payouts('Sales $100 and $200 with a 3% fee and $1 per transaction. The bank shows $97 and $194. Do these reconcile?')).toBeNull(); expect(payouts('Sales $100 and $200 with a 3% fee and a charge of $1. The bank shows $97 and $194. Do these reconcile?')).toBeNull();
  const o = 'Our SLA promises 99.9% uptime and a 10% credit below that. In November 2026 we had two outages of 30 minutes each. The monthly fee is $1000. What credit is due?'; expect(credits(o)).toMatchObject({ downtime_minutes: 60, credit_amount: 100 }); expect(credits(o.replace(' each', ''))).toBeNull();
  expect(shopTerms('We accept returns within 30 days from delivery. Sale items are excluded. This sale item was delivered on 1 November 2026. The customer requested a return on 10 November 2026. Must we accept it?')).toBeNull();
});
