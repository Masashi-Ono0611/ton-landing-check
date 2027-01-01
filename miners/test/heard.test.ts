import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { compared, moreOn } from '../src/index';
import { filled } from '../src/filled';
import { helped, sums, unfinished, verdictOn } from '../src/said';
import { weighed } from '../src/authentic';
import { credentials } from '../src/validator';

const q = (path: string, question: string) => filled(path, new URLSearchParams({ question }));
describe('chain questions of the thirty-second probe', () => {
  it('asks the right chain, record and amount', () => {
    expect(q('/at-block', 'How much ETH did the Arbitrum delayed inbox 0x4Dbd4fc535Ac27206064B68FfCf827b0A60BAB3f hold at Ethereum block 16,000,000?').get('chain')).toBe('ethereum');
    expect(q('/at-block', 'How much ETH did 0x4Dbd4fc535Ac27206064B68FfCf827b0A60BAB3f hold on Arbitrum at block 16,000,000?').get('chain')).toBe('arbitrum');
    expect(q('/dns', 'Does gmail.com publish a DMARC record?').get('record_type')).toBe('DMARC');
    expect(q('/dns', 'How many nameservers does wikipedia.org have?').get('record_type')).toBe('NS');
    expect(q('/gas', 'What do 10,000 units cost on TON?').get('block')).toBe('10,000 gas');
  });
  it('works out a hash of a short text without quotation marks', () => {
    const h = (s: string) => createHash('sha256').update(s).digest('hex');
    expect(sums(`Is ${h('{}')} the SHA-256 hash of the two ASCII characters {}?`)?.genuine).toBe(true);
    expect(sums(`Is ${h('')} the SHA-256 of the empty string?`)?.genuine).toBe(true);
    expect(sums(`Is ${h('x')} the SHA-256 of the empty string?`)?.genuine).toBe(false);
  });
  it('says what was asked first', () => {
    expect(verdictOn('/dns', 'Does gmail.com publish a DMARC record?', { answer: 'x', records: [{ type: 'TXT', value: 'v=DMARC1; p=none; sp=quarantine' }] })?.dmarc_policy).toBe('none');
    expect(verdictOn('/dns', 'Does example.com have a DMARC policy of p=reject?', { answer: 'x', records: [{ type: 'TXT', value: 'v=DMARC1; p=none' }] })?.answer).toMatch(/^No, not p=reject/);
    expect(verdictOn('/dns', 'Does example.org have DMARC set to reject for subdomains?', { answer: 'x', records: [{ type: 'TXT', value: 'v=DMARC1; p=none; sp=reject' }] })?.answer).toMatch(/^Yes, for subdomains/);
    expect(moreOn('Is there more USDC on Base or on Arbitrum?', { answer: 'x', chains: [{ chain: 'arbitrum', total_supply: 2 }, { chain: 'base', total_supply: 5 }] }).answer).toMatch(/^More on base/);
    expect(compared('Is the Aave V3 USDC supply rate higher on Base or on Ethereum?', 'USDC')?.map((x) => x.chain).sort()).toEqual(['base', 'ethereum']);
    expect(helped('/tx', 'Did transaction 0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045 go through?')).toContain('is an address');
    expect(credentials(`0x01${'0'.repeat(22)}${'a'.repeat(40)}`)).toContain('type 0x01');
    expect(credentials('nonsense')).toBe('');
  });
});

describe('a file of one character', () => {
  it('hashes the character that the text names', () => {
    const zero = '5feceb66ffc86f38d952786c6d696c79c2dbc239dd4e91b46729d73a27fb57e9';
    expect(sums(`The file contains exactly one ASCII character, 0, with no line terminator. The manifest gives SHA-256 ${zero}. Is it the same?`)).toMatchObject({ status: 'unchanged' });
    expect(sums(`One character a day is lost. SHA-256 ${zero}?`)).toBeNull();
  });
  it('takes the word that has the number of bytes of the file', () => {
    const q = (n: string) => `A tool writes a ${n}-byte file containing lowercase ASCII test with no line ending. The recorded SHA-256 is 9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08. Does it pass?`;
    expect(sums(q('four'))).toMatchObject({ status: 'unchanged' }); expect(sums(q('five'))).toBeNull();
  });
});

describe('a bridge message that waits', () => {
  const q = 'Can our monitor mark a LayerZero v2 message from BNB Chain to Arbitrum as received? The source receipt contains PacketSent with nonce 308. Arbitrum shows a matching PacketVerified event, but the destination application has not yet executed the message.';
  it('is not received', () => { expect(unfinished(q)).toMatchObject({ arrived: false }); expect(String(unfinished(q)!.answer)).toMatch(/^No, not yet/); });
  it('stays open when the text says more', () => {
    expect(unfinished(`${q} It was later executed in block 9.`)).toBeNull(); expect(unfinished(`${q} 0x${'a'.repeat(64)}`)).toBeNull();
    expect(unfinished('The bridge transfer was not delivered yesterday. It was delivered this morning. Has it arrived?')).toBeNull();
    expect(unfinished('Is the bridge message complete if the destination has not executed it?')).toBeNull(); expect(unfinished('Has the bridge transfer arrived, or has it not been minted?')).toBeNull();
  });
});
it('shows the sum behind a check digit', () => { expect(weighed('3017620422003')).toBe(57); expect(weighed('4006381333931') + 1).toBe(90); });
