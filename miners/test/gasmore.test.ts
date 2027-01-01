import { expect, it } from 'vitest';
import { farOnly } from '../src/chains';
import { tenSum, vinCheck, vinSum } from '../src/authentic';
import { caaWords } from '../src/names';
import { coinsOf } from '../src/gasmore';
import { sums } from '../src/said';

it('does not take "mainnet" behind another chain for Ethereum', () => {
  expect(farOnly('the gas price on Gnosis Chain mainnet')).toBe('Gnosis'); expect(farOnly('the gas price on Ethereum mainnet and on Linea')).toBeNull(); expect(farOnly('the gas price on mainnet')).toBeNull();
});
it('writes wei as coins without rounding', () => { expect(coinsOf(39_960_000n, 18)).toBe('0.00000000003996'); expect(coinsOf(2_000_000_000n, 9)).toBe('2'); });
it('hashes one letter that is named in words', () => {
  expect(sums('exactly one uppercase ASCII letter B, SHA-256 df7e70e5021544f4834bbee64a9e3789febc4be81470df629cad6ddb03320a5c?')).toMatchObject({ authentic: true });
  expect(sums('one uppercase letter b, SHA-256 df7e70e5021544f4834bbee64a9e3789febc4be81470df629cad6ddb03320a5c?')).toBeNull();
});
it('counts the X of an ISBN-10 as ten', () => { expect(tenSum('155404295X')).toBe(198); expect(tenSum('0306406152') % 11).toBe(0); });
it('reads CAA records in words', () => {
  expect(caaWords(['0 issue "pki.goog"'])).toContain('only the certificate authority that uses the name pki.goog may');
  expect(caaWords(['0 issue ";"'])).toContain('no certificate authority may');
  expect(caaWords(['0 iodef "mailto:x@example.com"'])).toBe('');
});
it('shows the sum of a vehicle number that fits its check digit', () => {
  for (const v of ['1M8GDM9AXKP042788', '11111111111111111', '1HGCM82633A004352']) expect(vinSum(v) % 11 === 10 ? 'X' : String(vinSum(v) % 11)).toBe(vinCheck(v));
});
