import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { settle } from '../src/asks.ts';
import { credit } from '../src/credit.ts';
import { boundedRefund, cancelledUnits, limitMoved, partOutage, plainPolicy, ratedBills, spfMany, splitOverhead, swapped, unreadPorts } from '../src/figures.ts';
import { toldEvents } from '../src/parcel.ts';
import { ports } from '../src/ports.ts';
import { quote } from '../src/quote.ts';
import { twoEnds } from '../src/reckon.ts';
import { signup } from '../src/signup.ts';

/** The same row of numbers in each run. */
const dice = (seed: number) => { let x = seed; const next = () => { x = (x * 1103515245 + 12345) % 2147483648; return x / 2147483648; }; return (a: number, b: number) => a + Math.floor(next() * (b - a + 1)); };
const silent = (f: (q: string) => unknown, l: string[]) => { for (const q of l) expect(f(q), q).toBeNull(); };
const no = async () => null;

describe('ports: a policy with a service beside each port', () => {
  const ask = async (question: string) => ports({ question }, no);
  it('reads every permission', async () => {
    const a = await ask('Our internal library catalog permits HTTPS on TCP 443 and Z39.50 on TCP 210. Its synthetic compliance inventory reads 443/tcp open https, 210/tcp open z39.50, 80/tcp closed http. Does the inventory satisfy the approved policy?');
    expect(a).toMatchObject({ compliant: true }); expect(a.answer).toMatch(/^Compliant/);
    expect(await ask('The clinic allows DICOM over TCP 104, HL7 v2.5 over TCP 2575 and NTP over UDP 123. The inventory reads 104/tcp open dicom, 2575/tcp open hl7, 123/udp open ntp. Does it meet the policy?')).toMatchObject({ compliant: true });
    expect(await ask('The policy permits HTTPS on TCP 443. It also permits Z39.50 on TCP 210. The scan reads 443/tcp open https, 210/tcp open z39.50. Compliant?')).toMatchObject({ compliant: true });
  });
  it('still finds a port that no sentence allows', async () => {
    expect(await ask('The catalog permits HTTPS on TCP 443 and Z39.50 on TCP 210. The inventory reads 443/tcp open https, 210/tcp open z39.50, 23/tcp open telnet. Does it satisfy the policy?')).toMatchObject({ compliant: false });
    expect(await ask('The catalog permits HTTPS on TCP 443 and DNS on TCP 53. The inventory reads 443/tcp open https, 53/udp open domain. Does it satisfy the policy?')).toMatchObject({ compliant: false });
  });
  it('calls nothing a breach that it could not read', async () => {
    const a = await ask('We permit only TCP 443. Staging hosts are approved to use TCP 8000 to 8100 as well. The scan reads 443/tcp open https, 8050/tcp open http. Compliant?'); expect(a.compliant).toBeNull(); expect(a.answer).toMatch(/^Not decided/);
    for (const q of ['We permit SSH on TCP 22 only from the office and HTTPS on TCP 443.', 'We permit SSH on TCP 22 and HTTPS on TCP 443, and FTP is not permitted.']) expect((await ask(`${q} The scan reads 22/tcp open ssh, 443/tcp open https. Does this satisfy the policy?`)).compliant, q).not.toBe(false);
    for (const w of ['forbid', 'never allow', 'block']) expect((await ask(`The rules allow HTTPS on TCP 443 and ${w} SSH on TCP 22. The scan reads 22/tcp open ssh, 443/tcp open https. Does it comply?`)).compliant, w).not.toBe(true);
    expect((await ask('We permit HTTPS on TCP 443 and do not permit SSH on TCP 22. The scan reads 22/tcp open ssh, 443/tcp open https. Does this satisfy the policy?')).compliant).toBe(false);
    for (const p of ['The policy does not permit Z39.50 on TCP 210.', 'The policy permits HTTPS on TCP 443 but not Z39.50 on TCP 210.', 'SSH on TCP 22 is not permitted from the street.', 'Is Z39.50 on TCP 210 permitted?']) { expect(plainPolicy(p), p).toBe(p); expect(unreadPorts(p, [210, 22]), p).toEqual([]); }
  });
});

