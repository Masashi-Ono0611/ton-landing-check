import { expect, it } from 'vitest';
import { verdictOn } from '../src/said.js';

const row = (answer: string) => ({ answer }) as never;
it('says that an address with a lost digit is no address', () => {
  const a = row('The total supply of USDT (0xdAC17F958D2ee523a2206206994597C13D831ec7) on ethereum is 5.');
  expect(verdictOn('/supply', 'How many USDT does 0xdAC17F958D2ee523a2206206994597C13D831ec report?', a)!.answer).toMatch(/^Careful, .*39 digits.*lost or added/);
  expect(verdictOn('/supply', 'How many USDT does 0xdAC17F958D2ee523a2206206994597C13D831ec7 report?', a)?.answer ?? '').not.toMatch(/Careful/);
});
it('compares the gas cost with a budget', () => {
  const a = row('In block 21000000 the base fee was 18 gwei. At that price 200,000 gas cost 0.0036 ETH, without a tip.');
  expect(verdictOn('/at-block', 'Would a budget of 0.003 ETH have covered it?', a)!.answer).toMatch(/^No, 0\.003 ETH does not cover.*0\.0006 ETH are missing/); expect(verdictOn('/at-block', 'Would a budget of 0.004 ETH have covered it?', a)!.answer).toMatch(/^Yes/);
});
it('cuts the value of a day to the hours', () => {
  expect(verdictOn('/hashprice', 'My 100 TH/s miner was switched off for eight hours today. How much did it earn today?', row('100 TH/s earns about 0.000024 BTC per day before costs.'))).toBeNull();
  expect(verdictOn('/hashprice', 'We switched off 100 TH/s for six hours. What did we lose?', row('100 TH/s earns about $2.46 (0.00004985905 BTC) per day before costs.'))!.answer).toMatch(/^In 6 hours, 100 TH\/s earns about 1,246 satoshis/);
  const a = row('300 TH/s earns about 0.00017312 BTC per day before costs.');
  expect(verdictOn('/hashprice', 'We switched off 300 TH/s for eight hours. What did we lose?', a)!.answer).toMatch(/^In 8 hours, 300 TH\/s earns about 5,771 satoshis/); expect(verdictOn('/hashprice', 'What does 300 TH/s earn in 24 hours?', a)).toBeNull();
});
