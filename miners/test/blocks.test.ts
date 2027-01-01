import { expect, test } from 'vitest';
import { blockClaims } from '../src/crossing.js';

const A = `0x${'a3'.repeat(32)}`, B = `0x${'d4'.repeat(32)}`;
test('block numbers with their values are read per chain', () => {
  expect(blockClaims(`arbitrum #534861897=${A}; base #72596862=${B}`, 'arbitrum to base')).toEqual([{ c: 'arbitrum', n: 534861897n, hash: A }, { c: 'base', n: 72596862n, hash: B }]);
  expect(blockClaims('72185159, 161014288', 'base to optimism')).toEqual([{ c: 'base', n: 72185159n, hash: null }, { c: 'optimism', n: 161014288n, hash: null }]);
});
test('anything else is no list of blocks', () => {
  for (const [r, c] of [[A, 'base to arbitrum'], ['72185159, 161014288', 'base, optimism'], ['72185159', 'base to optimism'], [`solana #5=${A}`, ''], [`arbitrum #5=${A}; and a transfer`, 'arbitrum to base'], ['72,185,159', 'base to optimism']] as const) expect(blockClaims(r, c), r).toBeNull();
});
