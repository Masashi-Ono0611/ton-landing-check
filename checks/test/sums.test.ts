import { describe, expect, it } from 'vitest';
import { billed, strays, workHold, yearly, landing, lockEnd, multibuy, scoreMoved, transit, allowed, arrived, cardUse, oneCard, circular, morePct, noSuchDay, partPaid, twoVersions, uptimeOf, changeFee, monthly, tipped, twoBooks, hourLock, paidFor, savings, coolingOff, floorOf, outages, overhead, publicOrNot, statement, twoSellers, variance, voyage, workdays } from '../src/sums.ts';
import { after, settle } from '../src/asks.ts';
import { plan } from '../src/claims.ts';

const NOW = Date.parse('2027-01-01T00:00:00Z');
describe('sums that the question holds in full', () => {
  it('adds the lines and holds the bill by the limit of the buyer', () => {
    const t = (n: string) => `PO is 240 m of cable at 1.35 EUR per metre plus 16 connectors at 4.90 EUR each. The supplier billed ${n} EUR before VAT and we allow 1% variance. Pay or hold?`;
    expect(variance(t('408.00'))).toMatchObject({ verified: false, expected_total: 402.4, difference: 5.6 }); expect(variance(t('404.00'))?.verified).toBe(true);
    expect(variance(t('404.00').replace('before', 'with'))).toBeNull(); expect(variance(`${t('404.00')} Freight is 20 EUR.`)).toBeNull();
  });
  it('gives nothing when a unit, a currency, a date or a clock does not fit', () => {
    const v = (x: string, b: string) => variance(`PO: ${x}. Supplier billed ${b}. We allow 1% variance. Pay or hold?`);
    expect(v('2 kg of silver at 1 EUR per gram', '2 EUR')).toBeNull(); expect(v('10 widgets at 5 EUR each', '50 USD')).toBeNull(); expect(v('10 boxes of pens at 5 EUR each', '50 EUR')).toBeNull(); expect(v('10 widgets at 5 EUR each', '50 EUR')?.verified).toBe(true); expect(v('10 kg of rice at 5 EUR per kilo', '50 EUR')?.verified).toBe(true);
    expect(statement('Opening balance $100, deposits $50 on June 10, debits $20, closing balance $140. Does it reconcile?')).toBeNull();
    expect(outages('Our monthly SLA is 99.95% uptime. In December 2026 we were down for 15 minutes and spent 10 minutes investigating after recovery. Did we breach it?')).toBeNull();
    expect(voyage('A ship leaves Tokyo at 09:00 UTC+9 on 10 January 2027 and sails 240 nautical miles at 10 knots. When does it arrive?', NOW)).toBeNull(); expect(voyage('A ship leaves Tokyo at 09:00 on 10 January 2027 and sails 240 nautical miles at 10 knots. When does it arrive?', NOW)).toBeNull();
  });
  it('ties a statement out, or says by how much not', () => {
    const t = 'opening balance 12,480.50 GBP, deposits 3,200.00 and 745.25, debits 1,999.99, 86.40 and a 12.00 fee. statement closing says 14,337.36. does it tie out?';
    expect(statement(t)).toMatchObject({ reconciled: false, expected_closing: 14327.36, difference: 10 }); expect(statement(t.replace('14,337.36', '14,327.36'))?.reconciled).toBe(true);
    expect(statement(`${t} One cheque of 10.00 is outstanding.`)).toBeNull();
  });
  it('sets the outages of a month against the target', () => {
    const t = 'Our SLA is 99.95% uptime per calendar month. In December 2026 we logged 14 minutes down on the 3rd and 11 minutes on the 19th. Is it breached?';
    expect(outages(t)).toMatchObject({ compliant: false, allowed_minutes: 22.32, over_by_minutes: 2.68 }); expect(outages(t.replace('11 minutes', '5 minutes'))?.compliant).toBe(true); expect(outages(`${t} The second was planned maintenance.`)).toBeNull();
  });
  it('counts the UK right to cancel', () => {
    const t = (d: string) => `UK customer received an online-ordered kettle on 21 December 2026. They email on ${d} January 2027 to cancel under the 14 day cooling-off right. In time?`;
    expect(coolingOff(t('5'), NOW)?.status).toBe('outside_window'); expect(coolingOff(t('4'), NOW)?.status).toBe('inside_window'); expect(coolingOff(t('5').replace('kettle', 'personalised mug'), NOW)).toBeNull(); expect(coolingOff(t('5').replace('UK', 'US'), NOW)).toBeNull();
  });
  it('gives the arrival of a voyage and the last working day', () => {
    const t = 'A ship leaves Shanghai at 00:00 UTC on 10 January 2027 and sails 10,500 nautical miles to Rotterdam at 16 knots. When does it arrive, and is that before 5 February 2027?';
    expect(voyage(t, NOW)).toMatchObject({ in_time: false, arrival: '2027-02-06T08:15:00.000Z' }); expect(voyage(t.replace('5 February', '7 February'), NOW)?.in_time).toBe(true); expect(voyage(t.replace('16 knots', '16 knots with two port calls of 1 day'), NOW)).toBeNull();
    expect(workdays('Order placed Friday 8 January 2027, ships within 3 business days. When will it ship at the latest?', NOW)?.latest).toBe('2027-01-13');
  });
  it('gives the energy of the overhead', () => {
    expect(overhead('Our data hall draws 1.8 MW in total with 1.2 MW of IT load. What is the PUE and how many kWh of non-IT overhead is that over 30 days?')).toMatchObject({ pue: 1.5, overhead_kwh: 432000 });
  });
  it('knows which addresses are public', () => {
    expect((publicOrNot('are 100.72.14.9 and 172.32.0.1 public ip addresses?')?.results as { public: boolean }[]).map((x) => x.public)).toEqual([false, true]); expect(publicOrNot('is 172.31.0.1 a private address?')?.answer).toContain('not public'); expect(publicOrNot('Is 8.8.8.8 safe and public?')).toBeNull();
  });
  it('splits a limit from an amount, and reads two sellers', () => {
    expect(floorOf('how many korean won do i get for 850 euros at the ecb rate? is it at least 1.4 million')).toMatchObject({ n: 1.4e6, low: false }); expect(floorOf('Is it more than 5?')).toBeNull();
    expect(twoSellers('An airport kiosk sells me 500 euros at 1.27 US dollars each with no fee. My bank charges the mid rate plus 3% and a 5 dollar fee. Which is cheaper?')).toEqual({ n: 500, price: 1.27, pct: 3, fee: 5 });
  });
  it('gives no reading of the air for another day', () => {
    expect(settle('/air', 'What was the PM2.5 level in Paris on 3 March 2028?', NOW)?.status).toBe('not_covered'); expect(settle('/air', 'What is the PM2.5 level in Paris now?', NOW)).toBeNull();
  });
  it('takes the warmest hour for "stay below"', () => {
    const a = { max: 40, min: 18, mm: 0, chance: null, sky: null, wind: 5, gust: null }; expect(plan('will it stay below 30 degrees C?', a, 'AU')).toMatch(/^No, it does not stay below 30/); expect(plan('will it fall below 30 degrees C?', a, 'AU')).toMatch(/^Yes/);
  });
  it('counts hours for a lock and for a change fee', () => {
    const t = (h: string) => `A 72 hour price lock started Thursday 31 December 2026 at 15:00 UTC. Will it still cover a payment on Sunday 3 January 2027 at ${h} UTC?`;
    expect(hourLock(t('16:00'), NOW)?.locked).toBe(false); expect(hourLock(t('14:30'), NOW)?.locked).toBe(true); expect(hourLock(t('14:30').replace('15:00 UTC', '15:00 EST'), NOW)).toBeNull();
    const c = (h: string) => `The fare rule says a change costs 30 USD more than 24 hours before departure, 75 USD within 24 hours, and no changes after departure. My flight is 3 January 2027 at 09:00 and I change it on 2 January at ${h}, same time zone. What is the fee?`;
    expect(changeFee(c('14:00'), NOW)?.change_fee).toBe(75); expect(changeFee(c('08:00'), NOW)?.change_fee).toBe(30); expect(changeFee(c('09:00'), NOW)).toBeNull();
  });
  it('pays for what arrived, and for what was billed', () => {
    const t = 'We ordered 120 mugs at 3.75 and 40 lids at 0.90. Only 112 mugs and all the lids arrived, but the invoice is 486.00. What should we pay?';
    expect(arrived(t)).toMatchObject({ amount_due: 456, overbilled: 30 }); expect(arrived(t.replace('all the lids', 'some lids'))).toBeNull(); expect(arrived(t.replace('112', '130'))).toBeNull();
    const p = 'Invoice 88 lists 7 chairs at 49.90 and a 35.00 delivery fee, plus 19% VAT on everything. We paid 457.30 EUR. Too much or too little?';
    expect(paidFor(p)).toMatchObject({ expected_total: 457.32, difference: -0.02 }); expect(paidFor(p.replace('on everything', 'on the chairs'))).toBeNull(); expect(paidFor(p.replace('We paid', 'After a discount we paid'))).toBeNull();
  });
  it('counts a cash box and the money that a lower PUE saves', () => {
    expect(statement('petty cash started at 500.00, we spent 42.30, 118.75, 9.99 and 230.00 and topped up 100.00. the box now has 189.96. short or over, and by how much?')?.answer).toMatch(/^Short by 9\.00/);
    expect(savings('Our PUE is 1.6 with an IT load of 500 kW. What is the total facility power, and how much money a year would we save at 0.12 dollars per kWh if we got the PUE down to 1.3?')).toMatchObject({ total_kw: 800, saved_per_year: 157680 });
  });
  it('puts the direct answer in front', () => {
    const a = (x: object) => ({ status: 'ok', source: '', as_of: '', answer: 'Finding.', ...x }) as never, say = (p: string, q: string, x: object) => String((after(p, q, a(x)) as { answer: string }).answer);
    expect(say('/sensor', 'is it below 10 C?', { value: 8.4, unit: '°C', live: true })).toMatch(/^Yes/); expect(say('/sensor', 'is it below 40 F?', { value: 8.4, unit: '°C', live: true })).toMatch(/^No/);
    expect(say('/power', 'is it negative?', { price_per_mwh: 15, currency: 'EUR' })).toMatch(/^No/); expect(say('/cve', 'Is CVE-2021-44228 worse than 9?', { cvss_score: 10 })).toMatch(/^Yes/); expect(say('/macro', 'is it above 200 million?', { value: 237527782 })).toMatch(/^Yes/);
    expect(say('/credit', 'does it count as good? 668', { answer: '668 on the FICO Score lies in the range "fair".' })).toMatch(/not "good"/); expect(say('/headlines', 'bitcoin news from the last 24 hours', { headlines: ['a'], dates: ['2020-01-01'] })).toMatch(/^We found none/);
  });
  it('gives nothing when a word changes what a number means', () => {
    expect(arrived('We ordered 100 mugs at $10. All but 5 mugs arrived. The invoice is $1000. What should we pay?')).toBeNull();
    expect(paidFor('We bought 10 chairs at $120 each including 20% VAT on everything. We paid $1200. Did we pay the right amount?')).toBeNull();
    expect(hourLock('A 1.5 hour price lock started 2 January 2027 at 12:00 UTC. Does it cover 2 January 2027 at 14:00 UTC?', NOW)?.locked).toBe(false);
    expect(outages('Our SLA is 99.9% in a 30-day month. We had 30 minutes of downtime out of the allowed 43.2 minutes. Did we meet it?')).toBeNull();
    expect(changeFee('A change costs 30 USD more than 24 hours before departure, 75 EUR within 24 hours. My flight is 3 January 2027 at 09:00 and I change it on 2 January 2027 at 14:00. What is the fee?', NOW)).toBeNull();
  });
  it('checks a monthly bill, a tip and two books', () => {
    expect(monthly('We bought 15 licences at 24 USD per month for 6 months. Invoice 2,160 USD. Correct?')).toMatchObject({ verified: true, expected_total: 2160 }); expect(monthly('We bought 15 licences at 24 USD per month for 2 years. Invoice 2,160 USD. Correct?')).toBeNull();
    expect(tipped('Bill: 2 pizzas 14.50 each, 1 salad 8.00, 10% tip. Total 40.70. Correct?')?.verified).toBe(true); expect(tipped('Bill: 2 pizzas 14.50, 10% tip. Total 40.70. Correct?')).toBeNull();
    expect(twoBooks('Bank says 8,410.20. Books say 8,532.70. Outstanding cheque 122.50. Do they agree?')?.reconciled).toBe(false); expect(twoBooks('Bank says 8,532.70. Books say 8,410.20. Outstanding cheque 122.50. Do they agree?')?.reconciled).toBe(true);
  });
  it('says how much downtime a target allows', () => {
    expect(allowed('Our SLA is 99.9% per month. How many minutes of downtime does that allow in a 31-day month?')?.allowed_minutes).toBe(44.64); expect(allowed('How much downtime a year does 99.99% uptime allow?')?.allowed_minutes).toBe(52.56);
    expect(allowed('How much downtime does 99.9% allow a month after the 20 minutes that we already used?')).toBeNull();
    expect(uptimeOf('is github down rn? also we lost 90 minutes in a 30 day month, what uptime % is that and is it under 99.9?')).toMatchObject({ uptime_pct: 99.7917, meets_limit: true });
  });
  it('sets one balance against all limits', () => {
    const q = "I owe 2,700 across two cards with limits of 4,000 and 5,000. What's my utilisation and is it under 30%?";
    expect(cardUse(q)).toMatchObject({ utilization_pct: 30, meets_limit: false }); expect(cardUse(q.replace('two', 'three'))).toBeNull(); expect(cardUse(q.replace('30%?', '30% after I pay 500?'))).toBeNull();
  });
  it('counts money that goes out and back, and leaves a ring alone', () => {
    expect(circular('In one token Alice sends 1000 to Bob, Bob sends 1000 back to Alice, and Carol sends 500 to Dan. What share of the 2500 volume is circular, and is it over 75%?')).toMatchObject({ circular_pct: 80, meets_limit: true });
    expect(circular('Alice sends 100 to Bob, Bob sends 100 to Carol, Carol sends 100 to Alice. What share is circular?')).toBeNull();
  });
  it('adds part payments, and never across two currencies', () => {
    expect(partPaid('We billed 1,250 USDT. The customer paid 400 and then 849.50. Is the invoice settled, and if not how much is missing?')).toMatchObject({ settled: false, missing: 0.5 });
    expect(partPaid('Our invoice is 1,000 EUR and the customer paid 1,000 USDT. Is it fully settled?')?.status).toBe('different_currency'); expect(partPaid('We billed 1,250 USD. The customer paid 1,250. Is it settled if a 2% fee applies?')).toBeNull();
    expect(morePct('I was quoted 1,200 for the roof but billed 1,450. How much percent more is that?')?.difference_percent).toBe(20.83);
  });
  it('lists the changes between two texts, and knows the calendar', () => {
    expect(twoVersions('Our contract says "Payment is due within 30 days of the invoice date." The client sent back "Payment is due within 90 days of receipt of the invoice." What exactly changed?')?.answer).toMatch(/"30" became "90"/);
    expect(noSuchDay('on 30 February 2027')).toMatch(/28 days/); expect(noSuchDay('on 29 February 2028')).toBeNull(); expect(noSuchDay('on 31 March 2027')).toBeNull();
  });
  it('gives nothing for parts of a coin, two currencies or two tokens', () => {
    expect(partPaid('We billed 0.014 BTC. The customer paid 0.010 BTC. Is it settled?')).toBeNull(); expect(partPaid('We billed $1000. The customer paid $500 and then £500. Is it settled?')).toBeNull();
    expect(partPaid('We billed 300 and they paid 100, 100 and 100. Settled?')?.settled).toBe(true);
    expect(circular('Alice sends 100 USDC to Bob. Bob sends 100 ETH to Alice. What share is circular?')).toBeNull(); expect(circular('Alice sends 0.001 BTC to Bob. Bob sends 0.001 BTC to Alice. What share is circular?')).toBeNull();
    expect(oneCard('I use 1,200 of a 5,000 limit. Is that under 30%?')).toMatchObject({ utilization_pct: 24, meets_limit: true });
  });
  it('counts a flight across time zones', () => {
    const now = Date.UTC(2027, 0, 1), q = 'Air cargo leaves Tokyo Narita at 22:00 JST on 5 January 2027 and flies 14 hours to Chicago. What is the local landing time, and is it before 21:00 on 5 January?';
    expect(landing(q, now)).toMatchObject({ arrival_local: '2027-01-05T21:00', in_time: false }); expect(landing(q.replace('before 21:00', 'before 21:30'), now)?.in_time).toBe(true);
    expect(landing('Flight leaves London at 18:00 on 12 July 2027 and flies 13 hours to Singapore. When does it land, local time?', now)?.arrival_local).toBe('2027-07-13T14:00');
    expect(landing(q.replace('flies 14 hours', 'flies 14 hours with a stopover'), now)).toBeNull();
  });
  it('knows an offer, a moved score, a span of days and the end of a lock', () => {
    expect(multibuy('If I buy 4 for 3 at 9.99 each, how much?')?.computed_total).toBe(29.97); expect(multibuy('Shampoo is 3 for 2 at 6.50 each and I take 7 bottles. What do I pay?')?.computed_total).toBe(32.5); expect(multibuy('3 for 2 at 6.50 each plus 4.00 shipping, how much?')).toBeNull();
    expect(scoreMoved('My score went from 640 to 700. Is that good now?')).toMatchObject({ band_before: 'fair', band_after: 'good' }); expect(scoreMoved('My VantageScore went from 640 to 700. Good?')).toBeNull();
    const now = Date.UTC(2026, 11, 31, 12); expect(transit('A parcel left on Monday 28 December 2026 with 3 to 5 business days. When is it here?', now)).toMatchObject({ earliest: '2026-12-31', latest: '2027-01-04' });
    expect(lockEnd('My 60 day price lock started on 1 November 2026. When does it end?', now)).toMatchObject({ locked_until: '2026-12-31', locked: true });
  });
  it('leaves a deadline and a clock with PM alone', () => {
    const now = Date.UTC(2027, 0, 1); expect(transit('Shipping takes 3 to 5 calendar days. When should I ship to arrive by 15 March 2027?', now)).toBeNull(); expect(landing('Flight leaves London at 6:00 PM on 12 July 2027 and flies 13 hours to Singapore. When does it land, local time?', now)).toBeNull();
    expect(landing('Flight leaves Tokyo at 22:00 JST on 5 January 2027 and flies 14 hours to Chicago. Will it arrive before 18:00?', now)).toMatchObject({ in_time: false, risk_level: 'high' });
  });
  it('checks an invoice with a discount from a sum on', () => {
    const q = 'We ordered 250 units at 4.40 with 5% off orders over 1,000, plus 60.00 freight. The invoice says 1,160.00. Is that right?';
    expect(billed(q)).toMatchObject({ expected_total: 1105, difference: 55, verified: false }); expect(billed(q.replace('1,160.00', '1,105.00'))?.verified).toBe(true); expect(billed(q.replace('over 1,000', 'over 1,100'))?.expected_total).toBe(1160); expect(billed(q.replace('freight', 'freight and 20% VAT'))).toBeNull(); expect(billed('We ordered 10 shirts at $20 and 2 hats at $50 with 20% off hats only. The invoice says $240. Is that right?')).toBeNull();
  });
  it('finds what two lists do not share', () => {
    const q = "Bank statement shows 450.00, 129.99, 450.00 and 75.25. Our books show 450.00, 129.99 and 75.52. What doesn't reconcile?";
    expect(strays(q)).toMatchObject({ reconciled: false, difference: 449.73, only_in_bank: [450, 75.25], only_in_books: [75.52] }); expect(strays('Bank shows 10.00 and 20.00. Our books show 20.00 and 10.00. Ok?')?.reconciled).toBe(true); expect(strays(q.replace('75.52.', '75.52, minus 3 fees.'))).toBeNull();
  });
  it('counts a hold in business days', () => {
    const now = Date.UTC(2027, 0, 1), q = 'A supplier holds our price for 10 business days counted from the day after Monday 21 December 2026, with 25 December and 1 January off. What is the last day, and is it still held today?';
    expect(workHold(q, now)).toMatchObject({ locked: true, locked_until: '2027-01-06' }); expect(workHold('Quote valid for 5 business days from Monday 14 December 2026. Still good?', now)).toMatchObject({ locked: false, locked_until: '2026-12-21' }); expect(workHold('Our quote is valid for 5 business days starting on 11 January 2027. Is it still valid today?', now)).toBeNull(); expect(workHold('Our 45 day lock started on 1 December 2026. When does it end?', now)).toBeNull();
  });
  it('takes the PUE from the energy of a year', () => {
    const q = 'Our site drew 8,760 MWh over the whole of 2026 and the average IT load was 700 kW. What was the PUE, and is it under 1.5?'; expect(yearly(q)).toMatchObject({ pue: 1.429, power_kw: 1000, meets_limit: true }); expect(yearly(q.replace('the whole of 2026', 'one quarter of 2026'))).toBeNull(); expect(yearly(q.replace('average ', ''))).toBeNull();
  });
});
