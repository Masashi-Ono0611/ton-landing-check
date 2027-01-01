import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { carrier } from '../src/policies.ts';
import { aitext } from '../src/records.ts';
import { sightAt } from '../src/sight.ts';
import { synthesis } from '../src/synthesis.ts';
import { factcheck } from '../src/wiki.ts';

/** Answers in turn, and the last one again and again. */
const turns = (...l: unknown[]) => { let i = 0; return (async () => l[Math.min(i++, l.length - 1)]) as never; };
const kiwi = { title: 'Kiwi (bird)', url: 'https://en.wikipedia.org/wiki/Kiwi_(bird)', text: 'Kiwi are flightless birds endemic to New Zealand. They are related to the emu.' };
const claim = 'The kiwi is a flightless bird native to Australia.', plan = { claim, kind: 'fact', searches: ['Kiwi (bird)'] }, words = 'Kiwi are flightless birds endemic to New Zealand.';

it('each part of a claim gets its own word, also from one sentence', async () => {
  const a = await factcheck({ claim }, turns(plan, { evidence: [{ page: 1, words, side: 'for', part: 'flightless bird' }, { page: 1, words, side: 'against', part: 'native to Australia' }], verdict: 'false', reason: 'It is endemic to New Zealand.' }), (async () => [kiwi]) as never);
  expect(a).toMatchObject({ verdict: 'mixed', parts: [{ part: 'flightless bird', holds: true }, { part: 'native to Australia', holds: false }] });
  expect(a.answer).toMatch(/^Partly true/); expect(a.answer).toMatch(/"native to Australia": false/);
});

it('a claim that the first reading left open is read once more, and a wrong quote still proves nothing', async () => {
  const good = { evidence: [{ page: 1, words, side: 'against', part: 'native to Australia' }], verdict: 'false', reason: 'x' }, bad = { evidence: [{ page: 1, words: 'Kiwi live in Australia and nowhere else.', side: 'for' }], verdict: 'true', reason: 'x' };
  expect((await factcheck({ claim }, turns(plan, bad, good), (async () => [kiwi]) as never)).verdict).toBe('false');
  expect((await factcheck({ claim }, turns(plan, bad, bad), (async () => [kiwi]) as never)).verdict).toBe('unproven');
});

it('a quote that reports no result for the statement is counted as unresolved', async () => {
  const find = (async () => ({ status: 'found', answer: '', studies: [{ title: 'Cover crops A', url: 'u1', kind: 'single study', year: 2020, says: 'Cover crops cut soil loss by half.' }, { title: 'Cover crops B', url: 'u2', kind: 'single study', year: 2021, says: 'Cover crops improve karst soil resilience.' }] })) as never;
  const first = { studies: [{ n: 1, side: 'for', sentence: 1 }, { n: 2, side: 'for', sentence: 1 }], synthesis: 'Both reduce erosion [1][2].', apart: '', differ: '', gap: '', brief: 'Cover crops reduce erosion.' };
  const a = await synthesis({ question: 'Do cover crops reduce erosion? Count the studies for, against and unresolved.' }, turns({ given: [], searches: ['cover crops erosion'], claim: 'Cover crops reduce erosion' }, first, { checks: [{ n: 1, shows: 'for' }, { n: 2, shows: 'no' }] }), find);
  expect(a.brief).not.toMatch(/Cover crops reduce/); expect(a).toMatchObject({ for: 1, against: 0, unclear: 1 }); expect(a.answer).toMatch(/1 for, 0 against, 1 unresolved/); expect(a.answer).not.toMatch(/Both reduce/);
});

it('a general first line before a story of the writer is named as a trace of AI', async () => {
  const text = "Flowers have a remarkable ability to brighten any occasion. At half past six I found a snail asleep inside the bouquet. I put it on the hydrangea outside.";
  const a = await aitext({ text }, turns({ cues: [{ side: 'human', cue: 'odd anecdote', words: 'I found a snail asleep inside the bouquet' }], likelihood: 0.25 }));
  expect(a.answer).toMatch(/Points to AI: a polished general line/); expect(a.answer).toMatch(/Points to a human/);
});