describe('an outage in full and one in part', () => {
  const Q = (goal: number, span: number, a: string, b: string, w: number) => `A newspaper guarantees ${goal}% availability over ${span.toLocaleString('en-US')} monitored minutes. Its only incidents were ${a} minutes of complete downtime and ${b} minutes of impaired article access, weighted at ${w}% by the publisher. Does it pass under weighted and full-duration accounting?`;
  it('gives both verdicts', () => {
    const a = partOutage(Q(99.9, 10_000, 'four', 'twelve', 50))!; expect(a).toMatchObject({ weighted_minutes: 10, full_minutes: 16, allowed_minutes: 10, status: 'depends_on_the_rule', compliant: null }); expect(a.answer).toMatch(/^It depends on the way of counting: yes with weights, no with full durations/); expect(a.answer).toMatch(/fails by 6 minutes/);
    expect(partOutage('Our SLA is 99.9% over a period of 500 hours. There was a 12-minute full outage and a 40-minute partial outage weighted at 0.5. Met?')).toMatchObject({ status: 'missed', weighted_minutes: 32 });
    expect(partOutage('We guarantee 99.9% over 10,000 monitored minutes. Degraded search for twelve minutes counted at half, and four minutes offline. Pass?')).toMatchObject({ weighted_minutes: 10 });
    expect(settle('/sla', Q(99.9, 10_000, 'four', 'twelve', 50))!.status).toBe('depends_on_the_rule');
  });
  it('agrees with plain arithmetic', () => { const r = dice(7); for (let i = 0; i < 300; i++) { const g = r(900, 999) / 10, span = r(50, 900) * 100, a = r(1, 90), b = r(1, 200), w = r(1, 99), x = partOutage(Q(g, span, String(a), String(b), w))!; expect(x.weighted_minutes).toBeCloseTo(a + b * w / 100, 5); expect(x.full_minutes).toBe(a + b); const may = span * (100 - g) / 100, one = a + b * w / 100 <= may + 1e-7, two = a + b <= may + 1e-7; expect(x.status).toBe(one === two ? (one ? 'met' : 'missed') : 'depends_on_the_rule'); } });
  it('is silent when a part is not clear', () => silent(partOutage, [Q(99.9, 10_000, 'four', 'twelve', 50).replace('Its only', 'Two planned minutes were excluded. Its only'), Q(99.9, 10_000, 'four', 'three periods of twelve', 50), 'We guarantee 99.9% over 10,000 monitored minutes. Four minutes of complete downtime, weighted at 50%, and twelve minutes of slow access. Pass?', Q(99.9, 10_000, 'four', 'twelve', 50).replace('impaired article', 'some'), Q(99.9, 10_000, 'about four', 'twelve', 50), Q(99.9, 10_000, 'four', 'twelve', 50).replace(', weighted at 50%', '')]));
});

describe('cancelled units with a full refund', () => {
  const Q = 'A private order for swimming lessons covers 18 sessions at USD 40 each. Three instructor-cancelled sessions qualify for full refunds. The school invoiced USD 680 without additional charges. What amount should we actually pay?';
  it('takes them off and looks at the invoice', () => {
    expect(settle('/order', Q)).toMatchObject({ payable: 600, billed_total: 680, difference: 80 }); expect(settle('/order', Q)!.answer).toMatch(/^USD 600 is payable/);
    expect(cancelledUnits('We ordered 12 yoga classes at $25 per class. Two of them were cancelled and get a full refund. What is payable?')).toMatchObject({ payable: 250 });
    expect(cancelledUnits('We booked 9 tours for €31.50 each. 4 tours were cancelled by the operator and are fully refunded. They billed us €157.50. Is that right?')).toMatchObject({ payable: 157.5, difference: 0 });
  });
  it('agrees with plain arithmetic', () => { const r = dice(11); for (let i = 0; i < 200; i++) { const n = r(5, 60), k = r(1, 4), c = r(100, 9999), t = r(100, 90000); expect(cancelledUnits(`The order covers ${n} visits at EUR ${(c / 100).toFixed(2)} each. ${k} cancelled visits qualify for full refunds. The clinic invoiced EUR ${(t / 100).toFixed(2)}. What should we pay?`)).toMatchObject({ payable: (n - k) * c / 100, difference: Number(((t - (n - k) * c) / 100).toFixed(2)) }); } });
  it('is silent when a word changes the sum', () => silent(cancelledUnits, [Q.replace('qualify', 'do not qualify'), Q.replace('full refunds', 'full refunds only with notice'), Q.replace('full refunds', 'partial refunds'), Q.replace('The school', 'Two sessions were missed. The school'), Q.replace('The school invoiced', 'We already paid USD 100. The school invoiced'), Q.replace('without additional charges', 'plus 10% tax'), Q.replace('instructor-cancelled sessions', 'cancelled lessons'), Q.replace('invoiced USD', 'invoiced EUR')]));
});

