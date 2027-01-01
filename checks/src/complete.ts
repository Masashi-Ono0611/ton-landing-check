import { clean, type Answer } from './errors.ts';
import { repeated, units } from './again.ts';
import { between, numbers } from './given.ts';
import { FENCE, places, rows, Silent, Spent, str, type Ask } from './reader.ts';

/*
 * The last step of an answer. A question often asks for two or three things, and our code answers the first one and holds the data for the others.
 * A model names what is still open and answers it from the data that we already read. Code repeats each sum, and a number that stands nowhere stops the addition.
 * The first answer always stays as it is: this step only puts a sentence in front of it.
 */
const SKIP = new Set(['/write', '/rewrite', '/code', '/translate', '/embed', '/grammar', '/extract', '/keywords', '/classify', '/picture', '/reply', '/entities', '/summary', '/synthesis', '/answer', '/caption', '/voice', '/speech', '/detect', '/rate', '/fulfilled', '/news', '/headlines']);
const DEAD = /^(?:not_checked|source_not_available|no_input|nothing_to_check|not_found|none_found|facts_not_enough)$/;
/** The words of a second thing to do: one more question, a sum, a limit, or an explanation. */
const MORE = /\?[\s\S]*\?|,?\s+(?:and|or|but|then|also)\s+(?:(?:by|at|for|in|on|from|to|with)\s+)?(?:what|which|how|who|whose|when|where|why|whether|is|are|was|were|does|do|did|has|have|can|could|should|would|will|give|state|explain|show|list|name|tell|identify|calculate|compare|include|report|say|quote|separate|distinguish|note)\b|\bhow (?:many|much|far|long|old)\b|\b(?:percent\w*|difference|ratio|share|average|total|combined|exceed\w*|enough|threshold|limit|margin|at least|at most|more than|less than|fewer than|below|above|explain|including|excluding|instead of|rather than|assuming|only)\b/i;
export const open_ = (path: string, question: string, a: Answer) => !SKIP.has(path) && !DEAD.test(a.status) && question.length <= 3000 && (question.length >= 110 || question.length >= 50 && MORE.test(question)) && !!a.answer;

/** Each value that we read, without the sentence, the links and the time of the answer: with a time in it, the same question would never be the same call. */
export const facts = (a: Answer, more = ''): string => {
  const { answer: _, source: __, held, basis: ___, as_of: ____, ...rest } = a as Record<string, unknown>;
  return clean(`${typeof held === 'string' ? `${held} ` : ''}${more} ${JSON.stringify(rest).replace(/"https?:[^"]*",?/g, '')}`, 6500);
};
const even = (t: string) => t.replace(/[‐-―−]/g, '-').replace(/[\u00a0\u2009\u202f]/g, ' ').replace(/(\d),(?=\d{3}(?!\d))/g, '$1');

