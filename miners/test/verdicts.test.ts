import { describe, expect, it } from 'vitest';
import { first, helped, limitIn, verdictOn } from '../src/said';
describe('what the question settles', () => {
  it('works out an assumed hashprice and leaves power costs alone', () => {
    const q = 'Assume BTC is 90,000 dollars and difficulty is 100 trillion. Counting only the 3.125 BTC subsidy, what does 1 PH/s earn per day, and is it over 50 dollars?', a = first('/hashprice', q)!;
    expect(a.income_usd_per_day as number).toBeCloseTo(56.58, 1); expect(a.meets_limit).toBe(true); expect(first('/hashprice', q.replace('per day', 'per day after electricity at 5 cents'))).toBeNull(); expect(first('/hashprice', 'What does 1 PH/s earn per day?')).toBeNull();
  });
  it('takes the subsidy that is given, and no sum for a week', () => { const q = 'Assume BTC is $90,000 and difficulty is 100 trillion. With a block subsidy of 1.5625 BTC, does 1 PH/s earn over 50 dollars per day?'; expect(first('/hashprice', q)!.income_usd_per_day as number).toBeCloseTo(28.29, 1); expect(first('/hashprice', 'Assume BTC is $90,000 and difficulty is 100 trillion. Does 1 PH/s earn over 300 dollars a week?')).toBeNull(); });
  it('tests two checksums of one text', () => {
    const s = 'b94d27b9934d3e08a52e52d7da7dabfac484efe37a5380ee9088f7ace2efcde9', m = '5eb63bbbe01eeed093cb22bb8f5acdc3', q = `Is ${s} the SHA-256 of "hello world", and is ${m} its MD5?`;
    expect(first('/signed', q)!.genuine).toBe(true); expect(first('/signed', q.replace('5eb6', '6eb6'))!.answer).toMatch(/^Not all/); expect(first('/signed', `Is ${s} the SHA-256 of "hello world"?`)).toBeNull();
  });
  it('gives no gas price of the future', () => { expect(first('/gas', 'What will the Ethereum gas price be next Friday?')!.status).toBe('cannot_know'); expect(first('/gas', 'What is the gas price on Ethereum now?')).toBeNull(); });
  it('names what is wrong with a value', () => { expect(helped('/tx', 'The hash is 0x1234abcd.')).toMatch(/8 characters/); expect(helped('/at-block', 'balance on 31 June 2024')).toMatch(/30 days/); expect(helped('/supply', 'How many MOON tokens are there?')).toMatch(/only a symbol/); });
  it('reads one limit, and no other number', () => { expect(limitIn('is it more than 100?', 'ETH')).toMatchObject({ n: 100 }); expect(limitIn('over 3 million ETH?', 'ETH')).toMatchObject({ n: 3e6 }); expect(limitIn('more than 100 transactions', 'ETH')).toBeNull(); });
  it('puts the verdict in front', () => {
    expect(verdictOn('/balance', 'How much ETH, and is it more than 100?', { balance: 5.9, token_symbol: 'ETH', answer: 'x holds 5.9 ETH.' })!.answer).toMatch(/^No, it is not more than 100 ETH/);
    expect(verdictOn('/balance', 'How much ETH is at 0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96046?', { balance: 0, token_symbol: 'ETH', answer: 'holds 0 ETH.' })!.address_checksum_ok).toBe(false);
    expect(verdictOn('/balance', 'How much ETH is at 0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045?', { balance: 5, token_symbol: 'ETH', answer: 'holds 5 ETH.' })).toBeNull();
    expect(verdictOn('/verify', 'Did it send 1,000 USDT? If not, by how much does it differ?', { status: 'mismatch', mismatches: ['amount is 920, not 1000'], answer: 'Not verified.' })).toMatchObject({ amount_difference: -80 });
  });
});
