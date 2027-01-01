import { expect, test } from 'vitest';
import { returnTerms } from '../src/terms.ts';

test('a waiver that hangs on a number is not half read', () => { expect(String(returnTerms("Copper Bay Candles refunds unused candles within 14 calendar days after delivery, excluding delivery day. A $12 return fee applies per parcel, waived when at least five candles share a parcel. My five unused $18 candles arrived on 18 December 2026. What refund can I receive by returning them together on 1 January 2027?", Date.parse('2027-01-02T00:00:00Z'))?.answer ?? '')).not.toContain('$18.00'); });
