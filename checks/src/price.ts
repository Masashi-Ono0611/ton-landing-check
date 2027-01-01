import { InputError, UpstreamError, type Answer } from './errors.ts';
import { rpc, word, type Chain } from './reserves.ts';

/** beat: seconds after which the feed must be written again. move: the change in percent that also writes it. */
export type Feed = { chain: Chain; address: string; beat: number; move: number; /** Most feeds in dollars have 8 decimals. The ones with 18 say it here. */ decimals?: number };
/** The whole number of a feed as a price. */
export const scaled = (raw: bigint, f: Feed) => Number(raw) / 10 ** (f.decimals ?? 8);
/** Chainlink price feeds in US dollars, from the Chainlink directory. The chain is the one where the feed is written most often. */
export const COINS: Record<string, Feed & { names: string[] }> = {
  BTC: { chain: 'BNB Chain', address: '0x264990fbd0A4796A3E3d8E37C4d5F87a3aCa5Ebf', beat: 60, move: 0.1, names: ['bitcoin'] },
  ETH: { chain: 'BNB Chain', address: '0x9ef1B8c0E4F7dc8bF5719Ea496883DC6401d5b2e', beat: 60, move: 0.1, names: ['ethereum', 'ether'] },
  BNB: { chain: 'BNB Chain', address: '0x0567F2323251f0Aab15c8dFb1967E4e8A7D42aeE', beat: 27, move: 0.1, names: ['binance coin'] },
  SOL: { chain: 'BNB Chain', address: '0x0E8a53DD9c13589df6382F13dA6B3Ec8F919B323', beat: 600, move: 0.2, names: ['solana'] },
  XRP: { chain: 'BNB Chain', address: '0x93A67D414896A280bF8FFB3b389fE3686E014fda', beat: 600, move: 0.2, names: ['ripple'] },
  DOGE: { chain: 'BNB Chain', address: '0x3AB0A0d137D4F946fBB19eecc6e92E64660231C8', beat: 47, move: 0.2, names: ['dogecoin'] },
  ADA: { chain: 'BNB Chain', address: '0xa767f745331D267c7751297D982b050c93985627', beat: 600, move: 0.2, names: ['cardano'] },
  TRX: { chain: 'BNB Chain', address: '0xF4C5e535756D11994fCBB12Ba8adD0192D9b88be', beat: 600, move: 0.2, names: ['tron'] },
  DOT: { chain: 'BNB Chain', address: '0xC333eb0086309a16aa7c8308DfD32c8BBA0a2592', beat: 600, move: 0.2, names: ['polkadot'] },
  LINK: { chain: 'BNB Chain', address: '0xca236E327F629f9Fc2c30A4E95775EbF0B89fac8', beat: 600, move: 0.2, names: ['chainlink'] },
  LTC: { chain: 'BNB Chain', address: '0x74E72F37A8c415c8f1a98Ed42E78Ff997435791D', beat: 900, move: 0.3, names: ['litecoin'] },
  BCH: { chain: 'BNB Chain', address: '0x43d80f616DAf0b0B42a928EeD32147dC59027D41', beat: 900, move: 0.3, names: ['bitcoin cash'] },
  UNI: { chain: 'BNB Chain', address: '0xb57f259E7C24e56a1dA00F66b55A5640d9f9E7e4', beat: 600, move: 0.2, names: ['uniswap'] },
  AAVE: { chain: 'BNB Chain', address: '0xA8357BF572460fC40f4B0aCacbB2a6A61c89f475', beat: 600, move: 0.2, names: [] },
  POL: { chain: 'BNB Chain', address: '0x081195B56674bb87b2B92F6D58F7c5f449aCE19d', beat: 600, move: 0.2, names: ['polygon'] },
  XLM: { chain: 'BNB Chain', address: '0x27Cc356A5891A3Fe6f84D0457dE4d108C6078888', beat: 600, move: 0.2, names: ['stellar lumens', 'stellar'] },
  SHIB: { chain: 'BNB Chain', address: '0xA615Be6cb0f3F36A641858dB6F30B9242d0ABeD8', beat: 86400, move: 0.5, names: ['shiba inu'] },
  NEAR: { chain: 'BNB Chain', address: '0x0Fe4D87883005fCAFaF56B81d09473D9A29dCDC3', beat: 86400, move: 0.5, names: ['near protocol'] },
  USDT: { chain: 'BNB Chain', address: '0xB97Ad0E74fa7d920791E90258A6E2085088b4320', beat: 900, move: 0.1, names: ['tether'] },
  USDC: { chain: 'BNB Chain', address: '0x51597f405303C4377E36123cBc172b13269EA163', beat: 900, move: 0.1, names: ['usd coin'] },
  AVAX: { chain: 'Arbitrum', address: '0x8bf61728eeDCE2F32c456454d87B5d6eD6150208', beat: 86400, move: 0.1, names: ['avalanche'] },
  TON: { chain: 'Arbitrum', address: '0x0301e5D0A8f7490444ebd1921E3d0f0fe7722786', beat: 86400, move: 0.5, names: ['toncoin', 'gram'] },
  SUI: { chain: 'Arbitrum', address: '0x4a85B128EBDaFC24d5CB611e161376ffDECeB289', beat: 86400, move: 0.5, names: [] },
  ARB: { chain: 'Arbitrum', address: '0xb2A824043730FE05F3DA2efaFa1CBbe83fa548D6', beat: 86400, move: 0.05, names: ['arbitrum'] },
  OP: { chain: 'Arbitrum', address: '0x205aaD468a11fd5D34fA7211bC6Bad5b3deB9b98', beat: 86400, move: 0.5, names: ['optimism'] },
  HYPE: { chain: 'Arbitrum', address: '0xf9ce4fE2F0EcE0362cb416844AE179a49591D567', beat: 86400, move: 0.5, names: ['hyperliquid'] },
  ZEC: { chain: 'Arbitrum', address: '0x21082CA28570f0ccfb089465bFaEfDc77b00D367', beat: 86400, move: 0.5, decimals: 18, names: ['zcash'] },
};

