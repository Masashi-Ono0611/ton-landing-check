import { afterEach, expect, it, vi } from 'vitest';
import { encodeAbiParameters } from 'viem';
import { btcPerPh, hashprice } from '../src/hashprice';

afterEach(() => vi.unstubAllGlobals());
/** A Bitcoin node at the given height with one block every 10 minutes, and a price feed of the given age in seconds. */
const node = (height: number, age = 60, fee: number | null = 12_500_000, info: object = {}, spacing = 600, tipAge = 300) => vi.stubGlobal('fetch', async (_: string, init: { body: string }) => {
  const b = JSON.parse(init.body);
  if (!Array.isArray(b)) return Response.json({ jsonrpc: '2.0', id: b.id, result: encodeAbiParameters([{ type: 'uint80' }, { type: 'int256' }, { type: 'uint256' }, { type: 'uint256' }, { type: 'uint80' }], [1n, 100_000n * 10n ** 8n, 0n, BigInt(Math.floor(Date.now() / 1000) - age), 1n]) });
  return Response.json(b.map((c: any) => ({ id: c.id, result: c.method === 'getblockheader' ? { height: Number(c.params[0]), difficulty: 5e13, confirmations: c.params[0] === '799999' ? -1 : 5 } : c.method === 'getblockchaininfo' ? { blocks: height, headers: height, chain: 'main', initialblockdownload: false, difficulty: 1e14, ...info } : fee === null ? null : { totalfee: fee, subsidy: 6.25e8, blockhash: String(c.params[0]), time: Math.floor(Date.now() / 1000) - tipAge - (height - c.params[0]) * spacing } })).reverse());
});

it('works out the income from difficulty, subsidy and fees', async () => {
  expect(btcPerPh(1e14, 3.125e8)).toBeCloseTo((86400e15 / (1e14 * 4294967296)) * 3.125, 12);
  node(982_048);
  const a = await hashprice({ network: '', unit: '', efficiency: '' });
  expect(a.hashprice_btc).toBeCloseTo((86400e15 / (1e14 * 4294967296)) * 3.25, 9);
  expect(a.hashprice_usd).toBeCloseTo(Number(a.hashprice_btc) * 100_000, 4);
  expect(a.next_difficulty_change_percent).toBe(0.05); // 2,015 intervals are compared with 2,016 targets
  const th = await hashprice({ network: 'bitcoin', unit: '1 TH/s', efficiency: '' });
  expect(Number(th.hashprice_btc) * 1000).toBeCloseTo(Number(a.hashprice_btc), 9);
});

it('uses the subsidy of the next block at a halving', async () => {
  node(1_049_999);
  expect(await hashprice({ network: '', unit: '', efficiency: '' })).toMatchObject({ block_subsidy_btc: 1.5625 });
});

it('uses the new difficulty when the next block starts one, and never more than four times the old', async () => {
  node(1_007_999, 60, 12_500_000, {}, 300);
  const a = await hashprice({ network: '', unit: '', efficiency: '' });
  expect(a.difficulty).toBeCloseTo((1e14 * 2 * 2016) / 2015, -6);
  expect(a.answer).toContain('this answer already uses it');
  node(1_007_999, 60, 12_500_000, {}, 60);
  expect((await hashprice({ network: '', unit: '', efficiency: '' })).difficulty).toBe(4e14);
});

it('refuses a node that is behind, on another chain, or gives broken numbers', async () => {
  const ask = () => hashprice({ network: '', unit: '', efficiency: '' });
  for (const info of [{ initialblockdownload: true }, { headers: 990_000 }, { chain: 'test' }, { headers: null }]) { node(982_048, 60, 1, info); await expect(ask()).rejects.toThrow('not up to date'); }
  node(982_048, 60, 1, {}, 600, 86_400);
  await expect(ask()).rejects.toThrow('no usable time');
  node(982_048, 60, -5);
  await expect(ask()).rejects.toThrow('broken fees');
  node(982_048, -86_400);
  expect((await ask()).hashprice_usd).toBeNull();
});

it('gives no dollar value on an old price, and no value at all without fees', async () => {
  node(982_048, 5 * 3600);
  const a = await hashprice({ network: '', unit: '', efficiency: '' });
  expect(a).toMatchObject({ hashprice_usd: null, break_even_usd_per_kwh: null });
  expect(a.answer).not.toContain('$');
  node(982_048, 60, null);
  await expect(hashprice({ network: '', unit: '', efficiency: '' })).rejects.toThrow('no answer to getblockstats');
});

it('refuses other networks and broken units', async () => {
  await expect(hashprice({ network: 'bitcoin cash', unit: '', efficiency: '' })).rejects.toThrow('Only Bitcoin');
  await expect(hashprice({ network: '', unit: 'GH/s', efficiency: '' })).rejects.toThrow('"unit"');
  for (const unit of ['TH/min', 'PH/s/month']) await expect(hashprice({ network: '', unit, efficiency: '' })).rejects.toThrow('"unit"');
  for (const efficiency of ['low', '2e1', '20 kW']) await expect(hashprice({ network: '', unit: '', efficiency })).rejects.toThrow('"efficiency"');
  node(982_048);
  for (const unit of ['PH/s', 'USD/PH/s/day', 'USD per PH/s per day', 'ph', '1 PH/s']) expect(await hashprice({ network: '', unit, efficiency: '17.5 J/TH' })).toMatchObject({ unit: 'PH/s per day', efficiency_j_per_th: 17.5 });
});

it('works out a past block from its own reward and difficulty', async () => {
  node(982_048);
  const a = await hashprice({ network: '', unit: '', efficiency: '', block_height: 'block 800,000' });
  expect(a.hashprice_sats_per_ph_day).toBeCloseTo((86400e15 / (5e13 * 4294967296)) * 637_500_000, 4);
  expect(a).toMatchObject({ block: 800_000, hashprice_usd: null, hashprice_usd_per_ph_day: null });
  expect(a.hashrate_eh_s).toBeCloseTo((5e13 * 2 ** 32) / 600 / 1e18, 5);
  await expect(hashprice({ network: '', unit: '', efficiency: '', block_height: '982049' })).rejects.toThrow('no block 982049 yet');
  for (const block_height of ['latest', '#', 'block']) await expect(hashprice({ network: '', unit: '', efficiency: '', block_height })).rejects.toThrow('"block_height"');
  await expect(hashprice({ network: '', unit: '', efficiency: '', block_height: '799999' })).rejects.toThrow('does not belong');
});

it('does not quote near a change of difficulty when headers are ahead', async () => {
  node(1_007_998, 60, 1, { headers: 1_008_000 });
  await expect(hashprice({ network: '', unit: '', efficiency: '' })).rejects.toThrow('not up to date');
});
