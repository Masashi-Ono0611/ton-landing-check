import { expect, it } from 'vitest';
import { filled } from '../src/filled';

const A = `0x${'a'.repeat(40)}`, B = `0x${'b'.repeat(40)}`, H = `0x${'1'.repeat(64)}`;
const got = (question: string) => { const q = filled('/verify', new URLSearchParams({ question })); return [q.get('from'), q.get('to')]; };
it('takes the sender and the recipient from the words around two addresses', () => {
  expect(got(`Did ${A} send ETH to ${B} in transaction ${H}?`)).toEqual([A, B]);
  expect(got(`Did ${B} receive ETH from ${A} in ${H}?`)).toEqual([A, B]);
  expect(got(`Was ${H} a payment from ${A} to ${B}?`)).toEqual([A, B]);
});
it('guesses no role for two addresses, and keeps one address as it was', () => {
  expect(got(`Transaction ${H}: ${A}, ${B}. Is it done?`)).toEqual([null, null]);
  expect(got(`Did transaction ${H} reach ${B}?`)).toEqual([null, B]);
});
it('asks for both kinds of record', () => {
  const t = (question: string) => filled('/dns', new URLSearchParams({ question })).get('record_type');
  expect(t('Does example.com have both A and AAAA records?')).toBe('A,AAAA');
  expect(t('What is the MX record of example.com?')).toBe('MX');
});
