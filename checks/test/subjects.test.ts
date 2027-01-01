import { afterEach, describe, expect, it, vi } from 'vitest';
import { companyIn, lowerFirm } from '../src/asked.ts';
import { readRecord } from '../src/cve.ts';
import { evidence, heart, topics } from '../src/evidence.ts';
import { inner, shape, withoutFields } from '../src/health.ts';
import { coinIn, countriesIn, figuresIn, nameFirst, topicOf } from '../src/index.ts';
import { asks, offered } from '../src/landing.ts';
import { eitherOf, forgetNews, headlines, newsTopic, pick, span, type Item } from '../src/news.ts';
import { carrier, delivery, thingIn, unheld } from '../src/policies.ts';
import { coin } from '../src/price.ts';
import { surplus } from '../src/reserves.ts';
import { introLine, search, wholeSubject } from '../src/search.ts';
import { described, splitPay } from '../src/txrisk.ts';
import { nearest } from '../src/weather.ts';

const NOW = Date.parse('2027-01-01T10:00:00Z'), H = 3_600_000;
const at = (text: string): Item => ({ day: '2026-12-31', category: 'Disasters', story: '', text, url: `https://a.example/${text.length}`, paper: 'A' });
afterEach(() => vi.unstubAllGlobals());

describe('/evidence: the subject, and only papers on it', () => {
  it('takes the thing and its effect, without who asks and the kind of study', () => {
    expect(topics('For an environmental science dissertation, which systematic reviews and field experiments investigate whether green roofs reduce stormwater runoff? Please supply each link.')).toEqual(['green', 'roofs', 'stormwater', 'runoff']);
    expect(topics('For a nursing thesis, which studies examine whether music therapy lowers anxiety before surgery?')).toEqual(['music', 'therapy', 'anxiety', 'surgery']);
    expect(topics('Our council needs to know: do speed bumps lower pedestrian injuries?')).toEqual(['bumps', 'pedestrian', 'injuries']);
    expect(topics('For a report on coffee, which trials tested sleep?')).toEqual(['coffee', 'sleep']);
    expect(heart('Which trials test whether cover crops cut nitrate leaching?')).toEqual(['cover', 'crops']); expect(heart('What is known about sleep?')).toEqual([]);
  });
  it('shows no paper that leaves out the thing that is asked about', async () => {
    const paper = (title: string, abstractText: string) => ({ title, abstractText, pubYear: '2024', citedByCount: 32, doi: `10.1/${title.length}`, pubTypeList: { pubType: ['systematic review'] }, source: 'MED', id: '1' });
    vi.stubGlobal('fetch', vi.fn(async (u: string | URL | Request) => (String(u instanceof Request ? u.url : u).includes('arxiv.org') ? new Response('<feed></feed>') : Response.json({ hitCount: 2, resultList: { result: [paper('Programs to improve the nursing work environment', 'Conclusions: Changes to the environment of nurses raise job satisfaction in this field.'), paper('Permeable pavement and stormwater', 'Conclusions: Permeable pavement reduces stormwater runoff in cities by a large part.')] } }))));
    const a = await evidence({ question: 'Which systematic reviews investigate whether green roofs reduce stormwater runoff?' }); expect(a.status).toBe('none_found'); expect(a.answer).not.toContain('nursing');
  });
});

describe('/registry: a name with a small first letter', () => {
  it('finds it in front of its legal form', () => {
    expect(companyIn('Our team needs to identify adidas AG, incorporated in Germany. Could you retrieve its GLEIF entry?').name).toBe('adidas AG');
    expect(companyIn('Could you check whether easyJet plc is still active in the register today?').name).toBe('easyJet plc'); expect(lowerFirm('Look up bet365 Group Limited and its LEI now')).toBe('bet365 Group Limited'); expect(companyIn('Retrieve the entry of eBay Inc. and give its legal address.').name).toBe('eBay Inc');
  });
  it('takes no plain word and no two names', () => {
    for (const s of ['Is a German AG the same kind of company as a private limited one?', 'we want to identify Siemens AG now', 'what is the difference between an Ltd and a plc', 'Compare adidas AG with innogy SE by their register status']) expect(lowerFirm(s), s).toBeNull();
    expect(companyIn('We want to identify Siemens AG and its LEI status now.').name).toBe('Siemens AG');
  });
});

