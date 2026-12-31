import { expect, it } from 'vitest';
import { profit } from '../src/profit';

const a = { break_even_usd_per_kwh: 0.0583, efficiency_j_per_th: 17.5, hashprice_usd_per_ph_day: 24.480476, answer: 'x' };
it('sets the price of power against the income of mining', () => {
  expect(profit('Is mining profitable at 0.08 dollars per kWh with an S21 at 17.5 J/TH?', a)).toMatchObject({ power_cost_usd_per_th_day: 0.0336, margin_usd_per_th_day: -0.00912 });
  expect(String(profit('Is mining profitable at 5 cents per kWh?', a).answer)).toContain('Yes, it covers its power at $0.05 per kWh');
  expect(String(profit('Is it worth it to mine at $0.08/kWh?', a).answer)).toContain('No, it loses money');
});
it('says nothing without a price of power, a machine or a question about profit', () => {
  expect(profit('What is the hashprice?', a)).toEqual({});
  expect(profit('Is mining profitable at $0.08 per kWh?', { ...a, efficiency_j_per_th: null })).toEqual({});
  expect(profit('Power is $0.08 per kWh. What is the hashprice?', a)).toEqual({});
});
