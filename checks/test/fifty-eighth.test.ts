import { expect, test } from 'vitest';
import { challengeOpen } from '../src/changes.ts';
import { returnTerms } from '../src/terms.ts';
import { itinerary } from '../src/travel.ts';
import { warmRun } from '../src/weather.ts';

test('a fee that is halved only when its condition is met', () => {
  const [yes, no, open] = ["Pinebrook Electronics refunds unused tablets within 21 calendar days after delivery, excluding delivery day. Returns incur a 10% restocking fee, halved when the original packaging is intact. My unused $360 tablet arrived on 11 December 2026 with packaging intact. What refund qualifies on 1 January 2027?", "Pinebrook Electronics refunds unused tablets within 21 calendar days after delivery, excluding delivery day. Returns incur a 10% restocking fee, halved when the original packaging is intact. My unused $360 tablet arrived on 11 December 2026 but the packaging was torn. What refund qualifies on 1 January 2027?", "Pinebrook Electronics refunds unused tablets within 21 calendar days after delivery, excluding delivery day. Returns incur a 10% restocking fee, halved when the original packaging is intact. My unused $360 tablet arrived on 11 December 2026. What refund qualifies on 1 January 2027?"] as [string, string, string], at = Date.parse('2027-01-01T12:00:00Z');
  expect(returnTerms(yes, at)).toMatchObject({ refund_amount: 342 }); expect(returnTerms(no, at)).toMatchObject({ refund_amount: 324 });
  const r = returnTerms(open, at)!; expect(r).toMatchObject({ status: 'depends', refund_if: [342, 324] }); expect(r.refund_amount).toBeUndefined();
  expect(returnTerms(open + ' The original box is missing but the replacement packaging is intact.', at)).not.toMatchObject({ refund_amount: 342 }); expect(() => returnTerms(open.replace('original packaging is intact', 'original packaging (including inserts) is intact'), at)).not.toThrow();
});
test('each score keeps its own name, and a found print stops the release', () => {
  const q = "A coworker applying for a media accreditation card scored 0.96 for liveness and 0.94 for facial matching against respective minimums of 0.91 and 0.89. Image quality passed, but mandatory spoof screening detected a photographic print. Should the card be issued automatically?";
  expect(challengeOpen(q)!.answer).toContain('liveness 0.96 against 0.91, similarity 0.94 against 0.89'); expect(challengeOpen(q.replace('detected a photographic print', 'found no problem'))).toBeNull(); expect(challengeOpen(q.replace('mandatory spoof screening detected a photographic print', 'mandatory document check found a printed expiry date'))).toBeNull();
});
test('hours in a row above a line', () => {
  const q = "A hot air drying experiment in Valencia, Spain, requires temperatures of at least 14°C for three consecutive hours on 2 January 2027. Between 10 am and 5 pm local time, when does the earliest qualifying stretch begin?", H = 3_600_000, go = (t: number[], s = q) => warmRun(s, t.map((x, i) => ({ at: i * H, t: x })), 0, (t.length - 1) * H, 'ES', null);
  expect(go([13, 14.6, 15, 17, 13])).toMatch(/^The earliest stretch of 3 hourly values in a row begins at 01:00/); expect(go([15, 15, 13, 15, 15])).toMatch(/^There is none: the longest run .* is 2/); expect(go([15, 15, 15], q.replace('at least 14°C', 'at least 14°C without rain'))).toBe(''); expect(go([20, 20, 20, 20], 'Will there be a temperature increase of at least 5°C over three consecutive hours?')).toBe('');
});
test('the airport with the code is the one that is meant', () => {
  const all = JSON.stringify(itinerary("I'm meeting a business partner arriving on a scheduled airline at San Francisco's neighboring city of Sacramento's alternative, Fresno Yosemite International Airport (FAT). Are any current FAA measures delaying inbound passengers, and what reasons or waiting times are published?", new Set(['SFO', 'SMF', 'FAT']))); expect(all).toContain('FAT'); expect(all).not.toContain('SFO'); expect(all).not.toContain('SMF'); expect(JSON.stringify(itinerary("Are there any delays from Chicago's other hub at MDW to Los Angeles, California (LAX)?", new Set(['MDW', 'LAX'])))).toContain('MDW');
});
