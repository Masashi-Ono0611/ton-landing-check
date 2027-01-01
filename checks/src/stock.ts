import { InputError, UpstreamError, clean, type Answer } from './errors.ts';
import { list } from './get.ts';
import { ago, esc, minute, readFeed, type Feed, type ReadFeed } from './price.ts';
import { type Chain } from './reserves.ts';

/*
 * The price of a US share, from the Chainlink feeds that contracts use. The value is public on the chain, so nobody needs a
 * contract for market data to repeat it. More than one chain holds the same share, and we take the price that was written last.
 */
const feed = (chain: Chain, address: string, move: number): Feed => ({ chain, address, beat: 86_400, move });
type Share = { name: string; names: string[]; feeds: Feed[]; /** The feed is for the token of Coinbase that stands for the share. */ token?: true };
/** From the Chainlink directory, read on 2026-12-30. All have 8 decimals. */
export const SHARES: Record<string, Share> = {
  AAPL: { name: 'Apple', names: ['apple'], feeds: [feed('BNB Chain', '0xb7Ed5bE7977d61E83534230f3256C021e0fae0B6', 0.5), feed('Arbitrum', '0x8d0CC5f38f9E802475f2CFf4F9fc7000C2E1557c', 0.5)] },
  NVDA: { name: 'NVIDIA', names: ['nvidia'], feeds: [feed('BNB Chain', '0xea5c2Cbb5cD57daC24E26180b19a929F3E9699B8', 0.5), feed('Arbitrum', '0x4881A4418b5F2460B21d6F08CD5aA0678a7f262F', 0.5)] },
  TSLA: { name: 'Tesla', names: ['tesla'], feeds: [feed('BNB Chain', '0xEEA2ae9c074E87596A85ABE698B2Afebc9B57893', 0.5), feed('Arbitrum', '0x3609baAa0a9b1f0FE4d6CC01884585d0e191C3E3', 0.5)] },
  GOOGL: { name: 'Alphabet class A', names: ['alphabet class a', 'alphabet', 'google'], feeds: [feed('BNB Chain', '0xeDA73F8acb669274B15A977Cb0cdA57a84F18c2a', 0.5), feed('Arbitrum', '0x1D1a83331e9D255EB1Aaf75026B60dFD00A252ba', 0.5)] },
  AMZN: { name: 'Amazon', names: ['amazon'], feeds: [feed('BNB Chain', '0x51d08ca89d3e8c12535BA8AEd33cDf2557ab5b2a', 0.5), feed('Arbitrum', '0xd6a77691f071E98Df7217BED98f38ae6d2313EBA', 0.5)] },
  MSFT: { name: 'Microsoft', names: ['microsoft'], feeds: [feed('BNB Chain', '0x5D209cE1fBABeAA8E6f9De4514A74FFB4b34560F', 0.5), feed('Arbitrum', '0xDde33fb9F21739602806580bdd73BAd831DcA867', 0.5)] },
  META: { name: 'Meta Platforms', names: ['meta platforms', 'facebook'], feeds: [feed('BNB Chain', '0xfc76E9445952A3C31369dFd26edfdfb9713DF5Bb', 0.3), feed('Arbitrum', '0xcd1bd86fDc33080DCF1b5715B6FCe04eC6F85845', 0.5)] },
  COIN: { name: 'Coinbase Global', names: ['coinbase global', 'coinbase'], feeds: [feed('BNB Chain', '0x2d1AB79D059e21aE519d88F978cAF39d74E31AEB', 0.5), feed('Arbitrum', '0x950DC95D4E537A14283059bADC2734977C454498', 0.5)] },
  NFLX: { name: 'Netflix', names: ['netflix'], feeds: [feed('BNB Chain', '0x1fE6c9Bd9B29e5810c2819f37dDa8559739ebeC9', 0.3)] },
  JPM: { name: 'JPMorgan Chase', names: ['jpmorgan chase', 'jpmorgan', 'jp morgan chase', 'jp morgan'], feeds: [feed('BNB Chain', '0x8f26ba94180371baA2D2C143f96b6886DCACA250', 0.5)] },
  MS: { name: 'Morgan Stanley', names: ['morgan stanley'], feeds: [feed('BNB Chain', '0x6b25F7f189c3f26d3caC43b754578b67Fc8d952A', 0.5)] },
  PFE: { name: 'Pfizer', names: ['pfizer'], feeds: [feed('BNB Chain', '0xe96fFdE2ba50E0e869520475ee1bC73cA2dEE326', 0.5)] },
  GME: { name: 'GameStop', names: ['gamestop'], feeds: [feed('BNB Chain', '0x66cD2975d02f5F5cdEF2E05cBca12549B1a5022D', 0.5)] },
  MRNA: { name: 'Moderna', names: ['moderna'], feeds: [feed('BNB Chain', '0x6101F4DFBb24Cac3D64e28A815255B428b93639f', 0.5)] },
  SPY: { name: 'SPDR S&P 500 ETF', names: ['spdr s&p 500 etf trust', 'spdr s&p 500 etf', 's&p 500 etf'], feeds: [feed('BNB Chain', '0xb24D1DeE5F9a3f761D286B56d2bC44CE1D02DF7e', 0.5), feed('Arbitrum', '0x46306F3795342117721D8DEd50fbcF6DF2b3cc10', 0.5)] },
  QQQ: { name: 'Invesco QQQ', names: ['invesco qqq trust', 'invesco qqq', 'nasdaq 100 etf'], feeds: [feed('BNB Chain', '0x9A41B56b2c24683E2f23BdE15c14BC7c4a58c3c4', 0.5)] },
  AMD: { name: 'Advanced Micro Devices', names: ['advanced micro devices'], token: true, feeds: [feed('Base', '0xCF5fc199F6Fd382c06268Eb68205C134E533baF1', 0.5)] },
  INTC: { name: 'Intel', names: ['intel'], token: true, feeds: [feed('Base', '0xAB657C39bac0D5886250D70849e2E3E008F2EECB', 0.5)] },
  ORCL: { name: 'Oracle', names: ['oracle'], token: true, feeds: [feed('Base', '0xA38eE6B67F266FdAcAcf7555226C792c75104687', 0.5)] },
  PLTR: { name: 'Palantir', names: ['palantir technologies', 'palantir'], token: true, feeds: [feed('Base', '0xe4A7ae370fbaed5B05F9bA1af56D2B5E10c8A0a5', 0.5)] },
  NOW: { name: 'ServiceNow', names: ['servicenow'], token: true, feeds: [feed('Base', '0x5DC18AD2c67B136f56B17352fFEC2B7685691269', 0.5)] },
  SNDK: { name: 'SanDisk', names: ['sandisk'], token: true, feeds: [feed('Base', '0x388b0dC46C0Fb05A74BeE0994fa5b02c6Fcca2eA', 0.5)] },
  CRCL: { name: 'Circle', names: ['circle internet group', 'circle internet'], token: true, feeds: [feed('Base', '0x0231cF2635D1E17bB5c2462cc7504Ba1fBd61f33', 0.5)] },
  MSTR: { name: 'Strategy', names: ['microstrategy'], token: true, feeds: [feed('Base', '0xB3cE282CD188b35DA0E38D8Bc7d58e33173D202a', 0.5)] },
};

