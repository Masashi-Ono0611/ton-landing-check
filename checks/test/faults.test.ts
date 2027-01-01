import { afterEach, describe, expect, it, vi } from 'vitest';
import { settle } from '../src/asks.ts';
import { measure } from '../src/bots.ts';
import { turned } from '../src/compare.ts';
import { evidence, topics } from '../src/evidence.ts';
import { facility } from '../src/facility.ts';
import { coinIn, topicOf } from '../src/index.ts';
import { exif } from '../src/media.ts';
import { coin, price } from '../src/price.ts';
import { quote } from '../src/quote.ts';
import { leastIncome, shareClaim, twoEnds, wall } from '../src/reckon.ts';
import { largest } from '../src/reserves.ts';
import { introLine } from '../src/search.ts';
import { creditOnly, returnTerms } from '../src/terms.ts';
import { numbersIn } from '../src/uptime.ts';
import { valid, windHours } from '../src/weather.ts';

const NOW = Date.UTC(2027, 0, 1, 9), HOUR = 3_600_000;
afterEach(() => vi.unstubAllGlobals());

describe('/sla', () => {
  const ask = (q: string) => numbersIn(q, '', NOW);
  it('reads the length of the period and the seconds', () => {
    const a = ask('A translation API promises 99.95% availability over 10,000 monitored minutes. Its only interruption lasted exactly five minutes and one second. Does the service qualify?')!;
    expect(a).toMatchObject({ compliant: false, period_minutes: 10_000 }); expect(a.answer).toMatch(/301 of outage against 300 allowed, 1 second too much/);
    expect(ask('We promise 99.9% uptime over 2,880 measured minutes. There was one outage of two minutes and fifty-two seconds. Did we pass?')).toMatchObject({ compliant: true, period_minutes: 2880 });
    expect(ask('The SLA is 99.5% for 720 service hours. Downtime was 3 hours and 37 minutes. Was it met?')).toMatchObject({ compliant: false, period_minutes: 43_200 });
  });
  it('does not turn a miss by less than a hundredth of a minute into "0 minutes"', () => { const a = ask('We promise 99.9% uptime over 2,880 measured minutes. There was one outage of two minutes and fifty-three seconds. Did we pass?')!; expect(a.compliant).toBe(false); expect(a.answer).not.toMatch(/That is 0 minutes/); });
  it('keeps the reading of a hundred and five minutes', () => { expect(ask('The SLA is 99.9% in a 30-day month. The outage lasted a hundred and five minutes. Kept?')?.compliant).not.toBe(true); });
});

describe('/quote', () => {
  const src = { feed: async () => ({ value: 1.05, at: NOW / 1000 - 600 }), ecb: async () => ({ day: '2026-12-31', rates: { EUR: 1, USD: 1.06, GBP: 0.85 } }) } as never;
  it('reads two sums as one price, against both rates', async () => {
    const a = await quote({ question: 'A US university charges me $1,140 to settle a tuition balance of €1,000. What premium or saving is this against the latest benchmarks?' }, src, NOW);
    expect(a.answer).toMatch(/^You pay 1,140 USD for 1,000 EUR, and the middle rate asks 1,050 USD: 90 USD more\. That is 8\.57% over it\. By the ECB reference rate of 2026-12-31 it asks 1,060 USD: 80 USD more \(7\.55%\)/);
    expect((await quote({ question: 'My card was debited $510 to cover a hotel bill of €500. Is that a good price?' }, src, NOW)).answer).toMatch(/^You pay 510 USD for 500 EUR, and the middle rate asks 525 USD: 15 USD less/);
  });
  it('still reads a rate as a rate, and makes no price of a lone sum', async () => {
    expect((await quote({ question: 'The bank charges $1.10 to the euro. Is it fair?' }, src, NOW)).answer).not.toMatch(/^You pay/);
    expect((await quote({ question: 'They charge me $1,140 for my tuition in euros.' }, src, NOW)).answer).not.toMatch(/^You pay/);
  });
});

