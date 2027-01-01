import { expect, test } from 'vitest';
import { rates } from '../src/rates.ts';

test('the level of an index is no percentage', async () => {
  const read = (async () => ({ WT: { pct: 2.699, date: '2026-12-30' } })) as never, now = Date.parse('2027-01-02T00:00:00Z'), q = "Our euro loan administrator uses the ECB’s compounded €STR index to calculate interest between payment dates. What was the most recent index level available by 1 January 2027, and which reference date should accompany it?";
  expect(await rates({ rate: q, question: q }, read, now)).toMatchObject({ status: 'not_covered', rate_pct: null }); const r = 'What is the latest €STR rate?'; expect((await rates({ rate: r, question: r }, read, now)).rate_pct).toBe(2.699);
});
test('the rate, and not the index', async () => { const r = "What is today's €STR rate, not the index?"; expect((await rates({ rate: r, question: r }, (async () => ({ WT: { pct: 2.699, date: '2026-12-30' } })) as never, Date.parse('2027-01-02T00:00:00Z'))).rate_pct).toBe(2.699); });