export async function complete(path: string, question: string, a: Answer, ask: Ask, more = ''): Promise<Answer> {
  const { held: _, ...own } = a as Answer & { held?: unknown }; if (!open_(path, question, a)) return own as Answer;
  const data = facts(a, more); let r: Record<string, unknown>;
  try {
    r = await ask(`A program answered the question in the text from data that it read. Find each thing that the question asks for and that the answer does NOT state, and answer that thing from the data. ${FENCE} Form: {"parts":[{"asked":"","stated":""}],"missing":[{"asked":"","steps":[""],"say":""}]}.
"parts": first split the question into each separate thing that it asks for, also each "and", each condition and each request to compare or explain. "stated": the words of the answer that state it, copied, at most 12 words, or "" when the answer does not state it. "missing": only the parts with an empty "stated".
"asked": the words of the question that ask for it, copied exactly, 3 to 15 words. "steps": each calculation as a full equation with plain numbers, such as "3000 + 7000 = 10000" or "900 / 10000 = 9%", or an empty list. "say": one or two full sentences with the direct result, at most 45 words, in the language of the question. At most 2 entries.
Rules: An empty list is the right result when the answer states each thing, also when it does so further down or in other words. Use only the question, the answer and the data: no knowledge of your own about a named company, place, person or product, and never invent a number, a date or a name. When the data does not hold it, leave it out. Never repeat or correct what the answer says, and never say that something is missing. A limit in the question is not a measured value.
ANSWER OF THE PROGRAM: ${clean(a.answer, 2600)}
DATA OF THE PROGRAM: ${data}`, question, 'missing', 'strong');
  } catch (e) { if (e instanceof Spent || e instanceof Silent) return own as Answer; throw e; }
  const said: string[] = [], text = even(`${a.answer} ${data}`), before = new Set(words(`${a.answer} ${question}`)), shown = numbers(even(`${a.answer} ${question}`)), read = numbers(text), asked_ = numbers(even(question)), held_ = new Set(words(data)), all_ = `${question} ${a.answer} ${data}`.toLowerCase();
  for (const m of rows(r.missing).slice(0, 2)) {
    const asked = str(m.asked), say = plainly(clean(str(m.say), 420)), steps = (Array.isArray(m.steps) ? m.steps : []).map((s) => bare(even(str(s)))).filter(Boolean).slice(0, 5);
    if (asked.length < 6 || say.length < 8 || !places(question, asked).length || /\b(?:not (?:available|provided|given|stated|specified|included|in the data)|no data|does not (?:state|say|include|provide|specify)|unknown|cannot|missing|already|the program|the data|(?:the|this) answer|provided)\b/i.test(say)) continue;
    // Two verdicts in one answer contradict each other.
    if (/^(?:yes|no)\b/i.test(say) && /^(?:yes|no)\b/i.test(a.answer)) continue;
    // A thing that did not happen is the easiest thing to make up: a final "with no extra time" had extra time.
    if (/\b(?:no|not|never|without|none|neither|nor|nothing|nobody|absent|lacks?)\b|n't\b/i.test(say)) continue;
    // A new sentence needs a value of ours in it: a number that we read or worked out, and not one that only the question names. "The chance is 30%" can be the limit of the user.
    // Without such a number its words must stand in our data. Names must do so in any case.
    const made = new Set(steps.flatMap((x) => [...numbers(x.split('=').at(-1) ?? '')])), ours = [...numbers(even(say))].filter((n) => !shown.has(n) && (read.has(n) || made.has(n) || [...made].some((x) => near(x, n)))), w = words(say), fresh = w.filter((x) => !before.has(x));
    if (!ours.length && (!fresh.length || fresh.length * 2 < w.length || fresh.some((x) => !held_.has(x)))) continue;
    if ([...say.matchAll(/(?<=\S\s)["“(]?(\p{Lu}[\p{L}\d]{2,})/gu)].some((m) => !all_.includes(m[1]!.toLowerCase()))) continue;
    if ([...numbers(even(say))].some((n) => asked_.has(n) && !read.has(n) && !made.has(n)) && !ours.length) continue;
    const known = numbers(`${even(question)} ${text}`); for (const n of units(`${question} ${a.answer}`)) known.add(n); for (const n of between(question)) known.add(n); if (path === '/hashprice') for (const n of [...known]) { known.add(Number((n / 1000).toPrecision(12))); known.add(Number((n * 1000).toPrecision(12))); }
    const have = repeated(steps.join('\n'), known); if (!have || !repeated(even(say), have)) continue;
    const all = [...have]; if ([...numbers(even(say))].some((n) => !have.has(n) && !all.some((x) => near(x, n) || near(x * 100, n)))) continue;
    said.push(`${say}${/[.!?]$/.test(say) ? '' : '.'}${steps.length ? ` (${steps.map(plainly).join('; ')})` : ''}`.replace(/\. \((.*)\)$/, ' ($1).'));
  }
  return (said.length ? { ...own, added: said, answer: `${said.join(' ')} ${a.answer}` } : own) as Answer;
}
/** Plain hyphens and spaces, and "60%" in one piece. */
const plainly = (s: string) => s.replace(/[‐‑]/g, '-').replace(/[\u00a0\u2009\u202f]/g, ' ').replace(/(\d) %/g, '$1%');
/** "64.6 sat/TH/day * 350 TH": the slash of a unit divides nothing. */
const bare = (s: string) => s.replace(/(?<=\d\s?)(?:[a-z]+(?:\/[a-z]+)+)\b/gi, '').replace(/\s{2,}/g, ' ');
/** Words that carry nothing by themselves. */
const SMALL = /^(?:only|also|both|each|this|that|these|those|they|them|with|from|into|have|were|been|will|would|than|then|such|same|other|which|while|there|their|about)$/;
const words = (s: string) => (s.toLowerCase().match(/\p{L}{4,}/gu) ?? []).filter((x) => !SMALL.test(x)).map((x) => x.replace(/(?:ing|ed|es|s)$/, ''));
/** The same number, rounded to the places that the sentence shows. */
const near = (x: number, n: number) => { const p = /\.(\d+)$/.exec(String(n))?.[1]?.length ?? 0; return (p > 0 || Math.abs(x) >= 10) && !Number.isInteger(x) && Math.abs(x - n) <= 0.5001 * 10 ** -p; };

/** Gives up on a slow last step: the caller then gets the first answer. */
export const within = <T>(work: Promise<T>, ms: number): Promise<T> => { let t: ReturnType<typeof setTimeout>; return Promise.race([work, new Promise<never>((_, no) => { t = setTimeout(() => no(new Error(`no last step in ${ms} ms`)), ms); })]).finally(() => clearTimeout(t)); };
