import { expect, it } from 'vitest';
import { filled, native } from '../src/filled.js';
import { signed } from '../src/signed.js';
import { first, verdictOn } from '../src/said.js';

it('what fewer gas units save', () => {
  const a = { answer: 'The current gas price on ethereum is 0.05 gwei. The latest block is 1. A plain ETH transfer (21,000 gas) costs about 0.000001 ETH at this price.' };
  const q = 'A registry reduced the gas required to retire a certificate from 145,000 to 92,000 units. How much ETH would this save per certificate and across 50 retirements?', r = verdictOn('/gas', q, a)!;
  expect(r.gas_saved).toBe(53000); expect(r.saving_native).toBeCloseTo(0.00000265, 12); expect(r.saving_native_total).toBeCloseTo(0.0001325, 12); expect(r.answer).toMatch(/^The saving is 53,000 gas, about 0\.00000265 ETH each time .*0\.0001325 ETH for 50/);
  expect(verdictOn('/gas', q.replace('145,000 to 92,000', '92,000 to 145,000'), a)?.gas_saved).toBeUndefined();
});
it('each part of a split of the rewards', () => {
  const a = { answer: '600 TH/s earns about 0.00103634 BTC per day before costs.' }, q = "A miner allocated 60% of each day's rewards to a fund and kept the remaining 40%. How many satoshis per day went into each allocation?";
  expect(verdictOn('/hashprice', q, a)?.satoshis_per_day).toEqual([62180, 41454]); expect(verdictOn('/hashprice', q.replace('40%', '30%'), a)?.satoshis_per_day).toBeUndefined();
});
it('the ENS registrar holds ether on Ethereum', () => {
  const p = filled('/balance', new URLSearchParams({ question: 'Our directory includes the Ethereum mainnet ENS Base Registrar contract at 0x57f1887a8BF19b14fC0dF6Fd9B2acc9Af147eA85. What native ETH balance does it hold?' }));
  expect(p.get('chain')).toBe('ethereum'); expect(p.get('token')).toBeNull();
});
it('a token that is asked for stays', () => {
  expect(native('What is my USDC balance, excluding native ETH?', 'USDC')).toBe(false); expect(native('How much ENS and native ETH does it hold?', 'ENS')).toBe(false); expect(native('What native ETH balance does the ENS Base Registrar contract hold?', 'ENS')).toBe(true); expect(native('What is the ETH balance?', 'ETH')).toBe(false);
});
it('a fleet with a share of the time', () => {
  const a = { answer: '125 TH/s earns about 0.00007011666 BTC per day before costs.' }, q = 'A facility ran 40 identical machines rated at 125 TH/s each. Assuming 96% operating availability, what gross BTC output would it expect over 30 days?', r = verdictOn('/hashprice', q, a)!;
  expect(r.fleet_btc).toBeCloseTo(0.080774, 5); expect(verdictOn('/hashprice', q.replace('96% operating availability', 'a 2% pool fee'), a)?.fleet_btc).toBeUndefined(); expect(verdictOn('/hashprice', q.replace('125 TH/s each', '100 TH/s each'), a)?.fleet_btc).toBeUndefined(); expect(verdictOn('/hashprice', q.replace('Assuming', 'Half are offline. Assuming'), a)?.fleet_btc).toBeUndefined();
});
it('an empty file has one checksum', async () => {
  const sum = 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855', f = (document: string, question: string) => signed({ question, document, checksum: sum, signature: '', signer: '' } as never);
  expect((await f('zero', `The export is a file containing zero bytes. The list says SHA-256 ${sum}. Does it match?`)).status).toBe('unchanged');
  expect((await f('hello', `Does this match the SHA-256 of an empty file, ${sum}?`)).status).toBe('altered');
  expect((await f('0 bytes', `Does this file match its SHA-256, ${sum}?`)).status).toBe('unchanged'); expect((await f('empty', `Does the literal word 'empty' have the same SHA-256 as an empty file, ${sum}?`)).status).toBe('altered'); expect((await f('0', `Does this match the checksum of an empty file, ${sum}?`)).status).toBe('altered');
});
it('the fee of a transaction from its gas and price', () => {
  const q = 'My Ethereum wallet registered a validator by sending 32 ETH to the staking deposit contract. The transaction used 70,000 gas at an effective price of 15 gwei. How should I separate the deposit from the transaction fee?', r = first('/tx', q)!;
  expect(r.fee_eth).toBe(0.00105); expect(r.total_eth).toBe(32.00105); expect(r.answer).toMatch(/^The fee is 0\.00105 ETH: 70,000 gas x 15 gwei = 1,050,000 gwei\. The 32 ETH are the deposit/);
  expect(first('/tx', q.replace('32 ETH', '32 ETH and 1 ETH'))).toBeNull(); expect(first('/tx', `${q} 0x${'ab'.repeat(32)}`)).toBeNull();
  const held = first('/tx', 'My wallet holds 10 ETH. I used 21,000 gas at 20 gwei. What was the fee?')!; expect(held.fee_eth).toBe(0.00042); expect(held.total_eth).toBeUndefined(); expect(first('/tx', 'I used 21,000 gas with a priority fee of 2 gwei. What was my total transaction fee?')).toBeNull();
});
