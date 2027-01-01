import { clean, type Answer } from './errors.ts';
import { between, numbers, type Want } from './given.ts';
import { FENCE, places, Silent, Spent, str, type Ask } from './reader.ts';

/*
 * A second reading of a question that brings all its facts. Our code reads many questions well, but it can take "0.88 or higher" for the score.
 * A strong model works it out again. Code then repeats each sum that it wrote, and a number that comes from nowhere stops the answer.
 */
const even = (t: string) => t.replace(/\b(?:10\s?\^\s?|1e)(-?)(\d{1,2})\b/gi, (m, s: string, n: string) => (+n > 18 ? m : s ? (10 ** -+n).toFixed(+n) : String(10 ** +n))).replace(/[‐-―−]/g, '-').replace(/[\u00a0\u2007\u2009\u202f]/g, ' ').replace(/(\d)[, ](?=\d{3}(?!\d))/g, '$1').replace(/[×·✕]|(?<=[\d)%]\s?)x(?=\s?[(\d$€£])/g, '*').replace(/÷/g, '/').replace(/<=/g, '≤').replace(/>=/g, '≥').replace(/[≤≥≈→]/g, (m) => ` ${m} `).replace(/\s*=\s*true\b/gi, '');
const WORDS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve'];
const MONTH = 'jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?', THREE = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const places_ = (n: number) => /\.(\d+)$/.exec(String(n))?.[1]?.length ?? 0;
/** "b" is "a", or "a" with the decimals of "b". A whole number may stand for a longer one only after a division: 100500 is not 100000. */
const close = (a: number, b: number, divided = false) => Math.abs(a - b) <= 1e-9 * Math.abs(a) || (places_(b) > 0 || divided && Math.abs(b) >= 10) && Math.abs(a - b) <= 0.5001 * 10 ** -places_(b);

