import { Address, beginCell, type Cell } from '@ton/core';
import { formatUnits, parseAbi, parseUnits, type PublicClient } from 'viem';
import { EVM, EVM_ADDRESS, findTonAddress, resolveChain } from './chains';
import { InputError, UpstreamError } from './errors';
import { ABI, evm, isRevert, MULTICALL, readErc20, resolveToken, type Erc20, type Hex } from './evm';
import { units } from './num';
import { fromQuestion, mechanics, without } from './orders';
import { FACTORIES, POOL_ABI, wrapped } from './pools';
import { TOKENS, tokenBySymbol, isKnownToken } from './tokens';
import { MethodError, parseTonAddress, readJetton, withTon, type Jetton, type Ton } from './ton';
import { conflicts } from './verify';
import type { Answer } from './services';

// The quoters are not marked "view", but they change nothing. Calling them as reads lets Multicall3 merge dozens of quotes into one request.
const QUOTER_ABI = parseAbi([
  'function quoteExactInput(bytes path, uint256 amountIn) view returns (uint256 amountOut, uint160[] sqrtPriceX96AfterList, uint32[] initializedTicksCrossedList, uint256 gasEstimate)',
]);
const QUOTER_V2 = '0x61fFE014bA17989E743c5F6cB21bF9697530B21e' as const;
const PANCAKE_QUOTER = '0xB048Bbc1Ee6b733FFfCFb9e9CeF7375518e25997' as const;
const QUOTER: Record<string, Record<string, Hex>> = {
  ethereum: { 'Uniswap v3': QUOTER_V2, 'PancakeSwap v3': PANCAKE_QUOTER },
  arbitrum: { 'Uniswap v3': QUOTER_V2, 'PancakeSwap v3': PANCAKE_QUOTER },
  optimism: { 'Uniswap v3': QUOTER_V2 },
  polygon: { 'Uniswap v3': QUOTER_V2 },
  base: { 'Uniswap v3': '0x3d4e44Eb1374240CE5F1B871ab261CD16335B76a', 'PancakeSwap v3': PANCAKE_QUOTER, 'Aerodrome Slipstream': '0x254cF9E1E6e233aa1AC962CB9B05b2cfeAaE15b0' },
};
/** Curve's MetaRegistry on Ethereum lists the pools of every Curve registry. */
const CURVE = '0xF98B45FA17DE75FB1aD0e7aFD971b0ca00e379fC' as const;
const CURVE_ABI = parseAbi(['function find_pools_for_coins(address, address) view returns (address[])', 'function get_coin_indices(address, address, address) view returns (int128, int128, bool)']);
const DY_INT = parseAbi(['function get_dy(int128, int128, uint256) view returns (uint256)']);
const DY_UINT = parseAbi(['function get_dy(uint256, uint256, uint256) view returns (uint256)']);
/** Which of the two forms of get_dy a Curve pool has. It never changes, and there are only a few thousand pools. */
const dyForm = new Map<string, unknown>();
const AERO_ABI = parseAbi(['function getAmountOut(uint256, address) view returns (uint256)']);
// The quoters measure gas. These are usual values for pools that do not.
const V2_GAS = 110_000n;
const CURVE_GAS = 200_000n;

/** Uniswap v3 path: token (20 bytes), fee (3 bytes), token, and so on. */
export function encodePath(tokens: string[], fees: number[]): Hex {
  return `0x${tokens.map((t, i) => t.slice(2).toLowerCase() + (i < fees.length ? fees[i].toString(16).padStart(6, '0') : '')).join('')}`;
}

/** How much worse the full size is than a very small trade on the same path. Includes no fee, as both pay it. */
export function impact(smallIn: bigint, smallOut: bigint, amountIn: bigint, out: bigint): number | null {
  if (smallIn === 0n || smallOut === 0n) return null;
  const fair = (Number(smallOut) / Number(smallIn)) * Number(amountIn);
  return Math.max(0, 1 - Number(out) / fair);
}