export type Round = { value: number; at: number };
export type ReadFeed = (f: Feed) => Promise<Round>;
/** Seconds that a feed may be late: some time passes before a new price is in a block and our copy of it is dropped. */
const SLACK = 300;
export const late = (f: Feed, r: Round, now: number) => !(r.at > 0 && r.at <= now / 1000 + 60 && now / 1000 - r.at <= f.beat + SLACK);

const kept = new Map<string, { until: number; value: unknown }>();
/** For the tests. */
export const forget = () => kept.clear();
/** Reads that are under way. Each Checker has its own, because the platform lets only one object wait for a read that it started. */
export type Open = Map<string, Promise<unknown>>;
/** Keeps a good answer for some seconds, and lets questions at the same moment share one read. A failure is not kept. */
export async function cached<T>(open: Open, key: string, seconds: number | ((value: T) => number), work: () => Promise<T>): Promise<T> {
  const hit = kept.get(key);
  if (hit && hit.until > Date.now()) return hit.value as T;
  const run = open.get(key) ?? work().then((value) => { if (kept.size > 400) kept.clear(); kept.set(key, { until: Date.now() + (typeof seconds === 'number' ? seconds : seconds(value)) * 1000, value }); return value; }).finally(() => open.delete(key));
  open.set(key, run);
  return run as Promise<T>;
}
export const readFeed = (open: Open = new Map()): ReadFeed => (f) => cached(open, f.address, 30, async () => {
  const hex = (await rpc(f.chain, 'eth_call', [{ to: f.address, data: '0xfeaf968c' }, 'latest'])) as string;
  if (hex.length !== 2 + 5 * 64) throw new UpstreamError('the feed did not send five numbers');
  const raw = BigInt.asIntN(256, word(hex, 1));
  if (raw <= 0n) throw new UpstreamError('the feed gave no price');
  return { value: scaled(raw, f), at: Number(word(hex, 3)) };
});

