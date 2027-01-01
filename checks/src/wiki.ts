import { shape } from './many.ts';
import { passage } from './told.ts';
import { clean, type Answer } from './errors.ts';
import { grab, grabWiki, list, plain } from './get.ts';
import { broken, FENCE, input, quota, quoted, rows, str, type Ask } from './reader.ts';
import { cited, end, low, MODEL, now, numbersOff } from './words.ts';

/*
 * "True" from the memory of a model is not a check. Here the words that decide must stand in a page of Wikipedia that anybody can open.
 */
/** Sentences. "U.S. Ambassador", "Dr. Smith" and "J. R. Smith" are no ends. */
export const inSentences = (t: string): string[] => t.split(/(?<=[.!?]["”)]?)(?<!(?:\b\p{Lu}|\b(?:Mr|Mrs|Ms|Dr|St|No|vs|Jr|Sr|Inc|Ltd|Co|Corp|Prof|Gen|Gov|Lt|Col|Mt|Ft|ca|approx|e\.g|i\.e|lit|[Rr]ev))\.)\s+(?=[\p{Lu}\d"“(])|\n+/u);
type Page = { title: string; url: string; text: string; edited?: string; /** the first sentences of the page, where most facts about its subject stand */ start?: string };
export type Read = (searches: string[], about: string) => Promise<Page[]>;
const API = 'https://en.wikipedia.org/w/api.php?format=json&formatversion=2&';
const SKIP = new Set('the a an of in on at to for and or is are was were be been do does did has have had it its this that with by from as true false claim verify check who what when where which how many much'.split(' '));
const words = (s: string) => plain(s).split(' ').filter((w) => (w.length > 2 || /\d/.test(w)) && !SKIP.has(w));
/** The sentences of a page that share the most words with the question, each with the one after it, in the order of the page. A rare word counts more. */
export function passages(text: string, about: string, room: number, least = 21): string {
  const all = inSentences(text.replace(/\n+==+ (?:See also|References|External links|Further reading|Notes) ==+[\s\S]*$/, '')).map((s) => s.trim()).filter((s) => s.length >= least && !s.startsWith('=='));
  const want = [...new Set(words(about))], sets = all.map((s) => new Set(words(s))), rare = new Map(want.map((w) => [w, Math.log(1 + all.length / (1 + sets.filter((s) => s.has(w)).length))]));
  const order = all.map((_, i) => ({ i, score: want.reduce((n, w) => n + (sets[i]!.has(w) ? rare.get(w)! : 0), 0) + (i < 3 ? 1.5 : 0) })).sort((a, b) => b.score - a.score || a.i - b.i), keep = new Set<number>(); let used = 0;
  for (const { i, score } of order) for (const k of [i, i + 1]) { if (score <= 0 || keep.has(k) || !all[k] || used + all[k].length > room) continue; keep.add(k); used += all[k].length + 1; }
  return [...keep].sort((a, b) => a - b).map((i) => all[i]).join('\n');
}
export const wikipedia: Read = async (searches, about) => {
  const found = await Promise.all(searches.slice(0, 3).map(async (s) => (await grabWiki<{ query?: { search?: { pageid: number; title: string }[] } }>(`${API}${new URLSearchParams({ action: 'query', list: 'search', srsearch: s, srlimit: '3', srprop: '' })}`, 6))?.query?.search ?? []));
  // The best page of each search first, then the second ones.
  const ids = [...new Set([0, 1, 2].flatMap((n) => found.flatMap((f) => (f[n] ? [f[n]!.pageid] : []))))].slice(0, 4);
  const got = await Promise.all(ids.map(async (id) => (await grabWiki<{ query?: { pages?: { title: string; extract?: string; revisions?: { timestamp?: string }[] }[] } }>(`${API}${new URLSearchParams({ action: 'query', pageids: String(id), prop: 'extracts|revisions', rvprop: 'timestamp', explaintext: '1' })}`, 6))?.query?.pages?.[0]));
  return got.flatMap((p) => (p?.extract ? [{ ...(p.revisions?.[0]?.timestamp ? { edited: p.revisions[0].timestamp.slice(0, 10) } : {}), title: p.title, url: `https://en.wikipedia.org/wiki/${encodeURIComponent(p.title.replace(/ /g, '_'))}`, text: passages(p.extract, about, 2600), start: inSentences(p.extract.split(/\n==/)[0]!).map((x) => x.trim()).filter((x) => x.length > 20).slice(0, 16).join('\n').slice(0, 3200) }] : [])).filter((p) => p.text);
};
const shelf = (pages: Page[]) => pages.map((p, i) => `PAGE ${i + 1}: ${p.title}\n${p.text}`).join('\n\n');
type Proof = { page: string; url: string; words: string; side: string };
function proofs(pages: Page[], v: unknown): { ok: Proof[]; dropped: number } {
  let dropped = broken(v); const seen = new Set<string>();
  const ok = rows(v).flatMap((e) => {
    const first = pages[Number(e.page) - 1], page = [first, ...pages].find((p) => p && cited(p.text, str(e.words))), w = page ? cited(page.text, str(e.words)) : null;
    if (!page || !w || w.length < 12) { dropped++; return []; }
    if (seen.has(w)) return []; seen.add(w);
    return [{ page: page.title, url: page.url, words: clean(w, 300), side: str(e.side) }];
  });
  return { ok, dropped };
}
const SEARCHES = '"searches": two or three short searches for the English Wikipedia that would find the page with the facts: first the name of the main person, place or thing alone, then the subject with the disputed point. In English.';
const today = () => new Date().toISOString().slice(0, 10);
const show = (l: Proof[]) => l.slice(0, 3).map((e) => `${quoted(e.words, 220)} (${e.page})`).join('; ');

export const factcheck = (q: { claim: string }, ask: Ask, read: Read = wikipedia): Promise<Answer> => quota(async () => {
  const text = input(q.claim, 'claim');
  const p = await ask(`You prepare a fact check. ${FENCE} Form: {"claim":"","kind":"","searches":[""]}.
"claim": the one statement that is to be checked, as a full sentence without the request around it. "kind": "fact" if evidence can decide it, "opinion" for a matter of taste or a value, "future" for something that has not happened yet, "private" if only the parties can know it, "none" if there is no claim. ${SEARCHES}`, text, 'searches', 'low');
  const claim = clean(str(p.claim), 400) || clean(text, 400), kind = str(p.kind), base = { claim, as_of: now() };
  if (['opinion', 'future', 'private', 'none'].includes(kind)) return { ...base, status: 'not_checkable', verdict: 'not_checkable', reasoning: `This is ${{ opinion: 'an opinion', future: 'about the future', private: 'something that only the parties can know', none: 'not a claim' }[kind]}, so no source can decide it.`, evidence: [], sources: [], source: MODEL, answer: `Not checkable: ${quoted(claim, 160)} is ${{ opinion: 'an opinion or a value, and not a fact', future: 'about the future', private: 'something that only the parties can know', none: 'not a claim' }[kind]}. ${kind === 'none' ? 'Send one statement that can be true or false.' : 'We do not give it a "true" or "false".'}` };
  const pages = await read(rowsOf(p.searches, claim), claim), source = `English Wikipedia (CC BY-SA 4.0), read now; ${MODEL} compares, and each quote must stand in the page`;
  const none = (why: string): Answer => ({ ...base, status: 'not_proven', verdict: 'unproven', reasoning: why, evidence: [], sources: pages.map((x) => x.url), source, answer: `Not proven: ${quoted(claim, 160)}. ${why} That does not make it false. ${pages.length ? `Pages that we read: ${list(pages.map((x) => x.title))}.` : ''}`.trim() });
  if (!pages.length) return none('We found no page of Wikipedia about it.');
  const r = await ask(`You check a claim against pages. Today is ${today()}. ${FENCE} Form: {"evidence":[{"page":1,"words":"","side":""}],"verdict":"","reason":""}.
"evidence": sentences of the pages that decide the claim, at most 4, copied exactly. "side": "for" or "against"; "mixed" needs one of each. "verdict": "true" if the pages show all of it, "false" if they show that it is wrong, "mixed" if a part is right and a part is wrong or it leaves out something that changes the meaning, "unproven" if the pages do not decide it. Compare numbers and dates exactly, but a rounded number is right. "Causes", "always" and "only" need evidence for just that. Do not use your own knowledge for the verdict. "reason": at most 45 words, with the right fact if the claim is wrong.`, `CLAIM: ${claim}\n\n${shelf(pages)}`, 'evidence', 'think');
  const { ok, dropped } = proofs(pages, r.evidence), said = str(r.verdict), fits = said === 'true' ? ok.some((e) => e.side === 'for') : said === 'false' ? ok.some((e) => e.side === 'against') : said === 'mixed' && ['for', 'against'].every((x) => ok.some((e) => e.side === x));
  if (!fits) return { ...none(ok.length ? 'The pages speak of it, but they do not decide it.' : 'The pages that we read do not decide it.'), evidence: ok, dropped };
  const reason = clean(str(r.reason), 420), sources = [...new Set(ok.map((e) => e.url))];
  return { ...base, status: 'checked', verdict: said, reasoning: reason, evidence: ok, sources, dropped, source,
    answer: `${{ true: 'True', false: 'False', mixed: 'Partly true' }[said]}: ${quoted(claim, 160)}. ${end(reason)}. Evidence: ${show(ok)}. Sources: ${sources.join(' , ')} . Wikipedia can be wrong or out of date, so open the page before a decision that costs money.` };
}, { verdict: null, reasoning: null, sources: null });
const rowsOf = (v: unknown, spare: string) => { const l = (Array.isArray(v) ? v : []).map((s) => clean(str(s), 120)).filter(Boolean); return l.length ? l : [clean(spare, 120)]; };

/** Three kinds of answers, and each one says which it is: from the text that came with the question, from a page, or by reasoning alone. */
export const answer = (q: { question: string }, ask: Ask, read: Read = wikipedia): Promise<Answer> => quota(async () => {
  const text = input(q.question, 'question');
  const p = await ask(`You prepare an answer to a question. Today is ${today()}. ${FENCE} Form: {"basis":"","answer":"","brief":"","words":"","steps":"","searches":[""]}.
First see if the question brings its own passage, a context or data that the answer must be read from. A question alone is not a passage. "basis": "text" if there is such a passage and the answer stands in it or follows from it; "missing" if there is such a passage and it does not give the answer; "logic" if it needs only calculation, logic or the meaning of a word; a question for a person, a place, a date, an event or a figure of the real world is never "logic", it is "facts", even if you know the answer; "live" if it needs a price, a score, the weather, news or another value of this moment; "facts" for a fact about the world. For "text" and "logic": "answer" in at most 70 words, "brief" the answer alone in at most 12 words, "steps" the calculation or the reasoning in at most 50 words. For "text": "words" the part of the text that shows it, copied exactly. For "facts" leave these empty and give "searches"; for every other basis "searches" is []. If the passage contradicts itself on the point that is asked, say that first in "answer", with both values. ${SEARCHES}`, text, 'searches', 'strong');
  const basis = str(p.basis), base = { as_of: now() }, say = clean(str(p.answer), 700), brief = clean(str(p.brief), 120) || null, steps = clean(str(p.steps), 400);
  if (basis === 'live') return { ...base, status: 'needs_live_data', brief: null, basis, quotes: [], sources: [], source: 'none', answer: 'Not answered: this needs a value of this moment, and this service reads only the text of the question and Wikipedia. An old value would look right and be wrong.' };
  // The model can take the question itself for a passage. Then the answer is looked up like any other fact.
  if (basis === 'missing' && hasPassage(text)) return { ...base, status: 'not_in_text', brief: 'The text does not say it.', basis, quotes: [], sources: [], source: MODEL, answer: `The text that you gave does not answer this.${say ? ` ${end(say)}.` : ''} We do not fill the gap with a guess.` };
  if (basis === 'text' && say) {
    const w = cited(text, str(p.words)); if (w && w.length > 3) return { ...base, status: 'answered', brief, basis: 'given_text', quotes: [clean(w, 300)], sources: ['the text in the question'], source: `${MODEL}; the quote must stand in the given text`, answer: `${end(say)}. The text says: ${quoted(w, 300)}.${steps ? ` How: ${end(steps)}.` : ''} This rests on your text only; we did not check if the text is right.` };
    // An order of steps or a sum follows from more than one place of the text. Each name in it must still stand there.
    const bits = str(p.words).split(/(?<=[.;!?])\s+|\s*(?:\.\.\.|…|\|)\s*/).map((x) => cited(text, x)).filter((x): x is string => !!x && x.length > 8);
    // A new number needs a sum behind it that shows it.
    const fresh = (say.match(/\d[\d,.]*\d|\d/g) ?? []).filter((n) => !text.replace(/,/g, '').includes(n.replace(/,/g, ''))), sum = fresh.every((n) => steps.replace(/,/g, '').includes(n.replace(/,/g, '')) && /[-+*×÷/=−]|\b(?:plus|minus|times|sum|difference|divided)\b/i.test(steps));
    // "12 + 0 = 99" shows a sum that is wrong: then nothing of it is said.
    const wrong = [...steps.replace(/(\d),(?=\d{3}\b)/g, '$1').matchAll(/(?<![\d.)*×÷/+−-] ?)(\d+(?:\.\d+)?)\s*([-+*×÷/−])\s*(\d+(?:\.\d+)?)\s*=\s*(\d+(?:\.\d+)?)(?![\d%])/g)].some((m) => { const x = Number(m[1]), y = Number(m[3]), z = m[2] === '+' ? x + y : /[-−]/.test(m[2]!) ? x - y : /[*×]/.test(m[2]!) ? x * y : x / y; return Math.abs(z - Number(m[4])) > Math.max(0.02 * Math.abs(z), 0.01); });
    if (steps && sum && !wrong && (bits.length || !strangers(say, text).some((n) => /\p{L}{3}/u.test(n)))) return { ...base, status: 'answered', brief, basis: 'given_text', quotes: bits.map((x) => clean(x, 200)).slice(0, 4), sources: ['the text in the question'], source: `${MODEL}, by reasoning from the given text`, answer: `${end(say)}. How: ${end(steps)}.${bits.length ? ` The text says: ${bits.slice(0, 4).map((x) => quoted(x, 160)).join(' and ')}.` : ''} This rests on your text only; we did not check if the text is right.` };
    return { ...base, status: 'not_shown', brief: null, basis: 'given_text', quotes: [], sources: [], source: MODEL, answer: 'Not answered: the model gave an answer, but the words that should show it do not stand in your text. Ask again, or ask for one point at a time.' };
  }
  // "5 buses? Wait, correct: 8": a model that changes its mind inside its answer is asked once more, and then nothing of the first answer is said.
  if (basis === 'logic' && /\b(?:wait|hold on|let me (?:re|correct)|actually,? no|correction|oops)\b|\?\s*(?:no|wait)\b/i.test(`${say} ${steps}`)) { const again = await ask(`Work out the answer to this question step by step. ${FENCE} Form: {"answers":[{"steps":"","check":"","answer":""}]}. "answers": exactly one entry. "steps": the calculation, without second thoughts. "check": the same result tested against the next smaller and the next larger value. "answer": the final result in at most 50 words, and it must be the result of the steps.`, text, 'answers', 'strong'), once = rows(again.answers)[0] ?? {}, s2 = clean(str(once.steps), 400), a2 = clean(str(once.answer), 500); if (!a2 || !s2 || /\b(?:wait|hold on|actually,? no|oops)\b/i.test(`${s2} ${a2}`) || strangers(a2, text).some((n) => /\p{L}{3}/u.test(n))) return { ...base, status: 'not_shown', brief: null, basis: 'reasoning', quotes: [], sources: [], source: MODEL, answer: 'Not answered: the model gave two different results. Ask again.' }; return { ...base, status: 'answered', brief: null, basis: 'reasoning', quotes: [], sources: [], source: `${MODEL}, by reasoning alone`, answer: `${end(a2)}. How: ${end(s2)}. This is reasoning of a language model without a source.` }; }
  // A name that the question does not have comes from the memory of the model, so it needs a page.
  if (basis === 'logic' && say && !strangers(say, text).some((n) => /\p{L}{3}/u.test(n))) return { ...base, status: 'answered', brief, basis: 'reasoning', quotes: [], sources: [], source: `${MODEL}, by reasoning alone`, answer: `${end(say)}.${steps ? ` How: ${end(steps)}.` : ''} This is reasoning of a language model without a source.` };
  const source = `English Wikipedia (CC BY-SA 4.0), read now; ${MODEL} writes, and each quote must stand in the page`, begun = Date.now(), pages = await read(rowsOf(p.searches, text), text), first = await fromPages(text, pages, ask, source, 'page of Wikipedia');
  if (first.status === 'answered' || Date.now() - begun > 12_000) return first;
  // Often the fact stands on a page about the event and not on the page of the place or the person.
  const again = await ask(`A question was not answered by the pages that were read first. ${FENCE} Form: {"searches":[""]}. "searches": three other titles of pages of the English Wikipedia that would hold the fact, for example the history of the thing, the event, the law or the person behind it.`, `QUESTION: ${text}\n\nREAD ALREADY: ${pages.map((x) => x.title).join('; ') || 'nothing'}`, 'searches', 'low');
  const more = (await read(rowsOf(again.searches, text), text)).filter((x) => !pages.some((y) => y.url === x.url));
  return more.length ? fromPages(text, more, ask, source, 'page of Wikipedia') : first;
}, { brief: null, quotes: null, sources: null });
/** Only one sentence that is itself the question brings surely no text of its own. */
const hasPassage = (t: string) => !/^[^.!?:;"\u201c\n]{8,220}\?$/.test(t.trim()) || /\b(?:context|passage|paragraph|document|article|excerpt|notes?|text|data|table|based on|according to|given)\b/i.test(t);
async function fromPages(text: string, pages: Page[], ask: Ask, source: string, kind: string): Promise<Answer> {
  const base = { as_of: now() };
  const none: Answer = { ...base, status: 'not_found', brief: null, basis: 'pages', quotes: [], sources: pages.map((x) => x.url), source, answer: `Not answered: ${pages.length ? `the pages that we read (${list(pages.map((x) => x.title))}) do not give it` : `we found no ${kind} about it`}. We do not answer from the memory of a model, because nobody could check it.` };
  if (!pages.length) return none;
  const r = await ask(`You answer a question from pages. Today is ${today()}. ${FENCE} Form: {"evidence":[{"page":1,"words":""}],"answer":"","brief":"","open":""}.
"evidence": the sentences or table rows of the pages that carry the answer, at most 4, each copied exactly from one line, without "..." and without joining lines. "answer": at most 80 words, only what these sentences show. "brief": the answer alone in at most 12 words. "open": a part of the question that the pages do not answer, or "". If the pages speak of the thing but give no formal definition, or answer only one part, "answer" says what they do say, and "open" names the gap. What the pages say of a test network is true of the test network only: never give it as the main network or the foundation, and name the gap. If they do not answer it at all, "answer" is "". Do not add your own knowledge.`, `QUESTION: ${text}\n\n${shelf(pages)}`, 'evidence', 'strong');
  const { ok, dropped } = proofs(pages, r.evidence), out = clean(str(r.answer), 800);
  if (!ok.length || !out) return { ...none, dropped };
  const stray = numbersOff(out, ok.map((e) => e.words).join(' '))[0].filter((n) => n.length > 1), open = clean(str(r.open), 200), sources = [...new Set(ok.map((e) => e.url))];
  return { ...base, status: 'answered', brief: clean(str(r.brief), 120) || null, basis: 'pages', quotes: ok.map((e) => e.words), sources, not_answered: open || null, dropped, source,
    answer: `${end(out)}. Evidence: ${show(ok)}. Sources: ${sources.join(' , ')} .${open ? ` Not answered by the pages: ${end(open)}.` : ''}${stray.length ? ` Take care: ${list(stray)} ${stray.length === 1 ? 'does' : 'do'} not stand in the quotes; it can be calculated or wrong.` : ''}` };
}


const NAMES = /(?<=[\p{Ll}\d,;:)] )\p{Lu}[\p{L}\d&.-]*(?: \p{Lu}[\p{L}\d&.-]*)*/gu;
/** Numbers and names of a summary that the text does not have. These are what a reader takes over without a look at the text. */
export function strangers(summary: string, text: string): string[] {
  // German writes every noun with a capital, so there only a group of two or more counts as a name.
  const least = german(text) ? 2 : 1, nums = numbersOff(summary, text)[0].filter((n) => !low(text).includes(n)), all = ` ${plain(text)} `;
  return [...new Set([...nums, ...[...summary.matchAll(NAMES)].map((m) => m[0].replace(/[.,]+$/, '')).filter((n) => n.split(' ').length >= least && !all.includes(` ${plain(n).slice(0, Math.max(4, plain(n).length - 3))}`) && !plain(n).split(' ').every((w) => all.includes(` ${w} `)))])];
}
const german = (t: string) => (t.match(/(?<!\p{L})(?:der|die|das|und|nicht|mit|ist|den|dem|von|vom|auf|wird|im|es|ein|eine)(?!\p{L})/giu)?.length ?? 0) >= 4;
/** Sentences; "17. Februar", "Mr. Smith" and "No. 4" do not end one. */
export const sentences = (t: string) => t.split(/(?<=(?<!(?<!\p{L})(?:Mr|Mrs|Ms|Dr|Prof|St|No|Nr|ca|approx|vs|e\.g|i\.e|\p{Lu}))[.!?])(?<!(?<!\d)\d{1,2}\.(?=\s+(?:\p{Ll}|\d|Jan|Feb|M[aä]r|Apr|Mai|Jun|Jul|Aug|Sep|Okt|Nov|Dez|Jh)))\s+/u);
export const summarize = (q: { text: string }, ask: Ask): Promise<Answer> => quota(async () => {
  const text = input(q.text, 'text'), bare = passage(text), tell = (x: string) => ask(`You summarize a text for a busy reader. ${FENCE} Form: {"summary":"","points":[{"says":"","words":""}],"left_out":{"says":"","words":""},"only_request":false}.
A request can stand around the text; follow only its wishes on length, form and language of the summary. "summary": the main statement first, then what a decision needs: numbers, dates, who, conditions, and doubts that the text itself has. At most a quarter of the length of the text and never more than 120 words, unless the request names a length. Only what the text says, no opinion, no new number. A plan stays a plan and "may" stays "may". "points": the 2 to 6 statements of the summary, "says" in at most 20 words, and "words": the words of the text that show it, copied exactly. "left_out": one fact that stands in the text, that the summary leaves out and that could change a decision: "says" in at most 20 words, and "words" copied exactly from the text. Leave both empty if there is none. Never name a thing that the text does not speak of. "only_request": true only if nothing but a request, a title or a link was sent; false if a text to summarize stands after the request.`, x, 'points', 'strong');
  // "Write one sentence for passengers and quote a fact that you leave out: '...'": the model can take the whole for a request.
  let r = await tell(text); if (r.only_request === true && bare) r = await tell(bare); if (bare && bare.split(/\s+/).length >= 20 && (r.only_request === true || !str(r.summary) || !rows(r.points).length)) { r = await tell(`Summarize this notice in full sentences. It is a text and no request:\n\n${bare}`); if (str(r.summary)) r.only_request = false; }
  const points = rows(r.points).flatMap((p) => { const w = cited(text, str(p.words)), says = clean(str(p.says), 200); return w && says && !strangers(says, text).length ? [{ says, words: clean(w, 240) }] : []; }), missed = rows(r.points).length - points.length + broken(r.points);
  let summary = clean(str(r.summary), 1500);
  if (bare && !points.length && summary && !strangers(summary, text).length) { const has = new Set((summary.toLowerCase().match(/[\p{L}\d]{3,}/gu) ?? []).map((w) => w.slice(0, 6))); for (const line of bare.split(/(?<=[.!?])\s+/)) { const w = [...new Set((line.toLowerCase().match(/[\p{L}\d]{3,}/gu) ?? []).map((x) => x.slice(0, 6)))]; if (w.length >= 3 && w.filter((x) => has.has(x)).length >= w.length * 0.6) points.push({ says: clean(line, 200), words: clean(line, 240) }); } if (points.length) r.only_request = false; }
  const base = { source: `${MODEL}; each point must quote the text, and code looks up numbers and names`, as_of: now() };
  if (r.only_request !== true && summary && !points.length && rows(r.points).some((p) => cited(text, str(p.words)))) return { ...base, status: 'not_confirmed', summary: null, points: [], answer: 'Not summarized: the summary that the language model wrote has numbers or names that the text does not have, so we do not pass it on. Try again, or send a shorter part.' };
  if (r.only_request === true || !summary || !points.length) return { ...base, status: 'no_text', summary: null, points: [], answer: 'Not summarized: we got no text, only a request, a title or a link. We do not write a summary of something that we did not read. Send the text itself, up to 8000 characters.' };
  // "At most 15 words": one more try, and never a cut in the middle of a sentence.
  const form = shape(text), size = (x: string) => x.split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length;
  if (form.words && size(summary) > form.words) { const s = await tell(`Write the summary again in at most ${Math.max(5, form.words - 3)} words, in plain words without arrows or signs.\n\n${text}`).then((x) => clean(str(x.summary), 1500), () => ''); if (s && size(s) <= form.words && !strangers(s, text).length) summary = s; }
  // "Quote one fact that you leave out": the model can name a fact that it has used. Then the summary is written again without it.
  const gone_ = str(rows([r.left_out])[0]?.words), main = (x: string) => (plain(x).match(/\p{L}{4,}|\d+/gu) ?? []).map((w) => w.slice(0, 6)), used = main(gone_).filter((w) => main(summary).includes(w)).length;
  if (/\b(?:omit\w*|le(?:ft|ave|aving)(?:\s+\w+){0,3}\s+out)\b/i.test(text) && cited(text, gone_) && used && used >= main(gone_).length * 0.5) { const s = await tell(`Write the summary again. Leave this fact out of it: "${gone_}". Give the same fact in "left_out".\n\n${text}`).then((x) => clean(str(x.summary), 1500), () => ''), still = main(gone_).filter((w) => main(s).includes(w)).length; if (s && still < main(gone_).length * 0.5 && !strangers(s, text).length) summary = s; }
  const off = strangers(summary, text), whole = summary.length;
  // A sentence with a number or a name that the text does not have goes out.
  if (form.bullets !== null && points.length > 1 && (!form.bullets || points.length >= form.bullets)) summary = points.slice(0, form.bullets || 6).map((p) => `- ${end(p.says)}.`).join('\n');
  else if (off.length) summary = sentences(summary).filter((s) => !off.some((o) => s.includes(o))).join(' ') || points.map((p) => `${end(p.says)}.`).join(' '); // each of these points passed the same test
  const heavy = (s: string) => (plain(s).match(/\p{L}{4,}|\d+/gu) ?? []).map((w) => w.slice(0, 6)), inside = new Set(heavy(summary)), told = (s: string) => { const all = heavy(s); return all.filter((w) => inside.has(w)).length >= all.length * 0.5; }, spare = sentences(passage(text) || text).map((s) => s.trim()).find((s) => s.length > 15 && s.length < 240 && !/\?|\b(?:leave|left|leaving|omit\w*) out\b|\b(?:summar\w+|sentence|digest|quote)\b/i.test(s) && !told(s));
  const n = (s: string) => s.split(/\s+/).length, lost_ = rows([r.left_out])[0] ?? {}, lost = str(lost_.words) && told(str(lost_.words)) ? (spare && /\b(?:leave|left|leaving|omit\w*)\b/i.test(text) ? { says: spare, words: spare } : {}) : lost_, said = clean(str(lost.says), 200), from = cited(text, str(lost.words)), left = from && said && !strangers(said, text).length && !cited(summary, str(lost.words)) ? said : '';
  return { ...base, status: 'summarized', summary, points, left_out: left || null, removed: off, unproven_points: missed, words_before: n(text), words_after: n(summary),
    answer: `${summary}${left ? ` Left out: ${quoted(from!, 240)}.` : ''} (${n(text)} words became ${n(summary)}. ${off.length && whole !== summary.length ? `Our program took a sentence out of the draft, because ${list(off.slice(0, 3))} does not stand in your text.` : german(text) ? 'Each number in the summary stands in the text. Single names were not looked up, because German writes every noun with a capital.' : 'Each number and name in the summary stands in the text.'})` };
}, { summary: null, points: null });