/** "250,000" and "250,000 USDC" are the same size. The unit is returned so that it can be checked. */
export function parseAmount(text: string): { size: string; unit: string } {
  if (text.length > 80) throw new InputError('"amount" is too long to be a trade size.');
  const [, t = '', scale = '', unit = ''] = /^\s*([\d.,]+)\s*(?:(k|m|b|thousand|million|billion)\b)?\s*((?:[A-Za-z₮][A-Za-z₮0]*)?)\s*$/i.exec(text) ?? [];
  // "1,5" and "1.234,50" are the European way to write 1.5 and 1234.50. "1,500" stays one thousand five hundred.
  const n = /^[1-9]\d{0,2}(,\d{3})+(\.\d+)?$/.test(t) ? t.replace(/,/g, '') : /^(?:\d+|\d{1,3}(?:\.\d{3})+),\d+$/.test(t) ? t.replace(/\./g, '').replace(',', '.') : t;
  if (!/^\d+(\.\d+)?$/.test(n) || Number(n) === 0) throw new InputError(`"${text}" is not a trade size.`);
  const zeros = scale ? { t: 3, k: 3, m: 6, b: 9 }[scale[0].toLowerCase()]! : 0;
  const decimals = Math.max(0, (n.split('.')[1]?.length ?? 0) - zeros);
  return { size: zeros ? formatUnits(rawAmount(n, zeros + decimals), decimals) : n, unit };
}

/** viem rounds digits the token does not have. Refuse them, so the quote is for the size that was asked. */
export function rawAmount(size: string, decimals: number): bigint {
  if ((size.split('.')[1] ?? '').replace(/0+$/, '').length > decimals) throw new InputError(`The token has only ${decimals} decimals, so ${size} is not a possible size.`);
  const n = parseUnits(size, decimals);
  if (n >= 2n ** 128n) throw new InputError('The size is larger than any token supply.');
  return n;
}

// A pool that runs out of liquidity stops at one of these prices with part of the input unused.
const MIN_PRICE = 4295128740n;
const MAX_PRICE = 1461446703485210103287273052203988822378723970341n;
/** True when every pool on the path took its whole input. */
export const filled = (prices: readonly bigint[]) => prices.every((p) => p > MIN_PRICE && p < MAX_PRICE);

/** A best route can still be a bad trade, so this comes before the route. */
export const warning = (drop: number | null) => (drop !== null && drop > 0.1 ? `Do not send this order as it is: it is too large for the pools found, and ${(drop * 100).toFixed(0)}% of its value would be lost to price impact. ` : '');

/** Room for the price to move before the trade lands. */
const SLIPPAGE = 0.003;

/** Seven digits are enough to compare quotes. The exact figure stays in "amount_out". */
export function short(t: string): string {
  const [whole, part = ''] = t.split('.');
  const lead = /^0*$/.test(whole) ? /^0*/.exec(part)![0].length : 0;
  const kept = part.slice(0, whole.length >= 7 ? 0 : whole === '0' ? lead + 7 : 7 - whole.length).replace(/0+$/, '');
  return whole.replace(/\B(?=(\d{3})+$)/g, ',') + (kept ? `.${kept}` : '');
}

type Out = { out: bigint; gas: bigint };
/** One pool that can swap a pair. `at` quotes an exact input at the block that was read. */
type Venue = { id: string; label: string; curve?: boolean; at: (n: bigint) => Promise<Out | null> };
type Route = Out & { tokens: Erc20[]; legs: Venue[] };

const name20 = (t: Erc20) => t.symbol ?? t.address;
const show = (r: Route) => `${r.tokens.map(name20).join(' -> ')} (${r.legs.map((l) => l.label).join(', then ')})`;

/** Output of a constant-product pool. `fee` is in basis points. */
export function constantProduct(n: bigint, reserveIn: bigint, reserveOut: bigint, fee: bigint): bigint {
  const paid = n * (10_000n - fee);
  return (paid * reserveOut) / (reserveIn * 10_000n + paid);
}

/** null when the pool does not exist or cannot fill the size. Transport failures are thrown. */
async function orNull<T>(work: Promise<T>): Promise<T | null> {
  try {
    return await work;
  } catch (e) {
    if (isRevert(e)) return null;
    throw e;
  }
}

/** Six quotes in one read. A node stops a read at 50 million gas, and a quote in a nearly empty pool can use most of that. */
const QUOTES_SIZE = 1000;
let asked = 0;
/** Pools whose quotes must be read one by one. */
const heavy = new Set<string>();
/** undefined when the node gave up because of gas: such a pool is too empty to trade in. */
function tooHeavy(e: unknown): undefined {
  if (e instanceof Error && /out of gas|gas required exceeds/i.test(`${e.message} ${(e as { details?: string }).details ?? ''}`)) return undefined;
  throw e;
}

