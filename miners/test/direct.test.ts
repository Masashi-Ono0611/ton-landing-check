import { describe, expect, it } from 'vitest';
import { direct, overLine } from '../src/farm';

describe('the direct answer', () => {
  it('sets a balance against one limit in the same coin', () => {
    const a = { balance: 5.99, token_symbol: 'ETH', answer: 'It holds 5.99 ETH.' };
    expect(direct('/balance', 'Does it hold more than 10 ETH?', a).answer).toMatch(/^No/); expect(direct('/balance', 'Does it hold at least 5 ETH?', a).answer).toMatch(/^Yes/); expect(direct('/balance', 'Does it hold more than 10 USDC?', a)).toEqual(a);
  });
  it('turns around a question about a failure', () => {
    const a = { status: 'landed', answer: 'Transaction 0x1 on ethereum succeeded and is confirmed. It is in block 1.' };
    expect(direct('/tx', 'Did 0x1 fail?', a).answer).toMatch(/^No, it did not fail/); expect(direct('/tx', 'Did 0x1 fail or succeed?', a)).toEqual(a);
  });
  it('says if names are signed', () => { expect(direct('/dns', 'Does x.com have DNSSEC?', { dnssec: false, answer: 'x.com has these DNS records.' }).answer).toMatch(/^No/); });
  it('sets the hashprice against a limit in dollars', () => {
    const a = { hashprice_usd_per_ph_day: 24.77, answer: '1 PH/s of Bitcoin mining earns about $24.77.' };
    expect(overLine('How many US dollars a day does 1 PH/s earn, and is it above 40?', a).answer).toMatch(/^No, it is not above \$40/); expect(overLine('How many US dollars does 1 PH/s earn after a cost of 40?', a)).toEqual(a);
  });
});
