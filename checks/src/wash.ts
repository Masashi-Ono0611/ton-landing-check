import { InputError, UpstreamError, clean, type Answer } from './errors.ts';
import { list } from './get.ts';
import { addressIn, chainOf, CHAINS, codesOf, node, receiptsOf } from './chain.ts';

/*
 * Volume that goes around in a circle. The transfers come from a public node and code counts the way back of each amount.
 * It shows a pattern and never the intention, and it says for how many blocks it looked.
 */
const TRANSFER = '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef', ZERO = `0x${'0'.repeat(40)}`;
type Log = { topics: string[]; data: string; transactionHash: string; blockNumber: string };
export type Edge = { from: string; to: string; amount: number; tx: string; n: number };
/**
 * Who gave the token to whom in one transaction. Each amount keeps the address that it came from while others only pass it on,
 * so a router disappears and no payment is made up. An amount that comes home in the same transaction is no trade.
 */
export function edges(logs: Log[]): Edge[] {
  const txs = new Map<string, { from: string; to: string; v: bigint }[]>();
  for (const l of logs) {
    const from = l.topics[1] && `0x${l.topics[1].slice(26)}`.toLowerCase(), to = l.topics[2] && `0x${l.topics[2].slice(26)}`.toLowerCase();
    // New and burned tokens are no trade.
    if (!from || !to || from === ZERO || to === ZERO || l.topics.length !== 3 || !/^0x[0-9a-f]{1,64}$/i.test(l.data)) continue;
    const v = BigInt(l.data); if (v > 0n) txs.set(l.transactionHash, [...(txs.get(l.transactionHash) ?? []), { from, to, v }]);
  }
  const out: Edge[] = []; let n = 0;
  for (const [tx, moves] of txs) {
    n++; const has = new Map<string, { origin: string; v: bigint }[]>(), sum = new Map<string, bigint>(), add = (a: string, b: string, v: bigint) => sum.set(`${a} ${b}`, (sum.get(`${a} ${b}`) ?? 0n) + v);
    for (const m of moves) {
      if (m.from === m.to) { add(m.from, m.to, m.v); continue; }
      let left = m.v; const lots = has.get(m.from) ?? [], next = has.get(m.to) ?? [];
      while (left > 0n && lots.length) { const lot = lots[0]!, v = lot.v < left ? lot.v : left; next.push({ origin: lot.origin, v }); lot.v -= v; left -= v; if (lot.v === 0n) lots.shift(); }
      if (left > 0n) next.push({ origin: m.from, v: left });
      has.set(m.to, next);
    }
    for (const [a, lots] of has) for (const l of lots) if (l.origin !== a) add(l.origin, a, l.v);
    for (const [k, v] of sum) { const [from, to] = k.split(' ') as [string, string]; out.push({ from, to, amount: Number(v), tx, n }); }
  }
  return out;
}
export function circles(all: Edge[], hub: (a: string) => boolean) {
  const total = all.reduce((n, e) => n + e.amount, 0), self = all.filter((e) => e.from === e.to).reduce((n, e) => n + e.amount, 0);
  // A to B to C and back to A with nearly the same amount, in this order.
  const small = all.filter((e) => e.from !== e.to && !hub(e.from) && !hub(e.to)), next = new Map<string, Edge[]>(); for (const e of small) next.set(e.from, [...(next.get(e.from) ?? []), e]);
  const near = (x: number, y: number) => Math.abs(x - y) <= 0.03 * Math.max(x, y), used = new Set<Edge>(), rings: { way: string[]; volume: number }[] = [];
  for (const e of small) {
    if (used.has(e)) continue;
    ring: for (const f of (next.get(e.to) ?? []).slice(0, 200)) { if (f.n <= e.n || used.has(f) || f.to === e.from || !near(e.amount, f.amount)) continue; for (const g of (next.get(f.to) ?? []).slice(0, 200)) if (g.to === e.from && g.n > f.n && !used.has(g) && near(f.amount, g.amount)) { for (const x of [e, f, g]) used.add(x); rings.push({ way: [e.from, e.to, f.to], volume: e.amount + f.amount + g.amount }); break ring; } }
  }
  const pairs = new Map<string, [number, number, number]>();
  // An amount that is already in a ring does not count again.
  for (const e of all) { if (used.has(e) || e.from === e.to || (hub(e.from) && hub(e.to))) continue; const up = e.from < e.to, k = up ? `${e.from} ${e.to}` : `${e.to} ${e.from}`, p = pairs.get(k) ?? [0, 0, 0]; p[up ? 0 : 1] += e.amount; p[2]++; pairs.set(k, p); }
  const back = [...pairs].map(([k, [x, y, n]]) => { const [a, b] = k.split(' ') as [string, string]; return { a, b, n, volume: 2 * Math.min(x, y), pool: hub(a) || hub(b) }; }).filter((p) => p.volume > 0).sort((x, y) => y.volume - x.volume);
  const direct = back.filter((p) => !p.pool), pool = back.filter((p) => p.pool), sum = (l: { volume: number }[]) => l.reduce((n, p) => n + p.volume, 0);
  return { total, self, direct, pool, rings, share: total ? Math.min(100, (self + sum(direct) + sum(pool) + sum(rings)) / total * 100) : 0, part: { self: total ? self / total * 100 : 0, direct: total ? sum(direct) / total * 100 : 0, pool: total ? sum(pool) / total * 100 : 0, rings: total ? sum(rings) / total * 100 : 0 } };
}
const short = (a: string) => `${a.slice(0, 8)}…${a.slice(-4)}`, r1 = (n: number) => Math.round(n * 10) / 10;
const COMMON = /^(usdc|usdt|weth|wbnb|dai|wpol|usdc\.e|usdbc|usd₮0|wbtc|cbbtc)$/i;
const text = (hex: string | null) => { if (!hex || hex.length < 66) return ''; const h = hex.slice(2), raw = h.length === 64 ? h : h.slice(128, 128 + Number.parseInt(h.slice(64, 128), 16) * 2); try { return clean(new TextDecoder().decode(Uint8Array.from(raw.match(/../g) ?? [], (x) => Number.parseInt(x, 16))).replace(/\0/g, ''), 24); } catch { return ''; } };
export type Node = <T = string>(chain: string, method: string, params: unknown[]) => Promise<T | null>;
/** The largest range of blocks that the node gives: it starts wide and becomes smaller. */
async function logs(ask: Node, chain: string, address: string, head: number): Promise<{ logs: Log[]; from: number }> {
  let last: unknown;
  for (const n of [4000, 800, 90, 15]) { try { const got = await ask<Log[]>(chain, 'eth_getLogs', [{ address, topics: [TRANSFER], fromBlock: `0x${Math.max(0, head - n).toString(16)}`, toBlock: `0x${head.toString(16)}` }]); if (Array.isArray(got) && (got.length >= 40 || n !== 4000)) return { logs: got, from: head - n }; if (Array.isArray(got)) { const wide = await ask<Log[]>(chain, 'eth_getLogs', [{ address, topics: [TRANSFER], fromBlock: `0x${Math.max(0, head - 40000).toString(16)}`, toBlock: `0x${head.toString(16)}` }]).catch(() => null); return Array.isArray(wide) && wide.length >= got.length ? { logs: wide, from: head - 40000 } : { logs: got, from: head - n }; } } catch (e) { last = e; } }
  throw last instanceof Error ? last : new UpstreamError(`${chain}: no logs`);
}
type Full = Log & { address?: string };
/**
 * A pool with few trades drowns in the transfers of a large token. So its own transfers are looked up over more blocks,
 * and then the whole transactions behind them, because only those show who stands at the end of a router.
 */
