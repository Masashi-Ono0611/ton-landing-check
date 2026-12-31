import { describe, expect, it } from 'vitest';
import { coolingOff, floorOf, outages, overhead, publicOrNot, statement, twoSellers, variance, voyage, workdays } from '../src/sums.ts';
import { settle } from '../src/asks.ts';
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
});
