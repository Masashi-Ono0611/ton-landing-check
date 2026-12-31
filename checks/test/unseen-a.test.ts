import { describe, expect, it } from 'vitest';
import { hourSaid } from '../src/asked.ts';
import { plan } from '../src/claims.ts';
import { published } from '../src/facility.ts';
import { billed, EXTRA, given, unproven } from '../src/given.ts';
import { hash } from '../src/hash.ts';
import { judge } from '../src/health.ts';
import { liveness } from '../src/liveness.ts';
import { lock } from '../src/lock.ts';
import { toldEvents } from '../src/parcel.ts';
import { currencyIn, filled, placeIn, subject, wishIn } from '../src/index.ts';
import { partOf } from '../src/weather.ts';

describe('questions that the service had not seen', () => {
  it('reads an hour that is written in words', () => {
    expect(hourSaid('the price for December 22, 2026, from 07:00 to 08:00 Eastern Standard Time')).toBe('2026-12-22T07:00-05:00');
    expect(hourSaid('on 30 December 2026 from 5 to 6 pm CET')).toBe('2026-12-30T17:00+01:00');
    expect(hourSaid('December 22, 2026, 5–6 pm EST')).toBe('2026-12-22T17:00-05:00');
    expect(hourSaid('on 30 December 2026 from 11 to 1 pm')).toBe('2026-12-30T11:00');
    expect(hourSaid('on 30 December 2026 at 12 am')).toBe('2026-12-30T00:00');
    expect(hourSaid('between 29 December 2026 and 30 December 2026 at 5 pm')).toBeNull();
    expect(hourSaid('on 30 December 2026')).toBeNull();
  });
  it('reads a part of a day', () => {
    expect(partOf('Between noon and 6 pm local time')).toEqual([12, 18]);
    expect(partOf('from 9 to 11 am')).toEqual([9, 11]);
    expect(partOf('from 9 am to 5 pm')).toEqual([9, 17]);
    expect(partOf('tomorrow morning')).toEqual([6, 12]);
    expect(partOf('between 12 am and 12:30 am')).toEqual([0, 1]);
    expect(partOf('between midnight and 6 am')).toEqual([0, 6]);
    expect(partOf('between 5 and 10 degrees')).toBeNull();
  });
  it('keeps the sustained wind apart from gusts', () => {
    const a = { max: 5, min: 4, mm: 0, chance: null, sky: null, wind: 23.4, gust: 45 };
    expect(plan('Will sustained wind speeds reach 25 km/h?', a, 'DK')).toMatch(/^No, the sustained wind stays below 25 km\/h: up to 23\.4/);
    expect(plan('Will sustained winds stay below 30 km/h?', a, 'DK')).toMatch(/^Yes, the sustained wind stays below/);
    expect(plan('Will sustained winds exceed 0 mph?', a, 'DK')).not.toMatch(/NaN|Infinity/);
    expect(plan('Will the wind go over 25 km/h?', a, 'DK')).toMatch(/up to 45 km\/h in gusts/);
  });
  it('knows the yearly figures of Google', () => { expect(published('the PUE of Google in 2023')?.pue).toBe(1.1); expect(published('the PUE of Google')?.pue).toBe(1.09); });
  it('knows the hash of a word, whatever a list says', async () => {
    const r = await hash({ indicator: '9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08' }, async () => { throw new Error('no list is needed'); });
    expect([r.status, r.malicious]).toEqual(['known_text', false]);
  });
  it('asks for the field that the client needs', () => {
    expect(wishIn('We need JSON whose full_name is python/cpython.')).toBe('JSON field full_name = python/cpython');
    const shot = { status: 200, type: 'application/json', body: '{"full_name":"python/cpython"}', cut: false, headers: new Headers() };
    expect(judge(shot, true, 'JSON field full_name').why).toContain('with the value "python/cpython"');
  });
  it('compares the value of a field', () => {
    const shot = { status: 200, type: 'application/json', body: '{"currency":"EUR","n":{"a":1}}', cut: false, headers: new Headers() };
    expect(wishIn('The client requires JSON whose currency equals USD.')).toBe('JSON field currency = USD');
    expect(judge(shot, true, 'JSON field currency = USD').state).toBe('unhealthy');
    expect(judge(shot, true, 'JSON field currency = EUR').state).toBe('healthy');
    expect(judge(shot, true, 'JSON field n = 1').state).toBe('undetermined');
  });
  it('checks the choice of the model against the words', async () => {
    expect(currencyIn('Convert 100 Japanese yen to euros', 'CNY')).toBe(false);
    expect(currencyIn('Convert 100 Japanese yen to euros', 'JPY')).toBe(true);
    expect(currencyIn('Convert 100 Japanese yen to euros', 'EUR')).toBe(true);
    expect(currencyIn('100 Canadian dollars in euros', 'AUD')).toBe(false);
    expect(currencyIn('100 Canadian dollars in euros', 'USD')).toBe(false);
    expect(currencyIn('250 Swiss francs in pounds sterling', 'GBP')).toBe(true);
    expect(currencyIn('250 Swiss francs in dollars', 'USD')).toBe(true);
    const ind = async (question: string, value: string) => (await filled('/macro', new URLSearchParams({ question }), async () => ({ fields: [{ name: 'indicator', value }, { name: 'country', value: 'Japan' }] }))).get('indicator');
    expect(await ind('What was the GDP per capita of Japan in 2023?', 'GDP per capita')).toBe('GDP per capita');
    expect(await ind('How many people lived in Japan in 2023?', 'population')).toBe('population');
    expect(await ind('How did the real gross domestic product of Japan change in 2023?', 'GDP growth rate')).toBe('GDP growth rate');
  });
  it('takes the place of the sentence that asks', () => {
    expect(placeIn('I am traveling to Paris. What is the weather in London?')).toBe('London');
    expect(placeIn('Is it colder in Oslo than in Rome?')).toBeNull();
  });
  it('takes only words of the question as the subject, and asks twice', async () => {
    let n = 0; const q = 'I am writing about flying safety. Which plane crashes were in the news recently?';
    expect(await subject(q, async () => (++n === 1 ? { terms: ['volcano'] } : { terms: ['plane crashes', 'boats'] }))).toEqual(['plane crashes']);
    expect(await subject(q, async () => { throw new Error('silent'); })).toEqual([]);
  });
  it('finds a place without a model', async () => {
    expect(placeIn('Will it be windy in Lisbon tomorrow?')).toBe('Lisbon');
    expect(placeIn('Give the value in Celsius for San Diego, California.')).toBe('San Diego, California');
    const q = await filled('/forecast', new URLSearchParams({ question: 'Will it be windy in Lisbon tomorrow?' }), async () => { throw new Error('silent'); });
    expect(q.get('location')).toBe('Lisbon');
  });
  it('takes the code of a currency that is only named', async () => {
    const q = await filled('/fx', new URLSearchParams({ question: 'How many Canadian dollars are AUD 3,600?' }), async () => ({ fields: [{ name: 'from_currency', value: 'AUD' }, { name: 'to_currency', value: 'CAD' }] }));
    expect([q.get('from_currency'), q.get('to_currency')]).toEqual(['AUD', 'CAD']);
  });
  it('drops the sentence that nothing was checked when our own reading follows', () => {
    expect(unproven('12 ETH. Steps: a. This rests on what your question says ("x (y)" and "z"). We did not check these facts at the source.')).toBe('12 ETH. Steps: a. This part rests on the words of your question alone.');
  });
  it('does not read a parcel as delivered when it was not', () => {
    expect(toldEvents("The parcel wasn't delivered.")).toBeNull();
    expect(toldEvents('Delivery attempted. Delivered.')?.done).toBe(true);
    expect(toldEvents('Delivered today. Yesterday it was in transit.')?.done).toBe(true);
    expect(toldEvents('It could not be delivered.')?.done).toBe(false);
    expect(toldEvents('The parcel will be delivered tomorrow.')).toBeNull();
    expect(toldEvents('Delivery attempted. The package was not successfully delivered.')?.done).toBe(false);
    expect(toldEvents('Monday: in transit. Yesterday: delivered.')?.done).toBe(true);
  });
  it('reads an offset and a percentage as what they are', () => {
    expect(hourSaid('December 22, 2026 at 10:00 UTC+05:30')).toBe('2026-12-22T10:00+05:30');
    expect(partOf('between 5 and 10 percent')).toBeNull();
    expect(currencyIn('How many euros can I get for 100 Australian dollars?', 'USD')).toBe(false);
    expect(currencyIn('How many euros can I get for 100 US dollars?', 'USD')).toBe(true);
  });
  it('keeps a wish for the temperature apart from the wind', () => {
    const a = { max: 5, min: 4, mm: 0, chance: null, sky: null, wind: 40, gust: null };
    expect(plan('Will sustained winds exceed 30 km/h and temperatures fall below 5°C?', a, 'DK')).toMatch(/Yes, the sustained wind goes over/);
  });
  it('does not pass a person whose spoof score is high, nor lock a waiting ticket', () => {
    expect(String(liveness({ question: 'Liveness passed. Face match passed. Fraud detected with clear evidence.' }).answer)).not.toMatch(/^Pass/);
    expect(String(liveness({ question: 'Liveness score 0.99 threshold 0.90. Face match passed. Spoof probability 99%. No spoof threshold recorded.' }).answer)).not.toMatch(/^Pass/);
    expect(lock({ question: 'My paid ticket is waitlisted. Is my seat locked?' }).status).not.toBe('ticketed');
    expect(lock({ question: 'I will buy a paid ticket tomorrow. My reservation is currently on hold.' }).status).not.toBe('ticketed');
    expect(String(lock({ question: 'My flight is ticketed in coach class. Is my fare locked?' }).answer)).not.toContain('coach operator');
    expect(lock({ question: 'I need an issued ticket. Is my fare locked?' }).status).not.toBe('ticketed');
  });
  it('adds the parts of a bill by itself', async () => {
    const q = 'We ordered 80 lunches at USD 15 each with a 10% discount on food and USD 60 delivery. The caterer billed USD 1,140 for food plus USD 60 delivery. Is the total right?';
    expect(billed(q)).toEqual([1140, 60]);
    expect(billed('The bill says USD 1,140 including USD 60 delivery.')).toBeNull();
    const r = await given({ answer: 'x', status: 'not_verified', source: 'none', as_of: '' }, q, EXTRA['/order']!.want, async () => ({ facts: ['80 lunches at USD 15 each'], steps: ['80 * 15 = 1200', '1200 * 0.9 = 1080', '1080 + 60 = 1140'], answer: 'Yes, the total is right.', decided: true }));
    const ok = await given({ answer: 'x', status: 'not_verified', source: 'none', as_of: '' }, 'Agreed USD 120 including delivery. Billed USD 100 plus USD 20 delivery. Does it match?', EXTRA['/order']!.want, async () => ({ facts: ['Agreed USD 120 including delivery'], steps: ['100 + 20 = 120', '120 - 20 = 100'], answer: 'Yes, it matches.', decided: true }));
    expect(ok.answer).toMatch(/^Yes/);
    expect(r.answer).toMatch(/^No, the totals do not fit\. The bill adds up to 1,200 \(1,140 \+ 60\), and the agreed total is 1,140, so the bill is 60 too high/);
  });
});
