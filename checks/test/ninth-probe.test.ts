import { expect, it } from 'vitest';
import { lateYet } from '../src/arrived.ts';
import { credit } from '../src/credit.ts';
import { twoSums, wishIn } from '../src/index.ts';
import { lock } from '../src/lock.ts';
import { find, words, type Lists } from '../src/sanctions.ts';
import { compared } from '../src/twins.ts';
import { wanted } from '../src/vessel.ts';
import { voice } from '../src/voice.ts';

const NOW = Date.parse('2026-12-31T19:25:00Z');
it('reads a legal form that is written out as a form, and not as a part of the name', () => {
  const lists = { entries: [{ i: '17016', l: 'SDN', t: 'e', n: ['GAZPROMBANK JOINT STOCK COMPANY'], g: 'RUSSIA-EO14024' }, { i: '20297', l: 'SDN', t: 'e', n: ['GAZPROMBANK LEASING ZAO'], g: '' }] } as unknown as Lists;
  expect(words('VTB Bank Public Joint Stock Company')).toEqual(['vtb', 'bank']);
  expect(words('Joint Stock Exchange')).toEqual(['joint', 'stock', 'exchange']);
  const hits = find('Gazprombank', lists);
  expect(hits[0]).toMatchObject({ level: 'same', name: 'GAZPROMBANK JOINT STOCK COMPANY' });
  expect(hits.find((h) => /LEASING/.test(h.name))?.level).not.toBe('same');
});
it('takes the ship out of a question, and not the question for the ship', () => {
  expect(wanted('Who operates the container ship Ever Given?').name).toBe('Ever Given');
  expect(wanted('Do you have a ship called Titanic II in your records, and where is it?').name).toBe('Titanic II');
  expect(wanted('Where is the ferry Silja Serenade now?').name).toBe('Silja Serenade');
  expect(wanted('Viking Grace').name).toBe('Viking Grace');
});
it('does not take a comma between thousands for another number', () => {
  const says = (b: string) => compared(`Original: 'The cost is $1,500.' Quote in the article: 'The cost is ${b}.' Is the quote faithful?`)?.verdict;
  expect(compared('Original: "The German label says 1,500 kg." Copy: "The German label says 1500 kg."')?.verdict).toBe('altered');
  expect(says('$1500')).toBe('same_words'); expect(says('$1,50')).toBe('altered'); expect(says('$1501')).toBe('altered');
});
it('answers a question for the scale with the scale', () => {
  const says = (q: string) => String(credit({ question: q }).answer);
  expect(says('What is the range of a FICO Score 8, and is 720 a good score?')).toMatch(/^720 lies in the range "good"/);
  expect(says('What is a good FICO score?')).toMatch(/^"good" on the FICO Score .* 670 to 739.* 300 to 850/);
  expect(says('Which debt to income limits do mortgage lenders use for a good borrower?')).toMatch(/^Common limits/);
});
it('counts a hold from an hour that stands before its day', () => {
  expect(lock({ question: 'My seat hold was confirmed at 14:00 UTC on 31 December 2026 for 12 hours. Is it still valid, and until when?' }, NOW)).toMatchObject({ expires_at: '2027-01-01T02:00:00.000Z', locked: true });
});
it('tells late from not late by the day', () => {
  expect(lateYet('Today is 31 December 2026. My parcel is due on 5 January 2027 and is still in transit. Is it late yet?', NOW)).toMatchObject({ status: 'not_late_yet' });
  expect(lateYet('My parcel was due on 28 December 2026. Is it late?', NOW)).toMatchObject({ status: 'overdue', days_late: 3 });
  for (const q of ['My container is due on 5 January 2027. Will it be late?', 'Is it late? It was due on 5 January 2027 and arrived on 6 January 2027.', 'Is it late yet?', 'My parcel was due by 9 AM on 2027-01-01. Today is 2027-01-01 and it is noon, still in transit. Is it late yet?']) expect(lateYet(q, NOW)).toBeNull();
});
it('finds the field and the two sums that a question names', () => {
  expect(wishIn('Does https://httpbin.org/get return JSON with a field called url?')).toBe('JSON field url');
  expect(wishIn('Does https://httpbin.org/get return JSON?')).toBe('');
  expect(twoSums('The invoice total is 1,250.00 and the ledger shows 1,205.00. Do they match?')).toEqual({ invoice: '1,250.00', ledger: '1,205.00' });
  expect(twoSums('Invoice total 100 USD. Ledger total 100 EUR. Do they match?')).toEqual({ invoice: '100 USD', ledger: '100 EUR' });
  for (const q of ['The invoice and ledger show $120 and $100 respectively. Do they match?', 'The invoice and ledger show $120 and $100.', 'Invoice: -100.00. Ledger: 100.00. Do they balance?']) expect(twoSums(q)).toBeNull();
  expect(twoSums('Invoice 77 is 1,250.00 and the ledger shows 1,205.00.')).toBeNull();
});
it('speaks the whole of a dose', () => {
  expect(String(voice({ text: '', question: "Prepare this for speech in US English: 'max 4 g/day.'" }).answer)).toContain('four grams per day');
  expect(String(voice({ text: '', question: "Prepare this for speech in US English: 'Drive at 90 km/h.'" }).answer)).toContain('ninety kilometers per hour');
});