describe('/returns', () => {
  const shop = (rule: string, mine: string) => `Brookfield Florist refunds unused ceramic vases within 14 calendar days after delivery, excluding delivery day. ${rule} My unused $65 vase arrived on 18 December 2026. ${mine}`, at = Date.UTC(2027, 0, 1);
  it('gives store credit and no money when the terms say so for this buyer', () => {
    const a = returnTerms(shop('Gift recipients receive store credit only, even with a gift receipt.', 'With my gift receipt, what can I claim on 1 January 2027?'), at)!;
    expect(a).toMatchObject({ returnable: true, refund_amount: null, other_remedy: 'store credit' }); expect(a.answer).toMatch(/^Yes, but only as store credit, with no cash refund: \$65\.00/);
    expect(returnTerms(shop('All refunds are issued as vouchers only.', 'What can I claim on 30 December 2026?'), at)!.answer).toMatch(/^Yes, but only as a voucher, with no cash refund/);
    expect(returnTerms(shop('Returns without a receipt receive store credit only.', 'I lost my receipt. What can I claim on 30 December 2026?'), at)).toMatchObject({ other_remedy: 'store credit' });
  });
  it('says nothing when the text does not tell if the limit is for this buyer', () => {
    expect(returnTerms(shop('Gift recipients receive store credit only.', 'What can I claim on 1 January 2027?'), at)).toBeNull();
    expect(returnTerms(shop('Online orders receive store credit only.', 'What can I claim on 1 January 2027?'), at)).toBeNull();
  });
  it('gives the money when the limit is for other people, and no return after the last day', () => {
    expect(returnTerms(shop('Returns without a receipt receive store credit only.', 'I have my receipt. What can I claim on 30 December 2026?'), at)).toMatchObject({ refund_amount: 65 });
    expect(returnTerms(shop('Gift recipients receive store credit only.', 'With my gift receipt, what can I claim on 2 January 2027?'), at)).toMatchObject({ returnable: false });
    expect(creditOnly('You can choose store credit or a full refund.')).toBeNull();
  });
});

describe('/credit', () => {
  it('works out the least income', () => {
    expect(leastIncome('I have monthly debt payments of $2,040 in the United States. What minimum gross monthly income would keep my debt-to-income ratio at or below my personal budgeting threshold of 32%, assuming unchanged payments?')).toMatchObject({ minimum_monthly_income: 6375 });
    expect(settle('/credit', 'My loan repayments are £1,000 a month. What is the lowest gross income that gives a DTI of at most 36%?', NOW)!.answer).toMatch(/^You need at least £2,777\.78 a month before tax/);
  });
  it('leaves a second debt, a yearly figure, a net income and a stated income alone', () => {
    for (const q of ['Monthly debt payments of $2,040 and a new car loan of $300. What minimum income keeps my DTI at 32%?', 'My debts cost $24,480 per year. What minimum income keeps my DTI at 32%?', 'Monthly debt payments of $2,040. What minimum net income keeps my DTI at 32%?', 'My monthly income is $6,000. What monthly debt keeps my DTI at 32%?']) expect(leastIncome(q), q).toBeNull();
  });
});

