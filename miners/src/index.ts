import { joined, lead, pair } from './pairs';
import { all, atLeast, batch, several } from './several';
import { atBlock } from './atblock';
import { filled, native } from './filled';
import { authentic, codeIn, unproven } from './authentic';
import { InputError, UpstreamError } from './errors';
import { fleets, hashprice } from './hashprice';
import { first, helped, verdictOn } from './said';
import { invoice } from './invoice';
import { dns } from './names';
import { lookupTx } from './lookup';
import { route } from './route';
import { NO_TEST_NET, gasMore, testNet } from './gasmore';
import { signed } from './signed';
import { validator } from './validator';
import { front } from '../../checks/src/front';
import { tidied } from '../../checks/src/tidy';
import { crossing } from './crossing';
import { satoshis, small, wrongLength, shortAddress, emptySaid, noSwap, rateSaid, stated, claims, enough, halving, limit } from './limit';
import { profit } from './profit';
import { direct, farm, machines, overLine, perKwh, schedule, feeShare, manyCalls, needed, portion } from './farm';
import { conflicts, verify } from './verify';
import { chainsIn, EVM, farOnly, findTonAddress, resolveChain } from './chains';
import { parseTonAddress } from './ton';
import { yields } from './yields';
import { balance, gas, liquidity, supply, type Answer } from './services';

/** The network has its own words for a verdict. `finding` keeps the exact reason. A number that is only well formed stays "Inconclusive". */
const inWords = (finding: unknown, real: unknown, no: string) => ({ verdict: real === true ? 'Authentic' : real === false ? no : 'Inconclusive', finding });

/** Names of parameters that the log may hold. */
const KNOWN = new Set(['question', 'account', 'address', 'amount', 'asset', 'block', 'block_height', 'brand', 'chain', 'chains', 'checksum', 'code', 'currency', 'document', 'domain', 'efficiency', 'from', 'memo', 'merchant', 'metric', 'name', 'network', 'order_id', 'pool', 'product', 'project', 'protocol', 'symbol', 'record_type', 'reference', 'signature', 'signer', 'since', 'timestamp', 'to', 'token', 'tx_hash', 'type', 'unit', 'validator', 'validator_index']);

/** The exact sum of decimal texts, or null when one is no number. */
export function total(l: string[]): string | null {
  if (!l.length || l.some((x) => !/^\d+(?:\.\d+)?$/.test(x))) return null; const d = Math.max(...l.map((x) => (x.split('.')[1] ?? '').length)), n = l.reduce((s, x) => { const [w, f = ''] = x.split('.'); return s + BigInt(w + f.padEnd(d, '0')); }, 0n).toString().padStart(d + 1, '0');
  return d ? `${n.slice(0, -d)}.${n.slice(-d)}`.replace(/\.?0+$/, '') : n;
}
/** "On Base and on Ethereum" asks for two answers. One of them alone, without a word on the other, would mislead. */
/** "Is there more USDC on Base or on Arbitrum?" The chain with more goes first. */
export function moreOn(s: string, a: Answer): Answer {
  const l = (Array.isArray(a.chains) ? a.chains as { chain: string; total_supply?: unknown }[] : []).flatMap((x) => (typeof x.total_supply === 'number' ? [{ c: x.chain, n: x.total_supply }] : [])).sort((x, y) => y.n - x.n);
  if (l.length < 2 || l.length !== (a.chains as unknown[]).length || !/\b(?:more|less|fewer|most|least|larger|bigger|largest|biggest|smaller|higher|lower|which|compar\w*|versus|vs)\b/i.test(s)) return a;
  const show = (n: number) => n.toLocaleString('en-US', { maximumFractionDigits: 2 });
  return { ...a, answer: `${l[0]!.n === l[1]!.n ? 'The same on the first two' : `More on ${l[0]!.c}`}: ${l.map((x) => `${show(x.n)} on ${x.c}`).join(', ')}${l.length === 2 ? `, a difference of ${show(l[0]!.n - l[1]!.n)}` : ''}. ${a.answer}` };
}

export async function each(q: URLSearchParams, one: (chain: string | null) => Promise<Answer>, field: string): Promise<Answer> {
  // "ethereum, base" in the field asks for two chains.
  const told = q.get('chain') ?? '', two = /[,;&+]|\band\b/i.test(told) && !/\bL2\b|layer|rollup/i.test(told) ? chainsIn(told) : [];
  // The words of the question go before the field: "only on Ethereum, not Base".
  if (two.length > 1) { const asked = q.get('question') ?? '', kept = chainsIn(asked.replace(/\b(?:not|except|excluding|without|rather than|instead of)\s+(?:on\s+|for\s+|the\s+)?\w+/gi, ' ')); q = new URLSearchParams(q); if (kept.length === 1) return one(kept[0]!); q.delete('chain'); if (!kept.length) q.set('question', `On ${two.join(' and ')}`); }
  const s = (q.get('question') ?? '').replace(/\bbase(?=[\s-]+(?:fees?|units?|layers?|cost)\b)|\b(?:layer[- ]?[12]|L[12]|rollup)\s+(?:on|of|for)\s+Ethereum\b|\bEthereum\s+(?:layer|L2|rollup)\S*|\b\d[\d.,]*\s*(?:ETH|POL|BNB|AVAX)\b|\b(?:in|of) (?:ETH|POL|BNB|AVAX)\b|(?<=\b(?:Avalanche|Polygon|Arbitrum|Base|Optimism|BNB|BSC|TON|C-Chain|Chain|PoS|One)\s)mainnet\b/gi, ' '), names = chainsIn(s);
  // "Only Ethereum, not Base" names two and asks for one.
  if (names.length < 2 || /\bonly\b|\b(?:not|except|excluding|without|rather than|instead of)\s+(?:on\s+|for\s+|the\s+)?(?:Ethereum|ETH|Base|Arbitrum|Optimism|Polygon|BNB|BSC|Avalanche|TON|mainnet)\b/i.test(s) || names.length > 4 || (q.get('chain')?.trim() && !names.includes(resolveChain(q.get('chain'), '')))) return one(q.get('chain'));
  const all = await Promise.all(names.map((c) => one(c).then((a) => ({ c, a }), (e) => { if (!(e instanceof InputError || e instanceof UpstreamError)) console.error('each', c, e); return { c, a: null }; }))), got = all.filter((x): x is { c: string; a: Answer } => x.a !== null), miss = all.filter((x) => !x.a).map((x) => x.c);
  if (!got.length) return one(q.get('chain') || names[0]!);
  const low = field === 'gas_price_gwei' && got.length > 1 ? [...got].sort((x, y) => Number(x.a[field]) - Number(y.a[field])) : null;
  if (got.length === 1 && !miss.length) return got[0]!.a;
  const coins = [...new Set(got.map((x) => String(x.a.token_symbol ?? x.a.symbol ?? x.a.token ?? x.a.unit ?? '')))], sum = field === 'balance' && got.length > 1 && coins.length === 1 && coins[0] ? total(got.map((x) => String(x.a.balance_exact ?? ''))) : null;
  // A block, a price or a time belongs to one chain, so each stands with its chain and none for all.
  return { chain: got.map((x) => x.c).join(', '), chains: got.map((x) => ({ chain: x.c, [field]: x.a[field] ?? null, block: x.a.block ?? null, source: x.a.source ?? null, as_of: x.a.as_of ?? null })), source: [...new Set(got.flatMap((x) => (x.a.source ? [String(x.a.source)] : [])))].join('; ') || null, as_of: got.flatMap((x) => (x.a.as_of ? [String(x.a.as_of)] : [])).sort()[0] ?? null, ...(sum === null ? {} : { total: sum }), answer: `${sum === null ? '' : `Together ${sum} ${/^0x/.test(coins[0]!) ? 'tokens' : coins[0]} on ${got.map((x) => x.c).join(', ')}. `}${low && Number(low[0]!.a[field]) < Number(low.at(-1)!.a[field]) ? `Lowest on ${low[0]!.c}: ${low.map((x) => `${x.c} ${x.a[field]} gwei`).join(', ')}. ` : ''}${got.map((x) => x.a.answer).join(' ')}${miss.length ? ` For ${miss.join(' and ')} we have no answer now.` : ''}` };
}

