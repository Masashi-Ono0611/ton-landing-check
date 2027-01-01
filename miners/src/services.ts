import { FACTORIES, POOL_ABI } from './pools';
import { Address, type Cell } from '@ton/core';
import { BlockNotFoundError, formatGwei, formatUnits, parseAbi, type PublicClient } from 'viem';
import { EVM, EVM_ADDRESS, findTonAddress, resolveChain } from './chains';
import { InputError, UpstreamError } from './errors';
import { ABI, evm, nodeOf, isRevert, readErc20, resolveOwner, resolveToken, type Erc20, type Hex } from './evm';
import { parseName, walletOf } from './names';
import { units } from './num';
import { jettonBalance, MethodError, parseTonAddress, readJetton, withTon, type Jetton, type Ton } from './ton';
import { isBridged, isStable, TOKENS, tokenByName, tokenBySymbol } from './tokens';

export type Answer = Record<string, unknown>;

/** The native coin was renamed from Toncoin (TON) to GRAM in 2026. */
const TON_COIN = 'GRAM';
const TON_NATIVE_NAMES = new Set(['', 'ton', 'toncoin', 'gram']);
const TON_SOURCE = 'TON liteserver (direct node read)';
const evmSource = (chain: string) => `${chain} JSON-RPC via ${nodeOf(chain)}`;

export function tonMeta(ton: Ton) {
  return { chain: 'ton', block: ton.block.seqno, source: TON_SOURCE, as_of: new Date().toISOString() };
}

export async function evmMeta(client: PublicClient, chain: string) {
  const b = await client.getBlock();
  return { number: b.number, meta: { chain, block: Number(b.number), source: evmSource(chain), as_of: new Date(Number(b.timestamp) * 1000).toISOString() } };
}

export function tonToken(text: string): Address {
  const found = findTonAddress(text) ?? tokenBySymbol('ton', text.trim());
  if (!found) throw new InputError(`Unknown token "${text.trim()}" on TON. Send the jetton master address.`);
  return parseTonAddress(found);
}

// ---------------------------------------------------------------- balance

export async function balance(q: { address: string; chain: string | null; token: string }): Promise<Answer> {
  if (!q.address.trim()) throw new InputError('Missing "address".');
  const name = findTonAddress(q.address) ? null : parseName(q.address);
  const chain = resolveChain(q.chain, name ? 'ton' : q.address);
  if (name && chain !== 'ton') throw new InputError(`${name.shown} is a name on TON, not on ${chain}. Ask with chain "ton".`);
  const token = q.token.trim();

  if (chain === 'ton') {
    const text = findTonAddress(q.address);
    if (!text && !name) throw new InputError('Send a TON address (EQ…, UQ… or 0:…), a .ton name, a Telegram @username sold on Fragment, or a +888 number.');
    return withTon(async (ton) => {
      const known = name ? await walletOf(ton, name) : null;
      const owner = known?.address ?? parseTonAddress(text!);
      const via = known ? ` ${known.note}` : '';
      if (TON_NATIVE_NAMES.has(token.toLowerCase())) {
        const { balance: b } = await ton.state(owner);
        const amount = units(BigInt(b.coins), 9);
        return { address: owner.toString(), balance: Number(amount), balance_exact: amount, token_symbol: TON_COIN, ...tonMeta(ton),
          answer: `${owner.toString()} holds ${amount} ${TON_COIN} (formerly Toncoin, TON) on TON at masterchain block ${ton.block.seqno}.${via}` };
      }
      const jetton = await readJetton(ton, tonToken(token));
      const amount = units(await jettonBalance(ton, jetton.master, owner), jetton.decimals);
      const label = jetton.symbol ?? jetton.master.toString();
      return { address: owner.toString(), balance: Number(amount), balance_exact: amount, token_symbol: jetton.symbol, token_address: jetton.master.toString(), ...tonMeta(ton),
        answer: `${owner.toString()} holds ${amount} ${label} on TON at masterchain block ${ton.block.seqno}.${via}` };
    });
  }

  const client = evm(chain);
  const owner = await resolveOwner(chain, EVM_ADDRESS.exec(q.address)?.[0] ?? q.address);
  const { number, meta } = await evmMeta(client, chain);
  const native = EVM[chain].symbol;
  if (!token || token.toUpperCase() === native || (native === 'POL' && token.toUpperCase() === 'MATIC')) {
    const amount = units(await client.getBalance({ address: owner, blockNumber: number }), 18);
    return { address: owner, balance: Number(amount), balance_exact: amount, token_symbol: native, ...meta,
      answer: `${owner} holds ${amount} ${native} on ${chain} at block ${number}.` };
  }
  const erc20 = await readErc20(client, resolveToken(chain, token), number);
  const raw = await client.readContract({ address: erc20.address, abi: ABI, functionName: 'balanceOf', args: [owner], blockNumber: number });
  const amount = units(raw, erc20.decimals);
  return { address: owner, balance: Number(amount), balance_exact: amount, token_symbol: erc20.symbol, token_address: erc20.address, ...meta,
    answer: `${owner} holds ${amount} ${erc20.symbol ?? erc20.address} on ${chain} at block ${number}.` };
}

// ---------------------------------------------------------------- supply

/** `token` may be one string naming both the token and its chain, e.g. "USDT on TON". */
export async function supply(q: { token: string; chain: string | null }): Promise<Answer> {
  const text = q.token.trim();
  if (!text) throw new InputError('Missing "token".');
  const chain = resolveChain(q.chain, text);
  // "on Arbitrum" names the place, not the token ARB.
  const subjectText = text.replace(/\b(on|in)\s+(the\s+)?(arbitrum|optimism|op|polygon|avalanche|bnb|bsc|base|ethereum|ton)\b/gi, ' ');
  const subjectWords = subjectText.replace(/₮/g, 'T').split(/[^A-Za-z0-9]+/).filter(Boolean);
  const bySymbol = () => (subjectWords.find((w) => tokenBySymbol(chain, w)) ?? tokenByName(chain, subjectText));

  if (chain === 'ton') {
    const subject = findTonAddress(text) ?? bySymbol();
    if (!subject) throw new InputError('Name a jetton by master address, for example EQCxE6mUtQJKFnGfaROTKOt1lZbDiiX1kCixRv7Nw2Id_sDs. The supply of the native coin is not served.');
    return withTon(async (ton) => {
      const j = await readJetton(ton, tonToken(subject));
      const amount = units(j.supply, j.decimals);
      return { token: j.master.toString(), token_symbol: j.symbol, total_supply: Number(amount), total_supply_exact: amount, decimals: j.decimals, ...tonMeta(ton),
        answer: `The total supply of ${j.symbol ?? 'the jetton'} (${j.master.toString()}) on TON is ${amount} at masterchain block ${ton.block.seqno}.` };
    });
  }

  const subject = EVM_ADDRESS.exec(text)?.[0] ?? bySymbol();
  if (!subject) throw new InputError(`Unknown token "${text}" on ${chain}. Send the contract address.`);
  const client = evm(chain);
  const { number, meta } = await evmMeta(client, chain);
  const t = await readErc20(client, resolveToken(chain, subject), number);
  const raw = await client.readContract({ address: t.address, abi: ABI, functionName: 'totalSupply', blockNumber: number });
  const amount = units(raw, t.decimals);
  return { token: t.address, token_symbol: t.symbol, total_supply: Number(amount), total_supply_exact: amount, decimals: t.decimals, ...meta,
    answer: `The total supply of ${t.symbol ?? 'the token'} (${t.address}) on ${chain} is ${amount} at block ${number}, read at ${new Date().toISOString().slice(0, 16)}Z. This is the supply on ${chain} only. It is the total and not the circulating supply: tokens that the issuer or a lock holds are in it.` };
}

