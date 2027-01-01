import { clean, type Answer } from './errors.ts';
import { repeated, units } from './again.ts';
import { list } from './get.ts';
import { FENCE, Silent, Spent, places, str, type Ask } from './reader.ts';

/*
 * A question about a shop, a ticket or a ship that is in no table often brings its own rules: "PeakGear takes returns for 20 days.
 * I bought it 25 days ago." Then the answer follows from the question alone. A model draws it, and each fact must stand in the question.
 */
type Kind = 'yes_no' | 'number' | 'words';
export type Want = { about: string; /** One more rule for this subject. */ more?: string; /** Words that make a short text worth reading too. */ cue?: RegExp; fields: Record<string, { kind: Kind; what: string }> };
const FACT = /\d|\b(?:policy|rules?|terms?|states?|says?|must|only|unless|within|before|after|not (?:allowed|refundable|returnable)|final sale|non-refundable|refundable|exclud\w+|includ\w+|requires?)\b/gi;
/** Does the text bring facts of its own, or is it only a name? */
export const story = (t: string) => t.length >= 60 && t.split(/\s+/).length >= 10 && (t.match(FACT) ?? []).length >= 2;

const tidy = (t: string) => t.replace(/(\d),(?=\d{3}(?!\d))/g, '$1');
export const numbers = (t: string) => new Set((tidy(t).match(/\d+(?:\.\d+)?/g) ?? []).map(Number));
/** "52 + 2 x (22 + 20) = 136" gives 136, when it is right and starts from known numbers. */
export function worked(step: string, known: Set<number>, also: (n: number) => boolean = () => false): number | null {
  const m = /^(.*?)=\s*[^\d-]{0,3}(-?\d+(?:\.\d+)?)/.exec(tidy(step).replace(/[−–]/g, '-').replace(/[×]|(?<=[\d)\s])x(?=[\s(\d])/g, '*').replace(/÷/g, '/')); if (!m) return null;
  const left = m[1]!.replace(/%/g, '/100').match(/\d+(?:\.\d+)?|[-+*/()]/g) ?? [], nums = left.filter((x) => /\d/.test(x) && x !== '100').map(Number); if (!nums.length || nums.some((n) => !known.has(n) && !also(n))) return null;
  let i = 0; const atom = (): number => { const t = left[i++]; if (t === '(') { const v = sum(); return left[i++] === ')' ? v : NaN; } return t && /\d/.test(t) ? Number(t) : NaN; }, part = (): number => { let v = atom(); while (left[i] === '*' || left[i] === '/') v = left[i++] === '*' ? v * atom() : v / atom(); return v; }, sum = (): number => { let v = part(); while (left[i] === '+' || left[i] === '-') v = left[i++] === '+' ? v + part() : v - part(); return v; };
  const v = sum(), said = Number(m[2]); const pct = /^\s*%/.test(tidy(step).replace(/[−–]/g, '-').slice(m[0].length)) ? 100 : 1;
  return i === left.length && [v, v * pct].some((x) => Math.abs(x - said) <= Math.max(0.01, Math.abs(x) * 0.005)) ? Math.abs(said) : null;
}
const MONTHS = 'jan feb mar apr may jun jul aug sep oct nov dec'.split(' ');
/** The number of days between each two dates of the text. */
export function between(t: string): number[] {
  const day = (y: string | undefined, m: string, d: string) => Date.UTC(+(y ?? 2026), MONTHS.indexOf(m.slice(0, 3).toLowerCase()), +d) / 86_400_000, N = '(jan|feb|mar|apr|may|june?|july?|aug|sept?|oct|nov|dec)[a-z]*\\.?';
  const all = [...[...t.matchAll(/\b(20\d\d)-(\d\d)-(\d\d)\b/g)].map((m) => Date.UTC(+m[1]!, +m[2]! - 1, +m[3]!) / 86_400_000), ...[...t.matchAll(new RegExp(`\\b${N}\\s+(\\d{1,2})(?:st|nd|rd|th)?\\b(?:,?\\s+(20\\d\\d))?`, 'gi'))].map((m) => day(m[3], m[1]!, m[2]!)), ...[...t.matchAll(new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+${N}(?:,?\\s+(20\\d\\d))?`, 'gi'))].map((m) => day(m[3], m[2]!, m[1]!))];
  return [...new Set(all.flatMap((a) => all.map((b) => Math.abs(a - b))).filter((n) => n > 0))];
}

/** "Billed USD 1,140 for food plus USD 60 delivery": the two parts of the bill, only when the words join them and nothing else. */
export function billed(text: string): [number, number] | null {
  const part = /\b(?:billed|charged|invoiced|(?:invoice|bill)(?: \w+)? (?:says|shows|lists|is|was|has))\b((?:[^.;?!]|\.(?=\d))*)/i.exec(text)?.[1]; if (!part || /\b(?:each|per|at|including|includes|total\w*|instead|rather|not|but|discount|less|minus|only)\b|@|%/i.test(part)) return null;
  const n = (part.match(/\d[\d,]*(?:\.\d+)?/g) ?? []).map((x) => Number(x.replace(/,/g, ''))); return n.length === 2 && /\d\D*\bplus\b\D*\d/i.test(part) ? [n[0]!, n[1]!] : null;
}

/** Our own reading of the source follows. It may not cover each fact, so the sentence says what the first part rests on and no more. */
export const unproven = (answer: string) => answer.replace(/ This rests on what your question says \([\s\S]*\)\. We did not check these facts at the source\.$/, ' This part rests on the words of your question alone.');

/** Adds the answer that follows from the question itself. When the model is silent, or finds no support, the first answer stays as it is. */
export async function given(a: Answer, text: string, want: Want, ask: Ask): Promise<Answer> {
  const first = await drawn(a, text, want, ask);
  // One wording failed the check of its numbers or quotes, and the next one often passes. A silent model is not asked again.
  if (first !== 'unproved') return first;
  const again = await drawn(a, text, want, ask);
  return again === 'unproved' ? a : again;
}
async function drawn(a: Answer, text: string, want: Want, ask: Ask): Promise<Answer | 'unproved'> {
  if (!story(text) && !(want.cue?.test(text) && text.length >= 25)) return a;
  const form = Object.entries(want.fields).map(([k, f]) => `"${k}":${f.kind === 'number' ? 'null or a number' : f.kind === 'yes_no' ? 'null, true or false' : '""'}`).join(',');
  let r: Record<string, unknown>;
  try {
    r = await ask(`You answer a question about ${want.about}. ${FENCE} Form: {"facts":[""],"steps":[""],"answer":"","decided":false${form ? `,${form}` : ''}}.
"facts": the parts of the text that decide the answer, each copied exactly, word for word, at most 5, each at most 25 words. "steps": the calculation or the comparison, at most 4 short steps with all numbers, for example "25 days - 20 days = 5 days too late". "answer": the direct answer to the question, first the result, then the reason, at most 60 words. Say what is still missing if the text does not decide it. "decided": true only if the facts of the text, or a law named below, decide the question. ${Object.entries(want.fields).map(([k, f]) => `"${k}": ${f.what}, only if the text says it or it follows from the facts, else ${f.kind === 'words' ? '""' : 'null'}.`).join(' ')}
Rules: use no knowledge about the company, the ship or the device that is not in the text. Never invent a number, a fee, a date or a rule. A claim of a seller or a user is only a claim: say so. If two parts of the text disagree, say which.${want.more ? ` ${want.more}` : ''} What a program found in its own sources: ${clean(String(a.answer), 900)}`, text, 'facts', 'medium');
  } catch (e) { if (e instanceof Spent || e instanceof Silent) return a; throw e; }
  const facts = [...new Set((r.facts as unknown[]).map(str))].filter((f) => f.length > 2 && places(text, f).length).slice(0, 5), steps = (Array.isArray(r.steps) ? r.steps : []).map(str).filter(Boolean).slice(0, 4).map((s) => clean(s, 160));
  let answer = clean(str(r.answer), 600); if (!facts.length || !answer) return 'unproved';
  // "70 dollars plus 45 more is 115": the sum or the difference of two numbers of the text needs no written step.
  const base = (tidy(text).match(/\d+(?:\.\d+)?/g) ?? []).map(Number).slice(0, 80), simple = (n: number) => base.some((x, i) => base.some((y, k) => i !== k && (Math.abs(x + y - n) < 1e-6 || Math.abs(x - y - n) < 1e-6)));
  // A number must stand in the question or in our own finding, or come out of a calculation that we repeated.
  const known = numbers(`${text} ${a.answer}`); for (const n of units(text)) known.add(n); for (const n of between(text)) known.add(n); /* "10% off" is also written as * 0.9, 0.1 or 90% */ for (const m of tidy(text).matchAll(/(\d+(?:\.\d+)?)\s*(?:%|percent)/g)) for (const n of [+m[1]! / 100, 1 - +m[1]! / 100, 100 - +m[1]!, ...(/\b(?:tax|vat|gst|add\w*|plus|increase\w*|rais\w*|rose|higher|more|above|over|mark-?up|surcharge|tip|fee|interest|grow\w*|grew|gain\w*)\b/i.test(text) ? [1 + +m[1]! / 100] : [])]) known.add(Math.round(n * 1e6) / 1e6); const made: number[] = []; for (const s of steps) { const v = worked(s, known, (n) => base.some((x, i) => base.some((y, k) => i !== k && Math.abs(x + y - n) < 1e-6))); if (v !== null) { known.add(v); made.push(v); if (/[*x×]\s*100\b/.test(s)) known.add(100); } }
  const said = `${answer} ${steps.join(' ')}`;
  // "770 - 720 = 25": each number stands in the question, and the sum is still wrong.
  if (steps.some((s) => !repeated(s, known)) || !repeated(answer, known)) return 'unproved';
  // "95%, 3 points below 98%": the gap between a rate that we repeated and a number of the text.
  for (const m of said.matchAll(/(\d+(?:\.\d+)?)[\s-]*(?:percentage |percent )?points?\b/gi)) if (made.some((x) => base.some((y) => Math.abs(Math.abs(x - y) - Number(m[1])) < 0.01))) known.add(Number(m[1]));
  if ([...numbers(said)].some((n) => !known.has(n) && !simple(n)) || [...said.matchAll(/["“]([^"”]{8,})["”]/g)].some((m) => !places(text, m[1]!).length)) return 'unproved';
  // The model takes the goods of the bill for the whole bill when both numbers are equal. The sum of the bill is ours.
  const parts = want === EXTRA['/order']?.want ? billed(text) : null, agreed = made.at(-1), wrong = !!parts && agreed !== undefined && /^yes\b/i.test(answer) && parts.includes(agreed) && parts[0] + parts[1] !== agreed && new RegExp(`\\+\\D*${parts[0] === agreed ? parts[1] : parts[0]}\\D*=\\D*${agreed}\\D*$`).test(tidy(steps.at(-1) ?? ''));
  if (wrong) { const [x, y] = parts!, sum = x + y, say = (v: number) => v.toLocaleString('en-US'); answer = `No, the totals do not fit. The bill adds up to ${say(sum)} (${say(x)} + ${say(y)}), and the agreed total is ${say(agreed!)}, so the bill is ${say(Math.abs(sum - agreed!))} too ${sum > agreed! ? 'high' : 'low'}`; steps.push(`${x} + ${y} = ${sum}`); }
  const decided = r.decided === true, out: Record<string, unknown> = {};
  for (const [k, f] of Object.entries(want.fields)) { const v = r[k]; if (f.kind === 'number' ? typeof v === 'number' && (known.has(v) || simple(v)) : f.kind === 'yes_no' ? typeof v === 'boolean' && decided : str(v)) out[k] = f.kind === 'words' ? clean(str(v), 200) : v; }
  return { ...a, ...out, status: decided ? 'from_your_facts' : 'facts_not_enough', basis: 'the facts in the question, not checked at the source', facts, steps, first_finding: a.status, source: `A language model (Cloudflare Workers AI) on the facts of the question; each quoted fact stands in it${a.source && a.source !== 'none' ? `. Also: ${a.source}` : ''}`,
    ...(wrong ? { amount: parts![0] + parts![1], computed_total: agreed } : {}), answer: `${answer}${/[.!?]$/.test(answer) ? '' : '.'}${steps.length ? ` Steps: ${steps.map((s) => s.replace(/[.;]+$/, '')).join('; ')}.` : ''} This rests on what your question says (${list(facts.map((f) => `"${clean(f, 120)}"`))}). We did not check these facts at the source.` };
}

/** Subjects where the question can bring all that decides it, and where our code reads it first. */
const MIND = 'Answer each part of the question. Use all numbers of the text that matter, and keep a limit apart from a measured value.';
export const SECOND: Record<string, Want> = {
  '/credit': { about: 'credit scores, credit use and debt ratios, from the figures in the question', more: `Credit use = all balances / all limits * 100. Give the value before and after a change. ${MIND}`, fields: {} },
  '/lock': { about: 'which parts of a booking are fixed, and until when', more: `The seat and the fare can have two different ends. Turn named zones into UTC (India is UTC+5:30, Tokyo UTC+9) and say how long each part is still held. ${MIND}`, fields: {} },
  '/sla': { about: 'whether a service level was kept, from the figures in the question', more: `Uptime % = 100 * (total - bad) / total. If a partial outage has a weight, work out two sums and judge each against the target: one where all minutes of every partial outage count in full, and one where they count by their weight. ${MIND}`, fields: { measured_pct: { kind: 'number', what: 'the rate that was reached, in percent' } } },
  '/liveness': { about: 'whether a check of a living face passed, from the scores, the limits and the other results in the question', more: `Each demand of the text must be met on its own; one that failed stops the pass. If one failed, say what comes next: a new check with a fresh challenge, or a person who looks at it. ${MIND}`, fields: {} },
  '/facility': { about: 'the power and the climate of a data centre, from the readings in the question', more: `PUE = all power / IT power. Add up the named parts and compare the sum with the total. ${MIND}`, fields: {} },
  '/returns': { about: 'the return policy of a shop and the purchases of the question', more: `Goods of different kinds can have different windows: judge each one. Count the days from the day that the text names. ${MIND}`, fields: { returnable: { kind: 'yes_no', what: 'can all of these purchases still be returned' } } },
  '/signup': { about: 'the risk that a new account is fake, from the signs in the question', more: `Name each sign and say if it raises or lowers the risk. No score may be made up. ${MIND}`, fields: {} },
  '/usage': { about: 'how close servers and cloud resources are to their limits', more: `Give used / limit for each resource with both numbers, and order them by the share that is used: the highest first. Say what to do first. ${MIND}`, fields: {} },
  '/obligations': { about: 'the duties and the dates of an agreement, from the text and the facts in the question', more: `Work out the last day, and then how many days late or early the act was. Say what the text demands because of that, in its own words. Count days as numbers of one month, such as "19 + 8 = 27" and "29 - 27 = 2". No penalty that the text does not name. ${MIND}`, fields: {} },
  '/fare': { about: 'the rules of an airline ticket, from the terms in the question', more: MIND, fields: {} },
  '/invoice': { about: 'whether a purchase was paid as ordered, from the figures in the question', more: MIND, fields: {} },
  '/order': { about: 'whether an invoice fits its purchase order, from the figures in the question', more: `${MIND} If the bill is wrong, say by how much it is too high or too low.`, fields: {} },
  '/ledger': { about: 'whether invoices and ledger entries agree, from the figures in the question', more: `${MIND} If an entry is wrong, say by how much it is too high or too low, and give both totals.`, fields: {} },
};
/** "Averaged 40 simultaneous bookings but reached 176 against a limit of 200": a mean says nothing about a limit, so an answer is right to leave it out. */
export const withoutMean = (t: string): string => (/\b(?:limit|allowed|permitted|allowance|cap|maximum|of)\b/i.test(t) ? t.replace(/\baverag(?:ed|es|ing)\s+(?:about\s+|around\s+|only\s+)?\d[\d,]*(?:\.\d+)?(?=\s+[^.?!]{3,80}?\bbut\b)/gi, 'averaged some') : t);
/** The numbers of a question that our answer never uses. Code that reads "0.88 or higher ... scored 0.93" can take the limit for the score, and a number that is left out shows it. */
export function unread(question: string, a: Answer): { missing: number[]; of: number } {
  // A day, a clock, a name such as "ISO 27001" or "W72", and an address are no quantity.
  const t = tidy(question).replace(/https?:\/\/\S+|0x[0-9a-f]+/gi, ' ').replace(/\b20\d\d-\d\d-\d\d\b/g, ' ').replace(/\b(?:\d{1,2}(?:st|nd|rd|th)?\s+)?(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\b\.?(?:\s+\d{1,2}(?:st|nd|rd|th)?\b)?(?:,?\s+20\d\d)?/gi, ' ').replace(/\b(?:in|of|since|by|year)\s+20\d\d\b/gi, ' ').replace(/(?<![\w.])(?:[A-Z]{2,}[- ]?|[A-Z]+-?|#)\d+(?:[.-]\d+)*\b/g, (m) => (/^(?:USD|EUR|GBP|AUD|CAD|JPY|CHF|NZD|SGD)/.test(m) ? m : ' '));
  const all = [...new Set((t.match(/(?<![\w.])\d+(?:\.\d+)?/g) ?? []).map(Number))], used = numbers(String(a.answer)), near = (n: number) => used.has(n) || n < 1 && used.has(Number((n * 100).toPrecision(12))) || n >= 1000 && used.has(n / 1000);
  return { missing: all.filter((n) => !near(n)), of: all.length };
}

export const WANTS = {
  fare: { about: 'the rules of an airline ticket: refund, change, baggage, seat and compensation', more: 'A refund "less a fee" is taken from all that was paid, fare and taxes together, unless the text limits it to the fare.', fields: { refundable: { kind: 'yes_no', what: 'can the passenger get money back' }, change_allowed: { kind: 'yes_no', what: 'are changes allowed' }, change_fee: { kind: 'number', what: 'the fee for a change' }, checked_bags: { kind: 'number', what: 'the number of checked bags in the price' } } },
  returns: { about: 'the return policy of a shop and one purchase', fields: { return_window_days: { kind: 'number', what: 'the length of the return window in days' }, returnable: { kind: 'yes_no', what: 'can this purchase still be returned' } } },
  carrier: { about: 'whether a parcel service can take or deliver one parcel', fields: { serviceable: { kind: 'yes_no', what: 'does the service take this parcel to this place' } } },
  delivery: { about: 'the delivery time that a carrier or a shop promises', more: 'The finding of the program can hold the published days of each service: use the row of the service that the text names, and count from the date in the text. Write each day of the count in "steps".', fields: { transit_days_min: { kind: 'number', what: 'the lowest number of days' }, transit_days_max: { kind: 'number', what: 'the highest number of days' } } },
  sla: { about: 'whether a service level was kept, and the rate that was reached', more: 'A count of cases gives a rate: first take all cases that missed the promise away from the total, then divide by the total, for example "400 - 7 - 13 = 380" and "380 / 400 * 100 = 95". Then compare it with the target of the text.', fields: { measured_pct: { kind: 'number', what: 'the rate that was reached, in percent' }, compliant: { kind: 'yes_no', what: 'was the target met' } } },
  shipment: { about: 'the chance that a shipment comes late, and what to do about it', fields: {} },
  vessel: { about: 'the reported position, speed, course, draught or destination of a ship, and if the report can be right', fields: { speed_knots: { kind: 'number', what: 'the speed in knots' }, destination: { kind: 'words', what: 'the reported destination' }, observed_at: { kind: 'words', what: 'the time of the report' } } },
  sensor: { about: 'the reading of a sensor, and if it is live, in range and signed', fields: { value: { kind: 'number', what: 'the reading' }, unit: { kind: 'words', what: 'its unit' }, observed_at: { kind: 'words', what: 'the time of the reading' }, in_range: { kind: 'yes_no', what: 'is the reading inside the allowed range' } } },
} satisfies Record<string, Want>;

/** Checks whose one field can leave out what the question is about: the field that holds the subject, and what the question is about. */
const today = 'Compare dates and numbers yourself, and show the comparison in "steps".';
export const EXTRA: Record<string, { field: string; want: Want }> = {
  '/obligations': { field: 'contract', want: { about: 'the duties, the dates and the money in a contract, and if they were kept', more: `Answer what the question asks, such as if a duty was met, is late, or still counts. What a party "may" do is a right and no duty, so never list it as a duty. ${today}`, fields: {} } },
  '/packages': { field: 'target', want: { about: 'the security of a piece of code, a program version or a setup', more: 'You may use general knowledge about secure programming to name the weakness and its fix. Do not name a CVE number that is not in the text or in the finding of the program.', cue: /[(){};<>]|=(?!=)|\b(?:eval|password|token|header|port|permission|encrypt\w*|auth\w*|expos\w+)\b/i, fields: {} } },
  '/bot': { field: 'account', want: { about: 'whether an account is run by a program', more: 'Weigh the signs that the text gives: how often it posts, at which hours, the age of the account, followers, equal texts. One sign alone proves nothing.', cue: /\b(?:posts?|tweets?|repl(?:y|ies)|followers?|per (?:day|hour|minute)|created|identical)\b/i, fields: {} } },
  '/ports': { field: 'question', want: { about: 'open network ports: a scan, a policy, a change or a setup that the question describes', more: 'You may use general knowledge about network services to judge the risk and to order the fixes. Compare the ports with the policy or the earlier scan in the text.', cue: /\b\d{1,5}\s*\/\s*(?:tcp|udp)\b|\bports?\b.*\d|\d.*\bports?\b/is, fields: {} } },
  '/facility': { field: 'facility', want: { about: 'the power, the temperature and the state of a data centre or a mining site, from the readings in the question', more: `Say if the readings or the claim can be right. ${today}`, fields: {} } },
  '/ip': { field: 'ip', want: { about: 'the reputation of an IP address and the log lines or reports about it', fields: {} } },
  '/sanctions': { field: 'name', want: { about: 'whether a person or a company is the one on a sanctions list', more: 'Compare the date of birth, the country and the spelling with the entry that the program found. An equal name alone is no match.', fields: {} } },
  '/original': { field: 'content', want: { about: 'whether a text or a statement is genuine, unchanged and supported by the source that the question gives', fields: {} } },
  '/game': { field: 'game', want: { about: 'the result of a game', more: 'The final score comes from the finding of the program. Use it for the answer.', fields: {} } },
  '/event': { field: 'event', want: { about: 'the outcome of an event and the rule that settles it', more: 'The facts come from the finding of the program. If it does not settle the event, say so.', fields: {} } },
  '/vendor': { field: 'vendor', want: { about: 'whether a vendor is real and its details fit together', fields: {} } },
  '/media': { field: 'media_url', want: { about: 'whether a photo or a video is genuine, from the details in the question', fields: {} } },
  '/credit': { field: 'question', want: { about: 'the credit risk of a borrower, from the figures in the question', more: `The base FICO Score and VantageScore run from 300 to 850. The FICO Auto Score and the FICO Bankcard Score run from 250 to 900. ${today}`, fields: {} } },
  '/parcel': { field: 'tracking_number', want: { about: 'the state of a parcel, from the scans and dates in the question', more: today, fields: {} } },
  '/invoice': { field: 'question', want: { about: 'whether a purchase was paid and delivered as ordered', more: today, fields: {} } },
  '/route': { field: 'question', want: { about: 'the best way to carry out a trade, from the quotes, fees and gas in the question', more: 'Calculate the net result of each offer and name the best one. Show each calculation in "steps".', cue: /\d.*\d/s, fields: {} } },
  '/yield': { field: 'question', want: { about: 'the yearly yield of a crypto deposit, from the rates in the question', more: 'APY = (1 + rate / n)^n - 1. Say if a number is a rate without or with compounding.', cue: /\d\s*%/, fields: {} } },
  '/verify': { field: 'question', want: { about: 'whether a blockchain payment arrived as agreed, from the receipt, logs and balances in the question', more: `Check the asset (by its contract if you know it: 0x6B17...1d0F is DAI, 0xA0b8...eB48 is USDC, 0xdAC1...1ec7 is USDT), the amount with the decimals, the recipient, the status and the fee. A balance that rose by the amount less a small fee means that it arrived, if nothing says that the money came from someone else. A transaction that reverted moved no coins, and money of another sender is another payment. Never advise to pay again if the money can have arrived. ${today}`, fields: {} } },
  '/tx': { field: 'question', want: { about: 'what one blockchain transaction did, from the details in the question', more: 'Work out what was received, what was sent back, the fee and the net sum. Fee = gas used * gas price; 1 gwei = 0.000000001 ETH. A comment or a link in a transfer is a claim of the sender and can be a trap.', fields: {} } },
  '/validator': { field: 'question', want: { about: 'the record of a validator, from the stake, rounds, complaints and rewards in the question', more: 'A share is part / total. Voting weight or taking part does not show how many blocks it made. Count only complaints that were upheld as penalties.', fields: {} } },
  '/authentic': { field: 'question', want: { about: 'whether an item or a collectible is genuine, from what the question says', more: 'If the collection itself gives another address for the same number, the item is not part of it, whatever its picture or title says.', fields: {} } },
  '/at-block': { field: 'question', want: { about: 'the state of an account at an old block, from the figures in the question', more: 'A nonce counts sent transactions and not deposits.', fields: {} } },
  '/balance': { field: 'question', want: { about: 'the balance of an account, from the figures in the question', more: 'A name that leads to no wallet has no known balance, which is not zero.', fields: {} } },
  '/gas': { field: 'question', want: { about: 'the cost of transactions, from the figures in the question and the gas price that a program read', more: 'Cost in the coin = gas x gwei / 1000000000. Show each calculation in "steps".', cue: /\d.*\d/s, fields: {} } },
  '/hashprice': { field: 'question', want: { about: 'the income and the cost of mining, from the figures in the question', more: 'Power in kW = TH/s * J/TH / 1000. Show each calculation in "steps".', cue: /\d.*\d/s, fields: {} } },
  '/order': { field: 'question', want: { about: 'whether an invoice fits its purchase order and what was received, from the figures and names in the question', more: 'First the total that was agreed, then the total that was billed with ALL its parts (goods, delivery, tax), each as a sum of its own, and only then compare the two totals. Calculate each line and the total. Name every difference in quantity, price, vendor name or terms, and the sum that is supported and the sum that is disputed.', cue: /\d/, fields: {} } },
  '/ledger': { field: 'question', want: { about: 'whether invoices and ledger entries agree', more: 'Match by the number of the invoice and not by the order. Compare each line first, then the totals, and apply a tolerance to each line if the text says so. Say which lines differ and by how much.', cue: /\d/, fields: {} } },
  '/contract': { field: 'contract', want: { about: 'who controls a smart contract and what a snippet of its code allows', more: 'Name each function with the role that can call it, and say what the snippet leaves unknown. If the code has a weakness, name it first.', cue: /\b(?:function|modifier|onlyOwner|onlyRole|proxy|multisig|require)\b/, fields: {} } },
  '/tx-risk': { field: 'transaction', want: { about: 'the risk of one payment, from the signs in the question', more: 'Name each sign that raises or lowers the risk. Do not call it safe because nothing bad is named.', fields: {} } },
  '/patch': { field: 'patch', want: { about: 'the result of CI runs and the review of a change, from what the question says', more: 'Count each outcome: success, failure, skipped, cancelled, neutral, pending. Skipped, cancelled and neutral are no pass. One failure means not passed. For a diff, say if the change repairs what it should. Never say that you ran it.', cue: /\b(?:succeeded|failed|skipped|cancelled|neutral|success(?:ful)?|pending)\b|^[-+] /im, fields: {} } },
  '/hash': { field: 'indicator', want: { about: 'what is known about a file by its hash, from the lookups in the question', more: 'A lookup that timed out is no clean result. Count clean, flagged and failed lookups apart.', fields: {} } },
  '/stock': { field: 'ticker', want: { about: 'whether a stored share price can be used, from the times and values in the question', more: `The regular US session runs from 9:30 to 16:00 New York time. An old value is a past reading, not a current trade. ${today}`, cue: /\$?\d+\.\d\d\b.*\b\d{1,2}:\d\d\b|\b\d{1,2}:\d\d\b.*\$?\d+\.\d\d\b/s, fields: {} } },
  '/price': { field: 'symbol', want: { about: 'whether a stored crypto price can be used, from the times in the question', more: `A price that is older than the promised time of an update is stale and must not be shown as current. ${today}`, cue: /\b\d{1,2}:\d\d\b.*\b\d{1,2}:\d\d\b/s, fields: {} } },
  '/wash': { field: 'subject', want: { about: 'wash trading in a sample of trades that the question describes', more: 'Count a volume as circular only if it comes back to the same participant. A shared router or equal amounts are no proof. Give the share in percent of the sample.', cue: /\b(?:sample|swaps?|trades?)\b[\s\S]*\b(?:sends?|sold|sells?|bought|buys?)\b[\s\S]*\d/i, fields: {} } },
  '/mail': { field: 'domain', want: { about: 'what mail records in the question do', more: 'SPF allows at most 10 mechanisms that need a DNS lookup, and nested includes count. "-all" means fail, "~all" soft fail. DMARC p=none only watches, quarantine sends to spam, reject refuses. SPF checks the sender of the envelope and not the visible "From". A message passes DMARC if SPF or DKIM passes and that domain fits the visible "From"; so a mail that fails SPF still passes with a fitting DKIM signature. The receiver follows a policy as a request and may decide otherwise, so never say that every message will be refused. No DKIM selector was given means that DKIM was not checked, not that it is missing. Too many lookups end the check with a permanent error (permerror). Show the count in "steps".', cue: /v=(?:spf1|DMARC1)|\binclude\b/i, fields: {} } },
  '/sla': { field: 'service', want: { about: 'whether a service level was met, from the figures in the question', more: 'Uptime % = 100 * (total - bad) / total. Weigh a partial outage only if the text says so. Compare the unrounded value with the target.', cue: /\d.*\d/s, fields: {} } },
  '/temperature': { field: 'location', want: { about: 'what can be said about a temperature, from the readings in the question', more: 'A model value is no measurement. A far or old reading does not describe the place.', cue: /\d.*\d/s, fields: {} } },
  '/air': { field: 'location', want: { about: 'the air quality at a place, from the readings in the question', more: 'Two sensors are too few for a sure value. US AQI 0 to 50 is Good, 51 to 100 Moderate.', cue: /\bAQI\b.*\d|\d.*\bAQI\b/is, fields: {} } },
  '/scan': { field: 'url', want: { about: 'the risk of a web link, from the signs in the question', more: 'A very young domain, a spelling near a known brand and a request for a login or a payment raise the risk. No hit on a list does not clear a new page.', fields: {} } },
  '/lock': { field: 'booking', want: { about: 'which parts of a booking are fixed, and until when', more: `The seat and the fare can have two different ends. Turn named zones into UTC (Tokyo is UTC+9). Say what is still protected, what has lapsed and by how much. ${today}`, cue: /\b\d{1,2}:\d\d\b/, fields: {} } },
  '/crossing': { field: 'question', want: { about: 'whether the state of one blockchain arrived on another one', more: 'Compare the hashes, block numbers and amounts of the text character by character. In CCTP version 1 the call usedNonces gives 1 for a message that was received and 0 for one that was not. A transfer of several assets or a call after the message can still fail alone.', fields: {} } },
};