describe('/lock', () => {
  const cities = { zones: ['Asia/Tokyo', 'America/New_York', 'America/Los_Angeles', 'Asia/Kathmandu'], rows: [['Tokyo', 35.68, 139.69, 'JP', '', 14000, 0], ['Kathmandu', 27.7, 85.3, 'NP', '', 1400, 3]] } as never;
  const Q = 'A sightseeing flight operator in the Chatham Islands holds my seat until 10:30 local time on 2 January 2027 and guarantees my fare until 10:05 that morning. At 20:00 UTC on 1 January, no ticket exists. How much time remains before each protection expires?';
  it('counts two ends in the time of the place', () => {
    const a = twoEnds(Q, cities, NOW)!; expect(a).toMatchObject({ locked: true, minutes_left: { fare: 20, seat: 45 }, ticketed: false }); expect(a.answer).toMatch(/^The fare is protected for 20 minutes more, and the seat is protected for 45 minutes more/); expect(a.answer).toContain('UTC+13:45');
    expect(twoEnds('A lodge in Kathmandu holds my room until 6 pm local time on 3 January 2027 and keeps the rate valid until 2 pm that day. At 09:15 UTC on 3 January, how much time is left?', cities, NOW)).toMatchObject({ locked: false, status: 'partly_open', minutes_left: { rate: 0, room: 180 } });
  });
  it('needs one place, two named ends and a date', () => {
    for (const q of [Q.replace('in the Chatham Islands', 'on an island'), Q.replace('guarantees my fare', 'guarantees it'), Q.replace('on 2 January 2027', '').replace('on 1 January', ''), Q.replace('no ticket exists', 'the hold was extended'), Q.replace('10:30 local time', '10:30 CET')]) expect(twoEnds(q, cities, NOW), q).toBeNull();
  });
  it('gives no moment for a clock time that a day does not have', () => { expect(wall(Date.UTC(2027, 2, 14), 150, 'America/New_York')).toBeNaN(); expect(wall(Date.UTC(2027, 2, 14), 200, 'America/New_York')).toBe(Date.UTC(2027, 2, 14, 7, 20)); });
});

describe('/forecast', () => {
  const day = Array.from({ length: 10 }, (_, i) => ({ at: Date.UTC(2027, 0, 2, 9 + i), v: [6.7, 6, 5, 5, 4, 4, 3, 3, 2, 2][i]! })), ask = (q: string) => windHours(q, day, day[0]!.at, day[9]!.at, 'Atlantic/Reykjavik');
  it('counts the hours over a limit, also when there is none', () => {
    expect(ask('How many hourly forecasts between 9 am and 6 pm exceed 35 km/h? I fear strong winds.')).toMatch(/^None of the 10 hourly values from 09:00 to 18:00 local time is above 35 km\/h, so the count is 0\. The strongest sustained wind is 24\.1 km\/h at 09:00/);
    expect(ask('For how many hours is the wind above 10 knots?')).toMatch(/^2 of the 10 .* \(09:00, 10:00\)/); expect(ask('How many hours have winds below 9 mph?')).toMatch(/^6 of the 10/);
  });
  it('says nothing about gusts, two limits or a missing hour', () => {
    for (const q of ['How many hours have wind gusts above 35 km/h?', 'How many hours have wind above 10 km/h and below 20 km/h?', 'How strong is the wind?']) expect(ask(q), q).toBe('');
    expect(windHours('How many hours is the wind above 10 km/h?', day.filter((_, i) => i !== 4), day[0]!.at, day[9]!.at)).toBe('');
  });
});

describe('/price', () => {
  it('reads wrapped Bitcoin by its own feed', async () => {
    expect(coinIn('Our dashboard is adding wrapped Bitcoin, ticker WBTC, as a separate asset from native Bitcoin. What is the latest USD reference for one WBTC?')).toBe('WBTC'); expect(coinIn('How much is one wrapped bitcoin?')).toBe('WBTC'); expect(coinIn('What is the price of bitcoin?')).toBe('BTC'); expect(coin('wrapped bitcoin')).toBe('WBTC');
    let used = ''; const a = await price({ symbol: 'WBTC' }, async (f) => { used = f.address; return { value: 49_000, at: NOW / 1000 - 60 }; }, NOW); expect(a).toMatchObject({ symbol: 'WBTC', status: 'ok' }); expect(used).toBe('0xDE31F8bFBD8c84b5360CFACCa3539B938dd78ae6');
    expect(await price({ symbol: 'WBTC' }, async () => ({ value: 49_000, at: NOW / 1000 - 3600 }), NOW)).toMatchObject({ status: 'stale', price_usd: null });
  });
  it('takes no other wrapped coin for it, and no two coins for one', () => { for (const q of ['How much is wrapped ether?', 'How much is cbBTC?', 'Is WBTC the same price as bitcoin?']) expect(coinIn(q), q).toBeNull(); });
});

