import { expect, it } from 'vitest';
import { needed } from '../src/farm.js';
import { isStable } from '../src/tokens.js';
import { all } from '../src/several.js';

const base = { hashprice_sats_per_ph_day: 43120.14, answer: 'X.' };
it('the hashrate that a goal needs', () => {
  const r = needed('A syndicate wanted to accumulate one million satoshis over seven days. What constant hashrate in PH/s would have achieved that?', base) as Record<string, unknown>;
  expect(r.needed_ph_per_s).toBeCloseTo(3.313, 3); expect(r.answer).toContain('About 3.313 PH/s');
  for (const q of ['What hashrate gives one million satoshis over seven days after a 2% pool fee?', 'I have 5 PH/s. How many satoshis over seven days?', 'What hashrate gives one million satoshis each day for seven days?']) expect(needed(q, base)).toBe(base);
});
it('the bridged USDC has a price, and a fake does not', () => { expect(isStable('polygon', '0x2791Bca1f2de4661ED88A30C99A7a9449Aa84174')).toBe(true); expect(isStable('ethereum', '0x2791Bca1f2de4661ED88A30C99A7a9449Aa84174')).toBe(false); });
it('two names of one contract give one answer', () => {
  const a = '0xae7ab96520DE3A18E5e111B5EaAb095312D7fE84', one = { total_supply: 9, answer: `The total supply of stETH (${a}) is 9.` }, l = [{ name: 'stETH', params: {} }, { name: a, params: {} }];
  expect(all(l, [one, one], '/supply')).toBe(one); expect(all(l, [one, { total_supply: 5, answer: 'The total supply of X (0x1) is 5.' }], '/supply')).not.toBe(one);
});
it('does not read ".5 BTC" as 5', () => { expect(needed('What hashrate do I need to earn .5 BTC in seven days?', base)).toBe(base); });