// ---------------------------------------------------------------- gas

/** The base fee follows how full the last block was: at most one eighth up or down per block (EIP-1559). Ethereum only. */
export function nextBaseFee(base: bigint, used: bigint, limit: bigint): bigint {
  const target = limit / 2n;
  if (used === target) return base;
  if (used > target) {
    const up = (base * (used - target)) / target / 8n;
    return base + (up > 0n ? up : 1n);
  }
  return base - (base * (target - used)) / target / 8n;
}

/** Chainlink price feeds in US dollars, all with 8 decimals. `beat` is the time in seconds after which a feed must be written again. */
const COIN_USD: Record<string, { chain: string; feed: `0x${string}`; beat: number }> = {
  ETH: { chain: 'bsc', feed: '0x9ef1B8c0E4F7dc8bF5719Ea496883DC6401d5b2e', beat: 60 },
  BNB: { chain: 'bsc', feed: '0x0567F2323251f0Aab15c8dFb1967E4e8A7D42aeE', beat: 27 },
  POL: { chain: 'bsc', feed: '0x081195B56674bb87b2B92F6D58F7c5f449aCE19d', beat: 600 },
  AVAX: { chain: 'arbitrum', feed: '0x8bf61728eeDCE2F32c456454d87B5d6eD6150208', beat: 86400 },
};
const LAST_ROUND = [{ type: 'function', name: 'latestRoundData', stateMutability: 'view', inputs: [], outputs: [{ type: 'uint80' }, { type: 'int256' }, { type: 'uint256' }, { type: 'uint256' }, { type: 'uint80' }] }] as const;
/** The price of a coin, or null when the feed is late or silent. A gas price without dollars is still a good answer. */
export function usablePrice(round: readonly [bigint, bigint, bigint, bigint, bigint], beat: number, now: number): number | null {
  const age = now / 1000 - Number(round[3]);
  return round[1] > 0n && age > -60 && age < beat + 300 ? Number(round[1]) / 1e8 : null;
}
async function coinUsd(symbol: string): Promise<number | null> {
  const f = COIN_USD[symbol];
  if (!f) return null;
  return evm(f.chain).readContract({ address: f.feed, abi: LAST_ROUND, functionName: 'latestRoundData' }).then((r) => usablePrice(r, f.beat, Date.now()), () => null);
}
/** Small amounts in full digits, not as 1.2e-7. */
export const smallUsd = (n: number) => `$${n.toLocaleString('en-US', { maximumSignificantDigits: 3 })}`;

/** Two block numbers with "to" between them, or null. Two blocks to compare are not a range. */
export function rangeIn(text: string): [bigint, bigint] | null {
  const t = text.trim(), n = String.raw`#?(\d{1,3}(?:,\d{3})+|\d+)(?!,?\d|\.\d)`, to = String.raw`\s*(?:-|–|to|through|until|\.\.+)\s*(?:block )?`, name = String.raw`\bblocks?(?: (?:numbers?|range|heights?))?:?\s+`;
  const m = [`${name}(?:from )?${n}${to}${n}`, `\\bbetween ${name}${n}\\s+and\\s+(?:block )?${n}`, `^${n}${to}${n}$`].map((r) => new RegExp(r, 'i').exec(t)).find((x) => x);
  if (!m || /\b(compare|versus|vs|difference|changed?)\b/i.test(t)) return null;
  // The digits of L2 or EIP-1559 are part of a name.
  if (/\d/.test(t.replace(m[0], '').replace(/\b[a-z]+-?\d+\b/gi, ''))) throw new InputError('There are more numbers than one range of blocks. Ask about one range at a time.');
  const [a, b] = [BigInt(m[1]!.replace(/,/g, '')), BigInt(m[2]!.replace(/,/g, ''))];
  return a < b ? [a, b] : [b, a];
}

/**
 * The network can put the whole question into "block". A sentence that names a block asks about that block,
 * and one that names another time cannot be answered with the price of now. Any other sentence asks for now.
 */
