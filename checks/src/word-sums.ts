/** Sums that a question fully describes. Each reader demands that every number of the text has its place, and says nothing otherwise. */
import type { Answer } from './errors.ts';

const WORDS = 'two three four five six seven eight nine ten eleven twelve'.split(' ');
const MONTHS = 'January|February|March|April|May|June|July|August|September|October|November|December';
const DATE = String.raw`\d{1,2}\s+(?:${MONTHS})\s+20\d\d`;
const num = (x: string) => Number(x.replace(/,/g, ''));
const day = (x: string) => Date.parse(`${x} UTC`);
const show = (x: number) => (Math.round(x * 100) / 100).toLocaleString('en-US', { maximumFractionDigits: 2 });
const cash = (x: number) => x.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const date = (t: number) => new Date(t).toISOString().slice(0, 10);
/** "Five" as 5, so that one pattern reads both. */
const digits = (t: string) => t.replace(new RegExp(`\\b(?:${WORDS.join('|')})\\b`, 'gi'), (w) => String(WORDS.indexOf(w.toLowerCase()) + 2)).replace(/\s+/g, ' ').trim();
const count = (t: string) => (t.match(/\d[\d,]*(?:\.\d+)?/g) ?? []).length;
const N = String.raw`(\d[\d,]*(?:\.\d+)?)(?![\d.,]*\s?[km%]\b)`;
/** Words that change a plain sum. */
const TWIST = /\b(?:if|unless|except|instead|another|again|refund(?:ed)?\s+(?:of|one)|double[sd]?|half|twice|increas\w*|decreas\w*|reset|unlimited|already|previous(?:ly)?|discount\w*|minimum|suppose|what would)\b|n['’]t\b/i;
const facts = (status: string, answer: string, extra: Record<string, unknown>): Answer => ({ status, ...extra, answer, source: 'The facts of the question, all of them used' });

function allowance(t: string): Answer | null {
  const s = t.replace(/\bERC-?\d+\b/gi, 'token');
  const a = new RegExp(String.raw`\ballowance of ${N} ([A-Z]{3,6})\b`).exec(s), p = new RegExp(String.raw`\b(?:collects?|collected|takes?|took|pulls?|pulled|withdrew|spends?|spent) ${N} (?:\w+ )?(?:instalments?|installments?|payments?|charges|transfers|withdrawals) of ${N} ([A-Z]{3,6})\b`).exec(s);
  if (!a || !p || a[2] !== p[3] || count(s) !== 3 || TWIST.test(s) || !/\bwithout (?:revoking|cancell?ing|removing) (?:the|its|this) allowance\b/i.test(s) || /\b(?:fail\w*|revert\w*|attempt\w*|tr(?:y|ies|ied)|reject\w*|pending|but|bounced|returned)\b/i.test(s)) return null;
  const all = num(a[1]!), spent = num(p[1]!) * num(p[2]!), left = all - spent;
  if (left < 0) return null;
  return facts('from_your_facts', left ? `The spender can still take ${show(left)} ${a[2]}. ${num(p[1]!)} payments of ${show(num(p[2]!))} ${a[2]} used ${show(spent)} of the allowance of ${show(all)} ${a[2]}. The end of the agreement does not end an allowance on the chain: it stays until it is used or set to 0. So revoke it now: call approve for the same spender with the value 0, and read allowance(owner, spender) afterwards. The loss is limited to ${show(left)} ${a[2]} and to what the wallet holds. We did not look at the chain.` : `Nothing is left of the allowance: ${num(p[1]!)} payments of ${show(num(p[2]!))} ${a[2]} used all ${show(all)} ${a[2]}. We did not look at the chain.`, { allowance_left: left, spent });
}

function wholeSets(t: string): Answer | null {
  const d = new RegExp(String.raw`\bwithin ${N} (?:calendar )?days (?:after|of|from) (?:delivery|receipt)\b`, 'i').exec(t), k = new RegExp(String.raw`\bcomplete sets of ${N} (\w+)`, 'i').exec(t), got = new RegExp(String.raw`\breceived ${N} (\w+) (?:costing|at|priced at) ([$€£])${N} each on (${DATE})`, 'i').exec(t), used = new RegExp(String.raw`\band used ${N}(?: of them)?\b`, 'i').exec(t), on = new RegExp(String.raw`\bon (${DATE})\?`, 'i').exec(t);
  if (!d || !k || !got || !used || !on || k[2]!.toLowerCase() !== got[2]!.toLowerCase() || count(t) !== 9 || !/\bunused\b/i.test(t) || TWIST.test(t) || /\b(?:fee|shipping|postage|business|working|original|mixed|from each|each set|per set)\b/i.test(t)) return null;
  const from = day(got[5]!), now = day(on[1]!), last = from + num(d[1]!) * 864e5, size = num(k[1]!), all = num(got[1]!), gone = num(used[1]!), sets = Math.floor((all - gone) / size), price = num(got[4]!), sum = sets * size * price, c = got[3]!;
  if (!(size > 0) || gone > all || now < from) return null;
  return now > last ? facts('from_your_facts', `Nothing: the last day for a return was ${date(last)}, ${num(d[1]!)} days after the delivery on ${date(from)}, and you ask for ${date(now)}.`, { refund: 0, last_day: date(last) })
    : facts('from_your_facts', `The largest refund is ${c}${cash(sum)}. ${all} ${k[2]} less ${gone} used leaves ${all - gone} unused, and that is ${sets} complete set${sets === 1 ? '' : 's'} of ${size}: ${sets * size} ${k[2]} x ${c}${cash(price)}.${all - gone - sets * size ? ` Unused ${k[2]} outside a complete set: ${all - gone - sets * size}.` : ''} The last day for the return is ${date(last)}, so ${date(now)} is ${now === last ? 'the last day and still in time' : 'in time'}.`, { refund: sum, last_day: date(last) });
}

function addOn(t: string): Answer | null {
  const C = String.raw`(USD |EUR |GBP |[$€£])`, m = new RegExp(String.raw`\b${N} (\w+?)s? at ${C}${N} each, plus ${C}${N} per (\w+) (?:requiring|needing|with) ([\w ]+?)\. (?:Only )?${N} (\w+?)s? (?:needed|required|had|received|got) ([\w ]+?)\.`, 'i').exec(t), bill = new RegExp(String.raw`\b(?:invoiced|billed|charged) ${C}${N}\b`, 'i').exec(t);
  if (!m || !bill || count(t) !== 5 || new Set([m[3], m[5], bill[1]].map((x) => x!.trim())).size !== 1 || m[2]!.toLowerCase() !== m[7]!.toLowerCase() || m[2]!.toLowerCase() !== m[10]!.toLowerCase() || m[8]!.replace(/^new /i, '').toLowerCase() !== m[11]!.replace(/^new /i, '').toLowerCase() || TWIST.test(t) || /\b(?:plus|with|including) (?:tax|vat)\b|\bdeposit\b/i.test(t)) return null;
  const n = num(m[1]!), p = num(m[4]!), a = num(m[6]!), k = num(m[9]!), due = n * p + k * a, paid = num(bill[2]!), off = Math.round((paid - due) * 100) / 100, c = m[3]!;
  if (k > n) return null;
  return facts('from_your_facts', `${off > 0 ? `Ask for a reduction of ${c}${cash(off)}` : off < 0 ? `No reduction: the invoice is ${c}${cash(-off)} below the order` : 'No reduction: the invoice fits the order'}. By the order the total is ${c}${cash(due)}: ${n} x ${c}${cash(p)} = ${c}${cash(n * p)}, and ${m[8]} for ${k} x ${c}${cash(a)} = ${c}${cash(k * a)}. The invoice says ${c}${cash(paid)}.${off > 0 && Math.abs(paid - n * (p + a)) > 0.005 ? '' : off > 0 ? ` That is the extra of ${c}${cash(a)} for all ${n} and not for ${k}.` : ''}${off > 0 ? ` Pay ${c}${cash(due)} when the invoice is corrected.` : ''}`, { expected_total: due, invoiced: paid, reduction: Math.max(off, 0) });
}

function credits(t: string): Answer | null {
  const l = new RegExp(String.raw`\$${N} (?:credit )?limit\b`, 'i').exec(t), b = new RegExp(String.raw`\bbalance of \$${N}`, 'i').exec(t), c = new RegExp(String.raw`\$${N} (?:statement )?credit (?:every|each|per|a) month for ${N} months\b`, 'i').exec(t);
  if (!l || !b || !c || count(t) !== 4 || TWIST.test(t) || !/\b(?:no|without) (?:new )?purchases\b/i.test(t) || !/\butili[sz]ation\b/i.test(t) || /\b(?:cards|joint|first|second|third|next|after (?:the|a|one)|halfway|midway|when|by)\b/i.test(t)) return null;
  const lim = num(l[1]!), was = num(b[1]!), off = num(c[1]!) * num(c[2]!), now = was - off, pc = (x: number) => Math.round(x / lim * 1000) / 10;
  if (!(lim > 0) || now < 0) return null;
  return facts('from_your_facts', `The utilization will be ${pc(now)}%: a balance of $${show(now)} of a limit of $${show(lim)}. ${num(c[2]!)} credits of $${show(num(c[1]!))} take $${show(off)} off the balance of $${show(was)}. It starts at ${pc(was)}%. The score sees the new value only after the bank has reported the balance. Many guides name 30% as a mark to stay under, and lower is better.`, { utilization_percent: pc(now), balance: now });
}

function twoScores(t: string): Answer | null {
  const V = String.raw`(0?\.\d+|1(?:\.0+)?)(?!\d)`, L = String.raw`(exceed|be above|reach|be at least|meet)`, m = new RegExp(String.raw`\bliveness (?:score )?must ${L} ${V} and (?:facial|face) (?:matching|match|similarity) (?:score )?must ${L} ${V}`, 'i').exec(t), s = new RegExp(String.raw`\bscored ${V} and ${V},? respectively\b`, 'i').exec(t);
  if (!m || !s || count(t) !== 4 || TWIST.test(t) || /\b(?:fail\w*|detected|attack|reject\w*|expired?|missing|not|no|never|retry|second)\b/i.test(t) || /\b(?:facial|face|similarity|match\w*)\b[^.?!]{0,30}\band\s+liveness\b/i.test(t)) return null;
  const strict = (w: string) => /exceed|above/i.test(w), one = (w: string, lim: string, got: string) => (strict(w) ? Number(got) > Number(lim) : Number(got) >= Number(lim)), live = one(m[1]!, m[2]!, s[1]!), face = one(m[3]!, m[4]!, s[2]!), line = (name: string, ok: boolean, w: string, lim: string, got: string) => `${name} ${got} ${ok ? 'passes' : 'fails'}: it must be ${strict(w) ? 'above' : 'at least'} ${lim}${!ok && Number(got) === Number(lim) ? ', and a score that is equal is not above' : ''}`;
  return facts(live && face ? 'verified' : 'not_verified', `${live && face ? 'Yes, by the two limits in your text' : 'No, the record does not qualify for an automatic decision'}. ${line('Liveness', live, m[1]!, m[2]!, s[1]!)}. ${line('Face match', face, m[3]!, m[4]!, s[2]!)}.${live && face ? '' : ' Every limit has to be met. Send the case to a person, or take a new capture.'} We compared the numbers that you gave, and did not see the capture.`, { verified: live && face, liveness_met: live, face_match_met: face });
}

const ZONES: Record<string, number> = { 'central european time': 1, cet: 1, 'central european summer time': 2, cest: 2, utc: 0, gmt: 0, 'japan standard time': 9, jst: 9, 'singapore time': 8, 'eastern european time': 2, eet: 2, 'india standard time': 5.5 };
function twoEnds(t: string): Answer | null {
  const H = String.raw`(\d{1,2}):(\d{2})`, m = new RegExp(String.raw`\b(?:reserves|holds|keeps) my (place|seat|spot|room|table|booking) until ${H} (${Object.keys(ZONES).join('|')}) on (${DATE}) and guarantees the ([\w ]{3,30}?) until ${H} (?:that|the same) (?:day|morning|afternoon|evening)\b`, 'i').exec(t), at = new RegExp(String.raw`\bAt ${H} UTC(?: (?:that|the same) day)?, no (?:ticket|voucher|confirmation) has been issued\b`, 'i').exec(t);
  if (!m || !at || count(t) !== 8 || TWIST.test(t)) return null;
  const base = day(m[5]!), off = ZONES[m[4]!.toLowerCase()]!, hm = (h: string, n: string) => (Number(h) * 60 + Number(n)) * 6e4, hold = base + hm(m[2]!, m[3]!) - off * 36e5, fee = base + hm(m[7]!, m[8]!) - off * 36e5, now = base + hm(at[1]!, at[2]!);
  if ([m[2], m[7], at[1]].some((h) => Number(h) > 23) || [m[3], m[8], at[2]].some((n) => Number(n) > 59)) return null;
  // The moment of the question has no date of its own. Far from both ends, it can be another day.
  if (Math.abs(now - hold) > 12 * 36e5) return null;
  const clock = (x: number) => `${new Date(x).toISOString().slice(0, 16).replace('T', ' ')} UTC`, say = (x: number) => { const d = Math.round((x - now) / 6e4); return d > 0 ? `${d} minutes after the moment that you name, so it still holds then` : d < 0 ? `${-d} minutes before the moment that you name, so it is over then` : 'exactly the moment that you name'; };
  return facts('from_your_facts', `The ${m[6]} is guaranteed until ${m[7]}:${m[8]} ${m[4]}, which is ${clock(fee)}: ${say(fee)}. The ${m[1]} is held until ${m[2]}:${m[3]} ${m[4]}, which is ${clock(hold)}: ${say(hold)}. They are two separate promises: between the two ends, only the later one holds. No ticket was issued, so get it issued before ${clock(Math.min(fee, hold))} to keep both. This uses the times of your text, and we did not see the booking.`, { price_until: new Date(fee).toISOString(), hold_until: new Date(hold).toISOString() });
}

const READERS: Record<string, (t: string) => Answer | null> = { '/tx-risk': allowance, '/returns': wholeSets, '/order': addOn, '/credit': credits, '/liveness': twoScores, '/lock': twoEnds };
export const wordSum = (path: string, text: string): Answer | null => (Object.hasOwn(READERS, path) && text.length < 1500 ? READERS[path]!(digits(text)) : null);
