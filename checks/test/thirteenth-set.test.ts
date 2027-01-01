import { createHash } from 'node:crypto';
import { expect, it } from 'vitest';
import { facility } from '../src/facility.ts';
import { hash } from '../src/hash.ts';
import { disruptions, otherService, overdueDays, paydays } from '../src/limits.ts';
import { inUtc } from '../src/lock.ts';
import { overlap } from '../src/records.ts';
import { speech } from '../src/senses.ts';

/** Faults that the thirteenth set of new questions showed. */
it('does not call a single space malware', async () => {
  const look = (async (_: string, h: string) => ({ KnownMalicious: 'malshare.com', 'SHA-256': h })) as never, of = (t: string) => createHash('sha256').update(t).digest('hex');
  expect(await hash({ indicator: of(' ') }, look)).toMatchObject({ status: 'known_text', malicious: false, known_as: 'a single space' });
  expect(await hash({ indicator: of('\n') }, look)).toMatchObject({ malicious: false, known_as: 'a line feed' });
  expect(await hash({ indicator: of('another file') }, look)).toMatchObject({ malicious: true });
});
it('gives each disruption its own weight', () => {
  const q = (x: string) => disruptions(`A platform guarantees 99.9% availability during a five-day sale. It suffered a two-minute blackout, a six-minute disruption weighted at 50% and a separate eight-minute disruption weighted at 25%. ${x}`);
  expect(q('With no exclusions, which methods give a pass?')).toMatchObject({ allowed_minutes: 7.2, weighted_minutes: 7, full_minutes: 16, status: 'depends_on_the_rule' });
  expect(q('The first 3 minutes of each are excluded.')).toBeNull(); expect(q('A discount of 10% follows.')).toBeNull();
  expect(disruptions('Did we meet 99.9% over 1 day? Two 20-minute outages weighted at 50% and a 10-minute disruption weighted at 25%.')).toBeNull();
});
it('counts two payments in a month as 24 in a year', () => {
  const q = (how: string, x = '') => paydays(`My US employer pays me $1,950 gross ${how}. I have $975 in total monthly debt payments. ${x}`);
  expect(q('twice each calendar month')).toMatchObject({ annual_income: 46800, monthly_income: 3900, debt_to_income_percent: 25 }); expect(q('every two weeks')).toMatchObject({ annual_income: 50700, monthly_income: 4225 });
  expect(q('twice each calendar month', 'I also get a bonus.')).toBeNull();
  expect(paydays('I earn $1,000 weekly for 40 weeks a year and have $1,000 in monthly debt. What is my DTI?')).toBeNull();
});
it('gives no other service for Parcel Select', () => {
  expect(otherService('What transit range does USPS publish for Parcel Select?')).toMatchObject({ status: 'not_covered' }); expect(otherService('USPS Priority Mail or Parcel Select?')).toBeNull(); expect(otherService('USPS Priority Mail?')).toBeNull();
});
it('divides the energy by the hours', async () => {
  const q = (x: string) => facility({ facility: '', question: x }, (async () => ({})) as never, 0);
  expect((await q('A recovery facility consumed 4,800 kWh over 24 hours. Its IT equipment averaged 150 kW and cooling averaged 35 kW. What PUE follows?')).pue).toBe(1.333);
  expect((await q('A facility consumed 4,800 kWh. Its IT equipment averaged 150 kW. What PUE follows?')).pue).toBeNull();
  expect((await q('The facility consumed 4,800 kWh over 1.5 hours. Its IT equipment averaged 1,600 kW. What PUE follows?')).pue).toBe(2);
});
it('takes "local time" as the time of the city before it', () => {
  expect(inUtc('held until 15:40 Reykjavik time on 1 January 2027. The price is fixed until 16:10 local time.')).toBe(inUtc('held until 15:40 Reykjavik time on 1 January 2027. The price is fixed until 16:10 Reykjavik time on 1 January 2027.'));
});
it('sees a copied sentence with marks around a part of it', async () => {
  const source = 'The designer hid a constellation of amber buttons beneath the midnight collar.', none = async () => ({ paraphrases: [], credit: '' }) as never;
  const a = await overlap({ source, text: 'The designer hid “a constellation of amber buttons” beneath the midnight collar.', author: 'Tessa Vale' }, none); expect(a.answer).toMatch(/^No, this is not a proper acknowledgement.*Tessa Vale.*all equal words in quotation marks/); expect(a.paraphrases).toEqual([]);
});
it('counts the overdue days and their credit', () => {
  const q = (d: string, x = '') => overdueDays(`The florist shall collect all vases within three calendar days after the banquet. Each overdue calendar day earns the venue a $15 credit.${x} The banquet ended on 27 December 2026, and the florist collected the vases on ${d}.`);
  expect(q('1 January 2027')).toMatchObject({ days: 2, sum: 30 }); expect(q('30 December 2026')).toMatchObject({ days: 0, sum: 0 }); expect(q('1 January 2027', ' The credit is capped at $20.')).toBeNull();
});
it('keeps a clear short phrase and doubts one in noise', async () => {
  const bytes = new Uint8Array(200); bytes.set(new TextEncoder().encode('ID3')); const load = (async () => ({ bytes, type: 'audio/mpeg', cut: false, url: 'https://example.com/a.mp3' })) as never;
  const q = (text: string, sure: number) => speech({ audio: 'https://example.com/a.mp3' }, { run: async () => ({ text, segments: [{ start: 0, end: 4, text, avg_logprob: sure, no_speech_prob: 0.01 }], transcription_info: { language: 'en', duration: 4 } }) } as never, load);
  expect((await q('Thank you.', -0.1)).status).toBe('transcribed'); expect((await q('Thank you.', -0.9)).status).toBe('no_clear_speech'); expect((await q('You', -0.1)).status).toBe('no_clear_speech');
});
