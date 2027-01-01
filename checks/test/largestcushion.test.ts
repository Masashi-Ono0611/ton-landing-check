import { expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { weighted } from '../src/asks.ts';
import { priceRise } from '../src/macro.ts';
import { carrier } from '../src/policies.ts';
import { COINS, scaled } from '../src/price.ts';
import { cushions, reserves } from '../src/reserves.ts';

it('puts the reports in the order of their cushions', async () => {
  const q = 'Across your collection of dollar stablecoin reserve statements, which asset has the smallest percentage cushion above its outstanding token value?', a = cushions(q)!;
  const rows = a.compared as { asset: string; cushion_percent: number; reserves: number; circulation: number }[];
  expect(rows.length).toBeGreaterThan(3); expect(rows.map((r) => r.cushion_percent)).toEqual([...rows.map((r) => r.cushion_percent)].sort((x, y) => x - y)); expect(rows.some((r) => r.asset === 'EURC')).toBe(false);
  for (const r of rows) expect(r.cushion_percent).toBeCloseTo(((r.reserves - r.circulation) / r.circulation) * 100, 3);
  expect((await reserves({ asset: 'dollar stablecoin', question: q })).status).toBe('compared'); expect([cushions('Is USDC backed?'), cushions('What is a cushion?'), cushions('Which USD stablecoin has the largest reserve surplus in absolute dollars?')]).toEqual([null, null, null]);
  const fiat = (cushions('Which fiat-backed stablecoin has the smallest reserve cushion?')!.compared as { asset: string }[]).map((r) => r.asset); expect(fiat).toContain('EURC'); expect(fiat).not.toContain('XAUT');
});
it('reads days and minutes that are written as words, and a shutdown', () => {
  const a = weighted('A printing service promises 99.95% uptime over a continuous eight-day exhibition. It had one four-minute shutdown and a separate six-minute slowdown counted at 30% severity. With no exclusions, do both ways agree?')!;
  expect(a).toMatchObject({ allowed_minutes: 5.76, weighted_minutes: 5.8, full_minutes: 10, status: 'missed' });
  expect(weighted('It promises 99.95% over eight days. It had a four-minute shutdown each day and a six-minute slowdown counted at 30% severity.')).toBeNull();
});
it('takes the change of the average price index for the inflation rate, and only from one year to the next', () => {
  const q = "By what percentage did Poland's annual average consumer price index increase in 2022 compared with 2021?";
  expect(priceRise(q)).toBe('2022'); expect([q.replace('2021', '2015'), q.replace('average', 'average food'), q.replace('consumer', 'core consumer'), "What was Poland's annual average consumer price index in 2022?"].map(priceRise)).toEqual([null, null, null, null]);
});
it('uses Yu-Pack, and not EMS, for a parcel inside Japan', () => {
  const cities = JSON.parse(readFileSync(new URL('../yaml/cities.json', import.meta.url), 'utf8')), ask = (question: string, area: string) => carrier({ carrier: 'Japan Post', area, question }, cities);
  const a = ask('Would Japan Post accept a domestic Yu-Pack shipment from Sapporo to Sendai weighing 26 kg and measuring 45 x 35 x 30 cm?', 'Sapporo to Sendai'); expect(a.serviceable).toBe(false); expect(String(a.answer)).toMatch(/25 kg/); expect(String(a.answer)).not.toMatch(/\bEMS\b/);
  expect(ask('Would Japan Post accept a domestic Yu-Pack shipment from Sapporo to Sendai weighing 12 kg and measuring 45 x 35 x 30 cm?', 'Sapporo to Sendai').serviceable).toBe(true);
  expect(String(ask('Can Japan Post EMS take 26 kg from Japan to France?', 'Japan to France').answer)).toMatch(/EMS/);
  expect(String(carrier({ carrier: 'Yamato', area: 'within Japan', question: 'Can Yamato ship a 2 kg parcel within Japan instead of Yu-Pack?' }, cities).answer)).not.toMatch(/Japan Post Yu-Pack/);
});
it('reads a feed with 18 decimals as well as one with 8', () => {
  // The answer of the ZEC feed on 1 January 2027. With 8 decimals it would be ten trillion dollars.
  expect(scaled(1009526010000000000000n, COINS.ZEC!)).toBeCloseTo(1009.52601, 5); expect(scaled(9_500_000_000_000n, COINS.BTC!)).toBe(95_000); expect(Object.entries(COINS).filter(([, f]) => f.decimals).map(([n]) => n)).toEqual(['ZEC', 'FIL', 'PEPE', 'BONK', 'CAKE']);
});