describe('/search: a subject without a capital letter', () => {
  it('reads it from the words in front of the request', () => {
    expect(topicOf('Our sports club is preparing a display about the origins of basketball. Can you locate an English Wikipedia sentence naming the person who invented the sport and the year, with its page URL?')[0]).toBe('Basketball');
    expect(topicOf('For a school quiz about penicillin, can you find a Wikipedia sentence stating who discovered it and the year?')[0]).toBe('Penicillin');
    expect(nameFirst('locate an English Wikipedia sentence', ['Basketball'])).toEqual(['Basketball']);
  });
  it('is silent without one, or with two', () => { for (const q of ['Can you locate an English Wikipedia sentence that names the person who invented the sport and the year?', 'I write about chess and I read about tennis. Find a Wikipedia sentence naming the inventor.']) expect(topicOf(q), q).toEqual([]); });
  it('takes only a sentence with the name and the year that are asked for', () => {
    const raw = 'a Wikipedia sentence naming the person who invented the sport and the year', w = ['basketball', 'person', 'invented', 'sport'], good = 'Invented in 1891 by the gym teacher James Naismith, basketball has become a popular sport.';
    expect(introLine(`Basketball is a team sport that was invented long ago.\n${good}`, 'Basketball', w, raw)).toBe(good); expect(introLine('Basketball is a team sport that was invented long ago.', 'Basketball', w, raw)).toBeNull();
  });
  it('says that it could not read the subject, and shows no page on the word URL', async () => {
    const q = 'Can you locate an English Wikipedia sentence that names the person who invented the sport and the year, with the original wording, page URL and result date?', page = { title: 'URL', url: 'https://en.wikipedia.org/wiki/URL', text: 'A URL is used to reference a web page with its original wording, result, year and date.' };
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ hits: [] }))); const a = await search({ query: q }, NOW, async () => [page]); expect(a.status).toBe('subject_not_read'); expect(a.answer).not.toContain('wiki/URL');
  });
});

describe('/macro and /price', () => {
  it('reads other words for the real growth', () => {
    for (const q of ["By what percentage did the country's inflation-adjusted gross domestic product change during 2020?", 'How much did GDP, adjusted for inflation, expand in 2021?', 'Did the economy shrink in real terms in 2009?', 'How did GDP in constant prices change in 2015?']) expect(figuresIn(q), q).toEqual(['GDP growth rate']);
    expect(figuresIn('What was the inflation rate in Japan in 2022?')).toEqual(['inflation rate']); expect(figuresIn('Did inflation-adjusted wages rise?')).toEqual([]); expect(figuresIn('How did inflation and GDP change?')).toHaveLength(2);
    expect(countriesIn('The pandemic in the Philippines. By what percentage did it change?')).toEqual(['Philippines']); expect(countriesIn("By how much did Brazil's GDP expand?")).toEqual(['Brazil']);
  });
  it('knows the gold token, and does not take gold for it', () => { expect(coinIn('The catalogue includes PAX Gold, identified by the ticker PAXG. What is the latest price?')).toBe('PAXG'); expect(coin('paxg price')).toBe('PAXG'); expect(coinIn('What is the spot price of gold per ounce?')).toBeNull(); expect(coin('XAU')).toBeNull(); });
});

