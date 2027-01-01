import { UpstreamError } from './errors.ts';
import { grab } from './get.ts';
import { span } from './news.ts';
import { scaled, type Feed } from './price.ts';
import { rpc, word } from './reserves.ts';

/* Events with a fixed public record: upgrades of a chain, decisions of a central bank, and the range of a price over a period. */
const DAY = 86_400_000, iso = (t: number) => new Date(t).toISOString().slice(0, 10);
export type Settled = { yes: boolean; at: string | null; answer: string; source: string; url: string };

/** The day (UTC) on which each change ran on the main network. ethereum.org/history lists the upgrades; the halvings are blocks 210,000 to 840,000. */
const CHAIN: [RegExp, string, string][] = [
  [/\b(?:dencun|cancun|deneb|EIP-?4844|proto-?danksharding)\b/i, 'The Dencun upgrade of Ethereum (Cancun and Deneb, with EIP-4844)', '2024-03-13'],
  [/\b(?:shapella|shanghai|capella|EIP-?4895)\b/i, 'The Shapella upgrade of Ethereum (Shanghai and Capella)', '2023-04-12'],
  [/\b(?:pectra|electra|EIP-?7702)\b/i, 'The Pectra upgrade of Ethereum', '2025-05-07'],
  [/\b(?:fusaka|peerdas|EIP-?7594)\b/i, 'The Fusaka upgrade of Ethereum', '2025-12-03'],
  [/\b(?:the merge|paris upgrade)\b/i, 'The Merge of Ethereum to proof of stake', '2022-09-15'],
  [/\b(?:london (?:upgrade|hard ?fork)|EIP-?1559)\b/i, 'The London upgrade of Ethereum (with EIP-1559)', '2021-08-05'],
];
const HALVING = ['2012-11-28', '2016-07-09', '2020-05-11', '2024-04-20'], NOT = /\b(?:not|never|fail(?:ed)? to)\b|n't\b/i;
/** "before April 1, 2024", "by May 31, 2025", "in March 2024": does the day fit? Null when the text gives no time. */
function fits(text: string, day: number, now: number): { ok: boolean; how: string } | null {
  const s = span(text, now, 1), year = /\b20\d\d\b/.exec(text)?.[0]; if (!s.named && !year) return null;
  const from = s.named ? s.from : Date.UTC(+year!, 0, 1), to = s.named ? s.to : Date.UTC(+year!, 11, 31), before = /(?<!\bon or )\b(?:before|prior to|earlier than)\b/i.test(text), by = /\b(?:by|until|no later than|on or before|end of)\b/i.test(text), after = /\bafter\b/i.test(text);
  return before ? { ok: day < from, how: `before ${iso(from)}` } : by ? { ok: day <= to, how: `by ${iso(to)}` } : after ? { ok: day > to, how: `after ${iso(to)}` } : { ok: day >= from && day <= to, how: from === to ? `on ${iso(from)}` : `from ${iso(from)} to ${iso(to)}` };
}
export function chainEvent(text: string, now: number): Settled | null {
  if (/\b(?:price|above|below|market cap|fees?|TVL|supply|testnet|sepolia|holesky|hoodi|goerli)\b|\$/i.test(text)) return null;
  const nth = ['first|1st', 'second|2nd', 'third|3rd', 'fourth|4th'].findIndex((x) => new RegExp(`\\b(?:${x})\\b`, 'i').test(text)), halving = /\bbitcoin\b.*\bhalv|\bhalv\w*.*\bbitcoin\b|\bBTC halv/i.test(text), year = /\b20\d\d\b/.exec(text)?.[0], c = halving ? null : CHAIN.find(([re]) => re.test(text)); if (!halving && !c) return null;
  if (!/\b(?:activat\w*|live|launch\w*|happen\w*|ship\w*|occur\w*|take place|took place|complet\w*|halv\w*|deploy\w*|go(?:es)?|went|upgrade|fork|enabled?)\b/i.test(text)) return null;
  if (halving && /\b(?:fifth|5th|next)\b/i.test(text)) return null;
  const day = c ? c[2] : nth >= 0 ? HALVING[nth]! : year ? HALVING.find((d) => d.startsWith(year)) ?? null : HALVING.at(-1)!; if (!day) return null;
  const what = c ? c[1] : `The ${['first', 'second', 'third', 'fourth'][HALVING.indexOf(day)]} halving of Bitcoin (block ${(210_000 * (HALVING.indexOf(day) + 1)).toLocaleString('en-US')})`, f = fits(text, Date.parse(`${day}T00:00:00Z`), now), yes = (f ? f.ok : true) !== NOT.test(text);
  return { yes, at: day, source: 'public history of the chain', url: c ? 'https://ethereum.org/en/history/' : `https://mempool.space/block/${210_000 * (HALVING.indexOf(day) + 1)}`, answer: `${what} ran on the main network on ${day} (UTC).${f ? ` That is ${f.ok ? '' : 'not '}${f.how}.` : ''}` };
}

