import { expect, it } from 'vitest';
import { account } from '../src/bots.ts';
import { wanted } from '../src/ip.ts';
import { disruptions } from '../src/limits.ts';
import { code, task } from '../src/made.ts';
import { quote } from '../src/quote.ts';
import { fraud } from '../src/records.ts';
import { sanctions, type Lists } from '../src/sanctions.ts';
import { twoVersions } from '../src/sums.ts';
import { fareTerms } from '../src/terms.ts';
import { similar } from '../src/words.ts';

it('takes the address after the turn', () => {
  expect(wanted('We know 8.8.8.8 and 8.8.4.4, but we are investigating a separate resolver at 208.67.222.123.')).toBe('208.67.222.123');
  for (const q of ['Is 8.8.8.8 bad?', 'Compare 8.8.8.8 and 1.1.1.1.', 'Check 8.8.8.8, but not 1.1.1.1.', 'Check if 1.1.1.1 is suspicious, but we already checked 8.8.8.8 yesterday.', 'Check 8.8.8.8, but also look at 1.1.1.1 and 9.9.9.9.']) expect(wanted(q)).toBeNull();
});
it('reads the second name of a fellow contributor', () => { expect(account("whether user patio11's fellow contributor PaulHoule posts by itself on Hacker News").name).toBe('PaulHoule'); expect(account('whether user patio11 posts by itself on Hacker News').name).toBe('patio11'); });
it('counts a charge once for each piece', () => {
  const q = "I bought an unused shuttle ticket for USD 95. The policy says, 'Retain USD 8 for processing and USD 12 for each reserved suitcase. Refund the balance.' I reserved two suitcases. How much will I recover?";
  expect(fareTerms(q)!.amount_back).toBe(63); expect(fareTerms(q.replace('two suitcases', 'a suitcase'))!.amount_back).toBe(75); expect(fareTerms(q.replace('I reserved two suitcases. ', ''))?.amount_back).toBeUndefined();
  expect(fareTerms('I paid USD 300 for my flight and reserved three bags. Only one is oversized. The refund is the purchase price minus USD 40 per oversized bag. How much do I get back?')?.amount_back).toBeUndefined();
});
it('adds seconds and a window in hours', () => {
  const q = 'A system promises 99.9% availability throughout a continuous 36-hour booking window. Its only incidents were a 45-second shutdown and a separate four-minute slowdown weighted at 30%. With no exclusions, does the verdict change when every affected second counts?';
  expect(disruptions(q)).toMatchObject({ status: 'depends_on_the_rule', weighted_minutes: 1.95, full_minutes: 4.75, allowed_minutes: 2.16 }); expect(disruptions(q.replace('every affected second counts', 'we look again'))).toBeNull(); expect(disruptions(q.replace('36-hour', '1.5-hour'))).toBeNull();
});
it('compares two texts in single quotation marks', () => {
  const a = twoVersions("Memoir: 'We taught six evening classes in the old ballroom.' Website: 'We proudly taught eight classes in the ballroom.' Is it verbatim?")!; expect(a.answer).toMatch(/^No, this is not a verbatim quotation\. 3 changes/);
  expect(twoVersions("Memoir: 'We taught six classes at Anna's hall.' Website: 'We taught six classes at Anna's hall.' Is it verbatim?")!.answer).toMatch(/^Yes, it is verbatim/); expect(twoVersions("Is ‘Let's eat Grandma!’ a verbatim quotation of ‘Let's eat, Grandma!’?")!.answer).toMatch(/^The words are the same, but the punctuation/);
});
it('reads the accents of the krona', async () => {
  const src = { price: async () => null } as never; const a = await quote({ question: 'The office offers 140,000 Icelandic krónur for my €1,000. Good?' }, src).catch(() => null); expect(String(a?.answer ?? '')).not.toMatch(/names EUR, ISK/);
});
it('adds the words that stop a check and the threat', async () => {
  const ask = (signals: object[]) => async () => ({ subject: 'a message', signals, against: [], facts: true });
  const q = "'Send us your login password immediately. Do not open a support ticket.'", a = await fraud({ subject: q }, ask([{ kind: 'asks_for_secret', words: 'Send us your login password', why: '' }])); expect(a.answer).toMatch(/Do not open a support ticket/); expect(a.risk_score).toBe(0.65);
  expect((await fraud({ subject: "'Pay by gift card to avoid a penalty.'" }, ask([{ kind: 'unusual_payment', words: 'Pay by gift card', why: '' }]))).answer).toMatch(/to avoid a penalty/);
  expect((await fraud({ subject: "'Do not tell anyone your PIN.'" }, ask([]))).risk_score).toBe(0.05);
});
it('gives what an entry says for the comparison', () => {
  const lists: Lists = { read: '2027-01-01', dates: { SDN: '2026-12-18', 'OFAC-other': '2026-12-18', UN: '2027-01-01', UK: '2026-12-30', EU: '2026-12-16' }, entries: [{ l: 'UK', i: 'X1', t: 'p', n: ['Ivan Testovich EXAMPLEV', 'Ivan EXAMPLEV'], g: 'Russia', b: '01/02/1960', p: 'Kazan, Russia', c: 'Russia' }, { l: 'UK', i: 'X2', t: 'p', n: ['Petra SAMPLEOVA'], g: 'Belarus' }] }, now = Date.parse('2027-01-01T12:00:00Z');
  expect(sanctions({ name: 'Ivan Testovich Examplev', list: '' }, lists, now).answer).toMatch(/born 01\/02\/1960 in Kazan, Russia; nationality Russia; other names "Ivan EXAMPLEV"/); expect(sanctions({ name: 'Petra Sampleova', list: '' }, lists, now).answer).toMatch(/nothing but the name/);
});
it('says who supplies the rest, and shows the examples', async () => {
  const one = async () => ({ parts: [{ part: 'Assess the record', can: 'yes', result: 'Bit depth: NOT met. 3 of 4 (75%).', missing: '', look_up: '' }], steps: ['Compare'], brief: 'x', faults: [] }), q = 'Rowan must produce a specification with four items. Rowan submitted three. How should I assess it?';
  expect((await task({ task: q }, one as never)).answer).toMatch(/Rowan is the one who must supply or correct what is missing/); expect((await task({ task: q.replace(/Rowan/g, 'We') }, one as never)).answer).not.toMatch(/is the one who/);
  const ask = async (_: string, __: string, need: string) => (need === 'results' ? { results: [{ n: 1, steps: '9+8=17, 1+7=8', got: '8' }], fault: '', fixed: '' } : { kind: 'code', language: 'Python', code: 'def f(n):\n    return 1 + (n - 1) % 9 if n else 0', tests: [{ input: 'f(98)', expected: '8' }], assumptions: [], note: '', answer: '' });
  expect((await code({ question: 'Write f(n), the digital root. Show the intermediate calculations for 98.' }, ask as never)).answer).toMatch(/f\(98\) gives 8 \(9\+8=17, 1\+7=8\)/);
});
it('adds the meaning to a counted similarity only when it is asked', async () => {
  let n = 0; const ask = async () => { n++; return { verdict: 'different', reasons: ['"added" changes what diners may eat'] }; }, q = "'The soup contains no added sugar' and 'The soup contains no sugar'. What is their Jaccard similarity"; const go = (question: string) => similar({ text: '', first: '', second: '', question }, ask as never, (async () => []) as never);
  expect((await go(`${q}, and can diners rely on them for the same decision?`)).answer).toMatch(/^0\.833 .*they do not say the same: "added" changes/); expect(n).toBe(1); await go(`${q}?`); expect(n).toBe(1);
});
