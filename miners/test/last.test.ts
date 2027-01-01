import { expect, it } from 'vitest';
import { verdictOn } from '../src/said.js';
import { signed } from '../src/signed.js';

it('checks the sum of one byte that the words describe', async () => {
  const ask = (hex: string) => signed({ document: 'hexadecimal 00', question: 'A file containing exactly one zero-valued byte, hexadecimal 00.', checksum: hex, signature: '', signer: '', domain: '', timestamp: '' });
  expect((await ask('6e340b9cffb37a989ca544e6bb780a2c78901d3fb33738768511a30617afa01d')).answer).toMatch(/^Yes, it matches/); expect((await ask('e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855')).answer).toMatch(/^No: the SHA256 of one byte/);
});
it('counts the days to earn an amount', () => {
  const a = { answer: '120 TH/s earns about 0.00029642 BTC per day before costs.' } as never;
  expect(verdictOn('/hashprice', 'How many days to earn 0.01 BTC running my miner 12 hours per day?', a)?.answer ?? '').not.toMatch(/^About/);
  expect(verdictOn('/hashprice', 'How many operating days does a 120 TH/s machine need to earn 0.01 BTC?', a)!.answer).toMatch(/^About 33\.74 days/);
});
