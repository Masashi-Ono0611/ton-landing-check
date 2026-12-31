import { describe, expect, it } from 'vitest';
import { arrived } from '../src/arrived.ts';
import { ledger, order } from '../src/books.ts';
import { direction } from '../src/direction.ts';
import { topics } from '../src/evidence.ts';
import { balance } from '../src/facility.ts';
import { twoLists } from '../src/index.ts';
import { lock } from '../src/lock.ts';
import { pick } from '../src/news.ts';
import { rates } from '../src/rates.ts';
import { samples } from '../src/regression.ts';
import { numbersIn } from '../src/uptime.ts';
import { speakable } from '../src/voice.ts';

const said = (a: unknown) => String((a as { answer?: string } | null)?.answer);
describe('faults of the twenty-third probe: long requests with many conditions', () => {
  it('reads "lighting and other" as a part of the power', () => {
    expect(balance('utility feed 1,480 kW, IT load 1,120 kW, chillers 240 kW, UPS losses 70 kW, lighting and other 50 kW', 1480, 1120)).toMatch(/^The parts balance/);
    expect(balance('utility feed 1,480 kW, IT load 1,120 kW, chillers 240 kW, UPS losses 70 kW, lighting and other 40 kW', 1480, 1120)).toMatch(/do not balance/);
  });
  it('counts the days of grace', () => {
    const q = (day: number) => `A container was promised to arrive in Hamburg on 18 December 2026. The carrier now reports actual arrival on ${day} December 2026. The contract allows a grace period of 3 days before penalties. How many days late is it?`;
    expect(arrived(q(24))).toMatchObject({ days_late: 6, days_beyond_grace: 3 }); expect(said(arrived(q(24)))).toContain('3 days beyond the grace period');
    expect(arrived(q(20))).toMatchObject({ days_late: 2, days_beyond_grace: 0 }); expect(said(arrived(q(20)))).toContain('still inside the grace period');
  });
  it('takes a length for no amount', async () => {
    const o = (order: string) => ({ po_number: '', vendor: '', order, invoice: '', received: '', limit: '' }) as never;
    expect(await order(o('We ordered 2 x 4 m timber beams, that is 2 beams of 4 metres, at 18.00 per beam, and were billed 36.00.'))).toMatchObject({ status: 'verified' });
    expect(await order(o('We ordered 2 x 4 m timber beams at 18.00 each and were billed 18.00.'))).not.toMatchObject({ status: 'verified' });
  });
  it('adds the incidents and leaves out maintenance that the contract excludes', () => {
    const q = 'Our contract promises 99.95% availability per calendar month for the checkout API. In December 2026 we recorded two incidents: 12 minutes on 4 December and 9 minutes on 19 December. Planned maintenance of 30 minutes on 10 December is excluded by the contract. Did we meet the SLA, and how many minutes of budget were left?';
    expect(numbersIn(q, q, Date.UTC(2027, 0, 1))).toMatchObject({ compliant: true }); expect(said(numbersIn(q, q, Date.UTC(2027, 0, 1)))).toContain('1.32 minutes');
    const bad = q.replace('9 minutes', '11 minutes'); expect(numbersIn(bad, bad, Date.UTC(2027, 0, 1))).toMatchObject({ compliant: false });
  });
  it('finds the line that differs in two lists', async () => {
    const l = twoLists('Please reconcile these. Invoices: INV-1 1,250.00, INV-2 480.50, INV-3 99.90. Ledger: INV-1 1,250.00, INV-2 480.05, INV-3 99.90. Which line differs and by how much?')!;
    expect(said(await ledger({ ...l, tolerance: '' }))).toContain('INV-2 is 480.50 on the invoice and 480.05 in the ledger');
    expect(twoLists('Is invoice INV-1 of 100.00 in the ledger?')).toBeNull();
  });
  it('compares build times', () => {
    expect(samples('Build times in seconds before the change were 312, 305, 318, 309 and 311. After the change they were 352, 348, 361, 355 and 350.')).toMatchObject({ status: 'regression', mean_before: 311, mean_after: 353.2 });
  });
  it('gives each hold its own end', () => {
    const a = lock({ question: 'A fare was booked on 30 December 2026 at 15:30 UTC. The fare is guaranteed for 48 hours and the seats are held for 72 hours. When does each end?' }, Date.UTC(2026, 11, 31));
    expect(said(a)).toMatch(/fare: until 2027-01-01 15:30 UTC.*seats: until 2027-01-02 15:30 UTC/);
  });
  it('turns the answer for "is it false that"', () => {
    expect(direction('/sanctions', 'Is it false that Deutsche Bank is on the OFAC SDN list?', 'No. "Deutsche Bank" does not match any entry.')).toMatch(/^Yes, that is false\./);
    expect(direction('/sanctions', 'Is it false that Sberbank is on the OFAC SDN list?', 'Yes, "Sberbank" is on it.')).toMatch(/^No, that is not false\./);
    expect(direction('/sanctions', 'Is Sberbank on the OFAC SDN list?', 'Yes, "Sberbank" is on it.')).toMatch(/^Yes, "Sberbank"/);
  });
  it('keeps the subject and not the frame', () => {
    const t = topics("I am reviewing whether cognitive behavioural therapy helps with chronic insomnia in adults. Please find published studies, tell reviews from single trials, and quote each paper's own conclusion.");
    expect(t).toContain('insomnia'); expect(t).not.toContain('am');
  });
  it('gives no line without the event that was asked', () => {
    const i = (text: string) => ({ day: '2026-12-01', category: 'Business', story: '', text, url: text, paper: 'AP' });
    expect(pick([i('European ports get a new customs system.'), i('Strikes close European ports.')], ['strikes', 'european', 'ports']).map((x) => x.text)).toEqual(['Strikes close European ports.']);
  });
  it('writes out a flight and a gate', () => {
    const s = speakable('Flight BA117 leaves from gate B32.').map((x) => (typeof x === 'string' ? x : x.say)).join('');
    expect(s).toContain('B A one one seven'); expect(s).toContain('gate B thirty-two');
  });
  it('keeps what a review of these fixes found', async () => {
    const o = (order: string) => ({ po_number: '', vendor: '', order, invoice: '', received: '', limit: '' }) as never, now = Date.UTC(2027, 0, 1), sla = (q: string) => numbersIn(q, q, now);
    expect(await order(o('We ordered 2 x 4 kg bags, that is 2 bags of 4 kg, at 18.00 per kg and were billed 36.00.'))).not.toMatchObject({ status: 'verified' });
    expect(sla('Our SLA is 99.95% for December 2026. We had two incidents: 15 minutes each. Did we meet it?')).toMatchObject({ compliant: false });
    expect(sla('Our SLA is 99.95% for December 2026. We had 50 minutes of total downtime including 30 minutes of planned maintenance. Maintenance is excluded by the SLA. Did we meet it?')).toMatchObject({ compliant: true });
    expect(direction('/sla', 'Is it false that we did not meet the SLA? We had 10 minutes of downtime.', 'Yes, the service kept its target of 99.95%.')).toMatch(/^Yes, that is false\./);
    const read = async () => ({ DFR: { pct: 2, date: '2026-12-31' }, MRR_FR: { pct: 2.15, date: '2026-12-31' } }) as never;
    expect(said(await rates({ rate: 'ECB main refinancing', question: 'What are the ECB main refinancing rate and the deposit facility rate?' }, read, now))).toMatch(/2\.15%[^]*2%/);
    const old = await rates({ rate: 'ECB main refinancing', question: 'What were the ECB main refinancing and deposit facility rates in January 2020?' }, read, now);
    expect(old.rate_pct).toBeNull();
  });
});