describe('a refund with a floor or a ceiling', () => {
  const Q = "My unused paragliding flight cost EUR 220. The cancellation agreement says, 'Refund 70% of the fare, with a guaranteed minimum refund of EUR 175.' If I cancel today, how much should the operator reimburse me?";
  it('applies the limit only where it bites', () => {
    expect(settle('/fare', Q)).toMatchObject({ amount_back: 175, kept: 45 }); expect(settle('/fare', Q)!.answer).toMatch(/^EUR 175 is due back/);
    expect(boundedRefund(Q.replace('175', '100'))).toMatchObject({ amount_back: 154 });
    expect(boundedRefund("My tour cost USD 400. Policy: 'Refund 50% of the price, up to USD 150.' How much is the refund?")).toMatchObject({ amount_back: 150 });
    expect(boundedRefund('I paid $90 for a class. The operator keeps 20% of the fare, with a minimum charge of $25. I cancel. How much do I get back?')).toMatchObject({ amount_back: 65 });
    expect(boundedRefund('My ticket cost EUR 300. Refund 60% of the fare, with a minimum cancellation charge of EUR 150. How much is my refund if I cancel?')).toMatchObject({ amount_back: 150 });
  });
  it('agrees with plain arithmetic', () => { const r = dice(3); for (let i = 0; i < 300; i++) { const f = r(50, 900), p = r(1, 99), x = r(1, f), low = r(0, 1); expect(boundedRefund(`I paid GBP ${f} for a boat trip. The rules say: 'Refund ${p}% of the fare, ${low ? 'at least' : 'at most'} GBP ${x}.' What refund is due?`)!.amount_back).toBeCloseTo((low ? Math.max : Math.min)(f * p / 100, x), 2); } });
  it('is silent with one more condition', () => silent(boundedRefund, [Q.replace("175.'", "175, only before departure.'"), Q.replace("175.'", "175 per passenger.'"), Q.replace('EUR 175', 'USD 175'), Q.replace('with a guaranteed', 'the waived'), Q.replace("175.'", "175, less a fee of EUR 10.'"), Q.replace("175.'", "175 within 24 hours.'"), Q.replace('175', '400'), Q.replace("175.'", "175 in vouchers, unless the weather is bad.'")]));
});

describe('a credit limit that moves between two cards', () => {
  const Q = 'My US credit card issuer offers to shift $2,000 of my credit limit from one card to another. Both currently have $5,000 limits and $1,500 balances. How would this redistribution affect individual and overall utilization?';
  it('gives each card and the sum', () => {
    expect(settle('/credit', Q)).toMatchObject({ giving_card_before: '30%', giving_card_after: '50%', receiving_card_after: '21.43%', combined: '30%' });
    expect(limitMoved('Move $1,000 of credit limit from card B to card A. Card A has a $4,000 limit and a $1,000 balance, card B has a $6,000 limit and a $3,000 balance. Utilization?')).toMatchObject({ giving_card_after: '60%', receiving_card_after: '20%', combined: '40%' });
  });
  it('agrees with plain arithmetic', () => { const r = dice(5), pct = (b: number, l: number) => `${Number((b / l * 100).toFixed(2))}%`; for (let i = 0; i < 200; i++) { const l = r(20, 200) * 100, b = r(1, 90) * 50, x = r(1, l / 100 - 1) * 100, f = (n: number) => `$${n.toLocaleString('en-US')}`; expect(limitMoved(`Can I move ${f(x)} of my limit from one card to the other? Each card has a ${f(l)} limit and a ${f(b)} balance. What is my utilization?`)).toMatchObject({ giving_card_after: pct(b, l - x), receiving_card_after: pct(b, l + x), combined: pct(b, l) }); } });
  it('is silent about a debt that moves, a payment, or cards that it cannot tell apart', () => silent(limitMoved, [Q.replace('of my credit limit', 'of my balance'), `${Q} I also pay off $500.`, 'Move $1,000 of credit limit from one card to another. One has a $4,000 limit and a $1,000 balance, the other has a $6,000 limit and a $3,000 balance. Utilization?', Q.replace('$2,000', '$5,000'), Q.replace('Both', 'Both of my three cards')]));
  it('does not call 30% under 30%', () => { const say = (n: number) => String(credit({ question: `I have a balance of $${n} and a credit limit of $5,000. What is my utilization?` }).answer); expect(say(1500)).toMatch(/exactly 30%, so not under it/); expect(say(1400)).toMatch(/under the usual advice/); expect(say(1501)).toMatch(/More than 30%/); });
});

