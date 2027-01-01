import type { Answer } from './errors.ts';
import { COINS as FEEDS } from './price.ts';

/*
 * Two things in one question: "Are 8.8.8.8 and 185.220.101.1 on a blocklist?"
 * Each one is asked by itself, in the words of the question, and both answers stand with their names. One answer for two things misleads.
 */
export type Half = { name: string; field: string; value: string; question: string };
type Item = { text: string; at: number; value: string };
const JOIN = String.raw`\s*(?:[,;]\s*(?:and|or)?(?:\s*also)?|and also|and|or|vs\.?|versus|against|than|with|&)\s+(?:(?:is|are|was|were|does|do|of|for|from|in|on|at|to|by|the|that|about)\s+){0,3}`;
/** The question with one of the two taken out. Null when no plain "and" or "or" stands between them. */
export function halves(s: string, a: Item, b: Item, field: string): [Half, Half] | null {
  const m = new RegExp(`^(${JOIN})(?:(?:block|validator|token|version|company|site)\\s+(?:number\\s+)?#?)?$`, 'i').exec(s.slice(a.at + a.text.length, b.at)); if (!m) return null;
  const end = b.at + b.text.length, tail = (x: string) => x.replace(/\s+/g, ' ').replace(/\b(?:both|respectively|each)\b\s*/gi, '').replace(/\s+([?.,])/g, '$1').trim();
  return [{ name: a.text, field, value: a.value, question: tail(s.slice(0, a.at + a.text.length) + s.slice(end)) }, { name: b.text, field, value: b.value, question: tail(s.slice(0, a.at) + s.slice(b.at)) }];
}
/** All different matches of a form, in the order of the text. */
export function items(s: string, form: RegExp, value: (m: RegExpMatchArray) => string | null = (m) => m[0]): Item[] {
  const seen = new Set<string>(), out: Item[] = []; for (const m of s.matchAll(form)) { const v = value(m); if (!v || seen.has(v.toLowerCase())) continue; seen.add(v.toLowerCase()); out.push({ text: m[0], at: m.index!, value: v }); } return out;
}
export const COMPARES = /\b(?:which|who|more|less|larger|smaller|bigger|higher|lower|better|worse|cheaper|compar\w*|versus|vs|difference|by how much)\b/i;
/** Which one is ahead, when both have the figure. */
export function lead(s: string, names: [string, string], x: number, y: number, word: string, show: (n: number) => string, low = false): string {
  if (!COMPARES.test(s)) return ''; if (x === y) return `Equal: both stand at ${show(x)}. `; const a = low ? x < y : x > y;
  return `${low ? '' : truly(s, names, x, y)}${a ? names[0] : names[1]} is ${word}: ${show(a ? x : y)} against ${show(a ? y : x)} for ${a ? names[1] : names[0]}. `;
}

