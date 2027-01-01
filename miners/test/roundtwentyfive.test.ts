import { expect, it } from 'vitest';
import { manyCalls, portion } from '../src/farm.js';
import { reverse6 } from '../src/names.js';
import { signed } from '../src/signed.js';
import { sha256 } from '../src/pasted.js';

it('the reverse name of an IPv6 address', () => {
  expect(reverse6('2001:4860:4860::8888')).toBe('8.8.8.8.0.0.0.0.0.0.0.0.0.0.0.0.0.0.0.0.0.6.8.4.0.6.8.4.1.0.0.2.ip6.arpa');
  expect(reverse6('::1')).toBe(`1.${'0.'.repeat(31)}ip6.arpa`);
  for (const x of ['12:30', '1:2:3', '2001:::1', '2001::1::2', '1:2:3:4:5:6:7:8:9', 'example.com']) expect(reverse6(x)).toBeNull();
});
const gas = { transaction_cost_native: 0.0462, transaction_cost_usd: 0.00255, answer: 'It costs about 0.0462 POL now.' };
it('the cost of many calls is the cost of one, times the count', () => {
  expect(manyCalls('Each uses 165,000 gas each. What would processing ten claims cost?', gas)).toMatchObject({ count: 10, total_cost_native: 0.462 });
  for (const q of ['Ten claims use 165,000 gas in total. What do they cost?', 'What does one claim with 165,000 gas cost?', '165,000 gas each: ten claims or 20 transfers?']) expect(manyCalls(q, gas)).toBe(gas);
});
const day = { your_income_btc_per_day: 0.006, answer: 'X.' };
it('lost work and a fixed charge are parts of the income', () => {
  expect(portion('The pool discarded 3% of submitted work. How much income is lost per day?', day)).toMatchObject({ lost_btc_per_day: 0.00018 });
  expect(portion('With 2% rejected shares and the rest accepted, how much income is lost daily?', day)).toMatchObject({ lost_btc_per_day: 0.00012 });
  expect(portion('My stale share rate is 3%. How much do I lose?', day)).toMatchObject({ lost_btc_per_day: 0.00018 });
  expect(portion('3% of the shares were rejected. How much is lost?', day)).toMatchObject({ lost_btc_per_day: 0.00018 });
  expect(portion('A fixed charge of 30,000 satoshis daily: what percentage of the income?', day)).toMatchObject({ charge_percent_of_income: 5 });
  for (const q of ['What is my net profit if 3% is lost?', 'The pool takes 3%. What is left?', '98% of shares are accepted and the rest rejected. How much income is lost?', 'My pool accepted 98% and rejected the rest. How much income did I lose?', 'At 99% uptime how much income is lost to downtime?']) expect(portion(q, day)).toBe(day);
});
const sum = (document: string, of: string) => signed({ document, checksum: sha256(of), signature: '', signer: '', domain: '', timestamp: '' });
it('a description around the text is not the text', async () => {
  const abc = 'abcdefghijklmnopqrstuvwxyz';
  for (const d of [`exactly the lowercase ASCII alphabet ${abc} without a newline`, `the text "${abc}" and nothing else`, `${abc} without a trailing newline`, `the text is ${abc}`]) expect((await sum(d, abc)).answer).toMatch(/^Yes, it matches/);
  // A word that describes nothing belongs to the text, so the text was changed.
  for (const d of ['abc 2', 'the abc', 'release-1 beta', 'pay 100 euros to Anna', 'pay 100 euros today']) expect((await sum(d, d === 'the abc' ? 'abc' : d.split(' ').slice(0, -1).join(' '))).answer).toMatch(/^Changed/);
});
