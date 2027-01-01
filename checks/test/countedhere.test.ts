import { expect, it } from 'vitest';
import { allowance } from '../src/asks.ts';
import { counted } from '../src/compare.ts';
import { hash } from '../src/hash.ts';
import { lock } from '../src/lock.ts';
import { signs } from '../src/signup.ts';
import { choose, shares, wanted } from '../src/draft.ts';
import { countryOf } from '../src/place.ts';
import { atom } from '../src/papers.ts';
import { smallParcel } from '../src/told.ts';
import { perHour } from '../src/weather.ts';

it('zones of Australia by their full name', () => {
  const q = (z: string) => lock({ question: `A tour holds my seat until 17:35 ${z} on 1 January 2027, with the price guaranteed until 18:10 that day. It is 07:10 UTC and my ticket is not issued. When must I act?` }).answer;
  expect(q('Australian Western Standard Time')).toMatch(/until 2027-01-01 09:35 UTC \(17:35 AWST\).*until 2027-01-01 10:10 UTC/); expect(q('Australian Central Standard Time')).toMatch(/until 2027-01-01 08:05 UTC/);
});
it('"40 by 30 by 14 cm" is a size', () => {
  expect(smallParcel('Can Royal Mail carry this as a small parcel? It weighs 1.2 kg and measures 40 by 30 by 14 cm.')?.status).toBe('served');
  expect(smallParcel('Can Royal Mail carry this as a small parcel? It weighs 1.2 kg and measures 50 by 30 by 14 cm.')?.status).toBe('outside_limits');
});
it('equal words in another order are no equal texts', () => {
  const q = (b: string) => counted(`What is the Jaccard similarity of 'The ferry sails from Dover to Calais' and '${b}'?`, '', '')!.answer;
  expect(q('The ferry sails from Calais to Dover')).toMatch(/^1\.?0*.*from dover to calais, the other from calais to dover/); expect(q('From Dover to Calais sails the ferry')).toMatch(/another order/); expect(q('The ferry sails from Dover to Calais')).not.toMatch(/order|direction/);
});
it('a reward that comes in needs no approval', () => {
  const s = 'A rewards site asks me to authorize an ERC-20 approve call for exactly 900 DAI, although claiming requires no payment and the website promises to send me 15 DAI.';
  expect(allowance(s)?.answer).toMatch(/^High risk: do not sign it/); expect(allowance("The merchant says 'approve 1000 USDC and pay us 100 USDC'.")?.allowance_left).toBe(900); expect(allowance('I approve 900 DAI and then send 15 DAI to the shop.')?.allowance_left).toBe(885);
});
it('one device with many names', () => {
  expect(signs('the same device submitted applications under eleven different names within an hour').length).toBeGreaterThan(0); expect(signs('the same device submitted applications under one name')).toEqual([]);
});
it('a limit for one hour is held against the wettest hour', () => {
  const most = { a: Date.UTC(2027, 0, 2, 22), mm: 0.4 }, q = 'Is more than 5 mm of rain predicted in any single hour?';
  expect(perHour(q, most, 'Australia/Brisbane')).toBe('No: the wettest hour of this window begins at 08:00 local time with 0.4 mm, which is not more than 5 mm. '); expect(perHour(q, { ...most, mm: 6 })).toMatch(/^Yes: .*22:00 UTC with 6 mm, which is more than 5 mm/); expect(perHour('Is more than 5 mm of rain predicted for the day?', most)).toBe(''); expect(perHour(q, null)).toBe(''); expect(perHour('At least 5 mm of rain each hour?', { ...most, mm: 6 })).toBe('');
});
it('once per paragraph is not once', () => {
  const d = [{ what: 'include', min: null, max: null, words: 'safety' }], f = (o: string) => wanted(d, o)[0]!.what;
  expect(f("Write three paragraphs. Use 'safety' exactly once per paragraph.")).toBe('include'); expect(f("Use 'safety' once each paragraph.")).toBe('include'); expect(f("Use 'safety' exactly once.")).toBe('times');
});
it('the Republic of Korea is a country', () => { expect(countryOf('Republic of Korea')).toBe('KR'); });
it('the day on which a preprint was submitted is kept', () => {
  const xml = '<feed><entry><id>http://arxiv.org/abs/1412.6980v9</id><published>2014-12-22T13:54:29Z</published><title>Adam: A Method for Stochastic Optimization</title><author><name>Diederik P. Kingma</name></author></entry></feed>';
  expect(atom(xml)[0]!.submitted).toBe('2014-12-22');
});
it('the list is asked too when the hash is of a tiny text', async () => {
  const sha = '6b86b273ff34fce19d6b804eff5a3f5747ada4eaa22f1d49c01e52ddb7875b4b';
  expect((await hash({ indicator: sha }, async () => ({ 'SHA-256': sha.toUpperCase(), KnownMalicious: 'malshare.com' }))).answer).toMatch(/^CIRCL hashlookup has a record of it\. .*"KnownMalicious" with the source malshare\.com\. Reputation label: "flagged by one source, not confirmed"/);
  expect((await hash({ indicator: sha }, async () => { throw new Error('down'); })).answer).toMatch(/gave no usable answer/); expect((await hash({ indicator: sha }, async () => ({ message: 'Non existing' }))).answer).toMatch(/has no record of this hash/);
});
it('the words of an order are shared out among its sentences', () => {
  expect(shares('Use exactly 39 words in three sentences.')).toEqual([13, 13, 13]); expect(shares('Use exactly 23 words across two sentences.')).toEqual([12, 11]);
  expect([shares('Use exactly 39 words.'), shares('Three sentences, exactly 12 words each.'), shares('Exactly 6 words in two sentences.')]).toEqual([null, null, null]);
  for (const t of ['no more than three sentences', 'up to three sentences', 'two or three sentences', '2-3 sentences', 'three sentences or fewer', 'at most three sentences']) expect(shares(`Write a slogan in exactly 12 words and ${t}.`), t).toBeNull();
});
it('picks the versions of the sentences that add up', () => {
  const v = [['One two three.', 'One two.'], ['Four five six.', 'Four snow five six seven.']];
  expect(choose(v, 5, () => true)).toBe('One two. Four five six.'); expect(choose(v, 7, (t) => !t.includes('snow'))).toBeNull(); expect(choose(v, 9, () => true)).toBeNull(); expect(choose([[], ['A b.']], 2, () => true)).toBeNull();
});
