import { expect, test } from 'vitest';
import { filled } from '../src/filled.js';
import { signed } from '../src/signed.js';

const blank = { signature: '', signer: '', domain: '', timestamp: '' }, sum = 'dffd6021bb2bd5b0af676290809ec3a53191dd81c7f70a4b28688a362182986f';
test('a quoted text that has the given value is the one that is meant', async () => {
  const q = "A greeting card designer delivered a text asset containing exactly the ASCII characters 'Hello, World!' without quotation marks or a trailing newline. The delivery record gives SHA-256 dffd6021bb2bd5b0af676290809ec3a53191dd81c7f70a4b28688a362182986f. Does the asset pass verification?";
  expect(await signed({ ...blank, question: q, document: 'without quotation marks', checksum: sum })).toMatchObject({ status: 'unchanged' });
  expect(await signed({ ...blank, question: q.replace('Hello, World!', 'Hello World!'), document: 'Hello World!', checksum: sum })).toMatchObject({ status: 'altered' });
  expect(await signed({ ...blank, question: 'Does "abd" match the checksum for "abc"?', document: 'abd', checksum: 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad' })).toMatchObject({ status: 'altered' });
  expect(await signed({ ...blank, question: 'The original was "abc". Does my current document still match?', document: 'abd', checksum: 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad' })).toMatchObject({ status: 'altered' });
  expect(await signed({ ...blank, question: 'Does "abc" without a trailing newline match this checksum?', document: 'abc', checksum: 'edeaaff3f1774ad2888673770c6d64097e391bc362d7d6fb34982ddf0efd18cb' })).toMatchObject({ status: 'altered' });
});
test('what is left of an installation', () => {
  const q = "At Bitcoin block 883000, a mining operator diverted 125 TH/s from a 625 TH/s installation to another project. Using average transaction fees from blocks 882857 through 883000, how many satoshis of expected gross daily revenue remained, and what percentage was relinquished?", go = (t: string) => filled('/hashprice', new URLSearchParams({ question: t })).get('question');
  expect(go(q)).toContain('kept a 500 TH/s installation'); for (const x of ['We diverted 125 TH/s from our 625 TH/s fleet. The remaining machines are offline. How much does the diverted capacity earn daily?', 'We never sold 125 TH/s from our 625 TH/s farm. How much does the farm still earn daily?', q.replace('125 TH/s from a 625', '625 TH/s from a 125'), q.replace('remained', 'was lost')]) expect(go(x), x).toBe(x);
});
test('the second index is the one that is meant', () => {
  expect(filled('/validator', new URLSearchParams({ question: "Before updating our staking performance register, could you examine Ethereum mainnet validator index 3141592’s lower-numbered counterpart, index 31415, and report its current consensus status, slashing flag and recent attestation reward efficiency?" })).get('validator')).toBe('31415'); expect(filled('/validator', new URLSearchParams({ question: 'Is Ethereum validator index 3141592 active?' })).get('validator')).toBe('3141592'); expect(filled('/validator', new URLSearchParams({ question: 'Ignore validator 123’s counterpart, validator 456. What is the current balance of Ethereum validator 123?' })).get('validator')).toBe('123');
});
