import { describe, expect, it } from 'vitest';
import { liveness } from '../src/liveness.ts';
import { lock } from '../src/lock.ts';
import { parcel, toldEvents } from '../src/parcel.ts';
import { quote } from '../src/quote.ts';
import type { Ask } from '../src/reader.ts';
import { overlap } from '../src/records.ts';
import { fareTerms } from '../src/terms.ts';
import { numbersIn } from '../src/uptime.ts';
import { usage } from '../src/wiki.ts';

const says = (x: Record<string, unknown>): Ask => async () => x, now = Date.UTC(2026, 11, 30, 2);
const src = () => ({ feed: async (f: { address: string }) => ({ value: f.address.startsWith('0xA14') ? 1.0626 : f.address.startsWith('0xa34') ? 0.6936 : 0.0949, at: now / 1000 - 600 }), ecb: async () => ({ day: '2026-12-29', rates: { EUR: 1, USD: 1.0662, SEK: 11.238, CAD: 1.5336 } }) }) as never;

describe('questions that the services had not seen: the facts of the question are used', () => {
  it('liveness: a sign that is called clear is no sign, and a score without its limit is not judged', () => {
    const a = liveness({ question: 'Liveness score of 0.91 with a required minimum of 0.93 and a facial similarity score of 0.96 with no acceptance threshold recorded. Image quality is good and spoof alerts are clear. Can we approve it?' });
    expect(a.signs).toEqual([]); expect(a.face_match).toBeNull(); expect(a.verdict).toBe('fail'); expect(a.answer).toMatch(/^Fail: the liveness check failed\. Still open: the face match 0\.96 cannot be judged/);
    const b = liveness({ question: 'KYC record: liveness 0.97 (threshold 0.9), face similarity 88% and no cut-off was stored for it. No spoofing detected, injection flag: false. Approve?' });
    expect(b.signs).toEqual([]); expect(b.verdict).toBe('review'); expect(b.answer).toMatch(/^Not a pass yet: the face match 88% cannot be judged/);
    expect(liveness({ question: 'liveness 0.95, face match 0.97, replay attack detected. approve?' }).verdict).toBe('fail');
    expect(liveness({ question: 'liveness 0.95, face match 0.97. approve?' }).verdict).toBe('pass');
  });
  it('lock: an issued and paid coach ticket fixes the fare, not a seat, and the departure is counted', () => {
    const a = lock({ question: 'At 14:00 London time on 31 December 2026, my coach operator confirms an issued and paid ticket with a fixed £38 fare. Seats are unassigned and boarding is first come, first served. Departure is at 17:30 London time. Which parts of my journey are guaranteed?' }, Date.UTC(2026, 11, 31, 6));
    expect(a.status).toBe('ticketed'); expect(a.answer).toMatch(/GBP 38/); expect(a.answer).toMatch(/Not guaranteed: a certain seat/); expect(a.answer).toMatch(/2026-12-31 17:30 UTC, 3 hours and 30 minutes after/); expect(a.answer).not.toMatch(/airline|13 digits/);
    const b = lock({ question: 'It is 09:15 Paris time on 4 January 2027. The rail operator sent a paid and issued ticket, fare fixed at EUR 61, open seating. The train leaves at 11:45 Paris time. What is certain?' }, Date.UTC(2027, 0, 4, 6));
    expect(b.answer).toMatch(/open seating/); expect(b.answer).toMatch(/2 hours and 30 minutes after/); expect(b.answer).toMatch(/rail operator/);
  });
  it('sla: outages in a list are added, "each" is multiplied, and the allowance that is left is named', () => {
    const a = numbersIn('', 'Our hosting contract promises 99.99% availability across a 365-day year. We recorded four complete interruptions lasting 8, 11, 14 and 16 minutes, with no overlap or exclusions. How much downtime allowance remains before we breach the agreement?')!;
    expect(a).toMatchObject({ status: 'met', downtime_minutes: 49, period_minutes: 525600 }); expect(a.answer).toMatch(/allows 52\.56 minutes, so 3\.56 minutes \(213\.6 seconds\) of allowed outage are left/);
    expect(numbersIn('', 'SLA is 99.9% for a 30-day month. We had outages of 5, 9 and 12 minutes. How many minutes of downtime budget are left?')!.answer).toMatch(/so 17\.2 minutes/);
    expect(numbersIn('', 'Target 99.95% in April 2026; two disruptions lasting 20 minutes each. Did we breach?')).toMatchObject({ status: 'missed', downtime_minutes: 40 });
  });
  it('fare: every sum that the terms take off is taken off, in the currency of the question', () => {
    const a = fareTerms("I paid CAD 240 for a round-trip ferry ticket and have already used the outbound crossing. The terms say, 'After outbound travel, refund the purchase price minus the CAD 145 single-crossing fare and a CAD 20 processing charge.' What refund should I receive?")!;
    expect(a.amount_back).toBe(75); expect(a.answer).toMatch(/^CAD 75\.00 back/); expect(a.answer).not.toMatch(/airline/);
    expect(fareTerms('My return train ticket cost £96 and I used the first leg. Rule: refund equals the price paid less the £58 one-way fare and less a £10 admin fee. How much do I get back?')!.amount_back).toBe(28);
    expect(fareTerms('I paid $400 for a flight ticket. The cancellation fee is $75. What refund do I get if I cancel?')!.amount_back).toBe(325);
  });
  it('quote: two sums of two currencies imply a rate, and the loss is that of the one who gives the first', async () => {
    const a = await quote({ question: 'A travel agency will exchange my €1,000 for 10,000 Swedish kronor without a separate commission. What is the implied exchange rate?' }, src(), now);
    expect(a.quoted_rate).toBe(10); expect(a.answer).toMatch(/^The implied rate is 10 SEK for 1 EUR \(10,000 SEK for 1,000 EUR\)/); expect(a.answer).toMatch(/you lose [\d,.]+ SEK/);
    const b = await quote({ question: 'The kiosk gives me 10,000 Swedish kronor for 1,000 euros. What rate is that?' }, src(), now); expect(b.quoted_rate).toBe(10);
  });
  it('parcel: says that the form is valid, and reads the events of the question as told, not as seen', () => {
    const a = parcel({ tracking_number: 'My UPS reference is 1Z999AA10123456784. The supplied events say label created on 28 December 2026, picked up on 29 December and delivery attempted on 30 December because nobody was home. Is the reference structurally valid, and has delivery been completed?', carrier: '' });
    expect(a).toMatchObject({ number_valid: true, delivered: null, told_status: 'a delivery attempt that did not succeed' }); expect(a.answer).toMatch(/^The form is valid/); expect(a.answer).toMatch(/delivery is not completed/); expect(a.answer).toMatch(/ups\.com\/track/); expect(a.answer).not.toMatch(/no real parcel is behind it/);
    expect(toldEvents('It was not delivered yet. Was it delivered?')).toBeNull(); expect(toldEvents('Accepted on 2 Jan, out for delivery on 4 Jan.')).toMatchObject({ last: 'out for delivery', done: false });
  });
  it('overlap: a named author is seen by code, and exact words still need quotation marks', async () => {
    const source = 'Every violin in the workshop carried a tiny paper map beneath its varnished back.', a = await overlap({ source, text: `Lena Morris describes the workshop. ${source}` }, says({ paraphrases: [], credit: '' }));
    expect(a.credit).toMatch(/Lena Morris/); expect(a.answer).toMatch(/^Copied word for word without quotation marks, though the source is named/); expect(a.answer).not.toMatch(/does not name its source|plagiarism/);
    const b = await overlap({ source, text: `She said little. ${source}` }, says({ paraphrases: [], credit: '' })); expect(b.credit).toBeNull(); expect(b.answer).toMatch(/does not name its source/);
  });
  it('usage: a link of 1 Gbps is the limit of a peak in Mbps, and the parts are ranked by what is left', async () => {
    const a = await usage({ metrics: 'Outbound traffic reached 940 Mbps on a 1 Gbps link, CPU peaked at 81% of allocation, and temporary storage reached 420 GB of 600 GB.' }, says({ series: [{ resource: 'run', metric: 'network', unit: 'Mbps', values: ['940'], limit: '1', limit_unit: 'Gbps', label: 'maximum' }, { resource: 'run', metric: 'cpu', unit: '%', values: ['81'], limit: '100', label: 'maximum' }, { resource: 'run', metric: 'disk', unit: 'GB', values: ['420'], limit: '600', limit_unit: 'GB', label: 'maximum' }] }));
    expect(a.answer).toMatch(/More capacity helps most for network, the part nearest to its limit: network 94% used \(60 Mbps left\), then cpu 81% used \(19 points left\), then disk 70% used \(180 GB left\)/); expect(a.answer).not.toMatch(/no limit given/);
  });
});