async function venues(client: PublicClient, quotes: PublicClient, alone: PublicClient, chain: string, a: Erc20, b: Erc20, blockNumber: bigint): Promise<Venue[]> {
  const read = (address: Hex, abi: any, functionName: string, args: unknown[] = []) => orNull(client.readContract({ address, abi, functionName, args, blockNumber } as any)) as Promise<any>;
  const id = (dex: string, key: unknown) => `${dex}|${key}|${[a.address, b.address].map((x) => x.toLowerCase()).sort().join()}`;
  const lists = await Promise.all(FACTORIES[chain].map(async (f): Promise<Venue[]> => {
    const quoter = QUOTER[chain][f.name];
    if (quoter) return f.keys.map((key) => ({ id: id(f.name, key), label: f.kind === 'slip' ? `${f.name} ${key}` : `${f.name} ${key / 10000}%`, at: async (n) => {
      const ask = (by: PublicClient) => orNull(by.readContract({ address: quoter, abi: QUOTER_ABI, functionName: 'quoteExactInput', args: [encodePath([a.address, b.address], [key]), n], blockNumber }));
      const pool = `${chain}|${id(f.name, key)}`;
      const r = heavy.has(pool) ? await ask(alone).catch(tooHeavy) : await ask(quotes).catch((e) => { tooHeavy(e); return ask(alone).catch(tooHeavy); });
      if (r === undefined || (r && r[3] > 5_000_000n)) {
        if (heavy.size > 1000) heavy.clear();
        heavy.add(pool);
      }
      return r && r[0] > 0n && filled(r[1]) ? { out: r[0], gas: r[3] } : null;
    } }));
    const pools = await Promise.all(f.keys.map((key) => read(f.address, POOL_ABI[f.kind], f.kind === 'v2' ? 'getPair' : 'getPool', f.kind === 'v2' ? [a.address, b.address] : [a.address, b.address, key === 1])));
    return (await Promise.all(pools.map(async (pool: Hex | null, i): Promise<Venue[]> => {
      if (!pool || /^0x0+$/.test(pool)) return [];
      if (f.kind === 'aero') return [{ id: pool, label: `Aerodrome ${f.keys[i] ? 'stable' : 'volatile'}`, at: async (n) => { const out = await read(pool, AERO_ABI, 'getAmountOut', [n, a.address]); return out ? { out, gas: V2_GAS } : null; } }];
      const [reserves, token0] = await Promise.all([read(pool, ABI, 'getReserves'), read(pool, ABI, 'token0')]);
      if (!reserves || !token0) return [];
      const [x, y] = token0.toLowerCase() === a.address.toLowerCase() ? [reserves[0], reserves[1]] : [reserves[1], reserves[0]];
      return [{ id: pool, label: f.name, at: async (n) => { const out = x > 0n ? constantProduct(n, x, y, 30n) : 0n; return out > 0n ? { out, gas: V2_GAS } : null; } }];
    }))).flat();
  }));
  if (chain === 'ethereum') lists.push(await (async () => {
    const pools = ((await read(CURVE, CURVE_ABI, 'find_pools_for_coins', [a.address, b.address])) ?? []) as Hex[];
    const all = [...new Set(pools)].slice(0, 200);
    if (!all.length) return [];
    // USDC and USDT share more than 100 pools, most of them empty. Read what each one holds in one call and keep the largest.
    const found = await client.multicall({ contracts: all.flatMap((pool): any[] => [{ address: CURVE, abi: CURVE_ABI, functionName: 'get_coin_indices', args: [pool, a.address, b.address] }, { address: b.address, abi: ABI, functionName: 'balanceOf', args: [pool] }]), multicallAddress: MULTICALL, blockNumber, batchSize: 16_384 }) as { result?: any }[];
    const large = all.map((pool, i) => ({ pool, at: found[2 * i].result, held: (found[2 * i + 1].result ?? 0n) as bigint }))
      .filter((p) => p.at && !p.at[2] && p.held > 0n) // "underlying" coins need another function
      .sort((x, y) => (y.held > x.held ? 1 : -1)).slice(0, 6);
    return large.map(({ pool, at, held }): Venue => {
      const dy = (by: PublicClient, abi: any, n: bigint) => orNull(by.readContract({ address: pool, abi, functionName: 'get_dy', args: [at[0], at[1], n], blockNumber }) as Promise<bigint>);
      return { id: pool, label: `Curve ${pool.slice(0, 8)}`, curve: true, at: async (n) => {
        // Old Curve pools burn all the gas when they fail, which would break the other calls of a merged read. So the first quote goes alone.
        const known = dyForm.get(pool);
        let out = known ? await dy(client, known, n) : null;
        for (const abi of known ? [] : [DY_INT, DY_UINT]) {
          out = await dy(alone, abi, n);
          if (out !== null) { dyForm.set(pool, abi); break; }
        }
        return out && out < held ? { out, gas: CURVE_GAS } : null; // get_dy does not check what the pool holds
      } };
    });
  })());
  return lists.flat();
}