export const ago = (seconds: number) => { const n = (v: number, unit: string) => `${v} ${unit}${v === 1 ? '' : 's'}`; return seconds < 60 ? 'less than a minute' : seconds < 3600 ? n(Math.floor(seconds / 60), 'minute') : seconds < 172_800 ? n(Math.floor(seconds / 3600), 'hour') : n(Math.floor(seconds / 86_400), 'day'); };
export const minute = (at: number) => `${new Date(at * 1000).toISOString().slice(0, 16).replace('T', ' ')} UTC`;
export const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** Words of an ordinary question that change nothing in its meaning. */
export const COMMON = 'what whats is are s the a an of for as it that right now today current currently latest live please tell me us give show get find i you can could do does know want would like to in';
/** True when nothing is left but the given words. One unknown word, number or sign can change the question, so it is then not answered. */
export const only = (text: string, words: string) => { const ok = new Set(words.split(' ')); return split(text).every((w) => ok.has(w)); };
const split = (text: string) => text.toLowerCase().split(/[\s?!;:'"’“”()]+|[.,](?!\d)|-(?!\d)/).filter(Boolean);

/** Tickers that are also English words. Inside a sentence they count in capital letters only. */
const WORDS = /^(NEAR|LINK|DOT|OP|TON|UNI|POL)$/;
const SKIP = new Set(`${COMMON} at real time coin token crypto cryptocurrency`.split(' '));
/** The words that carry the question, as letters. A is the coin, D is US dollars. */
const LETTER: Record<string, string> = { '@': 'A', '%': 'D', '>': '>', '~': 'H', '^': 'M', per: '/', one: 'N', 1: 'N', worth: 'W', cost: 'W', costs: 'W', ...Object.fromEntries('price prices value rate spot trading trade quote'.split(' ').map((w) => [w, 'V'])), ...Object.fromEntries('is are do does would for'.split(' ').map((w) => [w, 'I'])) };
/** The orders that ask for the price of a coin in dollars: "price of A in D", "price in D of A", "D price of A", "how much is A", "how many D is A". */
const ORDERS = /^(I*V*[I/]*V*N?AD?[IVW]*(>D)?[IVW]*|I*V*>DI*N?A[IVW]*|I*DV?N?A[IVW]*|H(>D)?I+V*N?AD?[IVW]*(>D)?[IVW]*|[HM]D[I/]+V*N?A[IVW]*)$/;
const USD = /(?<![\w$])(us\$|usd|(u\.?s\.?|american|united states) dollars?|dollars?|\$)(?!\w)/gi;

/** The one coin that the text names, or null for a single word that is not known. */
export function coin(text: string): string | null {
  const all = Object.entries(COINS), one = text.replace(/^[\s"'“”(]+|[\s"'“”)?!.,;]+$/g, '').replace(/[\s/_-]*(USD|US dollars?)$/i, '').replace(/^\$/, '').trim().toLowerCase();
  const sole = all.find(([s, c]) => s.toLowerCase() === one || c.names.includes(one));
  if (sole) return sole[0];
  if (!/\s/.test(one)) return null;
  const hits = new Set<string>();
  // Coins become "@" and US dollars "%", so that the order of the words can be checked below.
  if (/[@%>~^]/.test(text)) throw new InputError('"symbol" holds a sign that this service does not read. Send a code such as BTC.');
  let rest = text.replace(/\$(?=[a-z])/gi, ' ').replace(/[/-]USD\b/gi, ' USD');
  const take = (s: string, n: string, flags: string) => { rest = rest.replace(new RegExp(`(?<![\\w.-])${esc(n)}(?![\\w]|[.-]\\w)`, flags), () => { hits.add(s); return ' @ '; }); };
  for (const { s, n } of all.flatMap(([s, c]) => c.names.map((n) => ({ s, n }))).sort((a, b) => b.n.length - a.n.length)) if (n !== 'gram') take(s, n, 'gi');
  for (const s of Object.keys(COINS)) take(s, s, WORDS.test(s) ? 'g' : 'gi');
  for (const n of ['GRAM', 'Gram']) take('TON', n, 'g');
  rest = split(rest.replace(USD, ' % ').replace(/\bmarket (?=price|rate)/gi, ' ')).join(' ').replace(/\bhow much\b/g, '~').replace(/\bhow many\b/g, '^').replace(/\b(in|to) (?=((a|an|the|one|1) )*[@%])/g, '> ');
  if (hits.size > 1) throw new InputError(`"symbol" names more than one coin: ${[...hits].join(', ')}. Ask about one at a time.`);
  const words = rest.split(' '), order = words.map((w) => LETTER[w] ?? (SKIP.has(w) ? '' : '?')).join('').replace(/A+/g, 'A');
  // "What is BTC?" does not ask for a price, but "Bitcoin (BTC)" alone is a value for this field.
  const asks = /[VWHMD]/.test(order) || words.every((w) => LETTER[w]);
  if (!hits.size || !asks || !ORDERS.test(order)) throw new InputError('"symbol" is not one known coin or a plain question for its price. This gives the price of one coin, now, in US dollars. Send a code such as BTC.');
  return [...hits][0]!;
}
const dollars = (n: number) => `$${n.toLocaleString('en-US', n >= 1000 ? { minimumFractionDigits: 2, maximumFractionDigits: 2 } : n >= 1 ? { minimumFractionDigits: 2, maximumFractionDigits: 4 } : { maximumSignificantDigits: 5 })}`;

export async function price(q: { symbol: string }, read: ReadFeed = readFeed(), now = Date.now()): Promise<Answer> {
  if (!q.symbol) throw new InputError('Give "symbol": a coin, for example BTC, ETH or SOL.');
  if (q.symbol.length > 300) throw new InputError('"symbol" is too long.');
  const symbol = coin(q.symbol), as_of = new Date(now).toISOString();
  if (!symbol) return { symbol: null, status: 'not_covered', price_usd: null, last_price_usd: null, price_at: null, age_seconds: null, source: 'none', as_of, answer: `No price: ${/^[A-Z0-9]{2,12}$/.test(q.symbol) ? `"${q.symbol}"` : 'what you named'} is not one of the coins that this service reads. A wrapped or staked coin, or a token with a similar name, has its own price, so none is guessed. It covers ${Object.keys(COINS).join(', ')}.` };
  const f = COINS[symbol]!, r = await read(f), old = late(f, r, now), age = Math.max(0, Math.round(now / 1000 - r.at)), timed = r.at > 0 && r.at <= now / 1000 + 60;
  const beat = f.beat < 120 ? `${f.beat} seconds` : f.beat < 7200 ? `${Math.round(f.beat / 60)} minutes` : `${f.beat / 3600} hours`, name = symbol === 'TON' ? 'Toncoin (TON, now called GRAM)' : symbol;
  const when = timed ? `${ago(age)} ago, at ${minute(r.at)}` : 'with a time that cannot be right';
  return { symbol, status: old ? 'stale' : 'ok', price_usd: old ? null : r.value, last_price_usd: r.value, price_at: timed ? new Date(r.at * 1000).toISOString() : null, age_seconds: timed ? age : null, heartbeat_seconds: f.beat, deviation_percent: f.move, source: `Chainlink ${symbol}/USD feed ${f.address} on ${f.chain}, read from a public node`, as_of,
    answer: old
      ? `No current price for ${name}: the last one, ${dollars(r.value)}, was written ${when}. The feed should be written at least every ${beat}. This one is more than ${SLACK / 60} minutes past that, or its time is wrong, so it is not relied on.`
      : `1 ${name} is ${dollars(r.value)}. This price was written ${when}. The feed should write a new one when the price moves by ${f.move}%, or else every ${beat}. Up to ${SLACK / 60} minutes of delay is accepted here. It is a middle price from many exchanges, not one that you can trade at.` };
}
