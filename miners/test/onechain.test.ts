import { expect, test } from 'vitest';
import { compared } from '../src/index.js';
import { filled } from '../src/filled.js';

test('one chain is meant, and the other is only named', () => {
  const q = 'I have Chainlink tokens on Avalanche C-Chain rather than Ethereum. What is the current annual percentage yield for supplying LINK to Aave V3 on Avalanche, and how is it derived?';
  expect(compared(q, 'LINK')).toBeNull(); expect(filled('/yield', new URLSearchParams({ question: q })).get('chain')).toBe('avalanche');
  expect(compared('Is the supply APY for USDC on Aave V3 higher on Base than on Arbitrum?', 'USDC')).toHaveLength(2);
});
test('a coin named MATIC on Ethereum mainnet', () => { expect(filled('/at-block', new URLSearchParams({ question: "I need a historical snapshot of the original MATIC token contract at 0x7d1afa7b718fb893db30a3abc0cfc608aacfebb0 on Ethereum mainnet. What were its native ether balance and account nonce at block 17,375,000, and when was that block produced?" })).get('chain')).toBe('ethereum'); });
test('a chain that is ruled out, or one of two', () => { for (const [q, c] of [['What was the nonce of 0x7d1afa7b718fb893db30a3abc0cfc608aacfebb0 on Polygon, not on Ethereum, at block 100?', 'polygon'], ['What was the nonce of 0x7d1afa7b718fb893db30a3abc0cfc608aacfebb0 on Base Sepolia at block 100?', 'x']] as const) expect(filled('/at-block', new URLSearchParams({ question: q })).get('chain') === (c === 'x' ? 'ethereum' : c)).toBe(c !== 'x'); });
