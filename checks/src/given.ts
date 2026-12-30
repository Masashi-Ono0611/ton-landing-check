import { clean, type Answer } from './errors.ts';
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
  const facts = [...new Set((r.facts as unknown[]).map(str))].filter((f) => f.length > 2 && places(text, f).length).slice(0, 5), answer = clean(str(r.answer), 600), steps = (Array.isArray(r.steps) ? r.steps : []).map(str).filter(Boolean).slice(0, 4).map((s) => clean(s, 160));
  if (!facts.length || !answer) return 'unproved';
  // "70 dollars plus 45 more is 115": the sum or the difference of two numbers of the text needs no written step.
  const base = (tidy(text).match(/\d+(?:\.\d+)?/g) ?? []).map(Number).slice(0, 80), simple = (n: number) => base.some((x, i) => base.some((y, k) => i !== k && (Math.abs(x + y - n) < 1e-6 || Math.abs(x - y - n) < 1e-6)));
  // A number must stand in the question or in our own finding, or come out of a calculation that we repeated.
  const known = numbers(`${text} ${a.answer}`); for (const n of between(text)) known.add(n); const made: number[] = []; for (const s of steps) { const v = worked(s, known, (n) => base.some((x, i) => base.some((y, k) => i !== k && Math.abs(x + y - n) < 1e-6))); if (v !== null) { known.add(v); made.push(v); if (/[*x×]\s*100\b/.test(s)) known.add(100); } }
  const said = `${answer} ${steps.join(' ')}`;
  // "95%, 3 points below 98%": the gap between a rate that we repeated and a number of the text.
  for (const m of said.matchAll(/(\d+(?:\.\d+)?)[\s-]*(?:percentage |percent )?points?\b/gi)) if (made.some((x) => base.some((y) => Math.abs(Math.abs(x - y) - Number(m[1])) < 0.01))) known.add(Number(m[1]));
  if ([...numbers(said)].some((n) => !known.has(n) && !simple(n)) || [...said.matchAll(/["“]([^"”]{8,})["”]/g)].some((m) => !places(text, m[1]!).length)) return 'unproved';
  const decided = r.decided === true, out: Record<string, unknown> = {};
  for (const [k, f] of Object.entries(want.fields)) { const v = r[k]; if (f.kind === 'number' ? typeof v === 'number' && (known.has(v) || simple(v)) : f.kind === 'yes_no' ? typeof v === 'boolean' && decided : str(v)) out[k] = f.kind === 'words' ? clean(str(v), 200) : v; }
  return { ...a, ...out, status: decided ? 'from_your_facts' : 'facts_not_enough', basis: 'the facts in the question, not checked at the source', facts, steps, first_finding: a.status, source: `A language model (Cloudflare Workers AI) on the facts of the question; each quoted fact stands in it${a.source && a.source !== 'none' ? `. Also: ${a.source}` : ''}`,
    answer: `${answer}${/[.!?]$/.test(answer) ? '' : '.'}${steps.length ? ` Steps: ${steps.map((s) => s.replace(/[.;]+$/, '')).join('; ')}.` : ''} This rests on what your question says (${list(facts.map((f) => `"${clean(f, 120)}"`))}). We did not check these facts at the source.` };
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
  '/obligations': { field: 'contract', want: { about: 'the duties, the dates and the money in a contract, and if they were kept', more: `Answer what the question asks, such as if a duty was met, is late, or still counts. ${today}`, fields: {} } },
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
  '/credit': { field: 'question', want: { about: 'the credit risk of a borrower, from the figures in the question', more: today, fields: {} } },
  '/parcel': { field: 'tracking_number', want: { about: 'the state of a parcel, from the scans and dates in the question', more: today, fields: {} } },
  '/invoice': { field: 'question', want: { about: 'whether a purchase was paid and delivered as ordered', more: today, fields: {} } },
  '/route': { field: 'question', want: { about: 'the best way to carry out a trade, from the quotes, fees and gas in the question', more: 'Calculate the net result of each offer and name the best one. Show each calculation in "steps".', cue: /\d.*\d/s, fields: {} } },
  '/yield': { field: 'question', want: { about: 'the yearly yield of a crypto deposit, from the rates in the question', more: 'APY = (1 + rate / n)^n - 1. Say if a number is a rate without or with compounding.', cue: /\d\s*%/, fields: {} } },
  '/crossing': { field: 'question', want: { about: 'whether the state of one blockchain arrived on another one', more: 'Compare the hashes, block numbers and amounts of the text character by character.', fields: {} } },
};
