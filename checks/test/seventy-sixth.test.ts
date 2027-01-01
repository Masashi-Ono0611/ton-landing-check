import { expect, test } from 'vitest';
import { perUnits } from '../src/changes.ts';
import { withoutKin } from '../src/sanctions.ts';
import { crossings } from '../src/weather.ts';

const H = 3_600_000, row = (t: number[], v: number[]) => t.map((x, i) => ({ at: i * H, t: x, v: v[i]! }));
test('crossings are counted hour by hour', () => {
  const cold = "We are testing outdoor refrigeration equipment in Berlin, Germany, on 2 January 2027. Between 6 am and 6 pm local time, does MET Norway predict any transition from an hourly temperature at or below freezing to one above freezing?", wind = "A hot-air drying facility in Marseille, France, opens its ventilation shutters whenever sustained winds reach 15 km/h. On 2 January 2027, how many times does MET Norway predict the wind will cross from below that threshold to at least 15 km/h between 8 am and 6 pm local time?";
  expect(crossings(cold, row([1, 2, 2], [0, 0, 0]), 0, 2 * H)).toMatch(/^No: .*above 0°C in all of them/); expect(crossings(cold, row([-1, 0, 1, -1, 2], [0, 0, 0, 0, 0]), 0, 4 * H)).toMatch(/^2 times.*02:00, 04:00/);
  expect(crossings(wind, row([5, 5, 5, 5], [3, 5, 3, 6]), 0, 3 * H)).toMatch(/^2 times.*01:00, 03:00/); expect(crossings('Will it rain?', row([1, 2], [0, 0]), 0, H)).toBe('');
});
test('a compatriot is asked about', () => { expect(withoutKin('someone named Viktor Aleksandrovich Lukashenko’s compatriot, Dmitry Aleksandrovich Lukashenko.')).toBe('someone named Dmitry Aleksandrovich Lukashenko.'); });
test('a unit of two words', () => { expect(perUnits("A private order for bicycle storage racks permits USD 85 per rack and USD 12 per mounting bracket. We received nine racks and eighteen brackets. The supplier invoiced USD 1,035 without tax or delivery charges. What discrepancy should we flag?")).toMatchObject({ expected_total: 981, difference: 54 }); });
test('the checks of an order stand, and a limit is one', () => {
  for (const x of ['They billed me $800. Is that correct?', 'USD 10 per chair plus EUR 20 per table. We ordered 2 chairs and 3 tables. They billed USD 80. Is that right?', '$50 per mature tree and $10 per shrub. We planted 3 young trees and 2 shrubs. They billed $170. Is that right?']) expect(perUnits(x), x).toBeNull();
  expect(crossings('When sustained winds reach 20 km/h we close. How many times will they cross from below 10 km/h to at least 20 km/h in one hour?', row([5, 5], [4, 6]), 0, H)).toBe('');
});
