import { expect, it } from 'vitest';
import { arrived } from '../src/arrived.ts';
import { facility } from '../src/facility.ts';
import { said } from '../src/fx.ts';
import { lock } from '../src/lock.ts';
import { limitSaid } from '../src/premise.ts';
import { numbersIn } from '../src/uptime.ts';

it('does not take the time that is asked about for the end of the hold', () => {
  expect(lock({ question: 'The hold was confirmed at 08:00 PST on 31 December 2026 for 12 hours. Is it still valid at 03:00 UTC on 1 January 2027?' }, Date.UTC(2026, 11, 31, 20))).toMatchObject({ status: 'held', expires_at: '2027-01-01T04:00:00.000Z' });
});
it('compares two hours in their own zones', () => {
  expect(arrived('The parcel was promised for 23:00 UTC on 30 December 2026 and was delivered at 01:00 on 31 December 2026 Tokyo time. Was it late?')).toMatchObject({ status: 'arrived_early', minutes_late: -420 });
  expect(arrived('The parcel was promised for 10:00 on 30 December 2026 and was delivered at 14:30 on 30 December 2026. Was it late?')).toMatchObject({ status: 'arrived_late', minutes_late: 270 });
  expect(arrived('It was promised for 20 December 2026 and was delivered on 23 December 2026. How many days late?')).toMatchObject({ days_late: 3 });
});
it('keeps the supposed outage apart from the real one', () => {
  const a = numbersIn('Our target is 99.95% in a 31-day month and we were down 0.3 hours. Did we pass, and would we still pass with 25 minutes of downtime?', '');
  expect(a).toMatchObject({ compliant: true, supposed_compliant: false }); expect(a!.answer).toMatch(/^Yes, the service kept/);
  expect(numbersIn('Our SLA is 99.9% over 30 days. We were down 40 minutes. Would we still pass with another 10 minutes of downtime?', '')).toMatchObject({ compliant: true, supposed_compliant: false });
});
it('reads a sum with a space and a decimal comma', () => {
  expect(said('amount', '1 000,50')).toMatchObject({ amount: 1000.5 });
});
it('answers a limit in the unit of the question', () => {
  const a = { answer: 'x', temperature_c: 6.1 } as never, d = { answer: 'x', temp_max_c: 45, temp_min_c: 31.7 } as never;
  expect(limitSaid('Is it above 50 degrees Fahrenheit in Chicago right now?', a).answer).toMatch(/^No, it is 43°F, below 50°F/);
  expect(limitSaid('Was the high in Phoenix on 4 July 2023 above 110 degrees Fahrenheit?', d).answer).toMatch(/^Yes, it was 113°F/);
  expect(limitSaid('Was it above 110 degrees Fahrenheit in Phoenix?', d).answer).toBe('x');
  expect(limitSaid('Is the feels-like temperature above 30°C in Miami?', a).answer).toBe('x');
  expect(limitSaid('Is it above 43 degrees Fahrenheit in Chicago?', a).answer).toBe('x');
});
it('works out the PUE after a change', async () => {
  expect(JSON.stringify(await facility({ facility: '', question: 'Our site draws 3.4 MW in total and the IT load is 2,600 kW. What is the PUE, and what would it be if the total fell by 200 kW?' }, async () => { throw new Error('not needed'); }, Date.now()))).toMatch(/PUE is 1\.308.*would be 1\.231/);
  expect(JSON.stringify(await facility({ facility: '', question: 'Total site power is 1,000 kW and IT load is 600 kW. What would PUE be if IT load rose by 10%?' }, async () => { throw new Error('not needed'); }, Date.now()))).not.toMatch(/1\.515/);
});