describe('/reserves: the largest surplus in dollars', () => {
  it('subtracts, and names the day and the accountant', () => {
    for (const q of ['Which dollar-denominated asset in your reports has the largest absolute dollar surplus of reserves over outstanding tokens?', 'In USD, what stablecoin has the biggest excess of reserves in dollars?']) { const a = surplus(q, NOW)!; expect(a.answer, q).toMatch(/^USDT has the largest surplus in dollars .*: 191,451,091,374 - 183,469,787,261 = 7,981,304,113 USD, on 30 September 2026\. BDO/); expect(a.answer.length).toBeLessThan(2000); }
  });
  it('leaves percent, single reports and changes to others', () => { for (const q of ['Which stablecoin has the largest surplus in percent?', 'How did the absolute surplus change, and which grew the most?', 'What is the surplus of USDC in dollars?', 'Which two have the largest supplies in dollars?']) expect(surplus(q, NOW), q).toBeNull(); });
});

describe('/forecast: the hour closest to a limit', () => {
  const t0 = Date.parse('2027-01-03T05:00:00Z'), p = [2.7, 1.1, 1.1, 3.2].map((t, i) => ({ at: t0 + i * H, t }));
  it('names the hour, and ties', () => {
    expect(nearest('Will temperatures stay below −2°C, and which forecast hour comes closest to that limit?', p, t0, t0 + 3 * H, 'FI', 'Europe/Helsinki')).toMatch(/^Closest to -2°C: the hours 08:00, 09:00 local time with 1\.1°C, 3\.1 degrees away each/);
    expect(nearest('When does the temperature come nearest to 3 degrees?', p, t0, t0 + 3 * H, 'FI')).toContain('the hour 08:00 UTC with 3.2°C');
  });
  it('is silent for wind, for two limits and for holes in the hours', () => { for (const q of ['Which hour is closest to a wind of 20 km/h?', 'Which hour is closest to 2°C or to 5°C?', 'Will it stay below -2°C?']) expect(nearest(q, p, t0, t0 + 3 * H, 'FI'), q).toBe(''); expect(nearest('Which hour is closest to 2°C?', [p[0]!, p[3]!], t0, t0 + 3 * H, 'FI')).toBe(''); });
});

describe('/health: a field inside a field', () => {
  const body = { status: 'ok', message: { DOI: '10.1038/nature12373', URL: 'x', reference: [{ DOI: '10.3402/other' }], title: 't' }, owner: { login: 'ann' } };
  it('gives its value with its path', () => {
    expect(inner(body, 'Does it hold a message object identifying the requested DOI?', '/works/10.1038/nature12373')).toBe('"message.DOI" is "10.1038/nature12373", the same as in the address that you gave');
    expect(inner(body, 'Is owner.login there, and owner.mail?')).toBe('"owner.login" is "ann", "owner.mail" is not there'); expect(shape(body, 'the message with its DOI')).not.toContain('10.3402/other');
  });
  it('says nothing of a name that nobody asked for', () => { expect(inner(body, 'Does the reply hold a message?')).toBe(''); expect(inner(body, 'Is the DOI valid JSON?')).toBe(''); expect(inner(body, 'See example.com for the login')).toBe(''); });
  it('keeps a field apart from an address', () => { expect(withoutFields('Does https://a.org/x return JSON where owner.login is set?')).not.toContain('owner.login'); expect(withoutFields('Is https://a.org up, and is b.com up?')).toContain('b.com'); });
});

