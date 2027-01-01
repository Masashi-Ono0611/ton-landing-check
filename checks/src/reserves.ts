import { InputError, UpstreamError, type Answer } from './errors.ts';
import { REPORTS, type Report } from './reports.ts';

export type Chain = 'Ethereum' | 'Base' | 'Arbitrum' | 'Solana' | 'BNB Chain' | 'Optimism' | 'Polygon';
/** Where a token was issued. A supply on one chain is only a part of it when the issuer uses several. */
type Place = { chain: Exclude<Chain, 'BNB Chain'>; token: string; decimals: number };
type Feed = { asset: string; names: string[]; what: string; feed: string; decimals: number; /** Seconds after which the feed must be written again. */ beat: number; /** Who counts the reserves, in the words of the Chainlink directory. */ by: string; places: Place[]; /** Other chains where it is issued and that are not read here. */ rest: string };

const eth = (token: string, decimals: number): Place => ({ chain: 'Ethereum', token, decimals });
export const FEEDS: Feed[] = [
  { asset: 'WBTC', names: ['wrapped bitcoin', 'wrapped btc', 'bitgo'], what: 'BTC', feed: '0xa81FE04086865e63E12dD3776978E49DEEa2ea4e', decimals: 8, beat: 86400, by: 'the Bitcoin addresses that BitGo names', places: [eth('0x2260FAC5E5542a773Aa44fBCfeDf7C193bc2C599', 8)], rest: 'other chains' },
  { asset: 'cbBTC', names: ['coinbase wrapped btc', 'coinbase wrapped bitcoin', 'coinbase btc'], what: 'BTC', feed: '0xcBe87Dc0Cf9d807848a3E703B01A90B28eCFb2a7', decimals: 8, beat: 86400, by: 'the Bitcoin addresses that Coinbase names', places: [eth('0xcbB7C0000aB88B473b1f5aFd9ef808440eed33Bf', 8), { chain: 'Base', token: '0xcbB7C0000aB88B473b1f5aFd9ef808440eed33Bf', decimals: 8 }, { chain: 'Arbitrum', token: '0xcbB7C0000aB88B473b1f5aFd9ef808440eed33Bf', decimals: 8 }, { chain: 'Solana', token: 'cbbtcf3aa214zXHbiAZQwf4122FBYbraNdFqgw4iMij', decimals: 8 }], rest: '' },
  { asset: 'LBTC', names: ['lombard', 'lombard btc', 'lombard staked btc'], what: 'BTC', feed: '0x70c158c7731Da2C14BC84aEBa39A4FF703DDc7d2', decimals: 8, beat: 86400, by: "Lombard's own ledger", places: [eth('0x8236a87084f8B84306f72007F36F2618A5634494', 8)], rest: 'other chains' },
  { asset: 'FBTC', names: ['ignition fbtc', 'function btc'], what: 'BTC', feed: '0x75A0d3264a949C2C920d7F25Df174af1FaF73399', decimals: 8, beat: 86400, by: 'a third party, BlockSec', places: [eth('0xC96dE26018A54D51c097160568752c4E3BD6C364', 8)], rest: 'other chains' },
  { asset: 'SolvBTC', names: ['solv btc', 'solv protocol btc'], what: 'BTC', feed: '0xda9258AFc797Cd64d1b6FC651051224cdAB1B25E', decimals: 18, beat: 86400, by: 'the addresses that Solv names', places: [eth('0x7A56E1C57C7475CCf742a1832B028F0456652F97', 18)], rest: 'other chains' },
  { asset: 'uniBTC', names: ['bedrock unibtc', 'bedrock btc'], what: 'BTC', feed: '0xc590D9fb8eE78a0909dFF341ccf717000b7b7fF2', decimals: 18, beat: 86400, by: 'the addresses that Bedrock names', places: [eth('0x004E9C3EF86bc1ca1f0bB5C7662861Ee93350568', 8)], rest: 'other chains' },
  { asset: 'HBTC', names: ['huobi btc'], what: 'BTC', feed: '0x0A8cD0115B1EE87EbA5b8E06A9a15ED93e230f7a', decimals: 18, beat: 259200, by: 'the Bitcoin addresses that Huobi names', places: [eth('0x0316EB71485b0Ab14103307bf65a021042c6d380', 18)], rest: 'other chains' },
  { asset: 'stETH', names: ['lido', 'lido steth', 'lido staked eth', 'lido staked ether', 'staked ether'], what: 'ETH', feed: '0xAd410E655C0fE4741F573152592eeb766e686CE7', decimals: 18, beat: 21600, by: 'the balances on the Beacon Chain', places: [eth('0xae7ab96520DE3A18E5e111B5EaAb095312D7fE84', 18)], rest: '' },
  { asset: 'eETH', names: ['ether.fi', 'etherfi', 'ether.fi eth'], what: 'ETH', feed: '0xC8cd82067eA907EA4af81b625d2bB653E21b5156', decimals: 18, beat: 86400, by: 'the balances on the Beacon Chain', places: [eth('0x35fA164735182de50811E8e2E824cFb9B6118ac2', 18)], rest: '' },
  { asset: 'TUSD', names: ['trueusd', 'true usd'], what: 'USD', feed: '0xBE456fd14720C3aCCc30A2013Bffd782c9Cb75D5', decimals: 18, beat: 86400, by: 'Moore Hong Kong, which collects the balances from the banks', places: [eth('0x0000000000085d4780B73119b644AE5ecd22b376', 18)], rest: 'other chains' },
];
/** Assets that no custodian attests, so a question about attested reserves has another answer. */
const OTHER: Record<string, string> = { DAI: 'collateral in smart contracts and assets held by partners', USDS: 'collateral in smart contracts and assets held by partners', USDE: 'trading positions at exchanges and custodians', LUSD: 'ETH locked in smart contracts', CRVUSD: 'collateral locked in smart contracts', GHO: 'collateral locked in smart contracts', FRAX: 'a mix of assets that its own votes decide' };