/** Ways to divide a size between two routes, in tenths. */
export const parts = (n: bigint) => [1n, 2n, 3n, 4n, 5n, 6n, 7n, 8n, 9n].map((k) => [(n * k) / 10n, n - (n * k) / 10n] as const);

const NATIVE: Record<string, string[]> = { ETH: ['ETH'], POL: ['POL', 'MATIC', 'WPOL', 'WMATIC'] };

async function evmRoute(chain: string, from: string, to: string, size: string): Promise<Answer> {
  if (!QUOTER[chain]) throw new InputError(`Routes on ${chain} are not supported. Supported: ton, ${Object.keys(QUOTER).join(', ')}.`);
  const mine = `route${++asked}`;
  const client = evm(chain, undefined, mine, 16_384);
  const quotes = evm(chain, undefined, mine, QUOTES_SIZE);
  const alone = evm(chain, undefined, mine);
  const native = EVM[chain].symbol;
  const wrap = wrapped(chain);
  const real = (t: string) => ((NATIVE[native] ?? []).includes(t.trim().toUpperCase()) ? wrap : t);
  const [block, gasPrice] = await Promise.all([client.getBlock(), client.getGasPrice()]);
  const [a, b] = await Promise.all([from, to].map((t) => readErc20(client, resolveToken(chain, real(t)), block.number)));
  if (a.address === b.address) throw new InputError('The two tokens are the same.');
  const amount = rawAmount(size, a.decimals);
  const small = amount / 1000n || 1n;
  const known = new Map<string, Promise<Venue[]>>(); // the same pair is needed more than once
  const find = (x: Erc20, y: Erc20) => {
    const key = `${x.address}${y.address}`.toLowerCase();
    if (!known.has(key)) known.set(key, venues(client, quotes, alone, chain, x, y, block.number));
    return known.get(key)!;
  };

  /** Quotes of every pool of a pair, best first. */
  const leg = async (x: Erc20, y: Erc20, n: bigint) => {
    const list = await find(x, y);
    const quoted = (await Promise.all(list.map(async (v) => ({ v, q: await v.at(n) })))).flatMap((r) => (r.q ? [{ v: r.v, ...r.q }] : []));
    // Anyone can open a Curve pool, and some hold coins with an unusual price. Keep one only when its price for a small size fits the other exchanges.
    const curves = quoted.filter((r) => r.v.curve);
    if (curves.length && curves.length < quoted.length) {
      const probe = n / 1000n || 1n;
      const rate = async (r: { v: Venue }) => (await r.v.at(probe))?.out ?? 0n;
      const usual = (await Promise.all(quoted.filter((r) => !r.v.curve).map(rate))).reduce((m, x) => (x > m ? x : m), 0n);
      const odd = await Promise.all(curves.map(async (r) => usual > 0n && (await rate(r)) > (usual * 102n) / 100n));
      curves.forEach((r, i) => odd[i] && quoted.splice(quoted.indexOf(r), 1));
    }
    return quoted.sort((p, q) => (q.out > p.out ? 1 : -1));
  };
  /** The two best pools of a pair as one step of a longer route, when sharing the size between them pays more. */
  const blend = async (quoted: Awaited<ReturnType<typeof leg>>, n: bigint) => {
    const [p, q] = quoted;
    if (!q) return p;
    const both = async (x: bigint, y: bigint): Promise<Out | null> => {
      const [one, two] = await Promise.all([p.v.at(x), q.v.at(y)]);
      return one && two && { out: one.out + two.out, gas: one.gas + two.gas };
    };
    const tried = (await Promise.all(parts(n).map(async ([x, y], i) => ({ k: BigInt(i + 1), r: await both(x, y) })))).flatMap((t) => (t.r ? [{ k: t.k, ...t.r }] : []));
    const best = tried.sort((x, y) => (y.out > x.out ? 1 : -1))[0];
    if (!best || best.out * 10_000n <= p.out * 10_003n) return p;
    const v: Venue = { id: `${p.v.id}+${q.v.id}`, label: `${best.k * 10n}% ${p.v.label} and ${100n - best.k * 10n}% ${q.v.label}`, at: (m) => both((m * best.k) / 10n, m - (m * best.k) / 10n) };
    return { v, out: best.out, gas: best.gas };
  };
  const others = [...new Set([wrap, ...['USDC', 'USDT'].map((s) => TOKENS[chain][s] as Hex)])].filter((m) => m && ![a.address, b.address].some((x) => x.toLowerCase() === m.toLowerCase()));
  const [direct, through, worthLeg] = await Promise.all([
    leg(a, b, amount),
    Promise.all(others.map(async (address) => {
      const [m, first] = await (async () => { const t = await readErc20(client, address, block.number); return [t, await leg(a, t, amount)] as const; })();
      if (!first.length) return [];
      const step = await blend(first, amount);
      return (await leg(m, b, step.out)).filter((r) => !step.v.id.split('+').includes(r.v.id)).slice(0, 4).map((r): Route => ({ tokens: [a, m, b], legs: [step.v, r.v], out: r.out, gas: step.gas + r.gas }));
    })),
    // Gas is paid in the native coin. Turn it into the bought token so that routes are compared fairly.
    b.address.toLowerCase() === wrap.toLowerCase() ? null : leg({ address: wrap, decimals: 18, symbol: native }, b, 10n ** 16n),
  ]);
  const unit = 10n ** 16n;
  const worth = worthLeg === null ? unit : worthLeg[0]?.out ?? null; // what 0.01 of the native coin buys
  const net = (x: Out) => x.out * unit - x.gas * gasPrice * (worth ?? 0n);
  const all: Route[] = [...direct.map((r): Route => ({ tokens: [a, b], legs: [r.v], out: r.out, gas: r.gas })), ...through.flat()].sort((x, y) => (net(y) > net(x) ? 1 : net(y) < net(x) ? -1 : 0));
  if (!all.length) throw new InputError(`No pool that was read can fill ${size} ${a.symbol} to ${b.symbol} on ${chain}.`);
  const run = async (r: Route, n: bigint): Promise<Out | null> => {
    let out = n;
    let gas = 0n;
    for (const l of r.legs) {
      const q = await l.at(out);
      if (!q) return null;
      out = q.out;
      gas += q.gas;
    }
    return { out, gas };
  };
  const [top, ...rest] = all;

  // Two routes that share no pool do not move each other's price, so their quotes can be added.
  let split: (Out & { other: Route; share: number }) | null = null;
  const pools = (r: Route) => r.legs.flatMap((l) => l.id.split('+'));
  const partners = rest.filter((r) => !pools(r).some((x) => pools(top).includes(x))).slice(0, 2);
  const plans = (await Promise.all(partners.flatMap((other) => parts(amount).map(async ([n, m], i) => {
    const [x, y] = await Promise.all([run(top, n), run(other, m)]);
    return x && y ? { other, share: (i + 1) * 10, out: x.out + y.out, gas: x.gas + y.gas } : null;
  })))).filter((x) => x !== null).sort((x, y) => (net(y) > net(x) ? 1 : -1));
  const gain = plans[0] ? net(plans[0]) - net(top) : 0n;
  if (gain > 0n && gain * 10_000n > (net(top) < 0n ? -net(top) : net(top)) * 3n) split = plans[0]; // smaller gains are noise
  /** The chosen plan at another size. */
  const scaled = async (n: bigint): Promise<Out | null> => {
    if (!split) return run(top, n);
    const one = (n * BigInt(split.share)) / 100n;
    const [x, y] = await Promise.all([run(top, one), run(split.other, n - one)]);
    return x && y && { out: x.out + y.out, gas: x.gas + y.gas };
  };

  const text = (n: bigint) => formatUnits(n, b.decimals);
  const near = rest.filter((r) => r !== split?.other && r.out * 2n > top.out).slice(0, 2); // the others are nearly empty pools
  const say = (n: bigint) => `${short(text(n))} ${b.symbol}`;
  const chosen = split ?? top;
  const gasNative = formatUnits(chosen.gas * gasPrice, 18);
  const probe = await scaled(small);
  const total = probe ? impact(small, probe.out, amount, chosen.out) : null;
  const each = Number(text(chosen.out)) / Number(size);
  const as_of = new Date(Number(block.timestamp) * 1000).toISOString();
  const names = [...FACTORIES[chain].map((f) => f.name), ...(chain === 'ethereum' ? ['Curve'] : [])].join(', ');
  // For a size that moves the price a lot, find how much of it the same route takes at a fair price.
  const tries = total !== null && total > 0.02 && probe ? await Promise.all([50n, 25n, 10n, 5n, 2n, 1n].map(async (pc) => {
    const n = (amount * pc) / 100n;
    const q = await scaled(n);
    return q && (impact(small, probe.out, n, q.out) ?? 1) <= 0.01 ? n : null;
  })) : [];
  const fair = tries.find((n) => n !== null) ?? null;
  const least = (chosen.out * BigInt(Math.round((1 - SLIPPAGE) * 10_000))) / 10_000n;
  const advice = total === null || total <= 0.02 ? ''
    : fair ? ` About ${short(formatUnits(fair, a.decimals))} ${a.symbol} fits this route with at most 1% price impact, so trade in parts of that size and let the pools refill in between, or ask an aggregator or a market maker for the full size.`
      : ' Ask an aggregator or a market maker for the full size: these pools are too small even for 1% of it.';
  const fees = [a, b].filter((t) => !isKnownToken(chain, t.address)).map(name20).join(' and ');
  const plan = split ? `split the order: ${split.share}% through ${show(top)}, and ${100 - split.share}% through ${show(split.other)}` : `send it all through ${show(top)}`;
  return { route: split ? `${split.share}% ${show(top)}; ${100 - split.share}% ${show(split.other)}` : show(top), split: !!split, chain, token_in: a.address, token_out: b.address, amount_in: size, amount_out: text(chosen.out), price: each, price_impact_percent: total === null ? null : Math.round(total * 1e6) / 1e4, gas_native: gasNative,
    single_route: { route: show(top), amount_out: text(top.out) }, alternatives: rest.slice(0, 4).map((x) => ({ route: show(x), amount_out: text(x.out) })), routes_checked: all.length, block: Number(block.number), source: `${names} contracts on ${chain}, read through PublicNode`, as_of,
    min_amount_out: text(least), fair_size: fair ? formatUnits(fair, a.decimals) : null,
    answer: `${warning(total)}Best route found for ${short(size)} ${a.symbol} into ${b.symbol} on ${chain}: ${plan}. Expected output: ${say(chosen.out)} (${each.toPrecision(6)} ${b.symbol} per ${a.symbol}) after pool fees.${total === null ? '' : ` Price impact: ${(total * 100).toFixed(3)}%, or ${(total * 10_000).toFixed(1)} basis points.`} Gas: about ${Number(gasNative).toPrecision(3)} ${native}${['ethereum', 'polygon'].includes(chain) ? '' : ', without the layer 1 data fee'}.`
      + advice
      + (fees ? ` ${fees} is not on the known-token list. If it takes a fee on each transfer, the output will be lower than quoted.` : '')
      + (split ? ` The split pays more than the best single route, which returns ${say(top.out)}.` : '')
      + (near.length ? ` ${split ? 'Other single routes' : 'Next best'}: ${near.map((r) => `${show(r)} returns ${say(r.out)}`).join('; ')}.` : rest.some((r) => r !== split?.other) ? ' The other pools found return less than half of that.' : split ? '' : ' No other pool can fill it.')
      + ` To limit slippage, set the minimum output to ${say(least)} (${SLIPPAGE * 100}% below the quote) and send the trade through a private transaction service, because a large public swap can be front-run. Quote again just before you trade.`
      + ` Checked: ${all.length} routes through one or two pools of ${names}, ${worth === null ? 'without gas' : 'compared after gas'}, at block ${block.number} (${as_of}). Not checked: other exchanges, private market makers, and splits over more than two routes.` };
}