describe('/landing, /triage and /tx-risk', () => {
  const page = (h: string) => asks(h, new URL('https://www.tool.org/download')).offers;
  it('says if the page offers programs or handbooks', () => {
    const o = page('<a href="https://download.tool.org/package/win-suite">Download</a><a href="https://play.google.com/store/apps/details?id=a">Android</a><a href="/docs/manual.pdf">PDF</a>'); expect(offered(o, 'Does it offer executable applications or a manual?')).toMatch(/Yes, it offers applications: links to the app store play\.google\.com.*lead to a manual or a guide: www\.tool\.org\/docs\/manual\.pdf/);
    const none = page('<a href="/about">About</a><a href="https://www.tool.org/price.pdf">Prices</a>'); expect(none.packs).toEqual([]); expect(offered(page(`<a class="${'wide '.repeat(300)}" href="https://download.tool.org/package/mac">Install</a>`), 'Does it offer apps?')).toContain('package/mac'); expect(offered(page('<button data-to="https://download.tool.org/win/setup.exe">Get</button>'), 'Does it offer apps?')).toContain('so a button can lead to one'); expect(offered(none, 'Does it offer software downloads?')).toContain('We found no link to a program file'); expect(offered(o, 'Is it safe?')).toBe('');
  });
  it('names the products that the record calls affected, and no others', () => {
    const r = readRecord('CVE-2024-1', { cveMetadata: { cveId: 'CVE-2024-1', state: 'PUBLISHED' }, containers: { cna: { affected: [{ vendor: 'Apache', product: 'Log4j2', versions: [{ status: 'affected', version: '2' }] }, { vendor: 'Red Hat', product: 'Linux 6', defaultStatus: 'unaffected' }, { vendor: 'n/a', product: 'n/a', versions: [{ status: 'affected' }] }], descriptions: [{ lang: 'en', value: 'A flaw.' }] } } }); expect(r.affects).toBe('Apache Log4j2');
  });
  it('marks one sum that goes to several wallets, and says that it can be honest', () => {
    for (const q of ['A supplier requests payment of 9,900 USDC through three transfers of 3,300 USDC to separate wallets, explaining that each belongs to a subcontractor.', 'The contractor wants 12,000 USDT divided among four different wallets.']) { const s = splitPay(q); expect(s.signs, q).toHaveLength(2); expect(s.note).toContain('honest reason'); expect(s.note).toContain('no proof of evasion'); }
    for (const q of ['We sent two payments to our supplier, both to the same wallet.', 'Paid in one transfer, not split across several different wallets.', 'Payroll: 12 transfers to different accounts.', 'I pay 50 USDC to my gym.']) expect(splitPay(q).signs, q).toEqual([]); expect(described('I pay 50 USDC to my gym.')).toEqual([]);
  });
});

describe('/carrier and /delivery', () => {
  it('speaks of the contents only as far as it read', () => {
    expect(thingIn('carry a boxed pair of rubber rain boots from Hobart to Launceston')).toBe('rubber rain boots'); expect(thingIn('accept a parcel of ceramic mugs from Perth')).toBe('ceramic mugs'); expect(thingIn('carry a parcel of 2 kg from Perth to Sydney')).toBeNull();
    const say = (what: string) => String(carrier({ carrier: 'Australia Post Parcel Post', area: 'Australia to Australia', question: `Would Australia Post Parcel Post carry ${what} from Hobart to Perth weighing 2 kg?` }, null, NOW).answer);
    expect(say('rubber boots')).toContain('no ban on "rubber boots"'); expect(say('kitchen knives')).toMatch(/^By the area, the weight and the size, yes, but it depends on the contents/); expect(say('kitchen knives')).not.toContain('no ban'); expect(say('a power bank')).not.toContain('The contents:');
  });
  it('gives no times of other services for a service that it does not hold', () => {
    for (const q of ['Our company sends parcels to France using Royal Mail International Standard. What delivery aim is published?', 'How long does Royal Mail International Tracked need to Spain?', 'We post with Royal Mail International Standard. When do we begin to count?']) { const a = delivery({ carrier: q, route: q, question: q }, null, NOW); expect(a.status, q).toBe('not_covered'); expect(a.answer).not.toMatch(/1st Class|Tracked 24/); expect(a.answer).toMatch(/^We hold no published delivery time for Royal Mail International/); }
    const q = 'How long does Royal Mail Tracked 48 take inside the UK?'; expect(delivery({ carrier: q, route: q, question: q }, null, NOW).status).not.toBe('not_covered'); expect(unheld('Royal Mail sends parcels', [{ carrier: 'Royal Mail', service: '1st Class' }])).toBeNull();
  });
});

