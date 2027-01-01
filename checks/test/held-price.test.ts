import { expect, it } from 'vitest';
import { stale } from '../src/stale.ts';
import { savedQuote } from '../src/stated-facts.ts';

it('judges the price that the question holds by its age', () => {
  expect(stale('Our Polygon price panel receives a POL/USD update every ten minutes. At 12:00 UTC on 1 January 2027, the newest available reading is $0.32 from 10:30 UTC that morning. What should the panel show now?')).toMatchObject({ status: 'old_value', age_minutes: 90 });
  const a = stale('Our market ticker receives Cosmos Hub ATOM/USD updates every ten minutes. At 18:00 UTC on 1 January 2027, the newest reading is $5.42 from 17:56 UTC. Is that observation suitable for display, and how should we describe it?')!; expect(a).toMatchObject({ status: 'inside_interval', age_minutes: 4 }); expect(a.answer).toContain('$5.42');
  expect(stale('Our digital asset monitor expects a fresh market observation every five minutes. At 11:00 UTC on 1 January 2027, its newest Bitcoin price is $94,200 from 10:58 UTC. Is this reading still usable?')).toMatchObject({ status: 'inside_interval' });
  expect(stale('Our cached BTC quote is from 12:40 UTC. It is now 12:45 UTC. Updates arrive every ten minutes. Our alert threshold is $100,000. Can we display the quote?')!.answer).not.toContain('$100,000');
  for (const x of ['What is the latest Bitcoin price?', 'Is the newest price of $94,200 from Binance right at 10:58 UTC?']) expect(stale(x), x).toBeNull();
});
it('labels a stored share price', () => {
  expect(savedQuote('Our market display retained a Chainlink reading of $210.60 for American Express (AXP) from 14:20 New York time on 31 December 2026. At 09:50 New York time on 1 January 2027, what freshness and trading labels belong beside it?')).toMatchObject({ age_hours: 19.5, market_open: false });
  expect(savedQuote('What was the price of AXP at 14:20 New York time on 31 December 2026 and at 09:50 New York time on 1 January 2027?')).toBeNull();
});
