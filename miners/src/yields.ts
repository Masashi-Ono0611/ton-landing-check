import { plainLabel } from './num';
import { parseAbi } from 'viem';
import { EVM, EVM_ADDRESS, findTonAddress, resolveChain } from './chains';
import { finished, readRounds } from './elector';
import { InputError, UpstreamError } from './errors';
import { ABI, evm, isRevert, MULTICALL, resolveToken, type Hex } from './evm';
import { AAVE, COMPOUND, LEND_ABI } from './lending';
import { gramUsd, type Answer } from './services';
import { Address } from '@ton/core';
import { tokenBySymbol } from './tokens';
import { withTon } from './ton';
import { readJson, usd } from './web';

const YEAR = 31_536_000;
const WEEK = 604_800;
const VAULT_ABI = parseAbi(['function convertToAssets(uint256) view returns (uint256)', 'function totalAssets() view returns (uint256)']);
type Growth = { name: RegExp; label: string; symbol: string; coin: 'ETH' | 'USD'; address: Hex; fn: string; /** Left out of a general comparison. */ minor?: true; /** The rate needs no amount. */ bare?: true };

/** Tokens whose value in the coin behind them grows. The yield is measured from that growth, not quoted from a site. */
export const GROWTH: Growth[] = [
  { name: /\blido\b/i, label: 'Lido', symbol: 'stETH', coin: 'ETH', address: '0xae7ab96520DE3A18E5e111B5EaAb095312D7fE84', fn: 'getPooledEthByShares' },
  { name: /\bether\.?fi\b/i, label: 'ether.fi', symbol: 'weETH', coin: 'ETH', address: '0xCd5fE23C85820F7B72D0926FC9b05b43E359b7ee', fn: 'getRate', bare: true },
  { name: /\brocket[\s-]*pool\b/i, label: 'Rocket Pool', symbol: 'rETH', coin: 'ETH', address: '0xae78736Cd615f374D3085123A210448E74Fc6393', fn: 'getExchangeRate', bare: true },
  { name: /\bcoinbase\b/i, label: 'Coinbase', symbol: 'cbETH', coin: 'ETH', address: '0xBe9895146f7AF43049ca1c1AE358B0541Ea49704', fn: 'exchangeRate', bare: true },
  { name: /\bbinance\b/i, label: 'Binance', symbol: 'wBETH', coin: 'ETH', address: '0xa2E3356610840701BDf5611a53974510Ae27E2e1', fn: 'exchangeRate', bare: true },
  { name: /\bethena\b/i, label: 'Ethena', symbol: 'sUSDe', coin: 'USD', address: '0x9D39A5DE30e57443BfF2A8307A4256c8797A3497', fn: 'convertToAssets' },
  { name: /\b(sky|maker(dao)?|spark)\b/i, label: 'Sky savings', symbol: 'sUSDS', coin: 'USD', address: '0xa3931d71877C0E7a3148CB7Eb4463524FEc27fbD', fn: 'convertToAssets' },
  { name: /\b(maker(dao)?|dsr)\b/i, label: 'Dai savings', symbol: 'sDAI', coin: 'USD', address: '0x83F20F44975D03b1b09e64809B757c47f942BEeA', fn: 'convertToAssets' },
  { name: /\brenzo\b/i, label: 'Renzo', symbol: 'ezETH', coin: 'ETH', address: '0x387dBc0fB00b26fb085aa658527D5BE98302c84C', fn: 'getRate', bare: true, minor: true },
  { name: /\bkelp( ?dao)?\b/i, label: 'Kelp', symbol: 'rsETH', coin: 'ETH', address: '0x349A73444b1a310BAe67ef67973022020d70020d', fn: 'rsETHPrice', bare: true, minor: true },
  { name: /\b(mantle|meth( protocol)?)\b/i, label: 'mETH Protocol', symbol: 'mETH', coin: 'ETH', address: '0xe3cBd06D7dadB3F4e6557bAb7EdD924CD1489E8f', fn: 'mETHToETH', minor: true },
  { name: /\bfrax\b/i, label: 'Frax', symbol: 'sfrxETH', coin: 'ETH', address: '0xac3E018457B222d93114458476f3E3416Abbe38F', fn: 'convertToAssets', minor: true },
  { name: /\bfrax\b/i, label: 'Frax', symbol: 'sfrxUSD', coin: 'USD', address: '0xcf62F905562626CfcDD2261162a51fd02Fc9c5b6', fn: 'convertToAssets', minor: true },
  { name: /\bpuffer\b/i, label: 'Puffer', symbol: 'pufETH', coin: 'ETH', address: '0xD9A442856C234a39a81a089C06451EBAa4306a72', fn: 'convertToAssets', minor: true },
  { name: /\bswell\b/i, label: 'Swell', symbol: 'swETH', coin: 'ETH', address: '0xf951E335afb289353dc249e82926178EaC7DEd78', fn: 'getRate', bare: true, minor: true },
  { name: /\bstakewise\b/i, label: 'StakeWise', symbol: 'osETH', coin: 'ETH', address: '0x2A261e60FB14586B474C208b1B7AC6D0f5000306', fn: 'convertToAssets', minor: true },
  { name: /\b(maple|syrup)\b/i, label: 'Maple', symbol: 'syrupUSDC', coin: 'USD', address: '0x80ac24aA929eaF5013f6436cdA2a7ba190f5Cc0b', fn: 'convertToAssets', minor: true },
  { name: /\b(maple|syrup)\b/i, label: 'Maple', symbol: 'syrupUSDT', coin: 'USD', address: '0x356B8d89c1e1239Cbbb9dE4815c39A1474d5BA7D', fn: 'convertToAssets', minor: true },
  // The price of USDY comes from the oracle contract of Ondo, which raises it each day.
  { name: /\bondo\b/i, label: 'Ondo', symbol: 'USDY', coin: 'USD', address: '0xA0219AA5B31e65Bc920B5b6DFb8EdF0988121De0', fn: 'getPrice', bare: true, minor: true },
  { name: /\b(curve|crvusd)\b/i, label: 'Curve savings', symbol: 'scrvUSD', coin: 'USD', address: '0x0655977FEb2f289A4aB78af67BAB0d17aAb84367', fn: 'convertToAssets', minor: true },
];
const BEHIND: Record<string, string[]> = { sUSDe: ['USDE'], sUSDS: ['USDS'], sDAI: ['DAI'], scrvUSD: ['CRVUSD'], syrupUSDC: ['USDC'], syrupUSDT: ['USDT'], sfrxETH: ['FRXETH'], sfrxUSD: ['FRXUSD'], stETH: ['WSTETH'], weETH: ['EETH'], wBETH: ['BETH'] };

