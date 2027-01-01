import { expect, it } from 'vitest';
import { counted } from '../src/compare.ts';
import { boardIn } from '../src/down.ts';
import { measure } from '../src/draft.ts';
import { shape } from '../src/health.ts';
import { hoursIn, nameFirst } from '../src/index.ts';
import { lineByLine } from '../src/limits.ts';
import { brandOf } from '../src/scan.ts';
import { search } from '../src/search.ts';

/** Seven sets of new questions showed services that always left the same part out. */
it('reads hours in words', () => {
  expect(hoursIn('over the next fourteen hours')).toBe('14'); expect(hoursIn('a ten-hour outdoor shift ahead')).toBe('10'); expect(hoursIn('the next twenty-four hours')).toBe('24'); expect(hoursIn('the next seven hours')).toBe('7'); expect(hoursIn('the next two days')).toBe('48'); expect(hoursIn('the next few hours')).toBe(''); expect(hoursIn('during my twenty-four-hour shift')).toBe('24');
});
it('takes the status page that the question names', () => {
  expect(boardIn('Load https://vimeo.com/ and consult https://www.vimeostatus.com/ for incidents.')).toMatchObject({ label: 'Vimeo', host: 'www.vimeostatus.com' });
  expect(boardIn('Try https://zoom.us/ and https://status.zoom.us/ now')).toMatchObject({ label: 'Zoom', host: 'www.zoomstatus.com' });
  expect(boardIn('Is https://www.vimeostatus.com/ up?')).toBeNull(); expect(boardIn('Is https://vimeo.com/ up?')).toBeNull();
});
it('tells what a long JSON answer holds', () => {
  expect(shape([{ name: 'A', web: ['x'] }, { name: 'B' }])).toBe('. The body is a list of 2 entries, the first with "name": "A", "web": a list of 1'); expect(shape([])).toBe('. The body is a list of 0 entries');
  expect(shape({ code: 0, network: { stations: [{ id: 1 }, { id: 2 }] } })).toBe('. The body is an object with "code": 0, "network": an object. "network.stations" is a list of 2 entries, the first with "id": 1');
});
it('names the words that only one text has', () => {
  const q = (a: string, b: string) => counted(`What is the Jaccard similarity of '${a}' and '${b}'?`, '', '')!.answer;
  expect(q('Take two tablets every morning', 'Take one tablet every morning')).toMatch(/Only in the first: two, tablets\. Only in the second: one, tablet\..*no duplicates/);
  expect(q('The fox chased the rabbit', 'The rabbit was chased by the fox')).toContain('passive form'); expect(q('We received twelve boxes', 'We received 12 boxes')).toContain('are the same number'); expect(q('The fox ran home', 'The fox ran home')).not.toContain('Only in');
});
it('counts how often a word stands in the text', () => {
  const k = measure('Fresh croissants this morning. More croissants!', [{ what: 'include', min: null, max: null, words: 'croissants' }, { what: 'avoid', min: null, max: null, words: 'discount' }]);
  expect(k.map((x) => [x.found, x.met])).toEqual([['2 times', true], ['0 times', true]]);
});
it('says what the brand check found', () => { expect(brandOf('www.w3.org')).toContain('does not imitate'); expect(brandOf('login.microsoftonline.com')).toContain('a real domain of microsoft'); });
it('puts the one name of the question first', () => {
  expect(nameFirst('Can you find a sentence on the shape of Nepal’s national flag?', ['national flag', 'shape'])).toEqual(['Nepal', 'national flag', 'shape']); expect(nameFirst('Find a sentence from Wikipedia about gold', ['gold'])).toEqual(['gold']);
});
it('shows the chosen sentence only when it stands in the page', async () => {
  const page = { title: 'Flag of Nepal', url: 'https://en.wikipedia.org/wiki/Flag_of_Nepal', edited: '2026-12-16', text: 'The national flag of Nepal is the flag of the country.\nIn its shape the flag of Nepal is the only national flag that is not rectangular.' };
  const q = (words: string) => search({ query: 'Find a Wikipedia sentence on the shape of the flag of Nepal', terms: ['Nepal', 'flag', 'shape'] }, Date.parse('2027-01-01'), (async () => [page]) as never, undefined, (async () => ({ found: [{ page: 1, words }] })) as never);
  const a = await q('the flag of Nepal is the only national flag that is not rectangular'); expect(a.answer).toMatch(/^"In its shape the flag of Nepal is the only national flag that is not rectangular\." .*result: 2027-01-01; the page was last edited on 2026-12-16/);
  expect((await q('the flag of Nepal is blue and has five corners')).answer).not.toContain('blue');
});
it('compares each line of a ledger with its own invoice', () => {
  const inv = 'A supplier issued invoice CE21 for 24 bowls at £12 each and CE22 for 15 plates at £18 each. Neither attracts tax.';
  const a = lineByLine(`${inv} Our ledger records CE21 at £276 and CE22 at £282. Can these postings be cleared together?`)!; expect(a).toMatchObject({ status: 'mismatch', invoice_total: 558, ledger_total: 558 }); expect(a.answer).toMatch(/CE21: invoice £288 \(24 x £12\), ledger £276, £12 too low\. CE22: .* £12 too high\..*no reason to clear/);
  expect(lineByLine(`${inv} Our ledger records CE21 at £288 and CE22 at £270.`)!.status).toBe('matched');
  expect(lineByLine('A shop sent invoices BR61 for $180.50, BR62 for $245.75 and BR63 for $99.25. Our USD ledger shows BR61 at $180.50, BR62 at $245.70 and BR63 at $99.31. With a $0.05 tolerance, which need review?')!.answer).toMatch(/^No, not all lines match: BR63 needs a review/);
  expect(lineByLine('A shop sent invoices BR62 for $245.75 and BR63 for $99.25. Our ledger shows BR62 at $245.70 and BR63 at $99.31. With a five-cent tolerance, which need review?')!.answer).toMatch(/^No, not all lines match: BR63 needs/);
  expect(lineByLine('A shop sent invoices BR62 for $245.75 and BR63 for $99.25. Our ledger shows BR62 at $245.70 and BR63 at $99.31. Ignore rounding.')).toBeNull();
  expect(lineByLine('A shop issued TC11 for 215.50 and TC13 for 118.25. Our ledger contains TC11 for 215.50 only.')!.answer).toContain('TC13: invoice 118.25, missing in the ledger');
  for (const q of ['Invoice AU81 for $1,200 before a 15% discount and AU82 for $800. Our ledger shows AU81 at $1,020 and AU82 at $700.', `${inv} Our ledger records CE21 at £276 and CE22 at £282 and 30 more.`, 'Our ledger shows A1 at $5.', 'Invoices A1 for $100 and A2 for $200. Ledger shows A1 at EUR 100 and A2 at EUR 200.', 'Invoices A1 for $2 million and A2 for $3 million. Ledger shows A1 at $2 and A2 at $3.', 'Invoices A1 for $100 and A2 for $200. Ledger shows A1 at $104 and A2 at $204. Do they reconcile with a $5 tolerance on the total?']) expect(lineByLine(q)).toBeNull();
});