export function blockIn(text: string): string {
  const t = text.trim();
  if (/^((the )?(latest|current)( block)?|now|null|none|n\/a)$/i.test(t)) return '';
  const said = [...t.matchAll(/\bblocks?(?:\s+(?:number|height|no\.?))?\s*#?\s*(\d[\d,]*)\b/gi)].map((m) => m[1]!.replace(/,$/, ''));
  if (/\bblocks?\s+#?(?:\d{1,3}(?:,\d{3})+|\d+)(?!,?\d)\s*(,|and|&|or|vs\.?|versus|with|to|-|–)\s*#?\d/i.test(t)) throw new InputError('This service reads one block, or one range of blocks, at a time.');
  if (said.length > 1 || (said.length && /\b(average|mean|median|between|range|since|from|highest|lowest)\b/i.test(t))) throw new InputError('Give the first and the last number of the range, for example "blocks 19000000 to 19000100", or one block.');
  if (said.length) return said[0]!;
  if (t.split(/\s+/).length < 3) return t;
  if (/\b(was|were|yesterday|ago|last(?! block)|previous|past|average|tomorrow|forecast|(?:19|20)\d\d-\d\d|(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.? \d)/i.test(t)) throw new InputError('This service reads the gas price of now, or of one block by its number. It has no price for another time.');
  return '';
}

/** The full fee of a plain transfer on a rollup: execution, and the share of what it costs to post the data to Ethereum. */
const L1_ORACLE = '0x420000000000000000000000000000000000000F' as const; // GasPriceOracle, on every OP Stack chain
const L1_FEE = [{ type: 'function', name: 'getL1FeeUpperBound', stateMutability: 'view', inputs: [{ type: 'uint256' }], outputs: [{ type: 'uint256' }] }, { type: 'function', name: 'getOperatorFee', stateMutability: 'view', inputs: [{ type: 'uint256' }], outputs: [{ type: 'uint256' }] }] as const;
const PLAIN_TRANSFER_BYTES = 110n; // an unsigned type 2 transfer; the oracle adds the 68 bytes of the signature
async function rollupFee(client: PublicClient, chain: string, price: bigint): Promise<bigint | null> {
  try {
    if (chain === 'arbitrum') { // its gas estimate already holds the posting cost
      const a = '0x000000000000000000000000000000000000dEaD' as const;
      return (await client.estimateGas({ account: a, to: a, value: 0n })) * price;
    }
    const at = { address: L1_ORACLE, abi: L1_FEE } as const;
    const [posting, operator] = await Promise.all([client.readContract({ ...at, functionName: 'getL1FeeUpperBound', args: [PLAIN_TRANSFER_BYTES] }), client.readContract({ ...at, functionName: 'getOperatorFee', args: [21000n] }).catch((e) => { if (isRevert(e)) return 0n; throw e; })]);
    return price * 21000n + posting + operator;
  } catch { return null; } // the price itself is still a good answer
}

/** The first node refuses very old blocks, and the archive node has them. */
const blockAt = (chain: string, blockNumber: bigint) => evm(chain).getBlock({ blockNumber }).catch(() => evm(chain, EVM[chain]!.archive).getBlock({ blockNumber }));
/** The base fee over a range of blocks, which one call to a node can hold up to 1,024 of. */
async function gasOver(chain: Exclude<ReturnType<typeof resolveChain>, 'ton'>, [a, b]: [bigint, bigint]): Promise<Answer> {
  const count = Number(b - a) + 1;
  if (count > 1024) throw new InputError(`This is a range of ${count.toLocaleString('en-US')} blocks. This service reads up to 1,024 at once.`);
  const client = evm(chain), head = await client.getBlockNumber({ cacheTime: 0 });
  if (b > head) throw new InputError(`${chain} has no block ${b} yet. The latest is ${head}.`);
  const want = { blockCount: count, blockNumber: b, rewardPercentiles: [] };
  const whole = async (node: PublicClient) => { // the list holds one more: the fee of the block after the range
    const h = await node.getFeeHistory(want);
    if (h.oldestBlock !== a || h.baseFeePerGas.length < count) throw new UpstreamError('the node gave another range of blocks');
    return h.baseFeePerGas.slice(0, count);
  };
  // The first node keeps this list for recent blocks only, so older ranges come from the archive node.
  let source = evmSource(chain);
  const [first, last, read] = await Promise.all([blockAt(chain, a), blockAt(chain, b),
    count <= 2 ? null : whole(client).catch(() => { source = `${chain} JSON-RPC via dRPC and PublicNode`; return whole(evm(chain, EVM[chain]!.archive)); }).catch(() => null)]);
  if (first.baseFeePerGas == null || last.baseFeePerGas == null) throw new InputError(`Block ${first.baseFeePerGas == null ? a : b} on ${chain} has no base fee.`);
  const g = (wei: bigint) => Number(formatGwei(wei)), at = (n: bigint) => new Date(Number(n) * 1000).toISOString(), span = `blocks from ${a} to ${b} on ${chain} (${at(first.timestamp)} to ${at(last.timestamp)})`;
  const ends = { first_gwei: g(first.baseFeePerGas), last_gwei: g(last.baseFeePerGas), blocks: count, from_block: Number(a), to_block: Number(b), unit: 'gwei', chain, as_of: at(last.timestamp) };
  const fees = count <= 2 ? [first.baseFeePerGas, last.baseFeePerGas].slice(0, count) : read;
  if (!fees) return { gas_price_gwei: null, base_fee_gwei: null, average_gwei: null, ...ends, source: evmSource(chain), answer: `For the ${count} ${span} only the two ends could be read: the base fee was ${formatGwei(first.baseFeePerGas)} gwei in the first block and ${formatGwei(last.baseFeePerGas)} gwei in the last one. The public nodes did not give the blocks between them, so there is no average here.` };
  const sorted = [...fees].sort((x, y) => (x < y ? -1 : x > y ? 1 : 0)), low = sorted[0]!, high = sorted[count - 1]!, where = (x: bigint) => Number(a) + fees.indexOf(x);
  // Half a wei must not get lost on chains where the fee is a few wei.
  const share = (sum: bigint, n: number) => Number((Number(sum) / n / 1e9).toPrecision(12)), text = (x: number) => x.toLocaleString('en-US', { maximumFractionDigits: 12, useGrouping: false });
  const mean = share(fees.reduce((x, y) => x + y, 0n), count), mid = count % 2 ? g(sorted[(count - 1) / 2]!) : share(sorted[count / 2 - 1]! + sorted[count / 2]!, 2);
  return { gas_price_gwei: mean, base_fee_gwei: mean, average_gwei: mean, median_gwei: mid, lowest_gwei: g(low), lowest_block: where(low), highest_gwei: g(high), highest_block: where(high), ...ends, source,
    answer: `Over the ${count} ${span} the base fee was ${text(mean)} gwei on average, with a median of ${text(mid)} gwei. The lowest was ${formatGwei(low)} gwei in block ${where(low)}, the highest ${formatGwei(high)} gwei in block ${where(high)}. It began at ${formatGwei(fees[0]!)} and ended at ${formatGwei(fees[count - 1]!)}. Tips are not included, and each block counts the same.` };
}

/** Two to five single blocks that a sentence names: "at block 100, and at block 200", "blocks 100, 150 and 200". A range is not such a list. */
export function blocksIn(text: string): bigint[] | null {
  const n = String.raw`#?(?:\d{1,3}(?:,\d{3})+|\d+)(?!,?\d|\.\d|\s?k?\s*(?:units? of )?gas\b|\s?(?:g?wei|eth|usd|%))`;
  // "Between blocks A and B, how did the base fee change?" asks for the two ends, and not for what lies between them.
  const ends = new RegExp(`\\b(?:between|from)\\s+blocks?\\s+(${n})\\s+(?:and|to)\\s+(?:block\\s+)?(${n})`, 'gi'), pairs = [...text.matchAll(ends)]; if (pairs.length === 1 && /\b(?:chang\w*|differ\w*|ris\w+|rose|f[ae]ll\w*|increas\w*|decreas\w*|higher|lower)\b/i.test(text) && !/\b(?:average|mean|median|highest|lowest|peak\w*|max\w*|min\w*|each|every|all)\b/i.test(text)) { const two = pairs[0]!.slice(1, 3).map((x) => BigInt(x!.replace(/[#,]/g, ''))); if (two[0] !== two[1]) return two; }
  if (/\b(?:average|mean|median|range|highest|lowest|through|until)\b/i.test(text) || new RegExp(`\\bblocks?\\s+${n}\\s*(?:-|–|to|\\.\\.+)\\s*(?:block )?${n}|\\bbetween\\s+blocks?\\b|${n}\\s*(?:-|–|\\.\\.+)\\s*#?\\d`, 'i').test(text)) return null;
  const all = [...text.matchAll(new RegExp(`\\bblocks?(?:\\s+(?:numbers?|heights?|no\\.?))?:?\\s*(${n}(?:\\s*(?:,\\s*and|,|and|&|or|vs\\.?|versus|with)\\s+(?:block )?${n})*)`, 'gi'))].flatMap((m) => m[1]!.match(new RegExp(n, 'g'))!).map((x) => BigInt(x.replace(/[#,]/g, '')));
  const one = [...new Set(all)]; return one.length > 1 && one.length < 6 ? one : null;
}
async function gasOf(chain: Exclude<ReturnType<typeof resolveChain>, 'ton'>, list: bigint[], units: bigint | null): Promise<Answer> {
  const all = await Promise.all(list.map((n) => blockAt(chain, n).catch((e) => { if (e instanceof BlockNotFoundError) throw new InputError(`${chain} has no block ${n} yet.`); throw e; })));
  const g = (wei: bigint) => Number(formatGwei(wei)), at = (n: bigint) => new Date(Number(n) * 1000).toISOString(), bare = all.findIndex((b) => b.baseFeePerGas == null);
  if (bare >= 0) throw new InputError(`Block ${list[bare]} on ${chain} has no base fee.`);
  const fee = all.map((b) => b.baseFeePerGas!), first = fee[0]!, last = fee.at(-1)!, change = first === 0n || list.length !== 2 ? null : (Number(last) / Number(first) - 1) * 100;
  return { gas_price_gwei: null, blocks: all.map((b, i) => ({ block: Number(b.number), base_fee_gwei: g(fee[i]!), as_of: at(b.timestamp), ...(units === null ? {} : { transaction_cost_native: formatUnits(fee[i]! * units, 18) }) })), unit: 'gwei', chain, source: evmSource(chain), as_of: at(all.at(-1)!.timestamp),
    answer: `On ${chain} the base fee was ${all.map((b, i) => `${formatGwei(fee[i]!)} gwei in block ${b.number} (${at(b.timestamp)})`).join(' and ')}.${change === null || first === last ? '' : ` From block ${list[0]} to block ${list.at(-1)} that is ${change > 0 ? 'up' : 'down'} ${Math.abs(change).toFixed(Math.abs(change) < 1 ? 2 : 1)}%, a change of ${last > first ? '+' : '-'}${formatGwei(last > first ? last - first : first - last)} gwei.`}${units === null ? '' : ` ${Number(units).toLocaleString('en-US')} gas cost ${all.map((b, i) => `${formatUnits(fee[i]! * units, 18)} ${EVM[chain].symbol} in block ${b.number}`).join(' and ')}.`} Tips are not included.` };
}

/** The usual gas of an action that a question names in words. The real use differs, and the answer says that it is an example. */
const USUAL: [RegExp, bigint, string][] = [[/\bswaps?\b/i, 150_000n, 'a simple swap on one Uniswap pool'], [/\b(?:ERC-?20|USDC|USDT|DAI|token)\b[^.?!]{0,20}\b(?:transfers?|send(?:ing)?)\b|\b(?:transfers?|send(?:ing)?)\b[^.?!]{0,20}\b(?:ERC-?20|USDC|USDT|DAI|tokens?)\b/i, 65_000n, 'a token transfer'], [/\bmint(?:ing)?\b[^.?!]{0,20}\bNFTs?\b|\bNFTs?\b[^.?!]{0,20}\bmint/i, 120_000n, 'minting one NFT']];
export const usualGas = (s: string): { units: bigint; what: string } | null => { if (/\b(?:exclud\w+|except|without|other than|not|hops?|pools|multi\S*|batch\w*)\b/i.test(s)) return null; const m = USUAL.find(([re]) => re.test(s)); return m ? { units: m[1], what: m[2] } : null; };

/** The amount of gas that a question names: "190,000 gas", "gas limit 190000" or "190k gas". */
export function gasUnits(s: string): bigint | null {
  const m = /(?<![\d.,-])(\d{1,3}(?:,\d{3})+|\d{4,9}|\d{2,4}(?=\s?k\b))\s?(k)?\s*(?:units? of )?gas\b(?!\s*price)/i.exec(s) ?? /\bgas(?:\s*(?:limit|used|units?)\s*(?:of|is|=|:)?|\s*(?:of|is|=|:))\s*(\d{1,3}(?:,\d{3})+|\d{5,9}|\d{2,4}(?=\s?k\b))(?![\d.,]*\d)\s?(k\b)?(?!\s*[gm]?wei)/i.exec(s); if (!m) return null;
  const n = BigInt(m[1]!.replace(/,/g, '')) * (m[2] ? 1000n : 1n); return n >= 21_000n && n <= 100_000_000n ? n : null;
}

/** "three revisions consuming 52000 gas apiece": how many. */
export function eachGas(s: string): number | null {
  const N = ['two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve'], m = new RegExp(String.raw`(?<![\d.,-])\b(${N.join('|')}|\d{1,4})\s+(?:[a-z]+\s+){0,2}?[a-z]+s\s+(?:consuming|using|costing|burning|needing|that\s+(?:each\s+)?(?:use|consume|need|cost)|of|at|with)\s+(?:about\s+)?\d[\d,]*\s?k?\s*(?:units? of )?gas\s+(?:apiece|each)\b`, 'i').exec(s); if (!m) return null;
  const n = N.indexOf(m[1]!.toLowerCase()) >= 0 ? N.indexOf(m[1]!.toLowerCase()) + 2 : Number(m[1]); return n >= 2 ? n : null;
}
export async function gas(q: { chain: string; block?: string; question?: string }): Promise<Answer> {
  if (!q.chain.trim()) throw new InputError('Missing "chain".');
  const chain = resolveChain(q.chain, '');
  const several = blocksIn(q.block ?? '');
  if (several && chain !== 'ton') return gasOf(chain, several, gasUnits(q.block ?? ''));
  const few = chain === 'ton' && /^\s*\d[\d,]* gas\s*$/.test(q.block ?? ''), range = few ? null : rangeIn(q.block ?? '');
  if (range && range[0] !== range[1] && chain !== 'ton') return gasOver(chain, range);
  const told = range ? null : gasUnits(q.block ?? ''), usual = range || told !== null ? null : usualGas(q.block ?? ''), units = told ?? usual?.units ?? null, named = few ? '' : range ? String(range[0]) : told !== null && (q.block ?? '').trim().split(/\s+/).length < 3 ? '' : blockIn(q.block ?? '');
  if (named && !/^#?(\d+|\d{1,3}(,\d{3})+)$/.test(named)) throw new InputError(`"${q.block}" is not a block number.`);
  const wanted = named.replace(/[,#]/g, '');
  if (chain === 'ton') {
    const some = /^\s*(\d[\d,]*) gas\s*$/.exec(q.block ?? '')?.[1]?.replace(/,/g, '') ?? (units === null ? null : String(units));
    if (wanted && !some) throw new InputError('On TON the gas price is a network parameter, not a per-block fee. Ask without "block".');
    return withTon(async (ton) => {
      const { config } = await ton.client.getConfig(ton.block);
      const cell = config.get(21); // gas prices of the basechain, where user contracts live
      if (!cell) throw new UpstreamError('TON config parameter 21 is missing');
      const perGas = Number((Number(readGasPrice(cell)) / 65536).toFixed(6));
      const cost = some ? (Number(some) * Number(readGasPrice(cell))) / 65536 / 1e9 : null;
      return { gas_price_gwei: perGas, unit: `nano${TON_COIN} per gas unit`, ...(cost === null ? {} : { gas_units: Number(some), cost_gram: Number(cost.toPrecision(8)) }), ...tonMeta(ton),
        answer: `${cost === null ? '' : `${Number(some).toLocaleString('en-US')} gas units cost ${Number(cost.toPrecision(8))} ${TON_COIN}. `}Gas on TON costs ${perGas} nano${TON_COIN} per gas unit (1 nano = 1e-9 ${TON_COIN}, the same scale as gwei to ETH). It is a fixed network parameter set by validators (config parameter 21), not a fee market, and storage and forwarding fees are charged separately.` };
    });
  }
  const client = evm(chain);
  const { symbol } = EVM[chain];
  const gwei = (wei: bigint) => Number(formatGwei(wei));
  if (wanted) {
    const b = await blockAt(chain, BigInt(wanted)).catch((e) => {
      if (e instanceof BlockNotFoundError) throw new InputError(`${chain} has no block ${wanted} yet.`);
      throw e;
    });
    if (b.baseFeePerGas == null) throw new InputError(`Block ${wanted} on ${chain} has no base fee.`);
    const full = Number((b.gasUsed * 10000n) / b.gasLimit) / 100;
    const at = new Date(Number(b.timestamp) * 1000).toISOString();
    const then = units === null ? null : formatUnits(b.baseFeePerGas * units, 18), times = units === null ? null : eachGas(q.question || (q.block ?? '')), sum = times === null ? null : formatUnits(b.baseFeePerGas * units! * BigInt(times), 18);
    // "The effective priority fee was 0.8 gwei per gas": the tip that the question gives belongs to the total.
    const tipped = units === null || times !== null ? null : tipOf(q.question || ''), tip = tipped === null ? null : { each: tipped, cost: tipped * units!, all: (b.baseFeePerGas + tipped) * units! };
    return { gas_price_gwei: gwei(b.baseFeePerGas), ...(units === null ? {} : { gas_units: Number(units), transaction_cost_native: then, ...(tip ? { tip_cost_native: formatUnits(tip.cost, 18), cost_with_tip_native: formatUnits(tip.all, 18) } : {}), ...(sum === null ? {} : { transactions: times, total_cost_native: sum }) }), base_fee_gwei: gwei(b.baseFeePerGas), unit: 'gwei', gas_used: Number(b.gasUsed), gas_limit: Number(b.gasLimit), chain, block: Number(b.number), source: evmSource(chain), as_of: at,
      answer: `In block ${b.number} on ${chain} (${at}) the base fee was ${formatGwei(b.baseFeePerGas)} gwei (${b.baseFeePerGas} wei).${units === null ? '' : ` At that price ${Number(units).toLocaleString('en-US')} gas${usual ? `, which we assume for ${usual.what},` : ''} cost ${then} ${symbol}${tip ? `, and the tip of ${formatGwei(tip.each)} gwei per gas that you name adds ${formatUnits(tip.cost, 18)} ${symbol}: ${formatUnits(tip.all, 18)} ${symbol} in all.` : ', without a tip.'}${sum === null ? '' : ` All ${times} together: ${(Number(units) * times!).toLocaleString('en-US')} gas, ${sum} ${symbol}.`}${chain === 'ethereum' ? ' The base fee is burned.' : ''}`} The block used ${b.gasUsed} of its ${b.gasLimit} gas limit (${full}%). This is the price in that block, not the current one.` };
  }
  const [b, price, history, usd] = await Promise.all([
    client.getBlock(),
    client.getGasPrice(),
    client.getFeeHistory({ blockCount: 5, rewardPercentiles: [50] }).catch(() => null), // only adds the usual tip
    coinUsd(symbol),
  ]);
  const tips = (history?.reward ?? []).map((r) => r[0]).sort((x, y) => (x < y ? -1 : 1));
  const tip = tips.length ? tips[Math.floor(tips.length / 2)] : null;
  const base = b.baseFeePerGas ?? null;
  const next = chain === 'ethereum' && base !== null ? nextBaseFee(base, b.gasUsed, b.gasLimit) : null;
  const rollup = ['base', 'optimism', 'arbitrum'].includes(chain);
  const posted = rollup ? await rollupFee(client, chain, price) : null;
  const cost = formatUnits(price * 21000n, 18);
  const inUsd = (coins: string) => (usd === null ? null : Number((Number(coins) * usd).toPrecision(3)));
  const all = posted === null ? null : formatUnits(posted, 18);
  const dollars = usd === null ? null : Number((Number(cost) * usd).toPrecision(3));
  const asked = units === null ? null : formatUnits(price * units, 18), askedUsd = asked === null ? null : inUsd(asked);
  return { gas_price_gwei: gwei(price), ...(units === null ? {} : { gas_units: Number(units), transaction_cost_native: asked, transaction_cost_usd: askedUsd }), base_fee_gwei: base === null ? null : gwei(base), next_base_fee_gwei: next === null ? null : gwei(next), priority_fee_gwei: tip === null ? null : gwei(tip), ...(rollup ? (all ? { transfer_cost_native: all } : {}) : { transfer_cost_native: cost }), execution_cost_native: cost, transfer_fee_usd: rollup ? (all ? inUsd(all) : null) : dollars, execution_fee_usd: dollars, posting_fee_included: !rollup || all !== null, unit: 'gwei',
    chain, block: Number(b.number), source: evmSource(chain), as_of: new Date(Number(b.timestamp) * 1000).toISOString(),
    answer: `The current gas price on ${chain} is ${formatGwei(price)} gwei.${units === null ? '' : ` ${usual ? `${usual.what[0]!.toUpperCase()}${usual.what.slice(1)} often uses about ${Number(units).toLocaleString('en-US')} gas (a common figure that we assume, not a measurement of your case), so it` : `A transaction that uses ${Number(units).toLocaleString('en-US')} gas`} costs about ${asked} ${symbol}${askedUsd === null ? '' : ` (${smallUsd(askedUsd)})`} now${rollup ? ', without the share for posting its data to Ethereum' : ''}. The gas that a contract call uses can differ, and you pay for what it uses.`} The latest block is ${b.number} (${new Date(Number(b.timestamp) * 1000).toISOString()}).${base === null ? '' : ` Its base fee is ${formatGwei(base)} gwei${next === null ? '' : ` and the next block's will be ${formatGwei(next)} gwei`}.`}${tip === null ? '' : ` The usual priority fee (tip) is ${formatGwei(tip)} gwei, the middle of the medians of the last 5 blocks.`} A plain ${symbol} transfer (21,000 gas) costs about ${cost} ${symbol}${dollars === null ? '' : ` (${smallUsd(dollars)})`} at this price${!rollup ? '' : all ? `. With the cost of posting its data to Ethereum it is at most about ${all} ${symbol}${usd === null ? '' : ` (${smallUsd(inUsd(all)!)})`}` : ', plus a small charge for posting data to Ethereum'}.` };
}

/** gas_flat_pfx#d1 flat_gas_limit:uint64 flat_gas_price:uint64 other:GasLimitsPrices; gas_prices_ext#de gas_price:uint64 */
export function readGasPrice(cell: Cell): bigint {
  const s = cell.beginParse();
  let tag = s.loadUint(8);
  if (tag === 0xd1) {
    s.skip(128);
    tag = s.loadUint(8);
  }
  if (tag !== 0xde && tag !== 0xdd) throw new UpstreamError(`unknown gas price tag ${tag}`);
  return s.loadUintBig(64);
}

// ---------------------------------------------------------------- liquidity

type Side = { symbol: string | null; address: string; amount: number; usd: number | null };

/**
 * Value a pool. Both sides priced: add them. One side priced: a constant-product pool holds equal
 * value on each side, so double it, and say so. Neither: refuse.
 */
export function valuePool(sides: [Side, Side]): { usd: number; method: string } {
  const [a, b] = sides;
  if (a.usd !== null && b.usd !== null && Number.isFinite(a.usd + b.usd)) return { usd: a.usd + b.usd, method: 'sum of both reserves' };
  const one = a.usd ?? b.usd;
  if (one === null) throw new InputError('Neither token in this pool can be priced against USDC, USDT or DAI on chain.');
  if (!Number.isFinite(one * 2)) throw new UpstreamError('the pool price could not be read');
  return { usd: one * 2, method: 'priced reserve doubled (constant-product pool)' };
}

const PTON = new Set(['EQCM3B12QK1e4yZSf8GtBRT0aLMNyEsBc_DhVfRRtOEffLez', 'EQBnGWMCf3-FZZq1W4IWcWiGAc3PHuZ0_H-7sad2oY00o83S']);
/** STON.fi v2 USDT/GRAM pool. Used only to price the native coin. */
export const TON_USDT_POOL = 'EQCGScrZe1xbyWqWDvdI6mzP-GAcAWFv6ZXuaJOuSqemxku4';

type TonPool = { dex: string; reserves: [bigint, bigint]; tokens: [Jetton | null, Jetton | null] };

export async function readTonPool(ton: Ton, pool: Address): Promise<TonPool> {
  if (!(await ton.isActive(pool))) throw new InputError(`${pool.toString()} is not an active contract on TON.`);
  let s;
  try {
    s = await ton.get(pool, 'get_pool_data');
  } catch (e) {
    if (e instanceof MethodError) throw new InputError(`${pool.toString()} is not a STON.fi pool. Only STON.fi v1 and v2 pools are supported on TON.`);
    throw e;
  }
  // v1: reserve0, reserve1, wallet0, wallet1, ...   v2: locked, router, lp_supply, reserve0, reserve1, wallet0, wallet1, ...
  const v2 = s.remaining > 10;
  if (v2) { s.skip(3); }
  const reserves: [bigint, bigint] = [s.readBigNumber(), s.readBigNumber()];
  const wallets = [s.readAddress(), s.readAddress()];
  const tokens = await Promise.all(wallets.map(async (w) => {
    const d = await ton.get(w, 'get_wallet_data');
    d.skip(2);
    const master = d.readAddress();
    return PTON.has(master.toString()) ? null : readJetton(ton, master);
  }));
  return { dex: v2 ? 'STON.fi v2' : 'STON.fi v1', reserves, tokens: [tokens[0], tokens[1]] };
}

export const tonStable = (j: Jetton | null) => j !== null && isStable('ton', j.master.toString());
export const amountOf = (raw: bigint, decimals: number) => Number(units(raw, decimals));

export async function gramUsd(ton: Ton): Promise<number> {
  const p = await readTonPool(ton, Address.parse(TON_USDT_POOL));
  const i = p.tokens[0] === null ? 0 : 1;
  const usdt = p.tokens[1 - i];
  if (p.tokens[i] !== null || !tonStable(usdt)) throw new UpstreamError('reference pool layout changed');
  return amountOf(p.reserves[1 - i], usdt!.decimals) / amountOf(p.reserves[i], 9);
}

export async function liquidity(q: { pool: string; chain: string | null }): Promise<Answer> {
  const text = q.pool.trim();
  if (!text) throw new InputError('Missing "pool".');
  const chain = resolveChain(q.chain, text);

  if (chain === 'ton') {
    const named = /\b(ton|gram|toncoin)\b/i.test(text) && /usd(t|₮)/i.test(text) ? TON_USDT_POOL : null;
    const address = findTonAddress(text) ?? named;
    if (!address) throw new InputError('Send the STON.fi pool address, or "GRAM/USDT".');
    return withTon(async (ton) => {
      const pool = parseTonAddress(address);
      const p = await readTonPool(ton, pool);
      const native = p.tokens.includes(null) ? await gramUsd(ton) : null;
      const sides = p.tokens.map((j, i): Side => {
        const amount = amountOf(p.reserves[i], j?.decimals ?? 9);
        return { symbol: j ? j.symbol : TON_COIN, address: j ? j.master.toString() : 'native', amount, usd: j === null ? amount * native! : tonStable(j) ? amount : null };
      }) as [Side, Side];
      return pooled(sides, pool.toString(), p.dex, tonMeta(ton), 'TON');
    });
  }

  const client = evm(chain);
  const { number, meta } = await evmMeta(client, chain);
  const pool = EVM_ADDRESS.test(text) ? resolveToken(chain, EVM_ADDRESS.exec(text)![0]) : await poolByName(client, chain, text, number);
  const read = (functionName: 'token0' | 'token1') => client.readContract({ address: pool, abi: ABI, functionName, blockNumber: number }).catch((e) => { if (isRevert(e)) return null; throw e; });
  const [a0, a1] = await Promise.all([read('token0'), read('token1')]);
  if (!a0 || !a1) return shared(chain, pool, number, meta);
  const [t0, t1] = await Promise.all([readErc20(client, a0, number), readErc20(client, a1, number)]);
  let held = await Promise.all([t0, t1].map(async (t) =>
    amountOf(await client.readContract({ address: t.address, abi: ABI, functionName: 'balanceOf', args: [pool], blockNumber: number }), t.decimals)));
  const usd = await Promise.all([t0, t1].map((t) => priceUsd(client, chain, t, number)));
  const ratio = await v3Price(client, pool, t0, t1, number); // token1 per token0, or null when not a v3-style pool
  if (ratio !== null) {
    if (usd[0] === null && usd[1] !== null) usd[0] = usd[1] * ratio;
    else if (usd[1] === null && usd[0] !== null) usd[1] = usd[0] / ratio;
  } else {
    const [r0, r1] = await constantProductReserves(client, pool, chain, number);
    held = [amountOf(r0, t0.decimals), amountOf(r1, t1.decimals)]; // coins sent to the pool by mistake are not liquidity
    // The pool says that both sides are equal at its own rate. The market of the other token says what that side is worth outside, when it is not far away.
    const i = usd[0] === null && usd[1] !== null ? 0 : usd[1] === null && usd[0] !== null ? 1 : -1;
    if (i >= 0 && held[0]! > 0 && held[1]! > 0) { const own = (held[1 - i]! * usd[1 - i]!) / held[i]!, out = await marketUsd(client, chain, [t0, t1][i]!, number).catch(() => null); if (out !== null && Math.abs(out / own - 1) < 0.05) usd[i] = out; }
  }
  if (usd[0] === null && usd[1] === null) { // no dollar coin and no ether in the pool: use the market of one of its tokens
    usd[0] = await marketUsd(client, chain, t0, number);
    if (ratio !== null && usd[0] !== null) usd[1] = usd[0] / ratio;
    else usd[1] = await marketUsd(client, chain, t1, number);
    if (ratio !== null && usd[0] === null && usd[1] !== null) usd[0] = usd[1] * ratio;
  }
  const sides = [t0, t1].map((t, i): Side => ({ symbol: t.symbol, address: t.address, amount: held[i], usd: usd[i] === null ? null : held[i] * usd[i]! })) as [Side, Side];
  const tier = ratio === null ? null : await client.readContract({ address: pool, abi: ABI, functionName: 'fee', blockNumber: number }).then(Number, () => null), out = pooled(sides, pool, ratio !== null ? 'concentrated-liquidity pool' : 'constant-product pool', meta, chain);
  return tier === null ? out : { ...out, fee_percent: tier / 10_000, answer: `${out.answer} Each swap in it pays a fee of ${tier / 10_000}%.` };
}

/** Value a pool of many tokens. With known weights one priced token is enough, because each token holds its fixed share of the value. */
export function valueMany(sides: Side[], weights: number[] | null): { usd: number; method: string } {
  const priced = sides.flatMap((s, i) => (s.usd === null || !Number.isFinite(s.usd) ? [] : [{ usd: s.usd, weight: weights?.[i] ?? 0 }]));
  const sum = priced.reduce((t, s) => t + s.usd, 0);
  if (priced.length === sides.length) return { usd: sum, method: 'sum of all reserves' };
  const known = priced.reduce((t, s) => t + s.weight, 0);
  if (known <= 0) throw new InputError('Not every token in this pool can be priced from an on-chain market, so its value is not known.');
  return { usd: sum / known, method: `the priced reserves divided by their ${Math.round(known * 1000) / 10}% share of the pool` };
}

const MANY = parseAbi([
  'function getVault() view returns (address)', 'function getPoolId() view returns (bytes32)', 'function getNormalizedWeights() view returns (uint256[])',
  'function getPoolTokens(bytes32) view returns (address[] tokens, uint256[] balances, uint256 lastChangeBlock)',
  'function coins(uint256) view returns (address)', 'function balances(uint256) view returns (uint256)',
]);
const COIN = '0xeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee'; // how Curve writes the native coin

/** Balancer v2 keeps the tokens of all pools in one vault. Curve pools hold their own, in a numbered list. */
async function shared(chain: string, pool: Hex, blockNumber: bigint, meta: object): Promise<Answer> {
  const client = evm(chain, undefined, true, 4096);
  const orNull = <T>(p: Promise<T>) => p.catch((e) => { if (isRevert(e)) return null; throw e; });
  const at = { address: pool, abi: MANY, blockNumber } as const;
  const [vault, id, first] = await Promise.all([orNull(client.readContract({ ...at, functionName: 'getVault' })), orNull(client.readContract({ ...at, functionName: 'getPoolId' })), orNull(client.readContract({ ...at, functionName: 'coins', args: [0n] }))]);
  let found: { token: Hex; raw: bigint }[] = [], weights: number[] | null = null, dex = '';
  if (vault && id) {
    const [held, shares] = await Promise.all([client.readContract({ address: vault, abi: MANY, functionName: 'getPoolTokens', args: [id], blockNumber }), orNull(client.readContract({ ...at, functionName: 'getNormalizedWeights' }))]);
    // Some pools list their own pool token, which is not a reserve.
    found = held[0].map((token, i) => ({ token, raw: held[1][i] })).filter((t) => t.token.toLowerCase() !== pool.toLowerCase());
    weights = shares ? shares.map((w) => Number(w) / 1e18) : null;
    dex = 'Balancer v2 pool';
  } else if (first) {
    const list = await Promise.all([0n, 1n, 2n, 3n, 4n, 5n, 6n, 7n].map(async (i) => { const [token, raw] = await Promise.all([orNull(client.readContract({ ...at, functionName: 'coins', args: [i] })), orNull(client.readContract({ ...at, functionName: 'balances', args: [i] }))]); if (token && raw === null) throw new InputError(`One of the reserves of ${pool} cannot be read, so its total is not known.`); return token && raw !== null ? { token, raw } : null; }));
    found = list.filter((t) => t !== null);
    dex = 'Curve pool';
  }
  if (found.length < 2 && !(await client.getCode({ address: pool, blockNumber }).catch(() => '0x01'))) throw new InputError(`There is no contract at ${pool} on ${chain}, so there is no pool and nothing in it. Compare each character of the address with the page of the exchange, and see that the chain is right.`);
  if (found.length < 2) throw new InputError(`${pool} on ${chain} is not a pool type that this service can read. It reads Uniswap v2 and v3 style, Balancer v2 and Curve pools.`);
  const sides = await Promise.all(found.map(async ({ token, raw }): Promise<Side> => {
    const native = token.toLowerCase() === COIN, wrapped = EVM[chain].symbol === 'ETH' ? (TOKENS[chain]?.WETH as Hex | undefined) : undefined; // WETH prices only a native coin that is ether
    if (native && !wrapped) return { symbol: EVM[chain].symbol, address: 'native', amount: amountOf(raw, 18), usd: null };
    const t = await readErc20(client, native ? wrapped! : token, blockNumber);
    const price = await marketUsd(client, chain, t, blockNumber), amount = amountOf(raw, t.decimals);
    return { symbol: native ? EVM[chain].symbol : t.symbol ?? Object.entries(TOKENS[chain] ?? {}).find(([, x]) => String(x).toLowerCase() === t.address.toLowerCase())?.[0] ?? null, address: native ? 'native' : t.address, amount, usd: price === null ? null : amount * price };
  }));
  return pooled(sides, pool, dex, meta, chain, valueMany(sides, weights));
}

function pooled(sides: Side[], pool: string, dex: string, meta: object, chainName: string, value = valuePool(sides as [Side, Side])): Answer {
  const { usd, method } = value;
  const pair = sides.map((s) => s.symbol ?? s.address).join('/');
  return { liquidity_usd: Math.round(usd * 100) / 100, pool, pool_name: pair, pool_type: dex, reserves: sides, method, ...meta,
    answer: `The ${pair} pool ${pool} (${dex}) on ${chainName} holds about $${usd.toLocaleString('en-US', { maximumFractionDigits: 0 })} of total liquidity: ${sides.map((s) => `${s.amount} ${s.symbol ?? s.address}${s.usd === null ? '' : ` (about $${s.usd.toLocaleString('en-US', { maximumFractionDigits: 0 })})`}`).join(' and ')}. ${dex === 'constant-product pool' && sides.length === 2 && sides.filter((s) => s.usd === null).length === 1 ? `Both sides of such a pool have the same value, so the ${sides.find((s) => s.usd === null)!.symbol ?? 'other side'} is worth about $${(usd / 2).toLocaleString('en-US', { maximumFractionDigits: 0 })} too. ` : ''}USDC, USDT and DAI are counted at $1.${sides.some((s) => isBridged(chainName, s.address)) ? ' The USDC here is the older, bridged one, which we also count at $1.' : ''}${sides.some((s) => s.usd !== null && !/^(?:USDC|USDT|DAI)$/.test(s.symbol ?? '')) ? ` The other prices come from ${chainName === 'bsc' ? `${sides.some((s) => s.symbol === 'WBNB' && s.usd !== null) ? 'the WBNB/USDT pair of PancakeSwap v2' : ''}${sides.some((s) => s.symbol === 'WBNB' && s.usd !== null) && sides.some((s) => s.usd !== null && !/^(?:WBNB|USDC|USDT|DAI)$/.test(s.symbol ?? '')) ? ' and, for the other token, ' : ''}${sides.some((s) => s.usd !== null && !/^(?:WBNB|USDC|USDT|DAI)$/.test(s.symbol ?? '')) ? 'its deepest PancakeSwap v3 pool against USDT' : ''}` : 'the deepest Uniswap v3 pool of each token against USDC or ether'}, at the same block. The amounts are in whole tokens, with the decimals of each contract.` : ''}${/^(?:constant-product|concentrated-liquidity) pool$/.test(dex) && chainName !== 'TON' && sides.length === 2 && sides.every((s) => s.symbol) ? ` In the contract ${sides[0]!.symbol} is token0 and ${sides[1]!.symbol} is token1.` : ''}${/concentrated/.test(dex) ? ' This is everything that the pool holds. Only a part of it is active at the price of now.' : ''}${'block' in meta && 'as_of' in meta ? ` Read at block ${meta.block} (${meta.as_of}).` : ''}` };
}

/** sqrtPriceX96 to token1 per token0, in whole tokens. */
export function sqrtToPrice(sqrtPriceX96: bigint, d0: number, d1: number): number {
  const root = Number(sqrtPriceX96) / 2 ** 96;
  return root * root * 10 ** (d0 - d1);
}

async function v3Price(client: PublicClient, pool: Hex, t0: Erc20, t1: Erc20, blockNumber: bigint): Promise<number | null> {
  try {
    const [sqrt] = await client.readContract({ address: pool, abi: ABI, functionName: 'slot0', blockNumber });
    if (sqrt === 0n) throw new InputError(`Pool ${pool} is not initialised.`);
    return sqrtToPrice(sqrt, t0.decimals, t1.decimals);
  } catch (e) {
    if (isRevert(e)) return null;
    throw e;
  }
}

async function constantProductReserves(client: PublicClient, pool: Hex, chain: string, blockNumber: bigint): Promise<[bigint, bigint]> {
  let reserves;
  try {
    reserves = await client.readContract({ address: pool, abi: ABI, functionName: 'getReserves', blockNumber });
  } catch (e) {
    if (isRevert(e)) throw new InputError(`${pool} on ${chain} is not a supported pool type (Uniswap v2 or v3 style).`);
    throw e;
  }
  const stable = await client.readContract({ address: pool, abi: ABI, functionName: 'stable', blockNumber }).catch((e) => {
    if (isRevert(e)) return false; // plain Uniswap v2 has no stable()
    throw e;
  });
  if (stable) throw new InputError(`${pool} is a stable-curve pool, which this service does not value.`);
  return [reserves[0], reserves[1]];
}

async function bestV3Pool(client: PublicClient, chain: string, a: Hex, b: Hex, fees: number[], blockNumber: bigint, factory: Hex | undefined = EVM[chain].v3Factory): Promise<Hex | null> {
  if (!factory) return null;
  const found = await Promise.all(fees.map(async (fee) => {
    const pool = await client.readContract({ address: factory, abi: ABI, functionName: 'getPool', args: [a, b, fee], blockNumber });
    if (/^0x0+$/.test(pool)) return null;
    return { pool, held: await client.readContract({ address: b, abi: ABI, functionName: 'balanceOf', args: [pool], blockNumber }) };
  }));
  const best = found.filter((f) => f !== null).sort((x, y) => (y.held > x.held ? 1 : -1))[0];
  return best?.pool ?? null;
}

async function priceUsd(client: PublicClient, chain: string, t: Erc20, blockNumber: bigint): Promise<number | null> {
  if (isStable(chain, t.address)) return 1;
  const { WETH, USDC } = TOKENS[chain] ?? {};
  if (!WETH || !USDC || t.address.toLowerCase() !== WETH.toLowerCase()) return null;
  const pool = await bestV3Pool(client, chain, WETH as Hex, USDC as Hex, [500, 3000], blockNumber);
  if (!pool) return null;
  const weth: Erc20 = { address: WETH as Hex, decimals: 18, symbol: 'WETH' };
  const usdc: Erc20 = { address: USDC as Hex, decimals: 6, symbol: 'USDC' };
  const wethFirst = BigInt(WETH) < BigInt(USDC);
  const p = await v3Price(client, pool, wethFirst ? weth : usdc, wethFirst ? usdc : weth, blockNumber);
  return p === null ? null : wethFirst ? p : 1 / p;
}

const ACTIVE = parseAbi(['function liquidity() view returns (uint128)']);
/** The price of any token from its deepest Uniswap v3 market against USDC or ether. A thin market is no price, because anybody can move it. */
const THIN = 100_000, PANCAKE_V3: Hex = '0x0BFbCF9fa4f9C56B0F40a671Ad40E0805A091865';
async function marketUsd(client: PublicClient, chain: string, t: Erc20, blockNumber: bigint): Promise<number | null> {
  if (isStable(chain, t.address)) return 1;
  // BNB Chain has no Uniswap factory here: BNB gets its price from the WBNB/USDT pair of PancakeSwap v2. Both coins have 18 decimals.
  if (chain === 'bsc') {
    const { WBNB, USDT } = TOKENS.bsc!;
    // Another token gets its own price from its deepest PancakeSwap v3 pool against USDT, and not from the pool that is asked about.
    if (t.address.toLowerCase() !== WBNB!.toLowerCase()) {
      const usdt: Erc20 = { address: USDT as Hex, decimals: 18, symbol: 'USDT' }, pool = await bestV3Pool(client, chain, t.address, usdt.address, [100, 500, 2500, 10000], blockNumber, PANCAKE_V3); if (!pool) return null;
      const first = BigInt(t.address) < BigInt(usdt.address), [active, raw, p] = await Promise.all([client.readContract({ address: pool, abi: ACTIVE, functionName: 'liquidity', blockNumber }), client.readContract({ address: usdt.address, abi: ABI, functionName: 'balanceOf', args: [pool], blockNumber }), v3Price(client, pool, first ? t : usdt, first ? usdt : t, blockNumber)]);
      return active === 0n || !p || amountOf(raw, 18) < THIN ? null : first ? p : 1 / p;
    }
    const held = (token: string) => client.readContract({ address: token as Hex, abi: ABI, functionName: 'balanceOf', args: ['0x16b9a82891338f9bA80E2D6970FddA79D1eb0daE'], blockNumber }), [usd, bnb] = await Promise.all([held(USDT!), held(WBNB!)]), depth = amountOf(usd, 18);
    return depth >= THIN && bnb > 0n ? depth / amountOf(bnb, 18) : null;
  }
  const { WETH, USDC } = TOKENS[chain] ?? {};
  if (!WETH || !USDC) return null;
  const ether = t.address.toLowerCase() === WETH.toLowerCase();
  const quotes: Erc20[] = [{ address: USDC as Hex, decimals: 6, symbol: 'USDC' }, ...(ether ? [] : [{ address: WETH as Hex, decimals: 18, symbol: 'WETH' }])];
  const all = await Promise.all(quotes.map(async (quote) => {
    const pool = await bestV3Pool(client, chain, t.address, quote.address, [100, 500, 3000, 10000], blockNumber);
    if (!pool) return null;
    const first = BigInt(t.address) < BigInt(quote.address);
    const active = await client.readContract({ address: pool, abi: ACTIVE, functionName: 'liquidity', blockNumber });
    if (active === 0n) return null; // the last price stays in the pool after everybody has left
    const [one, raw, p] = await Promise.all([quote.symbol === 'USDC' ? 1 : marketUsd(client, chain, quote, blockNumber), client.readContract({ address: quote.address, abi: ABI, functionName: 'balanceOf', args: [pool], blockNumber }), v3Price(client, pool, first ? t : quote, first ? quote : t, blockNumber)]);
    return one === null || !p ? null : { usd: (first ? p : 1 / p) * one, depth: amountOf(raw, quote.decimals) * one };
  }));
  return all.filter((x) => x !== null && x.depth >= THIN).sort((a, b) => b!.depth - a!.depth)[0]?.usd ?? null;
}

/** The one priority fee that a question states, in wei. A maximum is no fee that was paid. */
export function tipOf(s: string): bigint | null {
  const all = [...s.matchAll(/\b(?:priority fee|tip)\b(?:\s+per\s+gas)?\s*(?:was|is|of|were|at|:|=)?\s*(\d{1,5}(?:\.\d{1,9})?)\s*gwei\b/gi)]; if (all.length !== 1 || (s.match(/\bgwei\b/gi) ?? []).length !== 1 || !/\b(?:effective|actual|paid|was|were)\b/i.test(s) || /\b(?:total|whole|entire|overall|recommended|suggested|set|maximum|max|no|corrected|instead|but|limit)\b[^.?!]{0,40}\b(?:tip|priority fee)\b|\b(?:tip|priority fee)\b[^.?!]{0,60}\b(?:in total|as the maximum|corrected|but)\b/i.test(s) || /\bmax(?:imum)?\s+(?:priority|fee)|\b(?:cap|capped|up to|at most|estimat\w*|if|would)\b[^.?!]{0,30}\b(?:priority|tip)\b/i.test(s)) return null;
  const [w, f = ''] = all[0]![1]!.split('.') as [string, string?]; return BigInt(w + f.padEnd(9, '0'));
}
/** "WETH/USDC", "Uniswap v3 USDC-WETH 0.05%", "Uniswap V2 WETH/USDT". Picks the deepest v3 pool when no fee is given. */
async function poolByName(client: PublicClient, chain: string, text: string, blockNumber: bigint): Promise<Hex> {
  const makers = FACTORIES[chain] ?? [], v2 = /\bv2\b/i.test(text), maker = /\b(?:v4|curve|balancer|aerodrome|velodrome|camelot)\b/i.test(text) ? null
    : /\bsushi\w*/i.test(text) ? (/\bv3\b/i.test(text) ? null : makers.find((f) => f.name === 'SushiSwap')) : /\bpancake\w*/i.test(text) || chain === 'bsc' && !/\buni\w*/i.test(text) ? makers.find((f) => f.name === `PancakeSwap ${v2 ? 'v2' : 'v3'}`) : makers.find((f) => f.name === `Uniswap ${v2 ? 'v2' : 'v3'}`);
  if (!maker) throw new InputError('By name we look up pools of Uniswap v2 and v3, PancakeSwap and SushiSwap, on the chains where we know their factory. Send the pool address.');
  const own: Record<string, string> = { ETH: 'WETH', ...(chain === 'bsc' ? { BNB: 'WBNB' } : {}), ...(chain === 'avalanche' ? { AVAX: 'WAVAX' } : {}) };
  const symbols = [...new Set(text.split(/[^A-Za-z0-9]+/).map((w) => own[w.toUpperCase()] ?? w.toUpperCase()).filter((w) => tokenBySymbol(chain, w)))];
  if (symbols.length !== 2) throw new InputError(`Could not read a token pair from "${text}" on ${chain}. Send the pool address.`);
  const pct = /(\d+(?:\.\d+)?)\s*%/.exec(text);
  if (maker.kind === 'v2' && pct && Math.abs(Number(pct[1]) - (maker.name === 'PancakeSwap v2' ? 0.25 : 0.3)) > 1e-9) throw new InputError(`Every ${maker.name} pool has one fixed fee, and it is not ${pct[0]}. Name a v3 pool for that fee, or send the pool address.`);
  const fees = pct ? [Math.round(Number(pct[1]) * 10000)] : maker.keys;
  const [a, b] = symbols.map((s) => tokenBySymbol(chain, s) as Hex);
  const pool = maker.kind === 'v2' ? await client.readContract({ address: maker.address, abi: POOL_ABI.v2, functionName: 'getPair', args: [a!, b!], blockNumber }).then((x) => (/^0x0+$/.test(x) ? null : x)) : await bestV3Pool(client, chain, a!, b!, fees, blockNumber, maker.address);
  if (!pool) throw new InputError(`No ${maker.name} pool for ${symbols.join('/')} on ${chain}${pct ? ` at ${pct[0]}` : ''}.`);
  return pool;
}
