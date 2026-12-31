import { expect, it } from 'vitest';
import { filled } from '../src/filled';
import { claims } from '../src/limit';

const go = (path: string, question: string) => Object.fromEntries(filled(path, new URLSearchParams({ question })));
it('reads small letters in more places', () => {
  expect(go('/supply', 'how much usdc exists on optimism')).toMatchObject({ token: 'USDC', chain: 'optimism' }); expect(go('/route', 'can you swap one uni to usdc on ethereum')).toMatchObject({ from: 'UNI', to: 'USDC', amount: '1' });
  expect(go('/supply', 'On eth, what is the total supply of usdc?')).toMatchObject({ token: 'USDC' }); expect(go('/route', 'Swap half a BTC for USDC')).not.toMatchObject({ amount: '1' });
});
it('says no when the amount that the question names did not move', () => {
  expect(claims('It succeeded, so my payment of 1 ETH arrived, right?', { tx_status: 'succeeded', value_eth: '0.5', answer: 'Transaction x.' }).answer).toMatch(/^No, the native value was not 1 ETH but 0.5 ETH/);
});
it('finds the text and its checksum in a question', () => {
  const sum = 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad'; expect(go('/signed', `The SHA-256 of abc is ${sum}, so Alice signed it, right?`)).toMatchObject({ document: 'abc', checksum: sum });
  expect(go('/signed', `The SHA-256 of "abc" is ${sum}. Is that correct including a trailing newline?`).document).toBe('abc\n');
  expect(go('/signed', `The SHA-256 of the file is ${sum}, right?`)).not.toHaveProperty('document');
});