describe('one SPF record and several senders', () => {
  const Q = "A mail administrator configured the sole SPF record as 'v=spf1 ip4:192.0.2.150 ~ip4:192.0.2.151 -all'. How should a receiver classify connections from 192.0.2.150, 192.0.2.151 and 192.0.2.152, respectively, and which terms count toward the DNS lookup limit?";
  const all = (q: string) => (spfMany(q)?.results as { spf_result: string }[] | undefined)?.map((x) => x.spf_result);
  it('walks each address alone', () => {
    expect(settle('/mail', Q)!.answer).toMatch(/^192\.0\.2\.150: Pass.*192\.0\.2\.151: SoftFail.*192\.0\.2\.152: Fail.*0 of the 10/); expect(all(Q)).toEqual(['pass', 'softfail', 'fail']);
    expect(all('SPF is v=spf1 -ip4:198.51.100.7 ip4:198.51.100.0/28 ?all. Results for 198.51.100.40, 198.51.100.7 and 198.51.100.3?')).toEqual(['neutral', 'fail', 'pass']);
  });
  it('is silent when the DNS has to be asked', () => silent(spfMany, ["SPF 'v=spf1 a -all'. Result for 192.0.2.1 and 192.0.2.2?", "SPF 'v=spf1 include:mail.example -all'. Result for 192.0.2.1 and 192.0.2.2?", "SPF 'v=spf1 ip4:192.0.2.1 -all'. Result for 192.0.2.1 to 192.0.2.9?", "SPF 'v=spf1 ip4:192.0.2.1 -all'. Result for 192.0.2.1 and 192.0.2.300?"]));
});

describe('bills by one price for each unit', () => {
  const Q = 'A laundry service charges €2.50 per kilogram without tax. Invoice LN61 covers 84 kilograms and LN62 covers 116 kilograms. Our ledger assigns €225 to LN61 and €275 to LN62. Does the combined expense conceal any discrepancies between the individual laundry bills?';
  it('finds errors that cancel each other', () => {
    const a = settle('/ledger', Q)!; expect(a).toMatchObject({ status: 'mismatch', invoice_total: 500, ledger_total: 500, difference: 0 }); expect(a.answer).toMatch(/^Yes, the equal totals hide discrepancies: LN61 and LN62/); expect(a.answer).toMatch(/€15 too high.*€15 too low/);
    expect(ratedBills(Q.replace('€225', '€210').replace('€275', '€290'))!.answer).toMatch(/^No, there is no discrepancy/);
    expect(ratedBills('Water costs $2.00 per litre. Invoice A1 covers 10 litres and A2 covers 20 litres. The ledger posts $25 to A1 and $35 to A2. Do the postings match the invoices?')!.answer).toMatch(/^No, not all lines match/);
  });
  it('agrees with plain arithmetic', () => { const r = dice(13); for (let i = 0; i < 200; i++) { const p = r(50, 900), a = r(2, 300), b = r(2, 300), x = r(1, 900), y = r(1, 900), l = ratedBills(`Hauling costs $${(p / 100).toFixed(2)} per tonne. Invoice T1 covers ${a} tonnes and T2 covers ${b} tonnes. The ledger assigns $${x} to T1 and $${y} to T2. Any discrepancy?`)!.lines as { difference: number }[]; expect(l.map((z) => z.difference)).toEqual([Number((x - a * p / 100).toFixed(2)), Number((y - b * p / 100).toFixed(2))]); } });
  it('is silent with another unit, a credit or a minimum', () => silent(ratedBills, [Q.replace('116 kilograms', '116 bags'), Q.replace('without tax', 'with a minimum of €300'), Q.replace('116 kilograms', '116 kilograms, less a credit of €5'), Q.replace('without tax', 'plus 19% tax')]));
});

