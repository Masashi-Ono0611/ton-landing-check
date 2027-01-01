import { digitsOf } from './digits.ts';
import { InputError, UpstreamError, type Answer } from './errors.ts';
import { ago, cached, COMMON, esc, late, minute, only, readFeed, type Feed, type Open, type ReadFeed } from './price.ts';

/** Chainlink feeds that give one unit in US dollars, all with 8 decimals, from the Chainlink directory. */
export const FIAT: Record<string, Feed> = {
  EUR: { chain: 'Arbitrum', address: '0xA14d53bC1F1c0F31B4aA3BD109344E5009051a84', beat: 3600, move: 0.1 },
  GBP: { chain: 'Ethereum', address: '0x5c0Ab2d9b5a7ed9f470386e82BB36A3613cDd4b5', beat: 86400, move: 0.15 },
  JPY: { chain: 'Ethereum', address: '0xBcE206caE7f0ec07b545EddE332A47C2F75bbeb3', beat: 86400, move: 0.15 },
  CHF: { chain: 'Ethereum', address: '0x449d117117838fFA61263B61dA6301AA2a88B13A', beat: 86400, move: 0.15 },
  CAD: { chain: 'Ethereum', address: '0xa34317DB73e77d453b1B8d04550c44D10e981C8e', beat: 86400, move: 0.15 },
  AUD: { chain: 'Ethereum', address: '0x77F9710E7d0A19669A13c055F62cd80d313dF022', beat: 86400, move: 0.15 },
  SEK: { chain: 'Arbitrum', address: '0xdE89a55d04DEd40A410877ab87d4F567ee66a1f0', beat: 86400, move: 0.3 },
  NZD: { chain: 'Ethereum', address: '0x3977CFc9e4f29C184D4675f4EB8e0013236e5f3e', beat: 86400, move: 0.3 },
  SGD: { chain: 'Ethereum', address: '0xe25277fF4bbF9081C75Ab0EB13B4A13a721f3E13', beat: 86400, move: 0.15 },
  KRW: { chain: 'Ethereum', address: '0x01435677FB11763550905594A16B645847C1d0F3', beat: 86400, move: 0.15 },
  CNY: { chain: 'Ethereum', address: '0xeF8A4aF35cd47424672E3C590aBD37FBB7A7759a', beat: 86400, move: 0.3 },
  MXN: { chain: 'Base', address: '0x9e8Ee77c76d4fa41306056D1C3196AF5da1600bd', beat: 3600, move: 0.1 },
  BRL: { chain: 'Base', address: '0x0b0E64c05083FdF9ED7C5D3d8262c4216eFc9394', beat: 3600, move: 0.1 },
  TRY: { chain: 'Base', address: '0x29413773e7CD4Dfd6Ad89a50887877b88a6C592C', beat: 3600, move: 0.1 },
  ZAR: { chain: 'Base', address: '0x2ecc8A8B370fC6a217166b2782a35339bEBEe98B', beat: 3600, move: 0.1 },
};
/** Names that mean one currency. "Krone", "peso", "franc" and "rupee" alone mean several, so they are not here. */
const NAMES: Record<string, string[]> = {
  USD: ['us dollar', 'u.s. dollar', 'american dollar', 'united states dollar', 'us$', 'us $', 'dollar', '$'], EUR: ['euro', '€'], GBP: ['british pound sterling', 'pound sterling', 'british pound', 'uk pound', 'sterling', 'pound', '£'], JPY: ['japanese yen', 'yen'],
  CHF: ['swiss franc'], CAD: ['canadian dollar', 'c$', 'ca$'], AUD: ['australian dollar', 'a$', 'au$'], NZD: ['new zealand dollar', 'nz$'], SGD: ['singapore dollar', 'singaporean dollar', 's$'], HKD: ['hong kong dollar', 'hk$'],
  KRW: ['south korean won', 'korean won', '₩'], CNY: ['chinese yuan renminbi', 'chinese yuan', 'chinese renminbi', 'yuan', 'renminbi', 'rmb'], MXN: ['mexican peso'], BRL: ['brazilian real', 'brazilian reais', 'r$'], TRY: ['turkish lira'], ZAR: ['south african rand', 'rand'],
  SEK: ['swedish krona', 'swedish kronor'], NOK: ['norwegian krone', 'norwegian kroner'], DKK: ['danish krone', 'danish kroner'], ISK: ['icelandic krona', 'icelandic kronur'], CZK: ['czech koruna', 'koruna'], PLN: ['polish zloty', 'zloty'], HUF: ['hungarian forint', 'forint'], RON: ['romanian leu', 'romanian lei'],
  IDR: ['indonesian rupiah', 'rupiah'], ILS: ['israeli new shekel', 'israeli shekel', 'shekel', '₪'], INR: ['indian rupee', '₹'], MYR: ['malaysian ringgit', 'ringgit'], PHP: ['philippine peso'], THB: ['thai baht', 'baht', '฿'],
};
const CODES = Object.keys(NAMES);
/** Only a name has a plural: USDS is a coin of its own. */
export const SIGNS = CODES.flatMap((code) => [code, ...NAMES[code]!].map((n) => ({ code, n }))).sort((a, b) => b.n.length - a.n.length).map(({ code, n }) => ({ code, r: new RegExp(`${esc(n)}${n === code ? '(?![a-z])' : /\w$/.test(n) ? 's?(?![a-z])' : ''}`, 'iy') }));
/** The first currency of a sentence that is not the US dollar, or USD. "Rupees" alone is taken as those of India, because a reader sees the code in the answer. */
export const currencyOf = (s: string): string => CODES.filter((c) => c !== 'USD').find((c) => [c, ...NAMES[c]!].some((n) => (/^[a-z .]+$/i.test(n) ? new RegExp(`(?<![A-Za-z])${esc(n)}(?:e?s)?(?![A-Za-z])`, n === c && /^(?:ALL|TRY|TOP|CUP|MOP|LAK|PEN|BAM|SOS|MAD|INR)$/.test(c) ? '' : 'i').test(s) : /^[^\w$]+$/.test(n) && s.includes(n)))) ?? (/(?<!\b(?:pakistani?|sri lankan?|nepal\w*|mauriti\w+|seychell\w+|indonesian)\s)\brupees?\b/i.test(s) ? 'INR' : /\brupees?\b/i.test(s) ? 'XXX' : /\bpounds?\b|\bsterling\b/i.test(s) ? 'GBP' : 'USD');
/** "How many Swedish kronor do I get for 250 euros?" gives EUR to SEK. Null when the sentence does not name exactly two currencies. */
/** "2.5% of 4,000 euros in dollars": the part is the sum to change. */
export function shareOf(q: URLSearchParams): URLSearchParams {
  const s = q.get('question') ?? '', m = /(?<![\d.,])(\d+(?:\.\d+)?)\s*(?:%|per ?cent)\s+of\s+([$€£¥]?\s?)(\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?)(?![\d.,]*\d)/i.exec(s); if (!m || (q.get('amount') ?? '').trim()) return q;
  // What is left after a fee is not the fee.
  if (/\b(?:after|fees?|deduct\w*|discount\w*|less|minus|plus|remain\w*|left|receive|commission|tax\w*|tip|on top|off)\b/i.test(s)) return q;
  const n = Number(((Number(m[1]) / 100) * Number(m[3]!.replace(/,/g, ''))).toFixed(6)), next = new URLSearchParams(q); next.set('question', s.replace(m[0], `${m[2]}${n}`)); return next;
}
export function pairOf(s: string, now = Date.now()): { from_currency: string; to_currency: string; amount: string } | null {
  s = s.replace(/ł/g, 'l').replace(/Ł/g, 'L');
  // "On 1 January 2027" is no amount when it is today.
  const t0 = new Date(now), month = t0.toLocaleString('en-GB', { month: 'long', timeZone: 'UTC' }), d0 = t0.getUTCDate(), y0 = t0.getUTCFullYear(); s = s.replace(new RegExp(`\\b(?:on |as of |for )?(?:${d0}(?:st|nd|rd|th)? ${month},? ${y0}|${month} ${d0}(?:st|nd|rd|th)?,? ${y0}|${t0.toISOString().slice(0, 10)})\\b`, 'gi'), ' ');
  s = s.replace(/(?<![\d.,])\d{1,3}(?:\.\d{3})+,\d{1,2}(?![\d.,]*\d)/g, (x) => x.replace(/\./g, '').replace(',', '.'));
  // "One million yen", and "not US dollars" is no currency of the question.
  s = s.replace(/,?\s+(?:and\s+)?not\s+(?:(?:into|to|in)\s+)?(?:[A-Z]{3}|(?:\p{Lu}\p{L}+\s+){0,2}\p{L}+)(?=\s*[?.,]|\s*$)/gu, '');
  s = s.replace(/\b(korean|swiss|british|japanese|canadian|australian|swedish|norwegian|danish|mexican|indian|hong kong|turkish|polish|czech|thai|brazilian|south african|new zealand|singapore)(?= (?:won|francs?|pounds?|yen|dollars?|kron[aoe]r?|pesos?|rupees?|lira|zloty|koruna|baht|reais|real|rand)\b)/g, (m) => m.replace(/\b[a-z]/g, (x) => x.toUpperCase()));
  s = digitsOf(s);
  const seen: { code: string; at: number; end: number }[] = [];
  for (let at = 0; at < s.length; at++) { if (/[A-Za-z]/.test(s[at]!) && /[A-Za-z]/.test(s[at - 1] ?? ' ')) continue; const x = SIGNS.find(({ r }) => { r.lastIndex = at; return r.test(s); }); if (!x) continue; const end = x.r.lastIndex, w = s.slice(at, end); if (x.code === w.toUpperCase() && w !== w.toUpperCase() && /^(?:all|try|top|cup|mop|pen|mad)$/i.test(w)) continue; seen.push({ code: x.code, at, end }); at = end - 1; }
  const codes = [...new Set(seen.map((x) => x.code))]; if (codes.length !== 2) return null;
  const num = [...s.matchAll(/(?<![\d.,/-])\d{1,3}(?:,\d{3})+(?:\.\d+)?(?![\d,.]*\d)|(?<![\d.,/-])\d+(?:\.\d+)?(?![\d,.]*\d)/g)].map((m) => ({ n: m[0].replace(/,/g, ''), at: m.index, end: m.index + m[0].length })), near = num.flatMap((n) => seen.filter((x) => /^\s*$/.test(x.at >= n.end ? s.slice(n.end, x.at) : s.slice(x.end, n.at))).map((x) => ({ ...n, code: x.code })));
  if (near.length > 1 || num.length > 1 || num.length === 1 && !near.length && !/\b(?:19|20)\d\d\b/.test(num[0]!.n) || /[-−]\s*[$€£¥]?\d/.test(s)) return null;
  // The amount stands with the money that is given. Without an amount, "how many X for one Y" and "what is X in Y" tell it.
  const from = near[0]?.code ?? (/^\s*how (?:many|much)\b(?!\s+(?:is|are)\b)/i.test(s) ? codes[1]! : codes[0]!); return { from_currency: from, to_currency: codes.find((c) => c !== from)!, amount: near[0]?.n ?? '1' };
}
/** "Convert 1,250 Swiss francs to euros and to US dollars": one amount and two targets. */
export function bothOf(s: string): Pair[] | null {
  const m = /^([^]*?\b(?:into|to|in)\s+)([^.?!;]{2,90}?),?\s+and\s+(?:also\s+)?(?:(?:into|to|in)\s+)?([^.?!;,]{2,30}?)\s*[.?!]?\s*$/i.exec(s.trim()); if (!m) return null;
  const l = [...m[2]!.split(/\s*,\s*(?:(?:into|to|in)\s+)?/), m[3]!].map((x) => pairOf(`${m[1]}${x}`)); if (l.length > 6 || l.some((x) => !x)) return null; const p = l as Pair[]; return p.every((x) => x.from_currency === p[0]!.from_currency && x.amount === p[0]!.amount) && new Set(p.map((x) => x.to_currency)).size === p.length ? p : null;
}
/** "stays under our 3,000 euro limit" */
export const capOf = (s: string): number | null => { const m = /\b(?:under|below|within|over|above|exceeds?|limit of|budget of|maximum of|at most)\s+(?:our\s+|the\s+|my\s+|an?\s+)?(?:[$€£]|[A-Z]{3}\s)?\s?(\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?)/i.exec(s); return m ? Number(m[1]!.replace(/,/g, '')) : null; };
/** "12,400 Swiss francs, 3,150 British pounds and 880,000 yen, each into euros": several sums and one target. */
export function manyOf(s: string): Pair[] | null {
  s = s.replace(/\b(swiss|british|japanese|canadian|australian|swedish|norwegian|danish|mexican|indian|hong kong)(?= (?:francs?|pounds?|yen|dollars?|kron[aoe]r?|pesos?|rupees?)\b)/g, (m) => m[0]!.toUpperCase() + m.slice(1));
  const to = [...new Set([...s.matchAll(/\b(?:into|to|in)\s+((?:US |British |Swiss |Japanese )?[A-Za-z]{3,8})\b/g)].map((m) => pairOf(`Convert 1 ${/^(?:CHF|Swiss)/i.test(m[1]!) ? 'JPY' : 'CHF'} to ${m[1]}`)?.to_currency).filter(Boolean))] as string[]; if (to.length !== 1) return null;
  const l = [...s.matchAll(/(?:[$€£¥]\s?)?(?<![\d.,])\d{1,3}(?:,\d{3})+(?:\.\d+)?(?:\s+(?:thousand|million|billion))?(?:\s+(?:[A-Z]{3}\b|(?:\p{Lu}\p{L}+\s+)?\p{L}+))?|(?:[$€£¥]\s?)?(?<![\d.,])\d+(?:\.\d+)?(?:\s+(?:thousand|million|billion))?(?:\s+(?:[A-Z]{3}\b|(?:\p{Lu}\p{L}+\s+)?\p{L}+))?/gu)].map((m) => pairOf(`Convert ${m[0]} to NOK`) ?? pairOf(`Convert ${m[0]} to SEK`)).filter((p): p is Pair => !!p && /^(?:NOK|SEK)$/.test(p.to_currency));
  // The one sum in the target money is a limit and no invoice, when the words say so.
  const own = l.filter((p) => p.from_currency === to[0]); if (own.length && !(own.length === 1 && capOf(s) === Number(own[0]!.amount))) return null; const give = l.filter((p) => !own.includes(p));
  return give.length > 1 && give.length < 9 ? give.map((p) => ({ ...p, to_currency: to[0]! })) : null;
}
type Pair = { from_currency: string; to_currency: string; amount: string };
const KNOWN = new Set([...CODES.map((c) => c.toLowerCase()), ...Object.values(NAMES).flat()]);
const ASK = `${COMMON} convert converted conversion exchange rate currency code worth value price cost amount equals have`;
/** Zeros to add. A shift of the point is exact, a multiplication is not. */
const TIMES: Record<string, number> = { hundred: 2, thousand: 3, k: 3, million: 6, m: 6, billion: 9, bn: 9 };

