import { forgetNews, headlines } from '../src/news.ts';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { dated, nationsIn } from '../src/matches.ts';
import { claimedIn, ledger, order, paperOf } from '../src/books.ts';
import { credit } from '../src/credit.ts';
import { eastern, upDown } from '../src/event.ts';
import { awaited, game, grid, teamsIn } from '../src/game.ts';
import { sensor } from '../src/sensor.ts';
import { modeOf } from '../src/shipment.ts';

const now = Date.parse('2026-12-30T00:00:00Z'), iso = (s: number) => new Date(s * 1000).toISOString().slice(0, 16);
describe('a market of a few minutes', () => {
  it('reads New York time in winter and in summer', () => {
    const w = upDown('Ethereum Up or Down - March 1, 1:45AM-1:50AM ET', now)!; expect([w.coin, iso(w.from), iso(w.to)]).toEqual(['ETH', '2026-03-01T06:45', '2026-03-01T06:50']);
    const s = upDown('Bitcoin Up or Down - July 4, 11:55AM-12:00PM ET', now)!; expect([iso(s.from), iso(s.to)]).toEqual(['2026-07-04T15:55', '2026-07-04T16:00']);
    const h = upDown('Bitcoin Up or Down - December 28, 11PM ET', now)!; expect([iso(h.from), iso(h.to)]).toEqual(['2026-12-29T04:00', '2026-12-29T05:00']);
    const m = upDown('Bitcoin Up or Down - December 28, 11:45PM-12:00AM ET', now)!; expect([iso(m.from), iso(m.to)]).toEqual(['2026-12-29T04:45', '2026-12-29T05:00']);
    const u = upDown('Bitcoin Up or Down - December 28, 11:45-12:15PM ET', now)!; expect([iso(u.from), iso(u.to)]).toEqual(['2026-12-28T16:45', '2026-12-28T17:15']);
  });
  it('reads minutes, and fills a missing am or pm with the nearer one', () => { const a = upDown('Bitcoin Up or Down - March 1, 1:30PM ET', now)!; expect(iso(a.from)).toBe('2026-03-01T18:30'); const b = upDown('Bitcoin Up or Down - December 28, 11:45-12:15AM ET', now)!; expect((b.to - b.from) / 60).toBe(30); });
  it('needs a coin, one day and a time', () => { expect(upDown('Up or Down - March 1, 1PM ET', now)).toBeNull(); expect(upDown('Bitcoin Up or Down this month', now)).toBeNull(); expect(upDown('Did BTC close above $50,000?', now)).toBeNull(); });
  it('knows both hours of a change of the clock', () => { expect(new Date(eastern(Date.UTC(2026, 2, 8), 60)).toISOString().slice(11, 16)).toBe('06:00'); expect(new Date(eastern(Date.UTC(2026, 2, 8), 240)).toISOString().slice(11, 16)).toBe('08:00'); });
});
describe('more names', () => {
  it('knows the clubs of the first leagues', () => { expect(teamsIn('Mainz vs FC Cologne').map((t) => t.name)).toEqual(['Mainz', 'Köln']); expect(teamsIn('Rangers vs Bruins').map((t) => t.league)).toEqual(['NHL', 'NHL']); });
  it('knows a sea shipment', () => { for (const q of ['OOLU3749122', 'furniture from overseas', 'Reefer of avocados']) expect(modeOf(q)).toBe('ocean'); expect(modeOf('medication from a pharmacy nearby')).toBe('local'); expect(modeOf('parcel from overseas to a shop nearby')).toBe('ocean'); expect(modeOf('international parcel to a town nearby')).toBe('parcel'); });
});
describe('one factor of a credit score', () => {
  it('answers the weight first', () => { const a = credit({ question: 'What weight does new credit carry in a FICO Score? Cite the benchmark.' }); expect(a.answer).toMatch(/^New credit counts for 10%/); expect(a.answer).not.toMatch(/Fannie/); });
  it('finds a score after "shows"', () => { expect(credit({ question: 'Pull [VantageScore 4.0] on a card shows 595, DTI 49%' }).scores).toEqual([{ score: 595, possible: true, band: 'subprime' }]); });
});
describe('sensors by their code', () => {
  afterEach(() => vi.unstubAllGlobals());
  it('reads the wind of "41010 buoy / WSPD"', async () => {
    const seen: string[] = []; vi.stubGlobal('fetch', async (u: string | Request) => { seen.push(String(u)); return new Response('#YY MM DD hh mm WDIR WSPD GST WVHT\n#yr mo dy hr mn degT m/s m/s m\n2026 12 29 23 40 120 8.0 9.0 MM\n'); });
    const a = await sensor({ sensor: '41010 buoy', metric: 'WSPD' }, now); expect(seen[0]).toMatch(/41010\.txt/); expect(a).toMatchObject({ value: 8, unit: 'm/s', status: 'live' });
  });
  it('reads the earthquake feed for "USGS / seismic telemetry"', async () => {
    const feed = (made: number, at: number) => vi.stubGlobal('fetch', async () => Response.json({ metadata: { generated: made }, features: [{ properties: { mag: 2.3, place: '15 km S of X, CA', time: at, url: 'https://earthquake.usgs.gov/e/1', status: 'automatic' } }] }));
    feed(now, now - 600_000); expect(await sensor({ sensor: 'USGS', metric: 'seismic telemetry' }, now)).toMatchObject({ status: 'live', value: 2.3 }); feed(now - 7_200_000, now - 8_000_000); expect(await sensor({ sensor: 'USGS', metric: 'seismic telemetry' }, now)).toMatchObject({ status: 'stopped', live: false });
  });
});
describe('papers in one text', () => {
  const none = { po_number: '', vendor: '', order: '', invoice: '', received: '', limit: '', tolerance: '' };
  it('compares the claim with the file, and never adds them', async () => {
    expect(await order({ ...none, order: 'PO check. Claimed: PO-77, Acme, $500. On file: PO-77, Acme, $450.' })).toMatchObject({ status: 'discrepancy', discrepancy: 50 }); expect(claimedIn('Claimed: $5')).toBeNull();
    expect((await order({ ...none, order: 'Claimed: $100. On file: $100', invoice: 'Claimed: $150. On file: $100' })).verified).not.toBe(true);
  });
  it('finds the invoice inside a chain of papers', async () => {
    expect(await ledger({ ...none, invoice: 'INV-107A', ledger: 'PO-107 (15u @ $80 = $1,200) / GRN-107 (15u) / INV-107A ($1,200).' })).toMatchObject({ status: 'reconciled', discrepancy: 0, invoice_total: 1200 });
    expect(await ledger({ ...none, invoice: 'INV-107A', ledger: 'PO-107 (15u @ $80 = $1,200) / GRN-107 (12u) / INV-107A ($1,300)' })).toMatchObject({ status: 'discrepancy', discrepancy: 100 }); expect(paperOf('INV-1', 'INV-107A $5 / PO-1 $5')).toBeNull();
    const whole = (net: string) => `INV-2026-508 ($6,480.00 for 80 units @ $75.00 + 8% VAT) against GL-10442 (${net}) and PO-809 (80 units @ $75.00 + 8% VAT = $6,480.00). Identify the ledger discrepancy.`, two = { invoice: 'INV-2026-508', ledger: 'GL-10442' };
    const gap = await ledger({ ...two, tolerance: whole('$6,000.00') }); expect(gap).toMatchObject({ status: 'discrepancy', discrepancy: 480, invoice_total: 6480, ledger_total: 6000 }); expect(gap.answer).toContain('The whole difference is the tax of USD 480.00');
    expect((await ledger({ invoice: 'INV-1', ledger: 'GL-2', tolerance: 'INV-1 ($100.00 (tax included)) against GL-2 ($101.00), tolerance 2%' })).status).toBe('within_tolerance');
    expect(await ledger({ ...two, tolerance: whole('$6,480.00') })).toMatchObject({ status: 'reconciled', discrepancy: 0 });
    expect(await ledger({ ...none, invoice: '80 units @ $75.00 + 8% VAT = $6,490.00', ledger: '$6,490.00' })).toMatchObject({ status: 'discrepancy' });
    const l = (ledger_: string, tolerance = '') => ledger({ ...none, invoice: 'INV-1', ledger: ledger_, tolerance });
    expect(await l('PO-1 $100 / GRN-1 $80 / INV-1 $80')).toMatchObject({ status: 'discrepancy', discrepancy: 20 }); expect(await l('PO-1 USD 100 / INV-1 EUR 100')).toMatchObject({ status: 'discrepancy', discrepancy: null });
    expect((await l('PO-1 $100 / INV-1 -$100')).reconciled).not.toBe(true); expect((await l('PO-1 $100.00 / INV-1 100.00 EUR')).reconciled).not.toBe(true); expect(await l('PO-1 2.5 units @ $20 / INV-1 $50')).toMatchObject({ status: 'reconciled' }); expect(await l('PO-1 $100 / GRN-1 1u / INV-1 $100 / INV-2 2u')).toMatchObject({ status: 'reconciled' });
    expect(await l('PO-1 $100 / INV-1 $102', '5%')).toMatchObject({ status: 'within_tolerance', reconciled: true }); expect(await l('PO-1 (10u @ $20) / GRN-1 (10u) / INV-1 ($200)')).toMatchObject({ status: 'reconciled', discrepancy: 0 });
  });
});
describe('games of national teams and older league games', () => {
  const at = Date.parse('2026-12-30T00:00:00Z'), files = async (n: string) => (n === 'games/n-peru.txt' ? '1997-06-18\tPeru\tVenezuela\t2\t0\t\tCopa América\tSucre, Bolivia\tneutral\n2025-03-25\tVenezuela\tPeru\t1\t0\t\tFIFA World Cup qualification\tMaturín, Venezuela\t\n2022-12-05\tPeru\tJapan\t1\t1\tJapan\tCup\t\tneutral' : null);
  it('finds the day of any century, the year alone, and the newest game', async () => {
    expect(await game({ game: 'Peru vs Venezuela, 18 June 1997' }, at, files)).toMatchObject({ status: 'final', winner: 'Peru', home_score: 2, date: '1997-06-18' });
    expect(await game({ game: 'Peru vs Venezuela 1997' }, at, files)).toMatchObject({ date: '1997-06-18' }); expect(await game({ game: 'Venezuela vs Peru' }, at, files)).toMatchObject({ winner: 'Venezuela', date: '2025-03-25' });
    expect(await game({ game: 'Peru vs Venezuela, 19 June 1997' }, at, files)).toMatchObject({ status: 'no_game_then', winner: null }); expect(await game({ game: 'Peru vs Venezuela World Cup 1997' }, at, files)).toMatchObject({ status: 'no_game_then' }); expect(nationsIn('Peru vs Venezuela Under 21 1997')).toEqual([]); expect(await game({ game: 'Peru vs Japan 5 December 2022' }, at, files)).toMatchObject({ winner: 'Japan', overtime: 'penalties, won by Japan' });
  });
  it('leaves other sports and wars alone', () => { expect(nationsIn('England v France rugby')).toEqual([]); expect(nationsIn('Did India beat Pakistan in the T20?')).toEqual([]); expect(nationsIn("USA women's team vs Japan")).toEqual([]); expect(nationsIn('DR Congo vs South Korea')).toEqual(['DR Congo', 'South Korea']); });
  it('knows no 31 June', () => expect(dated('31 June 1997')).toBeNull());
});
describe('headlines for a number and an old title', () => {
  afterEach(() => { vi.unstubAllGlobals(); forgetNews(); });
  const page = (title: string, content: string) => ({ query: { pages: [{ title, revisions: [{ slots: { main: { content } } }] }] } });
  it('reads the story that has this number', async () => {
    vi.stubGlobal('fetch', async (u: string | Request) => Response.json(String(u).includes('/items/50966598') ? { id: 50966598, type: 'story', title: 'A licence', url: 'https://github.com/x/y', created_at: '2026-12-19T16:14:51.000Z', points: 5 } : {}));
    expect(await headlines({ topic: '50966598' }, now)).toMatchObject({ status: 'found', top_headline: 'A licence', dates: ['2026-12-19'] }); expect(await headlines({ topic: '11111111' }, now)).toMatchObject({ status: 'none_found', top_headline: null });
  });
  it('finds the day of a quoted title, and nothing for a title that no line holds', async () => {
    const line = "* U.S. President [[Joe Biden]] says that [[Vladimir Putin]] \"cannot remain in power\". [https://www.cnn.com/a (CNN)]"; let hold = line;
    vi.stubGlobal('fetch', async (u: string | Request) => { const x = decodeURIComponent(String(u)); return x.includes('generator=search') ? Response.json(page('Portal:Current events/2022 March 26', `;Politics and elections\n${hold}`)) : Response.json(x.includes('algolia') ? { hits: [] } : { query: { pages: [] } }); });
    const topic = "Biden On Putin: 'For God's Sake, This Man Cannot Remain In Power'"; expect(await headlines({ topic }, now)).toMatchObject({ status: 'found', dates: ['2022-03-26'] });
    hold = '* [[Joe Biden]] visits Ohio. [https://www.cnn.com/b (CNN)]'; forgetNews(); expect((await headlines({ topic }, now)).status).toBe('none_found');
  });
});
describe('a score that only the league grid holds', () => {
  const [a, b] = teamsIn('Mainz vs Köln'), table = "|name_KÖL=[[1. FC Köln]]\n|name_MAI=[[1. FSV Mainz 05|Mainz 05]]\n|match_MAI_KÖL=2–2\n|match_KÖL_MAI=\n";
  it('takes the score of the home game and never the other one', () => { expect(grid(table, a!, b!)).toEqual({ hs: 2, as: 2 }); expect(grid(table, b!, a!)).toBeNull(); });
  it('finds the day of a game without a score', () => {
    const box = (score: string, head = 'Bundesliga') => `\n===${head}===\n====Matches====\n{{football box collapsible\n|date       = 19 December 2026\n|team1      = [[1. FSV Mainz 05|Mainz 05]]\n|score      = ${score}\n|team2      = 1. FC Köln\n}}`;
    expect(awaited(box(''))).toEqual([{ day: '2026-12-19', home: 'Mainz 05', away: '1. FC Köln' }]); expect(awaited(box('2–2'))).toEqual([]); expect(awaited(box('', 'DFB-Pokal'))).toEqual([]); expect(grid(`<!-- |match_MAI_KÖL=3–0 -->${table}`, a!, b!)).toEqual({ hs: 2, as: 2 }); expect(grid(table.replace('2–2', '12-03-2027'), a!, b!)).toBeNull();
  });
});