// ---------------------------------------------------------------- TON

const DEDUST_FACTORY = Address.parse('EQBfBWT7X2BHg9tXAxzhz2aKiNTU1tpt5NsiK0uSDW_YAJ67');
/** STON.fi's id for the native coin. */
const ZERO = 'EQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAM9c';

type Asset = Jetton | null; // null is the native coin
const asset = (a: Asset): Cell => (a === null ? beginCell().storeUint(0, 4) : beginCell().storeUint(1, 4).storeInt(a.master.workChain, 8).storeBuffer(a.master.hash)).endCell();
const name = (a: Asset) => (a === null ? 'GRAM' : a.symbol ?? a.master.toString());
const places = (a: Asset) => a?.decimals ?? 9;

export type TonQuote = { venue: string; hops: string[]; out: bigint; source: 'chain' | 'api'; impact: number | null };

/**
 * DeDust is read from its contracts. Its public API served reserves that were out of date on 2026-12-28:
 * it offered 146 USDT for 100 GRAM when the pool on chain paid about 71.
 */
async function dedustLeg(ton: Ton, a: Asset, b: Asset, amount: bigint): Promise<{ out: bigint; impact: number | null; partial?: boolean } | null> {
  const found = await Promise.allSettled([0n, 1n].map(async (kind) => {
    const pair = [asset(a), asset(b)];
    // The factory wants the assets in its own order, and only one order has a live pool.
    for (const [x, y] of [pair, [pair[1], pair[0]]]) {
      const pool = (await ton.call(DEDUST_FACTORY, 'get_pool_address', [{ type: 'int', value: kind }, { type: 'slice', cell: x }, { type: 'slice', cell: y }])).readAddress();
      if (!(await ton.isActive(pool))) continue;
      const estimate = async (size: bigint) => {
        const s = await ton.call(pool, 'estimate_swap_out', [{ type: 'slice', cell: asset(a) }, { type: 'int', value: size }]);
        s.pop(); // the asset paid out
        return s.readBigNumber();
      };
      try {
        const out = await estimate(amount);
        if (out <= 0n) return null;
        const small = amount / 1000n;
        const probe = small > 0n ? await estimate(small).catch(() => 0n) : 0n; // the quote stands without it
        return { out, impact: impact(small, probe, amount, out) };
      } catch (e) {
        if (e instanceof MethodError) continue; // an empty pool
        throw e;
      }
    }
    return null;
  }));
  const quotes = found.flatMap((x) => (x.status === 'fulfilled' && x.value ? [x.value] : []));
  const broken = found.find((x) => x.status === 'rejected');
  if (!quotes.length && broken) throw broken.reason;
  const best = quotes.sort((x, y) => (y.out > x.out ? 1 : -1))[0];
  return best ? { ...best, partial: !!broken } : null;
}

