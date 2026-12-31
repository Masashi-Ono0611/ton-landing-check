import { InputError, clean, type Answer } from './errors.ts';
import { fx, SIGNS, sources, type Sources } from './fx.ts';

/* "My bank gave me 9.10 kronor for a dollar": how far is that from the middle rate, and what does it cost? */
/** The currencies of a text, in order. A code stands alone: "SEK" and not a part of a word. */
function codesIn(text: string): string[] {
  const out: string[] = [];
  for (let at = 0; at < text.length;) {
    const alone = at === 0 || !/[a-z]/i.test(text[at - 1]!) || !/[a-z]/i.test(text[at]!), s = alone ? SIGNS.find(({ r }) => { r.lastIndex = at; return r.test(text); }) : undefined;
    if (!s) { at += 1; continue; }
    at = Math.max(at + 1, s.r.lastIndex); if (!out.includes(s.code)) out.push(s.code);
  }
  return out;
}
const NUM = String.raw`(\d[\d,]*(?:\.\d+)?)`, value = (s: string) => Number(s.replaceAll(',', ''));
/** A rate that somebody offers, in units of the currency for one dollar. "sure" is false when the text does not say which way round it is. */
export function offered(text: string, code: string): { rate: number; sure: boolean } | null {
  // "1,000" is a thousand, and "0,85" is 0.85 in much of Europe. The second one is not read.
  const t = text.replace(/(?<!\b(?:for|per|to|a)\s)\bone\s+(?=[A-Za-z]+\b)/gi, (w, i: number, all: string) => (codesIn(all.slice(i + w.length).split(/\s/)[0]!.replace(/[^A-Za-z]/g, '')).length ? '1 ' : w)).replace(/\b20\d\d-\d\d-\d\d\b|\b\d+(?:\.\d+)?\s*%/g, ' '); if (/\d,\d{1,2}(?!\d)|\d,\d{4}/.test(t)) return null;
  const parts = [...t.matchAll(new RegExp(NUM, 'g'))].map((m) => { const at = m.index!, end = at + m[0].length, tail = t.slice(end, end + 45).match(/^[^\d.,;?]*/)?.[0] ?? '', near = codesIn(tail.slice(0, 18).split(/\b(?:per|for|to|a|is|in|and)\b/i)[0]!)[0] ?? codesIn(t.slice(Math.max(0, at - 5), at).match(/[^\d\s]*\s?$/)?.[0] ?? '')[0] ?? null; return { n: value(m[1]!), code: near, per: codesIn(/\b(?:per|for(?: (?:one|a|each))?|a|to (?:one|the|a))\s+(.*)$/i.exec(tail)?.[1] ?? '')[0] ?? null }; }).filter((x) => x.n > 0 && !(x.code === null && x.n >= 2000 && x.n < 2100));
  // "1 USD = 0.90 EUR": an equation is the rate, whatever sums stand beside it.
  const even = [...t.matchAll(new RegExp(String.raw`${NUM}\s*([A-Za-z€£$¥]+)\s*(?:=|equals)\s*${NUM}\s*([A-Za-z€£$¥]+)`, 'gi'))].map((m) => ({ a: value(m[1]!), x: codesIn(m[2]!)[0], b: value(m[3]!), y: codesIn(m[4]!)[0] })).filter((e) => e.a > 0 && e.b > 0 && (e.x === 'USD' && e.y === code || e.x === code && e.y === 'USD'));
  if (even.length === 1) return { rate: even[0]!.x === 'USD' ? even[0]!.b / even[0]!.a : even[0]!.a / even[0]!.b, sure: true };
  // "1.09 dollars for one euro" is a rate, whatever sum the question speaks of beside it.
  const each = parts.filter((x) => x.code && x.per && x.per !== x.code && (x.code === code || x.code === 'USD')); if (each.length === 1 && parts.length > 1 && !/\bhow (?:much|many) (?:is|are|do|does|would|will)\b|\bconvert\b/i.test(t)) return { rate: each[0]!.code === code ? each[0]!.n : 1 / each[0]!.n, sure: true };
  const own = parts.filter((x) => x.code === code), usd = parts.filter((x) => x.code === 'USD');
  if (own.length === 1 && usd.length === 1) return { rate: own[0]!.n / usd[0]!.n, sure: true };
  // "0.70 USD per CAD", "9.10 SEK a dollar".
  const one = parts.length === 1 ? parts[0]! : null, asks = /\bhow (?:much|many)\b|\bconvert\b/i.test(t); if (one?.code && one.per && one.per !== one.code && !asks) return { rate: one.code === code ? one.n : 1 / one.n, sure: true };
  const cue = new RegExp(String.raw`\b(?:quot\w*|offer\w*|charg\w*|gave|gives?|got|paid|pay|rate (?:of|is|was)|at)\b[^\d?]{0,40}?${NUM}`, 'i').exec(t), rest = parts.filter((x) => x.n !== 1);
  return cue && !asks && rest.length === 1 && value(cue[1]!) === rest[0]!.n ? { rate: rest[0]!.n, sure: false } : null;
}
const digits = (n: number) => String(Number(n.toPrecision(6)));