/** Yearly yield from two readings, with compounding. */
export const annual = (now: bigint, before: bigint, seconds: number) => ((Number(now) / Number(before)) ** (YEAR / seconds) - 1) * 100;

type Yield = { protocol: string; pool: string; chain: string; apy: number; how: string; size: string | null };

/** Which staking tokens a question is about. No protocol and no asset match means none. */
export function pickGrowth(protocol: string, asset: string, chain = 'ethereum'): Growth[] {
  const a = asset.trim().toUpperCase().replace(/^WETH$/, 'ETH');
  // A staking token earns the same on every chain it is bridged to, so its own name is enough. The coin behind it is not.
  const own = GROWTH.filter((g) => a && (g.symbol.toUpperCase() === a || (g.symbol === 'stETH' && a === 'WSTETH')));
  const exact = protocol.trim() ? own.filter((g) => g.name.test(protocol)) : own;
  if (exact.length) return exact;
  const pool = GROWTH.filter((g) => chain === 'ethereum' && (protocol.trim() ? g.name.test(protocol) : !g.minor));
  if (!a) return pool;
  return pool.filter((g) => g.coin === a || BEHIND[g.symbol]?.includes(a));
}

/** The latest block and one about a week before it, whatever the block time of the chain is. */
async function weekAgo(chain: string) {
  const latest = evm(chain, undefined, true);
  const head = await latest.getBlock();
  const near = await latest.getBlock({ blockNumber: head.number - 1000n });
  const number = head.number - BigInt(Math.round((WEEK * 1000) / Math.max(1, Number(head.timestamp - near.timestamp))));
  const past = await latest.getBlock({ blockNumber: number });
  return { latest, archive: evm(chain, EVM[chain].archive), head, past, seconds: Number(head.timestamp - past.timestamp) };
}

