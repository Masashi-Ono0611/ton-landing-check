import { fitsLink } from '../src/news.ts';
import { described } from '../src/txrisk.ts';
import { inTurn, liveness } from '../src/liveness.ts';
import { readFileSync } from 'node:fs';
import { carrier } from '../src/policies.ts';
import { spot } from '../src/packages.ts';
import { inUtc } from '../src/lock.ts';
import { bothWords, headOf } from '../src/news.ts';
import { clauseDue } from '../src/clause.ts';
import { inSentences } from '../src/wiki.ts';
import { sightAt, sightIn } from '../src/sight.ts';
import { turnover } from '../src/business.ts';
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
  // The fact stands in the start of the page, and the part that fits the words best does not hold it.
  const b = await search({ query: 'Find a Wikipedia sentence that names the architect of the Opera House', terms: ['Opera House', 'architect'] }, Date.parse('2027-01-01'), (async () => [{ title: 'Opera House', url: 'https://en.wikipedia.org/wiki/Opera_House', text: 'The Opera House has an architect and many halls.', start: 'The Opera House stands at the harbour.\nDesigned by a Danish master, it was opened in 1973.' }]) as never, undefined, (async () => ({ found: [{ page: 1, words: 'Designed by a Danish master, it was opened in 1973.' }] })) as never); expect(b.answer).toMatch(/^"Designed by a Danish master/);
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

it('a temperature is for the sight, and not for the middle of its city', async () => {
  expect(sightIn('I am visiting the Acropolis in Athens, Greece. How warm is it?')).toBe('Acropolis, Athens, Greece');
  expect(sightIn('a walking tour at Plaza Mayor in Madrid, Spain. How warm')).toBe('Plaza Mayor, Madrid, Spain');
  for (const q of ['the temperature in Paris, France', 'the weather in January in Oslo', 'What is the temperature in New York in Celsius?']) expect(sightIn(q)).toBeNull();
  const page = (index: number, title: string, lat = 51.5194, dim = '1000') => ({ index, title, extract: 'A museum in London.', coordinates: [{ lat, lon: -0.1269, dim, globe: 'earth' }] }), at = (...pages: ReturnType<typeof page>[]) => sightAt('British Museum, London, England', async () => ({ query: { pages } }));
  expect(await at(page(1, 'London'), page(2, 'British Museum'))).toMatchObject({ title: 'British Museum', lat: 51.5194 });
  // Another museum, a wide area, or no answer: no point is taken.
  expect(await at(page(1, 'London'), page(3, 'Jewish Museum London'))).toBeNull(); expect(await at(page(1, 'British Museum', 51.5, '20000'))).toBeNull(); expect(await sightAt('British Museum, London', async () => null)).toBeNull(); expect(await sightAt('British Museum, Las Vegas', async () => ({ query: { pages: [page(1, 'British Museum')] } }))).toBeNull();
});

it('the revenue has its year and its currency, or it is not shown', () => {
  const c = (amount: string, year: string, unit = 'Q4917', rank = 'normal') => ({ rank, mainsnak: { datavalue: { value: { amount, unit: `http://www.wikidata.org/entity/${unit}` } } }, qualifiers: year ? { P585: [{ datavalue: { value: { time: `+${year}-00-00T00:00:00Z` } } }] } : {} }), of = (...P2139: unknown[]) => turnover({ claims: { P2139 } } as never);
  expect(of(c('+391035000000', '2024'), c('+416161000000', '2025'))).toMatchObject({ amount: 416161000000, currency: 'USD', year: '2025', say: 'USD 416.16 billion (2025)' });
  expect(of(c('+12868000000', '2020'))!.say).toContain('which is old');
  expect(of(c('+5', ''))).toBeNull(); expect(of(c('+5000000', '2025', 'Q1'))).toBeNull(); expect(of()).toBeNull();
  // The value of a quarter is not that of a year.
  const on = (amount: string, time: string) => ({ rank: 'normal', mainsnak: { datavalue: { value: { amount, unit: 'http://www.wikidata.org/entity/Q4917' } } }, qualifiers: { P585: [{ datavalue: { value: { time, precision: 11 } } }] } });
  expect(of(c('+4000000000', '2025'), on('+1000000000', '+2026-03-31T00:00:00Z'))!.year).toBe('2025'); expect(of(on('+100000000', '+2025-03-31T00:00:00Z'), on('+110000000', '+2026-03-31T00:00:00Z'))).toBeNull();
  // Two values for one year that do not agree.
  expect(of(c('+100000000', '2025'), c('+150000000', '2025'))).toBeNull();
});

it('the day, the delay and the sum of a clause are calculated, and the clause is quoted', () => {
  const a = clauseDue("What compensation follows? 'The florist shall collect all rented vases within three calendar days after the banquet. Each overdue calendar day earns the venue a $15 credit.' The banquet ended on 27 December 2026, and the florist collected the vases on 1 January 2027.")!;
  expect(a).toMatchObject({ status: 'missed', due_date: '2026-12-30', days_late: 2, amount: 30 }); expect(a.answer).toContain('"The florist shall collect all rented vases within three calendar days after the banquet."');
  expect(clauseDue("Did the caterer satisfy this agreement? 'The caterer shall provide the final menu at least five calendar days before the reception. Failure requires a free dessert course.' The reception took place on 30 December 2026, and the menu arrived on 25 December 2026.")).toMatchObject({ status: 'met', days_late: 0, amount: null });
  expect(clauseDue("Did the designer earn the full fee? 'The designer shall submit the sketches by 18 December 2026. Each calendar day of delay reduces the agreed fee by $45.' The agreed fee was $900 and the sketches arrived on 21 December 2026.")!.answer).toContain('$900 less $135 leaves $765');
  // The act must be that of the duty, a comma can be a decimal sign, and a bonus for an early day is no fee for a late one.
  for (const q of ['"The tenant shall pay the rent by 10 January 2027." The tenant signed the lease on 8 January 2027. Was the rent paid on time?', '"The supplier shall deliver by 10 January 2027. Each late day costs €12,50." The supplier delivered on 12 January 2027. How much is due?', '"The supplier shall deliver by 10 January 2027. A $100 bonus applies for each day early." The supplier delivered on 13 January 2027.']) expect(clauseDue(q)).toBeNull();
  const more = clauseDue('"The contractor shall finish the roof by 10 January 2027. The contractor must also supply a warranty." The contractor finished the roof on 9 January 2027. Is a warranty required?')!; expect(more.status).toBe('met'); expect(more.answer).toContain('holds in any case: "The contractor must also supply a warranty."');
  expect(clauseDue("How many days late was the inspection? 'The inspector must examine the machinery within eight calendar days after installation. A late inspection requires a second examination.' Installation occurred on 19 December 2026 and inspection on 29 December 2026.")).toMatchObject({ days_late: 2 });
  // Working days, an exception, a reminder, or an act that did not happen: no calculation.
  for (const q of ["'The florist shall collect the vases within three business days after the banquet.' The banquet ended on 27 December 2026, and the florist collected the vases on 1 January 2027.", "'The florist shall collect the vases within three days after the banquet, unless it snows.' The banquet ended on 27 December 2026, and the florist collected the vases on 1 January 2027.", "'The florist shall collect the vases within three days after the banquet.' The banquet ended on 27 December 2026, and the florist had not collected the vases on 1 January 2027.", "'The florist shall collect the vases within three days after the banquet.' The banquet ended on 27 December 2026, and the bill was paid on 1 January 2027."]) expect(clauseDue(q)).toBeNull();
});

it('a sentence does not end at U.S.', () => { expect(inSentences('She was appointed as the U.S. Ambassador to France in 2021. He left.')).toEqual(['She was appointed as the U.S. Ambassador to France in 2021.', 'He left.']); });

it('news: the two words of the question, and the headline of the page itself', () => {
  expect(bothWords('For a renewable energy briefing, what recent reporting includes both offshore and wind? Please return')).toBe('offshore wind');
  expect(bothWords('which recently indexed reports feature both “skiing” and “World Cup”? Could you')).toBe('skiing World Cup');
  expect(bothWords('Both sides met and talked about the war.')).toBeNull(); expect(bothWords('news about Japan')).toBeNull();
  expect(headOf('<head><title>x | BBC</title><meta data-rh="true" content="Canal to cap ships &amp; fees due to drought" property="og:title"/></head>')).toBe('Canal to cap ships & fees due to drought');
  expect(headOf('<title>Just a moment...</title>')).toBeNull(); expect(headOf('<title>Reuters</title>')).toBeNull(); expect(headOf('<p>no title here at all</p>')).toBeNull();
});

it('the faults of a fourteenth unseen set', () => {
  const face = 'Pickup requires liveness above 0.90 and facial similarity of at least 0.88. The respective scores are 0.90 and 0.92. Image quality passed.', a = liveness({ question: face });
  expect(a.answer).toContain('failed: the score must be above the limit'); expect(a.answer).toMatch(/face match 0\.92 against a limit of 0\.88: passed/); expect(a.face_match).toBe(true); expect(a.live).toBe(false);
  expect(liveness({ question: face.replace('0.90 and 0.92', '0.91 and 0.87') })).toMatchObject({ live: true, face_match: false }); expect(inTurn('Liveness 0.95, face match 0.9.')).toBe('Liveness 0.95, face match 0.9.');
  expect(spot('A maintenance audit found the npm package moment pinned to 2.29.3 in our scheduling software.')).toBe('npm:moment@2.29.3');
  // Morocco moved to UTC+0 for good on 20 September 2026 (tz database 2026), so its wall clock is UTC.
  const t = inUtc('A camel caravan tour in Marrakech holds my place until 17:25 local time on 1 January 2027 and guarantees the price until 16:50 local time. It is 15:20 UTC that day.'); expect(t).toMatch(/17:25 UTC/); expect(t).toMatch(/16:50 UTC/);
  const k = inUtc('A tour in Kyoto holds my place until 17:25 local time on 1 January 2027 and guarantees the price until 16:50 local time.'); expect(k).toMatch(/08:25 UTC/); expect(k).toMatch(/07:50 UTC/);
});

it('what the second reading of set fourteen found', () => {
  expect(liveness({ question: 'We require liveness at least 0.90 and similarity at least 0.80. The image quality scores are 0.95 and 0.98. Liveness score 0.45, face match score 0.76. Did I pass?' }).answer).not.toMatch(/^Pass/);
  expect(liveness({ question: 'We require liveness at least 90% and similarity at least 80%. The respective scores are 95% and 0.85%. Did I pass?' }).answer).not.toMatch(/^Pass/);
  expect(headOf('<title>This article is no longer available</title>')).toBeNull(); expect(headOf('<title>Airbus wins a large order from Vietnam</title>')).toBe('Airbus wins a large order from Vietnam');
  const u = 'https://example.com/2027/01/airbus-wins-large-order-vietnam'; expect(fitsLink('Airbus wins a large order from Vietnam', u)).toBe(true); expect(fitsLink('Choose your region and language', u)).toBe(false); expect(fitsLink('Anything at all here', 'https://example.com/a/123456')).toBe(true);
});

it('a denial is no sign of structuring', () => {
  const sign = /get past monitoring/; expect(described('The customer did not try to avoid reporting this payment.').some((x) => sign.test(x.why))).toBe(false);
  expect(described('A processor divides one salary into twelve transfers to avoid transaction monitoring.').some((x) => sign.test(x.why))).toBe(true);
  expect(described('No rush, the sender wants to avoid reporting.').some((x) => sign.test(x.why))).toBe(true);
});

it('a service names its carrier, and two towns of one country are domestic', () => {
  const cities = JSON.parse(readFileSync(new URL('../yaml/cities.json', import.meta.url), 'utf8')), ask = (question: string, name: string, area: string) => carrier({ carrier: name, area, question }, cities);
  expect(ask('Can I send a box of 60 x 40 x 30 cm and 9 kg by Yu-Pack from Kobe to Nara?', 'Yu-Pack', 'Kobe to Nara').status).toBe('served');
  expect(ask('Will Japan Post take a box of 160 x 20 x 15 cm and 6 kg by Yu-Pack from Osaka to Sendai?', 'Yu-Pack', 'Osaka to Sendai').answer).toContain('add up to 195 cm');
  expect(ask('Does USPS Priority Mail go from Boston to London?', 'USPS Priority Mail', 'Boston to London').status).not.toBe('served'); expect(ask('Does Blue Dart go to Pune?', 'Blue Dart', 'Pune').status).toBe('carrier_not_known');
});

it('reads the length of a period, not the start of another word', async () => {
  const { lengthOf } = await import('../src/uptime.ts');
  expect(lengthOf('12 continuous days with two separate outages').minutes).toBe(12 * 1440);
  expect(lengthOf('two separate outages, marked partial').label).toBe('a month of 30 days'); expect(lengthOf('September 2026').minutes).toBe(30 * 1440); expect(lengthOf('1 calendar month, February 2024').minutes).toBe(29 * 1440); expect(lengthOf('10 calendar days').minutes).toBe(10 * 1440); expect(lengthOf('sept 2026').minutes).toBe(30 * 1440); expect(lengthOf('March 2026').minutes).toBe(31 * 1440); expect(lengthOf('July 2026').minutes).toBe(31 * 1440);
});
it('a listed person is found when one more given name is written, and a stranger is not', async () => {
  const { sanctions } = await import('../src/sanctions.ts'), lists = JSON.parse(readFileSync(new URL('../yaml/lists.json', import.meta.url), 'utf8'));
  const ask = (name: string) => sanctions({ name, list: 'OFAC SDN', question: '' }, lists, Date.parse('2027-01-01'));
  expect(ask('Joaquín Archivaldo Guzmán Loera').status).toBe('similar_name_listed'); expect(ask('Joaquín Archivaldo Guzmán Loera').answer).toContain('leaves out one of the names');
  expect(ask('Joaquin Pedro Martinez Loera').status).not.toBe('similar_name_listed');
});
it('the hash of a tiny text is no malware', async () => {
  const { hash } = await import('../src/hash.ts');
  expect((await hash({ indicator: '7110eda4d09e062aa5e4a390b0a572ac0d2c0220' }, async () => ({ KnownMalicious: 'x' }))).status).toBe('known_text');
});
it('an unclaimed letter is not delivered', async () => {
  const { after } = await import('../src/asks.ts'), a = { status: 'x', answer: 'The number is valid.' };
  expect(after('/parcel', 'Will my parcel be returned to sender if I miss delivery?', a).answer).toBe(a.answer); expect(after('/parcel', 'The letter was marked unclaimed on 31 December. Was it delivered?', a).answer).toMatch(/^No, .*that is no delivery/);
  const { toldEvents } = await import('../src/parcel.ts');
  expect(toldEvents('It was accepted on 21 December and marked unclaimed on 31 December.')).toMatchObject({ last: 'not collected by the receiver', done: false });
});

it('two words that turn a condition around make no equivalent texts', async () => {
  const { counted } = await import('../src/compare.ts'), ask = (x: string, y: string) => counted('What is the Jaccard similarity of the distinct words?', x, y)?.answer ?? '';
  expect(ask('Permission is required unless the work is public', 'Permission is required if the work is public')).toContain('not equivalent'); expect(ask('The red work is public', 'The blue work is public')).not.toContain('not equivalent'); expect(ask('Alice arrived before Bob', 'Bob arrived after Alice')).not.toContain('not equivalent');
});
it('a parcel that came back and was then signed for is not called undelivered', async () => {
  const { toldEvents } = await import('../src/parcel.ts');
  expect(toldEvents('It was returned to sender, then signed for by the recipient.')?.done).toBe(true); expect(toldEvents('It was not picked up by the courier.')?.last ?? '').not.toContain('receiver');
});
it('each calendar month is measured alone', async () => {
  const { monthsApart, missingInclude } = await import('../src/apart.ts');
  const a = monthsApart('A contract requires 99.9% for each calendar month. February 2026 had 41 minutes of downtime and March had 42 minutes. Did each month meet it?')!;
  expect(a.status).toBe('missed'); expect(a.answer).toMatch(/^Not each month: February 2026 missed/); expect(a.answer).toContain('allows 44.64 minutes');
  expect(monthsApart('We need 99.9%. February 2026 had 41 minutes of downtime in total.')).toBeNull(); expect(monthsApart('We need 99.9%. In May 2026 we had 10 minutes and 5 minutes of maintenance.')).toBeNull();
  const q = "Our SPF policy is 'v=spf1 include:example.org -all'. The DNS query for example.org returns no SPF record. Should the receiver go on to -all?";
  expect(missingInclude(q)).toMatchObject({ status: 'permerror', include: 'example.org' }); expect(missingInclude("Is 'v=spf1 include:example.org -all' right?")).toBeNull();
});
it('reads the days before a named day, and the hour of a town', async () => {
  const { span } = await import('../src/news.ts'), now = Date.parse('2027-01-01T05:00:00Z'), iso = (n: number) => new Date(n).toISOString().slice(0, 10);
  const s = span('On 1 January 2027, decisions over the preceding three calendar days including today', now, 3); expect([iso(s.from), iso(s.to)]).toEqual(['2026-12-30', '2027-01-01']);
  const one = span('What happened on 30 December 2026?', now, 3); expect([iso(one.from), iso(one.to)]).toEqual(['2026-12-30', '2026-12-30']);
});
it('a logbook is the original of a line in a documentary', async () => {
  const { compared } = await import('../src/twins.ts');
  expect(compared("A film attributes this line to a pilot's logbook. Logbook: 'We crossed the narrow valley at sunrise in light rain.' Documentary: 'We crossed the valley safely at sunrise in heavy rain.' Is it exact?")?.original_text).toContain('narrow valley');
});
it('does not answer for uptime, for months together or for another domain', async () => {
  const { monthsApart, missingInclude } = await import('../src/apart.ts'), { span } = await import('../src/news.ts');
  expect(monthsApart('In 2026, February had 10 minutes of uptime and March had 20 minutes of uptime. Did each meet 99.9% availability and not go down?')).toBeNull();
  expect(monthsApart('In 2026, February had 60 minutes of downtime and March had 10 minutes of downtime. Did we meet 99.9% uptime measured over both months combined?')).toBeNull();
  expect(monthsApart('In 2026, February had 60 minutes of downtime and March had 10 minutes of downtime. Did we meet 99.9%?')).toBeNull();
  expect(missingInclude('Our record is `v=spf1 include:vendor.example -all`. vendor.example publishes `v=spf1 +all`. Another domain, legacy.example, has no SPF record. What is our SPF result?')).toBeNull();
  const now = Date.parse('2027-01-01T05:00:00Z'), iso = (n: number) => new Date(n).toISOString().slice(0, 10);
  for (const t of ['the preceding three days before January 10, 2026', 'the three days preceding January 10, 2026', 'the 3 days before January 10, 2026']) { const s = span(`What happened in ${t}?`, now, 3); expect([iso(s.from), iso(s.to)]).toEqual(['2026-01-07', '2026-01-09']); }
});
it('reads the kind of time, the half of the day and the side of the original', async () => {
  const { monthsApart } = await import('../src/apart.ts'), { inUtc } = await import('../src/lock.ts'), { compared } = await import('../src/twins.ts');
  expect(monthsApart('In 2025, February had 30 minutes of downtime per day and March had 20 minutes of downtime per day. Did each month meet 99.9% uptime?')).toBeNull();
  expect(monthsApart('In 2025, February had 2 hours of slow responses but zero downtime and March had 10 minutes of downtime. Did each month meet 99.9% uptime?')).toBeNull();
  expect(monthsApart('In 2025, February had 2 hours of errors and March had 10 minutes of downtime. Did each month meet 99.9% uptime?')).toBeNull();
  const t = inUtc('It is now 11:00 local time on 5 January 2026 in London. My fare hold expires at 2:00 that afternoon.'); expect(t).toContain('14:00'); expect(t).not.toMatch(/(?<!1)2:00/);
  expect(compared('Does the museum guide reproduce the plaque accurately? Plaque: "Visitors must not feed animals." Guide: "Visitors must feed animals."')?.answer ?? '').not.toMatch(/"not" was added/);
});