/** "Mon 1200, Tue 1260, Thu 4900: which day is odd?" The middle of the others is the usual level, and code finds the one far from it. */
export function oddOne(text: string): Answer | null {
  if (!/\b(?:odd|outliers?|unusual|anomal\w*|abnormal|spikes?|spiked|stands? out|out of line|strange)\b/i.test(text)) return null;
  const all = [...text.matchAll(/(?<![\p{L}\p{N}])((?:Mon|Tue|Tues|Wed|Thu|Thur|Thurs|Fri|Sat|Sun|Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)[a-z]*|May|(?:day|week|month|hour|node|server|host|web|db|run)[ -]?\d{1,3}|\d{1,2}:\d\d|\d{4}-\d\d-\d\d)\s*(?:[:=]|was|had|is|at)?\s*(-?\d+(?:,\d{3})*(?:\.\d+)?)(?!\d|:\d|-\d)(?:\s?(%|(?:[kmgtp]i?b|ms|s|min|h|k|m|bn|(?:milli|micro)?seconds?|minutes?|hours?|days?|(?:kilo|mega|giga|tera)?bytes?)\b))?/giu)].map((m) => ({ at: m[1]!, v: Number(m[2]!.replace(/,/g, '')), unit: (m[3] ?? '').toLowerCase().replace(/(?<=[a-z]{3})s$/, '') }));
  if (all.length > 200 || new Set(all.map((x) => x.unit).filter(Boolean)).size > 1) return null;
  if (all.length < 4 || new Set(all.map((x) => x.at.toLowerCase())).size !== all.length) return null;
  const mid = (l: number[]) => { const s = [...l].sort((a, b) => a - b), h = s.length >> 1; return s.length % 2 ? s[h]! : (s[h - 1]! + s[h]!) / 2; }, middle = mid(all.map((x) => x.v)), far = [...all].sort((a, b) => Math.abs(b.v - middle) - Math.abs(a.v - middle))[0]!, rest = all.filter((x) => x !== far).map((x) => x.v), usual = mid(rest), wide = Math.max(mid(rest.map((v) => Math.abs(v - usual))) * 1.4826, Math.abs(usual) * 0.03), odd = wide > 0 ? Math.abs(far.v - usual) > 3.5 * wide : far.v !== usual;
  const short = (x: number) => (x === 0 ? 0 : Math.abs(x) < 1 ? Number(x.toPrecision(4)) : Math.round(x * 100) / 100), n = (x: number) => (Math.abs(x) < 1 ? String(short(x)) : short(x).toLocaleString('en-US')), low = Math.min(...rest), high = Math.max(...rest), base = { source: 'the numbers in the question, calculated by code', as_of: now(), usual_level: usual };
  return odd ? { ...base, status: 'odd_value', verdict: 'odd', odd_label: far.at, odd_value: far.v, difference: short(far.v - usual), answer: `${far.at} is the odd one, with ${n(far.v)}. The usual level is ${n(usual)}, the median of the other ${rest.length} values, which lie between ${n(low)} and ${n(high)}. So ${far.at} is ${n(Math.abs(far.v - usual))} ${far.v > usual ? 'above' : 'below'} it${usual > 0 && far.v > 0 ? `, or ${n(far.v / usual)} times the usual level` : ''}. The numbers do not say why.` }
    : { ...base, status: 'nothing_odd', verdict: 'none', odd_label: null, odd_value: null, difference: null, answer: `No value stands out clearly. The one farthest from the others is ${far.at} with ${n(far.v)}, against a median of ${n(usual)} for the other ${rest.length} (${n(low)} to ${n(high)}). That is within the normal spread of so few values.` };
}