/** What one field says. A side is null when the field does not name it. */
type Said = { from: string | null; to: string | null; amount: number | null };
/**
 * Reads a field from left to right. Each piece must be a currency, a number or an ordinary word.
 * The order is then written in letters: N a number, A and B the first and second currency, > "in" or "to", < "from", H "how much", I "is".
 * Only the orders below are answered.
 */
export function said(field: 'from_currency' | 'to_currency' | 'amount', text: string): Said {
  const bad = (why: string) => new InputError(`"${field}" ${why}. Send ${field === 'amount' ? 'a number such as 1234.56' : 'one code such as USD, EUR or JPY'}.`);
  if (/[-\u2010-\u2015\u2212(]\s*[$€£₩₹₪฿]?\s*\d|(?<!\d)[.,]\d|\([^)]*\d/.test(text)) throw bad('has a sign, a range or brackets at a number');
  const codes: string[] = [], numbers: number[] = [];
  let order = '', at = 0, dash = false;
  // "1.250,75" has only one reading.
  text = text.replace(/(?<![\d.,])\d{1,3}(?:\.\d{3})+,\d{1,2}(?![\d.,]*\d)/g, (x) => x.replace(/\./g, '').replace(',', '.'));
  // So has "1 000,50".
  text = text.replace(/(?<![\d.,]\s?)\d{1,3}(?:[ \u00a0\u202f]\d{3})+,\d{1,2}(?![\d.,]*\d)/g, (x) => x.replace(/\s/g, '').replace(',', '.'));
  const read = (r: RegExp) => { r.lastIndex = at; const m = r.exec(text); if (m) at = r.lastIndex; return m; };
  while (at < text.length) {
    let m: RegExpExecArray | null;
    const sign = SIGNS.find((x) => read(x.r));
    if (sign) { if (!codes.includes(sign.code)) codes.push(sign.code); order += 'ABC'[codes.indexOf(sign.code)] ?? 'C'; }
    else if ((m = read(/(?:(\d[\d.,]*(?:e\+?\d+)?)|one(?![a-z]))(?:\s*(hundred|thousand|million|billion|bn)(?![a-z])|(k|m)(?![a-z]))?/iy))) {
      const n = (m[1] ?? '1').replace(/[.,]+$/, '');
      if (!/^(\d{1,3}(,\d{3})+|\d+)(\.\d+)?(e\+?\d+)?$/i.test(n)) throw bad('has a number that can be read in two ways');
      // A JSON number keeps 15 digits. A longer amount would come back changed.
      if (n.replace(/e.*$/i, '').replace(/[.,]/g, '').replace(/^0+|0+$/g, '').length > 15) throw bad('has more than 15 digits');
      const [digits, e = '0'] = n.replaceAll(',', '').toLowerCase().split('e');
      numbers.push(Number(`${digits}e${Number(e) + (TIMES[(m[2] ?? m[3] ?? '').toLowerCase()] ?? 0)}`));
      order += 'N';
    } else if (read(/how (many|much)(?![a-z])/iy)) order += 'H';
    else if (read(/(in|to|into)(?![a-z])|->|→|\//iy)) order += '>';
    else if (read(/from(?![a-z])/iy)) order += '<';
    else if (read(/(is|are)(?![a-z])/iy)) order += 'I';
    else if ((m = read(/[a-z]+|[^a-z\d]/iy)) && only(m[0], ASK)) dash ||= m[0] === '-';
    else throw bad('holds something that this service does not understand');
  }
  // "-USD 100" is a negative amount. "USD - US dollar" is only a name.
  if (dash && numbers.length) throw bad('has a sign, a range or brackets at a number');
  // "US dollars (USD)" and "$100 USD" name one currency twice.
  order = order.replace(/([AB])\1+/g, '$1').replace(/([AB])N\1/g, 'N$1');
  const [a = null, b = null] = codes, amount = numbers[0] ?? null;
  if (/^(H?I)?<?(NA|AN|A)>B$|^H<?(NA|AN)>B$|^(NA|AN)(I?HI?>?|H?I>)B$/.test(order)) return { from: a, to: b, amount };
  if (/^HA(>(NB|BN)|I?(NB|BN|B))$/.test(order)) return { from: b, to: a, amount };
  if (field === 'amount' ? /^I?(N|NA|AN)$/.test(order) : field === 'from_currency' ? /^I?<?(NA|AN|A)$/.test(order) : /^I?>?A$/.test(order)) return field === 'to_currency' ? { from: null, to: a, amount } : { from: a, to: null, amount };
  throw bad(codes.length ? 'does not say one clear thing' : 'does not name one known currency. "Krone", "peso", "franc" and "rupee" alone mean several');
}
/** The one value that all fields agree on. */
const agreed = <T>(what: string, l: (T | null)[]) => { const v = [...new Set(l.filter((x) => x !== null))]; if (v.length > 1) throw new InputError(`The fields name more than one ${what}. Send one code in each currency field and one number in "amount".`); return v[0] ?? null; };

export type Ecb = { day: string; /** Units for one euro. */ rates: Record<string, number> };
export function readEcb(xml: string): Ecb {
  const day = xml.match(/time=['"](\d{4}-\d\d-\d\d)['"]/)?.[1];
  const rates = Object.fromEntries([...xml.matchAll(/currency=['"]([A-Z]{3})['"] rate=['"](\d+(?:\.\d+)?)['"]/g)].map((m) => [m[1]!, Number(m[2])]).filter(([, n]) => (n as number) > 0)) as Record<string, number>;
  if (!day || !rates.USD || Object.keys(rates).length < 20) throw new UpstreamError('the ECB file is not complete');
  return { day, rates: { ...rates, EUR: 1 } };
}
const ecb = (open: Open) => () => cached(open, 'ecb', 600, async () => {
  const res = await fetch('https://www.ecb.europa.eu/stats/eurofxref/eurofxref-daily.xml', { headers: { 'user-agent': 'false-green/0.1' }, signal: AbortSignal.timeout(6000) });
  if (!res.ok) { await res.body?.cancel(); throw new UpstreamError(`the ECB answered ${res.status}`); }
  return readEcb(await res.text());
});
export type Sources = { feed: ReadFeed; ecb: () => Promise<Ecb> };
export const sources = (open: Open = new Map()): Sources => ({ feed: readFeed(open), ecb: ecb(open) });

/** 15 digits hide the noise of binary fractions. From 1e15 on, that would change whole units, so the number stays as it is. */
const tidy = (n: number) => (n >= 1e15 ? n : Number(n.toPrecision(15)));
const show = (n: number, code: string) => `${n.toLocaleString('en-US', n === 0 || n >= 1 ? { maximumFractionDigits: 2 } : { maximumSignificantDigits: 4 })} ${code}`;
/** Percent between the two sources that is more than a normal day moves a large currency. */
const APART = 1.5;
/** Days after which the last ECB rate is too old. Easter, the longest break, takes 5. */
const OLD = 7;

export async function fx(q: { from_currency: string; to_currency: string; amount: string }, src: Sources = sources(), now = Date.now()): Promise<Answer> {
  if (!q.from_currency || !q.to_currency) throw new InputError('Give "from_currency" and "to_currency", for example USD and EUR.');
  if ([q.from_currency, q.to_currency, q.amount].some((t) => t.length > 300)) throw new InputError('A field is too long.');
  const as_of = new Date(now).toISOString();
  const none = { from_currency: null, to_currency: null, amount: null, converted_amount: null, rate: null, rate_at: null, feed_amount: null, ecb_amount: null, ecb_date: null, difference_percent: null, source: 'none', as_of };
  if ([q.from_currency, q.to_currency].some((t) => /^[a-z]{3}$/i.test(t) && !KNOWN.has(t.toLowerCase()))) return { ...none, status: 'not_covered', answer: `No rate: one of the codes is not a currency that this service reads, so none is guessed. It covers ${CODES.join(', ')}.` };
  const all = [said('from_currency', q.from_currency), said('to_currency', q.to_currency), ...(q.amount ? [said('amount', q.amount)] : [])];
  const from = agreed('currency to convert from', all.map((x) => x.from))!, to = agreed('currency to convert to', all.map((x) => x.to))!, amount = agreed('amount', all.map((x) => x.amount)) ?? 1;
  if (!Number.isFinite(amount) || amount > 1e15) throw new InputError('"amount" must be between 0 and 1,000,000,000,000,000.');
  const base = { ...none, from_currency: from, to_currency: to, amount };
  if (from === to) return { ...base, status: 'same_currency', converted_amount: amount, rate: 1, answer: `Both sides are ${from}, so the amount stays ${show(amount, from)}. No rate was read.` };

  const sides = [from, to].filter((c) => c !== 'USD'), fed = sides.every((c) => FIAT[c]);
  const [rounds, e] = await Promise.all([fed ? Promise.all(sides.map((c) => src.feed(FIAT[c]!))).catch(() => null) : null, src.ecb().catch(() => null)]);
  const fresh = rounds && sides.every((c, i) => !late(FIAT[c]!, rounds[i]!, now)) ? rounds : null;
  const usd = (c: string) => (c === 'USD' ? 1 : fresh![sides.indexOf(c)]!.value);
  const days = e ? Math.floor((now - Date.parse(`${e.day}T00:00:00Z`)) / 86_400_000) : 0, good = e && days >= 0 && days <= OLD && e.rates[from] && e.rates[to] ? e : null;
  const ecbRate = good ? good.rates[to]! / good.rates[from]! : null, feedRate = fresh ? usd(from) / usd(to) : null;
  if (ecbRate === null && feedRate === null) {
    if (!e && !rounds) throw new UpstreamError('no source for the rate answered');
    return { ...base, status: 'stale', ecb_date: e?.day ?? null, answer: `No current rate from ${from} to ${to}: the sources that answered are too old to rely on, so no amount is given.` };
  }
  const rate = feedRate ?? ecbRate!, gap = feedRate !== null && ecbRate !== null ? Math.abs(feedRate / ecbRate - 1) * 100 : null, apart = gap !== null && gap > APART;
  const at = fresh ? Math.min(...fresh.map((r) => r.at)) : null, day = new Date(now).getUTCDay(), hour = new Date(now).getUTCHours();
  const shut = day === 6 || (day === 5 && hour >= 22) || (day === 0 && hour < 21);
  const closed = shut ? ' Currency markets are closed for the weekend.' : '';
  const daily = good ? `the ECB reference rate of ${good.day}${days > 1 ? `, ${days} days old because none is set on weekends and holidays` : ''}` : '';
  const live = feedRate === null ? null : tidy(amount * feedRate), second = ecbRate === null ? null : tidy(amount * ecbRate), main = apart ? null : live ?? second;
  const written = fresh ? `${sides.length > 1 ? 'the older of the two prices' : 'the price'} was written ${ago(Math.max(0, now / 1000 - at!))} ago, at ${minute(at!)}. A feed is written again when its rate moves enough (${sides.map((c) => `${c} ${FIAT[c]!.move}%`).join(', ')}), so a smaller move since then is not seen.${closed}` : '';
  const six = (n: number) => String(Number(n.toPrecision(6)));
  const answer = apart
    ? `No single amount: the two sources differ by ${gap!.toFixed(1)}%. For ${show(amount, from)}, the Chainlink feeds give ${show(live!, to)}; ${written} In contrast, ${daily} gives ${show(second!, to)}. Check a third source before you use either.`
    : `${show(amount, from)} is ${show(main!, to)} at the middle rate. The rate is 1 ${from} = ${six(rate)} ${to}. ${fresh
      ? `It comes from Chainlink feeds${sides.map((c, i) => `${i ? ' and' : ':'} 1 ${c} = ${six(fresh[i]!.value)} USD, written at ${minute(fresh[i]!.at)}`).join('')}; ${written} ${good ? `For comparison, ${daily} gives 1 ${from} = ${six(ecbRate!)} ${to}, so ${show(second!, to)}. The two sources differ by ${gap!.toFixed(2)}%, which is inside the ${APART}% up to which we give one figure.` : 'The ECB rate could not be used to compare, so this rests on one source.'}`
      : `It comes from ${daily}, which is set once per working day, around 16:00 CET. The ECB gives it for information only, not for transactions.${from === 'EUR' || to === 'EUR' ? '' : ` It is built from two quotes: 1 EUR = ${six(good!.rates[from]!)} ${from} and 1 EUR = ${six(good!.rates[to]!)} ${to}.`}${fed ? ' The live feed was late or did not answer, so there is no second source to compare.' : ` We read no Chainlink feed for ${sides.filter((c) => !FIAT[c]).join(' or ')}, so there is no second source to compare.`}`} A bank or a card usually gives you less than this.`;
  return { ...base, status: apart ? 'sources_differ' : fresh ? 'ok' : 'daily_rate', ecb_rate: ecbRate === null ? null : tidy(ecbRate), feed_readings: fresh ? sides.map((c, i) => ({ pair: `${c}/USD`, usd_per_unit: fresh[i]!.value, written_at: new Date(fresh[i]!.at * 1000).toISOString() })) : [], converted_amount: main, rate: apart ? null : tidy(rate), rate_at: at === null ? good!.day : new Date(at * 1000).toISOString(), feed_amount: live, ecb_amount: second, ecb_date: good?.day ?? null, difference_percent: gap === null ? null : Number(gap.toFixed(3)),
    source: [fresh && `Chainlink feeds ${sides.map((c) => `${c}/USD on ${FIAT[c]!.chain}`).join(' and ')}`, good && 'European Central Bank euro reference rates (free of charge at www.ecb.europa.eu)'].filter(Boolean).join('; '), as_of, answer };
}
