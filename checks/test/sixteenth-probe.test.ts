import { expect, it } from 'vitest';
import { credit } from '../src/credit.ts';
import { said } from '../src/facility.ts';
import { shareOf } from '../src/fx.ts';
import { inUtc, lock } from '../src/lock.ts';
import { shares } from '../src/stock.ts';
import { numbersIn } from '../src/uptime.ts';

const now = Date.UTC(2026, 11, 31, 20);
it('takes the zone that stands behind the date', () => {
  expect(inUtc('at 23:30 on 31 December 2026 New York time (EST) for 2 hours')).toMatch(/^at 04:30 UTC on 1 Jan\w* 2027 for 2 hours$/);
  expect(inUtc('at 9:15 pm on July 4, 2026 New York time')).toMatch(/01:15 UTC on 5 Jul\w* 2026/);
  expect(inUtc('at 10:00 on 2 January 2027 JST')).toMatch(/01:00 UTC on 2 Jan/);
  expect(inUtc('expires at 18:00 on 31 December 2026 UTC+5.')).toMatch(/13:00 UTC on 31 Dec\w* 2026\.$/);
  expect(inUtc('expires at 18:00 on 31 December 2026 (GMT+05:30)')).toMatch(/12:30 UTC on 31 Dec/);
  for (const s of ['at 10:00 on 2 January 2027 for 2 hours', 'at 10:00 on 2 January 2027 Springfield time', 'at 10:00 UTC on 2 January 2027']) expect(inUtc(s), s).toBe(s);
  expect(lock({ question: 'The hold was confirmed at 23:30 on 31 December 2026 New York time (EST) for 2 hours. When does it end in UTC?' }, now)).toMatchObject({ expires_at: '2027-01-01T06:30:00.000Z' });
});
it('reads a share of the month and basis points', () => {
  expect(numbersIn('Our target is 99.9% in a 30-day month and our downtime was 0,05% of the month. Did we meet it?', '')).toMatchObject({ compliant: true });
  expect(numbersIn('We allow 10 basis points of downtime in a 30-day month and were down for 45 minutes. Are we within the allowance?', '')).toMatchObject({ compliant: false, sla_target_pct: 99.9 });
  expect(numbersIn('Downtime was 20% lower than last month. What was our uptime?', '')).toBeNull();
});
it('reads German thousands only in a German sentence', () => {
  expect(said('Unser Standort zieht 12.500 kW gesamt, davon 10.000 kW IT. What is the PUE?')).toMatchObject({ total: 12500, it: 10000 });
  expect(said('Total 1.250 kW, IT 1.000 kW')).toMatchObject({ total: 1.25, it: 1 });
});
it('counts a part of a sum before the change', () => {
  const q = (question: string) => shareOf(new URLSearchParams({ question })).get('question');
  expect(q('What is 2.5% of 4,000 euros in US dollars?')).toBe('What is 100 euros in US dollars?');
  expect(q('After deducting a fee of 5% of 1,000 euros, how much do I receive in dollars?')).toContain('5% of 1,000 euros');
  expect(q('What is 100 euros in US dollars?')).toBe('What is 100 euros in US dollars?');
});
it('knows Meta, and the range of the auto score', async () => {
  expect(shares('What does one share of Meta cost?')).toEqual(['META']);
  expect(shares('What does the meta description of a page do?')).toEqual([]);
  expect(JSON.stringify(credit({ question: 'What is the top of the range of a FICO Auto Score?' } as never))).toMatch(/goes from 250 to 900/);
});