describe('/headlines: the event, and nothing else', () => {
  it('reads the event from "which ... were covered"', () => {
    expect(newsTopic('Which significant landslides or mudslides were covered by the portal between 30 December 2026 and 1 January 2027?')).toBe('landslides or mudslides'); expect(newsTopic('Which major strikes or nationwide industrial actions appeared in the listings?')).toBe('strikes or nationwide industrial actions'); expect(newsTopic('What earthquakes have been reported?')).toBe('earthquakes');
    for (const q of ['Which newspapers were listed?', 'Which major news stories were reported?', 'Which countries were mentioned?', 'Tell me about floods.']) expect(newsTopic(q), q).toBeNull();
    expect(eitherOf('landslides or mudslides between 30 December 2026 and 1 January 2027')).toEqual([['landslides'], ['mudslides']]); expect(eitherOf('landslides in Peru')).toBeNull();
  });
  it('runs "since" a day to today, and takes an attack for no walkout', () => {
    expect(span('strikes since 30 December 2026', NOW, 3)).toMatchObject({ from: Date.parse('2026-12-30'), to: Date.parse('2027-01-01') });
    expect(pick([at('At least 18 deaths are reported from a Ukrainian strike in Lgov.')], ['strikes'])).toEqual([]); expect(pick([at('Rail workers begin a strike over wages in Belgium.')], ['strikes'])).toHaveLength(1);
  });
  it('finds one side of an "or", and lists nothing when nothing fits or the subject is not read', async () => {
    let text = '* A landslide in Peru kills nine people in a village. [https://a.example/1 (A)]\n* A new president takes office in Chile after a vote. [https://a.example/2 (B)]';
    vi.stubGlobal('fetch', vi.fn(async (u: string | URL | Request) => { const t = new URL(String(u instanceof Request ? u.url : u)).searchParams.get('titles') ?? ''; return Response.json({ query: { pages: t.split('|').filter(Boolean).map((title) => ({ title, revisions: [{ slots: { main: { content: title.endsWith('31') ? text : '' } } }] })) } }); })); forgetNews();
    const topic = 'landslides or mudslides between 30 December 2026 and 1 January 2027', a = await headlines({ topic }, NOW); expect(a).toMatchObject({ status: 'found', urls: ['https://a.example/1'] });
    text = text.split('\n')[1]!; forgetNews(); const b = await headlines({ topic }, NOW); expect(b.status).toBe('none_found'); expect(b.answer).toMatch(/^No headline about landslides or mudslides was found for 2026-12-30 to 2027-01-01/); expect(b.answer).not.toContain('Chile');
    forgetNews(); expect((await headlines({ topic: '1 January 2027', question: 'I prepare a bulletin for 1 January 2027 on avalanche safety training for guides, please help with dated entries' }, NOW)).status).toBe('topic_not_read');
  });
});