export async function quote(q: { question: string; currency?: string; quoted_rate?: string }, src: Sources = sources(), now = Date.now()): Promise<Answer> {
  const text = clean(q.question, 1500), said = clean(q.currency ?? '', 300), codes = codesIn(said).filter((c) => c !== 'USD'), all = codes.length === 1 ? codes : codesIn(text).filter((c) => c !== 'USD');
  if (!text && !said) throw new InputError('Give "question": the rate that you were offered, for example "My bank gave me 9.10 SEK for 1 USD".');
  const none = { currency: null, rate: null, usd_per_unit: null, rate_at: null, ecb_rate: null, ecb_date: null, quoted_rate: null, difference_percent: null, cost_per_1000: null };
  if (all.length !== 1) return { ...none, status: 'not_checked', source: 'none', as_of: new Date(now).toISOString(), answer: all.length ? `Not checked: the question names ${all.join(', ')}. This check compares one currency with the US dollar, so ask for each one alone.` : 'Not checked: the question names no currency beside the US dollar. Name one, for example EUR, CAD or SEK.' };
  const code = all[0]!, m = await fx({ from_currency: 'USD', to_currency: code, amount: '1' }, src, now), base = { ...none, currency: code, ecb_date: m.ecb_date, source: m.source, as_of: m.as_of };
  if (typeof m.rate !== 'number') return { ...base, status: m.status, answer: m.answer };
  const live = m.rate;
  // A question can bring a middle rate of its own, for a day that is over. Then the sum is made with that one.
  const cur = String.raw`[A-Za-z€£$¥]+`, word_ = new RegExp(String.raw`\b(?:mid[- ]?market|middle|interbank|mid)(?:(?!\b(?:banks?|offer\w*|gave|gives?|pay|paid|got|get|charg\w*|quot\w*|cards?|they)\b)[^\d?.;,]){0,30}(${NUM}(?:\s*${cur}\s*(?:=|equals)\s*${NUM}\s*${cur}|\s*${cur}\s+(?:per|for|to|a)\s+(?:1\s*|one\s+|a\s+)?${cur})?)`, 'i').exec(text), far = (x: number) => Math.abs(Math.log(x / live)), plain = word_ ? value(word_[2]!) : 0, way = word_ ? offered(word_[1]!, code) : null, told = way?.sure ? way.rate : plain > 0 ? (far(plain) <= far(1 / plain) ? plain : 1 / plain) : 0, stated = told > 0 && far(told) < (way?.sure ? 1.1 : 0.4) ? told : null, mid = stated ?? live;
  const own = Number(clean(q.quoted_rate ?? '', 40).replaceAll(',', '')), said_ = offered(stated ? text.replace(word_![0], ' ') : text, code) ?? (own > 0 ? { rate: own, sure: false } : null), bid = said_?.rate ?? null;
  // Without a direction, 9.10 can be kronor for a dollar and 0.11 dollars for a krona. The nearer one is meant.
  const near = (x: number) => Math.abs(Math.log(x / mid)), given = !said_ || !bid ? null : said_.sure ? (near(bid) < 3 ? bid : null) : Math.min(near(bid), near(1 / bid)) < 0.4 ? (near(bid) <= near(1 / bid) ? bid : 1 / bid) : null, off = given ? (given / mid - 1) * 100 : null, size = off === null ? 0 : Math.abs(off);
  const chain = typeof m.feed_amount === 'number', ecb = typeof m.ecb_amount === 'number' ? m.ecb_amount : null, when = String(m.rate_at);
  const now_ = `${['EUR', 'GBP', 'AUD', 'NZD'].includes(code) ? `1 ${code} is ${digits(1 / live)} USD at the middle rate (1 USD is ${digits(live)} ${code})` : `1 USD is ${digits(live)} ${code} at the middle rate (1 ${code} is ${digits(1 / live)} USD)`}, by ${chain ? `the Chainlink feed on the chain, written at ${when.slice(0, 16).replace('T', ' ')} UTC` : `the ECB reference rate of ${when}`}.${chain && ecb ? ` The ECB reference rate of ${m.ecb_date} gives ${['EUR', 'GBP', 'AUD', 'NZD'].includes(code) ? `${digits(1 / ecb)} USD for 1 ${code}` : digits(ecb)}.` : ''}`;
  // The euro, the pound and the two dollars of the south are named first in the market: dollars for one euro.
  const first = ['EUR', 'GBP', 'AUD', 'NZD'].includes(code), over = given ? (mid / given - 1) * 100 : 0, wide = Math.abs(over);
  const word = size < 0.3 ? 'That is the middle rate, or very near it' : size < 1.5 ? 'That is a small distance, usual for a good card or a transfer service' : size < 4 ? 'That is a common margin of a bank' : 'That is far off: a high margin, an old rate, or an error';
  const lead = given && first ? `The offered rate of ${digits(1 / given)} USD for 1 ${code} is ${size < 0.05 ? 'equal to the middle rate' : `${wide.toFixed(1)}% ${over < 0 ? 'under' : 'over'} the middle rate`}. ${word}. ${size < 0.05 ? '' : `On 1,000 ${code} the distance is about ${Math.round((1000 * wide) / 100 / mid)} USD. ${over < 0 ? `You lose that when you sell ${code}, and gain it when you buy ${code}` : `You lose that when you buy ${code}, and gain it when you sell ${code}`}. `}` : given ? `The offered rate of ${digits(given)} ${code} for 1 USD is ${size < 0.05 ? 'equal to the middle rate' : `${size.toFixed(1)}% ${off! < 0 ? 'under' : 'over'} the middle rate`}. ${word}. ${size < 0.05 ? '' : `It ${off! < 0 ? `costs you about ${Math.round(size * 10)} USD on each 1,000 USD that you sell, and is good for you if you buy dollars` : `is good for you if you sell dollars, and costs you about ${Math.round(size * 10)} USD on each 1,000 USD that you buy`}. `}` : bid ? `The number ${digits(bid)} in the question fits neither ${code} for 1 USD nor USD for 1 ${code}, so we did not compare it. ` : '';
  // "I exchange 1,000 USD": then the loss of that sum is the answer.
  const sum = given && !/\d,\d{1,2}(?!\d)/.test(text) ? new RegExp(String.raw`(?:\b(?:exchang|convert|chang|sell|swap|send)\w*\s+(?:about\s+)?|=\s*[\d.]+\s*[A-Za-z€£$¥]+\s+(?:for|on)\s+(?:about\s+)?)([€£$¥]?)\s*${NUM}\s*(k\b)?\s*([A-Za-z€£$¥]*)`, 'i').exec(text) : null, unit = sum ? codesIn(`${sum[1]} ${sum[4]}`)[0] : undefined, paid = sum ? value(sum[2]!) * (sum[3] ? 1000 : 1) : 0;
  const gets = given && paid > 0 && (unit === 'USD' || unit === code) ? { got: unit === 'USD' ? paid * given : paid / given, fair: unit === 'USD' ? paid * mid : paid / mid, to: unit === 'USD' ? code : 'USD' } : null, two2 = (n: number) => n.toLocaleString('en-US', { maximumFractionDigits: 2 });
  // "1 USD = 0.91 EUR for 2,000 USD" is a sum to change. "Charged me 108.40 USD for 100 EUR" is a price that was paid.
  const bought = !gets && given ? new RegExp(String.raw`([€£$¥]?)\s*${NUM}\s*([A-Za-z€£$¥]*)\s+for\s+([€£$¥]?)\s*${NUM}\s*([A-Za-z€£$¥]*)`, 'i').exec(text) : null, payIn = bought ? codesIn(`${bought[1]} ${bought[3]}`)[0] : undefined, buyIn = bought ? codesIn(`${bought[4]} ${bought[6]}`)[0] : undefined, cost = bought ? value(bought[2]!) : 0, goal = bought ? value(bought[5]!) : 0;
  const fairCost = payIn === 'USD' && buyIn === code ? goal / mid : payIn === code && buyIn === 'USD' ? goal * mid : 0, close = fairCost > 0 && cost > 0 && Math.abs(Math.log(cost / fairCost)) < 0.4 && !/\d,\d{1,2}(?!\d)/.test(text) && !/=/.test(text);
  const paidFor = close ? `You pay ${two2(cost)} ${payIn} for ${two2(goal)} ${buyIn}, and the middle rate asks ${two2(fairCost)} ${payIn}: ${Math.abs(cost - fairCost) < 0.005 ? 'no difference' : `${two2(Math.abs(cost - fairCost))} ${payIn} ${cost > fairCost ? 'more' : 'less'}`}. ` : '';
  const direct = gets ? `For ${two2(paid)} ${unit} you get ${two2(gets.got)} ${gets.to}, and the middle rate gives ${two2(gets.fair)} ${gets.to}: ${Math.abs(gets.got - gets.fair) < 0.005 ? 'no loss' : `${two2(Math.abs(gets.got - gets.fair))} ${gets.to} ${gets.got < gets.fair ? 'less' : 'more'}`}. ` : paidFor;
  return { ...base, status: given ? (size < 1.5 ? 'fair' : size < 4 ? 'margin' : 'far_off') : 'rate_only', rate: Number(live.toPrecision(8)), usd_per_unit: Number((1 / live).toPrecision(8)), rate_at: m.rate_at, ecb_rate: ecb, quoted_rate: given === null ? null : Number(given.toPrecision(8)), difference_percent: off === null ? null : Number(off.toFixed(2)), cost_per_1000: given ? Number((size * 10).toFixed(2)) : null, answer: `${direct}${lead}${stated && given ? `We used the middle rate of your question, ${digits(told)}. Now: ` : ''}${now_}${given ? '' : ' A bank or a card usually gives you less: put the offered rate in the question, and we say how far off it is.'}` };
}
