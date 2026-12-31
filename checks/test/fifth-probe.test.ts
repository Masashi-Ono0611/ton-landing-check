import { expect, it } from 'vitest';
import { companyIn, nickname } from '../src/asked.ts';
import { credit } from '../src/credit.ts';
import { pairOf } from '../src/fx.ts';
import { filled } from '../src/index.ts';
import { lock } from '../src/lock.ts';

const mute = async () => { throw new Error('silent'); };
it('says when a famous name belongs to another flaw', () => {
  const a = { status: 'scored', answer: 'x' };
  expect(nickname('What is the CVSS score of CVE-2022-22965, the Log4Shell vulnerability?', a).answer).toContain('Log4Shell is the name of CVE-2021-44228, and not of CVE-2022-22965, which is known as Spring4Shell');
  for (const q of ['Score of CVE-2021-44228 (Log4Shell)?', 'Is CVE-2022-22965 worse than Log4Shell?', 'Is CVE-2022-22965 not Log4Shell?', 'What is CVE-2022-22965?']) expect(nickname(q, a).answer, q).toBe('x');
  expect(nickname('Is CVE-2017-0144 the flaw that WannaCry used?', a).answer).toMatch(/^WannaCry spread/);
});
it('uses the scale of the version that is named', () => {
  expect(String(credit({ question: 'My report shows a VantageScore 2.0 of 950. Is that possible?' }).answer)).toContain('950 is possible on the scale of the VantageScore 1.0 and 2.0');
  expect(String(credit({ question: 'Is a VantageScore 3.0 of 950 possible?' }).answer)).toContain('950 is NOT possible');
  expect(String(credit({ question: 'Is a VantageScore of 950 possible?' }).answer)).toContain('950 is NOT possible');
});
it('reads amounts in words and a currency that is ruled out', () => {
  expect(pairOf('How many Swiss francs is one million Japanese yen?')).toEqual({ from_currency: 'JPY', to_currency: 'CHF', amount: '1000000' });
  expect(pairOf('Convert 2.5 million euros to Japanese yen')).toEqual({ from_currency: 'EUR', to_currency: 'JPY', amount: '2500000' });
  expect(pairOf('Convert 99.99 Canadian dollars into Australian dollars, not US dollars.')).toEqual({ from_currency: 'CAD', to_currency: 'AUD', amount: '99.99' });
});
it('gives the end of a hold that starts later', () => {
  expect(lock({ question: 'On 28 February 2027 at 20:00 UTC the airline confirmed a fare hold for 36 hours. When does the hold end?' }, Date.parse('2027-01-01T00:00:00Z')).answer).toContain('ends at 2027-03-02 08:00 UTC');
});
it('finds the country and the company without a model', async () => {
  const get = async (path: string, question: string) => filled(path, new URLSearchParams({ question }), mute);
  expect((await get('/macro', 'What was the population of Georgia, the country in the Caucasus, in 2020?')).get('country')).toBe('Georgia');
  const g = await get('/macro', 'How did the GDP of France change between 2019 and 2020?'); expect([g.get('country'), g.get('indicator')]).toEqual(['France', 'GDP']);
  expect((await get('/macro', 'What was the unemployment rate of Bosnia and Herzegovina in 2019?')).get('country')).toBe('Bosnia and Herzegovina');
  expect((await get('/macro', 'Was unemployment in Spain and Italy high in 2019?')).get('country') ?? '').toBe('');
  expect((await get('/registry', 'Which company holds the LEI 529900R27DL06UVNT076?')).get('company')).toBe('529900R27DL06UVNT076');
  expect(companyIn('What is the LEI of Mercedes-Benz Group AG, the company formerly called Daimler AG?').name).toBe('Mercedes-Benz Group AG');
});
it('does not let a model overrule what code reads for sure', async () => {
  const model = async () => ({ fields: [{ name: 'company', value: 'Volkswagen' }, { name: 'from_currency', value: 'JPY' }, { name: 'to_currency', value: 'CHF' }, { name: 'amount', value: 'one' }] });
  expect((await filled('/registry', new URLSearchParams({ question: 'Which company holds the LEI 549300XY7MGFCHWM1H88? I was told it is Volkswagen.' }), model)).get('company')).toBe('549300XY7MGFCHWM1H88');
  expect((await filled('/fx', new URLSearchParams({ question: 'How many Swiss francs is one million Japanese yen?' }), model)).get('amount')).toBe('1000000');
});