it('a domestic parcel is judged in the country of the carrier, and a volume limit in cubic metres', () => {
  const cities = JSON.parse(readFileSync(new URL('../yaml/cities.json', import.meta.url), 'utf8')), ask = (question: string, name: string, area: string) => carrier({ carrier: name, area, question }, cities);
  const nz = ask("I'm sending a boxed pair of skates from Wellington to Auckland using domestic NZ Post Economy. It weighs 3 kg and measures 45 x 35 x 20 cm. Does it meet the published requirements?", 'NZ Post', 'Auckland');
  expect(nz.status).toBe('not_served'); expect(nz.answer).toMatch(/0\.0315 cubic metres/); expect(nz.answer).toMatch(/weight of 3 kg is not the reason/);
  const long = ask('Can NZ Post Economy ship a rigid 100 x 5 x 5 cm parcel weighing 1 kg from Wellington to Auckland, domestic?', 'NZ Post', 'Auckland'); expect(long.answer).toMatch(/too large[^]*Economy/); expect(long.answer).not.toMatch(/0\.0025 cubic metres, and/);
  expect(ask('I want to send boxed cutlery from Toronto to Winnipeg with Canada Post Regular Parcel, domestic. It weighs 6 kg and measures 35 by 25 by 18 cm. Does it meet the published conditions?', 'Canada Post', 'Winnipeg').status).toBe('served');
});

it('studies that all found nothing agree, and a half copied quote carries no vote', async () => {
  const q = 'Do these agree? Study A found no difference in output between remote and office workers. Study B also found no difference in output.';
  const a = await synthesis({ question: q }, turns({ given: [{ name: 'A', words: 'found no difference in output between remote and office workers' }, { name: 'B', words: 'also found no difference in output' }], searches: [], claim: 'Remote work raises output' }, { studies: [{ n: 1, side: 'none', sentence: 1 }, { n: 2, side: 'none', sentence: 1 }], synthesis: '', brief: '' }), (async () => null) as never);
  expect(a.agreement).toBe('they_agree');
  const long = 'Kiwi are flightless birds endemic to New Zealand and to some of its smaller islands.', shelf = (async () => [{ ...kiwi, text: long }]) as never;
  const b = await factcheck({ claim }, turns(plan, { evidence: [{ page: 1, words: long, side: 'for', part: 'flightless bird' }, { page: 1, words: 'Kiwi are flightless birds endemic to New Zealand and to some of the coasts of Australia.', side: 'against', part: 'native to Australia' }], verdict: 'true', reason: 'x' }), shelf);
  expect(b.parts).toEqual([{ part: 'flightless bird', holds: true }]);
  const mug = await aitext({ text: 'The blue mug still has a crack across its handle. I broke it while washing up last night. My sister gave it to me when I moved into this apartment.' }, turns({ cues: [{ side: 'human', cue: 'own detail', words: 'I broke it while washing up last night' }], likelihood: 0.2 }));
  expect(mug.answer).not.toMatch(/Points to AI/);
});

it('a sight is found under its second name, and not under the name of its city', async () => {
  const page = (title: string, extract: string, index: number) => ({ index, title, extract, coordinates: [{ lat: 3.1578, lon: 101.7117, globe: 'earth' }] }), get = (...pages: unknown[]) => (async () => ({ query: { pages } })) as never;
  const towers = page('Petronas Towers', 'The Petronas Towers, also known as the Petronas Twin Towers, are skyscrapers in Kuala Lumpur, Malaysia.', 2);
  expect((await sightAt('Petronas Twin Towers, Kuala Lumpur, Malaysia', get(towers)))?.title).toBe('Petronas Towers');
  expect(await sightAt('Petronas Twin Towers, Kuala Lumpur, Malaysia', get(page('Kuala Lumpur', 'Kuala Lumpur has the Petronas Twin Towers.', 1)))).toBeNull();
  expect(await sightAt('Petronas Old Towers, Kuala Lumpur, Malaysia', get(towers))).toBeNull();
});
