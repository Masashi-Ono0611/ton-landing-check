import { expect, it } from 'vitest';
import { eachGas } from '../src/services.js';

it('how many transactions of the same gas', () => {
  expect(eachGas('how much ETH would three revisions consuming 52000 gas apiece have burned?')).toBe(3); expect(eachGas('12 token transfers using 65,000 gas each')).toBe(12);
  expect(eachGas('one transfer using 65,000 gas')).toBeNull(); expect(eachGas('three transfers using 65,000 gas in total')).toBeNull(); expect(eachGas('block 19500000, 52000 gas')).toBeNull();
});