describe('overhead that splits by a ratio', () => {
  const Q = 'A robotics simulation centre consumes 6,600 kWh per day, including 5,000 kWh for IT equipment. Its cooling system uses twice as much energy as all other support systems combined. If those categories account for everything, what are the daily cooling consumption, remaining overhead and PUE?';
  it('gives each part', () => { expect(settle('/facility', Q)).toMatchObject({ pue: 1.32, cooling: 1066.6667, other_overhead: 533.3333 }); expect(settle('/facility', Q)!.answer).toMatch(/^Cooling takes 1,066\.67 kWh per day/); expect(splitOverhead('A site draws 900 kW in total and 600 kW for IT. Cooling uses half as much as all other overhead. PUE?')).toMatchObject({ cooling: 100, other_overhead: 200, pue: 1.5 }); });
  it('agrees with plain arithmetic', () => { const r = dice(17), W = ['two', 'three', 'four', 'five']; for (let i = 0; i < 200; i++) { const it_ = r(100, 9000), o = r(10, 4000), k = r(2, 5), a = splitOverhead(`The hall uses ${it_ + o} MWh in total and ${it_} MWh for IT. Cooling takes ${W[k - 2]} times as much as the remaining overhead. How much is cooling?`)!; expect(a.cooling).toBeCloseTo(o * k / (k + 1), 3); expect((a.cooling as number) + (a.other_overhead as number)).toBeCloseTo(o, 3); } });
  it('is silent when the other side is not all the rest', () => silent(splitOverhead, [Q.replace('all other support systems combined', 'the lighting'), Q.replace('uses twice', 'does not use twice'), Q.replace('twice as much', '20% more'), Q.replace('5,000 kWh', '5,000 MWh'), Q.replace('uses twice', 'uses about twice'), `${Q} Another 300 kWh go to a battery.`]));
});

describe('two holds with their own ends', () => {
  const cities = JSON.parse(readFileSync(new URL('../yaml/cities.json', import.meta.url), 'utf8')), NOW = Date.UTC(2027, 0, 1, 9);
  const Q = 'A snowmobile excursion in Helsinki reserves my vehicle until 14:40 local time on 1 January 2027 and guarantees the rental price until 15:05 local time. At 12:15 UTC, my ticket remains unissued. How long can I retain both protections?';
  it('counts from the clock in the question', () => {
    const a = twoEnds(Q, cities, NOW)!; expect(a).toMatchObject({ minutes_left: { vehicle: 25, price: 50 }, ticketed: false }); expect(a.answer).toMatch(/^The vehicle is protected for 25 minutes more, and the price is protected for 50 minutes more/);
    expect(twoEnds('A lodge in Tokyo holds my kayak until 10:30 local time on 5 March 2027 and guarantees the price until 11:00 local time. At 23:45 UTC, how much time is left?', cities, NOW)).toMatchObject({ minutes_left: { kayak: 105, price: 135 } });
  });
  it('is silent when the day is open', () => { for (const q of [Q.replace('until 15:05', 'until 09:05'), Q.replace('15:05 local time', '15:05 local time on 2 January 2027'), Q.replace('guarantees the rental price', 'guarantees it')]) expect(twoEnds(q, cities, NOW), q).toBeNull(); });
});

it('does not take "ready for collection" for collected', () => {
  const last = (s: string) => toldEvents(s);
  expect(last('It was accepted on 26 December and marked available for collection at a post office on 30 December. Has the recipient collected it?')).toMatchObject({ done: false, last: expect.stringMatching(/^ready for collection/) });
  for (const x of ['is ready for pickup', 'is waiting to be collected', 'is held for collection']) expect(last(`The parcel was accepted on Monday. It ${x} now.`)!.last, x).toMatch(/^ready for collection/);
  expect(last('It was accepted on Monday and is not yet available for collection.')!.last).toBe('picked up'); expect(last('It was available for collection and was collected by the recipient on Friday.')).toMatchObject({ done: true }); expect(last('The label was printed and the box is waiting for pickup by the courier.')!.last).not.toMatch(/^ready/);
});

