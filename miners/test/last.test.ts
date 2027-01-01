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
it('finds the letters that a checksum belongs to', async () => {
  const ask = (n: string, w: string) => signed({ document: '', question: `The label consists of precisely ${n} uppercase ASCII letters ${w} with no newline. SHA-256 b5d4045c3f466fa91fe2cc6abe79232a1a57cdf104f7a26e716e0a1e2789df78.`, checksum: 'b5d4045c3f466fa91fe2cc6abe79232a1a57cdf104f7a26e716e0a1e2789df78', signature: '', signer: '', domain: '', timestamp: '' });
  expect((await ask('three', 'ABC')).status).toBe('unchanged'); expect((await ask('three', 'ABD')).status).toBe('altered'); expect((await ask('four', 'ABC')).status).toBe('undetermined');
});
it('counts what a budget pays for, and takes off a commission', () => {
  const g = { answer: 'The current gas price on polygon is 280 gwei. A transaction that uses 125,000 gas costs about 0.035 POL now.' } as never, h = { answer: '250 TH/s earns about 0.00076008 BTC per day before costs.' } as never;
  expect(verdictOn('/gas', 'How many registrations of 125,000 gas each could we fund with 2 POL?', g)!.answer).toMatch(/^57 complete transactions/);
  expect(verdictOn('/hashprice', 'A pool charged a 2% commission. What daily revenue remains for 250 TH/s?', h)!.answer).toMatch(/^After the 2% commission 0\.00074488 BTC a day remain/);
});