describe('/search', () => {
  it('finds the subject behind "about" and the fact behind the verb', () => {
    expect(topicOf('I am checking an educational display about the Great Barrier Reef. Could you retrieve a Wikipedia sentence identifying the Australian state off whose coast it lies, including the original wording?')).toEqual(['Great Barrier Reef', 'Australian', 'state', 'coast']);
    expect(topicOf('We print a leaflet on Mount Kilimanjaro. Find a Wikipedia passage stating the country in which it stands.')[0]).toBe('Mount Kilimanjaro');
  });
  it('is silent with two names, another library or no fact', () => { for (const q of ['I write about Mount Fuji and about Lake Como. Find a Wikipedia sentence naming the country.', 'I write about Mount Fuji. Find a sentence in Britannica naming the country.', 'Tell me about Mount Fuji from Wikipedia.']) expect(topicOf(q), q).toEqual([]); });
  it('points to a sentence of the introduction, and to none with one word in common', () => {
    const start = "The Great Barrier Reef is the world's largest coral reef system.\nThe reef is located in the Coral Sea, off the coast of Queensland, Australia.\nIt supports a wide diversity of life and is a World Heritage Site.";
    expect(introLine(start, 'Great Barrier Reef', ['great', 'barrier', 'reef', 'australian', 'state', 'coast'])).toContain('Queensland'); expect(introLine(start, 'Great Barrier Reef', ['great', 'barrier', 'reef', 'annual', 'visitors', 'coast'])).toBeNull();
  });
});

describe('/reserves', () => {
  it('ranks the supplies and gives the shares', () => {
    const a = largest('Which two dollar-denominated assets in your signed reserve collection have the largest outstanding token supplies, and what percentage of their combined supply does the larger one represent?', NOW)!; expect(a.status).toBe('ranked'); expect(a.answer).toMatch(/^USDT and USDC are the two largest/); expect(a.answer.length).toBeLessThan(2000);
    const l = a.ranking as { circulation: number; share_percent: number }[]; expect(l[0]!.share_percent + l[1]!.share_percent).toBeCloseTo(100, 3); expect(l[0]!.circulation).toBeGreaterThan(l[1]!.circulation);
    expect(largest('Name the top three USD stablecoins by circulation in your reports.', NOW)?.ranking).toHaveLength(3);
  });
  it('leaves an exclusion, a chain, the smallest and a live figure alone', () => { for (const q of ['Which two dollar stablecoins excluding USDT have the largest supplies?', 'Which two dollar stablecoins have the largest supplies on Solana?', 'Which two dollar stablecoins have the smallest supplies?', 'Which two dollar stablecoins have the largest supplies today?']) expect(largest(q, NOW), q).toBeNull(); });
});

it('/bot does not round a slow account to 0 posts a day', () => {
  const posts = (gap: number) => Array.from({ length: 100 }, (_, i) => ({ at: NOW - i * gap, text: `post number ${i} about something`, link: false, reply: true })), rate = (gap: number) => measure({ posts: posts(gap), made: null, total: null, followers: null, follows: null } as never, NOW)[0]!.value;
  expect(rate(23.7 * 24 * HOUR)).toMatch(/^0\.043 over the last 100 posts \(100 posts in 2,346 days, about one every 23\.5 days\)/); expect(rate(HOUR)).toBe('24.2 over the last 100 posts');
});

