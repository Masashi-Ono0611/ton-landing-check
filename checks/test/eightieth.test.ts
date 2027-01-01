import { expect, test } from 'vitest';
import { pay } from '../src/credit.ts';
import { dueReading, savedQuote } from '../src/stated-facts.ts';

test('a raise in the middle of the year', () => { expect(pay("My US employer pays me $3,200 gross monthly. I receive a guaranteed raise of $400 per month starting in July. With monthly debt payments of $1,020 throughout the year, what debt-to-income ratio results from averaging the entire year’s earnings?", 'gross')).toBeNull(); expect(pay('I earn $5,000 gross monthly.', 'gross')).toBe(5000); });
test('a caption, and a value without its number', () => { expect(savedQuote("A financial journalist has a Chainlink reference of $76.30 for Citigroup shares (C), timestamped 20:53 UTC on 31 December 2026. At 16:28 UTC on 1 January 2027, what caption would accurately describe this figure?")).toMatchObject({ age_hours: 19.58 }); expect(dueReading("A digital asset price indicator expects fresh Toncoin ecosystem-independent Binance competitor exchange token Bitget Token (BGB) quotations every five minutes. At 14:18 UTC on 1 January 2027, its newest USD observation dates from 13:41 UTC. What should the indicator communicate?")).toMatchObject({ fresh: false, age_minutes: 37 }); });
test('more than two times, and net pay', () => {
  for (const x of ['A BTC price feed updates every five minutes. At 14:18 UTC on 1 January 2027, the previous reading is from 13:41 UTC and the latest reading is from 14:17 UTC. What should we display?', 'Prices update every ten minutes. At 14:03 UTC on 1 January 2027, the previous price was $100 at 13:37 UTC and the latest quote is from 13:57 UTC. What should the dashboard indicate?']) expect(dueReading(x), x).toBeNull();
});