async function growth(list: Growth[]): Promise<Yield[]> {
  if (!list.length) return [];
  const { latest, archive, head, past, seconds } = await weekAgo('ethereum');
  return Promise.all(list.map(async (g) => {
    const abi = [{ type: 'function', name: g.fn, stateMutability: 'view', inputs: g.bare ? [] : [{ type: 'uint256' }], outputs: [{ type: 'uint256' }] }];
    const call = { address: g.address, abi, functionName: g.fn, args: g.bare ? [] : [10n ** 18n] } as const;
    const [now, before] = await Promise.all([latest.readContract({ ...call, blockNumber: head.number }), archive.readContract({ ...call, blockNumber: past.number })]) as [bigint, bigint];
    return { protocol: g.label, pool: g.symbol, chain: 'ethereum', apy: annual(now, before, seconds), how: `measured from how much the ${g.symbol} rate grew over the last ${(seconds / 86400).toFixed(1)} days: by ${((Number(now) / Number(before) - 1) * 100).toFixed(4)}%, which is compounded to one year${g.coin === 'ETH' ? `. One ${g.symbol === 'stETH' ? 'share of stETH' : g.symbol} stands for ${(Number(now) / 1e18).toFixed(6)} ETH now (block ${head.number}) and stood for ${(Number(before) / 1e18).toFixed(6)} ETH then (block ${past.number})` : ''}`, size: null };
  }));
}

/** SparkLend runs the Aave V3 code. */
const SPARK: Hex = '0xC13e21B648A5Ee794902342038FF3aDAB66BE987';

type Reading = { readContract: ReturnType<typeof evm>['readContract'] };
/** The last block before a moment. The block time of a chain can change, so each guess is corrected by the block that it found. */
export async function blockBefore(chain: string, time: number): Promise<{ number: bigint; time: number; client: Reading }> {
  const node = evm(chain, EVM[chain].archive), head = await node.getBlock(); let low = { n: 0n, t: 0 }, high = { n: head.number, t: Number(head.timestamp) };
  if (time >= high.t) throw new InputError('This day has not come yet.');
  const first = await node.getBlock({ blockNumber: 1n }); low = { n: 1n, t: Number(first.timestamp) };
  if (time <= low.t) throw new InputError(`${LABEL(chain)} did not exist on that day.`);
  for (let i = 0; i < 40 && high.n - low.n > 1n && time - low.t > 60; i++) {
    const share = i % 3 === 2 ? 0.5 : (time - low.t) / (high.t - low.t), step = BigInt(Math.floor(Number(high.n - low.n) * share)), n = low.n + (step < 1n ? 1n : step >= high.n - low.n ? high.n - low.n - 1n : step), t = Number((await node.getBlock({ blockNumber: n })).timestamp);
    if (t <= time) low = { n, t }; else high = { n, t };
  }
  return { number: low.n, time: low.t, client: { readContract: ((args: Parameters<typeof node.readContract>[0]) => node.readContract({ ...args, blockNumber: low.n } as Parameters<typeof node.readContract>[0])) as Reading['readContract'] } };
}
const LABEL = (chain: string) => chain[0]!.toUpperCase() + chain.slice(1);