/** "Aave V3 on Arbitrum and Compound V3 on Ethereum": two names, each with its own chain. */
export function compared(s: string, asset: string): { protocol: string; asset: string; chain: string }[] | null {
  if (/\b(?:rather than|instead of|and not|but not)\s+(?:on\s+|from\s+)?\p{Lu}|,\s+not\s+(?:on\s+)?\p{Lu}/u.test(s)) return null; // "on Avalanche rather than Ethereum" wants one of them
  const lent = /\b(?:Aave|Compound|Morpho|Spark(?:Lend)?)\b/i.test(s) && /\b(?:lending|lend|supply|suppl(?:y|ied|iers?)|reserve|market)\b/i.test(s), stake = lent ? [] : ([[/\b(?:lido|w?stETH)\b/i, 'Lido'], [/\brocket[\s-]*pool\b|\brETH\b/i, 'Rocket Pool'], [/\bcoinbase\b|\bcbETH\b/i, 'Coinbase'], [/\bfrax\b|\bsfrxETH\b/i, 'Frax']] as const).filter(([r]) => r.test(s)); if (stake.length === 2 && /\b(?:compar\w*|versus|vs|than|or|better|higher|lower|more|less|difference)\b/i.test(s) && !/\b(?:Aave|Compound|Morpho|Spark)\b/i.test(s)) return stake.map(([, protocol]) => ({ protocol, asset: 'ETH', chain: 'ethereum' }));
  const all = [...s.matchAll(/\b(?:Aave|Compound|Morpho|Spark(?:Lend)?)(?:\s+(?:V?[123]|III)\b)?/gi)], coins = [...new Set(s.replace(/\bon\s+ETH\b/g, ' ').match(/\b(?:USDC|USDT|DAI|WETH|ETH|WBTC)\b/g) ?? [])], token = asset && !(asset === 'ETH' && /\bon\s+ETH\b/.test(s) && coins.length) ? asset : coins[0]; if (all.length === 1 && coins.length === 2 && !/\b(?:both|each|and)\b/i.test(s.slice(0, 5)) && /\b(?:which|or|vs\.?|versus|than|compar\w*)\b/i.test(s)) { const c = chainsIn(s); return c.length < 2 ? coins.map((x) => ({ protocol: all[0]![0].replace(/III/, 'V3'), asset: x, chain: c[0] ?? 'ethereum' })) : null; }
  if (all.length === 1 && token && coins.length < 2 && /\b(?:higher|lower|better|more|less|which|versus|vs|than|compar\w*|difference)\b/i.test(s)) { const c = chainsIn(s.replace(/\b(?:ETH|POL|BNB|AVAX)\b/g, ' ')); if (c.length === 2) return c.map((chain) => ({ protocol: all[0]![0].replace(/III/, 'V3'), asset: token, chain })); }
  if (all.length !== 2 || !token || coins.length > 1) return null; // two coins: which belongs to which name is a guess
  const at = all.map((m, i) => chainsIn(s.slice(m.index, all[i + 1]?.index ?? s.length))); return at.every((c) => c.length === 1) && all[0]![0].slice(0, 4).toLowerCase() !== all[1]![0].slice(0, 4).toLowerCase() ? all.map((m, i) => ({ protocol: m[0].replace(/III/, 'V3'), asset: token, chain: at[i]![0]! })) : null;
}