export type Bank = { bank: 'Fed' | 'ECB'; from: number; to: number; way: 'cut' | 'raise' | 'hold'; by: number | null; more: boolean; over: boolean; not: boolean };
/** "Did the Fed cut rates by 25 bps in September 2025?" */
export function bankIn(text: string, now: number): Bank | null {
  const bank = /\b(?:fed|fomc|federal reserve)\b/i.test(text) ? 'Fed' as const : /\b(?:ecb|european central bank)\b/i.test(text) ? 'ECB' as const : null, s = span(text, now, 1); if (!bank || !s.named || !/\brates?\b|\bbps\b|basis points?|\bdecision\b/i.test(text) || /\b(?:mortgage|inflation|unemployment|above|below|how (?:much|many)|times)\b/i.test(text)) return null;
  const found = [['cut', /\b(?:cuts?|cutting|lower(?:s|ed)?|reduc\w+|decreas\w+|eas(?:e|ed|ing))\b/i], ['raise', /\b(?:rais\w+|hik\w+|increas\w+)\b/i], ['hold', /\b(?:holds?|held|unchanged|no change|steady|pause\w*|keep|kept|maintain\w*)\b/i]] as const, way = found.filter(([, re]) => re.test(text)).map(([w]) => w); if (way.length !== 1 || /\b(?:less|fewer) than\b|\bat most\b|\bup to\b/i.test(text)) return null;
  const n = /\b(\d{1,3})\s*(?:\+\s*)?(?:bps?|basis points?)\b/i.exec(text), d = new Date(s.from), last = s.from === s.to && /\b\d{1,2}(?:st|nd|rd|th)?,?\s+20\d\d\b|\b20\d\d-\d\d-\d\d\b/.test(text) ? s.to : Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0);
  if (last - s.from > 31 * DAY || /\b(?:by|before|end of)\b/i.test(text.replace(/\bby (?:\d|at least|more)/gi, ''))) return null;
  return { bank, from: s.from, to: last, way: way[0]!, by: n ? +n[1]! : null, more: /\bor more\b|\bat least\b|\+\s*(?:bps?|basis)/i.test(text), over: /\bmore than\b|\bover\b/i.test(text), not: NOT.test(text) };
}
export type Level = { day: string; pct: number };
const fetched = async (url: string) => { const r = await grab(url); if (!r?.ok) throw new UpstreamError('the statistics of the central bank did not answer'); return r.text(); };
async function levels(bank: Bank['bank'], from: string, to: string): Promise<Level[]> {
  const rows = bank === 'Fed'
    ? (JSON.parse(await fetched(`https://markets.newyorkfed.org/api/rates/unsecured/effr/search.json?startDate=${from}&endDate=${to}`)) as { refRates?: { effectiveDate: string; targetRateTo?: number }[] }).refRates?.flatMap((r) => (typeof r.targetRateTo === 'number' ? [{ day: r.effectiveDate, pct: r.targetRateTo }] : [])) ?? []
    : (await fetched(`https://data-api.ecb.europa.eu/service/data/FM/D.U2.EUR.4F.KR.DFR.LEV?startPeriod=${from}&endPeriod=${to}&format=csvdata&detail=dataonly`)).trim().split('\n').slice(1).flatMap((l) => { const c = l.trim().split(','), pct = Number(c.at(-1)), day = c.at(-2) ?? ''; return /^\d{4}-\d\d-\d\d$/.test(day) && c.at(-1) && Number.isFinite(pct) ? [{ day, pct }] : []; });
  return rows.sort((a, b) => a.day.localeCompare(b.day));
}
/** A decision of the Fed is in force on the next day, one of the ECB on the Wednesday after it, six days later. */
export async function bankDecision(b: Bank, now: number, read = levels): Promise<Settled | null> {
  const lag = b.bank === 'Fed' ? 1 : 6, start = b.from + (lag - 1) * DAY, end = b.to + (lag + (b.bank === 'Fed' ? 3 : 0)) * DAY, name = b.bank === 'Fed' ? 'the upper end of the target range of the Fed' : 'the deposit facility rate of the ECB';
  const rows = await read(b.bank, iso(start - 4 * DAY), iso(Math.min(end, now))), old = rows.filter((r) => r.day <= iso(start)).at(-1), limit = iso(b.to + lag * DAY), later = rows.filter((r) => r.day > iso(start)), next = later.filter((r) => r.day <= limit).at(-1) ?? later[0]; if (!old || !next) return null;
  const by = Math.round((next.pct - old.pct) * 100), changed = by !== 0; if (!changed && now < b.to - 3 * DAY) return null;
  const way = by < 0 ? 'cut' : by > 0 ? 'raise' : 'hold', size = Math.abs(by), yes = (way === b.way && (b.by === null || b.way === 'hold' || (b.over ? size > b.by : b.more ? size >= b.by : size === b.by))) !== b.not, day = rows.find((r) => r.day > iso(start) && r.pct === next.pct)?.day ?? next.day;
  return { yes, at: changed ? day : iso(b.to), source: b.bank === 'Fed' ? 'New York Fed, effective federal funds rate and target range' : 'ECB statistics', url: b.bank === 'Fed' ? 'https://www.newyorkfed.org/markets/reference-rates/effr' : 'https://data.ecb.europa.eu/', answer: changed ? `${name[0]!.toUpperCase()}${name.slice(1)} went from ${old.pct.toFixed(2)}% to ${next.pct.toFixed(2)}% (${by > 0 ? '+' : '-'}${size} basis points), in force from ${day}.` : `${name[0]!.toUpperCase()}${name.slice(1)} stayed at ${old.pct.toFixed(2)}% from ${iso(b.from)} to ${iso(Math.min(b.to, now))}.` };
}