async function stonLeg(a: Asset, b: Asset, amount: bigint): Promise<{ out: bigint; impact: number | null } | null> {
  const id = (x: Asset) => (x === null ? ZERO : x.master.toString());
  const url = `https://api.ston.fi/v1/swap/simulate?offer_address=${id(a)}&ask_address=${id(b)}&units=${amount}&slippage_tolerance=0.01`;
  const res = await fetch(url, { method: 'POST', signal: AbortSignal.timeout(10000) });
  if (res.status === 400 || res.status === 404 || res.status === 422) return null; // no pool, or it cannot fill the size
  if (!res.ok) throw new UpstreamError(`api.ston.fi returned HTTP ${res.status}`);
  const r = await res.json() as { ask_units?: string; price_impact?: string };
  if (!/^\d+$/.test(r.ask_units ?? '')) throw new UpstreamError('api.ston.fi returned no amount');
  if (r.ask_units === '0') return null;
  const i = Number(r.price_impact);
  return { out: BigInt(r.ask_units!), impact: Number.isFinite(i) ? Math.max(0, i) : null };
}

const chained = (x: number | null, y: number | null) => (x === null || y === null ? null : 1 - (1 - x) * (1 - y));

async function tonRoute(from: string, to: string, size: string): Promise<Answer> {
  const nativeName = (t: string) => ['TON', 'TONCOIN', 'GRAM', ''].includes(t.trim().toUpperCase());
  return withTon(async (ton) => {
    const load = async (t: string): Promise<Asset> => {
      if (nativeName(t)) return null;
      const address = findTonAddress(t) ?? tokenBySymbol('ton', t.trim());
      if (!address) throw new InputError(`Unknown token "${t.trim()}" on TON. Send the jetton master address.`);
      return readJetton(ton, parseTonAddress(address));
    };
    const [a, b] = await Promise.all([load(from), load(to)]);
    if (a === null ? b === null : b !== null && a.master.equals(b.master)) throw new InputError('The two tokens are the same.');
    const amount = rawAmount(size, places(a));
    const failures: string[] = [];
    const venue = async (label: string, source: TonQuote['source'], leg: (x: Asset, y: Asset, n: bigint) => Promise<{ out: bigint; impact: number | null; partial?: boolean } | null>): Promise<TonQuote[]> => {
      // One path that fails must not take the other one with it.
      const attempt = async (path: string, work: () => Promise<TonQuote | null>) => {
        try {
          return await work();
        } catch (e) {
          if (e instanceof InputError) throw e;
          failures.push(`${label} (${path})`);
          return null;
        }
      };
      const direct = attempt('one pool', async () => {
        const q = await leg(a, b, amount);
        if (q?.partial) failures.push(`one ${label} pool`);
        return q && { venue: label, hops: [name(a), name(b)], source, out: q.out, impact: q.impact };
      });
      const via = a === null || b === null ? null : attempt('through GRAM', async () => {
        const one = await leg(a, null, amount);
        const two = one && await leg(null, b, one.out);
        if (one?.partial || two?.partial) failures.push(`one ${label} pool on the way through GRAM`);
        return two && { venue: label, hops: [name(a), 'GRAM', name(b)], source, out: two.out, impact: chained(one.impact, two.impact) };
      });
      return (await Promise.all([direct, via])).filter((x) => x !== null);
    };
    const all = (await Promise.all([venue('STON.fi', 'api', stonLeg), venue('DeDust', 'chain', (x, y, n) => dedustLeg(ton, x, y, n))])).flat().sort((x, y) => (y.out > x.out ? 1 : -1));
    if (!all.length) {
      if (failures.length) throw new UpstreamError(`${failures.join(' and ')} could not be read`);
      throw new InputError(`Neither STON.fi nor DeDust can fill ${size} ${name(a)} to ${name(b)}.`);
    }
    const [top, ...rest] = all;
    const text = (x: TonQuote) => `${x.hops.join(' -> ')} on ${x.venue}`;
    const out = (x: TonQuote) => units(x.out, places(b));
    const as_of = new Date().toISOString();
    return { route: text(top), venue: top.venue, chain: 'ton', token_in: a?.master.toString() ?? 'native', token_out: b?.master.toString() ?? 'native', amount_in: size, amount_out: out(top), price_impact_percent: top.impact === null ? null : Math.round(top.impact * 1e6) / 1e4,
      alternatives: rest.map((x) => ({ route: text(x), amount_out: out(x) })), routes_checked: all.length, not_checked: failures, block: top.source === 'chain' ? ton.block.seqno : null, source: top.source === 'chain' ? 'DeDust contracts on chain' : 'STON.fi swap simulation', as_of,
      answer: `${warning(top.impact)}The best route found to swap ${size} ${name(a)} into ${name(b)} on TON is ${text(top)}. The pools quote about ${out(top)} ${name(b)} after pool fees (${as_of}).${top.impact === null ? '' : ` The price impact of this size is ${(top.impact * 100).toFixed(3)}%.`}`
        + (rest.length ? ` The alternative, ${text(rest[0])}, returns ${out(rest[0])}.` : '')
        + (failures.length ? ` ${failures.join(' and ')} could not be read, so the comparison is incomplete.` : ' STON.fi and DeDust were compared.')
        + ` Network fees are extra${top.hops.length > 2 ? ', and a route with two pools pays them twice' : ''}. DeDust is read from its contracts, because its public API can lag behind them. Splitting the order was not checked.` };
  });
}

