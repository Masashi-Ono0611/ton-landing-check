import { expect, it } from 'vitest';
import { lateYet } from '../src/arrived.ts';
import { luhnAsked, twoCves, twoSums, twoTowns } from '../src/index.ts';
import { prefixAsked } from '../src/parcel.ts';
import { compared } from '../src/twins.ts';
import { wanted } from '../src/vessel.ts';

const NOW = Date.parse('2026-12-31T19:25:00Z');
it('takes "has not arrived" as on the way, and "arrived" as here', () => {
  expect(lateYet('My order was promised for 28 December 2026. Today is 31 December 2026 and it has not arrived. How late is it?', NOW)).toMatchObject({ status: 'overdue', days_late: 3 });
  expect(lateYet('It was promised for 28 December 2026. Today is 31 December 2026 and it arrived this morning. How late is it?', NOW)).toBeNull();
});
it('compares two short texts when a label names each', () => {
  const says = (b: string) => compared(`Original: 'Sales grew 10 percent.' Quote: 'Sales grew ${b}.' Is the quote faithful?`)?.verdict;
  expect(says('10%')).toBe('same_words'); expect(says('12%')).toBe('altered'); expect(says('10 percentage points')).toBe('altered');
  expect(compared('Original: "Age < 18". Copy: "Age > 18". Is this accurate?')?.verdict).toBe('altered');
  expect(compared("Is 'big dog' the original or 'small dog'?")).toBeNull();
});
it('finds the ship behind the word for its flag or its operator', () => {
  expect(wanted('Under which flag does the Ever Given sail?').name).toBe('Ever Given');
  expect(wanted('Who is the operator of the cruise ship Icon of the Seas?').name).toBe('Icon of the Seas');
  expect(wanted('What is the flag of the Viking Grace?').name).toBe('Viking Grace');
  expect(wanted('Where is the Finnmaid?').name).toBe('Finnmaid');
});
it('names the other paper of two sums', () => {
  expect(twoSums('Our ledger says 9,870.00 and the bank statement says 9,780.00. Is there a difference?')).toEqual({ invoice: '9,780.00', ledger: '9,870.00', named: 'bank statement' });
  expect(twoSums('My bank statement shows -USD 100 and my ledger shows USD 100. Do they match?')).toBeNull();
  expect(twoSums('Our ledger says 9,870.00 and 9,780.00.')).toBeNull();
});
it('sees two things in one question, and only when they are compared', () => {
  expect(twoCves('Which is more severe, CVE-2021-44228 or CVE-2014-0160?')).toEqual(['CVE-2021-44228', 'CVE-2014-0160']);
  expect(twoCves('Is CVE-2021-44228 severe?')).toEqual([]);
  expect(twoTowns('Was it warmer in Madrid or in Rome on 15 August 2023?')).toEqual({ towns: ['Madrid', 'Rome'], low: false });
  expect(twoTowns('Was it colder in New York than in Oslo on 10 January 2024?')).toEqual({ towns: ['New York', 'Oslo'], low: true });
  expect(twoTowns('Was it warm in Madrid on 15 August 2023?')).toBeNull();
});
it('does the Luhn sum of a number that is no card', () => {
  expect(luhnAsked('Does the number 79927398713 pass the Luhn check?')).toMatchObject({ valid: true, luhn_sum: 70 });
  expect(luhnAsked('Does the number 79927398710 pass the Luhn check?')).toMatchObject({ valid: false });
  expect(luhnAsked('Is 4111111111111111 a valid card by the Luhn check?')).toBeNull();
});
it('knows the carrier by a prefix', () => {
  expect(prefixAsked('Which carrier uses tracking numbers that start with 1Z?')).toMatchObject({ carrier: 'UPS' });
  for (const q of ['Which carrier uses tracking numbers that start with QQ?', 'Which carrier uses tracking numbers ending in 1Z?']) expect(prefixAsked(q)).toBeNull();
});
