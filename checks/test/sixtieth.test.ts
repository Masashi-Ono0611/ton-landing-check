import { expect, test } from 'vitest';
import { rates } from '../src/rates.ts';
import { firstHour } from '../src/weather.ts';

test('the first hour that reaches a temperature', () => {
  const q = "A street chess club in Santiago, Chile, wants to put its tables in the shade once temperatures reach 27°C. On 2 January 2027, what is the earliest forecast hour from 10 am through 6 pm local time when that threshold is reached?", H = 3_600_000, met = [24, 26, 27, 30].map((t, i) => ({ at: i * H, t })); expect(firstHour(q, met, [], 0, 4 * H, 'CL')).toContain('at or above 27°C'); expect(firstHour(q, met, [], 0, 4 * H, 'CL')).toContain('02:00 (27°C)'); for (const x of ['When will the temperature first reach 0°C as it cools tonight?', 'When will the UV index first hit 6?']) expect(firstHour(x, met, [], 0, 4 * H, 'CL'), x).toBe('');
});
test('the reverse repurchase rate is not the federal funds rate', async () => {
  const q = "I am preparing a financing comparison for businesses in Jakarta and Manila using a common US dollar benchmark. What was the Federal Reserve’s overnight reverse repurchase agreement offering rate on 1 January 2027, and when did it become effective?", read = async (s: string) => (s === 'rrp' ? { RRP: { pct: 4, date: '2026-12-31' } } : { EFFR: { pct: 4.14, date: '2026-12-30' } }); const r = await rates({ rate: q, question: q }, read as never, Date.parse('2027-01-01T13:00:00Z')); expect(r.answer).toContain('reverse repurchase'); expect(r.answer).toContain('4%'); const i = 'What is the RBI reverse repo rate?'; expect((await rates({ rate: i, question: i }, read as never, Date.parse('2027-01-01T13:00:00Z'))).status).not.toBe('published');
});