/** A past day that the question names. "How was it on 2024-03-01" must not get the rate of today. */
export function dayIn(text: string, now = Date.now()): string | null {
  const M = 'jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?', iso = /\b(20\d\d)-(\d\d)-(\d\d)\b/.exec(text), a = new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?(${M})\\.?,?\\s+(20\\d\\d)\\b`, 'i').exec(text), b = new RegExp(`\\b(${M})\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?,?\\s+(20\\d\\d)\\b`, 'i').exec(text), month = (w: string) => ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'].indexOf(w.slice(0, 3).toLowerCase());
  const t = iso ? Date.UTC(+iso[1]!, +iso[2]! - 1, +iso[3]!) : a ? Date.UTC(+a[3]!, month(a[2]!), +a[1]!) : b ? Date.UTC(+b[3]!, month(b[1]!), +b[2]!) : NaN;
  return Number.isNaN(t) || t > now - 24 * 3600_000 ? null : new Date(t).toISOString().slice(0, 10);
}

async function lending(chain: string, asset: string, which: 'aave' | 'compound' | 'spark', then?: { client: Reading; day: string }): Promise<Yield | null> {
  const client: Reading = then?.client ?? evm(chain, undefined, true), moment = then ? `at the end of ${then.day} (UTC)` : 'right now';
  const symbol = asset.trim().toUpperCase() === 'ETH' ? 'WETH' : asset.trim();
  if (which === 'compound') {
    const known = Object.entries(COMPOUND[chain] ?? {}).find(([s]) => s === symbol.toUpperCase() || tokenBySymbol(chain, s)?.toLowerCase() === symbol.toLowerCase());
    if (!known) return null;
    const market = { address: known[1], abi: LEND_ABI } as const;
    const [use, supplied, decimals] = await Promise.all([client.readContract({ ...market, functionName: 'getUtilization' }), client.readContract({ ...market, functionName: 'totalSupply' }), client.readContract({ ...market, functionName: 'decimals' })]);
    const rate = Number(await client.readContract({ ...market, functionName: 'getSupplyRate', args: [use] })) / 1e18;
    return { protocol: 'Compound V3', pool: known[0], chain, apy: (Math.exp(rate * YEAR) - 1) * 100, how: `the supply rate ${moment}, without COMP rewards`, size: `${Math.round(Number(supplied) / 10 ** decimals).toLocaleString('en-US')} ${known[0]} supplied` };
  }
  const market = which === 'spark' ? (chain === 'ethereum' ? SPARK : undefined) : AAVE[chain];
  if (!market) return null;
  const pool = { address: market, abi: LEND_ABI } as const;
  let address: Hex | null = EVM_ADDRESS.test(symbol) || tokenBySymbol(chain, symbol) ? resolveToken(chain, symbol) : null;
  if (!address) {
    const all = await client.readContract({ ...pool, functionName: 'getReservesList' });
    const names = await Promise.all(all.map((a) => client.readContract({ address: a, abi: ABI, functionName: 'symbol' }).catch(() => '')));
    // On Avalanche and Polygon the bridged token has a suffix: "LINK.e".
    address = all[names.findIndex((n) => n.toUpperCase() === symbol.toUpperCase())] ?? all[names.findIndex((n) => n.toUpperCase() === `${symbol.toUpperCase()}.E`)] ?? null;
  }
  if (!address) return null;
  let data;
  try {
    data = await client.readContract({ ...pool, functionName: 'getReserveData', args: [address] });
  } catch (e) {
    if (isRevert(e)) return null;
    throw e;
  }
  if (/^0x0+$/.test(data.aTokenAddress)) return null; // not listed on Aave
  const [supplied, decimals, label] = await Promise.all([
    client.readContract({ address: data.aTokenAddress, abi: LEND_ABI, functionName: 'totalSupply' }), client.readContract({ address: address, abi: LEND_ABI, functionName: 'decimals' }), client.readContract({ address: address, abi: ABI, functionName: 'symbol' }).catch(() => (EVM_ADDRESS.test(symbol) ? 'the token' : symbol.toUpperCase()))]); // MKR gives its symbol as bytes32, which is no text here
  return { protocol: which === 'spark' ? 'SparkLend' : 'Aave V3', pool: label, chain, apy: (Math.exp(Number(data.currentLiquidityRate) / 1e27) - 1) * 100, how: `the supply rate ${moment}, without extra reward tokens (currentLiquidityRate of the pool contract is ${(Number(data.currentLiquidityRate) / 1e25).toFixed(4)}% a year: the contract gives it as a whole number with 27 decimals, a ray, so divide it by 10^27; compounding each second gives the APY, e^rate - 1)${/^(?:wstETH|stETH|rETH|cbETH|weETH|osETH|ezETH|rsETH)$/i.test(label) ? `, and this is only what borrowers of ${label} pay; the staking return is not in it, because it comes with the price of the token itself` : ''}`, size: `${Math.round(Number(supplied) / 10 ** decimals).toLocaleString('en-US')} ${label} supplied` };
}

/** Any ERC-4626 vault, such as a Morpho vault, given its address. */
async function vault(chain: string, address: Hex): Promise<Yield | null> {
  const { latest, archive, head, past, seconds } = await weekAgo(chain);
  const at = { address, abi: VAULT_ABI, functionName: 'convertToAssets' } as const;
  try {
    const [decimals, symbol] = await Promise.all([latest.readContract({ address, abi: LEND_ABI, functionName: 'decimals' }), latest.readContract({ address, abi: LEND_ABI, functionName: 'symbol' })]);
    const args = [10n ** BigInt(Math.min(decimals + 6, 77))] as const; // extra digits, because the answer is in the asset's own decimals
    const [now, before] = await Promise.all([latest.readContract({ ...at, args, blockNumber: head.number }), archive.readContract({ ...at, args, blockNumber: past.number })]);
    if (now === 0n || before === 0n || !Number.isFinite(annual(now, before, seconds))) return null;
    return { protocol: 'Vault', pool: plainLabel(symbol), chain, apy: annual(now, before, seconds), how: `measured from how much one share grew over the last ${(seconds / 86400).toFixed(1)} days`, size: null };
  } catch (e) {
    if (isRevert(e)) return null;
    throw e;
  }
}

const MORPHO_CHAINS: Record<string, number> = { ethereum: 1, base: 8453, arbitrum: 42161, polygon: 137, optimism: 10 };
type MorphoVault = { v: 1 | 2; address: Hex; name: string; symbol: string; asset: Hex };

/** The largest Morpho vaults for an asset, or the vault with that name. The list and the APY are Morpho's own; the size is read on chain. */
async function morpho(chain: string, asset: string): Promise<Yield[]> {
  const id = MORPHO_CHAINS[chain];
  if (!id) return [];
  const symbol = asset.trim().toUpperCase() === 'ETH' ? 'WETH' : asset.trim();
  const token = EVM_ADDRESS.test(symbol) || tokenBySymbol(chain, symbol) ? resolveToken(chain, symbol) : null;
  const list = (await Promise.all(([1, 2] as const).map((v) => readJson(`https://api.morpho.org/v0/vaults-v${v}?chain_ids=${id}&limit=1000${token ? `&asset_addresses=${token}` : ''}`, 3_600_000,
    (b): MorphoVault[] => b.data.map((x: any) => ({ v, address: x.vault_address, name: x.name ?? '', symbol: x.symbol ?? '', asset: x.asset_address })))))).flat();
  const plain = (t: string) => t.toUpperCase().replace(/[^A-Z0-9]/g, '');
  const wanted = token ? list : list.filter((x) => [x.symbol, x.name].some((t) => plain(t) === plain(symbol)));
  if (!wanted.length) return [];
  const client = evm(chain, undefined, true);
  const held = await client.multicall({ contracts: wanted.map((x) => ({ address: x.address, abi: VAULT_ABI, functionName: 'totalAssets' as const })), multicallAddress: MULTICALL, batchSize: 16_384 });
  if (held.some((h) => h.status !== 'success' && !isRevert(h.error))) throw new UpstreamError('the size of a Morpho vault could not be read');
  const top = wanted.map((x, i) => ({ ...x, held: (held[i].result ?? 0n) as bigint })).filter((x) => x.held > 0n).sort((x, y) => (y.held > x.held ? 1 : -1)).slice(0, 3);
  return Promise.all(top.map(async (x): Promise<Yield> => {
    const [apy, decimals, label] = await Promise.all([
      readJson(`https://api.morpho.org/${x.v === 1 ? 'v0/vaults-v1' : 'v1/vaults-v2'}/${id}:${x.address}/apy-averages`, 300_000, (b) => (typeof b.data.apy === 'number' ? b.data.apy : NaN)),
      client.readContract({ address: x.asset, abi: LEND_ABI, functionName: 'decimals' }), client.readContract({ address: x.asset, abi: ABI, functionName: 'symbol' })]);
    if (!Number.isFinite(apy)) throw new UpstreamError('api.morpho.org returned no APY');
    return { protocol: 'Morpho', pool: `${plainLabel(x.name || x.symbol)} (${plainLabel(label)})`, chain, apy: apy * 100, how: 'the average of the last hours after the vault fee, without extra reward tokens', size: `${Math.round(Number(x.held) / 10 ** decimals).toLocaleString('en-US')} ${plainLabel(label)} deposited` };
  }));
}