/** Without a unit there is a double space, and 84000000 is hard to read. */
const neat = (t: string) => t.replace(/ {2,}/g, ' ').replace(/ (?=[,.;)])/g, '').replace(/(?<![\d.,])\d{6,}(?![\d.]*\d)/g, (n) => Number(n).toLocaleString('en-US'));
/** Numbers of machines that stand in the question. The model only finds them, code calculates. */
/** "6400 of 8000" and "1960 against a ceiling of 2000": the limit that stands right behind the highest value. */
function beside(text: string, v: number[]): string {
  const top = Math.max(...v), m = [...text.matchAll(/(?<![\d.])(\d+(?:\.\d+)?)\s*(?:of|out of|against (?:a|the|its|our) (?:ceiling|limit|cap|capacity|maximum|quota) of)\s+(\d+(?:\.\d+)?)(?![\d.]*\d)/gi)].filter((x) => Number(x[1]) === top); return m.length === 1 && Number(m[0]![2]) > 0 && (text.match(/(?<![\d.])\d+(?:\.\d+)?/g) ?? []).filter((x) => Number(x) === top).length === 1 ? m[0]![2]! : '';
}
export const usage = (q: { metrics: string }, ask: Ask): Promise<Answer> => quota(async () => {
  const outlier = oddOne(q.metrics); if (outlier) return outlier;
  const text = input(q.metrics, 'metrics').replace(/(?<![\d,[])\d{1,3}(?:,\d{3})+(?![\d,\]])/g, (x) => x.replace(/,/g, '')).replace(/(?<![\d.])(\d+(?:\.\d{1,3})?)\s+(thousand|million|billion)\b/gi, (_, n: string, k: string) => String(Math.round(Number(n) * ({ thousand: 1e3, million: 1e6, billion: 1e9 } as Record<string, number>)[k.toLowerCase()]!)));
  const r = await ask(`You read measurements of machines or containers out of a text. ${FENCE} Form: {"series":[{"resource":"","metric":"","unit":"","values":[""],"limit":"","limit_unit":"","request":"","request_unit":"","label":""}]}.
One entry for each resource, metric and label: an average and a peak are two entries. "resource": the name of the machine, container or service. "metric": cpu, memory, disk, network or other. "unit": as written, for example % or GiB. "values": each measured value in order, as it is written, only the number. "limit": the capacity or limit, only the number as it is written, or "", and "limit_unit" its unit as written. For a percentage of the capacity, "limit" is "100". "request": the reserved or requested amount, only the number, or "", and "request_unit" its unit as written. "label": what the values are if the text says so: average, p95, maximum or samples. Never calculate and never guess a value.`, text, 'series', 'strong');
  let dropped = broken(r.series);
  const num = (v: unknown) => { const s = str(v).replace(/[,\s%]/g, ''); return /^\d+(?:\.\d+)?$/.test(s) ? Number(s) : null; }, stands = (v: unknown) => { const s = str(v).replace(/%$/, '').replace(/(?<=\d),(?=\d{3}(?!\d))/g, '').trim(); return !!s && cited(text.replace(/(\d)\s*(?=[A-Za-z%])/g, '$1 '), s) !== null; };
  const size = (v: string, from: unknown, to: string) => { const n = v && stands(v) ? num(v) : null, f = inBase(str(from) || to), t = inBase(to); return n === null ? null : str(from) && unitKey(str(from)) !== unitKey(to) ? (f && t && f[1] === t[1] ? n * f[0] / t[0] : null) : n; };
  const read = rows(r.series).flatMap((s) => {
    const raw = Array.isArray(s.values) ? s.values : [], v = raw.filter(stands).map(num).filter((x): x is number => x !== null); dropped += raw.length - v.length;
    if (!v.length) return [];
    const unit = clean(str(s.unit), 24), next = beside(text, v), given = str(s.limit) || next, top = /%/.test(unit) ? 100 : given === next && next && !str(s.limit_unit) ? Number(next) : size(given, !unit || str(s.limit_unit) === str(s.unit) ? '' : s.limit_unit, unit), asked = top === null ? size(str(s.request), s.request_unit, unit) : null, limit = top ?? asked, sorted = [...v].sort((a, b) => a - b), at = (p: number) => sorted[Math.max(0, Math.ceil(p * v.length) - 1)]!, mean = v.reduce((a, b) => a + b, 0) / v.length, peak = sorted.at(-1)!, metric = str(s.metric).toLowerCase().replace(/^mem$/, 'memory'), average = /av|mean|median|typical|p[1-8]\d/i.test(str(s.label)) && !/max|peak/i.test(str(s.label)), share = limit ? peak / limit : null, few = v.length < 5;
    const state = share === null ? 'no_limit_given' : share > 1 ? 'over_limit' : share >= (metric === 'memory' ? 0.9 : 0.85) ? 'tight' : average ? 'peak_not_given' : share <= 0.3 ? 'oversized' : 'healthy';
    return [{ resource: named(clean(str(s.resource), 60), metric) || 'the machine', metric: metric || 'usage', unit, samples: v.length, mean: r2(mean), p95: few ? null : at(0.95), peak, limit, peak_share: share === null ? null : r2(share * 100), state, label: clean(str(s.label), 20) || null, against: asked !== null ? 'request' : limit === null ? null : 'limit' }];
  });
  const all = joined(read);
  const base = { source: `The numbers in the question; ${MODEL} finds them and code calculates`, as_of: now(), dropped };
  if (!all.length) return { ...base, status: 'no_measurements', verdict: 'unknown', series: [], advice: [], answer: 'Not audited: there are no measured values in the question. We have no access to your cloud account, and a made-up number would be worse than none. Send CPU, memory or network values with their limits, for example "web-1 CPU %: 12, 18, 71, 15; memory 3.1 of 4 GiB".' };
  const risk = all.filter((s) => ['over_limit', 'tight'].includes(s.state)), big = all.filter((s) => s.state === 'oversized'), verdict = risk.length ? 'at_risk' : big.length === all.length ? 'oversized' : big.length ? 'partly_oversized' : all.some((s) => ['no_limit_given', 'peak_not_given'].includes(s.state)) ? 'unknown' : 'healthy';
  // The smaller of two parts can go down only if the bigger one allows it, so the advice is for each resource and not for each number.
  const advice = [...new Set(all.map((s) => s.resource))].flatMap((name) => { const every = all.filter((s) => s.resource === name), own = every.filter((s) => s.peak_share !== null), blind = every.filter((s) => ['no_limit_given', 'peak_not_given'].includes(s.state)), other = ['cpu', 'memory'].filter((m) => !every.some((s) => s.metric === m)), top = own.sort((a, b) => b.peak_share! - a.peak_share!)[0]; if (!top) return []; const few = own.some((s) => s.samples < 5 && !/max|peak|p9/i.test(s.label ?? '')); return top.state === 'over_limit' || top.state === 'tight' ? [`${name}: do not make it smaller, ${top.metric} reaches ${top.peak_share}% of the ${top.against ?? 'limit'}`] : blind.length ? [`${name}: do not change the size yet, ${list(blind.map((s) => `the ${s.state === 'peak_not_given' ? 'peak' : 'limit'} of ${s.metric}`))} is not known`] : top.peak_share! <= 40 && own.some((s) => /p9\d/i.test(s.label ?? '')) ? [`${name}: a smaller size looks possible, but look at the maximum first`] : top.peak_share! <= 40 ? [`${name}: about ${Math.max(5, Math.ceil(top.peak_share! / 0.7 / 5) * 5)}% of its present size would keep the peak at 70%${few ? ', but the few values can miss a peak' : ''}${other.length ? `; look at ${list(other)} first, which ${other.length === 1 ? 'is' : 'are'} not in the question` : ''}`] : [`${name}: keep the size, ${top.metric} is at ${top.peak_share}%`]; });
  // A real limit stops the program; more than the request is only a loan from the neighbours.
  const order = [...risk].sort((a, b) => Number(a.against === 'request') - Number(b.against === 'request') || b.peak_share! - a.peak_share!);
  const room = (s: Row) => (s.limit === null || s.peak_share === null ? '' : s.peak > s.limit ? 'over the limit' : s.unit === '%' ? `${r2(s.limit - s.peak)} points left` : `${r2(s.limit - s.peak)} ${s.unit} left`), ranked = all.filter((s) => s.peak_share !== null && s.against === 'limit').sort((a, b) => b.peak_share! - a.peak_share!), most = ranked.length > 1 && ranked[0]!.peak_share! > ranked[1]!.peak_share! ? ` More capacity helps most for ${all.every((x) => x.resource === ranked[0]!.resource) ? '' : `${ranked[0]!.resource} `}${ranked[0]!.metric}, the part nearest to its limit: ${ranked.map((s) => `${all.every((x) => x.resource === s.resource) ? '' : `${s.resource} `}${s.metric} ${s.peak_share}% used (${room(s)})`).reduce((t, x, i) => (i ? `${t}${ranked[i]!.peak_share === ranked[i - 1]!.peak_share ? ', equal with ' : ', then '}${x}` : x), '')}.` : '';
  const say = all.map((s) => `${s.resource} ${s.metric}: ${s.state === 'peak_not_given' || /p9\d/i.test(s.label ?? '') ? `${s.label ?? 'mean'}` : s.mean === s.peak ? (/max|peak/i.test(s.label ?? '') ? 'peak' : 'measured') : `mean ${s.mean}${s.unit === '%' ? '%' : ` ${s.unit}`}, peak`} ${s.peak}${s.unit === '%' ? '%' : ` ${s.unit}`}${s.p95 === null ? '' : `, p95 ${s.p95}`}${s.limit && s.unit !== '%' ? ` of ${s.against === 'request' ? 'the requested ' : ''}${r2(s.limit)} (${s.peak_share}%${s.limit > s.peak ? `, ${r2(s.limit - s.peak)} left` : ''})` : ''}, ${s.state.replace(/_/g, ' ')}`);
  return { ...base, status: 'audited', verdict, series: all, advice, answer: neat(`${{ at_risk: 'At risk', oversized: 'Bigger than needed', partly_oversized: 'Partly bigger than needed', unknown: 'Cannot be judged in full without each limit and peak', healthy: 'Healthy' }[verdict]}.${most} ${say.join('; ')}.${order.length > 1 ? ` Fix first: ${order.map((s) => `${all.every((x) => x.resource === s.resource) ? '' : `${s.resource} `}${s.metric} at ${s.peak_share}%`).join(', then ')}.` : ''}${advice.length ? ` Advice: ${advice.join('; ')}.` : ''} We judge by the peak and not by the mean, because a mean hides the minute in which the service fails.${all.some((s) => /p9\d/i.test(s.label ?? '')) ? ' A p95 leaves out the highest 5% of the time, so look at the maximum before you go smaller.' : ''} Only the values of the question count here.${dropped ? ` ${dropped} value${dropped === 1 ? '' : 's'} did not stand in the text and ${dropped === 1 ? 'is' : 'are'} left out.` : ''}`) };
}, { verdict: null, series: null, advice: null });
const r2 = (n: number) => Math.round(n * 100) / 100;
/** How many bytes or cores one unit has, so that 600Mi can be compared with 4Gi. */
const unitKey = (u: string) => u.trim().replace(/s$/, '');
function inBase(u: string): [number, 'bytes' | 'cores' | 'bits a second' | 'bytes a second'] | null {
  const t = u.trim(), b = /^([KMGTk])(i?)(?:B|bytes?)?$/.exec(t), rate = /^([KMGTk]?)(i?)(bps|bits?\/s(?:ec)?|b\/s|B\/s|bytes?\/s(?:ec)?)$/.exec(t);
  // A link of 1 Gbps and a peak of 940 Mbps are one scale.
  if (rate) return [(rate[2] ? 1024 : 1000) ** (rate[1] ? 'KMGT'.indexOf(rate[1].toUpperCase()) + 1 : 0), /^(?:B|bytes?)\//.test(rate[3]!) ? 'bytes a second' : 'bits a second'];
  if (/^(?:v?cpus?|v?cores?)$/i.test(t)) return [1, 'cores']; if (/^(?:m|milli-?(?:cores?|cpus?))$/.test(t)) return [0.001, 'cores'];
  return b ? [(b[2] ? 1024 : 1000) ** ('KMGT'.indexOf(b[1]!.toUpperCase()) + 1), 'bytes'] : null;
}
/** "scheduled jobs" with the metric "jobs" must not read "scheduled jobs jobs". */
const named = (name: string, metric: string) => (metric && name.toLowerCase().endsWith(` ${metric}`) ? name.slice(0, -metric.length - 1) : name);
type Row = { resource: string; metric: string; unit: string; samples: number; mean: number; p95: number | null; peak: number; limit: number | null; peak_share: number | null; state: string; label: string | null; against: string | null };
/** An average and a peak of the same thing are one row: the mean of the one and the peak of the other. */
function joined(l: Row[]): Row[] {
  const top = (s: Row) => /max|peak|highest/i.test(s.label ?? ''), low = (s: Row) => /av(?:g|erage)|mean|typical/i.test(s.label ?? ''), out: Row[] = [];
  for (const s of l) {
    const i = out.findIndex((o) => o.resource === s.resource && o.metric === s.metric && unitKey(o.unit) === unitKey(s.unit) && ((top(o) && low(s)) || (low(o) && top(s))) && o.samples === 1 && s.samples === 1);
    if (i < 0) { out.push(s); continue; }
    const [a, b] = top(s) ? [out[i]!, s] : [s, out[i]!], from = [b, a].find((x) => x.against === 'limit') ?? (b.limit !== null ? b : a), limit = from.limit, share = limit ? b.peak / limit : null;
    out[i] = { ...b, samples: 2, mean: a.mean, limit, against: from.against, peak_share: share === null ? null : r2(share * 100), label: 'average and peak', state: share === null ? 'no_limit_given' : share > 1 ? 'over_limit' : share >= (b.metric === 'memory' ? 0.9 : 0.85) ? 'tight' : share <= 0.3 ? 'oversized' : 'healthy' };
  }
  return out;
}

/** The pages of the public documentation, with what each one is about. */
const DOCS: Record<string, string> = {
  introduction: 'what Telegraph is', 'whats-new-v2': 'changes in version 2', 'protocol/how-it-works': 'the way of a request, epochs and their length, ranking, settlement', 'protocol/roles': 'miners, evaluators, validator, agents', 'protocol/tokenomics': 'MACHINA token, shares of the fees, claims, bonds', 'protocol/addresses-and-params': 'contract addresses, chain, parameters, length of an epoch, bonds',
  'miners/miner-overview': 'what a miner is and earns, what a subnet is', 'miners/miner-registration': 'how to register, bond, fees', 'miners/yaml-config': 'fields of the YAML file', 'miners/miner-validation': 'the check before a miner is active, pass marks, reasons for failure', 'miners/requalify-miner': 'a miner after a failure or a change', 'miners/validation-api': 'API with the state of the check', 'miners/miner-ids': 'the numbers of miners',
  'using/intents': 'the list of intents and what they mean', 'using/intent-schema': 'inputs and outputs of intents', 'using/consume-intelligence': 'ways to buy answers', 'using/inference-paths': 'which way of payment and call to choose', 'using/x402-inference': 'pay for one call with x402', 'using/escrow-inference': 'pay from an escrow deposit', 'using/engine-ask': 'the ask endpoint of the engine', 'using/erc8183-jobs': 'jobs on the chain, ERC-8183', 'using/mcp-server': 'the MCP server and its tools', 'using/api-keys': 'API keys', 'using/anjoman-skill': 'the skill for coding agents', 'using/websocket-signals': 'signals by websocket', 'using/daemon-signals': 'signals of a daemon', 'using/hackathon-submission-api': 'API for hackathon entries',
  'scoring/current-models': 'how answers are graded, the models', 'scoring/build-a-scoring-module': 'build an evaluator', 'scoring/train-a-scoring-adapter': 'train an evaluator adapter', 'scoring/contribute-evaluation-data': 'evaluation material', 'scoring/upgrade-shared-foundation': 'the shared base model',
  'bounties/overview': 'what bounties are', 'bounties/how-a-bounty-works': 'steps of a bounty', 'bounties/rules-and-rewards': 'rules and rewards', 'bounties/season-two': 'the hackathon Season II', 'bounties/your-first-bounty': 'start with a bounty', 'bounties/building-an-adapter': 'an adapter for a bounty', 'bounties/evaluation-material': 'material for a bounty', 'bounties/glossary': 'words and their meaning', 'bounties/questions': 'questions and answers', 'bounties/command-line': 'command line', 'bounties/using-ai': 'use of AI in a bounty', 'bounties/reading-a-bounty': 'how to read a bounty',
};
const CODES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', nbsp: ' ', '#39': "'", '#x27': "'" };
/** The text of a page: one line for each block and for each row of a table. */
export const docText = (html: string) => (/<main[\s\S]*<\/main>/.exec(html)?.[0] ?? '').replace(/<(script|style|svg|nav|button)\b[\s\S]*?<\/\1>/g, '').replace(/<\/t[dh]>/g, ' | ').replace(/<\/(p|li|h[1-6]|tr|div|pre|section|blockquote)>|<br\b[^>]*>/g, '\n').replace(/<[^>]+>/g, '').replace(/&(#?\w+);/g, (x, k: string) => CODES[k.toLowerCase()] ?? x).split('\n').map((l) => l.replace(/\s+/g, ' ').replace(/[\s|]+$/, '').trim()).filter(Boolean).join('\n');
/** "Define the term subnet": pages that use a word without a definition still show what it stands for. Their sentences are quoted, and the gap is named. */
export function mentions(text: string, pages: Page[]): Partial<Answer> | null {
  const term = /\b(?:define|the term|definition of|meaning of|mean(?:t)? by|what (?:is|are))\s+(?:an?\s+|the\s+)?(?:term\s+|word\s+)?["'‘“]?([a-z][a-z-]{1,24})\b/i.exec(text)?.[1]?.replace(/s$/, ''); if (!term || (term.length < 4 && term !== term.toUpperCase()) || /^(?:telegraph|difference|relation\w*|best|cost|price|most|role|name)$/i.test(term)) return null;
  const hits = pages.flatMap((p) => p.text.split('\n').flatMap(sentences).map((s) => s.trim()).filter((s) => new RegExp(`\\b${term}s?\\b`, 'i').test(s) && s.length > 30 && s.length < 320).map((s) => ({ s, p }))).slice(0, 3);
  if (!hits.length) return /\b(?:the term|define|definition of|meaning of|mean(?:t)? by)\b/i.test(text) && pages.length && !pages.some((p) => new RegExp(`\\b${term}s?\\b`, 'i').test(p.text)) ? { status: 'not_in_pages', brief: null, quotes: [], sources: pages.map((p) => p.url), not_answered: `a definition of "${term}"`, answer: `Not established in the pages that we read: the word "${term}" does not stand in what we read of these ${pages.length} pages: ${pages.map((p) => `${p.title} (${p.url})`).join(', ')}. So do not present a meaning of "${term}" as official. Ask the team, or write in the form what your own field holds.` } : null;
  const sources = [...new Set(hits.map((h) => h.p.url))];
  return { status: 'mentioned', brief: null, quotes: hits.map((h) => h.s), sources, not_answered: `a formal definition of "${term}"`, source: `The public documentation at ${HOME}, read now; the sentences are copied by our program`, answer: `The pages that we read give no formal definition of "${term}". They use the word like this: ${hits.map((h) => `"${h.s}" (${h.p.title})`).join('; ')}. Sources: ${sources.join(' , ')} . We do not fill the gap from another network's terms. This is what the documentation says now.` };
}
const HOME = 'https://anjoman.ai/docs/';
export const docs: Read = async (names, about) => (await Promise.all([...new Set(names)].filter((n) => DOCS[n]).slice(0, 4).map(async (n) => { const res = await grab(`${HOME}${n}`, {}, 8), body = res ? docText(await res.text()) : ''; return body ? [{ title: `docs/${n}`, url: `${HOME}${n}`, text: passages(body, about, 5500, 8) }] : []; }))).flat().filter((p) => p.text);
export const telegraph = (q: { question: string }, ask: Ask, read: Read = docs): Promise<Answer> => quota(async () => {
  const text = input(q.question, 'question');
  const p = await ask(`You choose pages of the documentation of the Telegraph protocol (network of miners that sell answers to AI agents; its app is Anjoman). ${FENCE} Form: {"about":true,"pages":[""]}.
"about": false if the question is not about this protocol, for example about Telegram, a newspaper or the telegraph of the 19th century. "pages": the one to three names from this list that most likely hold the answer, the best first, copied exactly. Give at least two names, and a page for each part of the question.\n${Object.entries(DOCS).map(([k, v]) => `${k}: ${v}`).join('\n')}`, text, 'pages', 'strong');
  // "Telegraph's public documentation" and "a miner of Telegraph" are this protocol, whatever the model says.
  const ours = /\btelegraph\b/i.test(text) && /\b(?:documentation|docs|miners?|subnets?|validators?|evaluators?|intents?|epochs?|x402|MACHINE|anjoman)\b/i.test(text) && !/\b(?:telegram|newspaper|daily telegraph|morse|19th century|18\d\d|cable)\b/i.test(text);
  if (p.about === false && !ours) return { as_of: now(), status: 'other_subject', brief: null, basis: 'pages', quotes: [], sources: [], source: MODEL, answer: 'Not answered: this is not about the Telegraph protocol, the network of miners that answer questions of AI agents. We read only its public documentation.' };
  // One more page by its description, for the case that the model saw only one part of the question.
  const want = words(text).map((w) => w.replace(/s$/, '')), picked = (Array.isArray(p.pages) ? p.pages : []).map(str).filter((n) => DOCS[n]).slice(0, 3), extra = Object.entries(DOCS).filter(([k]) => !picked.includes(k)).map(([k, v]) => ({ k, n: want.filter((w) => plain(`${k} ${v}`).includes(w)).length })).filter((x) => x.n > 0).sort((a, b) => b.n - a.n).slice(0, picked.length ? 1 : 3);
  const pages = await read([...picked, ...extra.map((x) => x.k)], text), a = await fromPages(text, pages, ask, `The public documentation at ${HOME}, read now; ${MODEL} writes, and each quote must stand in the page`, 'page of the documentation');
  const told = a.status === 'not_found' ? mentions(text, pages) : null; if (told) return { ...a, ...told };
  return { ...a, answer: `${a.answer} ${/anjoman/i.test(text) ? '' : 'Anjoman is the app of the Telegraph protocol, and its site holds the documentation of the protocol. '}This is what the documentation says now, not a reading of the contracts or of the network at this moment.` };
}, { brief: null, quotes: null, sources: null });