/** Days without trading on the New York Stock Exchange, and the days that end at 13:00. */
const CLOSED = new Set(['2026-12-25', '2027-01-01', '2027-01-18', '2027-02-15', '2027-03-26', '2027-05-31', '2027-06-18', '2027-07-05', '2027-09-06', '2027-11-25', '2027-12-24']);
const SHORT = new Set(['2026-12-24', '2027-11-26']);
const YORK = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', weekday: 'short', hour: '2-digit', minute: '2-digit' });
/** The state of the exchange at a moment, by the clock of New York. */
export function session(ms: number): { open: boolean; words: string } {
  const p = Object.fromEntries(YORK.formatToParts(ms).map((x) => [x.type, x.value])), date = `${p.year}-${p.month}-${p.day}`, at = Number(p.hour) * 60 + Number(p.minute);
  if (p.weekday === 'Sat' || p.weekday === 'Sun') return { open: false, words: 'the exchange is closed for the weekend' };
  if (CLOSED.has(date)) return { open: false, words: 'the exchange is closed for a holiday' };
  if (at < 570) return { open: false, words: `the regular session of ${date} in New York has not started` };
  if (at >= (SHORT.has(date) ? 780 : 960)) return { open: false, words: `the regular session of ${date} in New York is over${CLOSED.has(new Date(Date.parse(date) + 864e5).toISOString().slice(0, 10)) ? ', and the next day is a holiday without trading' : ''}` };
  return { open: true, words: 'the regular session is open' };
}