async function quiet(ask: Node, chain: string, token: string, pool: string, head: number, receipts: typeof receiptsOf): Promise<{ logs: Log[]; from: number } | null> {
  const at = `0x${'0'.repeat(24)}${pool.slice(2)}`, hex = (n: number) => `0x${Math.max(0, n).toString(16)}`; let best: { txs: string[]; from: number } | null = null;
  // A public node refuses a call now and then, so each one gets a second try.
  const leg = async (n: number, topics: (string | null)[]) => { const go = () => ask<Log[]>(chain, 'eth_getLogs', [{ address: token, topics, fromBlock: hex(head - n), toBlock: hex(head) }]).catch(() => null), one = await go(); if (Array.isArray(one)) return one; await new Promise((r) => setTimeout(r, 400)); return go(); };
  for (const n of [7000, 40000]) {
    const legs = await Promise.all([[TRANSFER, at], [TRANSFER, null, at]].map((topics) => leg(n, topics)));
    if (!legs.every((l): l is Log[] => Array.isArray(l))) { if (best) break; continue; }
    const when = new Map<string, number>(); for (const l of legs.flat()) when.set(l.transactionHash, Number(l.blockNumber));
    const txs = [...when].sort((a, b) => b[1] - a[1]); best = { txs: txs.slice(0, 64).map(([t]) => t), from: txs.length > 64 ? txs[63]![1] : head - n }; if (txs.length >= 40) break;
  }
  if (!best || !best.txs.length) return null;
  const got = await receipts<Full>(chain, best.txs), gone = best.txs.filter((t) => !got.some((g) => g.tx === t)); if (gone.length) got.push(...await receipts<Full>(chain, gone)); if (got.length < best.txs.length * 0.9) return null;
  const order = new Map(got.map((g) => [g.tx, g.logs]));
  // The oldest comes first, as in the logs of a node.
  return { from: best.from, logs: [...best.txs].reverse().flatMap((t) => (order.get(t) ?? []).filter((l) => l.address?.toLowerCase() === token && l.topics[0] === TRANSFER).map((l) => ({ ...l, transactionHash: t }))) };
}
/** The volume that one wallet took out of the pool, sent to another one, and that one brought back, each in a later block. Liquidity that is moved looks the same, so this is shown and gives no verdict. Null when the node does not answer. */
async function handed(ask: Node, chain: string, token: string, pool: string, rows: Edge[], found: { logs: Log[]; from: number }, traders: string[], head: number): Promise<number | null> {
  if (traders.length < 2) return 0; if (traders.length > 120) return null;
  const at = new Map(found.logs.map((l) => [l.transactionHash, Number(l.blockNumber)])), topic = traders.map((a) => `0x${'0'.repeat(24)}${a.slice(2)}`), hex = (n: number) => `0x${Math.max(0, n).toString(16)}`;
  const got = await ask<Log[]>(chain, 'eth_getLogs', [{ address: token, topics: [TRANSFER, topic, topic], fromBlock: hex(found.from), toBlock: hex(head) }]).catch(() => null); if (!Array.isArray(got)) return null;
  const near = (x: number, y: number) => Math.abs(x - y) <= 0.03 * Math.max(x, y), used = new Set<Edge>(); let sum = 0;
  for (const e of edges(got)) {
    if (e.from === e.to) continue; const when = Number(got.find((l) => l.transactionHash === e.tx)!.blockNumber);
    const buy = rows.find((x) => !used.has(x) && x.from === pool && x.to === e.from && near(x.amount, e.amount) && (at.get(x.tx) ?? Infinity) < when), sell = rows.find((x) => !used.has(x) && x.to === pool && x.from === e.to && near(x.amount, e.amount) && (at.get(x.tx) ?? -1) > when);
    if (buy && sell) { used.add(buy); used.add(sell); sum += buy.amount + sell.amount; }
  }
  return sum;
}
/** Signs that a question can describe in words. */
const PATTERNS: [RegExp, string][] = [
  [/\b(?:same|only) (?:two|2|few|three|3|pair of) (?:wallets?|addresses|accounts?|traders?)\b|\bbetween (?:only |just )?(?:the same )?(?:two|2) (?:wallets?|addresses|accounts?)\b|\b(?:trad(?:es?|ed|ing)|transactions?|transfers?|volume|swaps?|swapped|sells?|passed|moves?)\b[^.?!;]{0,50}\bbetween (?:only |just )?(?:the same )?(?:three|3|four|4|five|5|a few) (?:wallets?|addresses|accounts?)\b|\bback and forth\b/i, 'the trades go between the same few wallets'],
  [/\b(?:of|for|at) exactly [$€£]?\s?\d[\d,.]*|\b(?:same|identical|equal) (?:size|amount|quantity|volume)s?\b/i, 'the trades have the same size'],
  [/\b(?:buys?|bought|sells?|sold)\b[^.?!]{0,60}\b(?:to|from) (?:itself|themselves|himself|herself|their own)\b|\bself[- ]trad\w+|\bboth sides of (?:the|each|every|a|one) (?:trade|deal|swap)s?\b/i, 'one party stands on both sides'],
  [/\b(?:same|one|common|single) (?:funder|funding (?:source|wallet)|source of funds|owner|person)\b|\bfunded (?:by|from) (?:the same|one)\b/i, 'the wallets have one source or one owner'],
];
/** Large tokens of Ethereum, from the same checked list as the TON Direct side. Only these are looked up by name: anybody can call a token PEPE. */
const LARGE: Record<string, string> = { WETH: '0xc02aaa39b223fe8d0a0e5c4f27ead9083c756cc2', USDC: '0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48', USDT: '0xdac17f958d2ee523a2206206994597c13d831ec7', DAI: '0x6b175474e89094c44da98b954eedeac495271d0f', WBTC: '0x2260fac5e5542a773aa44fbcfedf7c193bc2c599', PEPE: '0x6982508145454ce325ddbe47a25d4ec3d2311933', COMP: '0xc00e94cb662c3520282e6f5717214004a7f26888', UNI: '0x1f9840a85d5af5bf1d1762f925bdaddc4201f984', LINK: '0x514910771af9ca656af840dff83e8264ecf986ca', AAVE: '0x7fc66500c84a76ad7e9c93437bfc5ac33e2ddae9', SHIB: '0x95ad61b0a150d79219dcf64e1e6cc01f0b64c4ce', CRV: '0xd533a949740bb3306d119cc777fa900ba034cd52', LDO: '0x5a98fcbea516cf06857215779fd812ca3bef1b32' };
/** "pepe/usdc" and nothing more: the Uniswap pool on Ethereum that holds the most of the second token. */
export async function pairPool(subject: string, ask: Node): Promise<{ pool: string; name: string } | null> {
  const m = /^(?:uniswap\s+)?(v[23]\s+)?\$?([a-z]{2,6})\s?[/-]\s?\$?([a-z]{2,6})(?:\s+(?:pool|pair))?(?:\s+on\s+(?:uniswap(?:\s+on\s+ethereum)?|ethereum))?[?.]?$/i.exec(subject.trim()); if (!m) return null;
  const sym = (x: string) => (/^eth$/i.test(x) ? 'WETH' : x.toUpperCase()), a = sym(m[2]!), b = sym(m[3]!), x = LARGE[a], y = LARGE[b], v = m[1]?.trim().toLowerCase(); if (!x || !y || a === b) return null;
  const word = (h: string) => h.replace(/^0x/, '').padStart(64, '0'), call = async (to: string, data: string) => { const r = await ask('ethereum', 'eth_call', [{ to, data }, 'latest']).catch(() => null); if (r === null) gone = true; return r; };
  let gone = false; const found = (await Promise.all([...(v === 'v2' ? [] : [100, 500, 3000, 10000].map(async (fee) => ({ name: `Uniswap v3 pool ${a}/${b} with the fee ${fee / 10_000}%`, pool: addressIn(await call('0x1f98431c8ad98523631ae4a59f267346ea31f984', `0x1698ee82${word(x)}${word(y)}${word(fee.toString(16))}`)) }))), ...(v === 'v3' ? [] : [call('0x5c69bee701ef814a2b6a3edd4b1652cb9cc5aa6f', `0xe6a43905${word(x)}${word(y)}`).then((r) => ({ name: `Uniswap v2 pool ${a}/${b}`, pool: addressIn(r) }))])])).filter((p): p is { name: string; pool: string } => !!p.pool && !/^0x0+$/.test(p.pool));
  const held = await Promise.all(found.map(async (p) => { const r = await call(y, `0x70a08231${word(p.pool)}`); return { ...p, n: r && /^0x[0-9a-f]+$/i.test(r) ? BigInt(r) : null }; }));
  if (gone || held.some((p) => p.n === null)) return null; // the largest is not known when one of them did not answer
  return held.sort((p, r) => (p.n! < r.n! ? 1 : -1)).find((p) => p.n! > 0n) ?? null;
}
export async function wash(q: { subject: string }, ask: Node = node, many = codesOf, receipts = receiptsOf): Promise<Answer> {
  const subject = clean(q.subject, 1500), all = [...new Set((subject.match(/0x[0-9a-f]{40}(?![0-9a-f])/gi) ?? []).map((a) => a.toLowerCase()))], base = { subject: clean(subject, 200), as_of: new Date().toISOString(), source: 'Transfer events of a public node of the chain, counted by code' };
  if (!subject) throw new InputError('Give "subject": the address of a token or a pool, with its chain.');
  const none = (status: string, why: string): Answer => ({ ...base, status, verdict: 'undetermined', wash_volume_pct: null, signals: [], summary: why, answer: why });
  const count = (s: string) => (/^(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?$/.test(s) ? Number(s.replace(/,/g, '')) : 0), asset = (p: string) => p.replace(/[\s/-]/g, '').replace(/USD[TC]$/, 'USD');
  const venues = [...subject.matchAll(/([A-Z][A-Za-z.]{2,20})\s+([A-Z]{2,6}\s?[/-]?\s?[A-Z]{3,5})\s*=\s*\$?\s*([\d,]+(?:\.\d+)?)\s*\((?:24h\s+)?vol(?:ume)?\.?\s*:?\s*\$?([\d,]+(?:\.\d+)?)/g)].map((m) => ({ name: m[1]!, pair: m[2]!, price: count(m[3]!), volume: count(m[4]!) })).filter((v) => v.price > 0 && v.volume > 0);
  if (!all.length && venues.length === 2 && asset(venues[0]!.pair) === asset(venues[1]!.pair)) {
    const [a, b] = venues as [typeof venues[0], typeof venues[0]], gap = Math.abs(a.price - b.price) / ((a.price + b.price) / 2) * 100, [big, less] = a.volume >= b.volume ? [a, b] : [b, a], times = Math.round(big.volume / less.volume * 10) / 10;
    const why = `No proof of wash trading in these numbers. The prices of ${a.name} and ${b.name} differ by ${gap.toFixed(2)}% (${Math.round(gap * 100)} basis points), ${gap <= 0.5 ? 'which is a normal gap between two venues' : 'which is a wide gap, so check that both prices are from the same minute and in the same currency'}. ${big.name} reports ${times} times the volume of ${less.name}. That alone shows nothing, because venues differ in size. Wash trading shows in who trades with whom: single trades, the same account on both sides, or volume without depth in the order book. These numbers do not have that.`;
    return { ...base, source: 'the numbers in the question, calculated by code', status: 'numbers_only', verdict: 'undetermined', wash_volume_pct: null, signals: [`price gap ${gap.toFixed(2)}%`, `volume ratio ${times}`], summary: why, answer: why };
  }
  const broken = all.length ? null : /\b0x[0-9a-z]{2,64}\b/i.exec(subject)?.[0];
  if (broken) { const odd = [...new Set(broken.slice(2).toLowerCase().replace(/[0-9a-f]/g, ''))]; return none('not_an_address', `Not checked: "${broken}" is not an address of a contract. An address has 40 signs after 0x, and this has ${broken.length - 2}${odd.length ? `, with ${list(odd.map((x) => `"${x}"`))}, which cannot stand in an address` : ''}. Nothing on a chain can be looked up for it, so we do not call it wash trading or clean. Give the full address of the token or the pool, and its chain.`); }
  const told = all.length ? [] : /\b(?:not|never|no|without|different|whether|if|how (?:can|do|does|to|would|could|should))\b|n't\b/i.test(subject) ? [] : PATTERNS.filter(([r]) => r.test(subject)).map(([, t]) => t);
  if (told.length) {
    const strong = told.length > 1, why = `${strong ? 'Yes, that is the typical pattern of wash trading, by the facts in your question' : 'Suspicious, but one sign alone is not enough, by the facts in your question'}: ${list(told)}. What would settle it: the same person behind the wallets (one source of their first funds, or funds that come back), and trades that leave nobody with a gain or a loss except the fees. An arbitrage bot or a market maker can also trade often, but it does not trade with only one partner at one size. We did not read the trades: with the address of the token or the pool and its chain, we count them.`;
    return { ...base, source: 'the facts in the question, held against the usual signs', status: 'from_your_facts', verdict: strong ? 'likely_wash_trading' : 'suspicious', wash_volume_pct: null, signals: told, summary: why.split('.')[0]!, answer: why };
  }
  const known = all.length ? null : await pairPool(subject, ask); if (known) { const r = await wash({ subject: `${known.pool} on ethereum` }, ask, many, receipts); return { ...r, subject: base.subject, pool: known.pool, answer: `We took the ${known.name} on Ethereum (${known.pool}), the one that holds the most ${/\/(\w+)/.exec(known.name)![1]}. The same pair also trades in other places. ${r.answer}` }; }
  if (!all.length) return none('address_needed', 'Not checked: we need the contract address of the token or the pool, and its chain. Many tokens have the same name, so we do not guess which one is meant.');
  const bare = subject.replace(/0x[0-9a-f]+/gi, ' ').replace(/\b[A-Z][A-Za-z]{1,7}\s?\/\s?[A-Z][A-Za-z]{1,7}\b/g, ' ').replace(/\bBinance-Peg\s+\w+/gi, ' '), named = Object.values(CHAINS).some((c) => c.names.some((n) => n !== 'mainnet' && n !== 'op' && ` ${bare.toLowerCase().replace(/[^a-z ]+/g, ' ')} `.includes(` ${n} `))), order = named ? [chainOf(bare)] : ['ethereum', 'base', 'arbitrum', 'bnb chain', 'polygon', 'optimism'];
  const here = await Promise.all(order.map(async (c) => ({ c, code: await ask(c, 'eth_getCode', [all[0], 'latest']).catch(() => undefined) }))), hit = here.find((h) => (h.code ?? '0x').length > 60);
  // The first address can be a pool that is gone, and the second one the token.
  if (!hit && all.length === 2 && named && here.every((h) => h.code !== undefined) && /\bcontract\b/i.test(subject)) { const second = await wash({ subject: subject.replace(new RegExp(all[0]!, 'i'), ' ') }, ask, many); return { ...second, answer: `There is no contract at ${all[0]} on ${order[0]}, so we looked at the other address of your question, ${all[1]}. ${second.answer}` }; }
  if (!hit) return none(here.some((h) => h.code === undefined) ? 'node_not_available' : 'no_contract', here.some((h) => h.code === undefined) ? 'Not checked: a node of the chain did not answer. Try again in a minute.' : `Not checked: ${all[0]} is not a contract on ${list(order, 'or')}. ${all.length > 1 ? 'For a group of wallets, give the token that they trade too.' : 'Give the address of the token or the pool, and its chain.'}`);
  const chain = hit.c, call = (to: string, data: string) => ask(chain, 'eth_call', [{ to, data }, 'latest']).catch(() => null);
  // "FRAX token 0x85... in pair 0x97...": the pool can stand behind its token, so each address is asked for its two tokens.
  const both2 = await Promise.all(all.slice(0, 3).map(async (a) => ({ a, t: (await Promise.all([call(a, '0x0dfe1681'), call(a, '0xd21220a7')])).map(addressIn) })));
  const found2 = both2.find((x) => x.t[0] && x.t[1] && (x.a === all[0] || x.t.includes(all[0]!))), [t0, t1] = found2?.t ?? [null, null], pool = found2 ? found2.a : null;
  const names = pool ? (await Promise.all([call(t0!, '0x95d89b41'), call(t1!, '0x95d89b41')])).map(text) : [text(await call(all[0]!, '0x95d89b41'))];
  // The token that the question names is the one to count.
  const wanted = pool ? all.filter((a) => a !== pool && (a === t0 || a === t1)) : [], token = wanted.length === 1 ? wanted[0]! : pool ? (COMMON.test(names[0]!) ? t1! : t0!) : all[0]!, symbol = (pool ? names[token === t0 ? 0 : 1] : names[0]) || 'the token';
  const head = Number(await ask(chain, 'eth_blockNumber', [])); let found = await logs(ask, chain, token, head);
  let rows = edges(found.logs); if (pool) rows = rows.filter((e) => e.from === pool || e.to === pool);
  let traced = false; if (pool && new Set(rows.map((e) => e.tx)).size < 10) { const more = await quiet(ask, chain, token, pool, head, receipts).catch(() => null); if (more) { const r2 = edges(more.logs).filter((e) => e.from === pool || e.to === pool); if (r2.length >= rows.length) { found = more; traced = true; rows = r2; } } }
  const blocks = head - found.from, txs = new Set(rows.map((e) => e.tx)).size, where = pool ? `the pool ${names.filter(Boolean).join('/') || short(pool)}` : symbol, span = `the last ${blocks} blocks on ${chain}`;
  if (!txs) return { ...none('not_enough_data', `Not enough data: ${where} has no transaction with a change of owner in ${span}. With no volume, the share of round trips by one address and the share of paths over several wallets are both undefined, and not zero.`), chain, pool, token, transactions: 0, blocks };
  const sums = new Map<string, number>(), sides = new Map<string, Set<string>>(); for (const e of rows) for (const [a, b] of [[e.from, e.to], [e.to, e.from]] as const) { sums.set(a, (sums.get(a) ?? 0) + e.amount); sides.set(a, (sides.get(a) ?? new Set()).add(b)); }
  const top = [...sums].sort((a, b) => b[1] - a[1]).slice(0, 14).map(([a]) => a), codes = await many(chain, top).catch(() => null);
  const blind = () => none('node_not_available', 'Not checked: a node of the chain did not tell which addresses are contracts. Without that, a pool looks like a wallet. Try again in a minute.');
  if (!codes) return blind();
  // A wallet with a delegation (EIP-7702) has a short code and is still a wallet.
  const hubs = new Set(top.filter((a, i) => a === pool || ((codes[i] ?? '0x').length > 60) || (sides.get(a)?.size ?? 0) >= 25));
  // Two contracts that trade with each other are pools and bots, so the partners of the largest round trips are looked up too.
  const seen = new Set(top), more = [...new Set(circles(rows, (a) => hubs.has(a)).direct.slice(0, 20).flatMap((p) => [p.a, p.b]))].filter((a) => !seen.has(a)).slice(0, 30), more2 = more.length ? await many(chain, more).catch(() => null) : [];
  if (!more2) return blind();
  more.forEach((a, i) => { if ((more2[i] ?? '0x').length > 60) hubs.add(a); });
  const c = circles(rows, (a) => hubs.has(a));
  // A pool shows only its own legs. A wallet that buys and hands on to another one that sells stands in the transfers between the traders, so those are read too.
  const over = pool ? await handed(ask, chain, token, pool, rows, found, [...sums.keys()].filter((a) => !hubs.has(a)), head) : null, overShare = over === null || !c.total ? null : Math.min(100, over / c.total * 100);
  const places = Number((await call(token, '0x313ce567')) ?? NaN), amount = Number.isInteger(places) && places <= 36 ? `${(c.total / 10 ** places).toLocaleString('en-US', { maximumSignificantDigits: 6 })} ${symbol}` : null;
  const kinds = pool ? `${r1(c.part.pool + c.part.self)}% of the volume is what one address moved out of the pool and back into it, and ${overShare === null ? 'the paths over several wallets could not be read now' : `${r1(overShare)}% is a path over two wallets: one takes tokens out of the pool, sends them to the other, and that one brings them back in a later block (we read the transfers between the traders of this pool for that; moved liquidity looks the same, so it does not count for the verdict, and longer paths are not looked for)`}` : `${r1(c.part.pool)}% of the volume is an address that sold back what it bought through a contract, ${r1(c.part.direct)}% goes back and forth between two wallets, and ${r1(c.part.rings)}% runs in a ring over three wallets; longer rings are not looked for`;
  const routed = `An amount that passes through routers inside one transaction counts for the address at its end${traced ? ', and for this we read the whole transactions' : ''}.`;
  if (txs < 10) return { ...none('not_enough_data', `Not enough data: ${where} has only ${txs} transaction${txs === 1 ? '' : 's'} with a change of owner in ${span}.${amount ? ` The volume in them is ${amount}, the base of these shares.` : ''} By kind: ${kinds}. ${routed} From so few nobody can tell wash trading from normal trade. An arbitrage bot leaves the same pattern, so a round trip alone shows no bad intent.`), chain, pool, token, transactions: txs, blocks };
  const wallets = [...sums].filter(([a]) => !hubs.has(a)).sort((a, b) => b[1] - a[1]), traded = wallets.reduce((n, [, v]) => n + v, 0), few = traded ? wallets.slice(0, 3).reduce((n, [, v]) => n + v, 0) / traded * 100 : 0;
  const both = [...c.pool, ...c.direct], sum = both.reduce((n, p) => n + p.volume, 0), lead = sum ? both.slice(0, 3).reduce((n, p) => n + p.volume, 0) / sum * 100 : 0, strong = c.part.direct + c.part.rings + c.part.self, tight = c.share >= 50 && few >= 60, upper = r1(c.share), loose = c.share >= 40 && few >= 40, share = tight || loose ? upper : r1(strong);
  // Buying and selling through a pool is what every bot does. It counts only if a few wallets make most of the volume that way.
  const verdict = strong >= 30 || tight ? 'likely_wash_trading' : strong >= 20 || loose ? 'suspicious' : 'no_clear_sign';
  const signals = [
    ...(c.part.self >= 0.05 ? [`${r1(c.part.self)}% of the volume are transfers of an address to itself`] : []),
    ...(c.part.rings >= 0.05 ? [`${c.rings.length} ring${c.rings.length === 1 ? '' : 's'} A to B to C to A with nearly equal amounts, ${r1(c.part.rings)}% of the volume, for example ${c.rings[0]!.way.map(short).join(' to ')}`] : []),
    ...(c.direct.length ? [`${c.direct.length} pair${c.direct.length === 1 ? '' : 's'} of wallets sent the token to each other and back, ${r1(c.part.direct)}% of the volume, the largest ${short(c.direct[0]!.a)} and ${short(c.direct[0]!.b)} in ${c.direct[0]!.n} transfers`] : []),
    ...(c.pool.length ? [`${c.pool.length} address${c.pool.length === 1 ? '' : 'es'} bought and sold back through the same contract, ${r1(c.part.pool)}% of the volume${sum ? `; the top three round trips make ${r1(lead)}% of that` : ''}`] : []),
    `the three most active wallets make ${r1(few)}% of the volume of all ${wallets.length} wallets`,
  ];
  const volume = amount ? `, with ${amount} of volume, which is the base of every percentage here` : '';
  const summary = `${{ likely_wash_trading: 'Strong pattern of wash trading', suspicious: 'Suspicious: a part of the volume goes in a circle', no_clear_sign: 'No clear sign of wash trading' }[verdict]} for ${where}: ${pool ? `${upper}% of the volume was bought and sold back by the same address` : `${share}% of the volume went ${tight ? 'out and back by a few wallets' : loose ? 'out and back, also through a pool,' : 'back and forth between wallets'}`} in ${span}.`;
  return { ...base, status: 'checked', verdict, wash_volume_pct: share, round_trips_pct: upper, signals, summary, chain, pool, token, transactions: txs, wallets: wallets.length, blocks, answer: `${summary}${!pool && all.length === 2 ? ` The other address, ${all[1]}, ${both2[1]?.t[0] && both2[1].t[1] ? 'is a pool of two other tokens' : 'did not answer as a pool of two tokens'}, so this is the whole token and not one pool.` : ''} We read ${txs} transactions${volume}. By kind: ${kinds}. ${routed} ${signals.map((s) => s[0]!.toUpperCase() + s.slice(1)).join('. ')}. With all purchases that were sold again through a pool${over ? ' and the paths over two wallets' : ''} it would be at most ${r1(Math.min(100, c.share + (overShare ?? 0)))}%, but arbitrage bots and market makers do that too, so we do not count them as wash trading${tight || loose ? ', except here, where three wallets make a large part of all volume' : ''}. The chain does not show who owns a wallet: two wallets of one exchange also send to each other, and trades on exchanges off the chain are not in it.` };
}
