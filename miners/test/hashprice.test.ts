import { afterEach, expect, it, vi } from 'vitest';
import { encodeAbiParameters } from 'viem';
import { btcPerPh, hashprice } from '../src/hashprice';

afterEach(() => vi.unstubAllGlobals());
let space: (path: string) => Response = () => new Response('busy', { status: 429 });
afterEach(() => { space = () => new Response('busy', { status: 429 }); });
/** A Bitcoin node at the given height with one block every 10 minutes, and a price feed of the given age in seconds. */
const node = (height: number, age = 60, fee: number | null = 12_500_000, info: object = {}, spacing = 600, tipAge = 300) => vi.stubGlobal('fetch', async (url: string, init: { body: string }) => {
  if (String(url).includes('mempool.space')) return space(String(url).split('/api/')[1]);
  const b = JSON.parse(init.body);
  if (!Array.isArray(b)) return Response.json({ jsonrpc: '2.0', id: b.id, result: encodeAbiParameters([{ type: 'uint80' }, { type: 'int256' }, { type: 'uint256' }, { type: 'uint256' }, { type: 'uint80' }], [1n, 100_000n * 10n ** 8n, 0n, BigInt(Math.floor(Date.now() / 1000) - age), 1n]) });
  return Response.json(b.map((c: any) => ({ id: c.id, result: c.method === 'getblockheader' ? { height: Number(c.params[0]), difficulty: 5e13, confirmations: c.params[0] === '799999' ? -1 : 5 } : c.method === 'getblockchaininfo' ? { time: Math.floor(Date.now() / 1000) - tipAge, blocks: height, headers: height, chain: 'main', initialblockdownload: false, difficulty: 1e14, ...info } : fee === null ? null : { totalfee: fee, subsidy: 6.25e8, blockhash: String(c.params[0]), time: Math.floor(Date.now() / 1000) - tipAge - (height - c.params[0]) * spacing } })).reverse());
});

it('works out the income from difficulty, subsidy and fees', async () => {
  expect(btcPerPh(1e14, 3.125e8)).toBeCloseTo((86400e15 / (1e14 * 4294967296)) * 3.125, 12);
  node(982_048);
  const a = await hashprice({ network: '', unit: '', efficiency: '' });
  for (const text of ['How lucrative was hashing', 'How lucrative was hashing at height 807996 (2023-09-16)? Give sats/PH/day.']) expect(await hashprice({ network: '', unit: text, efficiency: text })).toMatchObject({ hashprice_sats_per_ph_day: a.hashprice_sats_per_ph_day });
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

it('uses the second source when the node is busy, and one list of fees instead of 144 requests', async () => {
  const now = Math.floor(Date.now() / 1000), hash = 'a'.repeat(64);
  space = (path) => path === 'v1/blocks' ? Response.json([{ height: 982_048, timestamp: now - 60, difficulty: 1e14 }]) : path.startsWith('block-height/') ? new Response(hash)
    : path.startsWith('v1/block/') ? Response.json({ height: 800_000, timestamp: 1_690_168_629, difficulty: 5e13, extras: { totalFees: 12_500_000 } }) : Response.json(Array.from({ length: 144 }, (_, i) => ({ avgHeight: 982_048 - i, avgFees: 25_000_000 })));
  vi.stubGlobal('fetch', async (url: string) => (String(url).includes('mempool.space') ? space(String(url).split('/api/')[1]) : new Response('busy', { status: 429 })));
  expect(await hashprice({ network: '', unit: '', efficiency: '', block_height: '800000' })).toMatchObject({ source: 'mempool.space', block: 800_000, hashprice_sats_per_ph_day: expect.closeTo((86400e15 / (5e13 * 4294967296)) * 637_500_000, 4) });
  await expect(hashprice({ network: '', unit: '', efficiency: '', block_height: '800001' })).rejects.toThrow('HTTP 429'); // the block that came back is another one
  const list = space;
  node(982_048);
  space = list;
  expect(await hashprice({ network: '', unit: '', efficiency: '' })).toMatchObject({ average_fees_btc: 0.25 });
  space = () => Response.json(Array.from({ length: 144 }, (_, i) => ({ avgHeight: 981_000 - i, avgFees: 25_000_000 })));
  expect(await hashprice({ network: '', unit: '', efficiency: '' })).toMatchObject({ average_fees_btc: 0.125 }); // an old list is not used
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

it('finds the unit and the efficiency in a whole question, and does not guess between two', async () => {
  node(982_048);
  const ask = (text: string) => hashprice({ network: text, unit: text, efficiency: text, block_height: '800000' });
  expect(await ask('What did 1 PH/s of Bitcoin mining earn per day at block 800000?')).toMatchObject({ block: 800_000, unit: 'PH/s per day' });
  expect(await ask('What does a Bitcoin miner earn per TH/s at block 800000?')).toMatchObject({ unit: 'TH/s per day' });
  const now = (text: string) => hashprice({ network: text, unit: text, efficiency: text });
  expect(await now('What does 1 PH/s of Bitcoin mining earn now with a machine of 17.5 J/TH?')).toMatchObject({ unit: 'PH/s per day', efficiency_j_per_th: 17.5 });
  await expect(ask('Is it 5 TH/s or 5 PH/s for Bitcoin at block 800000?')).rejects.toThrow('more than one');
  await expect(ask('What did 1 PH/s of Bitcoin Cash mining earn at block 800000?')).rejects.toThrow('Only Bitcoin');
  await expect(ask('What did 1 PH/s of Litecoin earn?')).rejects.toThrow('Only Bitcoin');
  const unit = (text: string) => hashprice({ network: '', unit: text, efficiency: '' });
  expect(await unit('What is the daily Bitcoin hashprice per TH?')).toMatchObject({ unit: 'TH/s per day' });
  await expect(unit('What is the Litecoin hashprice per TH/s?')).rejects.toThrow('Only Bitcoin');
  await expect(unit('What does Bitcoin mining earn per TH/s per hour?')).rejects.toThrow('per day');
  await expect(hashprice({ network: 'What is the hashprice on Bitcoin testnet?', unit: '', efficiency: '' })).rejects.toThrow('Only Bitcoin');
  await expect(hashprice({ network: '', unit: '', efficiency: 'What would a machine at -17.5 J/TH earn?' })).rejects.toThrow('"efficiency"');
});
