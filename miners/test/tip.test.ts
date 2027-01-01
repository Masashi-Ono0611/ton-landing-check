import { expect, test } from 'vitest';
import { tipOf } from '../src/services.js';

test('the tip that was paid, and not a maximum', () => {
  expect(tipOf("Our decentralised escrow service released funds on Ethereum mainnet at block 21300000. If execution used 128000 gas and the effective priority fee was 0.8 gwei per gas, how much ETH was charged altogether, including the historical base fee?")).toBe(800000000n); expect(tipOf('The priority fee was 2 gwei.')).toBe(2000000000n);
  for (const x of ['My Ethereum transaction used 21,000 gas. The total tip was 100 gwei.', 'I set a priority fee of 3 gwei as the maximum, but actually paid 1 gwei per gas.', 'The recommended tip was 2 gwei, but I paid no tip.', 'The tip was 0.5 gwei, later corrected to 1.5 gwei.', 'The max priority fee was 2 gwei.', 'What was the base fee?', 'The priority fee was 1 gwei, and another priority fee was 2 gwei.']) expect(tipOf(x), x).toBeNull();
});
