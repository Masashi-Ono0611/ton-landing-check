import { expect, it } from 'vitest';
import { noSwap, stated } from '../src/limit';
import { pair } from '../src/pairs';

const got = (path: string, s: string) => pair(path, s)?.map((h) => h.value);
it('takes two things of one question apart', () => {
  expect(got('/dns', 'Do example.com and example.net have the same A records?')).toEqual(['example.com', 'example.net']);
  expect(got('/supply', 'Which has the larger supply on Ethereum, USDC or USDT?')).toEqual(['USDC', 'USDT']);
  expect(got('/validator', 'Are Ethereum validators 1 and 2 both still active?')).toEqual(['1', '2']);
  expect(got('/hashprice', 'Compare the block subsidy at Bitcoin blocks 209,999 and 210,000.')).toEqual(['209999', '210000']);
  for (const [p, s] of [['/dns', 'What is the A record of example.com?'], ['/validator', 'Is validator 12 active?'], ['/supply', 'What is the supply of USDC?']] as const) expect(pair(p, s)).toBeNull();
});
it('says yes or no to a stated figure', () => {
  const a = { answer: 'x', total_supply: 1e9 };
  expect(stated('Is it right that the total supply of the UNI token is 21 million?', 'total_supply', 'total supply', a).answer).toMatch(/^No: the total supply is not 21,000,000 but 1,000,000,000/);
  expect(stated('Is the total supply of UNI 1 billion?', 'total_supply', 'total supply', a).answer).toBe('x');
  expect(stated('Is it true that the total supply is 1 billion?', 'total_supply', 'total supply', a).answer).toMatch(/^Yes/);
  expect(stated('Is it true that the total supply of UNI is exactly 999 million?', 'total_supply', 'total supply', a).answer).toMatch(/^No/);
});
it('sees that a plain transfer holds no swap', () => {
  const a = { tx_status: 'succeeded', amount: '1', token: 'POL', answer: 'It took (gas used 21000 at 5 gwei). Nonce 0, position 0 in the block, 0 events logged.' };
  expect(noSwap('Which token was swapped?', a).answer).toMatch(/^No token was swapped.* 1 POL/); expect(noSwap('Did it succeed?', a).answer).toBe(a.answer);
});