const RPC: Record<Chain, string[]> = {
  Ethereum: ['https://ethereum-rpc.publicnode.com', 'https://eth.drpc.org'], Base: ['https://base-rpc.publicnode.com', 'https://base.drpc.org'],
  Arbitrum: ['https://arbitrum-one-rpc.publicnode.com', 'https://arbitrum.drpc.org'], Solana: ['https://solana-rpc.publicnode.com', 'https://api.mainnet-beta.solana.com'],
  'BNB Chain': ['https://bsc-dataseed.bnbchain.org', 'https://bsc-rpc.publicnode.com'],
  Optimism: ['https://optimism-rpc.publicnode.com', 'https://optimism.drpc.org'], Polygon: ['https://polygon-bor-rpc.publicnode.com', 'https://polygon.drpc.org'],
};
export async function rpc(chain: Chain, method: string, params: unknown[]): Promise<any> {
  for (const url of RPC[chain]) {
    try {
      const res = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }), signal: AbortSignal.timeout(6000) });
      if (!res.ok) { await res.body?.cancel(); continue; }
      const b = (await res.json()) as { result?: unknown };
      if (b.result) return b.result;
    } catch { /* try the next node */ }
  }
  throw new UpstreamError(`no ${chain} node answered`);
}
export const word = (hex: string, i: number) => { const w = /^0x[0-9a-f]*$/i.test(hex) ? hex.slice(2 + i * 64, 66 + i * 64) : ''; if (w.length !== 64) throw new UpstreamError('a node sent a broken number'); return BigInt(`0x${w}`); };
/** The supply inside a Solana mint account: 8 bytes, little-endian, after the 36 bytes of the mint authority. */
export const mint = (data: string) => { const b = Uint8Array.from(atob(data), (c) => c.charCodeAt(0)); if (b.length < 82) throw new UpstreamError('not a mint account'); return new DataView(b.buffer).getBigUint64(36, true); };
const to18 = (v: bigint, decimals: number) => v * 10n ** BigInt(18 - decimals);

export type Reading = { reserve: bigint; at: number; block?: number; supply: { chain: string; amount: bigint | null }[] };
export type Read = (f: Feed) => Promise<Reading>;
const live: Read = async (f) => {
  // The feed and the token are read at one block. Two blocks back, so that a slower node has it as well.
  const block = Number(await rpc('Ethereum', 'eth_blockNumber', [])) - 2;
  if (!(block > 0)) throw new UpstreamError('no block number');
  const call = (chain: Place['chain'], to: string, data: string) => rpc(chain, 'eth_call', [{ to, data }, chain === 'Ethereum' ? `0x${block.toString(16)}` : 'latest']) as Promise<string>;
  const supply = Promise.all(f.places.map(async (p) => {
    try {
      const raw = p.chain === 'Solana' ? mint((await rpc('Solana', 'getAccountInfo', [p.token, { encoding: 'base64' }])).value.data[0]) : word(await call(p.chain, p.token, '0x18160ddd'), 0);
      return { chain: p.chain, amount: to18(raw, p.decimals) };
    } catch { return { chain: p.chain, amount: null }; }
  }));
  const round = await call('Ethereum', f.feed, '0xfeaf968c');
  return { reserve: to18(BigInt.asIntN(256, word(round, 1)), f.decimals), at: Number(word(round, 3)), block, supply: await supply };
};

const show = (v: bigint, unit: string) => { const n = Number(v / 10n ** 14n) / 1e4; return unit === 'USD' ? `$${Math.round(n).toLocaleString('en-US')}` : `${n.toLocaleString('en-US', { maximumFractionDigits: n < 1000 ? 4 : 2 })} ${unit}`; };
const plain = (v: bigint) => { const s = v.toString().padStart(19, '0'); return `${s.slice(0, -18)}.${s.slice(-18)}`.replace(/\.?0+$/, ''); };
/** Millionths of a whole unit, the form in which the network compares reserves. */
const micro = (v: bigint) => Number(v / 10n ** 12n);
const list = (l: string[]) => l.join(', ').replace(/, ([^,]+)$/, ' and $1');
const day = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });

const tidy = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
/** Finds the asset that the text names. Two different ones are a question for the caller, not a guess. */
export function find(text: string): { feed?: Feed; report?: Report; other?: string } | null {
  const t = ` ${tidy(text)} `;
  // "Coinbase Wrapped Bitcoin" also holds the name "wrapped bitcoin", so a name inside a longer one does not count.
  const all = [...FEEDS, ...REPORTS].flatMap((f) => [f.asset, ...f.names]).map((n) => ` ${tidy(n)} `).filter((n) => t.includes(n));
  const has = (names: string[]) => names.some((n) => { const w = ` ${tidy(n)} `; return all.filter((o) => o !== w && o.includes(w)).reduce((r, o) => r.replaceAll(o, ' | '), t).includes(w); });
  const tokens = [...new Set((text.match(/0x[0-9a-fA-F]{40}(?![0-9a-zA-Z])/g) ?? []).map((a) => a.toLowerCase()))], token = tokens[0];
  if (tokens.length > 1) throw new InputError('"asset" holds more than one address. Ask about one at a time.');
  // A name beside an address that is not known here must not lend it the reserves of the real token.
  if (token && !FEEDS.some((f) => f.places.some((p) => p.token.toLowerCase() === token)) && !REPORTS.some((r) => r.tokens.includes(token))) return null;
  const hits = [
    ...FEEDS.filter((f) => f.places.some((p) => p.token.toLowerCase() === token) || has([f.asset, ...(t.trim().split(' ').length <= 6 ? f.names : f.names.filter((n) => n.includes(' ')))])).map((feed) => ({ key: feed.asset, feed })),
    ...REPORTS.filter((r) => r.tokens.includes(token ?? '') || has([r.asset, ...r.names])).map((report) => ({ key: report.asset, report })),
    ...Object.keys(OTHER).filter((o) => has([o])).map((other) => ({ key: other, other })),
  ];
  const keys = [...new Set(hits.map((h) => h.key))];
  if (keys.length > 1) throw new InputError(`"asset" names more than one: ${keys.join(', ')}. Ask about one at a time.`);
  return hits.length ? Object.assign({}, ...hits) : null;
}

/**
 * A question that asks if the report proves more than it shows: redemption, solvency, a guarantee, or the cover of today.
 * A report of one day proves none of these, so the answer must start with No, and the figures come after.
 */
