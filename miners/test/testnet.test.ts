import { expect, it } from 'vitest';
import { testNet } from '../src/gasmore';
import { sums } from '../src/said';

it('keeps a test network apart from the main one', () => {
  expect(testNet("An app on Ethereum's Sepolia test network needs 64,000 gas.")).toBe('sepolia');
  expect(testNet('Gas on Base Sepolia?')).toBe('base sepolia'); expect(testNet('Gas on Arbitrum Sepolia?')).toBe('arbitrum sepolia'); expect(testNet('What is the current gas price on zkSync Sepolia?')).toBe(''); expect(testNet('Not Arbitrum Sepolia, what’s the gas price on Base Sepolia?')).toBe('base sepolia'); expect(testNet('Is gas on Base Sepolia less than 1 gwei?')).toBe('base sepolia'); expect(testNet("What's Sepolia's gas price right now?")).toBe('sepolia');
  expect(testNet('Gas on Polygon Amoy?')).toBe(''); expect(testNet('What does Sepolia charge?')).toBe('sepolia');
  expect(testNet('Gas on Ethereum?')).toBeNull(); expect(testNet('Is Sepolia cheaper than mainnet?')).toBeNull();
});
it('reads one byte that is given in hexadecimal', () => {
  const H = '01ba4719c80b6fe911b091a7c05124b64eeece964e09c058ef8f9805daca546b';
  expect(sums(`A blank line is a single byte with hexadecimal value 0A. Is its SHA-256 ${H}?`)!.answer).toContain('the one byte 0x0A (a line feed)');
  expect(sums(`A blank line is a single byte with hexadecimal value 0A. Is its SHA-256 ${H}?`)!.status).toBe('unchanged');
});
