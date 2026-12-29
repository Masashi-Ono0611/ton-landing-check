import { describe, expect, it } from 'vitest';
import { WANTS, between, given, numbers, story, worked } from '../src/given.ts';
import { Spent, type Ask } from '../src/reader.ts';
import { carrier, fits, returns, sides } from '../src/policies.ts';

const text = 'PeakGear. PeakGear takes returns within 20 days of delivery, unused only. A tent came on 3 March and the buyer asks on 28 March. Can it go back?';
const says = (r: Record<string, unknown>): Ask => async () => r;
describe('an answer from the facts of the question', () => {
  it('knows a story from a name', () => { expect(story('PeakGear')).toBe(false); expect(story('Marrec Classic')).toBe(false); expect(story(text)).toBe(true); });
  it('uses facts that stand in the text, and shows them', async () => {
    const a = await given(returns({ retailer: text }), text, WANTS.returns, says({ facts: ['within 20 days of delivery', 'an invented fact'], steps: ['28 March - 3 March = 25 days', '25 days > 20 days'], answer: 'No. 25 days have passed and the window is 20 days.', decided: true, return_window_days: 20, returnable: false }));
    expect(a.status).toBe('from_your_facts'); expect(a.returnable).toBe(false); expect(a.return_window_days).toBe(20); expect(a.facts).toEqual(['within 20 days of delivery']); expect(a.answer).toMatch(/^No\. 25 days/); expect(a.answer).not.toMatch(/invented/);
  });
  it('drops an answer with a number that has no source, or without a fact', async () => {
    const base = returns({ retailer: text });
    expect(await given(base, text, WANTS.returns, says({ facts: ['within 20 days of delivery'], steps: [], answer: 'No, and the fee is 45 dollars.', decided: true }))).toBe(base);
    expect(await given(base, text, WANTS.returns, says({ facts: ['nothing like it'], steps: [], answer: 'Yes.', decided: true }))).toBe(base);
    expect(await given(base, text, WANTS.returns, async () => { throw new Spent(); })).toBe(base);
  });
});
describe('numbers that the model writes', () => {
  const base = returns({ retailer: text }), go = (r: Record<string, unknown>) => given(base, text, WANTS.returns, says({ facts: ['within 20 days of delivery'], steps: [], answer: 'No.', decided: true, ...r }));
  it('repeats each calculation', () => { const k = numbers('52 22 20 2 130 600 15%'); expect(worked('52 + 2 x (22 + 20) = 136 in', k)).toBe(136); expect(worked('52 + 2 x (22 + 20) = 146 in', k)).toBeNull(); expect(worked('Fee = 45 dollars', k)).toBeNull(); expect(worked('$600 x 15% = $90', k)).toBe(90); expect(worked('52 + 99 = 151', k)).toBeNull(); });
  it('counts days over the end of a month', () => { expect(between('bought on 3 March, asked on April 5')).toContain(33); });
  it('drops a number from a false step, a part of a number, and an invented quote', async () => {
    expect(await go({ steps: ['Fee = 45 dollars'], answer: 'Pay 45 dollars.' })).toBe(base); expect(await go({ answer: 'The window is 2 days.' })).toBe(base); expect(await go({ answer: 'The policy says "all sales are final".' })).toBe(base); expect((await go({ answer: 'No, 25 days are over 20 days.' })).status).toBe('from_your_facts');
  });
});
describe('the size of a parcel', () => {
  it('reads three sides', () => { expect(sides('52 in long × 22 in wide × 20 in high (40 lb)')!.map(Math.round)).toEqual([132, 56, 51]); expect(sides('60x40x30 cm')).toEqual([60, 40, 30]); expect(sides('3 boxes of 5 kg')).toBeNull(); });
  it('compares them with the published limit', () => {
    const d = sides('52 in x 22 in x 20 in')!; expect(fits(d, '130 in length plus girth')).toBe(false); expect(fits(d, 'Length + width + height 200 cm')).toBe(false); expect(fits([60, 40, 30], '120 x 60 x 60 cm')).toBe(true); expect(fits(d, '66 lb to Canada; size limits vary by country')).toBeNull(); expect(fits([210, 10, 10], '30 kg; sides up to 2 m; length plus girth 3 m')).toBe(false); expect(fits([100, 60, 60], 'Piece 120 x 80 x 80 cm; shipment up to 300 kg')).toBe(true);
    const a = carrier({ carrier: 'USPS', area: '52 in long × 22 in wide × 20 in high (40 lb)' }); expect(a.serviceable).toBe(false); expect(a.answer).toMatch(/136 in/);
  });
  it('says no for a country under embargo, for every carrier', () => { for (const c of ['DHL/FedEx', 'UPS', 'USPS']) expect(carrier({ carrier: c, area: 'sanctioned jurisdiction listed under comprehensive OFAC embargoes' }).serviceable).toBe(false); expect(carrier({ carrier: 'USPS', area: 'Berlin, Germany' }).status).not.toBe('not_served'); expect(carrier({ carrier: 'USPS', area: 'Berlin, Germany is not under a comprehensive OFAC embargo' }).status).not.toBe('not_served'); });
});
