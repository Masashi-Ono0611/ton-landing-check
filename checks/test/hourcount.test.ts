import { expect, it } from 'vitest';
import { plan } from '../src/claims.ts';
import { priceRise } from '../src/macro.ts';
import { combinedPue, splitRefund } from '../src/portions.ts';
import { rates } from '../src/rates.ts';
import { feedTimes } from '../src/reserves.ts';
import { hourCount } from '../src/weather.ts';
import { oldest } from '../src/yours.ts';

const H = 3_600_000, t0 = Date.parse('2027-01-03T07:00:00Z'), ahead = { max: 3.4, min: 0.1, mm: 0, chance: null, sky: null, wind: 5, gust: null };
it('"0°C or lower" is about the low, and not about the high', () => {
  expect(plan('Will temperatures reach 0°C or lower?', ahead, 'AT')).toMatch(/^No, it does not get to 0°C or lower: the low is 0.1°C/); expect(plan('Will temperatures reach 0°C or lower?', { ...ahead, min: -2 }, 'AT')).toMatch(/^Yes, it gets to 0°C or lower/); expect(plan('Will it reach 3°C?', ahead, 'AT')).toMatch(/^Yes, it gets to 3°C: the high/);
});
it('counts the hours, with both ends', () => {
  const p = [-1, 0, 0.1, 2, 3].map((t, i) => ({ at: t0 + i * H, t })), q = 'How many hourly forecasts from 8 am through 12 pm are at 0°C or lower?';
  expect(hourCount(q, p, t0, t0 + 4 * H, 'AT', 'Europe/Vienna')).toMatch(/^2 of the 5 hourly values from 08:00 to 12:00 local time are at or below 0°C \(08:00, 09:00\)/);
  expect(hourCount('How many hours are below 0°C?', p, t0, t0 + 4 * H, 'AT')).toMatch(/^1 of the 5 hourly values .* is below 0°C/); expect(hourCount('How many hours are above 32°F?', p, t0, t0 + 4 * H, 'US')).toMatch(/^3 of the 5/);
  expect(hourCount(q, [p[0]!, p[3]!], t0, t0 + 4 * H, 'AT')).toBe(''); expect(hourCount('Will it freeze?', p, t0, t0 + 4 * H, 'AT')).toBe('');
});
it('adds up the sites for a combined PUE', () => {
  const q = "Building A consumes 9,000 kWh overall and 7,500 kWh for IT. Building B consumes 3,000 kWh overall and 1,500 kWh for IT. Is the manager's combined PUE of 1.60 justified?";
  expect(combinedPue(q)).toMatchObject({ pue: 1.3333, stated_pue: 1.6, stated_pue_fits: false }); expect(combinedPue(q.replace('1.60', '1.33'))!.stated_pue_fits).toBe(true);
  expect([combinedPue(q.replace('combined ', '')), combinedPue(q.replace('1,500 kWh for IT', 'a little for IT')), combinedPue(q.replace('3,000 kWh', '3,000 kW')), combinedPue(`${q} The office uses 200 kWh.`), combinedPue(q.replace('PUE of 1.60 justified', 'PUE below 1.50'))]).toEqual([null, null, null, null, null]);
});
it('splits what is left after the charge', () => {
  const q = "I paid EUR 300 for a ride and am cancelling my unused reservation. The contract states, 'Retain 30% of the fare as a cancellation charge. Issue half the remaining balance as cash and half as travel credit.'";
  expect(splitRefund(q)).toMatchObject({ cancellation_charge: 90, remaining: 210, parts: [{ form: 'cash', amount: 105 }, { form: 'travel credit', amount: 105 }] });
  expect([splitRefund(q.replace('300', '300 and EUR 20 for lunch')), splitRefund(q.replace('a ride', 'two tickets')), splitRefund(q.replace('half as travel', 'a quarter as travel')), splitRefund(q.replace('a cancellation charge.', 'a cancellation charge, at least EUR 100.')), splitRefund(q.replace('EUR 300', '€199,90')), splitRefund(q.replace('for a ride', 'including a nonrefundable 100 EUR baggage charge'))]).toEqual([null, null, null, null, null, null]);
});
it('compares the times of the reserve feeds, and not the dates of the reports', async () => {
  const q = 'Among the Chainlink reserve feeds you monitor, which observation has the earliest update timestamp, and how much older is it than the newest?'; expect(oldest(q)).toBeNull();
  let n = 0; const a = (await feedTimes(q, async () => 1_798_000_000 + n++ * 3661))!; expect(a.gap_seconds).toBe((n - 1) * 3661); expect(a.asset).toBe((a.feeds as { asset: string }[])[0]!.asset); expect(await feedTimes('Is WBTC backed?')).toBeNull();
});
it('reads "how much, as a percentage", and CORRA by its own name', async () => {
  expect(priceRise('How much did the annual average consumer price index increase in 2022 compared with 2021, expressed as a percentage?')).toBe('2022'); expect(priceRise('How much did the annual average consumer price index increase in 2022 compared with 2021?')).toBeNull();
  const read = async () => ({ 'AVG.INTWO': { pct: 2.87, date: '2026-12-30' }, V39079: { pct: 2.75, date: '2026-12-30' } }), now = Date.parse('2027-01-01T06:00:00Z'), ask = (rate: string) => rates({ rate, question: '' }, read, now);
  expect(await ask('Canadian Overnight Repo Rate Average (CORRA)')).toMatchObject({ rate_pct: 2.87, date: '2026-12-30' }); expect((await ask('the 30-day average of CORRA')).rate_pct).toBeNull(); expect((await ask('the average CORRA')).rate_pct).toBeNull();
});
