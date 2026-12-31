import { describe, expect, it } from 'vitest';
import { filled } from '../src/filled';

const read = (path: string, question: string) => Object.fromEntries([...filled(path, new URLSearchParams({ question }))].filter(([k]) => k !== 'question'));
describe('fields out of one sentence', () => {
  const USDC = '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48';
  it('copies an address, a block and a chain', () => {
    expect(read('/at-block', `What did ${USDC} hold at Ethereum block 18,000,000?`)).toMatchObject({ address: USDC, block: '18000000', chain: 'ethereum' });
    expect(read('/supply', `Total supply of ${USDC} on Ethereum?`)).toMatchObject({ token: USDC });
  });
  it('keeps the gas units next to the block', () => {
    expect(read('/gas', "What was Ethereum's base fee in block 12,965,000, for a 21,000-gas transfer?").block).toBe('block 12965000 for 21,000 gas');
  });
  it('knows names with less usual endings, and the wished record', () => {
    expect(read('/dns', 'Show the MX records for proton.me')).toMatchObject({ name: 'proton.me', record_type: 'MX' });
  });
  it('asks for the average fees only when the question does', () => {
    expect(read('/hashprice', 'BTC per TH/s at block 800000, with the fees of the 144 blocks that end there')).toMatchObject({ block_height: '800000', fees: 'average' });
    expect(read('/hashprice', 'Hashprice at block 800000').fees).toBeUndefined();
  });
  it('changes nothing when a field is there, and invents nothing', () => {
    const q = new URLSearchParams({ question: 'Supply of USDC?', token: 'DAI' });
    expect(filled('/supply', q)).toBe(q);
    expect(read('/verify', 'Did my payment arrive?')).toEqual({});
  });
});

it('checks the payment that the question describes, and not only that a payment happened', () => {
  const hash = '0x' + 'ab'.repeat(32), to = '0x1111111111111111111111111111111111111111';
  expect(read('/verify', `Did Ethereum transaction ${hash} pay 500 USDC to ${to}?`)).toEqual({ tx_hash: hash, chain: 'ethereum', to, amount: '500', token: 'USDC' });
  expect(read('/verify', `Did ${hash} on Ethereum, sent from ${to}, succeed?`)).toMatchObject({ from: to });
});

it('reads a host of any ending, and a text without a line feed', () => {
  expect(filled('/dns', new URLSearchParams({ question: 'Which IPv6 addresses do the AAAA records of one.one.one.one hold?' })).get('name')).toBe('one.one.one.one');
  const q = filled('/signed', new URLSearchParams({ question: "SHA-256 d7a8fbb307d7809469ca9abcb0082e4f8d5651e46d3cdb762d02d0bf37c9e592 for a text file containing exactly 'The quick brown fox jumps over the lazy dog' without quotation marks or a trailing newline. Is it intact?" }));
  expect(q.get('document')).toBe('The quick brown fox jumps over the lazy dog');
  const one = filled('/signed', new URLSearchParams({ question: 'Does the text "abc", with no spaces and one trailing newline, match 900150983cd24fb0d6963f7d28e17f72?' }));
  expect(one.get('document')).toBe('abc\n');
  const quote = filled('/signed', new URLSearchParams({ question: 'The file contains "abc\'s". SHA-256: ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad' }));
  expect(quote.get('document')).toBe("abc's");
});
