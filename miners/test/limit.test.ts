import { expect, it } from 'vitest';
import { compared } from '../src/index';
import { filled } from '../src/filled';
import { digitsOf } from '../src/num';
import { claims, enough, halving, limit } from '../src/limit';

it('compares a supply with the figure of the question', () => {
  const a = { total_supply: 9637520.9, answer: 'x' };
  expect(limit('Is it not below 10 million?', a).answer).toBe('It is below 10,000,000. x');
  expect(limit('Is it more than 9,000,000?', a).answer).toBe('It is above 9,000,000. x');
  for (const q of ['Is it below 10 million dollars?', 'Is it below 1,5 million tokens?', 'Is it below 10M tokens?', 'What is the supply?', 'Is it above 1 million and below 2 million?']) expect(limit(q, a)).toBe(a);
});

it('sets the figures that are told against the chain', () => {
  const a = { tx_status: 'succeeded', value_eth: '0.000000000000031337', nonce: 0, block_number: 46147, answer: 'The network fee was 1.05 ETH (gas used 21000 at 50000 gwei).' };
  expect(claims('Was the value 31337 ETH and the gas price 50 gwei?', a).answer).toMatch(/^No, the native value was not 31337 ETH but 0\.000000000000031337 ETH; no, the gas price was not 50 gwei but 50000 gwei\. The network/);
  expect(claims('Was it in block 46,147 with nonce 0?', a).answer).toMatch(/^Yes, the nonce was 0; yes, the block was 46,147\./);
  expect(claims('Was it in block 46,150?', a).answer).toMatch(/^No, the block was not 46,150 but 46147/);
  expect(claims('Was it sent in 2017?', { ...a, time: '2015-08-07T03:30:33.000Z' }).answer).toMatch(/^No, it was not in 2017: the block is of 2015-08-07\./);
  expect(claims('Did it happen in August 2015?', { ...a, time: '2015-08-07T03:30:33.000Z' }).answer).toMatch(/^Yes, it was in 2015-08 /);
  expect(claims('Was it confirmed in January 2015?', { ...a, time: '2015-08-07T03:30:33.000Z' }).answer).toMatch(/^No, it was not in 2015-01/);
  for (const q of ['Did 0x5c go through?', 'Did I pay 5 ETH?', 'Was the value 1,5 ETH?']) expect(claims(q, a), q).toBe(a);
  expect(claims('Was the nonce 0?', { status: 'not_found', answer: 'x' }).answer).toBe('x');
});

it('counts the blocks to the next halving on the height of the chain', async () => {
  const read = async () => ({ block: 982_502, source: 's', as_of: 't' });
  expect(await halving('At which block is the next halving?', read)).toMatchObject({ next_halving_block: 1_050_000, blocks_left: 67_498, block_subsidy_btc: 3.125, subsidy_after_btc: 1.5625 });
  expect(await halving('When is the next Litecoin halving?', read)).toBeNull();
  expect(await halving('What was the hashprice after the last halving?', read)).toBeNull();
});
it('takes the size of a swap and not the least that must come out', () => {
  const q = filled('/route', new URLSearchParams({ question: 'If I swap one hundred USDC into DAI on Ethereum, will I get at least 99 DAI?' }));
  expect([q.get('amount'), q.get('from'), q.get('to')]).toEqual(['100', 'USDC', 'DAI']);
  const a = { answer: 'Expected output: 98.99 DAI after fees.' };
  expect(enough('Will I get at least 99 DAI?', a).answer).toMatch(/^No, by the quote/); expect(enough('Will I get at least 98 DAI?', a).answer).toMatch(/^Yes/); expect(enough('Will I get at least 98 USDC?', a)).toBe(a);
});
it('reads sizes in words, other limits and two staking coins', () => {
  expect(digitsOf('two and a half thousand, half a million, 2.5 million, one hundred')).toBe('2500, 500000, 2500000, 100'); expect(digitsOf('one hundred twenty and version 2 thousand')).toBe('one hundred twenty and version 2000');
  expect(digitsOf('one hundred and fifty thousand USDC')).toBe('one hundred and fifty thousand USDC');
  expect(limit('Is it above 100 gwei?', { gas_price_gwei: 0.15, answer: 'x' }, 'gas_price_gwei', String.raw`(?=\s*gwei\b)`, ' gwei').answer).toBe('It is below 100 gwei. x');
  expect(compared('Which pays more, Lido stETH or Rocket Pool rETH?', '')!.map((x) => x.protocol)).toEqual(['Lido', 'Rocket Pool']);
  expect(compared('What does Lido stETH pay?', '')).toBeNull();
});
