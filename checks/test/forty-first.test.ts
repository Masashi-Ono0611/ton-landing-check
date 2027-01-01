import { expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { coolingRoom, spareAllowance } from '../src/changes.ts';
import { eachOnly } from '../src/ports.ts';
import { twoEnds } from '../src/reckon.ts';
import { fareTerms } from '../src/terms.ts';

it('gives the room for cooling', () => {
  const q = 'A data centre supporting online retail draws 1,920 kW overall, with 1,500 kW allocated to IT, 330 kW to cooling and 90 kW to other infrastructure. What maximum cooling demand would permit a PUE of 1.18 without changing either remaining load?';
  expect(coolingRoom(q)).toMatchObject({ max_cooling_kw: 180 }); expect(coolingRoom(q.replace('1.18', '1.05'))).toMatchObject({ status: 'not_possible' }); expect(coolingRoom(q.replace('1,920', '1,950'))).toBeNull();
  expect(coolingRoom('The site draws 130 kW overall, 101 kW to IT, 20 kW to cooling and 9 kW to other infrastructure. IT and other loads remain fixed. What maximum cooling demand permits a PUE of 1.185?')).toMatchObject({ max_cooling_kw: 9.685 });
  for (const x of [q.replace('What maximum', 'Cooling must remain fixed. What maximum'), 'The site draws 130 kW overall, 100 kW to IT, 20 kW to cooling and 10 kW to other infrastructure. IT stays fixed and other loads will double. What maximum cooling demand permits a PUE of 1.25?', 'An idle site draws 20 kW overall, 0 kW to IT, 20 kW to cooling and 0 kW to other infrastructure. IT and other loads remain fixed. What maximum cooling demand permits a PUE of 1.2?']) expect(coolingRoom(x), x).toBeNull();
});
it('reads a fee of an order, ports that are exclusive, and a ticket that is not issued', () => {
  expect(spareAllowance('A yacht charter company requests an Ethereum ERC-20 approval for 1,200 USDC to collect a booking fee of 300 USDC. The allowance starts at zero and remains active after collection. What spending risk should I flag?')!.why).toContain('the other 900 USDC');
  expect(spareAllowance('I approve 1200 USDC for a service that charges a monthly fee of 100 USDC for twelve months. Is that excessive?')).toBeNull(); expect(spareAllowance('I approve 1000 USDC for a service that charges a fee of 10 USDC per transfer. I plan to make 100 transfers with this approval. Is that excessive?')).toBeNull(); expect(spareAllowance('I approve 0.004 WBTC for a service that charges a fee of 0.001 WBTC. What remains?')!.why).toContain('the other 0.003 WBTC');
  expect(eachOnly('It may receive streams on TCP 8000 and TCP 8001 exclusively. Its register reads 8000/tcp open.')).toContain('only 8000/tcp, 8001/tcp');
  const cities = JSON.parse(readFileSync(new URL('../yaml/cities.json', import.meta.url), 'utf8'));
  expect(Object.values(twoEnds('A guided paddleboarding lesson in Bangkok reserves my board until 18:25 local time on 1 January 2027 and protects the lesson price until 17:50. At 10:20 UTC that day, I have no issued ticket. How long does each reservation condition remain valid?', cities, Date.parse('2027-01-01T11:00:00Z'))!.minutes_left as Record<string, number>).sort((a, b) => a - b)).toEqual([30, 65]);
  expect(fareTerms("I paid EUR 320 for a booking. The terms say, 'Refund 75% of the unused fare and retain a separate EUR 20 cancellation fee for each vehicle.' Two motorcycles are booked. How much will I receive?")).toBeNull();
});
