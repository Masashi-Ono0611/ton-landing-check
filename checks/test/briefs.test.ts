import { describe, expect, it } from 'vitest';
import { allowances, appliance, billedTwice, inTime, lines, lowerPue, position, withTax } from '../src/briefs.ts';
import { order } from '../src/books.ts';
import { bothOf } from '../src/fx.ts';
import { twoTowns } from '../src/index.ts';
import { pick } from '../src/news.ts';
import { forMe } from '../src/air.ts';
import { counted } from '../src/ontime.ts';
import { pair } from '../src/pairs.ts';
import { type Entry, type Lists, namesOf, screen } from '../src/sanctions.ts';
import { daysNamed } from '../src/weather.ts';

describe('whole requests that are only arithmetic', () => {
  it('takes a discount from one line only, and then the tax', () => {
    const q = (bill: string) => `We ordered 20 chairs at 45.00 and 5 tables at 120.00, with 10% discount on the chairs only and 20% VAT on everything. The invoice says ${bill}. Is it right?`;
    expect(lines(q('1,692.00'))).toMatchObject({ status: 'verified', computed_total: 1692 }); expect(lines(q('1,800.00'))).toMatchObject({ status: 'discrepancy', discrepancy: 108 });
    expect(lines(q('1,692.00').replace('Is it right?', 'Shipping was 30.00.'))).toBeNull();
  });
  it('takes the tax out of a gross sum', () => {
    expect(withTax('Invoice total is 1,200.00 EUR incl. 20% VAT. The ledger shows 1,000.00 net and 200.00 VAT. Do they agree?')).toMatchObject({ status: 'reconciled' });
    expect(withTax('Invoice total is 1,200.00 EUR incl. 20% VAT. The ledger shows 960.00 net and 240.00 VAT. Do they agree?')).toMatchObject({ status: 'discrepancy' });
  });
  it('works out a lower PUE', () => {
    expect(lowerPue('We plan to cut PUE to 1.3. What does that save per year at 0.12 euros per kWh?', 900, 600)).toContain('save 120 kW'); expect(lowerPue('We plan to cut PUE to 1.3. What does that save per year at 0.12 euros per kWh?', 900, 600)).toContain('126,144.00 euros');
    expect(lowerPue('The reported PUE is 1.3.', 900, 600)).toBeNull();
  });
  it('compares two promises of uptime', () => {
    expect(String(allowances('Provider A promises 99.9% and provider B 99.99%, both per month of 30 days. How many minutes of downtime does each allow, and what is the difference?')!.answer)).toMatch(/43\.2 minutes.*4\.32 minutes.*38\.88 minutes/);
    expect(allowances('We promised 99.9% and had 99.95%. Was 20 minutes of downtime allowed?')).toBeNull();
  });
  it('counts the way to a room that is held', () => {
    expect(inTime('A hotel holds our room until 18:00 in Berlin on 3 January 2027. Our flight lands at 17:20 and the ride takes 50 minutes. Will the hold still be valid?')).toMatchObject({ status: 'expired', minutes_late: 10 });
    expect(inTime('The hotel keeps the room until 6:00 pm. We arrive at 5:10 pm and the walk takes 20 minutes.')).toMatchObject({ status: 'held', minutes_late: -30 });
    expect(inTime('The hotel keeps the room until 18:00 UTC. We land at 17:20 CET and the ride takes 50 minutes.')).toBeNull();
  });
  it('prices a heater', () => {
    expect(appliance('How much does it cost to run a 1.5 kW heater for 6 hours a day in January at 0.32 euros per kWh?')).toMatchObject({ price: 89.28, energy_kwh: 279 });
    expect(appliance('How much does it cost to run a 1500 W heater for 6 hours a day for 31 days at 32 cents per kWh?')).toMatchObject({ price: 89.28 });
  });
  it('never clears a second invoice for the same goods', async () => {
    const q = 'PO-77: 10 chairs at 45.00 each, total 450.00. The invoice INV-9 is for 450.00 and a second invoice INV-10 for the same 10 chairs is also 450.00. Received 10 chairs. Should we pay both?';
    expect(billedTwice(q)).toContain('INV-9 and INV-10'); expect(await order({ po_number: '', vendor: '', order: q, invoice: '', received: '', limit: '' })).toMatchObject({ status: 'discrepancy', verified: false });
    expect(billedTwice('PO-9: 4 desks at 200.00 each. INV-3 is for 800.00.')).toBeNull();
  });
  it('converts to two currencies', () => {
    expect(bothOf('Convert 1,250 Swiss francs to euros and to US dollars.')!.map((x) => x.to_currency)).toEqual(['EUR', 'USD']); expect(bothOf('Convert 1,250 Swiss francs to euros.')).toBeNull();
  });
  it('compares two towns in a statement', () => {
    expect(twoTowns('Oslo was colder than Helsinki on 5 January 2024. True?')).toEqual({ towns: ['Oslo', 'Helsinki'], low: true });
  });
  it('takes "strikes vehicles" for no walkout', () => {
    const i = (text: string) => ({ day: '2026-12-01', category: 'Business', story: '', text, url: text, paper: 'AP' });
    expect(pick([i('A Boeing 767 cargo plane overshoots the runway and strikes vehicles.'), i('Boeing workers end a strike after seven weeks.')], ['boeing', 'strike']).map((x) => x.text)).toEqual(['Boeing workers end a strike after seven weeks.']);
  });
  const e = (n: string[], t: Entry['t'] = 'e'): Entry => ({ l: 'SDN', i: n[0]!, t, n, g: 'RUSSIA-EO14024' }), now = Date.UTC(2027, 0, 1);
  const lists: Lists = { read: '2026-12-31', dates: { SDN: '2026-12-18', 'OFAC-other': '2026-12-18', UN: '2026-12-18', UK: '2026-12-18', EU: '2026-12-18' }, entries: [e(['OPEN JOINT-STOCK COMPANY ROSNEFT OIL COMPANY', 'ROSNEFT']), e(['KADYROV, Ramzan Akhmatovich'], 'p')] };
  it('searches each of several names by itself', () => {
    const ask = (question: string, name = question) => screen({ name, list: 'OFAC SDN', question }, lists, now);
    for (const q of ['Before a payment, screen both Rosneft and Siemens AG against the OFAC SDN list and tell me which one is blocked.', 'Are Siemens AG and Rosneft on the OFAC SDN list?']) { const a = ask(q); expect(a).toMatchObject({ listed: true, status: 'name_listed' }); expect(a.answer).toContain('Listed: "Rosneft". No entry found: "Siemens AG".'); }
    expect(ask('', 'Rosneft, Siemens AG')).toMatchObject({ listed: true });
    const k = ask('Is Ramzan Kadyrov or Joe Biden on the OFAC list?'); expect(k.listed).not.toBe(false); expect(k.answer).not.toContain('None of them is listed'); expect(k.answer).toMatch(/Listed[^.]*"Ramzan Kadyrov"/);
    expect(ask('Are payments to Marks and Spencer allowed under OFAC?').answer).toContain('"Marks and Spencer"');
    expect(ask('Are Siemens AG and Toyota Motor on the OFAC SDN list?')).toMatchObject({ listed: false });
    expect(namesOf('Rosneft Oil Company, Inc.')).toBeNull();
  });
  it('reads the days that a question names', () => {
    const d = (s: string) => daysNamed(s, '2026-12-31');
    expect(d('Rain in Lisbon on 3 January 2027?')).toEqual(['2027-01-03', '2027-01-03']); expect(d('Wind on 2 and 3 January?')).toEqual(['2027-01-02', '2027-01-03']); expect(d('Snow on January 5th?')).toEqual(['2027-01-05', '2027-01-05']);
    expect(d('It may 5 times rain')).toBeNull(); expect(d('Rain tomorrow?')).toBeNull();
  });
  it('counts what shares are worth', () => {
    expect(position('I own 10 shares of Apple bought at 150 dollars.', 300)!.data).toMatchObject({ value_usd: 3000, gain_usd: 1500, gain_percent: 100 });
    expect(position('I bought 5 shares of NVIDIA for 900 dollars in total. Am I up?', 135.14)!.data).toMatchObject({ cost_usd: 900, gain_usd: -224.3 });
    expect(position('What is Apple at?', 300)).toBeNull();
  });
  it('says what an index means for the one who asks', () => {
    expect(forMe('I have asthma. Is it OK to run?', 120)).toContain('Better not'); expect(forMe('Is it safe to run?', 170)).toMatch(/^No/); expect(forMe('What is the AQI?', 120)).toBe('');
  });
  it('counts business days from the dates of a shipment', () => {
    expect(counted('Shipped on Monday 21 December 2026 with a promise of 5 business days. The parcel arrived on 30 December 2026. Was it late, counting 25 December as a holiday?')).toMatchObject({ status: 'late' });
    expect(counted('Shipped on 18 December 2026 with 3 business days promised. It arrived on 23 December 2026.')).toMatchObject({ status: 'on_time' });
  });
  it('splits two companies that a sentence checks', () => {
    expect(pair('/registry', 'Before we sign, check that Novartis AG and Roche Holding AG are both active Swiss companies.')!.map((x) => x.value)).toEqual(['Novartis AG', 'Roche Holding AG']);
  });
  it('leaves a sum alone when a condition changes it', () => {
    expect(position('I bought 10 shares of Apple in 2024 at $150 each. What is my gain?', 200)!.data).toMatchObject({ gain_usd: 500 }); expect(position('I bought 10 shares of Apple on 3 May 2024 for $150 each. Gain?', 200)!.data).toMatchObject({ gain_usd: 500 });
    expect(lines('2 chairs at $100 each and 2 desks at $200 each. 10% discount on chairs only, 20% VAT on desks only. Invoice says $696. Is it right?')).toBeNull();
    expect(lines('2 office chairs at $100 each and 2 office desks at $200 each. 10% discount on office chairs only. Invoice says $540. Is it right?')).toMatchObject({ status: 'discrepancy', computed_total: 580 });
    expect(billedTwice('PO-77: 10 chairs at 45.00 each. The invoice INV-9 is for 450.00 and a second invoice INV-10 from the same vendor is for unrelated work.')).toBeNull(); expect(billedTwice('INV-9 is for 450.00 and a second invoice INV-10 from the same vendor is for 90.00.')).toBeNull();
    expect(inTime('Hotel holds our room until 00:30 on 2027-01-03. We land at 23:30 on 2027-01-02 and the ride takes 30 minutes.')).toBeNull(); expect(inTime('Hotel holds our room until 00:30. We land at 23:30 and the ride takes 30 minutes.')).toBeNull();
  });
});
