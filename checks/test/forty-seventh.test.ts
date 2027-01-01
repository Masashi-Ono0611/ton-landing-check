import { expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { pueCooling, revolvingOnly, spfBeside } from '../src/changes.ts';
import { twoEnds } from '../src/reckon.ts';

it('moves the PUE with the cooling', () => {
  const q = 'A data centre processing airline reservations draws 2,880 kW overall, including 2,400 kW for IT, 360 kW for cooling and 120 kW for other infrastructure. If cooling demand doubles while IT and other loads remain fixed, would PUE exceed 1.30?';
  expect(pueCooling(q)).toMatchObject({ pue: 1.2, pue_after: 1.35, over_limit: true }); expect(pueCooling(q)!.answer).toMatch(/^Yes/); expect(pueCooling(q.replace('doubles', 'falls by one third'))).toMatchObject({ pue_after: 1.15 }); expect(pueCooling(q.replace('exceed 1.30', 'stay below 1.30'))!.answer).toMatch(/^No/); expect(pueCooling(q.replace('while IT and other loads remain fixed', 'and IT grows too'))).toBeNull();
  for (const x of ['The site draws 2,880 kW overall, including 2,400 kW for IT and 360 kW for cooling. If cooling doubles while IT increases by 10% and other loads remain fixed, would PUE exceed 1.33?', 'The facility draws 2,880 kW overall, including 2,400 kW for IT and 360 kW for cooling. If cooling halves while total power remains fixed and IT absorbs the savings, what is the new PUE?']) expect(pueCooling(x), x).toBeNull();
  expect(pueCooling('The site draws 36,001 kW overall, including 30,000 kW for IT and 3,000 kW for cooling. If cooling doubles while all other loads remain fixed, would PUE exceed 1.30?')!.answer).toMatch(/^Yes: the PUE would be 1\.3000333, over/);
});
it('leaves a loan out of the revolving use', () => {
  const q = 'My US credit cards have combined limits of $15,000 and reported balances totaling $4,500. I also owe $12,000 on an installment loan originally worth $20,000. What revolving utilization percentage should my credit worksheet display?'; expect(revolvingOnly(q)).toMatchObject({ utilization_pct: 30 }); expect(revolvingOnly(q.replace('I also owe', 'If I pay $500, I still owe'))).toBeNull(); expect(revolvingOnly('My auto loan has a balance of $12,000. My credit cards have combined limits of $15,000 and balances totaling $4,500. What is my revolving utilization?')).toMatchObject({ utilization_pct: 30 });
});
it('compares two whole records', () => {
  const q = "Our mail administrator published the complete SPF policy 'v=spf1 ip4:192.0.2.47 ip4:198.51.100.23 -all'. A proposed replacement is 'v=spf1 ip4:192.0.2.47 ip4:198.51.100.23'. How would these policies differ for a sender at 203.0.113.91?";
  expect(spfBeside(q)!.results).toEqual([{ ip: '203.0.113.91', first_record: 'fail', second_record: 'neutral' }]); expect(spfBeside(q.replace('203.0.113.91', '192.0.2.47'))!.results).toEqual([{ ip: '192.0.2.47', first_record: 'pass', second_record: 'pass' }]); expect(spfBeside(q.replace('-all', 'mx -all'))).toBeNull();
});
it('takes a standard time as local when the town has it on that day', () => {
  const cities = JSON.parse(readFileSync(new URL('../yaml/cities.json', import.meta.url), 'utf8')), q = 'A guided ice fishing excursion in Winnipeg reserves my place until 11:40 Central Standard Time on 1 January 2027 and guarantees the price until 11:05 that morning. At 16:35 UTC, my ticket is unissued. How long can I retain both commitments?';
  expect(Object.values(twoEnds(q, cities, Date.parse('2027-01-01T11:00:00Z'))!.minutes_left as Record<string, number>).sort((a, b) => a - b)).toEqual([30, 65]);
  expect(twoEnds(q, cities, Date.parse('2027-01-01T11:00:00Z'))!.answer).toContain('UTC-05:00'); expect(Object.values(twoEnds(q.replace('Winnipeg', 'Chicago'), cities, Date.parse('2027-01-01T11:00:00Z'))!.minutes_left as Record<string, number>).sort((a, b) => a - b)).toEqual([30, 65]);
});