const MULTICALL = '0xcA11bde05977b3631167028862bE2a173976CA11', w = (n: bigint | number) => BigInt(n).toString(16).padStart(64, '0');
/** Reads many rounds of a feed in one call, at even steps from the first to the last. */
export async function rounds(feed: Feed, first: bigint, last: bigint, count = 400, call = rpc): Promise<{ value: number; at: number; round: string }[]> {
  const n = Number(last - first) + 1, k = Math.min(count, n), ids = Array.from({ length: k }, (_, i) => (k < 2 ? first : first + ((last - first) * BigInt(i)) / BigInt(k - 1))), one = ids.map((id) => `${w(BigInt(feed.address))}${w(1)}${w(96)}${w(36)}9a6fc8f5${w(id)}${'0'.repeat(56)}`), size = one[0]!.length / 2;
  const h = (await call(feed.chain, 'eth_call', [{ to: MULTICALL, data: `0x82ad56cb${w(32)}${w(k)}${one.map((_, i) => w(k * 32 + i * size)).join('')}${one.join('')}` }, 'latest'])) as string; if (typeof h !== 'string') throw new UpstreamError('the node sent no rounds');
  return ids.flatMap((id, i) => { const at = 2 + Number(word(h, 2 + i)) / 32, ok = word(h, at), size0 = word(h, at + 2), t = ok === 1n && size0 >= 160n ? Number(word(h, at + 6)) : 0; return t > 0 ? [{ value: scaled(BigInt.asIntN(256, word(h, at + 4)), feed), at: t, round: String(id) }] : []; });
}
export type Extremes = { hit: { value: number; at: number; round: string } | null; far: { value: number; at: number; round: string }; count: number };
export function extremes(all: { value: number; at: number; round: string }[], level: number, up: boolean, same = true): Extremes | null {
  if (!all.length) return null; const far = all.reduce((a, b) => ((up ? b.value > a.value : b.value < a.value) ? b : a));
  return { hit: all.find((r) => (same && r.value === level) || (up ? r.value > level : r.value < level)) ?? null, far, count: all.length };
}
