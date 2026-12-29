import { describe, expect, it } from 'vitest';
import { type Feed } from '../src/price.ts';
import { session, shares, stock, traded } from '../src/stock.ts';

const NOW = Date.parse('2026-12-29T15:30:00Z'), at = NOW / 1000;
/** Each chain has its own price and age. */
const read = (x: Record<string, [number, number]>) => async (f: Feed) => { const v = x[f.chain]; if (!v) throw new Error('down'); return { value: v[0], at: at - v[1] }; };

describe('/stock', () => {
  it('takes the price that was written last, and says how far the chains differ', async () => {
    const a = await stock({ ticker: 'Apple (AAPL)' }, read({ 'BNB Chain': [344, 3600], Arbitrum: [345.004, 60] }), NOW);
    expect(a).toMatchObject({ ticker: 'AAPL', status: 'ok', price_usd: 345, age_seconds: 60, spread_percent: 0.29, basis: 'share' });
    expect(await stock({ ticker: 'AAPL' }, read({ Arbitrum: [345, 60] }), NOW)).toMatchObject({ price_usd: 345, spread_percent: null, feeds_read: 1 });
    await expect(stock({ ticker: 'AAPL' }, read({}), NOW)).rejects.toThrow('no feed');
  });
  it('says when it is the price of a token', async () => { const a = await stock({ ticker: 'AMD' }, read({ Base: [482, 60] }), NOW); expect(a.basis).toBe('token_for_the_share'); expect(a.answer).toContain('token on Base'); for (const q of ['Apple Inc, USA', 'AAPL/USD', 'Apple, Inc. (NASDAQ: AAPL) in USD', 'APPLE and AAPL', 'Price of AAPL, I need it now']) expect((await stock({ ticker: q }, read({ Arbitrum: [345, 60] }), NOW)).price_usd, q).toBe(345); });
  it('gives no price for another share, two shares, a past day or an old feed', async () => {
    const r = read({ 'BNB Chain': [300, 60] });
    for (const q of ['GOOG', 'Alphabet (GOOG)', 'BRK.B', 'Nvidia and AMD', 'NVDA yesterday', 'Apple Hospitality (NYSE: APLE)', '$TSLAX', 'AAPL and $goog', 'AAPL and GOOG', 'GOOG, AAPL', 'AAPL last Tuesday', 'AAPL and F', 'AAPL AND IBM', 'AAPL and $USA']) expect(await stock({ ticker: q }, r, NOW), q).toMatchObject({ status: 'not_covered', price_usd: null });
    expect(await stock({ ticker: 'AAPL' }, read({ 'BNB Chain': [300, 4 * 86_400] }), NOW)).toMatchObject({ status: 'stale', price_usd: null, last_price_usd: 300 });
  });
  it('reads tickers, names and questions, and takes no word for a ticker', () => {
    expect(shares('$nflx')).toEqual(['NFLX']); expect(shares('now')).toEqual(['NOW']); expect(shares('NASDAQ: MSFT')).toEqual(['MSFT']); expect(shares('What is the current share price of Tesla?')).toEqual(['TSLA']);
    expect(shares('What is Apple worth now, and in which coin?')).toEqual(['AAPL']); expect(shares('AAPL.US')).toEqual(['AAPL']); expect(shares('a pineapple')).toEqual([]);
  });
  it('counts the hours of trading since the price, not the hours of the clock', () => {
    const h = (a: string, b: string) => traded(Date.parse(a), Date.parse(b));
    expect(h('2026-12-28T20:55:00Z', '2026-12-29T20:46:00Z')).toBeCloseTo(6.35, 5); expect(h('2026-12-29T14:30:00Z', '2026-12-30T15:10:00Z')).toBeCloseTo(7 + 1 / 6, 5); expect(h('2027-07-02T19:00:00Z', '2027-07-06T14:00:00Z')).toBeCloseTo(1.5, 5); expect(h('2026-12-24T17:55:00Z', '2026-12-28T15:00:00Z')).toBeLessThan(1); expect(h('2026-12-23T20:00:00Z', '2026-12-29T20:00:00Z')).toBeGreaterThan(7);
    for (const q of ['Apple Inc, USA', 'AAPL/USD', 'Apple, Inc. (NASDAQ: AAPL) in USD']) expect(shares(q)).toEqual(['AAPL']);
  });
  it('knows when the exchange is open', async () => {
    const open = (t: string) => session(Date.parse(t)).open;
    expect(open('2026-12-29T14:29:00Z')).toBe(false); expect(open('2026-12-29T14:30:00Z')).toBe(true); expect(open('2026-12-29T21:00:00Z')).toBe(false); expect(open('2026-12-26T16:00:00Z')).toBe(false); expect(open('2027-01-01T16:00:00Z')).toBe(false); expect(open('2027-07-06T13:30:00Z')).toBe(true);
    const sunday = Date.parse('2027-01-03T16:00:00Z'); expect(await stock({ ticker: 'JPM' }, async () => ({ value: 310, at: sunday / 1000 - 3 * 86_400 }), sunday)).toMatchObject({ status: 'market_closed', price_usd: 310 });
  });
});