const TONSTAKERS = Address.parse('EQCkWxfyhAkim3g2DjKQQg8T5P4g-Q1-K_jErGcDJZ4i-vqR');

/** Yield of one round, repeated for a year. */
export const compounded = (perRound: number, seconds: number) => ((1 + perRound) ** (YEAR / seconds) - 1) * 100;

async function ton(protocol: string, asset: string): Promise<Answer> {
  if (/\bbemo\b|\bst(?:ton|gram)\b/i.test(`${protocol} ${asset}`)) throw new InputError('bemo and its token stTON are not supported here, so we give no rate for them. On TON we read Tonstakers (tsTON) and the reward of validators.');
  if (protocol.trim() && !/\b(ton\s*stakers?|ton|gram|validat\w*|native|elector|staking|stake)\b/i.test(protocol)) throw new InputError(`"${protocol.trim()}" is not supported on TON. Supported: Tonstakers and validator staking.`);
  if (asset.trim() && !/^(ton|gram|toncoin|tston)$/i.test(asset.trim())) throw new InputError(`"${asset.trim()}" is not supported on TON. Supported: GRAM staking.`);
  return withTon(async (node) => {
    const rounds = await readRounds(node);
    const now = Date.now() / 1000;
    const over = finished(rounds, now);
    const direct = /validat|elector|native/i.test(protocol) && !/stakers/i.test(protocol), done = over && over.stake > 0n ? over : null;
    if (!done && direct) throw new InputError('The contract keeps a finished round only for some hours, and right now it holds none, so the reward of validators cannot be worked out. Ask again in some hours, or ask for Tonstakers.');
    const any = done ?? rounds[0]!, seconds = any.end - any.start;
    const reward = done ? Number(done.rewards) / Number(done.stake) : 0;
    const solo = done ? compounded(reward, 2 * seconds) : null; // a stake works in every second round
    const s = await node.call(TONSTAKERS, 'get_pool_full_data', []);
    const items = Array.from({ length: 12 }, () => s.pop());
    const int = (i: number) => {
      const x = items[i];
      if (x.type !== 'int') throw new UpstreamError('the Tonstakers pool returned an unexpected shape');
      return Number(x.value);
    };
    // Each of the two loan books is [borrowers, round, count, lent, expected back, returned, profit].
    const interest = [7, 8].reduce((sum, i) => {
      const x = items[i];
      if (x.type !== 'tuple' || x.items[3]?.type !== 'int' || x.items[4]?.type !== 'int') throw new UpstreamError('the Tonstakers pool returned an unexpected shape');
      return sum + Number(x.items[4].value - x.items[3].value);
    }, 0) / 2;
    const fee = int(11) / 2 ** 24;
    const pool = int(2);
    const apy = compounded((interest * (1 - fee)) / pool, seconds);
    const price = await gramUsd(node);
    const staked = pool / 1e9;
    const pooled = `Staking GRAM with Tonstakers (tsTON) yields about ${apy.toFixed(2)}% APY now, worked out from the interest its validators owe the pool for the two open rounds, after the pool's ${(fee * 100).toFixed(0)}% fee. The pool holds ${Math.round(staked).toLocaleString('en-US')} GRAM (about ${usd(staked * price)}).`;
    const solid = solo === null ? '' : `Running a validator directly yields about ${solo.toFixed(2)}% APY before costs: the last finished round paid ${(reward * 100).toFixed(4)}% on the stake, and a stake works in only every second round.`;
    return { apy_percent: Math.round((direct && solo !== null ? solo : apy) * 100) / 100, protocol: direct ? 'Validator staking' : 'Tonstakers', pool: direct ? 'GRAM' : 'tsTON', chain: 'ton', method: direct ? 'the reward of the last finished round, before costs' : 'interest due on the two open rounds, after the pool fee', validator_apy_percent: solo === null ? null : Math.round(solo * 100) / 100, ...(direct ? {} : { pool_fee_percent: Math.round(fee * 10000) / 100, pool_size: `${Math.round(staked).toLocaleString('en-US')} GRAM` }), others: [direct ? { protocol: 'Tonstakers', pool: 'tsTON', chain: 'ton', apy_percent: Math.round(apy * 100) / 100 } : { protocol: 'Validator staking', pool: 'GRAM', chain: 'ton', apy_percent: solo === null ? null : Math.round(solo * 100) / 100 }], block: node.block.seqno, source: 'Tonstakers pool and TON elector contracts, read from a liteserver', as_of: new Date().toISOString(),
      answer: (direct ? [solid, pooled] : [pooled, solid]).filter(Boolean).join(' ') + ` ${solo === null ? 'This figure assumes' : 'Both figures assume'} the current rate goes on for a year and is reinvested.` };
  });
}

