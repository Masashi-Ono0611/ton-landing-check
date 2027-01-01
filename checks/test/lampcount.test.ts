import { expect, it } from 'vitest';
import { everyFree, twoLimits } from '../src/limits.ts';
import { ownCount, returnTerms } from '../src/terms.ts';
import { firstHour } from '../src/weather.ts';
import { bySize } from '../src/reserves.ts';
import { inside } from '../src/reader.ts';
import { REPORTS } from '../src/reports.ts';

const now = Date.parse('2027-01-01T05:00:00Z');
it('counts the pieces that go back', () => {
  const q = (fee: string) => `The shop refunds unused lamps within 20 calendar days after delivery, excluding delivery day. ${fee} My two unused lamps arrived on 12 December 2026 and cost $65 each. What refund can I claim on 1 January 2027?`;
  expect(returnTerms(q('Refunds are reduced by a fixed $10 processing fee per order.'), now)).toMatchObject({ refund_amount: 120 });
  expect(returnTerms(q(''), now)).toMatchObject({ refund_amount: 130 });
  expect(returnTerms(q('Refunds are reduced by a $10 processing fee per item.'), now)?.refund_amount ?? null).toBeNull();
  expect(ownCount('My two lamps and our three rugs')).toBeNull(); expect(ownCount('within my 20 calendar days')).toBeNull(); expect(ownCount('I returned my lamp')).toBeNull();
});
it('an open challenge stops the pass', () => {
  const q = (x: string) => `We require liveness of at least 0.88, face similarity of at least 0.90 and a successful blink challenge. The rider scored 0.92 and 0.94 respectively. ${x} Can the ride begin?`;
  expect(twoLimits(q('The blink challenge was skipped.'))).toMatchObject({ status: 'check_missing', verdict: 'fail' });
  expect(twoLimits(q('The blink challenge was passed.'))).toBeNull(); expect(twoLimits(q('Spoofing was detected and the blink challenge was skipped.'))).toBeNull();
});
it('every sixth one is free', () => {
  const q = 'A private order permits USD 28 per bin, with every sixth bin processed free. The contractor emptied 19 bins and billed USD 532.';
  expect(everyFree(q)).toMatchObject({ supported_total: 448, difference: 84, free_units: 3 }); expect(everyFree(q.replace('532', '448'))).toMatchObject({ status: 'verified' });
  for (const t of [q.replace('processed free', 'processed free, at most two'), q.replace('19 bins', '19 bins and 4 bins'), q.replace('every sixth bin', 'every sixth visit'), `${q} A 5% tax applies.`]) expect(everyFree(t)).toBeNull();
});
it('the first hour that qualifies, by both forecasts', () => {
  const H = 3_600_000, at = Date.parse('2027-01-03T14:00:00Z'), met = [-12, -11, -9, -5].map((t, i) => ({ at: at + i * H, t })), nws = [{ at, end: at + 3 * H, t: -11 }, { at: at + 3 * H, end: at + 4 * H, t: -8 }], q = 'Will it climb above -10°C, and what does each forecast say about the first qualifying hour?';
  const a = firstHour(q, met, nws, at, at + 4 * H, 'US', 'America/Chicago'); expect(a).toContain('MET Norway: 10:00 (-9°C)'); expect(a).toContain('11:00 (-8°C)');
  expect(firstHour('Will it rain in the first hour above 5°C?', met, nws, at, at + 4 * H, 'US')).toBe(''); expect(firstHour(q, [met[0]!, met[3]!], [], at, at + 4 * H, 'US')).toBe('');
});
it('screens the signed reports by size', () => {
  const a = bySize('Which dollar-denominated stablecoins in your signed report collection had more than ten billion dollars in reported reserve assets?', now)!, want = REPORTS.filter((r) => r.unit === 'USD' && r.reserves > 1e10).map((r) => r.asset).sort();
  expect((a.matches as { asset: string }[]).map((x) => x.asset).sort()).toEqual(want); expect(want.length).toBeGreaterThan(0);
  expect(bySize('Which euro stablecoins had more than ten million in reserves?', now)).toBeNull(); expect(bySize('Is USDC backed by more than ten billion dollars?', now)).toBeNull();
});
it('takes the quotation marks off a text', () => { expect(inside("'Both skis is blue.'")).toBe('Both skis is blue.'); expect(inside("'Yes' and 'no'")).toBe("'Yes' and 'no'"); });
it('the minus sign of a printed text', () => { const H = 3_600_000, at = Date.parse('2027-01-03T14:00:00Z'); expect(firstHour('Will it climb above −10°C? Which is the first hour?', [-12, -9].map((t, i) => ({ at: at + i * H, t })), [], at, at + 2 * H, 'US')).toContain('MET Norway: 15:00 (-9°C)'); });
it('what the review found', () => {
  expect(returnTerms('Returns are allowed within 30 days. I bought three lamps at $65 each 10 days ago. I am returning one and keeping two. What is my refund?', now)?.refund_amount ?? null).toBeNull();
  expect(bySize('Which dollar stablecoins had no more than $10 billion in reserves?', now)).toBeNull();
  expect(everyFree('USD 30 per box. Every third box qualifies for free shipping. We bought 6 boxes and were billed USD 180. Is that correct?')).toBeNull();
});
