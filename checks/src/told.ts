import type { Answer } from './errors.ts';

const N = ['one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen'], stamp = () => new Date().toISOString();
/** "a seven-day festival" in digits. Only a number in front of a unit of time is changed. */
export const inDigits = (s: string) => s.replace(new RegExp(`\\b(${N.join('|')}|thirty)(?=[\\s-]+(?:minutes?|hours?|days?|weeks?|months?|quarters?|years?)\\b)`, 'gi'), (w) => String(w.toLowerCase() === 'thirty' ? 30 : N.indexOf(w.toLowerCase()) + 1));

/** "until midnight in Paris tonight" is the first minute of the next day there. */
export const midnight = (s: string) => s.replace(/\b(until|till|by|before|at)\s+midnight(?:\s+(?:in\s+)?(\p{Lu}\p{L}+)(?:\s+time)?|\s+(UTC|GMT))?\s+(?:tonight|today)\b/giu, (_, w: string, town?: string, z?: string) => `${w} 00:00${z ? ` ${z}` : town ? ` ${town} time` : ''} the following day`);

/** "TCP 445 and nothing else", "approved for SMB on TCP 445 only": a policy without the word "allowed". */
export const APPROVED = /\b(?:approved|authori[sz]ed|cleared|meant|intended)\s+(?:only\s+)?(?:for|to (?:run|expose|offer|serve))\s+(?:[A-Za-z][\w-]*\s+){0,3}?(?:on|over|via)\s+((?:(?:tcp|udp)\s+)?(?:port\s+)?\d{1,5}(?:\s*\/\s*(?:tcp|udp))?)\s*(?:,\s*)?(?:and nothing else|only|alone)\b/i;

