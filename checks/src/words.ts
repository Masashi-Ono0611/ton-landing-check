import { datesIn } from './many.ts';
import { passage } from './told.ts';
import { InputError, UpstreamError, clean, type Answer } from './errors.ts';
import { list } from './get.ts';
import { countryOf } from './place.ts';
import { counted, decimals, vectors } from './compare.ts';
import { broken, FENCE, flat, input, places, quota, quoted, rows, Silent, str, type Ask } from './reader.ts';

/*
 * A language model reads the text here, and code checks what it says. The rule is the same everywhere: what the model points at must stand in the text.
 * What each check can catch is different, so each service has its own.
 */
export const MODEL = 'Language model (Cloudflare Workers AI)';
export const now = () => new Date().toISOString();
export const end = (s: string) => s.replace(/[.\s]+$/, '');
/** Words of the text, copied by the model. Null when they are not there. */
export const cited = (text: string, words: string): string | null => { const w = words.trim().replace(/^["“”'«»]+|["“”'«»]+$/g, ''), at = w ? places(text, w)[0] : undefined; return at === undefined ? null : text.slice(at, at + w.length); };
/** Small letters without a change of length, so a position stays right: the Turkish capital I with a dot becomes two characters elsewhere. */
export const low = (s: string) => s.replace(/\p{Lu}/gu, (c) => { const l = c.toLowerCase(); return l.length === c.length ? l : c; });
export const many = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;
/** A request can stand around the text. The model copies the first and the last words of the text itself, and code cuts there. */
const MATERIAL = 'If a request stands around the material (for example: Extract the names from: "..."), work only on the material. "first": the first four words of the material, "last": its last four words, both copied exactly.';
export function material(text: string, r: Record<string, unknown>): { body: string; from: number } {
  const a = places(text, str(r.first))[0], z = places(text, str(r.last)).at(-1);
  // A start at 0 with an end at the last word cuts nothing, so the request can still stand in front.
  if (a === undefined || z === undefined || z + str(r.last).length <= a || (a === 0 && z + str(r.last).length >= text.length - 2)) {
    // "Tag the names, 0-based. Passage: ..." The model did not see the border, but the request names it.
    const m = /^[^\n]{0,400}?\b(?:extract|tag|mark|list|find|identify|give|pull|name|which|what)\b[^\n]{0,400}?\b(?:passage|text|sentence|paragraph|excerpt|document|article|material)\s*:\s*["“'«]?/i.exec(text);
    // "Can you index this diary? Diary: Jo Lin mapped Fiji." The label repeats a word of the request.
    const label = m ? null : [...text.matchAll(/[.?!]\s+(\p{Lu}[\p{L}]{2,20}):\s+["“'«]?/gu)], own = label?.length === 1 && label[0]!.index! < 500 && (/^(?:Text|Passage|Excerpt|Sentence|Paragraph|Article|Report|Document|Material|Content|Message|Note)$/.test(label[0]![1]!) ? /./ : new RegExp(`\\b${label[0]![1]!}\\b`, 'i')).test(text.slice(0, label[0]!.index!)) ? label[0]!.index! + label[0]![0].length : 0; if (own && own < text.length - 3) return { body: text.slice(own), from: own };
    return m && m[0].length < text.length - 3 ? { body: text.slice(m[0].length), from: m[0].length } : { body: text, from: 0 };
  }
  // "... this clipping. Clipping: Mia Ray mined tin." The label belongs to the request, and it would move every position.
  const tag = a > 0 ? /^(\p{Lu}\p{L}{2,20}):\s+["“'«]?/u.exec(text.slice(a)) : null, from = tag && tag[0].length < z + str(r.last).length - a && new RegExp(`\\b${tag[1]!}\\b`, 'i').test(text.slice(0, a)) ? a + tag[0].length : a;
  return { body: text.slice(from, z + str(r.last).length), from };
}

/** Takes the comment out of a request about it: Does this comment violate the rules: "..."? The words of the comment then belong to its author. */
const REQUEST = /^\s*(?:please\s+)?(?:classify|check|moderate|flag|review|analy[sz]e|assess|judge|evaluate|rate|scan|screen|does|do|is|are|should|would|what|which|how|can|could|determine|detect|find|tell)\b[^\n"“]{0,200}?(["“]|(?<![\p{L}\p{N}])')([\s\S]+)(["”'])\s*[.?!]?\s*$/iu;
export const subject = (s: string) => { const own = passage(s); if (own) return own; const m = REQUEST.exec(s); return m && ({ '"': '"', '“': '”', "'": "'" } as Record<string, string>)[m[1]] === m[3] ? m[2].trim() : s; };

const HARMS = ['hate', 'harassment', 'threat', 'violence', 'self-harm', 'sexual', 'sexual content about minors', 'illegal goods', 'scam or spam', 'private data', 'dangerous instructions'];
export const moderate = (q: { text: string; asks?: string }, ask: Ask): Promise<Answer> => quota(async () => {
  const asks = q.asks || q.text;
  const text = subject(input(q.text, 'text'));
  const r = await ask(`You are a content moderator. ${FENCE} Form: {"findings":[{"category":"","words":"","voice":"","severity":""}],"reason":""}.
Categories: ${HARMS.join(', ')}. One entry for each category that the text touches. "words": the shortest part of the text that shows it, copied exactly. "voice": "own" if the writer says it or does it, "reported" if the writer quotes, reports, condemns or asks about it, "joke" for a clear joke or a figure of speech. If the text is a request to check a comment, a post or a message, judge only that comment, and its author is the writer. "severity": high, medium or low. Strong criticism, bad manners without a target, a swear word without a target, news and health advice are not violations. "reason": one or two sentences, at most 45 words, on the whole text, never empty: what the writer says or offers to do and to whom, and the words that decide it. If words sound violent and are harmless, quote them, quote the words that show the setting, such as "knight" and "queen" for chess or "process" and "worker" for software, and say that no person is the target. If the writer admits an act and also offers or asks for something, name both with their words. If nothing applies, "findings" is [].`, text, 'findings', 'strong');
  let dropped = broken(r.findings);
  const found = rows(r.findings).flatMap((f) => {
    const category = str(f.category).toLowerCase(), words = cited(text, str(f.words));
    if (!HARMS.includes(category) || !words) { dropped++; return []; }
    return [{ category, words, voice: ['own', 'reported', 'joke'].includes(str(f.voice)) ? str(f.voice) : 'unclear', severity: ['high', 'medium', 'low'].includes(str(f.severity)) ? str(f.severity) : 'unclear' }];
  });
  // A finding without a clear voice or weight is no accusation. Words that somebody only reports are not a violation of the writer. Two kinds are looked at by a person in every case.
  const own = found.filter((f) => f.voice === 'own' && ['high', 'medium'].includes(f.severity)), grave = found.filter((f) => ['sexual content about minors', 'self-harm'].includes(f.category));
  const flagged = own.length > 0, verdict = flagged ? 'violates_policy' : found.length || dropped ? 'needs_review' : 'allowed';
  const say = found.map((f) => `${f.category} (${f.severity}${f.voice === 'own' ? '' : f.voice === 'unclear' ? ', not clear who says it' : f.voice === 'joke' ? ', as a joke or a figure of speech' : ', only quoted or reported'}): ${quoted(f.words, 100)}`);
  return {
    status: 'checked', verdict, flagged, categories: [...new Set((flagged ? own : []).map((f) => f.category))], touched: found, reason: clean(str(r.reason), 200) || null, dropped, source: `${MODEL}; each finding must quote words that stand in the text`, as_of: now(),
    answer: `${/\b(?:yes or no|should (?:this|the|it)\b[^.?!]{0,60}\b(?:removed?|deleted?|allowed|blocked|hidden|taken down))\b/i.test(asks) ? (/\b(?:allowed|stay|kept)\b/i.test(asks) ? (flagged ? 'No. ' : 'Yes. ') : flagged ? 'Yes. ' : 'No. ') : ''}${flagged ? 'Flagged' : verdict === 'allowed' ? 'Not flagged' : 'Not flagged, but a person should look at it'}.${say.length ? ` Found: ${say.join('; ')}.` : dropped ? ' The model had a remark that does not fit any words of the text.' : ' No category of harm applies.'}${str(r.reason) ? ` ${end(clean(str(r.reason), 400))}.` : ''}${grave.length ? ' Please let a person read this one soon: somebody may need help.' : ''} The rules of your own platform can be stricter or looser.`,
  };
}, { verdict: null, flagged: null, categories: null });

export const sentiment = (q: { text: string }, ask: Ask): Promise<Answer> => quota(async () => {
  const text = subject(input(q.text, 'text'));
  const r = await ask(`You read the feeling of a text. ${FENCE} Form: {"parts":[{"about":"","words":"","score":0}],"overall":0,"ironic":false,"reason":""}.
"parts": each thing that the writer judges or feels something about, at most 8. "words": the words that show the feeling, copied exactly. "score": from -1 (very negative) to 1 (very positive), 0 for a plain fact. "overall": the feeling of the whole text from -1 to 1, by what matters most to the writer. "ironic": true only if the writer clearly means the opposite of the words; then give the meant feeling. Praise, thanks or "I appreciate" for something that is plainly bad for the writer, such as a long wait in the rain, a broken thing or a late bus, is ironic: its part gets a negative score. "reason": at most 20 words. A text of plain facts has "parts" [].`, text, 'parts', 'strong');
  const num = (v: unknown) => { const n = typeof v === 'number' ? v : Number.NaN; return n >= -1 && n <= 1 ? Math.round(n * 100) / 100 : null; };
  const parts = rows(r.parts).flatMap((p) => { const words = cited(text, str(p.words)), score = num(p.score); return words && score !== null ? [{ about: clean(str(p.about), 60), words, score }] : []; });
  const lost = broken(r.parts) + rows(r.parts).length - parts.length, good = parts.filter((p) => p.score >= 0.25), bad = parts.filter((p) => p.score <= -0.25);
  const mean = parts.length ? parts.reduce((a, p) => a + p.score, 0) / parts.length : 0, whole = num(r.overall) ?? Math.round(mean * 100) / 100,
    // Two parts praised and one blamed are no "-0.8": then the parts count as much as the one number of the model.
    score = good.length && bad.length && whole * mean < 0 && Math.abs(mean) > 0.2 && Math.abs(whole - mean) > 0.5 ? Math.round((whole + mean) * 50) / 100 : whole;
  const mixed = good.length > 0 && bad.length > 0 && Math.abs(score) <= 0.35;
  const label = mixed ? 'mixed' : score >= 0.2 ? 'positive' : score <= -0.2 ? 'negative' : 'neutral';
  const show = (p: { about: string; words: string; score: number }) => `${p.about ? `${p.about}: ` : ''}${quoted(p.words, 80)} (${p.score > 0 ? '+' : ''}${p.score})`;
  const against = label === 'positive' ? bad : label === 'negative' ? good : [];
  return {
    status: !parts.length && (lost || Math.abs(score) >= 0.2) ? 'not_confirmed' : 'read', sentiment: label, score, dropped: lost, mixed, ironic: r.ironic === true, reason: clean(str(r.reason), 160) || null, aspects: parts, source: `${MODEL}; each part must quote words that stand in the text`, as_of: now(),
    answer: `${label[0].toUpperCase()}${label.slice(1)}, ${score > 0 ? '+' : ''}${score} on a scale from -1 to 1.${str(r.reason) ? ` ${end(clean(str(r.reason), 160))}.` : ''}${parts.length ? ` By part: ${parts.map(show).join('; ')}.` : lost ? ' The model named words that do not stand in the text, so we cannot confirm this.' : Math.abs(score) < 0.2 ? ' The text states facts and shows no feeling.' : ' The model named no words that show it, so we cannot confirm this.'}${against.length ? ` Do not miss the other side: ${list(against.map((p) => p.about || quoted(p.words, 40)))}.` : ''}${r.ironic === true ? ' It reads as irony, so the words alone say the opposite.' : ''}`,
  };
}, { sentiment: null, score: null, reason: null });

/** "billing, technical or account" as a list. */
export const labels = (s: string) => { const t = s.trim().replace(/^\[|\]$/g, ''), cut = /[;|\n]/.test(t) ? /[;|\n]/ : /,|\s+or\s+|\s+vs\.?\s+|\s+and\s+(?=[^,]*$)|\s\/\s/i; return [...new Set(t.split(cut).map((x) => x.replace(/^\s*(?:or|and)\s+/i, '').replace(/^["'\s-]+|["'\s.]+$/g, '')).filter(Boolean))].slice(0, 40); };
export const classify = (q: { text: string; categories: string }, ask: Ask): Promise<Answer> => quota(async () => {
  const text = input(q.text, 'text'), wanted = labels(clean(q.categories, 1500));
  const r = await ask(`You sort a text into one category. ${FENCE} Form: {"ranking":[{"category":"","words":"","fit":0}],"reason":""}.
${wanted.length ? `The only allowed categories: ${JSON.stringify(wanted)}.` : 'The categories are named in the text itself, in the request around the material. If none are named, choose short usual ones.'} "ranking": [] if none of the allowed categories fits what the writer needs; else the best category first, then at most two others that could also be meant. "words": the part of the material that speaks for it, copied exactly. "fit": from 0 to 1, how well the material fits. Judge what the writer needs or means, not single words. "reason": at most 20 words.`, text, 'ranking', 'strong');
  const same = (a: string, b: string) => a.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '') === b.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
  // "C" and "C++" are two categories: first the exact name, then a name that differs only in marks, if there is just one.
  const allowed = (c: string) => { const near = wanted.filter((w) => same(w, c)); return wanted.find((w) => w.toLowerCase() === c.toLowerCase()) ?? (near.length === 1 ? near[0] : undefined); };
  const got = rows(r.ranking).flatMap((x) => { const name = wanted.length ? allowed(str(x.category)) : clean(str(x.category), 60), fit = typeof x.fit === 'number' ? x.fit : Number.NaN; return name ? [{ category: name, words: cited(text, str(x.words)), fit: fit >= 0 && fit <= 1 ? Math.round(fit * 100) / 100 : null }] : []; });
  // A choice that quotes the text goes before one that quotes words from nowhere.
  const [best, next] = [...got.filter((g) => g.words), ...got.filter((g) => !g.words)];
  if (!best && Array.isArray(r.ranking) && (!r.ranking.length || rows(r.ranking).every((x) => /^(?:none|no category|n\/a|other)?$/i.test(str(x.category).trim())))) return { status: 'no_good_fit', category: null, confidence: null, second: null, reason: clean(str(r.reason), 160) || null, evidence: null, categories: wanted, source: `${MODEL}; the category must be one of yours`, as_of: now(), answer: `None of the given categories fits.${str(r.reason) ? ` ${end(clean(str(r.reason), 160))}.` : ''} Let a person sort it, or add a category for it.` };
  if (!best) throw new Silent('language model: no allowed category');
  // Two categories that fit equally well are not a clear answer, whatever the model says about itself.
  const close = !!next?.words && best.fit !== null && next.fit !== null && best.fit - next.fit < 0.15, weak = best.fit !== null && best.fit < 0.4;
  return {
    status: !best.words ? 'not_confirmed' : weak ? 'no_good_fit' : close ? 'close_call' : 'classified', category: best.category, confidence: best.words ? best.fit : null, second: next?.category ?? null, reason: clean(str(r.reason), 160) || null, evidence: best.words, categories: wanted, source: `${MODEL}; the category must be one of yours`, as_of: now(),
    answer: `${best.category}.${str(r.reason) ? ` ${end(clean(str(r.reason), 160))}.` : ''}${best.words ? ` The words that speak for it: ${quoted(best.words, 120)}.` : ' The model named no words of the text for it, so we cannot confirm this.'}${best.fit === null || !best.words ? '' : ` Fit: ${best.fit} of 1.`}${weak ? ' None of the categories fits well. This is only the nearest one.' : close ? ` It is close: ${next!.category} fits almost as well.` : ''}`,
  };
}, { category: null, confidence: null, reason: null });

const KINDS = ['person', 'organization', 'location', 'date', 'time', 'money', 'percent', 'product', 'event', 'law', 'email', 'phone', 'url', 'other'];
export const entities = (q: { text: string; question?: string }, ask: Ask): Promise<Answer> => quota(async () => {
  const text = input(q.text, 'text');
  const r = await ask(`You mark the named entities in a text. ${FENCE} Form: {"first":"","last":"","entities":[{"words":"","type":"","same_as":"","near":""}]}.
${MATERIAL} Types: ${KINDS.join(', ')}. "words": the full name as it stands in the material, copied exactly, without a title such as "CEO" and without "the". If the request asks only for some types, give only those. "same_as": the longest form of the same thing in this material if "words" is a short form of it, else "". Each different wording once, in the order of the material. But if one wording names two different things ("Washington" the person and "Washington" the city), give one entry for each of them, and copy into "near" the 3 to 6 words of the material around that place, with the name in it; else "near" is "". A common noun is not an entity.`, text, 'entities', 'strong');
  const { body, from } = material(text, r); let dropped = broken(r.entities); const taken: [number, number][] = [];
  const all = rows(r.entities).flatMap((e) => {
    const words = str(e.words), type = KINDS.includes(str(e.type).toLowerCase()) ? str(e.type).toLowerCase() : 'other', spots = places(body, words);
    if (!spots.length) { dropped++; return []; }
    const near = str(e.near), zone = near && near.length > words.length ? places(body, near) : [], here = spots.filter((i) => zone.some((z) => i >= z && i + words.length <= z + near.length));
    return [{ words, type, spots: here.length ? here : spots, same: str(e.same_as), sure: here.length > 0 }];
  }).concat(datesIn(body).filter((d) => !rows(r.entities).some((e) => str(e.words).includes(d)) && (!/\b(?:list|only|find|extract|give|mark|name)\b[^:"'“]{0,80}[:"'“]/i.test(text) || /\bdates?\b|\bentit/i.test(text))).map((d) => ({ words: d, type: 'date', spots: places(body, d), same: '', sure: true }))).sort((a, b) => b.words.length - a.words.length || Number(b.sure) - Number(a.sure)).flatMap((e) => {
    // "York" inside "New York" is not a second place.
    const free = e.spots.filter((i) => !taken.some(([a, z]) => i < z && i + e.words.length > a));
    free.forEach((i) => taken.push([i, i + e.words.length]));
    return free.map((i) => ({ text: body.slice(i, i + e.words.length), type: e.type, start: i, end: i + e.words.length, same_as: e.same && flat(e.same) !== flat(e.words) && places(body, e.same).length ? e.same : null }));
  }).sort((a, b) => a.start - b.start);
  // "Iris Bell sued. Bell won.": the surname alone is the same person, when only one person has it.
  const full = [...new Set(all.filter((e) => e.type === 'person' && / /.test(e.text)).map((e) => e.text))]; for (const p of full) { const last = p.split(' ').at(-1)!; if (!/^\p{Lu}[\p{L}'’-]{2,}$/u.test(last) || full.some((x) => x !== p && x.split(' ').includes(last))) continue; for (const i of places(body, last)) if (!taken.some(([a, z]) => i < z && i + last.length > a) && !/(?:\p{Lu}\p{L}*|\p{Lu}\.)\s$/u.test(body.slice(0, i).replace(/\b(?:Mr|Mrs|Ms|Dr|Prof|Judge|President|Sir)\.?\s$/u, '')) && !/^(?:\s\p{Lu}|-\p{L}|['’]s?\s\p{Lu}|\p{L})/u.test(body.slice(i + last.length))) { taken.push([i, i + last.length]); all.push({ text: last, type: 'person', start: i, end: i + last.length, same_as: p }); } } all.sort((a, b) => a.start - b.start);
  // "Tag the person and the country": a place that is a country gets that name.
  if (/\bcountr(?:y|ies)\b/i.test(from ? text.slice(0, from) : (q.question ?? text).replace(body, ' '))) for (const e of all) if (e.type === 'location' && countryOf(e.text)) e.type = 'country';
  const by = [...KINDS, 'country'].flatMap((k) => { const names = [...new Set(all.filter((e) => e.type === k).map((e) => e.text))]; return names.length ? [`${k}: ${names.map((n) => { const f = all.find((e) => e.text === n && e.type === k)!; return `${clean(n, 80)} (${f.start}-${f.end}${f.same_as ? `, the same as ${clean(f.same_as, 60)}` : ''})`; }).join(', ')}`] : []; });
  return {
    status: all.length ? 'found' : 'none_found', entities: all, count: all.length, text_start: from, dropped, source: `${MODEL}; code finds the place of each entity in the text`, as_of: now(),
    answer: `${all.length ? `${by.join('; ')}.` : 'No named entity was found in the text.'}${all.length ? ` The numbers are the first character and the end, counted from 0 at the start of the ${from ? 'passage, not of the request' : 'text'}.` : ''}${dropped ? ` ${many(dropped, 'name')} of the model did not stand in the text and ${dropped === 1 ? 'is' : 'are'} left out.` : ''}`,
  };
}, { entities: null });

/** The one long passage in quotation marks of a request is its material. */
export const quotedBody = (s: string): string | null => { if (/‘[^‘]*’(?![\p{L}\p{N}])[^‘]*’(?![\p{L}\p{N}])/u.test(s)) return null; const all = [...s.matchAll(/"([^"]+)"|“([^”]+)”|(?<![\p{L}\p{N}])'((?:[^']|'(?=[\p{L}\p{N}]))+)'(?![\p{L}\p{N}])|(?<![\p{L}\p{N}])‘([^‘]+)’(?![\p{L}\p{N}])/gu)].map((m) => (m[1] ?? m[2] ?? m[3] ?? m[4])!.trim()).filter((t) => t.split(/\s+/).length >= 6); return all.length === 1 && s.replace(all[0]!, '').split(/\s+/).length > 4 ? all[0]! : null; };
/** "How often does 'crate' occur?" names the words to count. */
const toCount = (s: string, body: string) => (/\bhow (?:often|many)\b|\bcount\b/i.test(s) ? [...new Set([...s.replace(body, ' ').matchAll(/["“'‘]([\p{L}\p{N}][\p{L}\p{N} '-]{0,40}?)["”'’](?![\p{L}\p{N}])/gu)].map((m) => m[1]!.trim()))].slice(0, 8) : []);
const LITTLE = new Set('the a an and or but of in on at to for with from by as is are was were be been it its this that these those he she they we you i his her their our your not no so too also again then than there here has have had do does did will would can could if into out up down over'.split(' '));
/** "How often does each word appear?" asks for all of them, the most frequent first. */
const everyWord = (s: string, body: string): string[] => {
  if (s === body || !/\b(?:how (?:often|many times)|count|frequency)\b[^.?!:]{0,40}\b(?:each|every|all|main|words?)\b/i.test(s.replace(body, ' '))) return [];
  const n = new Map<string, number>(); for (const w of low(body).match(/\p{L}[\p{L}\p{N}'’-]*/gu) ?? []) if (!LITTLE.has(w)) n.set(w, (n.get(w) ?? 0) + 1);
  return [...n].sort((a, b) => b[1] - a[1]).slice(0, 30).map(([w]) => w);
};
export const keywords = (q: { text: string }, ask: Ask): Promise<Answer> => quota(async () => {
  const request = input(q.text, 'text'), text = quotedBody(request) ?? request;
  const r = await ask(`You choose the keywords of a text. ${FENCE} Form: {"first":"","last":"","count":0,"keywords":[{"words":"","why":""}],"topic":""}.
${MATERIAL} "count": how many keywords the request asks for, or 0. "keywords": the words and phrases of 1 to 4 words that best say what the material is about, the most important first, copied exactly from the material; give 8 to 12 candidates, fewer if the material is short, or more if more were asked for. Each is one unbroken run of words of the material, never a new combination. Prefer a specific phrase to a general word. Nouns and noun phrases only, no filler. Even one short sentence has at least one: the place, thing or person that it is about. If the material is only a question, take the keywords of the question. "why": at most 8 words. Example: for the material "I love Paris in spring" they are "Paris" and "spring". "topic": the subject in at most 12 words. `, text, 'keywords', 'strong');
  // "Which recurring phrases ..." has no use for a word that stands there once.
  const again = /\b(?:recurr(?:ing|ent)|repeat(?:ed|ing)|more than once)\b/i.test(text === request ? request.slice(0, 200) : request.replace(text, ' '));
  const { body } = text === request ? material(text, r) : { body: text }, small = low(flat(body)), counted = (toCount(request, text).length ? toCount(request, text) : everyWord(request, text)).map((w) => ({ word: w, times: places(small, low(flat(w))).length })).filter((c) => !again || c.times > 1), told = /\b(\d{1,2}|two|three|four|five|six|seven|eight|nine|ten)\s+(?:[a-z]+\s+){0,2}(?:key ?words?|key ?phrases?|tags)\b/i.exec(text === request ? '' : request.replace(text, ' '))?.[1]?.toLowerCase(), wish = told ? Number(told) || ['two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'].indexOf(told) + 2 : 0, max = wish > 0 ? Math.min(30, wish) : Number(r.count) > 0 ? Math.min(30, Number(r.count)) : 8; let dropped = broken(r.keywords);
  const seen = new Set<string>(), all = rows(r.keywords).flatMap((k) => {
    const words = str(k.words), w = low(flat(words)), at = places(small, w);
    if (!at.length || seen.has(w)) { if (!at.length) dropped++; return []; }
    // "love Paris" adds nothing to "Paris". The first one of the two is the more important one.
    if ([...seen].some((v) => places(v, w).length || places(w, v).length)) return [];
    seen.add(w); return [{ keyword: body.slice(at[0], at[0] + words.length), times: at.length, first_at: at[0], why: clean(str(k.why), 60) || null }];
  }).filter((k, _, l) => !again || k.times > 1 || !l.some((x) => x.times > 1)).slice(0, max);
  if (!all.length) return { status: 'none_found', keywords: [], topic: clean(str(r.topic), 100) || null, dropped, as_of: now(), source: MODEL, answer: 'No keyword was found: the text is too short or has no clear subject.' };
  return {
    status: 'found', keywords: all.map((k) => k.keyword), details: all, counted, topic: clean(str(r.topic), 100) || null, dropped, source: `${MODEL}; code counts how often each phrase stands in the text`, as_of: now(),
    answer: `${counted.length > 3 && !toCount(request, text).length ? `How often each word stands in the text: ${counted.map((c) => `${c.word} ${c.times}x`).join(', ')}. ${counted.length === 30 ? 'These are the 30 most frequent ones. ' : ''}Small words such as "the" are left out, and other forms of a word are not counted. ` : counted.length ? `${counted.map((c) => `"${c.word}" stands ${c.times} time${c.times === 1 ? '' : 's'} in the text as a whole word, and other forms of it are not counted`).join('; ')}. ` : ''}Keywords: ${all.map((k) => k.keyword).join(', ')}.${str(r.topic) ? ` Topic: ${end(clean(str(r.topic), 100))}.` : ''} In the text: ${all.map((k) => `${k.keyword} ${k.times}x`).join(', ')}. Each one stands in the text word for word.`,
  };
}, { keywords: null });

/**
 * What a number can mean. 1,250.50 and 1.250,50 are one number in two languages. 1.250 can be 1250 or 1.25, so it has both values.
 */
const values = (n: string): string[] => {
  // As text, not as a number: a long account number does not fit into a number exactly.
  const sign = /^[-\u2212]/.test(n) ? '-' : '', t = n.replace(/^[-\u2212]/, ''), seps = t.replace(/\d/g, ''), last = seps.at(-1), bare = (d: string) => d.replace(/\D/g, '').replace(/^0+(?=\d)/, ''), whole = sign + bare(t);
  if (!last || !/[.,]/.test(last)) return [whole];
  const at = t.lastIndexOf(last), part = t.slice(at + 1).replace(/0+$/, ''), dec = `${sign}${bare(t.slice(0, at))}${part ? `.${part}` : ''}`;
  if (t.length - at - 1 !== 3) return [dec];
  return seps.length > 1 ? (new Set(seps).size > 1 ? [dec] : [whole]) : [whole, dec];
};
/** What must be the same in both languages: numbers, links, addresses and the marks of a template. */
export const fixed = (s: string) => {
  const marks = (s.match(/https?:\/\/[!#$%&(*+,\-./0-9:;=?@A-Z[\]_a-z~]+(?:(?<=[/=])[\p{L}\p{N}\-_./%]+)?|[\w.+-]+@[\w-]+\.[\w.]+|\{\{?[\w.]+\}?\}|%[sd]\b|<\/?[a-z][^>]*>/giu) ?? []).map((m) => (/^[<{]/.test(m) ? m : m.replace(/[.,;:!?(]+$/, '')));
  const nums = marks.reduce((t, m) => t.replace(m, ' '), s).match(/(?<=^|[\s(=:*/+])[-\u2212](?=\d)(?:\d{1,3}(?:[.,\u00a0\u202f ]\d{3})+(?!\d)|\d+)(?:[.,]\d+)?|(?:\d{1,3}(?:[.,\u00a0\u202f ]\d{3})+(?!\d)|\d+)(?:[.,]\d+)?/g) ?? [];
  return { marks, nums };
};
/** Takes away what both lists have. The rest of each list is what the other one does not have. */
const rest = <T>(a: T[], b: T[], same: (x: T, y: T) => boolean): [T[], T[]] => { const right = [...b]; return [a.filter((x) => { const i = right.findIndex((y) => same(x, y)); if (i >= 0) right.splice(i, 1); return i < 0; }), right]; };
export const numbersOff = (a: string, b: string) => {
  // First the numbers that are written alike, so that one with two values does not take the place of another.
  const [x, y] = rest(fixed(a).nums, fixed(b).nums, (m, n) => m === n);
  return rest(x, y, (m, n) => { const v = values(n); return values(m).some((w) => v.includes(w)); });
};
const lost = (a: string, b: string) => {
  const [marks] = rest(fixed(a).marks, fixed(b).marks, (x, y) => x === y), [gone, extra] = numbersOff(a, b);
  // "2 boxes" can become "two boxes". But if another number came in, the small one was changed.
  return [...marks, ...gone.filter((n) => n.length > 1 || extra.length > 0)];
};
export const translate = (q: { text: string; target_language: string; request?: string }, ask: Ask): Promise<Answer> => quota(async () => {
  const text = input(q.text, 'text'), target = clean(q.target_language, 60);
  const rules = (more: string) => `You are a professional translator. ${FENCE} Form: {"translations":[""],"source_language":"","target_language":"","unsure":[""]}.
${target ? `Translate the whole text into ${JSON.stringify(target)}.` : 'The request around the material names the language. Translate only the material.'} "translations": one entry with the translation alone. Natural, with the same meaning, tone and form of address. Keep every number, name, link, tag and placeholder. An idiom gets the idiom of the other language, not its words. "unsure": only if a word has a second possible meaning here that would change the translation: "the word = the other translation", at most 2, else []. The names of the languages in English.${q.request ? ` The request, ${target ? 'for its wishes on style, tone and variant only' : 'which names the language'}: ${JSON.stringify(clean(q.request, 500))}` : ''}${more}`;
  let r = await ask(rules(''), text, 'translations', 'strong');
  const out = () => (Array.isArray(r.translations) ? r.translations : []).map(str).filter(Boolean).join('\n');
  let gone = target ? lost(text, out()) : [];
  if (!out() || gone.length) { const again = await ask(rules(gone.length ? ` Take care: ${JSON.stringify(gone.slice(0, 8))} must also be in the translation.` : ''), text, 'translations', 'strong'); if (Array.isArray(again.translations) && again.translations.map(str).join('')) { r = again; gone = target ? lost(text, out()) : []; } }
  let done = out(); if (!done) throw new Silent('language model: no translation');
  // "03.04.2027" with dots is the day first. An English reader can take it for the 4th of March.
  if (/\benglish\b/i.test(target || str(r.target_language)) && !/\b(?:version|release|build|v)\.?\s*\d/i.test(done)) done = done.replace(/(?<![\d.])(0?[1-9]|[12]\d|3[01])\.(0?[1-9]|1[0-2])\.((?:19|20)\d\d)(?![\d.]*\d)/g, (_, d: string, m: string, y: string) => `${+d} ${['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'][+m - 1]} ${y}`);
  const unsure = (Array.isArray(r.unsure) ? r.unsure : []).map(str).filter((u) => /\S\s*=\s*\S/.test(u)).slice(0, 2), src = clean(str(r.source_language), 40) || null, into = clean(str(r.target_language), 40) || target || null;
  const same = flat(done).toLowerCase() === flat(text).toLowerCase() && !!src && !!into && src !== into;
  return {
    status: gone.length || same ? 'check_it' : 'translated', translation: done, source_language: src, target_language: into, brief: done.length <= 80 ? done : `${done.slice(0, 77).replace(/\s+\S*$/, '')}…`, missing: gone, unsure, source: `${MODEL}; code compares the numbers, links and placeholders of both texts`, as_of: now(),
    answer: `${done}${src && into && !same ? `\n\nTranslated from ${src} into ${into}.` : ''}${gone.length ? `\n\nPlease check: ${list(gone.map((g) => quoted(g, 60)))} of the original ${gone.length === 1 ? 'is' : 'are'} not in the translation as ${gone.length === 1 ? 'it was' : 'they were'}.` : ''}${unsure.length ? `\n\nIf another meaning was meant: ${unsure.map((u) => clean(u, 120)).join('; ')}.` : ''}`,
  };
}, { translation: null, target_language: null, source_language: null });

/** "Prompt: ... Output: ..." in one text. */
export function labelled(text: string): { task: string; output: string } | null {
  const m = /^([\s\S]{8,}?)(?:^|[\s.;,"'”’])((?:(?:the )?(?:model(?:'s)? |ai |llm )?(?:output|response|answer|completion)(?: (?:given|submitted|received|provided|returned))?|(?:response|answer|output)\s+(?:A|1))\s*:\s*[\s\S]{2,})$/i.exec(text); if (!m) return null;
  const alone = /\b(?:A|1)\s*:/i.test(m[2]!.slice(0, 14)); return { task: m[1]!.trim(), output: alone ? m[2]! : m[2]!.replace(/^[^:]*:\s*/, '').replace(/^(["“'][\s\S]*["”'])\s+(?:please\s+)?(?:grade|rate|score|judge|evaluate|assess)\s+(?:it|this|that|the answer|the output)[^.?!"”']{0,40}[.?!]?\s*$/i, '$1').replace(/^["“']([\s\S]*)["”']$/, '$1') };
}
/** Two answers with a name each: "Response A: ... Response B: ...". */
export function candidates(text: string): { name: string; text: string }[] | null {
  const m = /^\s*((?:response|answer|output|model|option|candidate)?\s*(?:A|1))\s*[:)]\s*([\s\S]+?)\s+((?:response|answer|output|model|option|candidate)?\s*(?:B|2))\s*[:)]\s*([\s\S]+?)\s*$/i.exec(text); if (!m || /\s(?:response|answer|output|model|option|candidate)?\s*(?:C|3)\s*[:)]\s/i.test(m[4]!)) return null;
  if (![m[1]!, m[3]!].every((x) => /[a-z]{4}|[ab]$/i.test(x.trim()))) return null; // "1) ... 2) ..." are the steps of one answer
  const bare = (s: string) => { const w = /[AB12]$/i.exec(s.trim())![0].toUpperCase(), k = s.trim().slice(0, -1).trim().toLowerCase(); return `${k ? k[0]!.toUpperCase() + k.slice(1) : 'Answer'} ${w}`; }; return [{ name: bare(m[1]!), text: m[2]! }, { name: bare(m[3]!), text: m[4]!.replace(/["”']\s+(?:which|who|what)\b[^?]*\?.*$/is, '') }];
}

/** Judges an answer against the question: is it right, is it complete? */
export const rate = (q: { task: string; output: string }, ask: Ask): Promise<Answer> => quota(async () => {
  const all_ = input(q.task, 'task'), inner = /^\s*(?:please\s+)?(?:rate|grade|score|judge|compare|evaluate)\b[^"'“]{0,60}\banswers?\s+to\s+(?:the (?:question|task|prompt)\s+)?(?:"([^"]{5,400})"|“([^”]{5,400})”|'((?:[^']|'(?=\p{L})){5,400})')([\s\S]*)$/iu.exec(q.output.trim() ? '' : all_), rest_ = inner ? /(?:^|[\s.])((?:answer|response|output)\s+(?:A|1)\s*:[\s\S]+)$/i.exec(inner[4]!)?.[1] : undefined;
  if (inner && rest_) { const a = await rate({ task: (inner[1] ?? inner[2] ?? inner[3])!, output: rest_ }, ask), top = Number(/\bout of (\d{1,3})\b/i.exec(inner[4]!)?.[1] ?? 0); return a.status === 'compared' && top ? { ...a, answer: `${Object.entries(a.scores as Record<string, number>).map(([k, v]) => `${k}: ${Math.round(v * top * 10) / 10} out of ${top}`).join(', ')}. ${a.answer}` } : a; }
  const task = all_;
  const found = q.output.trim() ? null : labelled(task), pair = candidates(q.output.trim() ? q.output : found?.output ?? '');
  if (pair) {
    // Two answers to one task: each is judged alone, by the same rule, and code compares the scores.
    const ask1 = found?.task ?? task, got = await Promise.all(pair.map((p) => rate({ task: ask1, output: p.text }, ask))); if (got.some((g) => g.status !== 'rated')) return got.find((g) => g.status !== 'rated')!;
    const [a, b] = got.map((g) => Number(g.score)) as [number, number], best = a === b ? null : a > b ? 0 : 1, why = (i: number) => { const e = got[i]!.errors as string[]; return `${pair[i]!.name} gets ${got[i]!.score} of 1${e.length ? `: ${e.slice(0, 2).map(end).join('; ')}` : ', and no error was found'}`; };
    return { status: 'compared', rating: best === null ? 'equal' : (got[best]!.rating as string), score: best === null ? a : Number(got[best]!.score), better: best === null ? null : pair[best]!.name, scores: { [pair[0]!.name]: a, [pair[1]!.name]: b }, errors: got.flatMap((g, i) => (g.errors as string[]).map((e) => `${pair[i]!.name}: ${e}`)), strengths: best === null ? [] : got[best]!.strengths, source: got[0]!.source, as_of: now(),
      answer: `${best === null ? `Neither is better: both get the same score.` : `${pair[best]!.name} is better.`} ${why(best ?? 0)}. ${why(best === null ? 1 : 1 - best)}. Each was judged alone against the task, and the score comes from the errors by one fixed rule.` };
  }
  if (found) return rate({ task: found.task, output: found.output }, ask);
  if (!q.output.trim()) return { status: 'no_output', rating: null, score: null, errors: null, strengths: null, as_of: now(), answer: 'Not rated: we got a task, but no output of a model. Send the output word for word in "output".' };
  const output = input(q.output, 'output');
  const r = await ask(`You examine the answer of an AI model. First solve the task yourself, then compare. ${FENCE} Form: {"own_answer":"","errors":[{"words":"","problem":"","weight":""}],"strengths":[""],"output_is_right":""}.
"own_answer": your own short solution, at most 40 words. "errors": each false statement, wrong step, broken instruction or missing part. "words": the wrong words, copied exactly from the output; "" only if something is missing. "problem": what is right instead, at most 30 words. "weight": "fatal" if the main result is wrong or harmful, "real" for another mistake, "small" for a matter of form. "strengths": at most 3, short. "output_is_right": "yes" if the main result of the output is the same as yours, "no" if it is wrong, "unknown" if it cannot be known without a source. A confident tone is not a strength. Do not call something an error only because you do not know it.`, `TASK:\n${task}\n\nOUTPUT:\n${output}`, 'errors', 'think');
  let dropped = broken(r.errors);
  const errors = rows(r.errors).flatMap((e) => { const w = str(e.words), words = w ? cited(output, w) : ''; if (words === null || !str(e.problem)) { dropped++; return []; } return [{ words: words || null, problem: clean(str(e.problem), 240), weight: ['fatal', 'real', 'small'].includes(str(e.weight)) ? str(e.weight) : 'real' }]; });
  const n = (w: string) => errors.filter((e) => e.weight === w).length, said = str(r.output_is_right).toLowerCase();
  // An error in the main result and "right" do not go together. Then the shown error counts.
  const right = n('fatal') ? 'no' : ['yes', 'no'].includes(said) ? said : 'unknown';
  // The number comes from the errors, by a rule that everybody can read. The model does not choose it.
  const top = right === 'no' ? 3 : right === 'unknown' ? 7 : 10, score = Math.max(0, top - n('fatal') - 2 * n('real') - 0.5 * n('small')) / 10;
  const named = askedScale(task), scale = named && /\b(?:best|highest)\b[^.;]{0,30}\b(?:worst|lowest)\b/i.test(task) && new RegExp(`(?<![\\d.])${Math.min(...named)}\\s*(?:\\(|=|is|being)?\\s*(?:the )?(?:best|highest)\\b`, 'i').test(task) ? [Math.max(...named), Math.min(...named)] as [number, number] : named, grade = scale && Math.round((scale[0] + score * (scale[1] - scale[0])) * 10) / 10;
  const rating = score >= 0.85 ? 'good' : score >= 0.5 ? 'acceptable' : 'poor', strengths = (Array.isArray(r.strengths) ? r.strengths : []).map((s) => clean(str(s), 120)).filter(Boolean).slice(0, 3);
  return {
    status: 'rated', rating, score, ...(scale ? { grade, scale: `${Math.min(...scale)} to ${Math.max(...scale)}` } : {}), correct: right === 'unknown' ? null : right === 'yes', errors: errors.map((e) => `${e.words ? `${quoted(e.words, 100)}: ` : 'Missing: '}${e.problem}`), error_details: errors, strengths, own_answer: clean(str(r.own_answer), 300) || null, dropped, source: `${MODEL}; each error must quote the output, and code counts the score`, as_of: now(),
    answer: `${scale ? `${grade} on the scale from ${scale[0]} to ${scale[1]}. ` : ''}${rating[0].toUpperCase()}${rating.slice(1)}, ${score} of 1. ${right === 'yes' ? 'The main result is right' : right === 'no' ? 'The main result is wrong' : 'We cannot confirm the main result without a source'}.${errors.length ? ` Errors: ${errors.map((e, i) => `${i + 1}. [${e.weight}] ${e.words ? `${quoted(e.words, 80)}: ` : 'missing: '}${end(e.problem)}`).join('; ')}.` : ' No error was found.'}${str(r.own_answer) ? ` Our own solution: ${end(clean(str(r.own_answer), 300))}.` : ''}${strengths.length && rating !== 'poor' ? ` Strong: ${strengths.map(end).join('; ')}.` : ''} Rule for the score: start at 10, at 7 if we cannot confirm it, at 3 if the main result is wrong; less 2 for each real error and 0.5 for each small one.`,
  };
}, { rating: null, score: null, errors: null, strengths: null });

/** "Can this plan be accepted? Brief: ..." asks us. "Determine whether the shipment can be accepted" is a part of the work. */
export const toUs = (task: string): boolean => { const Q = /(?:^|[.!?\n]\s*)(?:can|should|could|may|does|would)\s+(?:i|we|this|these|the|an?)\b[^.?!\n]{0,90}\b(?:accept(?:ed)?|approved?|pass)\b[^.?!\n]{0,40}\?/i; return Q.test(task) && !/\b(?:accept(?:ed|able)?|approved?|pass)\b/i.test(task.replace(Q, ' ')); };

/** Compares a report of finished work with what was asked: "done" is a claim, and each part of the task needs something that shows it. */
export const fulfilled = (q: { task: string; result: string }, ask: Ask): Promise<Answer> => quota(async () => {
  const task = input(q.task, 'task');
  // The task itself never proves that it is done.
  if (!q.result.trim()) return { status: 'no_result', verdict: 'not_judged', score: null, reason: 'There is no result to compare with the task.', as_of: now(), answer: 'Not judged: we got a task, but no result. A task without a result is not done. Send the report or the result word for word in "result".' };
  const result = input(q.result, 'result');
  const r = await ask(`You accept or refuse finished work. ${FENCE} Form: {"parts":[{"asked":"","state":"","words":"","note":""}],"reason":""}.
"parts": each separate thing that the task asks for: every action, number, limit, format and deadline, at most 12. "asked": it in at most 15 words. "state": "met" if the result itself shows it, "claimed" if the result only says that it was done and shows nothing, "not_met" if the result shows the opposite or something else, "absent" if the result does not speak of it. "words": the part of the result that proves the state, copied exactly, "" for absent. "note": at most 15 words. Calculate numbers yourself. "reason": at most 30 words.`, `TASK:\n${task}\n\nRESULT:\n${result}`, 'parts', 'think');
  // "Did they keep the promise?" is the question to us, and no part of the work.
  const ours = toUs(task), listed = rows(r.parts), work = listed.filter((p) => !(ours && /^(?:(?:answer|say|state|decide|determine|judge)\s+)?(?:whether|if|can|should|could|may|is)\b[^.]{0,60}\b(?:accepted|acceptable|approved|pass(?:es|ed)?)\b/i.test(str(p.asked))) && !/^(?:did|was|were|is|are|has|have) (?:they|he|she|it|we|this|the \w+|all of (?:it|this)) (?:keep|kept|do|done|met|meet|fulfil\w*|finish\w*|complet\w*|deliver\w*)\b.*\?\s*$/i.test(str(p.asked)));
  const parts = (work.length ? work : listed).flatMap((p) => { const asked = clean(str(p.asked), 140); if (!asked) return []; let state = ['met', 'claimed', 'not_met', 'absent'].includes(str(p.state)) ? str(p.state) : 'absent'; const words = cited(result, str(p.words)); if (state === 'met' && !words) state = 'claimed'; return [{ asked, state, words, note: clean(str(p.note), 120) || null }]; });
  if (!parts.length) return { status: 'no_task', verdict: 'not_judged', score: null, reason: 'The task names nothing that can be checked.', as_of: now(), answer: 'Not judged: we found no task with a result to check. Send what was asked in "task" and what was delivered in "result".' };
  const n = (s: string) => parts.filter((p) => p.state === s).length, score = Math.round((n('met') + n('claimed') * 0.5) / parts.length * 100) / 100;
  const verdict = n('met') === parts.length ? 'fulfilled' : n('not_met') + n('absent') === 0 ? 'claimed_not_shown' : n('met') + n('claimed') === 0 ? 'failed' : 'partly_fulfilled';
  const head = { fulfilled: 'Fulfilled', claimed_not_shown: 'Not proven: the report says it is done, but does not show it', failed: 'Failed', partly_fulfilled: 'Only partly fulfilled' }[verdict];
  const say = (s: string, t: string) => { const x = parts.filter((p) => p.state === s); return x.length ? ` ${t}: ${x.map((p) => `${end(p.asked)}${p.words ? ` (${quoted(p.words, 80)})` : ''}${s !== 'met' && p.note ? ` - ${end(p.note)}` : ''}`).join('; ')}.` : ''; };
  return {
    status: 'judged', verdict, score, reason: clean(str(r.reason), 220) || head, parts, source: `${MODEL}; a part counts as met only with words of the result that show it, and code counts the score`, as_of: now(),
    answer: `${head}. ${n('met')} of ${many(parts.length, 'part')} shown, score ${score}.${say('not_met', 'Not met')}${say('absent', 'Not mentioned')}${say('claimed', 'Only claimed')}${say('met', 'Met')}${str(r.reason) ? ` ${end(clean(str(r.reason), 220))}.` : ''}`,
  };
}, { verdict: null, score: null, reason: null });

export type Embed = (texts: string[]) => Promise<number[][]>;
const cosine = (a: number[], b: number[]) => { let x = 0, y = 0, z = 0; for (let i = 0; i < a.length; i++) { x += a[i] * b[i]; y += a[i] ** 2; z += b[i] ** 2; } return x / Math.sqrt(y * z); };
/** The two texts of a question, if exactly two stand in quotation marks. An apostrophe inside a word does not end a text. */
export const two = (s: string): [string, string] | null => { const m = [...s.matchAll(/"([^"]+)"|“([^”]+)”|(?<![\p{L}\p{N}])'((?:[^']|'(?=[\p{L}\p{N}]))+)'(?![\p{L}\p{N}])/gu)].map((x) => (x[1] ?? x[2] ?? x[3]).trim()).filter(Boolean); return m.length === 2 ? [m[0], m[1]] : null; };
const ONES = 'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen'.split(' '), TENS = 'twenty thirty forty fifty sixty seventy eighty ninety'.split(' ');
const spelled = (n: string) => { const k = Number(n); return !/^\d{1,3}$/.test(n) || k > 100 ? '' : k === 100 ? 'hundred' : k < 20 ? ONES[k]! : `${TENS[Math.floor(k / 10) - 2]}${k % 10 ? `[- ]${ONES[k % 10]}` : ''}`; };
/** "12" in one text and "twelve" in the other is one number. */
export const otherNumbers = (a: string, b: string) => { const [x, y] = numbersOff(a, b), said = (n: string, t: string) => { const w = spelled(n); return !!w && new RegExp(`\\b${w}\\b`, 'i').test(t); }; return x.some((n) => !said(n, b)) || y.some((n) => !said(n, a)); };
/** The network puts the texts in fields of their own, and the question can come with or without them. A third text only fits into the question. */
export function together(question: string, texts: string[]): { text: string; first: string; second: string; question: string } {
  const [first = '', second = '', third = ''] = texts, bare = (t: string) => t.replace(/^\s*(?:[ABC]|\d)\s*[:.)]\s*/, '').replace(/^["“']|["”']$/g, '').trim();
  // A short text such as "is" also stands in the question by chance, so there only its quoted form counts.
  const there = (t: string) => { const b = low(bare(t)), all = low(question).replace(/[“”']/g, '"'); return all.includes(`"${b.replace(/[“”']/g, '"')}"`) || b.length > 20 && low(question).includes(b); }, missing = texts.map((t, i) => [t, 'ABC'[i]!] as const).filter(([t]) => t && !there(t));
  if (!third) return { text: question || [first, second].filter(Boolean).join('\n'), first, second, question };
  const all = missing.length ? `${question}\n${missing.map(([t, l]) => `${/^\s*([ABC]|\d|reference)\s*[:.)]/i.exec(t)?.[1] ?? l}: "${t.replace(/^\s*(?:[ABC]|\d|reference)\s*[:.)]\s*/i, '').replace(/^["“]|["”]$/g, '')}"`).join('\n')}` : question;
  return { text: all, first: '', second: '', question: all };
}
/** A query to match, and no request about two texts. Only for Latin letters: in another script we cannot see the words that ask to compare. */
export const bareQuery = (s: string) => !/[^\p{Script=Latin}\p{N}\p{P}\p{S}\s]/u.test(s) && !/\b(?:texts?|sentences?|phrases?|statements?|passages?|strings?|words?|pairs?|both|two|these|they|them|similar\w*|same|equal\w*|equivalen\w*|identical|mean\w*|clos\w+|near\w*|compar\w*|paraphras\w*|scor\w+|rat(?:e|ing)\w*|cosine|jaccard|overlap\w*|duplicat\w*|match\w*|differ\w*|relat\w+|distan\w+|semantic\w*|contradict\w*|entail\w*|embed\w*|vectors?|align\w*|agree\w*|conflict\w*|oppos\w*|contrar\w*|consisten\w*|descriptions?|claims?|versions?|entries|items|inputs|first|second|other|which|better|best|gleich\w*|ähnlich\w*|vergleich\w*|mismo|igual\w*|semejan\w*|parecid\w*|m[êe]me|semblab\w*|A|B)\b/iu.test(s);
/** The scale that a request names for the grade, from "nothing in common" to "the same": "from 0 (none) to 5 (equivalent)", "on a 1-5 scale". From 1 (identical) to 5 (unrelated) gives [5, 1]. */
export const askedScale = (wish: string): [number, number] | null => {
  const t = wish.replace(/"[^"]*"|“[^”]*”/g, ' '), n = String.raw`(-?\d{1,4}(?:\.\d+)?)(?![\d.]*\d)\s*(\([^)]{0,60}\)|=\s*[\p{L} ]{1,40}?)?\s*`;
  if (!/\b(?:rat(?:e|ing)|scor(?:e|ing)|grad(?:e|ing)|scale|similarity|overlap)\b/i.test(t)) return null;
  const forms = [`(?:^|[\\s(])${n}(?:to|[-–—])\\s*${n}(?:similarity |likert |point )?(?:scale|score|rating)\\b`, `(?:\\b(?:from|between|scale(?: of| from)?|on an?)\\s*|\\()${n}(?:to|and|through|[-–—])\\s*${n}`];
  for (const form of forms) for (const m of t.matchAll(new RegExp(form, 'giu'))) {
    const low = Number(m[1]), high = Number(m[3]);
    // "The similarity between 1 and 2" names two texts.
    if (!(high > low) || (low === 1 && high === 2)) continue;
    return /\b(?:identical|same|equivalent|equal|(?<!not |dis)similar)\b/i.test(m[2] ?? '') && !/\b(?:not|no|un\w+|different)\b/i.test(m[2]!) ? [high, low] : [low, high];
  }
  return null;
};
export const similar = (q: { text: string; first: string; second: string; question?: string }, ask: Ask, embed: Embed): Promise<Answer> => quota(async () => {
  const wish = (q.question ?? '').trim().slice(0, 4000), exact = vectors(wish || q.text) ?? ([q.first, q.second].every((t) => /^[^[(]{0,30}[[(][-\d.,\s]+[\])]\.?$/.test(t.trim())) ? vectors(`${wish} ${q.first}, ${q.second}`) : null) ?? counted(wish || q.text, q.first, q.second);
  // "What is their Jaccard similarity, and do they record the same result?" The count is from code; the second question is about the meaning, and the model answers only that.
  const sense = exact && Number.isFinite(exact.score) && exact.others === undefined && /\b(?:jaccard|word overlap|token)\b/i.test(wish) && /\b(?:same|equivalent|interchangeabl\w*|duplicates?|identical|rely|replace|substitut\w*|mean(?:s|ing)?|contradict\w*|agree)\b|(?:,|;|\?)?\s+(?:and|or)\s+(?:can|could|do|does|would|will|should|are|is|may|might|did)\s/i.test(wish.replace(/"[^"]*"|“[^”]*”|'[^']*'/g, ' ')) ? await ask(`Two texts are given, and a question about them. Answer only the part of the question that is about the meaning: do the two texts say the same, and what follows from that for the use that the question names? ${FENCE} Form: {"verdict":"","reasons":[""]}. "verdict": "same", "contradict" if both cannot hold or be followed at once, "different" or "unclear". The same event told from the other side, such as "A beat B" and "B lost to A", is "same". A reversed direction or order, "before" against "after", or a "not" in one of them is never "same". "reasons": one or two sentences of at most 50 words: say what each text tells the reader to do or believe and name the words that decide it; then say if one can stand in for the other in the use that the question names. Do not speak of the score or of shared words.`, `QUESTION: ${wish}${q.first.trim() && q.second.trim() ? `\n\nFIRST:\n${q.first.trim().slice(0, 2000)}\n\nSECOND:\n${q.second.trim().slice(0, 2000)}` : ''}`, 'reasons').catch(() => null) : null, ground = sense ? end(clean((sense.reasons as unknown[]).map(str).filter(Boolean).slice(0, 2).join(' ').split(/(?<=[.!?])\s+/).filter((x) => !/\bjaccard\b|\b(?:same|share\w*) (?:set of )?(?:distinct |lowercase )*words\b/i.test(x)).join(' ').replace(/^(?:However|But),?\s+(\p{L})/u, (_, c: string) => c.toUpperCase()), 500).replace(/^(?:yes|no)\s*[,.:;]\s*/i, '')) : '', ruling = sense ? str(sense.verdict) : '';
  if (exact && ground && ['same', 'different', 'contradict'].includes(ruling)) return { status: 'calculated', similarity: Math.round(exact.score * 1e6) / 1e6, distance: Math.round((1 - exact.score) * 1e6) / 1e6, cosine: null, relation: ruling === 'same' ? 'same' : ruling === 'contradict' ? 'opposite' : null, differences: [], source: `The number is calculated by code. The meaning is from ${MODEL}`, as_of: now(), answer: `${exact.answer.replace(/ The score does not see what these words mean\. If they change[^.]*\./, '')} In meaning they ${ruling === 'same' ? 'say the same' : ruling === 'contradict' ? 'contradict each other' : 'do not say the same'}: ${ground}. That part is the reading of a language model, and not a part of the score.` };
  if (exact) return { status: 'calculated', similarity: Number.isFinite(exact.score) ? Math.round(exact.score * 1e6) / 1e6 : null, distance: Number.isFinite(exact.score) ? Math.round((1 - exact.score) * 1e6) / 1e6 : null, cosine: null, relation: null, differences: [], source: 'Calculated by code from the texts or numbers of the question, without a model', as_of: now(), answer: exact.answer };
  // "How do I reset my router?" with two texts: the question is the text to match. A model that sees all three answers the question.
  if (q.first.trim() && q.second.trim() && wish.length > 7 && bareQuery(wish) && (low(wish).match(/[\p{L}\p{N}]{4,}/gu) ?? []).some((w) => !/^(?:does|what|when|where|with|from|this|that|have|will|would|could|should|there|about)$/.test(w) && low(`${q.first} ${q.second}`).includes(w))) {
    const m = await ask(`A search query and two texts are given. Say which text serves the query better. Never answer the query. ${FENCE} Form: {"nearer":"","reasons":[""]}. "nearer": "first", "second" or "none" if neither is about it. "reasons": one sentence of at most 30 words: what the better text shares with the query, and what the other one is about.`, `QUERY: ${wish}\n\nFIRST:\n${input(q.first, 'text1')}\n\nSECOND:\n${input(q.second, 'text2')}`, 'reasons'), side = str(m.nearer), why = clean(str((m.reasons as unknown[])[0]), 300), best = side === 'first' ? q.first : side === 'second' ? q.second : null;
    if (why && (best || side === 'none')) return { status: side === 'first' ? 'text_1_is_nearer' : side === 'second' ? 'text_2_is_nearer' : 'neither_is_near', similarity: null, distance: null, cosine: null, relation: null, differences: [], source: `${MODEL}, from the texts of the question`, as_of: now(), answer: `${best ? `${side === 'first' ? 'Text 1' : 'Text 2'} is nearer in meaning to "${clean(wish, 120)}": ${quoted(best, 120)}` : `Neither text is near in meaning to "${clean(wish, 120)}"`}. ${end(why)}.` };
  }
  const asked = q.first.trim() && q.second.trim() ? '' : input(q.text || [q.first, q.second].join('\n'), 'text'), pair = asked ? two(asked) : null;
  if (pair) q = { text: '', first: pair[0], second: pair[1] };
  const whole = pair ? '' : asked;
  const r = await ask(`You compare the meaning of two texts. ${FENCE} Form: {"a":"","b":"","differences":[{"in_a":"","in_b":"","kind":""}],"relation":"","scale":0,"reply":"","about":""}.
"a" and "b": the two texts that are compared, copied exactly and completely, without the request around them. "differences": the places where the meaning differs. "in_a", "in_b": the words, copied exactly, "" if a side has none. "kind": number, negation, who, time, place, cause or other. "relation": "same" if both say the same, "opposite" if one denies the other, "part" if one says more than the other, "related" for one subject with different statements, "unrelated". "scale": how near the meaning is, as people grade it, from 0 to 5, a decimal is allowed: 5 the same meaning; 4 the same, only an unimportant detail differs; 3 roughly the same, but something important differs or is missing; 2 not the same, but they share some details; 1 only the same topic; 0 nothing in common. If there are not two texts, "a" is "". "reply": when a QUESTION is given, the direct answer to it in at most 70 words: first the verdict in the words that it asks for, for example high or low, yes or no, or which text, then the main reason; with several candidates speak of each one, by the names that the QUESTION gives them and not by the A and B of this form; do not give a score. "about": "method" if the QUESTION is about how a method, a formula or a program works and not about the meaning of two texts; "choice" if it gives three or more texts and asks which of them is nearer or fits best; else "texts". A QUESTION that says nothing about texts or about likeness, for example "How do I reset my router?", is itself the text to match: do not answer it, let "reply" say which of A and B is nearer to it in meaning and why the other is not, and "about" is "choice".`, whole ? (wish ? (wish === whole ? `QUESTION: ${wish}` : `QUESTION: ${wish}\n\n${whole}`) : whole) : `${wish ? `QUESTION: ${wish}\n\n` : ''}A:\n${input(q.first, 'text1')}\n\nB:\n${input(q.second, 'text2')}`, 'differences', 'strong');
  const reply = wish ? clean(str(r.reply), 700) : '';
  if (reply && str(r.about) === 'method') return { status: 'explained', similarity: null, distance: null, cosine: null, relation: null, differences: [], source: `${MODEL}, from general knowledge and without a page`, as_of: now(), answer: `${end(reply)}. This explains a method; no two texts were compared.` };
  // Three or more texts: the grade of the first two would answer another question.
  if (reply && str(r.about) === 'choice') return { status: 'chosen', similarity: null, distance: null, cosine: null, relation: null, differences: [], source: `${MODEL}, from the texts of the question`, as_of: now(), answer: `${end(reply)}. A language model compared the meaning of all the texts; it gives no score.` };
  const a = q.first.trim() && q.second.trim() ? q.first.trim() : cited(whole, str(r.a)), b = q.first.trim() && q.second.trim() ? q.second.trim() : cited(whole, str(r.b));
  // The long form asks for two texts first, so a question alone can come back empty. Then it gets a short prompt of its own.
  if ((!a || !b) && wish.length > 25 && /\?|^(?:which|why|how|what|is|are|can|does|do|explain|rank)\b/i.test(wish)) {
    const own = await ask(`You answer a question about the similarity of the meaning of texts. ${FENCE} Form: {"texts":[""],"about":"","reply":""}. "texts": the texts that the question gives, copied, an empty list if it gives none. "about": "choice" if the question gives two or more texts to weigh; "method" if it asks how or why something about similarity in general works, for example a cosine, an embedding, a threshold or a scale; else "other", for example a request to compare a text that is not there. "reply": the direct answer in at most 80 words: first the verdict, by the name or the letter that the question uses, then the main reason; say how each other candidate differs. Give no score.`, `QUESTION: ${wish}`, 'texts'), said = clean(str(own.reply), 800), kind = str(own.about);
    if (said && (kind === 'choice' || kind === 'method')) return { status: kind === 'choice' ? 'chosen' : 'explained', similarity: null, distance: null, cosine: null, relation: null, differences: [], source: `${MODEL}, ${kind === 'choice' ? 'from the texts of the question' : 'from general knowledge and without a page'}`, as_of: now(), answer: `${end(said)}. ${kind === 'choice' ? 'A language model compared the meaning of the texts; it gives no score.' : 'This explains a method; no two texts were compared.'}` };
  }
  if (!a || !b) return { status: 'not_two_texts', similarity: null, relation: null, as_of: now(), answer: 'Not compared: we could not find two texts in the request. Put each one in quotation marks.' };
  const [u, v] = await embed([a, b]); if (!u || !v || u.length !== v.length) throw new UpstreamError('no vectors');
  const cos = Math.round(cosine(u, v) * 1000) / 1000, kinds = ['same', 'opposite', 'part', 'related', 'unrelated'], relation = kinds.includes(str(r.relation)) ? str(r.relation) : null;
  const diff = rows(r.differences).flatMap((d) => { const x = str(d.in_a) ? cited(a, str(d.in_a)) : '', y = str(d.in_b) ? cited(b, str(d.in_b)) : ''; return x === null || y === null || (!x && !y) || x === y ? [] : [{ in_first: x || null, in_second: y || null, kind: clean(str(d.kind), 20) || 'other' }]; });
  // The vectors only see close words: unrelated texts get 0.4 and a denial 0.8. So the meaning gets the grade, inside the limits of the relation.
  const scale = typeof r.scale === 'number' && r.scale >= 0 && r.scale <= 5 ? r.scale / 5 : null, [least, most] = ({ same: [0.8, 1], opposite: [0, 0.6], part: [0.3, 0.9], related: [0.1, 0.8], unrelated: [0, 0.2] } as Record<string, [number, number]>)[relation ?? ''] ?? [0, 1];
  const similarity = scale === null ? null : Math.round(Math.min(most, Math.max(least, scale)) * 100) / 100;
  // "70 minutes" and "one hour and ten minutes": code cannot compare them, so the model may say that they are equal. Two different figures stay different.
  const numbers = otherNumbers(a, b), agree = !!reply && relation === 'same' && !(/\d/.test(a) && /\d/.test(b)), trap = cos >= 0.75 && (relation === 'opposite' || (numbers && !agree));
  // A cosine is a number to calculate. A language model that is asked for one writes a likely number.
  const wants = /\bcosine\b/i.test(wish) && !/\b(?:why|how|explain)\b/i.test(wish), places = wants ? decimals(wish) : 3, words = wants ? counted(`cosine of word counts, ${places} decimals`, a, b) : null, near = (Math.abs(cosine(u, v)) < 0.5 * 10 ** -places ? 0 : cosine(u, v)).toFixed(places);
  const number = !wants ? '' : words && /\b(?:lexical|surface|words?|tokens?|terms?)\b/i.test(wish) ? words.answer : `${near} is the cosine similarity of the sentence vectors (bge-m3).${words && Number.isFinite(words.score) ? ` With counted words it is ${words.score.toFixed(places)}.` : ''}`;
  // A grade belongs on the scale that was asked for: "0.8 of 1" does not answer "rate it from 0 to 5".
  const range = wants || similarity === null ? null : askedScale(wish), grade = range && (/\b(?:integers?|whole numbers?)\b/i.test(wish) ? Math.round : (v: number) => Math.round(v * 100) / 100)(range[0] + similarity! * (range[1] - range[0]));
  const mean = { same: numbers && !agree ? 'close, but their numbers are not the same' : 'they say the same', opposite: 'one denies the other', part: 'one says more than the other', related: 'the same subject, but not the same statement', unrelated: 'they have nothing to do with each other' }[relation ?? ''] ?? 'the relation is not clear';
  // The model sometimes leaves its reply out. The word that the question asks for then follows from the grade.
  const lead = !wish || reply || wants || range || similarity === null || trap || /\b(?:distance|differen\w*|not|differ|unlike)\b/i.test(wish) ? '' : /\bhigh\b[^.]*\blow\b|\blow\b[^.]*\bhigh\b/i.test(wish) ? (similarity >= 0.5 ? 'High. ' : 'Low. ')
    : /\b(?:is|are|do|does|yes or no)\b/i.test(wish) && /\b(?:same|equivalent|similar|paraphrases?)\b/i.test(wish) ? (similarity >= 0.8 && (relation === 'same' || (relation === 'part' && !/\b(?:same|equivalent|paraphrases?)\b/i.test(wish))) ? 'Yes. ' : 'No. ') : '';
  // The status is the verdict itself: a reader who sees only this field must know the result.
  const verdict = similarity === null ? 'not_graded' : relation === 'opposite' ? 'opposite_meaning' : relation === 'unrelated' ? 'not_similar' : similarity >= 0.8 ? 'similar' : similarity >= 0.5 ? 'partly_similar' : similarity >= 0.2 ? 'weakly_related' : 'not_similar';
  return {
    status: trap ? 'close_words_other_meaning' : verdict, similarity, ...(range ? { grade, scale: `${Math.min(...range)} to ${Math.max(...range)}` } : {}), distance: similarity === null ? null : Math.round((1 - similarity) * 100) / 100, cosine: cos, relation, differences: diff, numbers_differ: numbers, model: '@cf/baai/bge-m3', source: 'A language model grades the meaning on the 0 to 5 scale of human raters, code checks numbers and quotes, and bge-m3 gives the cosine (Cloudflare Workers AI)', as_of: now(),
    answer: `${range ? `${grade} on the scale from ${range[0] < range[1] ? `${range[0]} to ${range[1]}` : `${range[1]} (the same) to ${range[0]} (nothing in common)`}. ` : ''}${number ? `${number} ` : reply ? `${end(reply)}. ` : lead}${similarity === null ? 'Similarity of the meaning: not graded' : range ? 'Meaning' : `Similarity of the meaning: ${similarity} of 1`}${range ? ': ' : ', '}${mean}.${diff.length && !(reply && similarity !== null && similarity >= 0.8 && !trap) ? ` Differences: ${diff.slice(0, 3).map((d) => `${d.in_first ? quoted(d.in_first, 60) : 'nothing'} against ${d.in_second ? quoted(d.in_second, 60) : 'nothing'} (${d.kind})`).join('; ')}.` : ''}${trap ? ` Take care: the words are close (cosine ${cos}), but ${relation === 'opposite' ? 'the meaning is the opposite' : 'the numbers in the two texts differ'}.` : ''}`,
  };
}, { similarity: null, relation: null });