it('says the distance to the ECB rate too', async () => {
  const NOW = Date.UTC(2027, 0, 1, 9), src = { feed: async () => ({ value: 1.05, at: NOW / 1000 - 600 }), ecb: async () => ({ day: '2026-12-31', rates: { EUR: 1, USD: 1.06 } }) } as never;
  const a = String((await quote({ question: 'A remittance provider promises to deliver 1,085 US dollars to my recipient when I send exactly €1,000. What percentage would I lose or gain?' }, src, NOW)).answer);
  expect(a).toMatch(/^For 1,000 EUR you get 1,085 USD, and the middle rate gives 1,050 USD: 35 USD more\. By the ECB reference rate of \S+ it gives [\d,.]+ USD: [\d.]+ USD (?:more|less) \([\d.]+%\)/);
  expect(String((await quote({ question: 'My bank sells me 1,000 EUR for 1,090 USD. How far is that from the reference rates?' }, src, NOW)).answer)).toMatch(/^You pay 1,090 USD for 1,000 EUR, and the middle rate asks 1,050 USD: 40 USD more/);
  expect(String((await quote({ question: 'The bank quotes a rate of 1.02 USD per EUR. Is it fair?' }, src, NOW)).answer)).toMatch(/Against that ECB rate the offer is [\d.]+% under\./);
});

it('says only what was found about a mail domain', async () => {
  const mx = async () => ({ status: 0, count: 1, plain: ['10 mx.example.com'] }) as never, go = (domain: string, listed = false) => signup({ subject: `The account has an email address ending in ${domain}. Nine failed CAPTCHA challenges before signup succeeded.` }, async () => listed, no as never, mx);
  const a = await go('tempmail.com'); expect(a.risk_score).toBe(0.35); expect(a.answer).toMatch(/not on the public list of disposable domains.*not proof of a normal mailbox.*"tempmail".*adds nothing to the score/); expect((await go('example.com')).answer).not.toMatch(/sounds like a throwaway/); expect((await go('burnermotors.com')).answer).not.toMatch(/sounds like a throwaway/); expect((await go('tempmail.com', true)).risk_score).toBeGreaterThan(0.35);
});

it('says that a relation is turned around, and only then', () => {
  for (const [a, b] of [['The Moon orbits the Earth', 'The Earth orbits the Moon'], ['Dogs chase cats', 'Cats chase dogs'], ['Iron is heavier than wood.', 'Wood is heavier than iron.'], ['The wolf ate the sheep yesterday', 'The sheep ate the wolf yesterday']]) expect(swapped(a!, b!), a).toMatch(/relation is turned around/);
  for (const [a, b] of [['Ann met Bob', 'Bob met Ann'], ['The capital is Paris', 'Paris is the capital'], ['red green blue', 'blue green red'], ['France borders Spain', 'Spain borders France'], ['The ferry sails from Dover', 'From Dover sails the ferry'], ['Apples, pears, plums', 'Plums, pears, apples'], ['Two plus three equals five', 'Three plus two equals five'], ['The Moon orbits the Earth', 'The Moon orbits the Earth']]) expect(swapped(a!, b!), a).toBe('');
});