describe('/original', () => {
  const Q = "A documentary quotes an explorer's journal as 'We finally reached the southern camp before midnight.' The journal reads 'We reached the northern camp shortly after midnight.' Can you identify every editorial change?";
  it('runs from the source to the quotation', () => {
    const a = settle('/original', Q, NOW)!; expect(a.answer).toMatch(/^No, it is not word for word: "finally" was added; "northern" became "southern"; "shortly" was left out; "after" became "before"\./); expect(a.answer).toContain('The exact wording is: "We reached the northern camp shortly after midnight."');
  });
  it('keeps the order of two drafts', () => { expect(settle('/original', "My first draft says 'We reached the camp before noon on Monday.' The second draft says 'We reached the camp after noon on Monday.' What changed?", NOW)!.answer).toMatch(/^1 change: "before" became "after"/); });
});

describe('/facility', () => {
  const ask = (q: string) => facility({ facility: '', question: q }, async () => { throw new Error('not needed'); }, NOW), R = 'A video facility draws 2,000 kW overall, with servers consuming 1,600 kW, cooling 280 kW and electrical losses 120 kW.';
  it('names the wrong base of a share', async () => {
    expect((await ask(`${R} Its dashboard labels overhead as 25% of total consumption. Is that accurate?`)).answer).toMatch(/^No, the overhead is 20% of the power of the whole site, and not 25%: 400 of 2000\. The 25% is its share of the power of the IT equipment/);
    expect((await ask(`${R} Its dashboard labels overhead as 20% of total consumption. Is that accurate?`)).answer).toMatch(/^Yes, the overhead is 20%/);
    expect(shareClaim('Overhead is 40% of the total.', 2000, 1600)!.line).toMatch(/fits neither/);
  });
  it('says nothing without a claim or with a negation', () => { expect(shareClaim('What is the overhead?', 2000, 1600)).toBeNull(); expect(shareClaim('Overhead is not 25% of the total.', 2000, 1600)).toBeNull(); expect(shareClaim('Overhead is 25% of the budget.', 2000, 1600)).toBeNull(); });
});

it('/media finds the thumbnail directory, its absence, and a broken one', () => {
  const tiff = (next: number, size: number) => { const b = new Uint8Array(120), d = new DataView(b.buffer); b.set([0x49, 0x49, 42, 0]); d.setUint32(4, 8, true); d.setUint16(8, 1, true); d.setUint16(10, 0x112, true); d.setUint16(12, 3, true); d.setUint32(14, 1, true); d.setUint16(18, 3, true); d.setUint32(22, next, true); if (next === 26) { d.setUint16(26, 2, true); [[0x201, 80], [0x202, size]].forEach(([t, v], i) => { const e = 28 + i * 12; d.setUint16(e, t!, true); d.setUint16(e + 2, 4, true); d.setUint32(e + 4, 1, true); d.setUint32(e + 8, v!, true); }); } return b; };
  const read = (b: Uint8Array) => { const f = { tags: {}, notes: [] } as never as { thumb?: number | null; tags: Record<string, string> }; exif(b, f as never); return f; };
  expect(read(tiff(26, 30))).toMatchObject({ thumb: 30, tags: { orientation: '3' } }); expect(read(tiff(0, 0)).thumb).toBeNull(); expect(read(tiff(26, 5000)).thumb).toBe(0); expect(read(tiff(4000, 0)).thumb).toBeUndefined();
});

it('/storm gives the time of an alert, and names the end of a notice as what it is', () => {
  const a = { event: 'Flood Watch', onset: '2026-12-31T22:49:00Z', ends: '2027-01-02T12:00:00Z', expires: '2027-01-01T18:00:00Z' };
  expect(valid([a, a], 'America/Los_Angeles')).toEqual(['Flood Watch (from Thu 31 Dec, 14:49 until Sat 2 Jan, 04:00, local time)']); expect(valid([{ ...a, ends: null }], 'America/Los_Angeles')[0]).toMatch(/no end is given; this notice runs until Fri 1 Jan, 10:00/);
});

