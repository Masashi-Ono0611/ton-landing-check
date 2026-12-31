import { expect, it } from 'vitest';
import { against, leiClaim, sameFirm, scoreSaid, twoSums } from '../src/index.ts';
import { lead, pair, sides } from '../src/pairs.ts';
import { prefixAsked } from '../src/parcel.ts';

const got = (path: string, s: string) => pair(path, s)?.map((h) => [h.value, h.question]);
it('takes two things apart, each with the words of the question', () => {
  expect(got('/ip', 'Are 8.8.8.8 and 185.220.101.1 on any blocklist?')).toEqual([['8.8.8.8', 'Are 8.8.8.8 on any blocklist?'], ['185.220.101.1', 'Are 185.220.101.1 on any blocklist?']]);
  expect(got('/mail', 'Do paypal.com and ebay.com both publish a DMARC policy of reject?')?.map((x) => x[0])).toEqual(['paypal.com', 'ebay.com']);
  expect(got('/price', 'What are one bitcoin and one ether worth?')?.map((x) => x[0])).toEqual(['BTC', 'ETH']);
  expect(got('/registry', 'What are the LEIs of BMW AG and of Volkswagen AG?')?.map((x) => x[0])).toEqual(['BMW AG', 'Volkswagen AG']);
  expect(got('/packages', 'Do lodash 4.17.21 and express 4.17.1 on npm have known vulnerabilities?')?.map((x) => x[1])).toEqual(['Do lodash 4.17.21 on npm have known vulnerabilities?', 'Do express 4.17.1 on npm have known vulnerabilities?']);
});
it('leaves a question for one thing alone', () => {
  for (const [p, s] of [['/ip', 'Is 8.8.8.8 on any blocklist?'], ['/price', 'What is 1 BTC in ETH?'], ['/registry', 'What is the LEI of Johnson and Johnson?'], ['/ip', 'Did 8.8.8.8 send mail through 1.1.1.1?'], ['/mail', 'Is billing@paypal.com real, and what is ebay.com?'], ['/cert', 'Is github.com valid?'], ['/ip', 'Are 8.8.8.8, 1.1.1.1 and 9.9.9.9 clean?']] as const) expect(pair(p, s)).toBeNull();
});
it('gives each side its own sentences', () => {
  const t = sides('Site A draws 1,200 kW total and 1,000 kW IT. Site B draws 2,100 kW total and 1,500 kW IT. Which has the better PUE?');
  expect(t).toMatchObject({ names: ['Site A', 'Site B'], texts: ['Site A draws 1,200 kW total and 1,000 kW IT.', 'Site B draws 2,100 kW total and 1,500 kW IT.'] });
  expect(sides('Site A and Site B draw 1,200 kW together. Which is better?')).toBeNull();
  expect(sides('Service A was down for 50 minutes.')).toBeNull();
});
it('says which one is ahead only when the question compares', () => {
  expect(lead('Which is better?', ['A', 'B'], 1.2, 1.4, 'better', String, true)).toBe('A is better: 1.2 against 1.4 for B. ');
  expect(lead('What are A and B?', ['A', 'B'], 1, 2, 'higher', String)).toBe('');
});
it('says no to a wrong premise', () => {
  const a = { status: 'ok', answer: 'x', cvss_score: 9.8, all_scores: [{ score: 9.8, version: '3.1' }, { score: 10, version: '2.0' }] };
  expect(scoreSaid('Is CVE-2017-5638 the Struts flaw, and is its CVSS score only 5.0?', a).answer).toMatch(/^No, the score is not 5\.0 but 9\.8/);
  expect(scoreSaid('Is its CVSS score 10.0?', a).answer).toMatch(/^Yes/);
  expect(scoreSaid('Is the CVSS 3.1 score of CVE-2021-44228 10.0?', a).answer).toMatch(/^Yes/);
  expect([sameFirm('Apple Inc.', 'Toyota Motor Corporation'), sameFirm('Apple Inc.', 'Apple Inc.'), sameFirm('Apple Bank', 'Apple Inc.')]).toEqual([false, true, null]);
  expect(against('Was the population of Germany above 100 million in 2020?', { status: 'ok', answer: 'x' }, 83160871).answer).toMatch(/^No: 83,160,871 is below 100,000,000/);
  expect(against('What was the population above 100 million?', { status: 'ok', answer: 'x' }, 83160871).answer).toBe('x');
  expect(leiClaim('Is 5493006W3QUS5LMH6R84 the LEI of Apple Inc.?')).toEqual({ lei: '5493006W3QUS5LMH6R84', name: 'Apple Inc.' });
});
it('knows a bank against the books, and the prefix of USPS', () => {
  expect(twoSums('The bank says 4,310.55 and our books say 4,301.55. What is the difference?')).toMatchObject({ named: 'bank' });
  expect(prefixAsked('Which carrier gives out tracking numbers that begin with 9400?')).toMatchObject({ carrier: 'USPS' });
  expect(prefixAsked('Which carriers use tracking numbers starting with 1Z and 9400?')).toBeNull();
});