const CASH = String.raw`(USD|EUR|GBP|CHF|CAD|AUD|[$€£])\s?(\d[\d,]*(?:\.\d{1,2})?)(?![\d.]*\d)`, num = (s: string) => Number(s.replace(/,/g, '')), word = (s: string) => (/^\d/.test(s) ? Number(s) : N.indexOf(s.toLowerCase()) + 1);
/** "Three tickets at CHF 45 each, less a single CHF 18 fee per booking": a fee for the booking is taken once, a fee for a ticket once for each. */
export function severalTickets(s: string): Answer | null {
  const t = [...s.matchAll(new RegExp(String.raw`\b(${N.slice(1).join('|')}|[2-9]|[1-9]\d)\s+(?:[a-z-]+\s+){0,4}?(?:tickets?|fares?|seats?|passes)\s+(?:at|for|costing|priced at)\s+${CASH}\s*(?:each|apiece|per (?:ticket|person|seat))`, 'gi'))], f = [...s.matchAll(new RegExp(String.raw`${CASH}\s+((?:[a-z-]+\s+){0,2}?)(?:fee|charge|penalty)\s+(?:per|for (?:each|the(?: whole)?|every)|on (?:each|the(?: whole)?|every))\s+(booking|order|reservation|transaction|ticket|passenger|person|seat)`, 'gi'))];
  if (/\b(?:waive\w*|no longer|except|unless|refunded fee|does not apply|doesn't apply|discount\w*|insur\w*)\b/i.test(s)) return null;
  // "I cancel only one of them": the rest is not given back.
  if (/\b(?:only|just)\s+(?!a single)(?:\w+\s+)?(?:one|two|three|\d+)\b|\b(?:one|two|three|four|some|half|\d+)\s+of\s+(?:them|the|my|those|these)\b/i.test(s)) return null;
  if (t.length !== 1 || f.length !== 1 || !/\b(?:refund\w*|get back|money back|cancel\w*)\b/i.test(s) || /\b(?:non-?refundable|no refunds?|credit|voucher|percent)\b|%/i.test(s)) return null;
  if ([...s.matchAll(new RegExp(CASH, 'g'))].length !== 2 || t[0]![2]!.toUpperCase() !== f[0]![1]!.toUpperCase()) return null;
  const part = /\b(?:cancel\w*|return\w*|refund\w*)\s+(one|two|three|four|five|six|a|\d+)\b/i.exec(s); if (part && (/^a$/i.test(part[1]!) ? 1 : word(part[1]!)) !== word(t[0]![1]!)) return null;
  const n = word(t[0]![1]!), each = num(t[0]![3]!), fee = num(f[0]![2]!), once = /booking|order|reservation|transaction/i.test(f[0]![4]!), off = once ? fee : fee * n, sum = n * each, back = Math.max(0, sum - off), c = t[0]![2]!, m = (x: number) => `${c}${/^[A-Z]/i.test(c) ? ' ' : ''}${x.toFixed(2)}`;
  if (once && /\b(?:two|three|four|five|six|\d+|separate|different|several|both)\s+(?:\w+\s+)?(?:bookings|orders|reservations|transactions)\b/i.test(s) || /\b(?:used|flown|taken)\b/i.test(s.replace(/\bunused\b/gi, ' '))) return null;
  return { status: 'worked_out', refundable: back > 0, change_allowed: null, change_fee: null, checked_bags: null, amount_back: back, rules: [`${m(fee)} ${once ? 'once for the whole booking' : 'for each ticket'}`], source: 'the figures and the terms in the question', as_of: stamp(), answer: `${m(back)} back, by the terms in your question: ${n} x ${m(each)} = ${m(sum)}, less ${once ? `the fee of ${m(fee)} once for the whole booking` : `the fee of ${m(fee)} for each ticket, ${m(off)} in all`}. This goes by the terms as you wrote them: the company can have more rules.` };
}

/** "Small parcel" of Royal Mail has limits of its own, far under those of the service. */
export function smallParcel(s: string): Answer | null {
  if (!/\broyal mail\b/i.test(s) || !/\bsmall parcel\b/i.test(s)) return null;
  // Two units in one box, or two boxes, are not put together here.
  if (/\bcentimet/i.test(s) && /\bmillimet/i.test(s) || (s.match(/\d\s*(?:x|×|by)\s*\d+(?:\.\d+)?\s*(?:x|×|by)\s*\d/gi) ?? []).length > 1) return null;
  // "43 by 33 by 15 centimetres" is the same as "43 x 33 x 15 cm".
  s = s.replace(/(?<=\d\s?)centimet(?:re|er)s?\b/gi, 'cm').replace(/(?<=\d\s?)millimet(?:re|er)s?\b/gi, 'mm');
  const k = /(?<![\d.,])(\d+(?:\.\d+)?)\s*(kg|kilos?|kilograms?|g|grams?)\b/i.exec(s), d = /(?<![\d.])(\d+(?:\.\d+)?)\s*(?:cm)?\s*(?:[x×*]|by\b)\s*(\d+(?:\.\d+)?)\s*(?:cm)?\s*(?:[x×*]|by\b)\s*(\d+(?:\.\d+)?)\s*(cm|mm)\b/i.exec(s), base = { carrier: 'Royal Mail', source: 'https://www.royalmail.com/sending/uk, read on 2027-01-01', as_of: stamp() }, rule = 'Royal Mail says for a small parcel in the UK: at most 2 kg and at most 45 x 35 x 16 cm. Above that it is a medium parcel, up to 20 kg and 61 x 46 x 46 cm. (https://www.royalmail.com/sending/uk, read on 2027-01-01)';
  if (!k && !d) return { ...base, status: 'rule', serviceable: null, answer: rule };
  const kg = k ? Number(k[1]) / (/^g/i.test(k[2]!) ? 1000 : 1) : null, size = d ? [d[1], d[2], d[3]].map((x) => Number(x) / (/mm/i.test(d[4]!) ? 10 : 1)).sort((a, b) => b - a) : null, over = [kg !== null && kg > 2 ? `the weight of ${kg} kg is over 2 kg` : '', size && size.some((x, i) => x > [45, 35, 16][i]!) ? `${size.join(' x ')} cm does not fit in 45 x 35 x 16 cm` : ''].filter(Boolean), open = [kg === null ? 'the weight' : '', size ? '' : 'the size'].filter(Boolean);
  if (d && /\d\s*mm\b/i.test(d[0]) && /\d\s*cm\b/i.test(d[0]) || [...s.matchAll(/\d\s*(cm|mm|m|in|inch(?:es)?)\b/gi)].some((x, _, l) => x[1]!.toLowerCase() !== l[0]![1]!.toLowerCase())) return null; // two units for one box
  if ((s.match(/(?<![\d.,])\d+(?:\.\d+)?\s*(?:kg|kilos?|kilograms?|g|grams?|lbs?|pounds?|oz|ounces?)\b/gi) ?? []).length > 1) return null; // "2 kg 500 g"
  const abroad = /\b(?:abroad|overseas|international\w*|to (?:the )?(?:USA?|France|Germany|Spain|Italy|Ireland|Canada|Australia))\b/i.test(s); if (abroad) return null;
  return { ...base, status: over.length ? 'outside_limits' : open.length ? 'facts_missing' : 'served', serviceable: over.length ? false : open.length ? null : true, answer: `${over.length ? `No, not as a small parcel: ${over.join(', and ')}.` : open.length ? `So far yes, but ${open[0]} is missing.` : `Yes, it is a small parcel: ${kg} kg is within 2 kg, and ${size!.join(' x ')} cm fits in 45 x 35 x 16 cm.`} ${rule}` };
}

/** A debt-to-income ratio needs an income above zero. */
export const noIncome = (s: string): Answer | null => (!/\b(?:spouse|husband|wife|partner|household|joint|both of us|together)\b/i.test(s) && !/\b(?:earn\w*|mak(?:e|es|ing)|salary|wages?|pension|(?<!to[- ])income)\b[^.?!]{0,30}?[1-9][\d,]{2,}/i.test(s) && /\b(?:debt[- ]to[- ]income|DTI)\b/i.test(s) && /\b(?:income (?:is |of |was )?(?:zero|nothing|none|[$€£]?0(?![.,]?\d))|(?:no|zero|[$€£]0) (?:monthly |gross |annual )?income|earns? (?:nothing|no money|[$€£]?0(?![.,]?\d)))\b/i.test(s) ? { status: 'not_defined', dti_percent: null, source: 'the figures in the question', as_of: stamp(), answer: 'There is no such ratio here: debt to income is the monthly debt divided by the monthly income before tax, and nobody can divide by zero. It is not 0% and not 100%. A lender reads it as "no income to pay from", and asks for another proof, for example savings, a pension or a person who signs too.' } : null);

/** The text that a request is about: "Does this comment break a rule? '...' Name the words." Null when the border is not clear. */
export function passage(s: string): string | null {
  const q = [...s.matchAll(/"([^"]{30,})"|“([^”]{30,})”|(?<![\p{L}\p{N}])'((?:[^']|'(?=\p{L})){30,})'(?![\p{L}\p{N}])/gu)].map((m) => ({ all: m[0], in: (m[1] ?? m[2] ?? m[3])!.trim() }));
  const WHAT = /\b(?:this|these|that|the following|my|our|a|for)\b[^.?!:]{0,60}\b(?:comment|message|post|review|text|caption|paragraph|passage|sentence|notice|article|letter|e-?mail|announcement|bulletin|memo|report|update|story|press release|reply|statement|speech|summary|passengers|customers|readers)\b|\b(?:summar\w*|proofread|moderate|correct)\b/i;
  if (q.length === 1) { const rest = s.replace(q[0]!.all, ' '); return WHAT.test(rest) && rest.trim().length < 400 ? q[0]!.in : null; }
  if (q.length) return null;
  const m = /^((?:[^.?!:"“]{5,200})\b(?:this|the following)\b[^.?!:"“]{3,160}[?:])\s+([\s\S]{15,})$/i.exec(s.trim()); return m && /\b(?:correct|fix|proofread|check|errors?|mistakes?|grammar|spelling|summar\w*)\b/i.test(m[1]!) && m[2]!.trim().split(/\s+/).length > 3 && !/\?$/.test(m[2]!.trim()) ? m[2]!.trim() : null;
}