it('/similar says who changed places, and only for a duty with two sides', () => {
  expect(turned('Children must accompany adults', 'Adults must accompany children')).toMatch(/who acts and who is acted on have changed places/); expect(turned('Guests may visit residents', 'Residents may visit guests')).toMatch(/changed places/);
  for (const [a, b] of [['Ann will meet Ben', 'Ben will meet Ann'], ['cats and dogs', 'dogs and cats'], ['We must leave today', 'today We must leave']] as const) expect(turned(a, b), a).not.toMatch(/changed places/);
});

describe('/evidence', () => {
  it('takes the subject from the sentence that asks', () => { expect(topics('Which meta-analyses and randomized trials have investigated whether wearing earplugs improves sleep quality among hospital patients? Please lead with pooled evidence and include each abstract’s exact conclusion, publication year, citation count and source link.')).toEqual(['earplugs', 'sleep', 'quality', 'hospital', 'patients']); });
  it('does not show a paper that holds few words of the subject', async () => {
    const paper = { title: 'Earplugs and the quality of perception', abstractText: 'We show that sensitivity to cardiac signals is linked to the perception of change when people used earplugs.', pubYear: '2026', citedByCount: 0, doi: '10.1/x', pubTypeList: { pubType: ['Journal Article'] }, source: 'MED', id: '1' };
    vi.stubGlobal('fetch', vi.fn(async (u: string | URL | Request) => (String(u instanceof Request ? u.url : u).includes('arxiv.org') ? new Response('<feed></feed>') : Response.json({ hitCount: 1, resultList: { result: [paper] } }))));
    expect(await evidence({ question: 'Do earplugs improve sleep quality among hospital patients in wards?' }, NOW)).toMatchObject({ status: 'none_found' });
  });
});

it('stays fast on long text', () => {
  const long = [`${'until 10:30 '.repeat(200)}`, 'a '.repeat(1200), '$1,000 '.repeat(300), 'overhead '.repeat(250), 'the largest two '.repeat(150)], t = performance.now();
  for (const s of long) { leastIncome(`DTI minimum income ${s}`); twoEnds(`how long ${s}`, { zones: [], rows: [] } as never, NOW); shareClaim(s, 2, 1); largest(`USD ${s}`, NOW); topicOf(`Wikipedia sentence ${s}`); creditOnly(s); windHours(`how many hours wind ${s}`, [], 0, 1); } expect(performance.now() - t).toBeLessThan(1500);
});

