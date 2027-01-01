import { expect, it } from 'vitest';
import { perKwh } from '../src/farm.js';
import { filled } from '../src/filled.js';

it('reads a word whose letters are counted, for a checksum', () => {
  const h = '486ea46224d1bb4fb680f34f7c9ad96a8f24ec88be73ea8e5a6c65260e9cb8a7', f = (t: string) => filled('/signed', new URLSearchParams({ question: t })).get('document');
  expect(f(`It stores its name as the five lowercase ASCII letters world, with no terminating newline. The manifest says SHA-256 ${h}. Is it intact?`)).toBe('world');
  expect(f(`It stores the six lowercase letters world, with no newline. SHA-256 ${h}.`)).toBeNull(); expect(f(`It stores the five lowercase letters world and a newline. SHA-256 ${h}.`)).not.toBe('world');
  for (const t of ['world followed by a space', 'world and a space', 'world in UTF-16', 'world, repeated twice']) expect(f(`It stores the five lowercase letters ${t}. SHA-256 ${h}.`), t).not.toBe('world');
});
it('divides the income of a day by the power of a day', () => {
  const a = { answer: 'x', hashprice_sats_per_ph_day: 48994.45 } as Record<string, unknown>, q = 'An installation delivered 2 PH/s while drawing 36 kW. How many satoshis of gross revenue did each kilowatt-hour generate?';
  expect(perKwh(q, a).sats_per_kwh).toBeCloseTo((48994.45 * 2) / (36 * 24), 3); expect(perKwh(q.replace('gross', 'net'), a)).toBe(a); expect(perKwh(q.replace('36 kW', 'some power'), a)).toBe(a);
});
