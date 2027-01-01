import { expect, it } from 'vitest';
import { sums, verdictOn } from '../src/said.js';
import { fleets } from '../src/hashprice.js';
import { blocksIn } from '../src/services.js';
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

it('takes the letters of a file from the words around them', () => {
  const q = (h: string, w = 'the lowercase ASCII letters bar without spaces or a line ending') => `A fixture contains exactly ${w}. Is ${h} its SHA-256?`, h = 'fcde2b2edba56bf408601fb721fe9b5c338d10ee429ea04fae5511b68fbf8fb9';
  expect(sums(q(h))?.authentic).toBe(true); expect(sums(q(h.replace('f', '0')))?.authentic).toBe(false); expect(sums(q(h, 'the lowercase ASCII letters Bar without spaces'))).toBeNull(); expect(sums(q(h, 'the lowercase ASCII letters that we sent'))).toBeNull();
});

it('two fleets, two ends of a span, and a text in another encoding', () => {
  expect(fleets('We consider replacing twelve 90 TH/s machines with eight 160 TH/s machines.')?.map((x) => x.th)).toEqual([1080, 1280]);
  expect(fleets('Should we buy eight 160 TH/s miners to replace twelve 90 TH/s miners?')?.map((x) => x.th)).toEqual([1080, 1280]); expect(fleets('Can eight 160 TH/s miners replace twelve 90 TH/s miners?')?.map((x) => x.th)).toEqual([1080, 1280]); expect(fleets('Replace twenty two 100 TH/s miners with ten 150 TH/s miners.')).toBeNull();
  expect(fleets('What do twelve 90 TH/s machines earn?')).toBeNull();
  expect(blocksIn('Between blocks 18000000 and 18500000, how did the base fee per gas change?')).toEqual([18000000n, 18500000n]); expect(blocksIn('What was the average base fee between blocks 100 and 200, and did it change?')).toBeNull();
  expect(sums('Does a UTF-16LE file containing exactly the plain text abc without a BOM or newline match MD5 900150983cd24fb0d6963f7d28e17f72?')).toBeNull();
});

it('the coin of a fee is not the chain of the question', async () => {
  const { farOnly } = await import('../src/chains.js'), { filled } = await import('../src/filled.js');
  expect(farOnly('A service on Linea mainnet needs 78,000 gas. Would 0.0001 ETH cover it?')).toBe('Linea'); expect(farOnly('Compare gas on Linea and on Ethereum')).toBeNull();
  expect(filled('/yield', new URLSearchParams({ question: 'What does the Aave V3 reserve of Coinbase Wrapped BTC (cbBTC) on Ethereum pay?' })).get('asset')).toBe('cbBTC');
  expect(filled('/dns', new URLSearchParams({ question: 'Which nameservers does the root zone list for the country-code domain jp., and how many?' })).get('name')).toBe('jp.');
});

it('an amount is compared with the cost only in the coin of the chain', async () => {
  const { enough } = await import('../src/gasmore.js'), { filled } = await import('../src/filled.js');
  expect(enough('Will 0.01 ETH cover 21000 gas on Gnosis?', 'xDAI', 0.000021, false)).toBe(''); expect(enough('Will 0.000021 ETH cover 21000 gas on Scroll?', 'ETH', 0.000021, true)).toMatch(/^For the execution alone, yes: .*keep a reserve/);
  expect(enough('Do I have enough gas to send 1 ETH with only 0.00001 ETH left for fees on Linea?', 'ETH', 0.0001, true)).toBe('');
  expect(enough('Is 0.00001 ETH enough?', 'ETH', 0.000021, true)).toMatch(/^No, /); expect(enough('Would 1 xDAI cover it?', 'xDAI', 0.5, false)).toBe('Yes, 1 xDAI covers the gas now, about 2 times over. ');
  expect(filled('/balance', new URLSearchParams({ question: 'What is the USDC balance of vitalik.eth on Ethereum? Exclude Wrapped Ether (WETH).' })).get('token')).toBe('USDC');
});
it('checks the letters behind a comma', async () => {
  const q = { document: '', signature: '', signer: '', domain: '', timestamp: '', checksum: '', question: 'A station stores exactly two lowercase ASCII letters, ok, without spaces or a newline. The manual gives SHA-256 2689367b205c16ce32ed4200942b8b8b1e262dfc70d9bc9fbc77c49699a4f1df. Does it pass?' };
  expect((await signed(q)).status).toBe('unchanged'); expect((await signed({ ...q, question: q.question.replace('two', 'three') })).status).not.toBe('unchanged');
});
it('does not hash another encoding as UTF-8', async () => {
  const q = { document: '', signature: '', signer: '', domain: '', timestamp: '', checksum: '', question: 'Does this SHA-256 match a UTF-16LE file containing exactly three letters, abc, with no BOM or newline? ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad' };
  expect((await signed(q)).status).not.toBe('unchanged');
});