export function beyond(text: string): string | null {
  const t = text.toLowerCase();
  const more = /\b(?:redeem\w*|redemptions?|withdraw\w*|cash out)\b/.test(t) ? 'that any holder can redeem' : /\b(?:in)?solven\w*|\bbankrupt\w*|\bcannot fail\b|\bfinancially (?:sound|healthy)\b/.test(t) ? 'that the issuer is solvent' : /\bguarantee\w*|\brisk[- ]?free\b|\b(?:never|cannot|can't) (?:de-?peg|lose)\b|\b(?:100%|completely|perfectly|absolutely) safe\b/.test(t) ? 'a guarantee' : /\b(?:today|right now|at this moment|this minute|currently|at present|as of now|live)\b/.test(t) && /\b(?:prov\w+|proof|justif\w+|establish\w*|certif\w+|confirm\w*|demonstrat\w+|show(?:s|n)? that|conclude|means? that|therefore)\b/.test(t) ? 'the cover of today' : null;
  return more;
}

/** "Which stablecoin has the smallest cushion above its tokens?": every report that we hold, in order. Each one is a picture of its own day. */
export function cushions(text: string): Answer | null {
  const low = /\b(?:smallest|lowest|thinnest|least|narrowest)\b/i.test(text), high = /\b(?:largest|highest|biggest|greatest|widest)\b/i.test(text);
  if (low === high || !/\b(?:cushion|buffer|excess|surplus|over-?collaterali[sz]\w*|margin)\b/i.test(text) || !/\b(?:which|what|rank|compare)\b/i.test(text)) return null;
  // "The largest surplus in absolute dollars" is another order than the one in percent.
  if (/\babsolute\b|\b(?:dollar|USD) (?:amount|value|terms|surplus|cushion|excess)\b|\bin (?:US )?(?:dollars|USD|money)\b|\bhow (?:much|many)\b/i.test(text) && !/\bpercent\w*\b|%|\brelative\b|\bratio\b/i.test(text)) return null;
  const fiat = /\b(?:dollar|USD)\b/i.test(text), coin = /\bstable ?coins?\b|\bfiat\b/i.test(text), all = REPORTS.filter((r) => r.circulation > 0 && (fiat ? r.unit === 'USD' : !coin || r.unit === 'USD' || r.unit === 'EUR')).map((r) => ({ asset: r.asset, percent: ((r.reserves - r.circulation) / r.circulation) * 100, r })).sort((a, b) => (low ? a.percent - b.percent : b.percent - a.percent)); if (all.length < 2) return null;
  const p = (n: number) => `${n.toFixed(3)}%`, top = all[0]!, n = (x: number) => Math.round(x).toLocaleString('en-US');
  return { asset: top.asset, status: 'compared', backed: null, cushion_percent: Number(top.percent.toFixed(4)), compared: all.map((x) => ({ asset: x.asset, cushion_percent: Number(x.percent.toFixed(4)), reserves: x.r.reserves, circulation: x.r.circulation, reserves_as_of: x.r.as_of, report_url: x.r.url })), source: `${all.length} published reports`, as_of: new Date().toISOString(),
    answer: `${top.asset} has the ${low ? 'smallest' : 'largest'} cushion of the ${all.length} ${fiat ? 'dollar ' : ''}assets whose reports we hold: (${n(top.r.reserves)} - ${n(top.r.circulation)}) / ${n(top.r.circulation)} = ${p(top.percent)}, on ${day(top.r.as_of)}. In order: ${all.map((x) => `${x.asset} ${p(x.percent)} (reserves ${n(x.r.reserves)}, tokens ${n(x.r.circulation)}, ${x.r.as_of})`).join('; ')}. The days differ, so this compares reports and not one moment. A small cushion on one day is no sign that an issuer cannot pay.` };
}
/** "Which asset has the largest surplus of reserves over tokens in dollars?": reserves minus tokens for each report, with the day and the accountant. */
export function surplus(text: string, now: number): Answer | null {
  const low = /\b(?:smallest|lowest|thinnest|least|narrowest)\b/i.test(text), high = /\b(?:largest|highest|biggest|greatest|widest|most)\b/i.test(text);
  if (low === high || !/\b(?:surplus\w*|excess|cushions?|buffers?|over-?collaterali[sz]\w*)\b|\breserves?\b[^.?!]{0,30}\b(?:minus|less|exceed\w*)\b/i.test(text) || !/\b(?:which|what|rank|compare)\b/i.test(text)) return null;
  if (!/\babsolute\b|\b(?:dollar|USD) (?:amount|value|terms|surplus|cushion|excess|buffer)\b|\bin (?:US )?(?:dollars|USD|money)\b|\bhow (?:much|many)\b/i.test(text) || /\b(?:euros?|EUR|gold|bitcoin|BTC|not|except|excluding|without|other than|second|growth|chang\w*|increas\w*|feeds?)\b/i.test(text)) return null;
  const all = REPORTS.filter((r) => r.unit === 'USD' && r.circulation > 0).map((r) => ({ r, gap: r.reserves - r.circulation })).sort((a, b) => (low ? a.gap - b.gap : b.gap - a.gap)), top = all[0]; if (!top || all.length < 2) return null;
  const c = (x: number) => Math.round(x).toLocaleString('en-US'), pct = (x: (typeof all)[number]) => `${((x.gap / x.r.circulation) * 100).toFixed(2)}%`, wide = [...all].sort((a, b) => b.gap / b.r.circulation - a.gap / a.r.circulation)[0]!;
  return { status: 'compared', asset: top.r.asset, backed: null, surplus: top.gap, unit: 'USD', reserves_as_of: top.r.as_of, attested_by: top.r.firm, report_url: top.r.url, compared: all.map((x) => ({ asset: x.r.asset, surplus: x.gap, percent: Number(((x.gap / x.r.circulation) * 100).toFixed(4)), reserves: x.r.reserves, circulation: x.r.circulation, reserves_as_of: x.r.as_of, attested_by: x.r.firm })), source: `${all.length} signed reports that we have read`, as_of: new Date(now).toISOString(),
    answer: `${top.r.asset} has the ${low ? 'smallest' : 'largest'} surplus in dollars of the ${all.length} dollar stablecoins whose signed reports we hold: ${c(top.r.reserves)} - ${c(top.r.circulation)} = ${c(top.gap)} USD, on ${day(top.r.as_of)}. ${top.r.firm} signed that report on ${top.r.signed}: ${top.r.url} .${top.r.asset === 'USDT' ? ' The figures of Tether are for all its currency tokens together, and USDT is almost all of them.' : ''} In percent of the tokens it is ${pct(top)}${!low && wide !== top ? `, and by that measure ${wide.r.asset} is first with ${pct(wide)}` : ''}. The others: ${all.slice(1).map((x) => `${x.r.asset} ${c(x.gap)} USD (${c(x.r.reserves)} - ${c(x.r.circulation)}, ${x.r.as_of}, ${x.r.firm})`).join('; ')}.${new Set(all.map((x) => x.r.as_of)).size > 1 ? ' The days differ, so this compares reports and not one moment.' : ''} A coin whose report we have not read is not ranked.` };
}
const beat = async (f: Feed): Promise<number> => Number(word((await rpc('Ethereum', 'eth_call', [{ to: f.feed, data: '0xfeaf968c' }, 'latest'])) as string, 3));
/** "Which reserve feed was updated first, and how much older is it than the newest?": the times of all feeds that we read. */
/** "Which dollar stablecoins in your reports had more than ten billion dollars in reserves?" */
export function bySize(text: string, now: number): Answer | null {
  const W = ['one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'], m = [...text.matchAll(new RegExp(String.raw`\b(more than|above|over|at least|exceed(?:s|ed|ing)?|less than|below|under)\s+(?:USD\s*|\$\s*)?(\d+(?:\.\d+)?|${W.join('|')})\s+(million|billion)\b`, 'gi'))];
  if (m.length !== 1 || /\b(?:no|not|nor|never|without|neither|n['’]t)\b/i.test(text) || !/\b(?:which|list|what)\b/i.test(text) || !/\breserves?\b/i.test(text) || !/\b(?:stable ?coins?|dollar[- ](?:denominated|backed|pegged)|USD)\b/i.test(text) || /\b(?:euro|EUR|gold|bitcoin|BTC|ether|ETH|liabilit\w*|circulat\w*|supply|excess|surplus|treasur\w*|cash)\b/i.test(text)) return null;
  const k = W.indexOf(m[0]![2]!.toLowerCase()), lim = (k >= 0 ? k + 1 : Number(m[0]![2])) * (/^b/i.test(m[0]![3]!) ? 1e9 : 1e6), low = /^(?:less|below|under)/i.test(m[0]![1]!), least = /^at least/i.test(m[0]![1]!), fits = (v: number) => (low ? v < lim : least ? v >= lim : v > lim);
  const all = REPORTS.filter((r) => r.unit === 'USD').sort((a, b) => b.reserves - a.reserves), yes = all.filter((r) => fits(r.reserves)), no = all.filter((r) => !fits(r.reserves)), money = (n: number) => `$${Math.round(n).toLocaleString('en-US')}`, limit = `${low ? 'less than' : least ? 'at least' : 'more than'} ${money(lim)}`; if (!all.length) return null;
  return { status: 'screened', asset: null, backed: null, reserves: null, unit: 'USD', matches: yes.map((r) => ({ asset: r.asset, reserves: r.reserves, circulation: r.circulation, reserves_as_of: r.as_of, attested_by: r.firm, report_url: r.url })), not_matching: no.map((r) => ({ asset: r.asset, reserves: r.reserves, reserves_as_of: r.as_of })), source: yes.map((r) => r.url).join(' ; ') || 'the reports that we have read', as_of: new Date(now).toISOString(),
    answer: `${yes.length ? `${yes.length} of the ${all.length} dollar stablecoins whose signed reports we have read had ${limit} in reserves: ${yes.map((r) => `${r.asset} with ${money(r.reserves)} on ${day(r.as_of)}, signed by ${r.firm} (${r.url} )`).join('; ')}` : `None of the ${all.length} dollar stablecoins whose signed reports we have read had ${limit} in reserves`}.${no.length ? ` Not in: ${no.map((r) => `${r.asset} with ${money(r.reserves)} (${day(r.as_of)})`).join(', ')}.` : ''} The reports are of different days, and each shows one day only. Coins whose report we have not read are not judged.` };
}
/** "Which two dollar assets have the largest outstanding supplies, and what percentage of their combined supply is the larger one?" */
export function largest(text: string, now: number): Answer | null {
  const W = ['two', 'three', 'four', 'five'], m = /\b(two|three|four|five|[2-5])\b[^.?!]{0,110}?\b(largest|biggest|highest|greatest|most|smallest|lowest)\b[^.?!]{0,40}?\b(suppl(?:y|ies)|circulat\w*|tokens|reserves)\b|\b(largest|biggest|highest|greatest|top)\s+(two|three|four|five|[2-5])\b[^.?!]{0,80}?\b(suppl(?:y|ies)|circulat\w*|reserves)\b/i.exec(text); if (!m || /smallest|lowest/i.test(m[2] ?? '')) return null;
  // A coin, a chain or a kind of reserve that is named apart changes the list.
  if (/\b(?:no|not|without|exclud\w*|except|other than|besides|apart from|euros?|EUR|gold|bitcoin|BTC|ether|ETH|Ethereum|Solana|Tron|Base|chains?|treasur\w*|cash|today|right now|live|current\w*|growth|grew|chang\w*|increas\w*|decreas\w*|drop\w*|excess|surplus\w*|cushions?|ratios?|cover\w*|(?:second|third)[- ]largest)\b/i.test(text) || !/\b(?:stable ?coins?|dollar[- ](?:denominated|backed|pegged)|USD)\b/i.test(text)) return null;
  const word = (m[1] ?? m[5])!.toLowerCase(), n = W.indexOf(word) >= 0 ? W.indexOf(word) + 2 : Number(word), by = /reserves/i.test(m[3] ?? m[6]!) ? 'reserves' : 'circulation', all = REPORTS.filter((r) => r.unit === 'USD' && r[by] > 0).sort((a, b) => b[by] - a[by]); if (all.length < n) return null;
  const top = all.slice(0, n), sum = top.reduce((t, r) => t + r[by], 0), c = (x: number) => Math.round(x).toLocaleString('en-US'), pct = (x: number) => `${((x / sum) * 100).toFixed(2)}%`, what = by === 'reserves' ? 'reserves' : 'tokens outstanding', days = new Set(top.map((r) => r.as_of)).size > 1;
  return { status: 'ranked', asset: null, backed: null, reserves: null, ranking: top.map((r) => ({ asset: r.asset, [by]: r[by], share_percent: Number(((r[by] / sum) * 100).toFixed(4)), reserves_as_of: r.as_of, signed_on: r.signed, attested_by: r.firm, report_url: r.url })), combined: sum, source: top.map((r) => r.url).join(' ; '), as_of: new Date(now).toISOString(),
    answer: `${list(top.map((r) => r.asset))} are the ${word} largest of the ${all.length} dollar stablecoins whose signed reports we hold, by ${what}. ${top[0]!.asset} has ${pct(top[0]![by])} of the ${n === 2 ? 'two' : word} together: ${c(top[0]![by])} / ${c(sum)}. ${top.map((r, i) => `${i + 1}. ${r.asset}: ${c(r[by])} USD on ${day(r.as_of)} (${pct(r[by])}), signed ${r.signed} by ${r.firm}, ${r.url}`).join(' ; ')} .${top.some((r) => r.asset === 'USDT') ? ' The figure of Tether is for all its currency tokens together, and USDT is almost all of them.' : ''}${days ? ' The days of the reports differ, so this is no share of one moment.' : ''} A coin that is not among our reports is not ranked.` };
}
/** A question about the reports as a whole and no single asset: every report with its days, its figures and its link, in the order that the question asks for. */
export function everyReport(text: string, now: number): Answer | null {
  if (!/\b(?:reports?|attestations?|statements?|collection|examinations?)\b/i.test(text) || !/\b(?:each|every|all|which|list|group|compare|across|collection|register|inventory|you hold|you have)\b/i.test(text) || /\bfeeds?\b/i.test(text)) return null;
  const coin = /\bstable ?coins?\b/i.test(text), dollar = coin && /\b(?:dollar|USD)\b/i.test(text), all = REPORTS.filter((r) => (dollar ? r.unit === 'USD' : !coin || r.unit === 'USD' || r.unit === 'EUR')); if (all.length < 2) return null;
  const late = (r: Report) => Math.round((Date.parse(r.signed) - Date.parse(r.as_of)) / 864e5), n = (x: number) => x.toLocaleString('en-US'), groups = [...new Set(all.map((r) => r.as_of))].sort().reverse().map((d) => ({ date: d, assets: all.filter((r) => r.as_of === d).map((r) => r.asset) }));
  const delay = /\b(?:sign(?:ed|ature|ing)?|issued?|publish\w*)\b/i.test(text) && /\b(?:days?|delay\w*|lag\w*|elapsed|gap|how long|longest|shortest|slowest|fastest|quickest)\b/i.test(text), sorted = delay ? [...all].sort((a, b) => late(b) - late(a)) : all, most = late(sorted[0]!), least = late(sorted.at(-1)!);
  const first = delay ? `The longest time from the day of the balances to the signature is ${most} days: ${list(sorted.filter((r) => late(r) === most).map((r) => r.asset))}. The shortest is ${least} days: ${list(sorted.filter((r) => late(r) === least).map((r) => r.asset))}.` : `By the day of the balances: ${groups.map((g) => `${day(g.date)}: ${list(g.assets)}`).join('; ')}.`;
  return { status: 'collection', asset: null, backed: null, reserves: null, groups, reports: sorted.map((r) => ({ asset: r.asset, reserves: r.reserves, circulation: r.circulation, unit: r.unit, reserves_as_of: r.as_of, signed_on: r.signed, days_to_signature: late(r), attested_by: r.firm, report_url: r.url })), source: `${all.length} signed reports that we have read`, as_of: new Date(now).toISOString(),
    answer: `${first} The ${all.length} signed reports that we hold${dollar ? ' for dollar stablecoins' : coin ? ' for stablecoins' : ''}: ${sorted.map((r) => `${r.asset}: balances of ${r.as_of}, signed ${r.signed} by ${r.firm} (${late(r)} days), reserves ${n(r.reserves)} against ${n(r.circulation)} ${r.unit} of tokens${r.asset === 'USDT' ? ' (all the currency tokens of Tether together, and USDT is almost all of them)' : ''}, ${r.url}`).join(' ; ')} . Each report shows its own day and not today, and a coin that is not in this list is not judged.` };
}
export async function feedTimes(text: string, time: (f: Feed) => Promise<number> = beat): Promise<Answer | null> {
  const old = /\b(?:oldest|earliest|least recent\w*|most (?:stale|outdated))\b/i.test(text); if (!old || !/\bfeeds?\b/i.test(text) || !/\b(?:which|what)\b/i.test(text) || /\b(?:price|block)\b/i.test(text)) return null;
  const all = (await Promise.all(FEEDS.map(async (f) => ({ f, at: await time(f).catch(() => 0) })))), got = all.filter((x) => x.at > 0).sort((x, y) => x.at - y.at), lost = all.filter((x) => !(x.at > 0)).map((x) => x.f.asset); if (got.length < 2) throw new UpstreamError('the feeds could not be read');
  const a = got[0]!, b = got.at(-1)!, gap = b.at - a.at, utc = (t: number) => `${new Date(t * 1000).toISOString().slice(0, 19).replace('T', ' ')} UTC`;
  return { asset: a.f.asset, status: 'compared', backed: null, oldest_update: new Date(a.at * 1000).toISOString(), newest_update: new Date(b.at * 1000).toISOString(), gap_seconds: gap, feeds: got.map((x) => ({ asset: x.f.asset, updated_at: new Date(x.at * 1000).toISOString(), feed: x.f.feed })), not_read: lost, source: 'the proof-of-reserve feeds of Chainlink on Ethereum', as_of: new Date().toISOString(),
    answer: `${a.f.asset} has the earliest update${lost.length ? ' of those that we could read' : ''}: ${utc(a.at)}. The newest is ${b.f.asset}, ${utc(b.at)}, so the gap is ${Math.floor(gap / 3600)} hours ${Math.floor((gap % 3600) / 60)} minutes ${gap % 60} seconds. All: ${got.map((x) => `${x.f.asset} ${utc(x.at)}`).join('; ')}.${lost.length ? ` Not read now: ${list(lost)}.` : ''} This is when the feed was written, and the reserve was counted before that. Each feed has its own rhythm, so an older time alone is no fault.` };
}
export async function reserves(q: { asset: string; question?: string }, read: Read = live, now = Date.now()): Promise<Answer> {
  if (!q.asset) throw new InputError('Give "asset": a stablecoin or a tokenized asset, for example USDC, USDT, WBTC or stETH.');
  if (q.asset.length > 600) throw new InputError('"asset" is too long.');
  const claim = beyond(`${q.asset} ${q.question ?? ''}`);
  const as_of = new Date(now).toISOString(), hit = find(q.asset);
  const known = [...REPORTS.map((r) => r.asset), ...FEEDS.map((f) => f.asset)];
  const none = { backed: null, reserves: null, attested_reserve: null, supply: null, ratio: null, unit: null, reserves_as_of: null, attested_by: null, report_url: null, supply_complete: null, as_of };
  const order = !hit ? cushions(q.question || q.asset) ?? surplus(q.question || q.asset, now) ?? bySize(q.question || q.asset, now) ?? largest(q.question || q.asset, now) ?? await feedTimes(q.question || q.asset) ?? everyReport(q.question || q.asset, now) : null; if (order) return order;
  if (!hit) return { ...none, asset: null, status: 'undetermined', source: 'none', answer: `Not checked: this service holds no proof of reserves for the asset that you named. That says nothing about the asset itself. It covers ${list(known)}.` };
  if (hit.other) return { ...none, asset: hit.other, status: 'no_attestation', source: 'none', answer: `Not a case for an attestation: ${hit.other} rests on ${OTHER[hit.other]}, not on reserves that a custodian or an accountant confirms. Whether they are enough was not checked here.` };

  if (hit.feed) {
    const f = hit.feed, r = await read(f);
    const got = r.supply.filter((s): s is { chain: string; amount: bigint } => s.amount !== null), lost = r.supply.filter((s) => s.amount === null).map((s) => s.chain);
    if (!got.some((s) => s.chain === 'Ethereum')) throw new UpstreamError('the supply could not be read');
    const supply = got.reduce((s, x) => s + x.amount, 0n), hours = (now / 1000 - r.at) / 3600, whole = !f.rest && !lost.length, timed = r.at > 0 && hours > -1 / 60;
    if (r.reserve <= 0n || supply <= 0n) throw new UpstreamError('the feed or the token gave no amount');
    const ratio = Number((r.reserve * 1_000_000n) / supply) / 1e6, stale = !timed || hours * 3600 > f.beat + 3600, pct = `${(Math.floor(ratio * 10_000) / 100).toFixed(2)}%`;
    const status = stale ? 'undetermined' : ratio < 0.98 ? 'short' : ratio < 1 ? 'slightly_below' : whole ? 'covered' : 'covered_where_read';
    // The supply is counted in tokens and the reserve in what backs them, so each keeps its own unit.
    const parts = got.length > 1 ? ` (${got.map((s) => `${s.chain} ${show(s.amount, f.asset)}`).join(', ')})` : '', of = whole ? 'its supply' : 'the supply that was read';
    // The number that was asked for comes first, then what it does and does not show.
    const first = `The attested reserve of ${f.asset} is ${plain(r.reserve)} ${f.what}${r.block ? ` at Ethereum block ${r.block}` : ''}, by the proof-of-reserve feed of Chainlink, ${!timed ? 'with a time that cannot be right' : hours < 1 / 60 ? 'written within a minute of this check' : `written ${hours < 1 ? 'less than an hour' : `${Math.round(hours)} hours`} ago`}. That figure comes from ${f.by}.`;
    const sum = `The supply on ${list(got.map((s) => s.chain))} is ${show(supply, f.asset)}${parts}, as read in this check.`;
    const lead = { undetermined: `Not clear: the reserve feed for ${f.asset} is late or carries a wrong time, so it is not relied on.`, short: `No: the reported reserves of ${f.asset} are smaller than ${of}, at ${pct}.`, slightly_below: `${whole ? 'Almost' : 'Not confirmed'}: the reported reserves of ${f.asset} are ${pct} of ${of}. The two numbers may be from different times, so a small gap can be timing.`, covered: `Yes, by the latest numbers: the reported reserves of ${f.asset} cover its supply, at ${pct}. The two numbers may be from different times, and changes in between are not seen.`, covered_where_read: ratio < 1.05 ? `Yes for the supply that was read: the reported reserves of ${f.asset} are at least as large. The full supply is not confirmed.` : `The reserve is ${pct} of the supply on ${list(got.map((s) => s.chain))}, but full backing is not confirmed: the reserves back ${f.asset} on other chains too.` }[status];
    const gap = whole ? '' : ` ${f.asset} on ${list([...lost, ...(f.rest ? [f.rest] : [])])} was not read, and the reserves must cover that as well. Counting it can only lower the ratio.`;
    return { asset: f.asset, status, backed: status === 'covered' ? true : status === 'short' ? false : null, reserves: plain(r.reserve), attested_reserve: micro(r.reserve), supply: plain(supply), ratio, unit: f.what, reserves_as_of: timed ? new Date(r.at * 1000).toISOString() : null, block: r.block ?? null, attested_by: `Chainlink proof-of-reserve feed; from ${f.by}`, report_url: null, supply_complete: whole, supply_by_chain: Object.fromEntries(got.map((s) => [s.chain, plain(s.amount)])), source: `Chainlink feed ${f.feed} and the token contracts, read from public nodes`, as_of,
      ...(claim ? { claim_supported: false } : {}),
      answer: `${claim ? `No, the reserve figure does not show ${claim}: it is a counted reserve beside a supply at one moment, and it says nothing of debts, of who controls the keys, or of what happens when many holders redeem at once. What it does show: ` : ''}${first} ${lead} ${sum}${gap} The feed does not show debts, who controls the keys, or that you can redeem.` };
  }

  const r = hit.report!, days = Math.floor((now - Date.parse(`${r.as_of}T00:00:00Z`)) / 86_400_000), ratio = Math.round((r.reserves / r.circulation) * 1e6) / 1e6, ok = r.reserves >= r.circulation;
  const money = (n: number) => (r.unit === 'USD' ? `$${Math.round(n).toLocaleString('en-US')}` : r.unit === 'EUR' ? `€${Math.round(n).toLocaleString('en-US')}` : `${n.toLocaleString('en-US')} ${r.unit}`);
  return { asset: r.asset, status: ok ? 'covered_at_report_date' : 'short_at_report_date', backed: ok, reserves: String(r.reserves), attested_reserve: Math.round(r.reserves * 1e6), supply: String(r.circulation), ratio, unit: r.unit, reserves_as_of: r.as_of, attested_by: r.firm, report_url: r.url, supply_complete: true, days_since_report_date: days, source: `published report: ${r.url}`, as_of,
    ...(claim ? { claim_supported: false } : {}),
    answer: `${claim ? `No, the report does not show ${claim}. It is a picture of one day, ${day(r.as_of)}, ${days} days ago: it shows neither the reserves nor the supply of today, and more assets than tokens on that day is no promise that every holder is paid at once and in full. What it does show: ` : `${ok ? 'Yes' : 'No'}, `}as of ${day(r.as_of)}${claim ? ',' : ':'} the latest report that we have read shows reserves of ${money(r.reserves)} for ${r.circulation.toLocaleString('en-US')} ${r.asset} in circulation (${(ratio * 100).toFixed(2)}%). ${r.firm} signed it (${r.engagement}). That was ${days} days ago${days > 100 ? ', which is old' : ''}, and it is a picture of one day: nothing here shows the reserves or the supply of today. A newer report may exist at ${r.page}.${r.note ? ` ${r.note}` : ''} It does not show that the company as a whole is healthy, or that every holder can redeem.` };
}
