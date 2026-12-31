import { expect, it } from 'vitest';
import { farm, machines } from '../src/farm';

const Q = 'We have 12 Antminer S21 miners, 200 TH/s and 3,500 W each, paying 0.07 dollars per kWh. Are they profitable today?';
it('counts the machines of the asker', () => {
  expect(machines(Q)).toEqual({ count: 12, th: 200, watts: 3500, joules: 17.5 });
  expect(machines(Q.replace(' each', ''))).toBeNull();
  expect(machines('I run 12 S21-Pro miners, each rated 200 TH/s and 3500 W.')?.count).toBe(12); expect(machines('My miners make 200 TH/s at 3500 W.')).toBeNull();
  const f = farm(Q, { hashprice_usd_per_ph_day: 24.772981 })!;
  expect(f.profit_usd_per_day).toBe(-11.1); expect(f.break_even_usd_per_kwh).toBe(0.059);
});