/** The yes or no of "Is NVDA worth more than AAPL?". Empty when the question is no such one, or when it says more than that. */
export function truly(s: string, names: [string, string], x: number, y: number): string {
  names = names.map((n) => n.split(/,| \(/)[0]!.trim()) as [string, string]; const m = /^\s*(?:is it\s+(?=\w+er\s+in\b)|is|are|does|do|did|has|have|was|were)\s+(.{2,80}?)\s+(?:(?:worth|valued|trading|have|has|had|cost|costs)\s+)?(?:a\s+|an\s+)?(more|higher|larger|bigger|greater|warmer|hotter|less|lower|smaller|cheaper|fewer|colder|cooler)\b([^.?!]{0,60}?)\bthan\s+([^.?!]{2,80})[.?!\s]*$/i.exec(s); if (!m || x === y || /\b(?:not|twice|times|half|percent|and)\b|n't\b|%|\d/i.test(`${m[1]} ${m[3]} ${m[4]}`.replace(names[0], ' ').replace(names[1], ' '))) return '';
  const at = (t: string, n: string) => t.toLowerCase().includes(n.toLowerCase()), first = at(m[1]!, names[0]) && at(m[4]!, names[1]) ? 0 : at(m[1]!, names[1]) && at(m[4]!, names[0]) ? 1 : -1; if (first < 0) return '';
  const up = /more|higher|larger|bigger|greater|warmer|hotter/i.test(m[2]!), a = first ? y : x, b = first ? x : y; return (up ? a > b : a < b) ? 'Yes: ' : 'No: ';
}
/** "Which certificate expires first?" */
export function sooner(s: string, names: [string, string], x: Answer, y: Answer): string {
  const a = Date.parse(String(x.valid_to)), b = Date.parse(String(y.valid_to)); if (!/\b(?:expir\w*|runs? out|ends?|valid|lasts?)\b/i.test(s) || !/\b(?:first|sooner|earlier|earliest|before|later|longer|longest|last)\b/i.test(s)) return '';
  // A date from the public logs can be of a certificate that the server does not send.
  const unread = names.filter((_, i) => [x, y][i]!.dates_from !== 'the server' || !Number.isFinite([a, b][i]!)); if (unread.length) return `We cannot say which one expires first: we did not read the certificate that ${unread.join(' and ')} ${unread.length > 1 ? 'send' : 'sends'} now. `;
  const day = (t: number) => new Date(t).toISOString().slice(0, 10), i = a < b ? 0 : 1; return a === b ? `Both end at the same moment, on ${day(a)}. ` : `The certificate of ${names[i]} expires first, on ${day(Math.min(a, b))}; that of ${names[1 - i]} runs until ${day(Math.max(a, b))}. `;
}

const HOST = /(?<![\w@.-])(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+(?:com|net|org|io|dev|app|ai|co|gov|edu|xyz|info|me|jp|uk|de|fr|eu|us|ca|ch|nl|ton)(?:\.[a-z]{2})?(?![\w-])/gi;
const COINS: Record<string, string> = { bitcoin: 'BTC', btc: 'BTC', ether: 'ETH', ethereum: 'ETH', eth: 'ETH', solana: 'SOL', sol: 'SOL', toncoin: 'TON', ton: 'TON', dogecoin: 'DOGE', doge: 'DOGE', xrp: 'XRP', ripple: 'XRP', bnb: 'BNB', cardano: 'ADA', ada: 'ADA', litecoin: 'LTC', ltc: 'LTC', chainlink: 'LINK', link: 'LINK', avalanche: 'AVAX', avax: 'AVAX', polkadot: 'DOT', dot: 'DOT' };
/** The other coins count by their code in capital letters. A coin that prices another one, and a code that is also a chain, stay out. */
for (const code of Object.keys(FEEDS)) if (!/^(?:USD[CT]|ARB|OP|POL)$/.test(code)) COINS[code.toLowerCase()] ??= code;
/** "Ethereum Classic" is not Ethereum, so the longer names stand in front. A place where coins are traded ("on Uniswap") is no coin here. */
const LONG = Object.entries(FEEDS).flatMap(([code, f]) => f.names.filter((n) => !COINS[n] && !/^(?:arbitrum|optimism|polygon|tether|usd coin|gram|uniswap|starknet|hyperliquid|injective|makerdao|lido dao|curve dao|ethereum name service|pyth network|thorchain|yearn finance|yearn\.finance)$/.test(n)).map((n) => { COINS[n] = code; return n; })).sort((a, b) => b.length - a.length).map((n) => n.replace(/\./g, '\\.').replace(/(^| )([a-z])/g, (_, g: string, c: string) => `${g}[${c}${c.toUpperCase()}]`));
const NAMED = ['bitcoin', 'btc', 'ether', 'ethereum', 'eth', 'solana', 'sol', 'toncoin', 'ton', 'dogecoin', 'doge', 'xrp', 'ripple', 'bnb', 'cardano', 'ada', 'litecoin', 'ltc', 'chainlink', 'link', 'avalanche', 'avax', 'polkadot', 'dot'];
const COIN = new RegExp(`\\b(?:one |a |1 |One |A )?(${[...LONG, ...NAMED.flatMap((n) => [n, n[0]!.toUpperCase() + n.slice(1), n.toUpperCase()]), ...Object.values(COINS).filter((c) => !NAMED.includes(c.toLowerCase()))].join('|')})s?\\b`, 'g');
export const coinsOf = (s: string) => items(s, COIN, (m) => COINS[m[1]!.toLowerCase()]!);
/** The two things of a question, by the form that each check knows. Three things are left to the check itself. */
export function pair(path: string, s: string): [Half, Half] | null {
  if (!s || s.length > 600) return null;
  const two = (l: Item[], field: string) => (l.length === 2 ? halves(s, l[0]!, l[1]!, field) : null);
  if (path === '/ip' || path === '/geo') return two(items(s, /(?<![\w.])(?:\d{1,3}\.){3}\d{1,3}(?![\w.]\w)/g), 'ip');
  if (path === '/hash') return two(items(s, /\b(?:[0-9a-f]{64}|[0-9a-f]{40}|[0-9a-f]{32})\b/gi), 'indicator') ?? twice(s, items(s, /\b(?:[0-9a-f]{64}|[0-9a-f]{40}|[0-9a-f]{32})\b/gi), 'indicator');
  if (path === '/cert') return two(items(s, HOST), 'url');
  if (path === '/mail') return /@/.test(s) ? null : two(items(s, HOST), 'domain');
  if (path === '/price') return two(coinsOf(s), 'symbol');
  if (path === '/registry') { if (!/\b(?:LEIs|codes|numbers|both|companies|identifiers)\b|;\s*(?:and\s+)?(?:also\s+)?for\b|\b(?:AG|SE|SA|Inc|Corp|Corporation|plc|PLC|Ltd|Limited|LLC|GmbH|N\.?V)\.?\s+and\s+(?:of\s+|for\s+)?\p{Lu}/u.test(s)) return null; const N = String.raw`(\p{Lu}[\p{L}\d&.'-]*(?:\s+\p{Lu}[\p{L}\d&.'-]*){0,4})`, m = new RegExp(String.raw`\b(?:of|for|are|that|check|whether|if)\s+${N}(?:\s+and|\s*;(?:\s*and)?(?:\s*also)?)\s+(?:of\s+|for\s+)?${N}\s*(?=\?|$|\.$|,|\s(?:are|have|were)\b)`, 'u').exec(s); if (!m) return null; const at = s.indexOf(m[1]!, m.index), to = s.indexOf(m[2]!, at + m[1]!.length); return halves(s, { text: m[1]!, at, value: m[1]!.replace(/\.$/, '') }, { text: m[2]!, at: to, value: m[2]!.replace(/\.$/, '') }, 'company'); }
  if (path === '/packages') { const eco = /\b(npm|pypi|pip|cargo|crates\.io|rubygems|maven|go|nuget|packagist|composer)\b/i.exec(s)?.[1]; return eco ? two(items(s, /(?<![\w@/.-])@?[a-z][\w./-]*[@ ]v?\d+(?:\.\d+)+[\w.-]*(?<!\.)/gi).map((x) => ({ ...x, value: '' })), 'target') : null; }
  if (path === '/game') return two(items(s, /\bSuper Bowl (?:[IVXL]+|\d{1,2}|(?:19|20)\d\d)\b/g).map((x) => ({ ...x, value: '' })), 'game') ?? each(items(s, /\b(?:Super Bowl (?:[IVXL]+|\d{1,2})|(?:19|20)\d\d (?:FIFA |Rugby |Cricket )?(?:Women['’]s )?World Cup final|(?:19|20)\d\d (?:NBA Finals|World Series|Stanley Cup Finals?|(?:UEFA )?Champions League final))\b/g), 'game');
  if (path === '/reserves') return each(items(s, /\b(?:USDT|USDC|DAI|PYUSD|FDUSD|TUSD|EURC|USDe|RLUSD|GUSD|USDP|WBTC|cbBTC)\b/g), 'asset');
  if (path === '/scan') return each(items(s, /\bhttps?:\/\/[^\s,;"'<>)]+/gi, (m) => m[0].replace(/[.?!]+$/, '')), 'url');
  return null;
}
/** Two items that need no words of the question. */
const each = (l: Item[], field: string): [Half, Half] | null => (l.length === 2 ? (l.map((x) => ({ name: x.value, field, value: x.value, question: '' })) as [Half, Half]) : null);
/** Two items of a code each, with words between: "is the MD5 aaa known, and is the SHA-1 bbb known?" */
function twice(s: string, l: Item[], field: string): [Half, Half] | null { return l.length === 2 ? (l.map((x) => ({ name: x.text, field, value: x.value, question: '' })) as [Half, Half]) : null; }
/** "Site A ... Site B ...": each has its own sentences, and the last one asks for both. */
export function sides(s: string): { names: [string, string]; texts: [string, string]; ask: string } | null {
  const all = [...s.matchAll(/\b(Service|Site|Provider|Host|Vendor|Facility|Building|Plant|Server|Plan|Team|Company|Supplier|Region|System|Cluster|Hall|Room) ([A-Z]|\d)\b/g)], names = [...new Set(all.map((m) => m[0]))]; if (names.length !== 2) return null;
  const parts = s.match(/[^.?!;]+(?:\.\d[^.?!;]*)*[.?!;]?/g) ?? [], got: [string[], string[]] = [[], []], ask: string[] = []; let on = -1;
  for (const p of parts) { const here = names.map((n) => p.includes(n)); if (/\?\s*$/.test(p)) { ask.push(p.trim()); continue; } if (here[0] && here[1]) return null; on = here[0] ? 0 : here[1] ? 1 : on; if (on < 0) return null; got[on]!.push(p.trim()); }
  return got[0].length && got[1].length && got.every((g) => /\d/.test(g.join(' '))) ? { names: names as [string, string], texts: [got[0].join(' '), got[1].join(' ')], ask: ask.join(' ') } : null;
}
/** Both answers with their names. The fields of each stay apart, so that no field of one is read as the field of both. */
export function joined(names: [string, string], x: Answer, y: Answer, first = ''): Answer {
  return { status: 'two_answers', results: [{ subject: names[0], ...x }, { subject: names[1], ...y }], source: x.source === y.source ? x.source : [x.source, y.source].filter(Boolean).join('; '), as_of: x.as_of ?? y.as_of ?? new Date().toISOString(), answer: `${first}${[x, y].map((r, i) => (String(r.answer).startsWith(`${names[i]}: `) ? r.answer : `${names[i]}: ${r.answer}`)).join(' ')}` };
}