const ROUTES: Record<string, (q: URLSearchParams) => Promise<Answer>> = {
  '/invoice': async (q) => {
    const order_id = q.get('order_id')?.trim() ?? '', merchant = q.get('merchant') ?? '', memo = q.get('memo')?.trim() ? q.get('memo')! : order_id;
    const address = (s: string) => { const t = findTonAddress(s); return t ? parseTonAddress(t).toRawString() : /0x[0-9a-f]{40}(?![0-9a-f])/i.exec(s)?.[0].toLowerCase(); };
    const [shop, named] = [address(q.get('to') ?? ''), address(merchant)];
    if (shop && named && shop !== named) throw new InputError('"to" and "merchant" are two different addresses.');
    if (q.get('token') && q.get('currency')?.trim() && conflicts('ton', q.get('currency') ?? '', q.get('token')!)) throw new InputError('"token" and "currency" are not the same.');
    const a = await invoice({ to: q.get('to')?.trim() || merchant, amount: q.get('amount') ?? '', token: q.get('token') || (q.get('currency') ?? ''), memo, from: q.get('from') ?? '', since: q.get('since') ?? '', tx_hash: q.get('tx_hash') ?? '', chain: q.get('chain') });
    // "verified" says what this check did: true only when the payment was seen. "paid" keeps "no" and "not known" apart.
    // The payment was compared with the memo. If the order has another number, nothing ties the two together.
    if (a.paid === true && order_id && order_id !== memo) Object.assign(a, { paid: null, status: 'payment_found', answer: `Not clear for this order: ${a.received} ${a.token} arrived with the memo that you sent, but the order number is a different text. If this memo belongs to the order, the order is paid.` });
    return { ...a, order_id: order_id || null, verified: a.paid === true, amount: a.received ?? null, currency: a.token ?? null };
  },
  '/signed': async (q) => { const tail = q.get('checksum') ? /\b(?:followed by|ending (?:with|in)|and then|plus|with)\s+(?:a |an |one )?(?:trailing |final )?(Windows |CRLF |Unix |Linux |LF )?(?:line[- ]ending|line[- ]end|newline|line break|line feed)\b|\b(CRLF)\b/i.exec(q.get('question') || q.get('checksum') || '') : null, a = await signed({ question: q.get('question') ?? '', document: (q.get('document') ?? '') + (tail && q.get('document') && !/\s$/.test(q.get('document')!) ? (/windows|crlf/i.test(tail[1] ?? tail[2] ?? '') ? '\r\n' : '\n') : ''), signature: q.get('signature') ?? '', signer: q.get('signer') ?? '', domain: (q.get('domain') ?? '').trim(), timestamp: (q.get('timestamp') ?? '').trim(), checksum: q.get('checksum') ?? '' }); return { ...a, authentic: a.genuine ?? null, ...inWords(a.status, a.genuine, 'Likely forged'), ...(String(a.status).startsWith('genuine_') ? { verdict: 'Likely authentic' } : {}), evidence: a.answer }; },
  '/balance': async (q) => {
    const off = q.get('address')?.trim() ? null : shortAddress(q.get('question') ?? ''); if (off) return off;
    const pair = await twoHolders(q); if (pair) return pair;
    const s = q.get('question') ?? '', own = native(s, q.get('token')), token = own ? '' : q.get('token') ?? '', coinless = s.replace(/\bbase(?=[\s-]+(?:registrar|implementation|contract)\b)/gi, ' ').replace(/(?<!\b(?:on|and|or|the)\s)\b(?:ETH|POL|BNB|AVAX)\b(?!\s+(?:chain|mainnet|network))/g, ' ').replace(/\bETH(?=\s+and\b)|(?<=\b(?:USDC|USDT|DAI|WETH)\s+(?:and|or)\s+)ETH\b/g, ' '), places = chainsIn(coinless), address = q.get('address') ?? '', evm = /^0x[0-9a-f]{40}$/i.test(address.trim()), other = evm && !own && places.length < 2 && places[0] !== 'ton' ? [...new Set((s.match(/\b(?:USDC|USDT|DAI|WETH|ETH)\b/g) ?? []))] : [];
    // "How much USDC, and how much DAI?" asks for two balances.
    const asked = resolveChain(q.get('chain'), address), home = q.get('chain')?.trim() ? asked : places[0] ?? asked;
    if (other.length > 1 && other.length < 6 && (!token || other.includes(token))) { const all = await Promise.all(other.map((t) => balance({ address, chain: home, token: t !== 'ETH' ? t : EVM[home]?.symbol === 'ETH' ? '' : 'WETH' }).then((a) => ({ t, a }), (e) => { if (e instanceof InputError || e instanceof UpstreamError) return { t, a: null }; throw e; }))), got = all.filter((x) => x.a), miss = all.filter((x) => !x.a).map((x) => x.t); const two = got.length === 2 && typeof got[0]!.a!.balance === 'number' && typeof got[1]!.a!.balance === 'number' ? lead(s, [got[0]!.t, got[1]!.t], got[0]!.a!.balance as number, got[1]!.a!.balance as number, 'the larger number of coins', (n) => n.toLocaleString('en-US', { maximumFractionDigits: 4 })) : ''; if (got.length) return { ...got[0]!.a!, ...(got.length > 1 ? { balances: got.map((x) => ({ token: x.t === 'ETH' && EVM[home]?.symbol !== 'ETH' ? 'WETH' : x.t, balance: x.a!.balance ?? null })) } : {}), answer: `${two}${got.map((x) => x.a!.answer).join(' ')}${miss.length ? ` For ${miss.join(' and ')} we have no answer now.` : ''}` }; }
    return small(s, emptySaid(s, await (evm ? each(new URLSearchParams({ ...Object.fromEntries(q), question: coinless }), (chain) => balance({ address, chain, token }), 'balance') : balance({ address, chain: q.get('chain'), token }))));
  },
  '/at-block': async (q) => {
    const pair = await twoBlocks(q); if (pair) return pair;
    const a = await atBlock({ address: q.get('address') ?? '', block: q.get('block') ?? '', chain: q.get('chain'), metric: q.get('metric') ?? '' });
    return /\bcirculating supply\b/i.test(q.get('question') ?? '') && /supply/i.test(q.get('metric') ?? '') ? { ...a, answer: `${a.answer} This is the total supply on this chain and not the circulating supply: a contract does not say which coins circulate.` } : a;
  },
  '/hashprice': async (q) => portion(q.get('question') ?? '', needed(q.get('question') ?? '', feeShare(q.get('question') ?? '', schedule(q.get('question') ?? '', perKwh(q.get('question') ?? '', overLine(q.get('question') ?? '', await (async () => { const half = await halving(q.get('question') ?? '', () => hashprice({ network: '', unit: '', efficiency: '', block_height: '', fees: '' })); if (half) return half; if (fleets(q.get('question') ?? '')) return hashprice({ network: '', unit: '', efficiency: '', block_height: '', fees: '', question: q.get('question')! }); if (machines(q.get('question') ?? '')) { const b = await hashprice({ network: '', unit: '', efficiency: '', block_height: '', fees: '' }), f = farm(q.get('question') ?? '', b); if (f) return { ...b, ...f, block_height: b.block ?? null }; } const a = await hashprice({ network: q.get('network') ?? '', unit: q.get('unit') ?? '', efficiency: (q.get('efficiency') ?? '').trim().replace(/^(\d+),(\d{1,2})$/, '$1.$2'), block_height: q.get('block_height') ?? '', fees: q.get('fees') ?? '' }); const r = satoshis(q.get('question') ?? '', { ...a, ...profit(q.get('question') ?? '', a), block_height: a.block ?? null }); return /\b(?:subsidy|block reward)\b/i.test(q.get('question') ?? '') ? stated(q.get('question') ?? '', 'block_subsidy_btc', 'block subsidy in BTC', r) : r; })())))))),
  '/supply': async (q) => stated(q.get('question') ?? '', 'total_supply', 'total supply', await limit(q.get('question') ?? '', moreOn(q.get('question') ?? '', await each(q, (chain) => supply({ token: q.get('token') ?? '', chain }), 'total_supply')))),
  '/liquidity': async (q) => {
    const a = await liquidity({ pool: q.get('pool') ?? '', chain: q.get('chain') }), s = q.get('question') ?? '', t = filled('/route', new URLSearchParams({ question: s }));
    // "Can I sell 500 ETH without moving the price by 1%?" needs a quote for that size, not only the depth.
    if (!t.get('amount') || !/\b(?:sell|swap|trade|exchange|convert|slippage|impact|mov(?:e|es|ing))\b/i.test(s)) return a;
    const r = await route({ from: t.get('from') ?? '', to: t.get('to') ?? '', amount: t.get('amount')!, chain: q.get('chain') || t.get('chain'), question: s }).catch(() => null) as Record<string, unknown> | null, pct = r?.price_impact_percent;
    if (!r || typeof pct !== 'number') return a;
    const cap = Number(/(?:more than|over|above|under|below|within|less than|at most|by)\s+(\d+(?:\.\d+)?)\s?%/i.exec(s)?.[1] ?? NaN), lead = !Number.isFinite(cap) ? '' : /\b(?:without|keep\w*|stay\w*|under|below|within|less than|at most)\b/i.test(s) && !/\b(?:cause|more than \d[^?]*(?:impact|slippage))\b/i.test(s.replace(/without[^?]*/i, '')) ? (pct <= cap ? 'Yes: ' : 'No: ') : '';
    return { ...a, price_impact_percent: pct, answer: `${lead ? `${lead}a` : 'A'} quote just now for ${t.get('amount')} ${t.get('from')} into ${t.get('to')} moves the price by ${pct}%${Number.isFinite(cap) ? `, ${pct <= cap ? 'under' : 'over'} your limit of ${cap}%` : ''}. That is for the best route we found, which can use more than one pool. ${a.answer}` };
  },
  '/verify': async (q) => {
    const min = q.get('amount') ?? ''; if (min && q.get('to')?.trim() && atLeast(q.get('question') ?? '', min)) { const r = await verify({ tx_hash: q.get('tx_hash') ?? '', chain: q.get('chain'), from: q.get('from') ?? '', to: q.get('to') ?? '', amount: '', token: q.get('token') ?? '' }), got = Number(r.amount); if (r.verified === true && got >= Number(min.replace(/[^\d.]/g, ''))) return { ...r, minimum: min, answer: `Yes, at least ${min}: ${r.amount} ${r.token} arrived. ${r.answer}` }; }
    return verify({ tx_hash: q.get('tx_hash') ?? '', chain: q.get('chain'), from: q.get('from') ?? '', to: q.get('to') ?? '', amount: q.get('amount') ?? '', token: q.get('token') ?? '' });
  },
  '/gas': async (q) => manyCalls(q.get('question') ?? '', await (/^[\d,]+ gas$/.test(q.get('block')?.trim() ?? '') || !/\bblocks?\b/i.test(q.get('question') ?? '') && !/^\d+$/.test(q.get('block')?.trim() ?? '') && q.get('block')?.trim() && chainsIn(q.get('question') ?? '').length > 1 ? each(q, (chain) => gas({ chain: chain ?? '', block: q.get('block')! }), 'gas_price_gwei') : q.get('block')?.trim() ? gas({ chain: q.get('chain') ?? '', block: q.get('block') ?? '', question: q.get('question') ?? '' }) : limit(q.get('question') ?? '', await each(q, (chain) => gas({ chain: chain ?? '', block: '' }), 'gas_price_gwei'), 'gas_price_gwei', String.raw`(?=\s*gwei\b)`, ' gwei'))),
  '/yield': async (q) => { const two = compared(q.get('question') ?? '', q.get('asset') ?? ''); if (two && !q.get('project')) { const all = await Promise.all(two.map((x) => yields({ ...x, question: '' }).then((a) => ({ x, a }), (e) => { if (e instanceof InputError || e instanceof UpstreamError) return { x, a: null }; throw e; }))), got = all.filter((z) => z.a && typeof (z.a as { apy_percent?: unknown }).apy_percent === 'number'), miss = all.filter((z) => !got.includes(z)); if (got.length > 1 || (got.length && miss.length)) { const rate = (z: (typeof all)[number]) => Number((z.a as { apy_percent?: unknown }).apy_percent), best = [...got].sort((a, b) => rate(b) - rate(a))[0]!; return { status: 'ok', compared: all.map((z) => ({ protocol: z.x.protocol, chain: z.x.chain, asset: z.x.asset, apy_percent: got.includes(z) ? rate(z) : null })), source: got.map((z) => z.a!.source).join('; '), as_of: got[0]!.a!.as_of ?? null, answer: `${got.length > 1 ? rate(got[0]!).toFixed(2) === rate(got[1]!).toFixed(2) ? 'Both give the same rate, to two decimals. ' : `Higher: ${got[0]!.x.asset !== got[1]!.x.asset ? `${best.x.asset} on ` : ''}${best.x.protocol} on ${best.x.chain}${got.length === 2 ? `, by ${Math.round(Math.abs(Number((got[0]!.a as { apy_percent?: unknown }).apy_percent) - Number((got[1]!.a as { apy_percent?: unknown }).apy_percent)) * 100)} basis points` : ''}. ` : ''}${got.map((z) => z.a!.answer).join(' ')}${miss.length ? ` For ${miss.map((z) => `${z.x.protocol} on ${z.x.chain}`).join(' and ')} we have no rate for this asset.` : ''}` }; } }
    const r = await yields({ protocol: q.get('protocol') || q.get('project') || '', asset: q.get('asset') || q.get('symbol') || '', chain: q.get('chain'), question: q.get('question') ?? '' }), apy = (r as { apy_percent?: unknown }).apy_percent; return typeof apy === 'number' ? rateSaid(q.get('question') ?? '', 'apy_percent', 'rate now', limit(q.get('question') ?? '', { ...r, supply_apy: Math.round(apy * 1e6) / 1e4 }, 'apy_percent', String.raw`(?=\s*(?:%|per ?cent))`, '%')) : r; },
  '/validator': async (q) => {
    // Each validator gets the next number in a list of a few million. A longer number stands for none.
    const put = (q.get('validator') ?? q.get('validator_index') ?? '').trim(), far = /^[1-9]\d{8,29}$/.test(put) ? put : !put && /\bvalidator\s*(?:index|number|no\.?|#)?\s*#?([1-9]\d{8,29})\b/i.exec(q.get('question') ?? '')?.[1]; if (far && !/\b(?:TON|gram|toncoin)\b/i.test(`${q.get('chain') ?? ''} ${q.get('question') ?? ''}`)) return { chain: 'ethereum', validator: null, status: 'not_found', active: false, source: 'the length of the validator index', as_of: new Date().toISOString(), answer: `There is no Ethereum validator with the number ${far}. The numbers are given out one after the other, and the list has a few million entries, so a number of ${far.length} digits stands for none. Check the number again, or send the public key of the validator (0x and 96 signs).` };
    if (!put && /\bhow many\b[^?]{0,60}\bvalidators\b/i.test(q.get('question') ?? '')) return { validator: null, status: 'not_covered', source: 'none', as_of: new Date().toISOString(), answer: 'We do not count the validators of a network. We read one validator at a time: its state, its balance, and whether it was slashed. For the total, look at an explorer of the beacon chain, such as beaconcha.in. For one validator, send its number or its public key.' };
    return validator({ validator: q.get('validator_index') ?? q.get('validator') ?? '', chain: q.get('chain') });
  },
  '/dns': async (q) => {
    const kinds = (q.get('record_type') ?? q.get('type') ?? '').split(',').filter(Boolean);
    if (kinds.length === 2) { const [x, y] = await Promise.all(kinds.map((type) => dns({ name: q.get('name') ?? '', type }))), n = [x, y].map((r) => r!.network === 'dns' ? (r!.records as unknown[]).length : null); return { ...joined([`${kinds[0]} records`, `${kinds[1]} records`], x!, y!, n.every((v) => v !== null) ? (n[0] && n[1] ? `Yes, it has both ${kinds[0]} and ${kinds[1]} records. ` : n[0] || n[1] ? `It has ${kinds[n[0] ? 0 : 1]} records, but no ${kinds[n[0] ? 1 : 0]} records. ` : `It has neither ${kinds[0]} nor ${kinds[1]} records. `) : ''), name: q.get('name') ?? '', has_record: n.some(Boolean) }; }
    const a = await dns({ name: q.get('name') ?? '', type: q.get('record_type') ?? q.get('type') ?? '' });
    return { ...a, has_record: a.exists === null ? null : a.network === 'dns' ? (a.records as unknown[]).length > 0 : a.exists };
  },
  '/authentic': async (q) => { const off = q.get('product')?.trim() || q.get('brand')?.trim() ? null : wrongLength(q.get('question') ?? ''); if (off) return off; const product = q.get('product')?.trim() ?? '', code = q.get('code')?.trim() || codeIn(product); const a = !code && product ? unproven(product) : await authentic({ code, brand: [q.get('brand'), product].filter(Boolean).join(' ') }); return { ...a, ...inWords(a.verdict, a.authentic, 'Likely counterfeit'), ...(a.verdict === 'invalid_number' ? { verdict: 'Invalid number, item not proven' } : {}), evidence: a.answer }; },
  // A Bitcoin hash has the same form. Searching it on other chains and calling it wrong would mislead.
  '/tx': async (q) => /\b(?:bitcoin|btc|litecoin|dogecoin|solana|tron)\b/i.test(`${q.get('chain') ?? ''} ${q.get('question') ?? ''}`) && !chainsIn(`${q.get('chain') ?? ''} ${q.get('question') ?? ''}`).length ? { verified: false, status: 'chain_not_covered', tx_hash: q.get('tx_hash') || null, chain: null, source: 'none', as_of: new Date().toISOString(), answer: `Not looked up: this service does not read ${/\b(bitcoin|btc|litecoin|dogecoin|solana|tron)\b/i.exec(`${q.get('chain') ?? ''} ${q.get('question') ?? ''}`)![1]!.replace(/^btc$/i, 'Bitcoin')}. It reads TON, Ethereum, Base, Arbitrum, Optimism, Polygon, BNB Chain and Avalanche. So this says nothing about the transaction: it can be real.` } : noSwap(q.get('question') ?? '', claims(q.get('question') ?? '', await lookupTx({ tx_hash: q.get('tx_hash') ?? '', chain: q.get('chain'), account: q.get('account') ?? '' }))),
  '/crossing': (q) => crossing({ reference: q.get('reference') ?? '', chains: q.get('chains') ?? '', question: q.get('question') ?? '' }),
  '/route': async (q) => /\b(?:swap|trade|sell|exchange|convert|route)\b[^.?!]{0,30}\s[-−]\s?\d/i.test(q.get('question') ?? '') || /^\s*[-−]\s?\d/.test(q.get('amount') ?? '') ? { status: 'not_checked', source: 'none', as_of: new Date().toISOString(), answer: 'No route: the amount is below zero, and nobody can swap a negative amount. Send the amount that you give away as a number above zero, for example 500 USDC into ETH.' } : enough(q.get('question') ?? '', await route({ from: q.get('from') ?? '', to: q.get('to') ?? '', amount: q.get('amount') ?? '', chain: q.get('chain'), question: q.get('question') })),
};

const json = (body: unknown, status = 200) => Response.json(front(body), { status, headers: { 'cache-control': 'no-store', 'access-control-allow-origin': '*' } }); // the page that tries every miner lies on another host

/**
 * Reading TON takes 1 to 2 seconds of CPU for a token transfer: the ADNL stream is decrypted and every cell is hashed.
 * That is over the per-request limit of a plain Worker on the free plan, so the reads run in a Durable Object.
 * It stores nothing. Requests are spread over a few objects because each object is single-threaded.
 */
const READERS = 16;

/** The larger one first, in words, and then both full answers. Null when one has no number, or the coins differ. */
function larger(x: Answer | null, y: Answer | null, names: [string, string]): Answer | null {
  if (!x || !y || typeof x.balance !== 'number' || typeof y.balance !== 'number' || x.token_symbol !== y.token_symbol || x.chain !== y.chain) return null;
  const up = x.balance >= y.balance, d = Math.abs(x.balance - y.balance), show = (n: number) => n.toLocaleString('en-US', { maximumFractionDigits: n >= 1 ? 4 : 8 }), [a, b] = up ? [x, y] : [y, x], [m, n] = up ? names : [names[1], names[0]];
  return { ...a, compared: [{ name: names[0], balance: x.balance }, { name: names[1], balance: y.balance }], answer: `${d === 0 ? `Equal: both show ${show(x.balance)} ${x.token_symbol}` : `${m[0]!.toUpperCase()}${m.slice(1)} is the larger one: ${show(a.balance as number)} ${a.token_symbol} against ${show(b.balance as number)} for ${n}, a difference of ${show(d)}`}. ${x.answer} ${y.answer}` };
}
const quiet = (p: Promise<Answer>) => p.catch((e) => { if (e instanceof InputError || e instanceof UpstreamError) return null; throw e; });
const COMPARES = /\b(?:gr[eo]w|chang\w*|between|difference|which|more|less|larger|smaller|higher|lower|richer|compar\w*|versus|vs)\b/i;
/** "Which holds more ETH, 0xA or 0xB?" */
async function twoHolders(q: URLSearchParams): Promise<Answer | null> {
  const s = q.get('question') ?? '', all = [...new Set((s.match(/\b0x[0-9a-fA-F]{40}\b/g) ?? []))], coins = [...new Set(s.match(/\b(?:USDC|USDT|DAI|WETH|ETH)\b/g) ?? [])]; if (all.length !== 2 || !COMPARES.test(s) || coins.length > 1 || chainsIn(s.replace(/\bETH\b/g, ' ')).length > 1) return null;
  const chain = q.get('chain') || chainsIn(s.replace(/\bETH\b/g, ' '))[0] || null, token = coins[0] && coins[0] !== 'ETH' ? coins[0] : q.get('token') && !/^ETH$/i.test(q.get('token')!) && !coins.length ? q.get('token')! : '', [x, y] = await Promise.all(all.map((address) => quiet(balance({ address, chain, token })))); return larger(x!, y!, [all[0]!, all[1]!]);
}
/** "More at block 15,000,000 or at block 16,000,000?" */
async function twoBlocks(q: URLSearchParams): Promise<Answer | null> {
  const s = q.get('question') ?? '', all = [...new Set([...s.matchAll(/\bblocks?\s+(?:number\s+|no\.?\s*)?#?(\d{1,3}(?:,\d{3})+|\d{4,12})(?:\s+(?:and|or|versus|vs)\s+(?:at\s+)?#?(\d{1,3}(?:,\d{3})+|\d{4,12}))?/gi)].flatMap((m) => [m[1], m[2]]).filter((x): x is string => !!x).map((x) => x.replace(/,/g, '')))];
  if (all.length !== 2 || !COMPARES.test(s) || new Set(s.match(/\b0x[0-9a-fA-F]{40}\b/g) ?? []).size > 1 || /\b(?:supply|nonce|transaction count|transactions)\b/i.test(`${s} ${q.get('metric') ?? ''}`) || /\b(?:USDC|USDT|DAI|WETH)\b/.test(s)) return null;
  const address = q.get('address') || /\b0x[0-9a-fA-F]{40}\b/.exec(s)?.[0]; if (!address) return null;
  const [x, y] = await Promise.all(all.map((block) => quiet(atBlock({ address, block, chain: q.get('chain'), metric: q.get('metric') ?? '' })))); return larger(x!, y!, [`the balance at block ${all[0]}`, `the balance at block ${all[1]}`]);
}

/** For these, the question itself often brings the numbers: quotes, rates, an order and its payment. */
const ONE_CHAIN = new Set(['/supply', '/balance', '/gas', '/yield', '/liquidity', '/at-block']);
const FACTS = new Set(['/invoice', '/route', '/yield', '/crossing', '/verify', '/tx', '/validator', '/authentic', '/at-block', '/balance', '/hashprice', '/gas', '/supply', '/liquidity', '/dns', '/signed']);

type Env = { CHECKS?: { fetch(url: string): Promise<Response> }; READER: { idFromName(name: string): unknown; get(id: unknown): { fetch(req: Request): Promise<Response> } } };

/** Puts the answer that follows from the facts of the question before our own finding. Without such an answer, our finding stays as it is. */
/** The last step: what the question asks for and our answer does not say, from the values that we read. The answer itself stays. */
export async function finish(req: Request, res: Response, checks: NonNullable<Env['CHECKS']>): Promise<Response> {
  const { pathname, searchParams } = new URL(req.url), question = searchParams.get('question')?.trim(); if (!question || question.length > 3000 || !res.ok) return res;
  const own = await res.clone().json() as Record<string, unknown>; if (typeof own.answer !== 'string') return res; const { answer: _, source: __, ...rest } = own;
  try {
    const r = await checks.fetch(`https://checks.local/complete?${new URLSearchParams({ for: pathname, question, status: String(own.status ?? own.verdict ?? 'read'), answer: own.answer.slice(0, 2600), data: JSON.stringify(rest).slice(0, 4500) })}`), a = await r.json() as { added?: unknown };
    return r.ok && Array.isArray(a.added) && a.added.length ? json({ ...own, added: a.added, answer: `${a.added.join(' ')} ${own.answer}` }) : res;
  } catch (e) { console.error('finish', String(e)); return res; }
}
/** Our own code decided this from the facts of the question alone. A model that reads the same words again can only make it worse: it put $29.20 over a right $4. */
export const byCode = (own: Record<string, unknown>): boolean => own.status !== 'not_checked' && /^(?:the (?:figures|facts|events|records)\b.*\bin the question\b|SHA-256 of the |computed from the text in the question)/.test(String(own.source ?? ''));
export async function reply(req: Request, res: Response, checks: NonNullable<Env['CHECKS']>): Promise<Response> {
  const { pathname, searchParams } = new URL(req.url), question = searchParams.get('question')?.trim(); if (!question || question.length > 9000 || res.status >= 500) return res;
  const own = await res.clone().json() as Record<string, unknown>; if (own.status === 'counted' || own.status === 'two_answers') return res;
  // Every number of the question has its place in this sum: done. For the rest of our code answers, the other sums may still look, and no model.
  const whole = res.ok && byCode(own); if (whole && /, all of them used$/.test(String(own.source))) return res;
  // We read this balance from the chain, and a question without one number has no facts to work it out from.
  if (res.ok && pathname === '/balance' && typeof own.balance === 'number' && !/\d/.test(question.replace(/\b0x[0-9a-f]+\b|[\w-]+\.(?:eth|ton)\b|\b[EUk0][Qf][\w-]{46}/gi, ' '))) return res; const finding = String(own.answer ?? own.error ?? '').slice(0, 900);
  try {
    const r = await checks.fetch(`https://checks.local/reply?${new URLSearchParams({ for: pathname, question, status: String(own.status ?? 'not_checked'), finding, ...(whole && { whole: '1' }) })}`), a = await r.json() as Record<string, unknown>;
    // A model that only remembers must not stand before a value that we read, and it cannot work out a hash.
    if (['explained', 'from_your_words'].includes(String(a.status)) && (res.ok && !['not_checked', 'source_not_available'].includes(String(own.status)) || pathname === '/signed' && /(?<![0-9a-z])(?:0x)?[0-9a-f]{32,128}(?![0-9a-z])/i.test(question))) return res;
    if (!r.ok || !['from_your_facts', 'facts_not_enough', 'explained', 'from_your_words'].includes(String(a.status))) return res;
    const looked = res.ok && !['not_checked', 'source_not_available'].includes(String(own.status));
    // The question alone was not enough, but we read the pools: that finding is the answer.
    if (looked && a.status === 'facts_not_enough') return res;
    return json({ ...own, error: undefined, ...a, ...(looked && { answer: `${String(a.answer).replace(/ This rests on what your question says \([\s\S]*\)\. We did not check these facts at the source\.$/, ' This part rests on the words of your question alone.')} Our own check: ${own.answer}`, source: `${a.source}. Also: ${own.source ?? 'public nodes'}` }) });
  } catch (e) { console.error('reply', String(e)); return res; }
}

/** "Is this citation genuine?" is a question about a document too, but no signature decides it: the register of the DOI does. */
export async function citation(req: Request, res: Response, checks: NonNullable<Env['CHECKS']>): Promise<Response> {
  const q = new URL(req.url).searchParams, text = [...new Set([q.get('question'), q.get('document'), q.get('checksum')].map((x) => x?.trim() ?? '').filter(Boolean))].join(' '), doi = /\b10\.\d{4,9}\/[^\s"<>?]+/.exec(text)?.[0];
  if (pathOf(req) !== '/signed' || !doi || text.length > 6000 || q.get('signature')?.trim()) return res;
  const own = await res.clone().json() as Record<string, unknown>; if (own.genuine === true || own.genuine === false) return res;
  try {
    const r = await checks.fetch(`https://checks.local/papers?${new URLSearchParams({ query: doi })}`), a = await r.json() as { status?: string; answer?: string; source?: string; papers?: { title?: string; first_author?: string; year?: number | string; standing?: string }[] };
    if (!r.ok || !['found', 'found_but_flagged', 'not_found'].includes(String(a.status))) return res;
    const plain = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase(), said = plain(text.replace(doi, ' ')), p = a.papers?.[0], words = [...new Set(plain(p?.title ?? '').match(/[\p{L}\p{N}]{4,}/gu) ?? [])], share = words.length ? words.filter((w) => said.includes(w)).length / words.length : 0, author = plain(p?.first_author ?? '').split(/[\s,]+/).filter((w) => w.length > 2), named = author.length === 0 || author.some((w) => said.includes(w)), years: string[] = said.match(/\b(?:19|20)\d\d\b/g) ?? [], year = !p?.year || !years.length || years.includes(String(p.year)), titled = said.replace(/[^\p{L}]/gu, '').length > 60;
    const off = [share < 0.7 && 'the title', !named && 'the author', !year && 'the year'].filter(Boolean), record = p ? `"${p.title}" by ${p.first_author ?? 'an unnamed author'}${p.year ? ` (${p.year})` : ''}` : '';
    const [verdict, genuine, words_] = a.status === 'not_found' ? ['Likely forged', false, `No, this citation cannot be right as it stands: ${a.answer}`] as const
      : !titled ? ['Inconclusive', null, `The DOI ${doi} is real. It belongs to ${record}. Compare that with the title and the author that you were given.`] as const
      : off.length ? ['Likely forged', false, `No, this citation is not right: the DOI ${doi} exists, but it belongs to ${record}, and ${off.join(' and ')} in your text ${off.length === 1 ? 'does' : 'do'} not fit that record.`] as const
      : ['Likely authentic', true, `Yes, the citation is genuine: the DOI ${doi} belongs to ${record}, and the title, the author and the year of your text fit.${a.status === 'found_but_flagged' ? ` But do not rely on the work: it is ${p?.standing}.` : ''}`] as const;
    return json({ status: 'citation_checked', genuine, authentic: genuine, verdict, finding: 'citation', source: a.source, as_of: new Date().toISOString(), answer: `${words_} This checks the record in the public register, and not what the work says.`, evidence: words_ });
  } catch (e) { console.error('citation', String(e)); return res; }
}
const pathOf = (req: Request) => new URL(req.url).pathname;

/** This route answers with one JSON string: the finding in words, ready to read or to quote. With format=json it gives every field. */
export async function asText(req: Request, res: Response): Promise<Response> {
  const { pathname, searchParams } = new URL(req.url);
  if (!res.ok || pathname !== '/route' || searchParams.get('format')?.trim().toLowerCase() === 'json') return res;
  const { answer } = await res.clone().json() as { answer?: unknown };
  return typeof answer === 'string' && answer.trim() ? Response.json(answer, { headers: { 'cache-control': 'no-store', 'access-control-allow-origin': '*' } }) : res;
}

export default {
  async fetch(raw: Request, env: Env): Promise<Response> {
    const { pathname } = new URL(raw.url), req = tidied(raw);
    if (req.method !== 'GET') return json({ error: 'Use GET.' }, 405);
    if (pathname === '/') return json({ service: 'ton-direct-miners', routes: Object.keys(ROUTES) });
    if (!ROUTES[pathname]) return json({ error: 'Not found.' }, 404);
    try {
      const res = await env.READER.get(env.READER.idFromName(`reader-${Math.floor(Math.random() * READERS)}`)).fetch(req);
      return await asText(req, !env.CHECKS ? res : pathname === '/signed' ? await citation(req, res, env.CHECKS).then((c) => (c === res ? reply(req, res, env.CHECKS!) : c)) : FACTS.has(pathname) ? await reply(req, res, env.CHECKS).then((c) => (c === res ? finish(req, res, env.CHECKS!) : c)) : await finish(req, res, env.CHECKS));
    } catch (e) {
      console.error(pathname, e);
      return json({ error: 'The reader stopped before it had an answer. Try again.' }, 502);
    }
  },
};

export class Reader {
  async fetch(req: Request): Promise<Response> {
    const url = new URL(req.url);
    const answer = ROUTES[url.pathname];
    try {
      // "The supply of USDT on Tron" must not get the supply on Ethereum.
      const asked = url.searchParams.get('question') ?? '', far = ONE_CHAIN.has(url.pathname) && (!url.searchParams.get('chain')?.trim() || !/\b(?:ethereum|eth)\b/i.test(asked)) ? farOnly(asked) : null;
      const test = url.pathname === '/gas' ? testNet(asked) : null; if (test === '') return json({ ...NO_TEST_NET, as_of: new Date().toISOString() }); if (test) { const more = await gasMore(test, asked); if (more) return json(more); }
      if (url.pathname === '/gas' && /\bzk-?evm\b/i.test(asked) && /\bpolygon\b/i.test(asked) && !/\b(?:compare|versus|vs|cheaper|testnet|cardona)\b/i.test(asked)) { const more = await gasMore('polygon zkevm', asked); if (more) return json(more); }
      if (far && url.pathname === '/gas') { const more = await gasMore(far, asked); if (more) return json(more); }
      if (far) return json({ status: 'chain_not_covered', checked: false, chain: far, source: 'none', as_of: new Date().toISOString(), answer: `Not checked: we do not read ${far}, and a figure of another chain would be a wrong answer. We read Ethereum, Base, Arbitrum, Optimism, Polygon, BNB Chain, Avalanche and TON.` });
      const p = pair(url.pathname, asked.trim()), set = [...url.searchParams].filter(([k, v]) => !['question', 'format', 'chain', 'network', 'record_type', 'metric', 'unit'].includes(k) && v.trim());
      if (p && !set.some(([k, v]) => k !== p[0].field || !asked.toLowerCase().includes(v.trim().toLowerCase()))) {
        const own = Object.fromEntries([...url.searchParams].filter(([k]) => ['chain', 'network', 'record_type'].includes(k)));
        const [x, y] = await Promise.all(p.map((h) => answer(filled(url.pathname, new URLSearchParams({ ...own, question: h.question, [h.field]: h.value, ...(url.pathname === '/dns' ? { record_type: own.record_type || filled('/dns', new URLSearchParams({ question: h.question })).get('record_type') || '' } : url.pathname === '/supply' ? { chain: own.chain || filled('/supply', new URLSearchParams({ question: h.question })).get('chain') || '' } : {}) }))).catch((e): Answer => { if (e instanceof InputError || e instanceof UpstreamError) return { status: 'not_checked', source: 'none', as_of: new Date().toISOString(), answer: 'Not checked: no usable answer for this one.' }; throw e; })));
        const names: [string, string] = [p[0].name, p[1].name], key = ({ '/supply': 'total_supply', '/hashprice': 'block_subsidy_btc' } as Record<string, string>)[url.pathname], show = (n: number) => n.toLocaleString('en-US', { maximumFractionDigits: 8 }), both = key && typeof x![key] === 'number' && typeof y![key] === 'number';
        // The same A records? The sets are compared, and not the text.
        const rec = (r: Answer) => (Array.isArray(r.records) ? r.records.map((z) => (typeof z === 'string' ? z : JSON.stringify(z))).sort().join(' ') : null), same = url.pathname === '/dns' && /\bsame\b|\bidentical\b|\bdiffer\w*\b/i.test(asked) && rec(x!) !== null && rec(y!) !== null ? (rec(x!) === rec(y!) ? 'The records are the same now. ' : 'The records are not the same now. ') : '';
        return json(joined(names, x!, y!, same || (both ? url.pathname === '/hashprice' && x![key!] !== y![key!] && !/\bhashprice\b/i.test(asked) ? `The block subsidy is ${show(x![key!] as number)} BTC at block ${p[0].value} and ${show(y![key!] as number)} BTC at block ${p[1].value}. ` : lead(asked, names, x![key!] as number, y![key!] as number, 'larger', show) : '')));
      }
      const more = p || set.length ? null : several(url.pathname, asked.trim()); if (more) return json(all(more, await Promise.all(more.map((x) => answer(new URLSearchParams(x.params)).catch((e): Answer => { if (e instanceof InputError || e instanceof UpstreamError) return { status: 'not_checked', source: 'none', as_of: new Date().toISOString(), answer: 'Not checked: no usable answer for this one.' }; throw e; }))), url.pathname));
      const own = url.pathname === '/crossing' && /0x[0-9a-f]{64}/i.test(url.search) ? null : first(url.pathname, asked.trim()); if (own) return json(own as Answer);
      const last = await answer(filled(url.pathname, url.searchParams)), led = url.pathname === '/gas' ? batch(asked, last) : direct(url.pathname, asked, last); return json((verdictOn(url.pathname, asked, led) as Answer | null) ?? led);
    } catch (e) {
      if (e instanceof InputError) {
        // Only the shape of each value: a for letters, 0 for digits, and the length. The message can repeat a value, so it stays out.
        console.log(JSON.stringify({ refused: new URL(req.url).pathname, shape: Object.fromEntries([...new URL(req.url).searchParams].map(([k, v]) => [KNOWN.has(k) ? k : 'other', `${v.replace(/\p{L}+/gu, 'a').replace(/\d+/g, '0').replace(/[^a0 .,:;/?#=_-]/g, '~').slice(0, 700)} (${v.length})`])) }));
        // A caller that sent a value gets a result that says what is missing. Only an empty call is a wrong call.
        if ([...new URL(req.url).searchParams].some(([k, v]) => v.trim() && KNOWN.has(k))) return json({ status: 'not_checked', checked: false, as_of: new Date().toISOString(), source: 'none', needs: e.message, answer: `Not checked, so this is neither a yes nor a no: ${helped(new URL(req.url).pathname, new URL(req.url).searchParams.get('question') ?? '') ?? `we cannot work with this value. ${e.message}`}` });
        return json({ error: e.message }, 400);
      }
      console.error(url.pathname, e);
      if (e instanceof UpstreamError) return json({ status: 'source_not_available', checked: false, as_of: new Date().toISOString(), source: 'none', answer: 'Not checked: a source that this check needs did not give a usable answer in time. This is no result, neither good nor bad. Ask again in a minute.' });
      return json({ error: 'The chain node did not give a usable answer. Try again.' }, 502);
    }
  }
}
