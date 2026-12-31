import { expect, it } from 'vitest';
import { nickname } from '../src/asked.ts';
import { credit } from '../src/credit.ts';
import { pairOf } from '../src/fx.ts';
import { airportsIn } from '../src/index.ts';
import { lock } from '../src/lock.ts';
import { withFee } from '../src/quote.ts';

it('reads the scale of FICO NextGen', () => {
  expect(String(credit({ question: 'Is 940 a possible FICO NextGen score, although normal FICO scores end at 850?' }).answer)).toContain('940 is possible on the scale of the FICO NextGen Score');
  expect(String(credit({ question: 'Is 940 a possible FICO score?' }).answer)).toContain('940 is NOT possible');
});
it('reads two and a half thousand', () => {
  expect(pairOf('How many euros are two and a half thousand pounds sterling?')).toEqual({ from_currency: 'GBP', to_currency: 'EUR', amount: '2500' });
});
it('takes two airports, and leaves a route alone', () => {
  expect(airportsIn('LAX', 'Are there delays at LAX and at SFO right now?')).toBe('LAX, SFO');
  expect(airportsIn('LAX', 'Does the FAA list a delay at LAX?')).toBe('LAX');
});
it('counts a hold from the time at which it was confirmed', () => {
  expect(lock({ question: 'A fare hold was confirmed on 27 February 2028 at 10:00 UTC for 72 hours. On which day does it run out?' }, Date.parse('2027-01-01T00:00:00Z')).answer).toContain('ends at 2028-03-01 10:00 UTC');
});
it('confirms a name only when it fits', () => {
  expect(nickname('Is CVE-2021-34527 the PrintNightmare flaw?', { status: 'scored', answer: 'x' }).answer).toBe('Yes, CVE-2021-34527 is PrintNightmare. x');
  expect(nickname('Is CVE-2021-34527 not PrintNightmare?', { status: 'scored', answer: 'x' }).answer).toBe('x');
});
it('leaves a quote without a fee, or with two, to the usual reading', async () => {
  const none = new Proxy({}, { get() { throw new Error('no source must be read'); } }) as never;
  for (const q of ['What was the rate before the fee?', 'I exchanged 1000 USD for 900 EUR and paid a flat fee of 20 USD separately. What was the rate before the fee?', 'I paid 340 USD for 300 EUR. Was the rate fair?', 'I paid 340 USD for 300 EUR with a 3% fee and a 2% charge. What was the rate before the fees?']) expect(await withFee(q, none, 0), q).toBeNull();
});