describe('the review of these sums', () => {
  const at = Date.UTC(2027, 0, 1), jacket = (rule: string, mine = 'Can I return it for cash?') => returnTerms(`Returns are accepted within 30 days. ${rule} I bought a $100 jacket 5 days ago. ${mine}`, at);
  it('/credit takes no balance for a payment, and keeps "below" below', () => {
    for (const q of ['My outstanding debt is $30,000. What minimum monthly income do I need for a DTI of 30%?', 'I owe $30,000. What minimum monthly income gives a DTI of 30%?', 'My debts are $30,000 and my limit is a DTI of 30%. What minimum monthly income do I need?', 'My monthly debt payments are $1,000. What minimum gross income keeps my DTI above 30%?', 'My monthly loan payment is $1,000 at 7% interest. What minimum income do I need for a good DTI?', 'I missed a monthly loan payment of $1,000. What minimum income keeps my DTI at 30%?', 'My biweekly loan payments are $1,000. What minimum monthly income keeps my DTI at 30%?', 'My loan payments of $1,000 are not monthly. What minimum monthly income keeps my DTI at 30%?']) expect(leastIncome(q), q).toBeNull();
    const a = leastIncome('My monthly debt payments are $1,000. What minimum gross income keeps my DTI below 30%?')!; expect(a.minimum_monthly_income).toBe(3333.34); expect(a.answer).toMatch(/^You need at least \$3,333\.34 a month/);
    expect(leastIncome('My monthly debt payments are $2,040. What minimum gross income keeps my DTI below 32%?')!.minimum_monthly_income).toBe(6375.01); expect(leastIncome('I pay $1,500 a month on my loans. What minimum monthly income keeps my DTI at no more than 40%?')!.minimum_monthly_income).toBe(3750);
  });
  it('/returns does not deny cash that the terms offer', () => {
    for (const r of ['Refunds are available in cash or store credit only.', 'Refunds are available in store credit and cash only.', 'Refunds are issued as store credit or to the original payment method only.', 'Refunds are available in store credit, voucher or cash only.']) expect(jacket(r)?.answer ?? '', r).not.toMatch(/no cash refund/);
    expect(jacket('Refunds are issued as store credit only, not cash.')!.answer).toMatch(/^Yes, but only as store credit, with no cash refund/); expect(jacket('Refunds are given as store credit or an exchange only.')!.answer).toMatch(/^Yes, but only as store credit or an exchange, with no cash refund/);
    expect(jacket('Refunds are store credit only. Cash refunds are available at the main shop.')).toBeNull();
  });
  it('/facility reads the whole name of the base', async () => {
    const ask = (q: string) => facility({ facility: '', question: q }, async () => { throw new Error('not needed'); }, NOW), R = 'Total facility power is 125 kW and IT power is 100 kW.';
    expect((await ask(`${R} Is overhead 25% of total IT power?`)).answer).toMatch(/^Yes, the overhead is 25% of the power of the IT equipment/); expect((await ask(`${R} Is overhead 25% of the site's server load?`)).answer).toMatch(/^Yes/); expect((await ask(`${R} Is overhead 25% of total facility power?`)).answer).toMatch(/^No, the overhead is 20% of the power of the whole site/);
    for (const q of ['Is overhead above 15% of total power?', 'Overhead is 25% of the total non-IT load.', 'Overhead must be under 25% of the total.', 'Overhead is 25% of total costs.', 'Overhead is 25% of the cooling and IT load.', "Overhead isn't 25% of total power."]) expect(shareClaim(q, 125, 100), q).toBeNull();
  });
  const cities = { zones: [], rows: [] } as never;
  it('/lock calls a ticket unissued only when the text says so', () => {
    const T = 'My seat is held until 10:30 UTC on 2 January 2027 and my fare until 10:05 UTC on 2 January 2027. At 09:00 UTC on 2 January 2027, how much time is left?';
    expect(twoEnds(`My ticket has been issued. There is no ticket fee. ${T}`, cities, NOW)).toBeNull(); expect(twoEnds(`There is no ticket fee. ${T}`, cities, NOW)).toMatchObject({ ticketed: null, minutes_left: { fare: 65, seat: 90 } }); expect(twoEnds(`There is no ticket fee. ${T}`, cities, NOW)!.answer).not.toMatch(/No ticket/);
    for (const x of ['No ticket has been issued.', 'The ticket has not been issued yet.', 'The seat is unticketed.']) expect(twoEnds(`${x} ${T}`, cities, NOW), x).toMatchObject({ ticketed: false });
    for (const q of [T.replace('and my fare until', 'and the airline does not hold my fare until'), T.replace('is held until 10:30', 'opens from 10:30'), `${T} The bag is held until 11:00 UTC on 2 January 2027.`]) expect(twoEnds(q, cities, NOW), q).toBeNull();
  });
  it('/forecast counts the limit itself when the words include it', () => {
    const two = [{ at: NOW, v: 10 }, { at: NOW + HOUR, v: 11 }], n = (x: string) => windHours(`How many hours will wind be ${x}?`, two, NOW, NOW + HOUR).split(' ')[0];
    expect(n('at or below 36 km/h')).toBe('1'); for (const x of ['at most 36 km/h', 'up to 36 km/h', 'no more than 36 km/h', 'less than or equal to 36 km/h', 'below or equal to 36 km/h', '36 km/h or less', 'at or under 10 m/s']) expect(n(x), x).toBe('1');
    for (const x of ['at or above 36 km/h', 'at least 36 km/h', 'no less than 36 km/h', '36 km/h or more', 'greater than or equal to 36 km/h']) expect(n(x), x).toBe('2'); expect(n('below 36 km/h')).toBe('None'); expect(n('above 36 km/h')).toBe('1');
    for (const x of ['not above 36 km/h', 'outside 36 km/h', 'above 30 km/h or below 36 km/h', 'between 20 and 36 km/h', 'above 30 to 36 km/h']) expect(n(x), x).toBe('');
  });
  it('/quote does not call it a payment when the money comes in', async () => {
    const src = { feed: async () => ({ value: 1.05, at: NOW / 1000 - 600 }), ecb: async () => ({ day: '2026-12-31', rates: { EUR: 1, USD: 1.06 } }) } as never;
    for (const q of ['A client pays me $1,140 to settle an invoice of €1,000. Is that fair?', 'I was paid $1,140 to settle an invoice of €1,000. Is that fair?', 'They charge me $1,140 to settle 1,000 square metres of euro tiles.']) expect((await quote({ question: q }, src, NOW)).answer, q).not.toMatch(/^You pay/);
  });
  it('the other readers stay silent when a word turns them', () => {
    for (const q of ['Which two dollar stablecoins have the largest excess reserves?', 'Which two dollar stablecoins had the largest change in supply?', 'Which two dollar stablecoins do not have the largest supplies?', 'Which two euro stablecoins have the largest supplies, next to USD ones?']) expect(largest(q, NOW), q).toBeNull();
    expect(topicOf('My text is not about the Great Barrier Reef. Find a Wikipedia sentence naming the state.')).toEqual([]); expect(topics('Which trials tested it? Exclude reviews. State pensions reduce poverty: is that so?').join(' ')).toContain('pensions');
    const s = numbersIn('We streamed 12,000 minutes of video in a 30-day month. The SLA is 99.9% and downtime was 50 minutes. Did we keep it?', '', NOW); expect(s).toMatchObject({ compliant: false, period_minutes: 43_200 });
    expect(numbersIn('The SLA is 99.9% for a 30-day month. There was no outage of five minutes and one second.', '', NOW)?.compliant).not.toBe(false);
  });
});
it('stays silent, or right, in the last round of the review', () => {
  const at = Date.parse('2027-01-01T12:00:00Z'), shop = (rule: string) => `Returns accepted within 30 days. ${rule} I bought a jacket for $80 on 27 December 2026. Can I return it for a refund?`;
  for (const rule of ['Returns are for store credit only, even for cash purchases.', 'Returns are for store credit only, including gift card purchases.']) { expect(creditOnly(shop(rule))).toMatchObject({ what: 'store credit', applies: true }); const a = returnTerms(shop(rule), at); if (a) expect(a.answer).not.toMatch(/gift card|Refund: \$80/); }
  expect(leastIncome('I receive $1,200 in monthly child support payments. What minimum income do I need for a DTI of 30%?')).toBeNull();
  const held = twoEnds('My seat is held until 10:30 UTC on 2 January 2027 and my fare is guaranteed until 10:05 UTC on 2 January 2027. At 09:00 UTC on 2 January 2027, how long is left? Am I unticketed?', { names: {}, list: [] } as never, at); if (held) { expect(held.ticketed).not.toBe(false); expect(held.answer).not.toMatch(/No ticket is issued/); }
  expect(shareClaim('Is overhead 20% of total facility power including IT?', 125, 100)).toMatchObject({ ok: true });
  expect(windHours('How many hours did wind speed increase by 10 km/h or more?', [0, 1, 2].map((i) => ({ at: i * 3_600_000, v: 5 })), 0, 7_200_000)).toBe('');
});