describe('what a review found: a wrong sum is worse than none', () => {
  it('does not take a refused, foreign or bounded refund for a granted one', () => {
    const Q = (x: string, n = 680) => `18 sessions at USD 40 each. ${x} The school invoiced USD ${n}. Is the invoice correct?`;
    silent(cancelledUnits, [Q('Three instructor-cancelled sessions were denied full refunds.', 720), Q('Three cancelled sessions are eligible for full refunds up to USD 50.'), Q('Three cancelled sessions from last year are fully refunded.'), Q('Three cancelled sessions of another family are fully refunded.'), Q('Three cancelled sessions are fully credited to the teacher.'), Q('Three cancelled sessions have full refunds pending.')]);
    expect(cancelledUnits(Q('Three sessions were cancelled by the school and are fully refunded.'))).toMatchObject({ payable: 600 });
  });
  it('keeps a ceiling, a floor, the fee and the refund apart', () => {
    const q = (terms: string, end = 'How much do I get back?') => boundedRefund(`I paid $500. ${terms} ${end}`)?.amount_back;
    expect(boundedRefund('I paid $1,000. The cancellation fee is 20% of the fare, with the refund capped at $300. How much do I get back?')).toMatchObject({ amount_back: 300 });
    expect(q('They refund 50% of the fare, and the fee is at most $100.')).toBe(400); expect(q('They refund 50% of the fare, capped at $100.')).toBe(100); expect(q('They keep 30% of the fare, but at least $200.')).toBe(300);
    silent(boundedRefund, ['I paid $500. The airline refunds up to 80% of the fare, with a maximum refund of $300. How much am I guaranteed to get back?', 'I paid $500. The airline refunds 80% of the fare, with a maximum refund of $300. How much am I guaranteed to get back?', 'I paid $500. The airline refused to refund 80% of the fare, with a minimum refund of $300. How much do I get back?', 'I paid $500. They refund 50% of the fare, capped at $100 in fees. How much do I get back?', 'I paid $500. My friend gets a refund of 50% of the fare, at least $300. How much do I get back?']);
  });
  it('reads a time in words, and leaves nothing out', () => {
    expect(partOutage('Over 10,000 monitored minutes, an hour of downtime, 4 minutes of full downtime and 12 minutes of degraded service weighted at 50%. Is the 99.9% target met?')).toMatchObject({ weighted_minutes: 70, status: 'missed' });
    const q = (x: string, end = 'Met?') => `Over 10,000 monitored minutes our SLA is 99.9%. ${x} ${end}`, D = '4 minutes offline and 8 minutes of degradation counted at 50%.';
    expect(partOutage(q('We had half an hour of downtime and 8 minutes of degradation counted at 50%.'))).toMatchObject({ weighted_minutes: 34 });
    silent(partOutage, ['Over 1000 monitored minutes, our SLA is 99%. We had 12 minutes of downtime and 8 minutes of degradation counted at 50%. Excluding the full outage, do we meet the SLA?', q(`We had a few minutes of downtime, ${D}`), q(`There was also an overnight outage. We had ${D}`), q(`Our competitor had ${D}`), q(`Last month we had ${D}`), q(`We had at most ${D}`), q(`We had ${D}`, 'Do we pass if only the full outage counts?')]);
  });
  it('ties each sum to the card that is named with it', () => {
    expect(limitMoved('Card A has a $5,000 limit and card B has a $10,000 limit. Card B has a $4,000 balance and card A has a $500 balance. I move $2,000 of credit limit from card A to card B. What is my utilization?')).toMatchObject({ giving_card_after: '16.67%', receiving_card_after: '33.33%' });
    expect(limitMoved('Card A has a $5000 limit and Card B has a $3000 limit. Card B has a $1200 balance and Card A has a $500 balance. If I move $1000 of credit limit from Card A to Card B, what is my utilization?')).toMatchObject({ giving_card_after: '12.5%', receiving_card_after: '30%' });
    const q = (x: string) => `Move $2,000 of credit limit from one card to another. ${x} Utilization?`;
    silent(limitMoved, ['Card A has a $5,000 limit, card B a $10,000 limit. The balances are $500 and $4,000. I move $2,000 of credit limit from card A to card B. Utilization?', q('Both have $5,000 limits and a combined $1,500 balance.'), q('Both have $5,000 limits and had $1,500 balances last month.'), q('Both have at least $5,000 limits and $1,500 balances.'), `The issuer refused. ${q('Both have $5,000 limits and $1,500 balances.')}`]);
  });
  it('adds readings of one period and one site only', () => {
    const C = 'Cooling uses twice as much as all other support systems combined. What is the PUE?';
    silent(splitOverhead, [`The facility uses 6,600 kWh per month. IT uses 5,000 kWh per year. ${C}`, 'Our facility uses 1200 kWh per day. IT uses 700 kWh per week. Cooling uses twice as much as the other overhead. What is the PUE and cooling consumption?', `The facility uses 6,600 kWh per month. IT uses 5,000 kWh. ${C}`, `The facility uses at most 6,600 kWh and 5,000 kWh for IT. ${C}`, `Building A uses 6,600 kWh in total. Building B uses 5,000 kWh for IT. ${C}`, `The facility uses 6,600 kWh in total and 5,000 kWh for IT room cooling. ${C}`]);
    expect(splitOverhead(`The facility uses 6,600 kWh per month. IT uses 5,000 kWh per month. ${C}`)).toMatchObject({ pue: 1.32 });
  });
  it('lets no older reading give the wrong sum in its place', () => {
    for (const q of ['The facility uses 6,600 kWh per month. IT uses 5,000 kWh per year. Cooling uses twice as much as all other support systems combined. What is the PUE?', 'Our facility uses 1200 kWh per day. IT uses 700 kWh weekly. What is the PUE?']) expect(settle('/facility', q), q).toMatchObject({ status: 'periods_differ', pue: null });
    expect(settle('/facility', 'Our facility uses 1200 kWh per day. IT uses 700 kWh per day. What is the PUE?')?.status).not.toBe('periods_differ');
    expect(settle('/sla', 'Over 1000 monitored minutes, our SLA is 99%. We had 12 minutes of downtime and 8 minutes of degradation counted at 50%. Excluding the full outage, do we meet the SLA?')).toMatchObject({ status: 'not_decided', compliant: null });
  });
  it('does not rest a ledger on a denied, bounded, old or foreign figure', () => {
    const q = (a = 'Water costs $2.00 per litre.', b = 'The ledger assigns') => `${a} Invoice A1 covers 10 litres and A2 covers 20 litres. ${b} $25 to A1 and $35 to A2. Any discrepancy?`; expect(ratedBills(q())).toMatchObject({ status: 'mismatch' });
    silent(ratedBills, [q(undefined, 'The ledger does not assign'), q('Water costs at most $2.00 per litre.'), q('Water costs $2.00 per litre per month.'), q('Water cost $2.00 per litre last year.'), q(undefined, 'Another company’s ledger assigns')]);
  });
  it('knows the recipient from a team with a like name', () => {
    expect(toldEvents('Tracking 123456789012 says in transit, then picked up by the customer service team. Has the recipient received it?')!.done).toBe(false);
    expect(toldEvents("It was collected by the customer's neighbour.")!.done).toBe(false); expect(toldEvents('It was never collected by the recipient.')).toBeNull(); expect(toldEvents('It was collected by the customer on Friday.')!.done).toBe(true);
  });
  it('takes a clock time without a day as now only when it is told as now', () => {
    const cities = JSON.parse(readFileSync(new URL('../yaml/cities.json', import.meta.url), 'utf8')), Q = 'A lodge in Helsinki reserves my vehicle until 14:40 local time on 1 January 2027 and guarantees the price until 15:05 local time.';
    for (const q of [`${Q} The desk closes at 12:15 UTC. How long is left?`, `${Q} At 12:15 UTC the office opens. How long is left?`, `${Q.replace('guarantees', 'refused to guarantee')} At 12:15 UTC, how long is left?`]) expect(twoEnds(q, cities, Date.UTC(2027, 0, 1, 9)), q).toBeNull();
  });
});

