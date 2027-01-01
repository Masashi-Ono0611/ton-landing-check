import { expect, it } from 'vitest';
import { filled, native } from '../src/filled.js';
import { verdictOn } from '../src/said.js';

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