export async function route(q: { from: string; to: string; amount: string; chain: string | null; question?: string | null }): Promise<Answer> {
  if (!q.from.trim() || !q.to.trim()) throw new InputError('Send "from" and "to" tokens.');
  if (!q.amount.trim()) throw new InputError('Missing "amount", the trade size.');
  const asked = (q.question ?? '').slice(0, 4000);
  const { size, unit } = parseAmount(q.amount);
  const subject = [q.from, q.to].filter((t) => findTonAddress(t) || EVM_ADDRESS.test(t)).join(' ') || ([q.from, q.to].some((t) => /^(ton|gram|toncoin)$/i.test(t.trim())) ? 'ton' : '');
  const chain = resolveChain(q.chain, subject);
  const plain = (t: string) => (t.trim().toUpperCase() === 'WETH' ? 'ETH' : t);
  if (unit && conflicts(chain, plain(unit), plain(q.from))) throw new InputError(`The size is in ${unit}, but the token to sell is ${q.from}.`);
  const told = asked ? fromQuestion(asked, q.from, q.to, q.amount) : null; if (told) return told;
  try {
    const a = await (chain === 'ton' ? tonRoute(q.from, q.to, size) : evmRoute(chain, q.from, q.to, size)), more = asked ? mechanics(asked, q.from, q.amount) : '';
    return more ? { ...a, answer: `${a.answer} ${more}` } : a;
  } catch (e) {
    const plain = e instanceof InputError && /^Unknown token/.test(e.message) && asked ? without(asked, q.from, q.to, q.amount, chain) : null; if (plain) return plain; throw e;
  }
}