const study = (title: string, abstractText: string, types: string[]) => ({ title, abstractText, pubYear: '2024', citedByCount: 9, doi: `10.1/${title.length}`, pubTypeList: { pubType: types }, source: 'MED', id: '1' });
const library = (...l: object[]) => vi.stubGlobal('fetch', vi.fn(async (u: string | URL | Request) => (String(u instanceof Request ? u.url : u).includes('arxiv.org') ? new Response('<feed></feed>') : Response.json({ hitCount: l.length, resultList: { result: l } }))));
describe('the second look: no claim wider than what was read', () => {
  it('/tx-risk: several bills are no split of one sum', () => {
    for (const q of ["I sent two payments for two unrelated invoices to different suppliers' bank accounts.", 'I sent two payments to different accounts for two unrelated invoices.', 'We paid our suppliers 4,000 EUR in three transfers to different accounts.', 'We sent three payments to different accounts this week.', 'The seller wants 900 USDC, and it must not be split across different wallets.', 'Two invoices of 500 USDC are divided among different wallets.']) expect(splitPay(q).signs, q).toEqual([]);
    for (const q of ['The seller asks me to pay one invoice of 9,000 USDC via three transfers to different wallets.', 'They want the total of $12,000 split across several different accounts.']) expect(splitPay(q).signs, q).toHaveLength(2);
  });
  it('/headlines: a place, a name and "deadly" hold for each side of an "or"', () => {
    const q = (x: string) => eitherOf(x);
    expect(q('earthquakes or floods in Japan')).toEqual([['earthquakes', 'japan'], ['floods', 'japan']]); expect(q('earthquakes in Chile or floods in Japan')).toEqual([['earthquakes', 'chile'], ['floods', 'japan']]); expect(q('earthquakes in Chile or Japan')).toEqual([['earthquakes', 'chile'], ['earthquakes', 'japan']]); expect(q('Ukraine or Russia')).toEqual([['ukraine'], ['russia']]); expect(q('deadly earthquakes or floods')).toEqual([['deadly', 'earthquakes'], ['deadly', 'floods']]); expect(q('earthquakes or floods not in Japan')).toBeNull();
    expect(newsTopic('Which deadly earthquakes were reported yesterday?')).toBe('deadly earthquakes'); expect(newsTopic('Which earthquakes were reported in Japan since 30 December 2026?')).toBe('earthquakes in Japan'); expect(newsTopic('Which earthquakes outside Japan were reported?')).toBeNull(); expect(newsTopic("Which floods were reported in Wikipedia's portal?")).toBe('floods');
    for (const t of ['An earthquake in Peru causes no deaths and little damage.', 'An earthquake hits Peru, and nobody is killed.', 'An earthquake of magnitude 6 hits Peru.']) expect(pick([at(t)], ['deadly', 'earthquakes']), t).toEqual([]); expect(pick([at('An earthquake in Peru kills nine people.')], ['deadly', 'earthquakes'])).toHaveLength(1);
  });
  it('/headlines: a word of violence does not hide a labour strike, and workers who are hit make none', () => {
    for (const t of ['Teachers begin a nationwide strike after the killing of a colleague.', 'Rail workers go on strike over the deaths of two drivers.', "Nurses' strike ends after attacks on hospitals."]) expect(pick([at(t)], ['strikes']), t).toHaveLength(1);
    for (const t of ['A Russian strike kills three railway workers in Kharkiv.', 'Two teachers are injured in a strike on a school.', 'At least 18 deaths are reported from a strike in Lgov.']) expect(pick([at(t)], ['strikes']), t).toEqual([]);
  });
  it('/headlines: an earthquake in Chile is no answer for Japan', async () => {
    vi.stubGlobal('fetch', vi.fn(async (u: string | URL | Request) => { const t = new URL(String(u instanceof Request ? u.url : u)).searchParams.get('titles') ?? ''; return Response.json({ query: { pages: t.split('|').filter(Boolean).map((title) => ({ title, revisions: [{ slots: { main: { content: title.endsWith('31') ? '* An earthquake hits the north of Chile at night. [https://a.example/1 (A)]' : '' } } }] })) } }); })); forgetNews();
    expect((await headlines({ topic: 'earthquakes or floods in Japan since 30 December 2026' }, NOW)).status).toBe('none_found'); forgetNews();
  });
  it('/forecast: one side of a limit', () => {
    const p = [28, 30.1, 27].map((t, i) => ({ at: Date.parse('2027-01-03T13:00:00Z') + i * H, t })), ask = (q: string) => nearest(q, p, p[0]!.at, p[2]!.at, 'ES');
    for (const q of ['Which hour gets closest to 30°C without exceeding it?', 'Which hour comes closest to 30°C but stays below it?', 'Which hour is closest to 30°C from below?']) expect(ask(q), q).toMatch(/the hour 13:00 UTC with 28°C/);
    expect(ask('Which hour is closest to 30°C without falling below it?')).toContain('14:00'); expect(ask('Which hour gets closest to 20°C without exceeding it?')).toMatch(/^No hour of the window is at or below 20°C/); expect(ask('Which hour is closest to 30°C?')).toContain('14:00');
    for (const q of ['Which hour is closest to 30°C, not counting 14:00?', 'Which hour is second closest to 30°C?', 'Which hour is closest to 30°C unless it rains?']) expect(ask(q), q).toBe('');
  });
  it('/carrier: "no ban found" only for plain harmless goods', () => {
    const say = (q: string) => String(carrier({ carrier: q, area: 'United Kingdom to United Kingdom', question: q }, null, NOW).answer);
    for (const what of ['fireworks', 'ammo', 'boots and a hunting knife', 'boots with a battery heater', 'books filled with seeds', 'mugs, candles and matches', 'paint thinner', 'insulin', 'orchids', 'gold coins', 'rubber widgets', 'toy guns', 'heated gloves', 'lipo cells']) expect(say(`Does Royal Mail Tracked 48 accept ${what} for delivery within the UK, 2 kg?`), what).not.toMatch(/no ban|^Yes, by the published rules\. .*(?:none of the goods)/);
    expect(say('Does Royal Mail accept fireworks for delivery within the UK?')).not.toMatch(/no ban|none of the goods/); expect(say('Would Royal Mail Tracked 48 carry leather boots from Leeds to York weighing 2 kg?')).toContain('no ban on "leather boots"');
  });
  it('/health: escapes, and capital letters of keys and values', () => {
    expect(() => inner({ ok: true }, 'return valid JSON', '/api/%E9')).not.toThrow(); expect(() => inner({ a: { user: 'abcdef' } }, 'a.user', '/%zz/%E9')).not.toThrow();
    const low = inner({ data: { username: 'alice42' } }, 'return the requested username in data.username?', '/members/Alice42'); expect(low).not.toContain('the same as'); expect(low).toContain('differs from the address ("Alice42") in capital letters');
    const key = inner({ owner: { Login: 'alice' } }, 'Does the JSON contain owner.login?'); expect(key).toMatch(/^"owner\.login" is not there: the body has "owner\.Login", with other capital letters/); expect(key).not.toContain('alice');
    expect(inner({ Owner: { login: 'x' } }, 'Is owner.login there?')).toContain('"owner.login" is not there'); expect(inner({ message: { DOI: '10.1/abc' } }, 'a message with its doi')).toContain('the key is written like this');
  });
  it('/search: a word for a form can be the subject', async () => {
    const page = { title: 'URL', url: 'https://en.wikipedia.org/wiki/URL', text: 'A URL is a reference to a web resource that specifies its location. A URL explains where a source page is, and it is the original link.' }; vi.stubGlobal('fetch', vi.fn(async () => Response.json({ hits: [] })));
    expect((await search({ query: 'Find a sentence from Wikipedia that explains what a URL is and give me the original source link.' }, NOW, async () => [{ ...page, title: 'Wikipedia', url: 'https://en.wikipedia.org/wiki/Wikipedia', text: `Wikipedia explains things. ${page.text}` }, page])).sources).toEqual([page.url]);
    expect((await search({ query: 'Find a Wikipedia sentence about tea or coffee naming the country where it was first grown and the year' }, NOW, async () => [{ title: 'Wikipedia', url: 'https://en.wikipedia.org/wiki/Wikipedia', text: 'Wikipedia has grown in each country since the year 2001, and its first sentence says so.' }])).status).toBe('subject_not_read');
    for (const q of ['Please find a page that tells how URLs work', 'a sentence about the URL.', 'who invented the URL and when', 'What is the URL and when did it begin?']) expect(wholeSubject('URL', q), q).toBe(true); for (const q of ['a sentence about chess with its page URL', 'what is the URL of the article on chess', 'the page, the URL and the date']) expect(wholeSubject('URL', q), q).toBe(false);
  });
  it('/evidence: keeps the thing and its effect', () => {
    expect(topics('Vitamin D supplementation: does it reduce fracture risk?')).toEqual(['vitamin d', 'supplementation', 'fracture']); expect(heart('Vitamin D supplementation: does it reduce fracture risk?')).toContain('vitamin');
    for (const q of ['Do statins reduce cardiovascular events if patients have diabetes?', 'Do statins reduce cardiovascular events if patients have type 2 diabetes?']) { expect(topics(q), q).toEqual(expect.arrayContaining(['statins', 'cardiovascular', 'events', 'diabetes'])); expect(heart(q), q).toEqual(['statins']); }
    expect(topics('Which trials of exercise examine whether depression symptoms improve?')).toEqual(expect.arrayContaining(['exercise', 'depression'])); expect(topics('For a vitamin D review, which trials tested bone density?')).toEqual(expect.arrayContaining(['vitamin d', 'bone', 'density'])); expect(topics("I'm reviewing creatine. Which trials measured memory and sleep quality?")).toContain('creatine'); expect(topics('Does aspirin help whether or not patients smoke?')).toContain('aspirin');
  });
  it('/evidence: says "none is a trial" only when none is', async () => {
    library(study('Exercise for insomnia: a review of exercise and insomnia', 'Conclusions: Exercise helps people with insomnia in many ways, as this review shows.', ['Review']), study('Exercise in adults with insomnia', 'Conclusions: Exercise improved the sleep of adults with insomnia in this trial.', ['Randomized Controlled Trial']));
    const a = await evidence({ question: 'Show reviews and randomized trials of exercise for insomnia.' }); expect(a.status).toBe('found'); expect(a.answer).not.toMatch(/None of them is (?:marked|a review)/); expect(a.answer).toContain('No review of many studies is among them');
  });
  it('/landing: a program, an archive and a handbook by what the name proves', () => {
    const say = (h: string, q: string) => offered(asks(h, new URL('https://example.com/')).offers, q);
    for (const [name, says] of [['/annual-report.pdf', 'Annual financial report'], ['/gift-guide.pdf', 'Gift guide'], ['/therapy', 'Manual therapy'], ['/dogs', 'Guide dogs']]) expect(say(`<a href="${name}">${says}</a>`, 'Does this site offer manuals?'), name).toContain('We found no link that is named as a manual');
    const zip = say('<a href="https://downloads.example.com/photos.zip">Download photos</a>', 'Does this site offer software?'); expect(zip).not.toContain('Yes'); expect(zip).toContain('we did not look inside'); expect(zip).not.toContain('likely');
    expect(say('<a href="/setup.exe">Get</a>', 'Does this site offer software?')).toContain('1 link to a program file'); expect(say('<a href="/cgi-bin/search.exe">Search</a><a href="https://play.google.com/store/books">Books</a>', 'Does this site offer software?')).not.toContain('Yes'); expect(say('<a href="https://download.example.com/photos">Download our app photos</a>', 'Does this site offer software?')).not.toMatch(/Yes|likely/);
    expect(say('<a href="/files/x1.pdf">User manual</a>', 'Is there a manual?')).toContain('example.com/files/x1.pdf');
  });
});