/** One sum without names and units: "$900 / $10000", "0.3*15 + 10 min". Null when something else stands in it. */
export function value(raw: string): { v: number; nums: number[]; ops: number } | null {
  // "10 million / 2 thousand": the words change the size, so this is no plain sum.
  if (/\b(?:hundred|thousand|million|billion|trillion|dozen|bn|mn)s?\b|\d\s?[km]\b/i.test(raw)) return null;
  const s = raw.replace(/[$€£¥]/g, '').replace(/(\d+(?:\.\d+)?)\s*%/g, '($1/100)').replace(/(\/100\))\s+of\s+(?=[\d(])/gi, '$1 * ').replace(/(?<![\p{L}\d])\p{L}[\p{L}\d_]*/gu, ' ').trim();
  const t = s.match(/\d+(?:\.\d+)?|[-+*/()]/g) ?? []; if (!t.length || s.replace(/\d+(?:\.\d+)?|[-+*/()\s]/g, '').replace(/[.,;]$/, '')) return null;
  let i = 0; const atom = (): number => { const x = t[i++]; if (x === '(') { const v = sum(); return t[i++] === ')' ? v : NaN; } return x === '-' ? -atom() : x && /\d/.test(x) ? Number(x) : NaN; };
  const part = (): number => { let v = atom(); while (t[i] === '*' || t[i] === '/') v = t[i++] === '*' ? v * atom() : v / atom(); return v; }, sum = (): number => { let v = part(); while (t[i] === '+' || t[i] === '-') v = t[i++] === '+' ? v + part() : v - part(); return v; };
  const v = sum(); return i === t.length && Number.isFinite(v) ? { v, nums: (raw.match(/\d+(?:\.\d+)?/g) ?? []).map(Number), ops: (s.replace(/\(\d+(?:\.\d+)?\/100\)/g, '1').match(/[-+*/]/g) ?? []).length } : null;
}
/** "30% of 15 minutes" is often written as 4.5 at once. */
const share = (n: number, have: Set<number>) => [...have].some((p) => p > 0 && p < 1 && [...have].some((x) => x > 1 && Math.abs(p * x - n) < 1e-6));
/** Repeats each "a + b = c" of the text. Gives the results that follow from known numbers, or null when one of them is wrong. */
export function repeated(text: string, known: Set<number>): Set<number> | null {
  const have = new Set(known), ok = (n: number) => have.has(n);
  for (const line of text.split(/\n|;|(?<=\D)\.\s|,\s(?=[A-Za-z])|→/)) {
    // "99.8% ≥ 99.9%" is wrong, so the answer that rests on it is wrong too.
    const cmp = /^([^≤≥<>]*)([≤≥<>])([^≤≥<>]*)$/.exec(line.replace(/\((?![^()]*\d)[^()]*\)/g, ' ')); if (cmp) {
      const l = value(cmp[1]!.split('=').at(-1)!.replace(/^.*:\s/, '').trim()), g = value(cmp[3]!.split('=')[0]!.trim()) ?? value(/^\s*[$€£]?\s?\d+(?:\.\d+)?\s*%?/.exec(cmp[3]!)?.[0] ?? ''), o = cmp[2]!, same = /%/.test(cmp[1]!) === /%/.test(cmp[3]!);
      if (l && g && same && !(o === '≤' ? l.v <= g.v + 1e-9 : o === '≥' ? l.v >= g.v - 1e-9 : o === '<' ? l.v < g.v : l.v > g.v)) return null;
    }
    const side = line.split('=').map((x) => x.replace(/^.*:\s/, '').replace(/\((?![^()]*\d)[^()]*\)/g, ' ').trim()); if (side.length < 2) continue;
    const got = side.map((x) => value(x) ?? value(/^(?:[$€£]?\s?\d+(?:\.\d+)?\s*%?)(?=\s|$)/.exec(x)?.[0] ?? ''));
    for (let i = 1; i < side.length; i++) { const a = got[i - 1], b = got[i]; if (!a || !b || !a.ops) continue; const div = /\//.test(side[i - 1]!), pct = /%/.test(side[i]!), to = pct ? Number((b.v * 100).toPrecision(12)) : b.v, from = pct ? a.v * 100 : a.v;
      // "100 * 40280 / 40320 = 99.9%" and "40280 / 40320 = 99.9%" are both right.
      if (!close(from, to, div) && !(pct && /(?<![\d.])100(?![\d.])/.test(side[i - 1]!) && close(a.v, to, div))) return null; if (a.nums.every((n) => ok(n) || share(n, have))) for (const n of b.nums) { have.add(n); if (n <= 1) have.add(Number((n * 100).toPrecision(12))); } }
  }
  return have;
}
/** Fixed units that need no source, each only when the text speaks of them: number words, the hours of a day, satoshis of a bitcoin, gwei of a coin, and a percentage as a fraction. */
export function units(text: string): Set<number> {
  const t = even(text), k = new Set<number>(), num = (w: string) => (/\d/.test(w) ? Number(w) : WORDS.indexOf(w.toLowerCase())), say = WORDS.slice(1).join('|');
  const WHOLE = '(?<![\\w.-])(?<!\\b(?:twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|thousand|million|and)[ -])'; // "twenty-one million" holds no "one million"
  for (const m of t.matchAll(new RegExp(`${WHOLE}(${say})\\b`, 'gi'))) k.add(num(m[1]!));
  for (const [w, n] of [['thousand', 1e3], ['million', 1e6], ['billion', 1e9]] as const) for (const m of t.matchAll(new RegExp(`${WHOLE}(\\d+(?:\\.\\d+)?|${say}|an?)[ -]${w}\\b`, 'gi'))) k.add(Number(((/^an?$/i.test(m[1]!) ? 1 : num(m[1]!)) * n).toPrecision(12)));
  if (/\b(?:hours?|hourly|daily|per day|a day|each day)\b/i.test(t)) k.add(24); if (/\bminutes?\b/i.test(t)) k.add(60); if (/\b(?:seconds?|TH\/s|PH\/s|EH\/s)(?!\w)/i.test(t)) { k.add(3600); k.add(86400); } if (/\bweek(?:s|ly)?\b/i.test(t)) k.add(7); if (/\b(?:annual\w*|yearly|per year|a year|months)\b/i.test(t)) k.add(12);
  if (/\b(?:BTC|bitcoin|satoshis?|sats?)\b/i.test(t)) for (const n of [1e8, 1e-8]) k.add(n); if (/\bg?wei\b|\bgas\b/i.test(t)) for (const n of [1e9, 1e-9]) k.add(n); if (/\b[TPE]H\b/.test(t)) k.add(1000);
  for (const m of t.matchAll(/(\d+(?:\.\d+)?)\s*(?:%|percent|per cent)/g)) for (const n of [+m[1]! / 100, 100 - +m[1]!, 1 - +m[1]! / 100]) k.add(Number(n.toPrecision(12)));
  return k;
}
/** The numbers that the question holds or that follow from it without a sum: words, percents, spans of days and days after a date. */
export function given_(text: string): Set<number> {
  const t = even(text), k = new Set([...numbers(t), 0, 1, 24, 60, 100]); for (const n of between(text)) k.add(n);
  WORDS.forEach((w, i) => { if (new RegExp(`\\b${w}\\b`, 'i').test(t)) k.add(i); });
  for (const m of t.matchAll(/(\d+(?:\.\d+)?)\s*(?:%|percent|per cent)/g)) for (const n of [+m[1]! / 100, 100 - +m[1]!, 1 - +m[1]! / 100]) k.add(Number(n.toPrecision(12)));
  const days = [...[...t.matchAll(/\b(20\d\d)-(\d\d)-(\d\d)\b/g)].map((m) => Date.UTC(+m[1]!, +m[2]! - 1, +m[3]!)), ...[...t.matchAll(new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+(${MONTH})\\b(?:,?\\s+(20\\d\\d))?`, 'gi'))].map((m) => Date.UTC(+(m[3] ?? 2026), THREE.indexOf(m[2]!.slice(0, 3).toLowerCase()), +m[1]!)), ...[...t.matchAll(new RegExp(`\\b(${MONTH})\\s+(\\d{1,2})(?:st|nd|rd|th)?\\b(?:,?\\s+(20\\d\\d))?`, 'gi'))].map((m) => Date.UTC(+(m[3] ?? 2026), THREE.indexOf(m[1]!.slice(0, 3).toLowerCase()), +m[2]!))];
  for (const m of t.matchAll(/(\d+|\b[a-z]+\b)[- ](day|hour|week)s?\b/gi)) { const n = /\d/.test(m[1]!) ? +m[1]! : WORDS.indexOf(m[1]!.toLowerCase()), h = n * ({ day: 24, hour: 1, week: 168 } as Record<string, number>)[m[2]!.toLowerCase()]!; if (n > 0) for (const x of [h, h * 60, h * 3600]) k.add(x); }
  if (/\bg?wei\b|\bgas\b/i.test(t)) for (const n of [1e9, 1e-9, 1e18]) k.add(n); if (/\bbase units?\b|\bUSD[CT]\b|\bdecimals?\b/i.test(t)) for (const n of [6, 1e6, 1e-6]) k.add(n); if (/\bnano|\bTON\b|\bGRAM\b/i.test(t)) for (const n of [9, 1e9, 1e-9]) k.add(n);
  // Twelve months of a year and the hours behind a clock time need no source, and neither has the distance of a named city from UTC.
  if (/\b(?:annual\w*|years?|yearly|months?|monthly)\b/i.test(t)) k.add(12); if (/\bweek(?:s|ly)?\b/i.test(t)) { k.add(7); k.add(52); }
  const clocks = [...t.matchAll(/\b([01]?\d|2[0-3]):([0-5]\d)\b/g)]; for (const m of clocks) { k.add(+m[1]! + +m[2]! / 60); if (/\bp\.?m\b/i.test(t.slice(m.index, m.index + 9)) && +m[1]! < 12) k.add(+m[1]! + 12 + +m[2]! / 60); }
  if (clocks.length) for (const n of zones(t)) k.add(n);
  const spans = [...numbers(t)].filter((n) => Number.isInteger(n) && n > 0 && n <= 400);
  for (const d of days) for (const n of [0, ...spans]) for (const e of [n - 1, n, n + 1, -n]) { const x = new Date(d + e * 864e5); k.add(x.getUTCDate()); k.add(x.getUTCFullYear()); k.add(x.getUTCMonth() + 1); }
  return k;
}
/** How far the cities that a text names are from UTC, in hours, now: "Auckland" gives 13 in January. */
export function zones(t: string, now = Date.now()): number[] {
  const out = new Set<number>();
  for (const z of [...Intl.supportedValuesOf('timeZone'), 'Asia/Kolkata', 'Asia/Kathmandu', 'Asia/Ho_Chi_Minh', 'Asia/Yangon', 'Europe/Kyiv']) { // the list can hold only the old names of these
    const city = z.split('/').at(-1)!.replace(/_/g, ' '); if (!z.includes('/') || !new RegExp(`\\b${city.replace(/[^\w ]/g, '.')}\\b`).test(t)) continue;
    const m = /GMT([+-]\d{1,2})(?::(\d\d))?/.exec(new Intl.DateTimeFormat('en-US', { timeZone: z, timeZoneName: 'longOffset' }).formatToParts(now).find((p) => p.type === 'timeZoneName')?.value ?? ''); if (m) out.add(Math.abs(+m[1]!) + Number(m[2] ?? 0) / 60);
  }
  return [...out];
}
/** One more try after an answer with a sum that code cannot repeat: most of these only leave out a step. */
export async function again(a: Answer, text: string, want: Want, ask: Ask): Promise<Answer | null> {
  const first = await once(a, text, want, ask, ''); if (typeof first !== 'string') return first;
  const second = await once(a, text, want, ask, ` Your last try was turned down: ${first} Write each number that you use first as the result of a full equation in "steps", from the numbers of the text.`); return typeof second === 'string' ? null : second;
}
/** The answer, null when the text decides nothing, or why the answer was turned down. */
async function once(a: Answer, text: string, want: Want, ask: Ask, note: string): Promise<Answer | null | string> {
  let r: Record<string, unknown>; const form = Object.entries(want.fields).map(([k, f]) => `,"${k}":${f.kind === 'number' ? 'null or a number' : f.kind === 'yes_no' ? 'null, true or false' : '""'}`).join('');
  try {
    r = await ask(`You answer a question about ${want.about}. The text holds the question and its facts. ${FENCE} Form: {"facts":[""],"steps":[""],"answer":"","decided":false${form}}.
"facts": the parts of the text that decide the answer, each copied exactly, at most 4, each at most 20 words. "steps": each calculation or comparison, one in each entry, as a full equation with all its numbers, such as "3000 + 7000 = 10000" or "900 / 10000 = 9%". Use plain numbers, and no step without its equation or comparison. "answer": the direct answer, first the result and then the reason, at most 70 words, for each thing that the question asks. "decided": true only if the facts of the text decide the question. ${Object.entries(want.fields).map(([k, f]) => `"${k}": ${f.what}, or null.`).join(' ')}
Rules: never invent a number, a fee, a date or a rule. If a fact is missing, say which one. ${want.more ?? ''} A program read the same question and may have missed a part of it. It found: ${clean(String(a.answer), 500)}${note}`, text, 'facts', 'strong');
  } catch (e) { if (e instanceof Spent || e instanceof Silent) return null; throw e; }
  const same = (s: string) => /^\s*([^=<>]+?)\s*=\s*([^=<>]+?)\s*$/.exec(s), idle = (s: string) => { const m = same(s); return !!m && m[1] === m[2]; }; // "308 = 308" shows nothing
  const plain = even(text), facts = [...new Set((Array.isArray(r.facts) ? r.facts : []).map((f) => even(str(f))))].filter((f) => f.length > 2 && places(plain, f).length).slice(0, 4), steps = (Array.isArray(r.steps) ? r.steps : []).map((s) => clean(even(str(s)).replace(/\s{2,}/g, ' '), 200)).filter(Boolean).slice(0, 6), answer = clean(even(str(r.answer)).replace(/\s{2,}/g, ' '), 700);
  if (!answer || r.decided !== true || !facts.length && !steps.length) return null;
  const have = repeated(steps.join('\n'), given_(text)); if (!have) return 'one of the equations in "steps" is wrong.'; const all = repeated(answer, have); if (!all) return 'an equation in "answer" is wrong.';
  const base = [...have], simple = (n: number) => base.some((x, i) => base.some((y, k) => i !== k && (close(x + y, n) && Math.abs(x + y - n) < 1e-6 || Math.abs(x - y - n) < 1e-6)));
  const shown = numbers(`${answer} ${steps.join(' ')}`); const odd = [...shown].filter((n) => !all.has(n) && ![...all].some((x) => x !== 0 && !Number.isInteger(x) && places_(n) > 0 && (close(x, n) || close(x * 100, n))) && !simple(n) && !share(n, all)); if (odd.length) return `these numbers come from nowhere: ${odd.slice(0, 6).join(', ')}.`;
  const out: Record<string, unknown> = {}; for (const [k, f] of Object.entries(want.fields)) { const v = r[k]; if (f.kind === 'number' ? typeof v === 'number' && all.has(v) : f.kind === 'yes_no' && typeof v === 'boolean') out[k] = v; }
  return { ...out, status: 'from_your_facts', as_of: new Date().toISOString(), basis: 'the facts in the question, not checked at the source', facts, steps, source: 'A language model (Cloudflare Workers AI) on the facts of the question; code repeated the sums that it could read', answer: `${answer}${/[.!?]$/.test(answer) ? '' : '.'}${steps.some((s) => !idle(s)) ? ` Steps: ${steps.filter((s) => !idle(s)).map((s) => s.replace(/[.;]+$/, '')).join('; ')}.` : ''} This rests on the facts in your question, which we did not check at the source.` };
}
