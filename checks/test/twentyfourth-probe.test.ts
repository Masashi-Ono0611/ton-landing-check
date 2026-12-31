import { describe, expect, it } from 'vitest';
import { companyIn } from '../src/asked.ts';
import { byRule, changeCost, clash } from '../src/briefs.ts';
import { order } from '../src/books.ts';
import { credit } from '../src/credit.ts';
import { manyOf } from '../src/fx.ts';
import { lock } from '../src/lock.ts';
import { spot } from '../src/packages.ts';
import { pair } from '../src/pairs.ts';
import { type Entry, type Lists, namesOf, screen } from '../src/sanctions.ts';
import { signup } from '../src/signup.ts';

const e = (n: string[], t: Entry['t'] = 'e'): Entry => ({ l: 'SDN', i: n[0]!, t, n, g: 'RUSSIA-EO14024' });
const lists: Lists = { read: '2026-12-31', dates: { SDN: '2026-12-18', 'OFAC-other': '2026-12-18', UN: '2026-12-18', UK: '2026-12-18', EU: '2026-12-18' }, entries: [e(['SBERBANK EUROPE AG']), e(['PUBLIC JOINT STOCK COMPANY SBERBANK OF RUSSIA']), e(['GAZPROMBANK JOINT STOCK COMPANY', 'GAZPROMBANK']), e(['BANK ROSSIYA'])] };
const ask = (question: string) => screen({ name: question, list: 'OFAC SDN', question }, lists, Date.UTC(2027, 0, 1));
describe('faults of the twenty-fourth probe', () => {
  it('never clears a listed firm that stands in a list or is written a little wrong', () => {
    const a = ask('Our payment run of 4 January 2027 has three beneficiaries: Gazprombank, Deutsche Telekom AG and Bank Rossiya. Please screen each against the OFAC SDN list.'); expect(a.listed).toBe(true); expect(a.answer).toContain('Listed: "Gazprombank" and "Bank Rossiya". No entry found: "Deutsche Telekom AG".');
    const b = ask("Two names stand on an invoice exactly as written here: 'Sber Bank Europe AG' and 'Sperbank of Russia'. Please screen both against the OFAC SDN list."); expect(b.listed).not.toBe(false); expect(b.answer).toContain('Not cleared: "Sber Bank Europe AG" and "Sperbank of Russia"');
    expect(ask('Is Siemens AG on the OFAC SDN list?').status).toBe('no_match'); expect(namesOf("the firm's invoice and the buyer's order")).toBeNull();
  });
  it('sees that a length and an end do not fit', () => {
    const q = 'The agent confirmed a hold for 24 hours at 10:00 UTC on 31 December 2026 and wrote that it ends at 10:00 UTC on 2 January 2027. Until when is the fare really held?';
    expect(lock({ question: q, booking: '' })).toMatchObject({ status: 'numbers_do_not_fit', end_by_length: '2027-01-01T10:00:00.000Z' }); expect(clash(q.replace('2 January', '1 January'))).toBeNull();
  });
  it('finds the package, the company and the sums inside a long request', () => {
    expect(spot('We are auditing a Python service before its release on 15 January 2027. It pins jinja2 3.1.2. Please tell us which advisories affect it.')).toBe('pypi:jinja2@3.1.2'); expect(spot('Our Python 3.12 service pins jinja2 3.1.2 and flask 2.0.1.')).toBeNull();
    expect(companyIn('Our KYC file for a new counterparty, Airbus SE, needs the LEI, the legal jurisdiction and the next renewal date.').name).toBe('Airbus SE'); expect(companyIn('For a supplier file please build a short profile of Volkswagen AG: legal name, register number, LEI').name).toBe('Volkswagen AG');
    expect(manyOf('We must book three foreign invoices today: 12,400 Swiss francs, 3,150 British pounds and 880,000 Japanese yen. Please convert each into euros at the latest reference rate.')).toEqual([{ from_currency: 'CHF', to_currency: 'EUR', amount: '12400' }, { from_currency: 'GBP', to_currency: 'EUR', amount: '3150' }, { from_currency: 'JPY', to_currency: 'EUR', amount: '880000' }]);
    expect(manyOf('Convert 100 dollars to euros.')).toBeNull();
  });
  it('asks for both of two things', () => {
    const v = (p: string, q: string) => pair(p, q)?.map((x) => x.value || x.name) ?? null;
    expect(v('/ip', 'Our log shows logins from 185.220.101.47 and from 9.9.9.9. Please tell us for each.')).toEqual(['185.220.101.47', '9.9.9.9']); expect(v('/reserves', 'Our policy allows USDT and USDC. Which report is older?')).toEqual(['USDT', 'USDC']);
    expect(v('/scan', 'Please check https://www.who.int/ and http://example.org/ for threats.')).toEqual(['https://www.who.int/', 'http://example.org/']); expect(v('/game', 'We need the final score of Super Bowl XLVIII, and the winner of the 2014 FIFA World Cup final with its score.')).toEqual(['Super Bowl XLVIII', '2014 FIFA World Cup final']);
  });
  it('puts each score on its own scale', () => {
    const a = credit({ question: 'A loan applicant shows three scores on one report: a FICO Score 8 of 742, a VantageScore 4.0 of 688 and a FICO Auto Score 9 of 905. Please tell us which band each falls in.' });
    expect(a.answer).toMatch(/742 is possible on the scale of the FICO Score .*"very good"/); expect(a.answer).toMatch(/688 is possible on the scale of the VantageScore/); expect(a.answer).toMatch(/905 is NOT possible/);
  });
  it('counts all signs of a sign-up log', async () => {
    const a = await signup({ subject: 'One device creating 9 accounts in 20 minutes, 4 failed phone verifications, and addresses at guerrillamail.com and gmail.com.' }, async (d) => d === 'guerrillamail.com', (async () => null) as never, (async () => null) as never);
    expect(a.answer).toContain('from 3 signs');
  });
  it('names the figure that is wrong', async () => {
    const q = 'The purchase order says 10 units at 20.00 each with a total of 250.00. The invoice is for 200.00. Is the invoice right?';
    expect((await order({ po_number: '', vendor: '', order: q, invoice: '', received: '', limit: '' })).answer).toContain('the wrong figure is the total that the order states');
  });
  it('works out a change of a ticket and a rule for a loan', () => {
    expect(changeCost('Ticket 420 dollars, non refundable, change fee 75 plus fare difference. The new flight costs 510. What do I pay to change?')).toMatchObject({ amount_to_pay: 165 }); expect(changeCost('Ticket 420 dollars, change fee 75 plus fare difference. The new flight costs 380.')).toMatchObject({ amount_to_pay: 75 });
    const r = 'The rule is debt under 36% and a score of 620 or more. Pass?'; expect(byRule(r, 38, 640)).toMatch(/^No.*38%.*not met.*640.*\(met\)/); expect(byRule(r, 30, 640)).toMatch(/^Pass/); expect(byRule('Income 5,000 a month.', 38, 640)).toBeNull();
  });
  it('drops no name, no sum and no condition', () => {
    const a = ask('Please screen Bank Rossiya, Deutsche Telekom AG, "Siemens AG" and "Airbus SE" against the OFAC SDN list.'); expect(a.listed).toBe(true); expect(a.answer).toMatch(/^4 names.*Listed: "Bank Rossiya"/);
    expect(ask('Screen "Siemens AG" and Bank Rossiya against the OFAC SDN list.').listed).toBe(true);
    expect(manyOf('Convert 100 USD, 200 GBP and 300 JPY to CHF.')!.map((p) => p.from_currency)).toEqual(['USD', 'GBP', 'JPY']); expect(manyOf('Convert 100 USD and 200 CHF to CHF.')).toBeNull();
    expect(changeCost('Ticket USD 420, change fee USD 75 plus fare difference. The new flight costs EUR 510.')).toBeNull();
    expect(byRule('My score is 640. The rule is DTI under 36% or a score of 620 or more. Pass?', 40, 640)).toMatch(/^Pass/);
    expect(clash('My 24 hour fare hold starts at 10:00 UTC on 31 December 2037 and ends at 12:00 UTC on 1 January 2038. Is it active now?')).toMatchObject({ locked: false });
  });
});
