import { expect, it } from 'vitest';
import { feeShare, perKwh, schedule } from '../src/farm.js';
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
it('adds up a day with two hashrates', () => {
  const a = { answer: '180 TH/s earns about 1 BTC per day before costs, and at the same rate 7 BTC in 7 days or 30 BTC in 30 days. At block 1.', hashprice_sats_per_ph_day: 291679.46 } as Record<string, unknown>, q = 'A shop ran 180 TH/s for sixteen hours and 420 TH/s for the remaining eight hours each day. What reward in satoshis?';
  expect(schedule(q, a)).toMatchObject({ earned_sats_per_day: 75837 }); expect(String(schedule(q, a).answer)).not.toMatch(/30 days/); expect(schedule(q.replace('sixteen', 'twenty'), a)).toBe(a); expect(schedule(q.replace('420 TH/s for the remaining eight hours', 'less later'), a)).toBe(a); expect(schedule('Should I run 100 TH/s for 12 hours or 200 TH/s for 12 hours?', a)).toBe(a);
});
it('gives the share of a fixed daily charge', () => {
  const a = { answer: 'x in 30 days. At block 1.', hashprice_sats_per_ph_day: 59309.91 } as Record<string, unknown>, q = 'A host charged a fixed 2,500 satoshis daily for a 220 TH/s miner. What percentage of gross revenue is that?';
  expect(feeShare(q, a)).toMatchObject({ fee_share_of_gross_percent: 19.16 }); expect(feeShare(q.replace('a 220 TH/s miner', 'two 220 TH/s miners'), a)).toBe(a); expect(feeShare(q.replace('What percentage', 'How much'), a)).toBe(a); expect(feeShare('My 1 PH/s miner earns 40,000 sats daily. What percentage of gross revenue remains after hosting costs?', a)).toBe(a);
});