/** Hours of the regular session between two moments, for a week at most. */
export function traded(from: number, to: number): number {
  let ms = 0;
  for (let noon = Math.floor(from / 86_400_000) * 86_400_000 - 43_200_000, n = 0; noon < to + 86_400_000 && n < 10; noon += 86_400_000, n++) {
    // At noon UTC it is 7 or 8 in the morning of the same day in New York, which gives the offset of that day.
    const p = Object.fromEntries(YORK.formatToParts(noon).map((x) => [x.type, x.value])), date = `${p.year}-${p.month}-${p.day}`, midnight = noon - Number(p.hour) * 3_600_000;
    if (p.weekday === 'Sat' || p.weekday === 'Sun' || CLOSED.has(date)) continue;
    ms += Math.max(0, Math.min(to, midnight + (SHORT.has(date) ? 780 : 960) * 60_000) - Math.max(from, midnight + 570 * 60_000));
  }
  return ms / 3_600_000;
}

/** Tickers that are also words. In a sentence they count only in capital letters or with a dollar sign. */
const WORDS = new Set(['NOW', 'META', 'COIN', 'MS', 'SPY']);
/** The shares that a text names: a ticker, a company, or both together. */
export function shares(text: string): string[] {
  const one = text.trim().replace(/^[$"'(\s]+|["')?!.\s]+$/g, '').replace(/^(?:nasdaq|nyse|nysearca)\s*:\s*/i, '').replace(/\.(?:us|o|n|oq)$/i, '').toUpperCase();
  if (SHARES[one]) return [one];
  const hit = new Set<string>(), names = Object.entries(SHARES).flatMap(([t, s]) => s.names.map((n) => ({ t, n }))).sort((a, b) => b.n.length - a.n.length); let rest = text;
  for (const { t, n } of names) rest = rest.replace(new RegExp(`(?<![\\w-])${esc(n)}(?![\\w-])`, 'gi'), () => { hit.add(t); return ' '; });
  for (const t of Object.keys(SHARES)) if (new RegExp(`(?<![\\w.$-])${t}(?![\\w-]|\\.\\w)`, WORDS.has(t) ? '' : 'i').test(rest) || new RegExp(`\\$${t}(?![\\w.-]\\w|\\w)`, 'i').test(rest)) hit.add(t);
  // "Meta" is a common word too. Beside a word for a share it is the company.
  if (!hit.size && /\bMeta\b/.test(text) && /\b(?:shares?|stock|trad(?:e|es|ing)|NASDAQ|ticker)\b/i.test(text)) hit.add('META');
  return [...hit];
}
/** Tickers in brackets, after a dollar sign or an exchange, or in a list with others. Each one that we do not know has its own price. */
export function strangers(text: string): string[] {
  const T = '[A-Z]{1,5}(?:[.-][A-Z])?', join = '[Aa][Nn][Dd]|[Oo][Rr]|[Vv][Ss]\\.?|[Vv][Ee][Rr][Ss][Uu][Ss]', find = (re: string, flags = 'g') => [...text.matchAll(new RegExp(re, flags))].map((m) => m[1]!.toUpperCase());
  const marked = [...find(`\\(\\s*(?:(?:NASDAQ|NYSE)\\s*:\\s*)?(${T})\\s*\\)`).filter((t) => !/^(?:USD|ETF|ET|EST|EDT|UTC)$/.test(t)), ...find(`\\$(${T})\\b`, 'gi'), ...find(`\\b(?:NASDAQ|NYSE)\\s*:\\s*(${T})\\b`)];
  const bare = [...find(`(?:\\b(?:${join})\\b|[,&/])\\s*(${T})(?![\\w'’])`), ...find(`(?<![\\w'’$])(${T})(?=\\s*(?:\\b(?:${join})\\b|[,&/]))`)].filter((t) => !/^(?:US|USD|USA|NYSE|NASDAQ|ETF|ET|EST|EDT|UTC|INC|CORP|PLC|A|I|AND|OR|VS|S|P)$/.test(t) && !Object.values(SHARES).some((x) => x.names.includes(t.toLowerCase())));
  return [...marked, ...bare].filter((t) => !SHARES[t]);
}
const PAST = /\b(?:yesterday|last (?:week|month|year|(?:mon|tues|wednes|thurs|fri|satur|sun)day)|historical|(?:19|20)\d\d-\d\d-\d\d|(?:on|in) (?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)\w*)\b/i;
const money = (n: number) => `$${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** "the prices of AAPL and of ZZZZ": the code beside the one that we know. */
export const otherShare = (s: string, known: string): string | null => { const m = /\b([A-Z]{1,5})\s*(?:,\s*)?(?:and|&)\s+(?:of\s+|for\s+)?([A-Z]{2,5})(?=\s*(?:[?.,]|$|shares?\b|stocks?\b|now\b|today\b))/.exec(s); const x = m ? [m[1]!, m[2]!].filter((t) => t !== known) : []; return m && x.length === 1 && x[0]!.length > 1 && !SHARES[x[0]!] && !/^(?:US|USD|USA|NYSE|ETF|PE|EPS|CEO|IPO|AI)$/.test(x[0]!) ? x[0]! : null; };
export const sharesIn = (s: string): string[] => shares(clean(s, 300));
export async function stock(q: { ticker: string }, read: ReadFeed = readFeed(), now = Date.now()): Promise<Answer> {
  const text = clean(q.ticker, 300), as_of = new Date(now).toISOString(), s = session(now);
  if (!text) throw new InputError('Give "ticker": a US share, for example AAPL.');
  const none = (why: string): Answer => ({ ticker: null, status: 'not_covered', price_usd: null, price_at: null, age_seconds: null, market: s.words, source: 'none', as_of, answer: `No price: ${why} We give the price now of the US shares that have a public Chainlink feed: ${Object.keys(SHARES).join(', ')}.${/\b(?:trading|session|market|exchange)\b/i.test(text) ? ` The market now, ${as_of.slice(0, 16).replace('T', ' ')} UTC: ${s.words}.` : ''}` });
  const hit = shares(text), odd = strangers(text);
  // Alphabet has two listed classes with two prices, and only class A has a feed here.
  if (hit.includes('GOOGL') && !/\bGOOGL\b/i.test(text) && /\bGOOG\b|\bclass c\b|\bnon-?voting\b/i.test(text)) return none('GOOG is the class C share of Alphabet, and we read no feed for it. GOOGL is class A, another share with its own price, so we do not give that one in its place.');
  if (hit.length > 1) return none(`the question names more than one share, ${list(hit)}. Ask about one at a time.`);
  if (!hit.length || odd.length) return none(`"${clean(odd[0] ?? text, 60)}" is not a share that we can read.`);
  if (PAST.test(text)) return none('the question is about a past day, and a feed only gives the price now.');
  const t = hit[0]!, share = SHARES[t]!, tries = await Promise.allSettled(share.feeds.map(async (f) => ({ f, ...(await read(f)) })));
  const got = tries.flatMap((x) => (x.status === 'fulfilled' && x.value.at > 0 && x.value.at <= now / 1000 + 60 ? [x.value] : [])).sort((a, b) => b.at - a.at);
  if (!got.length) throw new UpstreamError(`no feed of ${t} answered`);
  const top = got[0]!, age = Math.max(0, Math.round(now / 1000 - top.at)), value = Math.round(top.value * 100) / 100;
  // A feed must be written once in 24 hours while the exchange trades. A regular session has six and a half hours, so more than seven without a price is too old.
  const old = age > 7 * 86_400 || traded(top.at * 1000, now) > 7;
  const near = got.filter((g) => top.at - g.at < 7200), v = near.map((g) => g.value), spread = v.length > 1 ? Math.round((Math.max(...v) / Math.min(...v) - 1) * 10_000) / 100 : null;
  const label = `${share.name} (${t})`, when = `${ago(age)} ago, at ${minute(top.at)}`;
  return {
    ticker: t, name: share.name, status: old ? 'stale' : s.open ? 'ok' : 'market_closed', price_usd: old ? null : value, last_price_usd: value, price_at: new Date(top.at * 1000).toISOString(), age_seconds: age, basis: share.token ? 'token_for_the_share' : 'share', market: s.words, feeds_read: got.length, readings: got.map((g) => ({ chain: g.f.chain, feed: g.f.address, price_usd: Math.round(g.value * 100) / 100, written_at: new Date(g.at * 1000).toISOString() })), spread_percent: spread,
    source: `Chainlink ${share.token ? 'feed for the Coinbase token of ' : ''}${t}/USD, ${top.f.address} on ${top.f.chain}, read from a public node`, as_of,
    answer: old
      ? `No current price for ${label}: the last one, ${money(value)}, was written ${when}. That is too long ago to rely on.`
      : `${label} is at ${money(value)} per share. The price was written ${when}, and ${s.words}. ${share.token ? 'It is the price of the token on Base that stands for one share, which can differ a little from the exchange. ' : ''}The feed is written again when the price moves by ${top.f.move}%, but that is a trigger and not a promise, so the last trade can differ by more.${got.length > 1 ? ` Readings by chain: ${got.map((g) => `${g.f.chain} ${money(Math.round(g.value * 100) / 100)}, written at ${minute(g.at)}`).join('; ')}.${spread !== null ? ` Those from about the same time differ by ${spread}%.` : ' They are from different times, so we do not compare them.'} We took the one that was written last.` : ` Only the feed on ${top.f.chain} answered, so there is no second reading to compare.`} This is a reference price from the Chainlink feed for ${t}/USD, not a live trade or a quote at which you can trade.`,
  };
}
