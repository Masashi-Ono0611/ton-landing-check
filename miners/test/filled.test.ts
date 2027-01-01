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
  it('takes the average fees for the income of a farm, and its size from the power', () => {
    const farm = 'At Bitcoin block 885000, a mining farm had a fixed electrical capacity of 100 kW and machines requiring 25 joules per terahash. What gross daily BTC production would the farm expect, including transaction fees?';
    expect(read('/hashprice', farm)).toMatchObject({ block_height: '885000', unit: '4000 TH/s', fees: 'average' });
    expect(read('/hashprice', "A miner at block 830000 allocated 60% of each day's gross rewards to a fund. For a 600 TH/s installation, how many satoshis per day went there?")).toMatchObject({ unit: '600 TH/s', fees: 'average' });
    for (const q of ['What was the hashprice at block 830000 per day for 1 PH/s?', 'At block 830000, what would 600 TH/s earn per day with the fees of that block?', 'Daily revenue of one TH/s at block 800000?', 'What daily revenue would 100 TH/s earn if every block paid exactly the same transaction fees as block 840000?']) expect(read('/hashprice', q).fees).toBeUndefined();
    expect(read('/hashprice', 'What is the daily Bitcoin revenue at block 885000 of 10 racks drawing 100 kW per rack at 25 J/TH?').unit).not.toBe('4000 TH/s');
    expect(read('/hashprice', 'At Bitcoin block 900000, how much BTC per week would my 100 kW farm earn at 25 J/TH?')).toMatchObject({ unit: '4000 TH/s' });
    expect(read('/hashprice', farm.replace('100 kW', '100 kW with 10% for cooling')).unit).not.toBe('4000 TH/s');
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
it('takes the letters and not the words about them as the text of a file', () => {
  const sum = '71c480df93d6ae2f1efad1447c66c9525e316218cf51fc8d9ed832f2daf18b73', abc = 'abcdefghijklmnopqrstuvwxyz';
  for (const q of [`A file contains exactly the lowercase ASCII alphabet ${abc} without a newline. The manifest gives SHA-256 ${sum}. Does the file match?`, `The reference file is containing exactly the lower-case letters ${abc} without a newline. Its SHA-256 is given as ${sum}. Does it match?`]) expect(read('/signed', q)).toMatchObject({ document: abc, checksum: sum });
  expect(read('/signed', 'Does the text English have MD5 900150983cd24fb0d6963f7d28e17f72?').document).toBe('English');
  expect(read('/signed', `Does the text ASCII "abc" match SHA-256 ${sum}?`).document).toBe('abc');
});
