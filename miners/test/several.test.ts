import { expect, it } from 'vitest';
import { total } from '../src/index';
import { all, atLeast, batch, several } from '../src/several';

it('asks for every token and every name', () => {
  const l = several('/supply', 'Compare the total supply of USDT on Ethereum with that of USDC on Ethereum, and by how much.')!; expect(l.map((x) => x.params)).toEqual([{ token: 'USDT', chain: 'Ethereum' }, { token: 'USDC', chain: 'Ethereum' }]); expect(all(l, [{ total_supply: 80, answer: 'x' }, { total_supply: 46, answer: 'y' }], '/supply').answer).toMatch(/^Largest first: USDT 80, USDC 46\. USDT is larger by 34 tokens/);
  expect(several('/dns', 'Which of example.com, iana.org and ietf.org have an AAAA record?')).toHaveLength(3); expect(several('/dns', 'Does example.com have an MX record?')).toBeNull(); expect(several('/supply', 'Compare USDC on Base with USDT on Ethereum.')).toBeNull();
});
it('multiplies a batch and reads a floor', () => {
  const a = batch('We will send 1,000 transactions of 21,000 gas each on Polygon. Is it under 10 dollars?', { chain: 'polygon', gas_units: 21000, transaction_cost_native: '0.00588', transaction_cost_usd: 0.000326, answer: 'x' }); expect(a).toMatchObject({ batch_count: 1000, batch_cost_native: 5.88, batch_cost_usd: 0.326 }); expect(a.answer).toMatch(/^Yes, it is under \$10\. 1,000 of them cost about 5\.88 POL/);
  expect(atLeast('Did it pay at least 20 USDC?', '20')).toBe(true); expect(atLeast('Did it pay 20 USDC?', '20')).toBe(false);
});
it('does not read a limit in ether as dollars', () => {
  expect(batch('Will 100 transactions of 21,000 gas each on Ethereum cost under 0.1 ETH?', { chain: 'ethereum', gas_units: 21000, transaction_cost_native: '0.00021', transaction_cost_usd: 0.42, answer: 'x' }).answer).toMatch(/^100 of them cost about 0\.021 ETH/);
});
it('adds balances exactly', () => { expect(total(['3.167753484211250815', '5.994036275400875978'])).toBe('9.161789759612126793'); expect(total(['0', '0.112036', '0.009929'])).toBe('0.121965'); expect(total(['1', '2'])).toBe('3'); expect(total(['1', 'x'])).toBeNull(); });
