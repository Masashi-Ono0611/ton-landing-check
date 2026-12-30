import { describe, expect, it } from 'vitest';
import { fromPublished, onTime, promised, type Terms } from '../src/ontime.ts';
import { plain } from '../src/plain.ts';
import { nameOf } from '../src/registry.ts';
import { target } from '../src/packages.ts';
import { delivery } from '../src/policies.ts';
import { candidates, labelled, rate, similar } from '../src/words.ts';
const cities = { zones: ['America/Denver', 'Europe/Paris'], rows: [['Denver', 39.7, -105, 'US', 'CO', 700, 0], ['Paris', 48.8, 2.3, 'FR', '', 2100, 1]] } as never, now = Date.parse('2026-12-30T00:00:00Z');
const go = (t: string, terms: Terms | null = null) => onTime(t, terms ?? promised(t), cities, now);
const T = (min: number, max: number, kind: Terms['kind'] = 'business', saturday = false): Terms => ({ min, max, kind, saturday, from: 'the published time' });
describe('on time', () => {
  it('counts business days, with and without the holidays', () => {
    const r = go('The seller promised delivery in 3-5 business days. Ordered Thursday 24 December 2026, arrived Monday 4 January 2027. Late?')!;
    expect(r).toMatchObject({ status: 'on_time_with_holidays', on_time: true }); expect(r.answer).toContain('11 calendar days, or 7 weekdays'); expect(r.answer).toContain('Monday 4 January 2027'); expect(r.answer).toContain('Thursday 31 December 2026');
    expect(go('Promised in 3 business days. Shipped 2026-11-02, delivered 2026-11-05.')).toMatchObject({ status: 'on_time' }); expect(go('Promised in 3 business days. Shipped 2026-11-02, delivered 2026-11-06.')).toMatchObject({ status: 'late' });
  });
  it('uses the published time of a service, and says what comes when', () => {
    expect(go('USPS Priority Mail shipped Monday 14 December 2026, delivered Friday 18 December. Was it inside the published window?', T(2, 3))).toMatchObject({ status: 'late', on_time: false });
    expect(go('FedEx 2Day order picked up Friday 11 December 2026 6pm, delivered Tuesday 15 December 2pm. Met?', T(2, 2))).toMatchObject({ status: 'on_time' });
    expect(go('Royal Mail First Class posted Saturday 12 December 2026: when should it arrive?', T(1, 1))!.answer).toContain('on Monday 14 December 2026');
  });
  it('compares a due date, a year end and unclear days', () => {
    expect(go('Delivery was promised by 18 December 2026 and it arrived on 20 December 2026.')).toMatchObject({ status: 'late' }); expect(go('It was due 3 January 2027 and arrived 2 January 2027')!.answer).toContain('1 calendar day early');
    expect(go('Delivery in 5 days. Ordered 6 November 2026, arrived 12 November 2026. Late?')).toMatchObject({ status: 'depends_on_the_day_count', on_time: null });
  });
  it('reads a slot in the time of the place', () => {
    const r = go('The appointment was 14:00-16:00 local time in Denver; the truck arrived at 22:10 UTC on 15 December 2026. On time?')!; expect(r).toMatchObject({ status: 'on_time' }); expect(r.answer).toContain('22:10 UTC is 15:10 in Denver');
    expect(go('Slot 2pm-4pm, delivered at 4:25 pm. Late?')).toMatchObject({ status: 'late' }); expect(go('Slot 12-2pm, arrived at 10am')).toMatchObject({ status: 'early' }); expect(go('Slot 10am-11am, arriving at 10:30am tomorrow')).toBeNull(); expect(go('Slot 9-11am, arrived 8:40 am')).toMatchObject({ status: 'early' }); expect(go('Slot 14:00-16:00, arrived 15:00 CST')).toBeNull();
  });
  it('does not drop the day, the hour or the year', () => {
    expect(go('Due 1 June 2026, 10:00-12:00, arrived 2 June 2026 at 11:00')).toMatchObject({ status: 'late' }); expect(go('Due 1 June 2026 by 10am, arrived 1 June 2026 at 5pm')).toBeNull(); expect(go('Due 31 December 2025, arrived 1 January')!.answer).toContain('Late by 1 calendar day');
  });
  it('claims nothing when the text is not clear', () => {
    for (const x of ['Ordered 1 December 2026, not yet delivered, 3-5 business days', 'How long does UPS Ground take?', 'Between 3 December 2026 and 9 December 2026, 5 business days', 'Ordered 1 December 2026, shipped 3 December 2026, arrived 9 December 2026, 5 business days']) expect(go(x)).toBeNull();
  });
});
it('takes the name out of a question about a vendor', () => {
  expect(['Verify the vendor SAP SE with VAT DE143454214', 'Is VAT number IE6388047V valid and who is it registered to?', 'Google Ireland Limited', 'Does IE6388047V belong to Google Ireland Limited?', 'SAP SE DE143454214'].map(nameOf)).toEqual(['SAP SE', '', 'Google Ireland Limited', 'Google Ireland Limited', 'SAP SE']);
});
it('reads a package out of a plain question', () => { expect(target('Is lodash 4.17.15 safe to use in production?')).toMatchObject({ name: 'lodash', version: '4.17.15' }); expect(target('npm should@13.2.3')).toMatchObject({ name: 'should' }); expect(target('Security review of the npm package event-stream version 3.3.6')).toMatchObject({ home: 'npm', name: 'event-stream', version: '3.3.6' }); });
it('compares two answers by the same rule', async () => {
  expect(labelled("Evaluate this output. Prompt: 'What is the capital of Australia?' Output: 'The capital of Australia is Sydney.'")).toMatchObject({ output: 'The capital of Australia is Sydney.' }); expect(labelled('Write a poem about the sea')).toBeNull();
  expect(candidates("Response A: 'x rose.' Response B: 'x fell.'")).toMatchObject([{ name: 'Response A' }, { name: 'Response B' }]); for (const x of ['A plain answer with one part', '1) First step 2) Second step']) expect(candidates(x)).toBeNull();
  const ask = async (_: string, text: string) => (/fell/.test(text.split('OUTPUT:')[1]!) ? { errors: [], output_is_right: 'yes' } : { errors: [{ words: 'x rose', problem: 'it fell', weight: 'fatal' }], output_is_right: 'no' });
  const r = await rate({ task: 'Say what x did: it went down.', output: "Response A: 'x rose.' Response B: 'x fell.'" }, ask as never); expect(r).toMatchObject({ status: 'compared', better: 'Response B', scores: { 'Response A': 0.2, 'Response B': 1 } }); expect(r.answer).toMatch(/^Response B is better\./);
});
it('takes the service that people call First Class', () => {
  const t = 'Royal Mail First Class posted Saturday 12 December 2026: when should it arrive?', a = delivery({ carrier: t, route: t }); expect(a).toMatchObject({ status: 'published', transit_days_min: 1, transit_days_max: 1 }); expect(fromPublished(a)).toMatchObject({ saturday: true });
  expect(promised('UPS 2nd Day Air. Seller promised 1 day.')).toMatchObject({ max: 1, kind: null }); expect(promised('FedEx 2Day order picked up Friday 11 December 2026 6pm, delivered Tuesday')).toMatchObject({ max: 2, kind: 'business' });
});
it('explains a method of forensics without a file', async () => {
  const ask = async () => ({ parts: [''], facts: [], kind: 'from_words', answer: 'No. It is a hint only' }), own = async () => ({ parts: [''], facts: [], kind: 'explain', answer: 'No. It is a hint only' }), none = { status: 'no_media', answer: 'x' } as never;
  expect(await plain('/media', 'Can error level analysis prove that an image was manipulated?', none, own as never)).toMatchObject({ status: 'explained' }); expect(await plain('/media', 'Does my photo show a face?', none, own as never)).toMatchObject({ status: 'no_media' });
});
it('answers a question about similarity that holds no pair', async () => {
  const says = (about: string) => async (p: string) => (p.includes('two texts that are compared') ? { a: '', b: '' } : { about, reply: 'Text (a) is nearest' }), q = { text: 'x', first: '', second: '', question: "Which is closest to 'a cheap laptop': (a) budget notebook, (b) bus ticket?" };
  expect(await similar(q, says('choice') as never, (async () => []) as never)).toMatchObject({ status: 'chosen', similarity: null }); expect(await similar(q, says('other') as never, (async () => []) as never)).toMatchObject({ status: 'not_two_texts' });
});
