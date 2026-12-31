import { clean, type Answer } from './errors.ts';
import { scaleOf } from './credit.ts';
import { countryOf } from './place.ts';
import { coinsOf, type Half } from './pairs.ts';
import { lengthOf } from './uptime.ts';

/*
 * A question can hold a false statement: "why is the policy none?", "is 900 a good score?". The right figure alone leaves the reader
 * to find the fault, so the answer begins with it.
 */
/** "It does not use X": a yes or a no to that can be read both ways, so the answer states the fact alone. */
const DENIED = /\bnot\b|\bnever\b|n['’]t\b/i;
const says = (a: Answer, right: boolean, text: string): Answer => ({ ...a, premise_is_right: right, answer: `${text} ${a.answer}` });
const WORD: Record<string, number> = { a: 1, an: 1, half: 0.5, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, twelve: 12, fifteen: 15, twenty: 20, thirty: 30, forty: 40, sixty: 60, ninety: 90 };
const num = (t: string) => WORD[t.toLowerCase()] ?? Number(t.replace(/,/g, ''));
const N = String.raw`(\d[\d,]*(?:\.\d+)?|${Object.keys(WORD).join('|')})`;

/** "Our SLA of 99.9% allows two hours of downtime in a 30-day month, right?" */
export function allowance(question: string, now = Date.now()): Answer | null {
  const s = clean(question, 400), pct = [...s.matchAll(/(\d{2,3}(?:\.\d+)?)\s?(?:%|percent)/g)], m = new RegExp(String.raw`\b(?:allows?|permits?|tolerates?|leaves?|means)\s+(?:us\s+|for\s+)?(?:up to\s+|only\s+|about\s+|at most\s+)?${N}\s+(seconds?|minutes?|hours?|days?)\s+(?:of\s+)?(?:downtime|outages?|unavailability)`, 'i').exec(s);
  if (pct.length !== 1 || !m || !/^\s*(?:does|do|is|can)\b|\b(?:right|correct|true)\b[^.]*\?\s*$|n't it\s*\?\s*$/i.test(s)) return null;
  const target = Number(pct[0]![1]); if (!(target > 50 && target < 100)) return null;
  const w = lengthOf(s.replace(m[0], ' ')), said = num(m[1]!) * ({ s: 1 / 60, m: 1, h: 60, d: 1440 } as Record<string, number>)[m[2]![0]!.toLowerCase()]!, may = Number(((w.minutes * (100 - target)) / 100).toPrecision(10)), same = said <= may * 1.002 && said >= may * 0.97, // more than the allowance is never a yes
    show = (x: number) => `${Number(x.toFixed(2)).toLocaleString('en-US')} minutes`;
  return { status: 'computed', allowed_minutes: may, stated_minutes: said, premise_is_right: same, sla_target_pct: target, period: w.label, source: 'arithmetic on the numbers in the question', as_of: new Date(now).toISOString(), answer: `${DENIED.test(s.slice(0, m.index)) ? '' : same ? 'Yes: ' : 'No: '}${target}% allows ${show(may)} of downtime in ${w.label}${same ? '' : `, and not ${show(said)}`}. ${same || said < may ? '' : `With ${show(said)} of downtime the uptime is ${Number((100 * (1 - said / w.minutes)).toFixed(3))}%. `}We only did the arithmetic: read in the contract which outages count.` };
}

/** "Why does microsoft.com publish a DMARC policy of none?" */
export function dmarcSaid(question: string, a: Answer): Answer {
  const m = /\b(?:DMARC\b[^.?]{0,24}\bpolicy|p)\s*(?:of|is|=|set to|at)\s*["']?(none|quarantine|reject)\b/i.exec(question), said = m?.[1]!.toLowerCase(), have = a.dmarc_policy; if (!said || typeof have !== 'string' || said === have || /\b(?:or|than|instead|should|change|move|from|to)\b/i.test(question.slice(m!.index + m![0].length)) || !/^\s*(?:why|does|do|is|has|since|because)\b/i.test(question)) return a;
  return says(a, false, `${DENIED.test(question.slice(0, m!.index)) ? 'T' : 'No: t'}he DMARC policy of ${String(a.domain)} is "${have}", and not "${said}".`);
}

const PEOPLE: Record<string, string> = { german: 'DE', french: 'FR', british: 'GB', english: 'GB', uk: 'GB', spanish: 'ES', italian: 'IT', dutch: 'NL', belgian: 'BE', swiss: 'CH', austrian: 'AT', irish: 'IE', portuguese: 'PT', polish: 'PL', swedish: 'SE', norwegian: 'NO', danish: 'DK', finnish: 'FI', greek: 'GR', turkish: 'TR', czech: 'CZ', hungarian: 'HU', romanian: 'RO' };
/** "The IBAN GB82... is a German account, right?" */
export function ibanSaid(question: string, a: Answer): Answer {
  const have = a.issuing_country, m = new RegExp(String.raw`\b(?:an?|the)\s+(${Object.keys(PEOPLE).join('|')})\s+(?:bank\s+)?(?:account|IBAN|bank)\b`, 'i').exec(question), from = /\b(?:account|bank|IBAN)\s+(?:in|from|of)\s+(?:the\s+)?(\p{Lu}\p{L}+(?:\s\p{Lu}\p{L}+)?)/u.exec(question)?.[1]; if (a.type !== 'IBAN' || typeof have !== 'string' || /\b(?:transfer|send|sent|pay|paid|wire|move|convert)\w*\b/i.test(question)) return a;
  const said = m ? PEOPLE[m[1]!.toLowerCase()]! : from ? countryOf(from) : null, name = (c: string) => { try { return new Intl.DisplayNames(['en'], { type: 'region' }).of(c) ?? c; } catch { return c; } }; if (!said || said.length !== 2) return a;
  const plain = DENIED.test(question.replace(/\b(?:is|does)n['’]t (?:it|they)\s*\?\s*$/i, '')); if (plain) return says(a, said !== have, `"${have}" at the start stands for ${name(have)}.`);
  return said === have ? says(a, true, `Yes: "${have}" at the start stands for ${name(have)}.`) : says(a, false, `No: "${have}" at the start stands for ${name(have)}, and not for ${name(said)}.`);
}

/** "Since one euro is worth about two US dollars, how many dollars are 100 euros?" */
export function rateSaid(question: string, a: Answer): Answer {
  const rate = a.rate, C: Record<string, string> = { euro: 'EUR', dollar: 'USD', pound: 'GBP', yen: 'JPY', franc: 'CHF', eur: 'EUR', usd: 'USD', gbp: 'GBP', jpy: 'JPY', chf: 'CHF' }, W = String.raw`(?:US\s+|British\s+|Swiss\s+|Japanese\s+)?(euro|dollar|pound|yen|franc|eur|usd|gbp|jpy|chf)s?`;
  const m = new RegExp(String.raw`\b(?:one|1|an?|the)\s+${W}\s+(?:is|was|were|equals?|buys?|costs?)\s+(?:worth\s+)?(?:about\s+|around\s+|roughly\s+|only\s+|exactly\s+)?${N}\s+${W}\b`, 'i').exec(question); if (!m || typeof rate !== 'number' || !(rate > 0)) return a;
  const [x, v, y] = [C[m[1]!.toLowerCase()]!, num(m[2]!), C[m[3]!.toLowerCase()]!], real = a.from_currency === x && a.to_currency === y ? rate : a.from_currency === y && a.to_currency === x ? 1 / rate : null; if (!real || !(v > 0)) return a;
  const near = Math.abs(v - real) <= real * 0.05, show = Number(real.toPrecision(4));
  // "If one euro were two dollars" gives a rate to count with, and states no fact.
  if (/\b(?:if|suppose|supposing|assum\w+|imagine|were|let|say)\b/i.test(question)) { const n = typeof a.amount === 'number' ? Number((a.from_currency === x ? a.amount * v : a.amount / v).toPrecision(10)) : null; return n === null || near ? a : { ...a, by_the_rate_in_the_question: n, answer: `By the rate in the question (1 ${x} = ${v} ${y}), ${Number(a.amount).toLocaleString('en-US')} ${String(a.from_currency)} is ${n.toLocaleString('en-US', { maximumFractionDigits: 4 })} ${String(a.to_currency)}. The real rate now is 1 ${x} = ${show} ${y}: ${a.answer}` }; }
  return near ? a : says(a, false, `The rate in the question is wrong: 1 ${x} is ${show} ${y} now, and not ${v}.`);
}

/** "Is 900 a good FICO Score 8?" */
export function scoreOver(question: string, a: Answer): Answer {
  const m = /\bis\s+(?:a\s+)?(\d{3,4})\s+(?:an?\s+)?(?:(?:good|great|bad|excellent|high|perfect|fair|poor|possible|valid|real)\s+)?(?:credit\s+|fico\s+|vantage\s?)?score\b/i.exec(question), z = scaleOf(question); if (!m || /^No\b/.test(a.answer)) return a;
  const v = Number(m[1]); return v > z.high || v < z.low ? says({ ...a, possible: false }, false, `No: ${v} is not a possible ${z.name}, which goes from ${z.low} to ${z.high}.`) : a;
}

/** "How much bitcoin is one ether worth?", "the price of 2 BTC in ETH": one coin counted in another. */
export function ratio(question: string): { amount: number; from: Half; to: Half } | null {
  const l = coinsOf(question); if (l.length !== 2 || /\b(?:and|versus|vs|compar\w*|higher|lower|cheaper|or|sent|send|fees?|gas|gain\w*|perform\w*|yesterday|last|ago|20\d\d|dollars?|usd|euros?)\b|[$€£]/i.test(question)) return null;
  const [a, b] = l as [typeof l[number], typeof l[number]], before = (x: { at: number }) => question.slice(0, x.at), many = /\bhow (?:much|many)\s+$/i, into = /\b(?:in|into|to|in terms of)\s+$/i;
  const to = many.test(before(a)) && /\b(?:is|are|for|does|do|can|will|would)\b/i.test(question.slice(a.at + a.text.length, b.at)) ? a : into.test(before(b)) && !/\bhow (?:much|many)\s+\S+\s*$/i.test(before(a)) ? b : null; if (!to) return null;
  const from = to === a ? b : a, own = new RegExp(String.raw`(?<![\w.,$])${N}\s+$`, 'i').exec(before(from))?.[1] ?? /^(one|a|1)\s/i.exec(from.text)?.[1], amount = own ? num(own) : 1; if (!(amount > 0)) return null;
  const half = (x: typeof a): Half => ({ name: x.value, field: 'symbol', value: x.value, question: `What is the price of ${x.value} now?` }); return { amount, from: half(from), to: half(to) };
}

/** "How far below freezing is it in Singapore?" */
export function coldSaid(question: string, a: Answer): Answer {
  const F = /\b(?:below|under) (?:zero|0)\s*(?:°\s*)?(?:F\b|degrees? F|Fahrenheit)/i.test(question), c = a.temperature_c, t = F && typeof c === 'number' ? c + 160 / 9 : c; if (!/\b(?:below|under) (?:freezing|zero|0)\b|\bsub-?zero\b/i.test(question) || typeof t !== 'number' || DENIED.test(question)) return a;
  if (F) return says(a, t < 0, t < 0 ? 'Yes, it is below 0°F there now.' : 'It is not below 0°F there now.');
  return t > 0 ? says(a, false, 'It is not below freezing there now.') : t < 0 ? says(a, true, 'Yes, it is below freezing there now.') : says(a, false, 'It is right at the freezing point now, and not below it.');
}

/** "Is it above 50 degrees Fahrenheit in Chicago?", "Was the high in Phoenix above 110°F?" */
export function limitSaid(question: string, a: Answer): Answer {
  const all = [...question.matchAll(/\b(above|over|more than|higher than|hotter than|warmer than|at least|below|under|less than|lower than|colder than|cooler than|at most)\s+(?:(minus)\s+|([-\u2212]))?(\d{1,3}(?:\.\d+)?)\s*(?:°\s*|degrees?\s*)?(F|C|Fahrenheit|Celsius|centigrade)\b/gi)], day = 'temp_max_c' in a, side = /\b(?:high|highest|maximum|max|hottest)\b/i.test(question.replace(/\bhigher\b/gi, '')), low = /\b(?:low|lowest|minimum|min|coldest)\b/i.test(question);
  if (all.length !== 1 || !/^\s*(?:is|was|did|does)\b/i.test(question) || DENIED.test(question) || /\bfeel|\bapparent|wind ?chill|heat ?index|humidex|\b(?:sea|water|ground|soil|road|dew|average|mean)\b/i.test(question) || a.forecast_verdict || 'premise_is_right' in a) return a;
  const c = day ? (side === low ? null : side ? a.temp_max_c : a.temp_min_c) : a.temperature_c, m = all[0]!; if (typeof c !== 'number') return a;
  const v = (m[2] || m[3] ? -1 : 1) * Number(m[4]), f = /^f/i.test(m[5]!), have = f ? c * 1.8 + 32 : c, up = /above|over|more|higher|hotter|warmer|least/i.test(m[1]!); if (Math.abs(have - v) < (day ? 0.2 : f ? 1.1 : 0.6)) return a;
  const yes = up ? have > v : have < v; return says(a, yes, `${yes ? 'Yes' : 'No'}, it ${day ? 'was' : 'is'} ${Math.round(have * 10) / 10}°${f ? 'F' : 'C'}, ${have > v ? 'above' : 'below'} ${v}°${f ? 'F' : 'C'}.`);
}