/** A market that the question names and that we do not read must not be missing in silence. */
export function unread(text: string, have: string[]): string {
  const l = [...new Set((text.match(/\b(?:SparkLend|Spark|Euler|Fluid|Maple|Pendle|Venus|Radiant|Yearn|Benqi|Moonwell|Silo|Kamino|JustLend|Curve|Convex)\b/g) ?? []))].filter((n) => !have.some((h) => h.toLowerCase().includes(n.toLowerCase())));
  return l.length ? ` We do not read ${l.join(' or ')}, so ${l.length > 1 ? 'they are' : 'it is'} not in this comparison.` : '';
}
export async function yields(q: { protocol: string; asset: string; chain: string | null; question?: string }): Promise<Answer> {
  const protocol = q.protocol.replace(/[-_]+/g, ' '); // "aave-v3" and "rocket-pool" are common spellings
  const { asset } = q;
  if (!protocol.trim() && !asset.trim()) throw new InputError('Send "protocol", "asset" or both.');
  if (/\b(?:aave|compound)\s*v?\s*[12]\b/i.test(protocol)) throw new InputError(`"${protocol.trim().slice(0, 40)}" is an older version, and we read only version 3 of Aave and Compound. Their rates are not the same.`);
  const about = `${protocol} ${asset}`;
  const onTon = /\bton\s*stakers?\b|\bbemo\b|\b(ton|gram|toncoin|tston|stton)\b/i.test(about) || findTonAddress(asset) !== null;
  const chain = resolveChain(q.chain, onTon ? 'ton' : about);
  if (chain === 'ton') return ton(protocol, asset);
  const aave = /\baave\b/i.test(protocol);
  const compound = /\bcompound\b/i.test(protocol);
  const onMorpho = /\bmorpho\b/i.test(protocol);
  const onSpark = /\bspark\s*(lend\b|$)/i.test(protocol) && !/^s?usds$/i.test(asset.trim());
  const named = aave || compound || onMorpho || onSpark;
  // "Ethena USDY": the token belongs to another issuer. Its rate is still the thing asked for, and the answer names the right issuer.
  const other = !named && protocol.trim() && asset.trim() && !pickGrowth(protocol, asset, chain).length && GROWTH.some((g) => g.name.test(protocol)) ? GROWTH.find((g) => g.symbol.toUpperCase() === asset.trim().toUpperCase()) : undefined;
  if (other) { const own = await yields({ ...q, protocol: '' }); return { ...own, answer: `${other.symbol} is a token of ${other.label}, and not of ${protocol.trim().slice(0, 40)}. ${own.answer}` }; }
  const staking = aave || compound || onMorpho ? [] : pickGrowth(protocol, asset, chain);
  if (named && !asset.trim()) throw new InputError('Send the "asset" that is lent, such as USDC.');
  if (protocol.trim() && !named && !staking.length && !EVM_ADDRESS.test(asset)) throw new InputError(`"${protocol.trim()}"${asset.trim() ? ` with ${asset.trim()}` : ''} on ${chain} is not supported. Supported: Aave V3 and Compound V3 on EVM chains, Morpho vaults, SparkLend, ${[...new Set(GROWTH.map((g) => g.label))].join(', ')} on Ethereum, Tonstakers on TON, and any ERC-4626 vault by its address.`);
  const share = EVM_ADDRESS.exec(asset)?.[0] as Hex | undefined;
  // A staking token named by itself is a question about staking. Its lending rate is close to zero and would mislead.
  const itself = !protocol.trim() && staking.some((g) => g.symbol.toUpperCase() === asset.trim().toUpperCase() || /^wsteth$/i.test(asset.trim()));
  const open = !protocol.trim() && !!asset.trim() && !itself;
  // Two protocols by name in the question: both are read, and the difference comes first.
  const pair = open ? (['aave', 'compound', 'spark'] as const).filter((w) => new RegExp(`\\b${w}`, 'i').test(q.question ?? '')) : [], versus = pair.length === 2 ? pair : null;
  const lend = versus ? [...versus] : [...(aave || open ? ['aave' as const] : []), ...(compound || open ? ['compound' as const] : []), ...(onSpark ? ['spark' as const] : [])];
  const day = dayIn(q.question ?? '');
  if (day) {
    if (!lend.length) throw new InputError(`We can read the rate of a past day (${day}) only for Aave V3, Compound V3 and SparkLend. The rate of today would be the wrong answer.`);
    const past = await blockBefore(chain, Date.parse(`${day}T23:59:59Z`) / 1000), got = (await Promise.all(lend.map((w) => lending(chain, asset, w, { client: past.client, day })))).filter((x) => x !== null), one = got[0];
    if (!one) throw new InputError(`No supported market for ${asset.trim() || protocol.trim()} on ${chain} on ${day}.`);
    return { status: 'past_rate', apy_percent: Math.round(one.apy * 10000) / 10000, protocol: one.protocol, pool: one.pool, chain, method: one.how, pool_size: one.size, block: Number(past.number), others: got.slice(1).map((y) => ({ protocol: y.protocol, pool: y.pool, chain: y.chain, apy_percent: Math.round(y.apy * 10000) / 10000 })), source: `the protocol's own contract, read from an archive node of ${chain} at block ${past.number}`, as_of: new Date(past.time * 1000).toISOString(),
      answer: `${one.protocol} ${one.pool} on ${chain} paid ${one.apy.toFixed(2)}% APY on ${day}: ${one.how}, read from the contract itself at block ${past.number}${one.size ? ` (${one.size})` : ''}. ${got.length > 1 ? `For comparison, on the same day: ${got.slice(1).map((y) => `${y.protocol} ${y.pool} ${y.apy.toFixed(2)}%`).join('; ')}. ` : ''}The rate moves within a day, so a site that shows a daily average can differ.` } as unknown as Answer;
  }
  const results = await Promise.allSettled([growth(versus ? [] : staking), ...(share && !named ? [vault(chain, share).then((v) => (v ? [v] : []))] : []), ...lend.map(async (w) => [await lending(chain, asset, w)].filter((x) => x !== null)), ...(!versus && (onMorpho || open) ? [morpho(chain, asset)] : [])]);
  const found = results.flatMap((r) => (r.status === 'fulfilled' ? r.value : []));
  const broken = results.find((r) => r.status === 'rejected');
  if (!found.length) {
    if (broken) throw broken.reason;
    throw new InputError(`No supported market for ${asset.trim() || protocol.trim()} on ${chain}.`);
  }
  const [main, ...others] = found, top = found.reduce((a, y) => (y.apy > a.apy ? y : a), main);
  const show = (y: Yield) => `${y.protocol} ${y.pool} on ${y.chain} ${y.apy.toFixed(2)}%`;
  return { apy_percent: Math.round(main.apy * 10000) / 10000, protocol: main.protocol, pool: main.pool, chain: main.chain, method: main.how, pool_size: main.size, others: others.map((y) => ({ protocol: y.protocol, pool: y.pool, chain: y.chain, apy_percent: Math.round(y.apy * 10000) / 10000 })), source: `the protocols' own contracts, read from ${main.chain} nodes${found.some((y) => y.protocol === 'Morpho') ? ', and the Morpho API' : ''}`, as_of: new Date().toISOString(),
    answer: `${versus && others.length === 1 ? main.apy.toFixed(2) === others[0]!.apy.toFixed(2) ? `${main.protocol} and ${others[0]!.protocol} pay the same now, ${main.apy.toFixed(2)}%. ` : `${top.protocol} pays more now: ${top.apy.toFixed(2)}% against ${(top === main ? others[0]! : main).apy.toFixed(2)}% at ${(top === main ? others[0]! : main).protocol}, a difference of ${Math.abs(main.apy - others[0]!.apy).toFixed(2)} percentage points. ` : ''}${main.protocol} ${main.pool} on ${main.chain} yields ${main.apy > 0 && main.apy < 0.0001 ? 'practically 0' : main.apy > 0 && main.apy < 0.01 ? main.apy.toPrecision(2) : main.apy.toFixed(2)}% APY${main.apy >= 0 && main.apy < 0.0001 && lend.length ? ' (the supply rate follows from how much of the pool is borrowed and at what price, and now it comes to almost nothing)' : ''}, ${main.how}${main.size ? ` (${main.size})` : ''}.`
      + (others.length ? `${top === main ? ' That is the highest rate of those that we read.' : ` The highest rate of those that we read is ${show(top)}.`} For comparison: ${others.map(show).join('; ')}.` : '')
      + unread(`${q.question ?? ''} ${q.protocol}`, found.map((y) => y.protocol)) + (broken ? ' Another market could not be read, so the comparison is incomplete.' : '')
      + (found.some((y) => y.protocol === 'Morpho') ? ' Morpho rates are from the Morpho API; everything else is read from the contracts themselves.' : ' It is read from the contracts themselves.') + ` Read at ${new Date().toISOString().slice(0, 16)}Z. The rate changes over time.` };
}