it('stays fast on long text', () => {
  const long = ['USD 40 each '.repeat(200), 'four minutes of complete downtime and '.repeat(60), 'permits HTTPS on TCP 443 and '.repeat(80), '9'.repeat(2400), 'a '.repeat(1200), 'refund 70% of the fare '.repeat(100), "'v=spf1 ip4:192.0.2.1 ".repeat(100), '$5,000 limit and '.repeat(140), 'INV1 covers 5 units '.repeat(120)];
  const t = performance.now(); for (const s of long) for (const f of [partOutage, cancelledUnits, boundedRefund, limitMoved, spfMany, ratedBills, splitOverhead, plainPolicy]) { f(`SPF ledger refund cancel ${s}?`); } for (const s of long) { unreadPorts(`policy ${s}`, [1, 2]); swapped(s, s); toldEvents(s); } expect(performance.now() - t).toBeLessThan(2500);
});
it('reads the last forms of the review', () => {
  const sla = (q: string) => settle('/sla', q);
  expect(sla('In 1,000 monitored minutes, we had a minute and a half of complete downtime and 4 minutes of degraded service weighted at 50%. Did we meet 99.7%?')?.answer ?? 'none').not.toMatch(/^Yes/);
  expect(settle('/facility', 'The facility uses 8,000 kWh per month, including 5,000 kWh per month for IT and lighting. Cooling uses twice as much as all other support systems combined. What is the PUE?')?.pue ?? null).toBeNull();
  expect(settle('/facility', 'The facility consumes 6,000 kWh per month, including 4,000 kWh for IT over the same period, according to daily meter readings. What is the PUE?')?.status).not.toBe('periods_differ');
  expect(sla('In 10,000 monitored minutes we had 4 minutes of complete downtime and 12 minutes of degraded service weighted at 50%. Do not exclude the full outage. Did we meet 99.9%?')?.status).not.toBe('not_decided');
  expect(toldEvents('Tracking says collected by the recipient two hours ago.')).toMatchObject({ done: true });
});
