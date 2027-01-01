import { expect, it } from 'vitest';
import { farOnly } from '../src/chains.js';

it('takes the coin of a price for no chain', () => {
  expect(farOnly('Our voting system on Scroll mainnet needs 105,000 gas. What execution expense in ETH should we anticipate?')).toBe('Scroll');
  for (const x of ["What's the current gas price in ETH L1, not on Linea?", 'What is the gas price on Ethereum, rather than Scroll?']) expect(farOnly(x), x).toBeNull();
});
