import { describe, expect, it } from 'vitest';
import { fxPast } from '../src/fxpast.ts';
const now = Date.UTC(2027, 0, 1, 12), rows = async () => 'KEY,FREQ,CURRENCY,CURRENCY_DENOM,EXR_TYPE,EXR_SUFFIX,TIME_PERIOD,OBS_VALUE\nx,D,GBP,EUR,SP00,A,2026-11-30,0.8349\nx,D,GBP,EUR,SP00,A,2026-12-01,0.83543\nx,D,JPY,EUR,SP00,A,2026-11-30,173.91\nx,D,JPY,EUR,SP00,A,2026-12-01,174.37';
describe('the rate of a past day', () => {
  it('goes over the euro', async () => { const a = await fxPast('How many yen was 500 pounds on 1 December 2026?', now, rows); expect(a).toMatchObject({ status: 'past_rate', rate_date: '2026-12-01', from_currency: 'GBP', to_currency: 'JPY' }); expect(a!.converted_amount as number).toBeCloseTo(104_359.43, 1); });
  it('says that a Sunday has the rate of Friday', async () => { expect((await fxPast('500 GBP to JPY on 6 December 2026', now, rows))!.answer).toMatch(/2026-12-06 was no working day/); });
  it('leaves today, a future day and a span alone', async () => { for (const q of ['500 GBP to JPY', '500 GBP to JPY on 1 March 2027', 'How did GBP to JPY change since 1 December 2026?']) expect(await fxPast(q, now, rows)).toBeNull(); });
  it('gives no rate of now when there is none', async () => { expect((await fxPast('500 GBP to JPY on 1 December 2026', now, async () => ''))!.status).toBe('no_rate_for_that_day'); });
});
