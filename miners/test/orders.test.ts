import { describe, expect, it } from 'vitest';
import { fromQuestion, mechanics, offers, reserves, without } from '../src/orders';

describe('a route question that brings its own numbers', () => {
  it('compares a firm quote with a pool', () => {
    const a = offers('Which is better: an RFQ quote of $3,298.50 for the full size, or an AMM where the mid price is $3,310, the fee is 0.05% and price impact is 0.38%? Ignore gas.', 'ETH', 'USDC', 1500)!; expect(a).toMatch(/^The firm quote is better/); expect(a).toContain('3,295.7733');
    expect(offers('Take an RFQ quote of $3,290 or a pool with mid price $3,310, fee 0.05%, price impact 0.38%?', 'ETH', 'USDC', 1500)).toMatch(/^The pool is better/); expect(offers('What is the best route?', 'ETH', 'USDC', 1)).toBeNull();
  });
  it('reads basis points and small numbers, and leaves a sum that it cannot do', () => {
    const o = (x: string) => offers(`RFQ $1990 or a pool with mid $2000, ${x}?`, 'ETH', 'USDC', 1);
    expect(o('fee 0.3%, impact 50 bps')).toMatch(/^The firm quote.*1,984\.03/s); expect(o('fee 0.3%, impact .1%')).toMatch(/^The pool is better/); expect(o('fee 0.3%, impact 0.4% including fee')).toBeNull(); expect(offers('RFQ $1990 plus 1% fee. Pool mid $2000, fee 0.3%', 'ETH', 'USDC', 1)).toBeNull();
    expect(fromQuestion('RFQ $1990 or a pool with mid $2000, fee 0.3%?', 'ETH', 'USDC', '2 thousand')!.answer).toContain('for 2,000 ETH'); expect(reserves('Pool A: reserves 100 ETH / 200000 USDC, fee 0.3%. Pool B: reserves 100 ETH / 200000 USDC, fee 0.3%.', 'ETH', 'USDC', 1)).toMatch(/pay the same/);
  });
  it('works out constant-product pools', () => { const a = reserves('Venue A: reserves 1000 ETH / 3300000 USDC, fee 0.3%. Venue B: reserves 200 ETH / 662000 USDC, fee 0.05%.', 'ETH', 'USDC', 1)!; expect(a).toMatch(/^Venue B pays more: 3,291\.893761 USDC, 3291893760 in base units/); });
  it('explains only when it is asked', () => { expect(mechanics('Swap 10 ETH to USDC', 'ETH', '10')).toBe(''); expect(mechanics('How do ticks affect the price impact?', 'USDC', '500k')).toContain('square root of the price'); expect(mechanics('Aerodrome Slipstream (0.05% total) vs legacy v2 (0.65% total)', 'ETH', '10')).toContain('0.06 ETH'); });
  it('says where a token lives, and stays silent without a reason', () => { expect(without('Compare one venue against a two-venue split.', 'MATIC', 'OP', '200,200.20', 'ethereum')!.answer).toMatch(/^OP trades on Optimism/); expect(without('Swap it', 'USDC', 'ABCXYZ', '1', 'ethereum')).toBeNull(); expect(fromQuestion('Swap 1 ETH', 'ETH', 'USDC', '1')).toBeNull(); });
});
