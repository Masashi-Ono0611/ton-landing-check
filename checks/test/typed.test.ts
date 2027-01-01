import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { numbersIn } from '../src/uptime.ts';
import { day, placeOnly, span } from '../src/weather.ts';

const NOW = Date.parse('2026-12-30T03:00:00Z'); // a Wednesday
// "Last month" is read from the clock, so the clock stands still here.
beforeAll(() => { vi.useFakeTimers({ now: NOW, toFake: ['Date'] }); }); afterAll(() => { vi.useRealTimers(); });
it('reads the numbers of an SLA question that stands in one field', () => {
  const n = (s: string, p = '') => { const a = numbersIn(s, p, NOW); return a && [a.status, a.uptime_pct, a.sla_target_pct]; };
  expect(n('A service had 50 minutes of downtime in a 30-day month. Did it meet 99.9%?')).toEqual(['missed', 99.884, 99.9]);
  expect(n('99.95% uptime SLA, 22 minutes of downtime', 'November 2026')).toEqual(['missed', 99.949, 99.95]);
  expect(n('4 nines target, uptime 99.97%', 'December')).toEqual(['missed', 99.97, 99.99]);
  expect(n('payments: 1,200 failed out of 2 million requests against a 99.9% SLO')).toEqual(['met', 99.94, 99.9]);
  expect(n('The API was down for 1 hour and 5 minutes last month, SLA 99.9%')).toEqual(['missed', 99.85, 99.9]);
  expect(n('99.9% allows 43 minutes of downtime')).toBeNull();
  expect(n('GitHub Actions', 'last 30 days')).toBeNull(); expect(n('AWS EC2 us-east-1 99.99%', 'November 2026')).toBeNull();
  expect(n('In a period of 30 days, 2 failed out of 10000 requests against a 99.9% SLA')).toEqual(['met', 99.98, 99.9]);
  expect(n('50 minutes unplanned downtime plus 10 minutes planned maintenance in 30 days, 99.9% SLA')).toEqual(['missed', 99.884, 99.9]);
  expect(n('50 minutes downtime in 30 days', 'target 99.9%')).toEqual(['missed', 99.884, 99.9]);
  expect(numbersIn('resolved in 1 day and 5 hours, 26 hour resolution SLA', '', NOW)).toMatchObject({ status: 'missed' });
  expect(numbersIn('P1 incident resolved in 3.5 hours, 4-hour resolution SLA', '', NOW)).toMatchObject({ status: 'met', compliant: true });
  expect(numbersIn('First response took 90 minutes against a 1 hour response SLA', '', NOW)).toMatchObject({ status: 'missed' });
});
it('takes the time out of the name of a place, and reads it', () => {
  for (const [a, b] of [['Chicago tomorrow', 'Chicago'], ['New York City next 7 days', 'New York City'], ['Paris on Friday', 'Paris'], ['Oslo, Norway this weekend', 'Oslo, Norway'], ['weather forecast for Lima', 'Lima'], ['Tokyo weather', 'Tokyo'], ['94107', '94107'], ['Friday Harbor, Washington', 'Friday Harbor, Washington'], ['tomorrow', 'tomorrow']]) expect(placeOnly(a!)).toBe(b);
  const d = (t: string) => { const w = span(t, 'UTC', NOW); return [new Date(w.from).toISOString().slice(0, 13), new Date(w.to).toISOString().slice(0, 13)]; };
  expect(d('Paris on Friday')).toEqual(['2027-01-01T00', '2027-01-02T00']); expect(d('Oslo this weekend')).toEqual(['2027-01-02T00', '2027-01-04T00']); expect(d('Rome wednesday')).toEqual(['2026-12-30T03', '2026-12-31T00']);
});
it('reads a day in more forms', () => {
  expect(day('12/20/2026', '2026-12-30')).toBe('2026-12-20'); expect(day('20/12/2026', '2026-12-30')).toBe('2026-12-20'); expect(day('December 20', '2026-12-30')).toBe('2026-12-20'); expect(day('31 dec', '2026-12-30')).toBe('2025-12-31');
  expect(day('February 29', '2026-12-30')).toBe('2024-02-29');
  expect(() => day('some day', '2026-12-30')).toThrow();
});