it('stays quick on long text', () => {
  const t = performance.now();
  for (const s of ['a '.repeat(3000), 'about the '.repeat(700), 'Royal Mail '.repeat(500), 'three transfers to separate '.repeat(250), 'a.b'.repeat(2000), 'whether '.repeat(800), 'carry a pair of '.repeat(400), '-2°C closest hour '.repeat(300)]) { topics(s); heart(s); lowerFirm(s); companyIn(s); topicOf(`Wikipedia sentence naming ${s}`); topicOf(`${s} Wikipedia sentence naming the person`); splitPay(s); thingIn(s); newsTopic(`which ${s}`); eitherOf(`${s} or x`); surplus(`which largest surplus in dollars ${s}`, NOW); withoutFields(`https://a.org JSON ${s}`); inner({ message: { a: 1 } }, `message ${s}`); unheld(s, [{ carrier: 'Royal Mail', service: '1st Class' }]); nearest(s, [], 0, 1, 'FI'); figuresIn(s); wholeSubject('URL', s); wholeSubject('URL', `what ${s}`); pick([{ day: '', category: '', story: '', text: s, url: '', paper: '' }], ['strikes', 'deadly']); }
  asks('<a '.repeat(20_000), new URL('https://a.org/')); asks('<a href="x">'.repeat(10_000), new URL('https://a.org/')); expect(performance.now() - t).toBeLessThan(3000);
});
