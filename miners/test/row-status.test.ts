import { expect, it } from 'vitest';
import { keccak256, toBytes } from 'viem';
import { rowHash } from '../scripts/row-status.js';

it('makes the hash of a row in the form that the network uses', () => {
  const row = { prompt: 'Is  1 < 2\n& true?', chosen: 'Yes.', rejected: 'No.', truth: 'Yes, 1 is less.' };
  const text = String.raw`{"prompt":"Is 1 \u003c 2 \u0026 true?","chosen":"Yes.","rejected":"No.","truth":"Yes, 1 is less."}`;
  expect(rowHash(row)).toBe(keccak256(toBytes(text)).slice(2));
});
