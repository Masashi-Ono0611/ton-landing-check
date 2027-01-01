import { expect, test } from 'vitest';
import { compared } from '../src/index.js';
import { filled } from '../src/filled.js';

test('one chain is meant, and the other is only named', () => {
  const q = 'I have Chainlink tokens on Avalanche C-Chain rather than Ethereum. What is the current annual percentage yield for supplying LINK to Aave V3 on Avalanche, and how is it derived?';
  expect(compared(q, 'LINK')).toBeNull(); expect(filled('/yield', new URLSearchParams({ question: q })).get('chain')).toBe('avalanche');
  expect(compared('Is the supply APY for USDC on Aave V3 higher on Base than on Arbitrum?', 'USDC')).toHaveLength(2);
});
