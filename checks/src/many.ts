import type { Answer } from './errors.ts';

/* Parts of a request that code reads better than a language model: lists, counts, days and limits of length. Each function gives null when a part is unclear. */
const MONTH = 'January|February|March|April|May|June|July|August|September|October|November|December', stamp = () => new Date().toISOString();

/** "1) 'Great battery' 2) 'Not bad'": two to eight quoted texts with their numbers, in order. */
export function numbered(s: string): { n: string; text: string }[] | null {
  const l = [...s.matchAll(/(?<![\p{L}\p{N}])(?:(?:review|message|text|comment|ticket|item)\s+)?(\d|[A-H])\s*[).:]\s*(?:"([^"]{2,600})"|“([^”]{2,600})”|'((?:[^']|'(?=\p{L})){2,600})'(?![\p{L}\p{N}]))/giu)].map((m) => ({ n: m[1]!.toUpperCase(), text: (m[2] ?? m[3] ?? m[4])!.trim() }));
  return l.length > 1 && l.length < 9 && l.every((x, i) => x.n === String(i + 1) || x.n === 'ABCDEFGH'[i]) ? l : null;
}
/** The labels of "exactly one of billing, bug, feature" and "(positive, negative or mixed)". */
export function labelsIn(s: string): string[] {
  const m = /\b(?:exactly one of|one of|either|as(?! (?:exactly|one|either))|into|labels?:|categories:)\s+(?:the (?:labels|categories)\s+)?["'“‘]?((?:[\p{L}][\p{L} -]{1,30}?["'”’]?\s*(?:,\s*(?:or\s+|and\s+)?|\s+or\s+|\s+and\s+|\s*\/\s*)["'“‘]?){1,9}[\p{L}][\p{L}-]{1,30})/u.exec(s);
  return m ? [...new Set(m[1]!.split(/\s*(?:,\s*(?:or|and)?|\bor\b|\band\b|\/)\s*/).map((x) => x.replace(/["'“”‘’]/g, '').trim()).filter(Boolean))] : [];
}
/** Each text is judged alone, and all results stand in the order of the request. */
export async function eachOf(l: { n: string; text: string }[], key: string, run: (text: string) => Promise<Answer>, json = false): Promise<Answer> {
  const got = await Promise.all(l.map((x) => run(x.text))), lost = got.find((g) => typeof g[key] !== 'string'); if (lost) return lost;
  const names = got.map((g) => String(g[key])), why = (g: Answer) => (typeof g.reason === 'string' && g.reason ? ` (${g.reason.replace(/[.\s]+$/, '')})` : '');
  return { ...got[0]!, status: 'several', [key]: names.join(', '), score: null, mixed: null, aspects: null, evidence: null, second: null, confidence: null, reason: null, results: got.map((g, i) => ({ n: l[i]!.n, [key]: names[i], score: g.score ?? g.confidence ?? null, reason: g.reason ?? null })), as_of: stamp(), answer: `${json ? JSON.stringify(names) : l.map((x, i) => `${x.n}: ${names[i]}`).join('; ')}. ${got.map((g, i) => `${l[i]!.n}: ${names[i]}${why(g)}`).join('; ')}. Each text was judged alone.` };
}
/** "What is the sentiment of the customer's comment?" names a text and brings none. */
export const noText = (s: string) => s.length < 160 && /^(?:what|how|which|is|does|can you|could you|please|analy[sz]e|classify|rate|judge)\b/i.test(s.trim()) && /\b(?:the|this|that|my|our|a|attached|following)\s+(?:[\p{L}'’]+\s+){0,2}(?:comment|review|message|text|feedback|email|post|tweet|letter)\b[^"'“‘:]{0,30}[?.]?\s*$/iu.test(s.trim()) && !/["“:]/.test(s);

const SMALL = new Set("a an the and or but nor so yet if then than that this these those is are was were be been being am do does did have has had will would can could may might must shall should of in on at to for from by with about into over under up down out off as it its he she they we you i me him her us them my your his our their not no when while where who whom which what why how there here also just very too more most some any each all both".split(' '));
/** "The five most frequent words, with their counts": counted, and not chosen. */
export function mostFrequent(s: string, body: string | null): Answer | null {
  const m = /\b(\d{1,2}|two|three|four|five|six|seven|eight|nine|ten)?\s*most (?:frequent|common|used|repeated)\s+(?:content |meaningful |important |single )?words?\b/i.exec(s); if (!m || !body || body.length < 20) return null;
  const n = Math.min(30, /^\d/.test(m[1] ?? '') ? Number(m[1]) : ['two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'].indexOf((m[1] ?? 'five').toLowerCase()) + 2), skip = /\b(?:ignor\w*|without|exclud\w*|skip\w*|content|meaningful|stop ?words?)\b/i.test(s), c = new Map<string, number>();
  for (const w of body.toLowerCase().match(/\p{L}[\p{L}\p{N}]*(?:['’-][\p{L}\p{N}]+)*/gu) ?? []) if (!skip || !SMALL.has(w)) c.set(w, (c.get(w) ?? 0) + 1);
  const all = [...c].sort((a, b) => b[1] - a[1]), top = all.slice(0, n), last = top.at(-1)?.[1], tie = last === undefined ? [] : all.slice(n).filter((x) => x[1] === last); if (!top.length) return null;
  return { status: 'counted', keywords: top.map(([w]) => w), counts: Object.fromEntries(top), source: 'counted by code in the text of the question', as_of: stamp(), answer: `${top.map(([w, k]) => `${w} (${k})`).join(', ')}. Counted by code, with capitals and small letters as one${skip ? ', and without small words such as "the" and "and"' : ''}.${tie.length ? ` ${tie.length === 1 ? `"${tie[0]![0]}" stands` : `${tie.length} more words stand`} just as often as the last one (${last}), so the cut there is by order in the text.` : ''}` };
}

/** "12, 13, 14 ... The limit is 32 GB. Mean, p95, peak; can it go down to 16 GB?" */
export function sampled(s: string): Answer | null {
  const runs = [...s.matchAll(/(?<![\d.,])\d+(?:\.\d+)?%?(?:\s*(?:,\s*(?:and\s+)?|;\s*|\s+and\s+)\d+(?:\.\d+)?%?){4,199}(?![\d]|\.\d)/g)]; if (runs.length !== 1 || /\b(?:odd|outlier|anomal\w*|unusual)\b/i.test(s)) return null;
  if (/\d,\d{3}(?!\d)/.test(s)) return null; // "400, 1,200": the comma has two meanings
  // "16 GB of RAM ... usage in MB": two units need a conversion, so the other reader takes it.
  if (new Set((s.match(/(?<![A-Za-z])(?:GB|GiB|MB|MiB|TB|vCPUs?|cores?|Mbps|ms)(?![A-Za-z])/g) ?? []).map((x) => x.replace(/s$/, ''))).size > 1) return null;
  const v = runs[0]![0].match(/\d+(?:\.\d+)?/g)!.map(Number), before = s.slice(0, runs[0]!.index), rest = `${before} ${s.slice(runs[0]!.index + runs[0]![0].length)}`, unit = /%/.test(runs[0]![0]) ? '%' : /\b(?:in\s+)?(GB|GiB|MB|MiB|TB|%|vCPUs?|cores?|Mbps|ms)(?![A-Za-z])/.exec(before)?.[1] ?? /^\s*(GB|GiB|MB|MiB|TB|%|Mbps|ms)(?![A-Za-z])/.exec(s.slice(runs[0]!.index + runs[0]![0].length))?.[1] ?? null;
  if (!unit || !/\b(?:mean|average|percentile|p\d\d|peak|max\w*|downsiz\w*|right-?siz\w*)\b/i.test(rest)) return null;
  const count = /\b(ten|twelve|five|six|seven|eight|nine|\d{1,3})\s+(?:samples|readings|measurements|values)\b/i.exec(rest)?.[1], told = count ? (/^\d/.test(count) ? Number(count) : ({ five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, twelve: 12 } as Record<string, number>)[count.toLowerCase()]!) : v.length; if (told !== v.length) return null;
  const sorted = [...v].sort((a, b) => a - b), r2 = (x: number) => Math.round(x * 100) / 100, mean = r2(v.reduce((a, b) => a + b, 0) / v.length), p95 = sorted[Math.ceil(0.95 * v.length) - 1]!, at = 0.95 * (v.length - 1), inter = r2(sorted[Math.floor(at)]! + (at % 1) * ((sorted[Math.ceil(at)] ?? 0) - sorted[Math.floor(at)]!)), peak = sorted.at(-1)!, U = unit.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), gap = unit === '%' ? '' : ' ', w = (x: number) => `${x}${gap}${unit}`;
  const num = (re: string) => { const m = new RegExp(re, 'i').exec(rest); return m ? Number(m[1]) : null; }, limit = unit === '%' ? 100 : num(String.raw`\b(?:limit|capacity|size|has|of)\s*(?:is|of|:|=)?\s*(\d+(?:\.\d+)?)\s*${U}`), to = num(String.raw`\b(?:to|fit in(?:to)?|with only|on)\s+(?:a\s+)?(\d+(?:\.\d+)?)\s*${U}`), over = to === null ? 0 : v.filter((x) => x > to).length;
  // A number with no place here ("it peaked at 28 yesterday") would be missing in silence.
  const known = new Set([limit, to, told, 95, 99, 90]); if ((rest.replace(/[A-Za-z_]+[-_]?\d+\b/g, ' ').match(/(?<![\w.])\d+(?:\.\d+)?/g) ?? []).some((x) => !known.has(Number(x)))) return null;
  const say = to === null ? '' : peak > to ? `No, do not go down to ${w(to)}: the peak of ${w(peak)} does not fit, and ${over} of ${v.length} samples are above it. First find out what caused the peak${over === 1 ? ', because without this one sample it would fit' : ''}. ` : peak > to * 0.9 ? `Only with care: the peak of ${w(peak)} leaves less than 10% free at ${w(to)}. ` : `Yes, by these samples: the peak of ${w(peak)} fits in ${w(to)} with ${r2(100 - (peak / to) * 100)}% free. `;
  return { status: 'calculated', mean, p95, p95_interpolated: inter, peak, unit, limit, samples: v.length, fits: to === null ? null : peak <= to, source: 'the numbers in the question, calculated by code', as_of: stamp(), answer: `${say}Mean ${w(mean)}, 95th percentile ${w(p95)}${inter === p95 ? '' : ` by nearest rank (${w(inter)} if interpolated)`}, peak ${w(peak)}, from ${v.length} samples.${limit && limit !== to ? ` The peak is ${r2((peak / limit) * 100)}% of the limit of ${w(limit)}.` : ''}${v.length < 30 ? ' This is a small sample, so look at a week or more before you change the size.' : ''}` };
}

const day = (s: string): number | null => { const m = new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?(?:\\s+of)?\\s+(${MONTH}),?\\s+(\\d{4})\\b`, 'i').exec(s), n = new RegExp(`\\b(${MONTH})\\s+(\\d{1,2})(?:st|nd|rd|th)?,?\\s+(\\d{4})\\b`, 'i').exec(s), i = /\b(\d{4})-(\d{2})-(\d{2})\b/.exec(s), at = (y: string, mo: number, d: string) => { const t = Date.UTC(Number(y), mo, Number(d)); return new Date(t).getUTCDate() === Number(d) && new Date(t).getUTCMonth() === mo ? t : null; }, k = (x: string) => MONTH.toLowerCase().split('|').indexOf(x.toLowerCase()); return m ? at(m[3]!, k(m[2]!), m[1]!) : n ? at(n[3]!, k(n[1]!), n[2]!) : i ? at(i[1]!, Number(i[2]) - 1, i[3]!) : null; };
/** A written date as YYYY-MM-DD: "3rd of February 2027". Only dates with the name of the month or in this form, because 03/02 has two meanings. */
export const isoOf = (s: string): string | null => { const t = day(s); return t === null ? null : new Date(t).toISOString().slice(0, 10); };
/** All written dates of a text, as they stand there. */
export const datesIn = (s: string): string[] => [...new Set((s.match(new RegExp(`\\b\\d{1,2}(?:st|nd|rd|th)?(?:\\s+of)?\\s+(?:${MONTH}),?\\s+\\d{4}\\b|\\b(?:${MONTH})\\s+\\d{1,2}(?:st|nd|rd|th)?,?\\s+\\d{4}\\b|\\b\\d{4}-\\d{2}-\\d{2}\\b`, 'gi')) ?? []))];

/** "The deposit within 30 days after the keys are handed back. If that is on 10 March 2027, what is the last day?" */
export function lastDay(s: string): string | null {
  const ask = /\b(?:what|which|when|by when)\b[^.?!]*\b(?:last day|latest(?: day| date)?|deadline|due date|by what date|final day)\b[^.?!]*\?/i.exec(s); if (!ask) return null;
  if (/\b(?:count\w*|includ\w*|exclud\w*|day one|first day|holiday\w*|weekend\w*|extend\w*|unless|except)\b/i.test(s)) return null; // another way to count
  const given = datesIn(s), rule = [...s.matchAll(/\b([^.?!]*?)\bwithin\s+(\d{1,3})\s+(calendar |business |working )?days\s+(?:after|of|from|following)\b/gi)]; if (given.length !== 1 || rule.length !== 1 || /business|working/i.test(rule[0]![3] ?? '') || !/\b(?:if|when|suppose|assuming|on)\b/i.test(s)) return null;
  // The day must be that of the event from which the rule counts: "after the keys are handed back" and "hands back the keys on ...".
  if (/\b(?:days?|weeks?|months?)\s+(?:later|earlier|before|after that)\b/i.test(s)) return null;
  const stems = (x: string) => (x.toLowerCase().match(/\p{L}{4,}/gu) ?? []).filter((w) => !/^(?:after|within|days|from|that|this|then|what|last|have|been|with|when|they|must|shall|will|date|calendar)$/.test(w)).map((w) => w.slice(0, 4)), event = stems(/^[^.?!;,]{0,80}/.exec(s.slice(rule[0]!.index + rule[0]![0].length))![0]), near = s.slice(0, s.indexOf(given[0]!)).split(/[.?!;,]\s/).at(-1)!; if (!event.length || !event.slice(0, 3).every((w) => stems(near).includes(w)) || /\b(?:not|never|n't)\b/i.test(s)) return null;
  const from = day(given[0]!), n = Number(rule[0]![2]); if (from === null) return null; const end = new Date(from + n * 86_400_000);
  return `The last day is ${end.getUTCDate()} ${MONTH.split('|')[end.getUTCMonth()]} ${end.getUTCFullYear()}: ${n} days after ${given[0]}, without counting that day itself. `;
}
/** "Within eight calendar days after installation. Installation was on 19 December 2026 and inspection on 29 December 2026. How many days late?" */
export function daysLate(s: string): string | null {
  if (!/\b(?:was|were|did|has|have|is)\b[^.?!]{0,80}\b(?:on time|in time|meet the deadline|late)\b[^.?!]{0,40}\?|\b(?:was|were|did)\b[^.?!]{0,60}\bon time\b|\bhow (?:many days|much|long|late)\b[^.?!]{0,40}\b(?:late|overdue|early|past|delay(?:ed)?)\b|\bhow late\b/i.test(s) || /\b(?:count\w*|inclu\w*|exclu\w*|day one|first day|holiday\w*|weekend\w*|extend\w*|extension|unless|except|grace|today|now|still|pending|yet|not|never|no one|nobody|schedul\w*|plan(?:s|ned)?|attempt\w*|tried|unsuccess\w*|fail\w*|expect\w*|propos\w*|book(?:s|ed)|reject\w*|partial\w*|second time|if|cancel\w*|postpon\w*|delayed (?:to|until)|remind\w*|notice|notif\w*|request\w*|invit\w*|letter|arrang\w*)\b|n['’]t\b/i.test(s.replace(/\b(?:no|not) later than\b/gi, ' '))) return null;
  const N = ['one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen', 'twenty'], rule = [...s.matchAll(new RegExp(`\\b(?:within|no later than|not later than)\\s+(\\d{1,3}|${N.join('|')}|thirty|sixty|ninety)\\s+(calendar |business |working )?days\\s+(?:after|of|from|following)\\b`, 'gi'))], given = datesIn(s);
  if (rule.length !== 1 || given.length !== 2 || /business|working/i.test(rule[0]![2] ?? '') || (s.match(/\bdays?\b/gi) ?? []).length > 3) return null;
  const w = rule[0]![1]!.toLowerCase(), n = Number(w) || N.indexOf(w) + 1 || ({ thirty: 30, sixty: 60, ninety: 90 } as Record<string, number>)[w]!, stem = (x: string) => (x.toLowerCase().match(/\p{L}{5,}/gu) ?? []).filter((v) => !/^(?:after|within|calendar|their|there|these|those|shall|which|agreement|contract)$/.test(v)).map((v) => v.slice(0, 5));
  // The day from which the rule counts is the one that stands with its event, and the act is the other one.
  const event = stem(/^[^.?!;,]{0,60}/.exec(s.slice(rule[0]!.index + rule[0]![0].length))![0]), at = given.map((d) => s.indexOf(d)), part = given.map((_, i) => s.slice(i ? at[i - 1]! + given[i - 1]!.length : 0, at[i]!).split(/[.?!;]['’"”]?\s/).at(-1)!), fits = part.map((p) => event.some((e) => stem(p).includes(e))); if (fits[0] === fits[1]) return null;
  // The other day must be that of the act itself: a reminder on that day is no inspection.
  const duty = new Set([...stem(s.slice(0, rule[0]!.index).split(/[.?!;]['’"”]?\s/).at(-1)!), ...stem(/\bhow (?:many days|much|long|late)\b[^?]*\?/i.exec(s)?.[0] ?? '')]); if (!stem(part[fits[0] ? 1 : 0]!).some((e) => duty.has(e) && !event.includes(e))) return null;
  const from = day(given[fits[0] ? 0 : 1]!), act = day(given[fits[0] ? 1 : 0]!); if (from === null || act === null || act < from) return null;
  // "Each day late reduces its fee by $40." One amount with no cap.
  const fines = [...s.matchAll(/\b(?:each|every|per) (?:calendar )?day (?:late|of delay)\b[^.?!]{0,40}?([$€£])\s?(\d+(?:\.\d+)?)(?![\d,%])|([$€£])\s?(\d+(?:\.\d+)?)\s+(?:for\s+)?(?:each|every|per) (?:calendar )?day (?:late|of delay)\b/gi)], cost = fines.length === 1 && (fines[0]!.input.slice(Math.max(0, fines[0]!.input.lastIndexOf('. ', fines[0]!.index))).split(/[.?!](?:\s|['’"”]|$)/).find((x) => /\bday (?:late|of delay)\b/i.test(x))?.match(/[$€£]\s?\d/g) ?? []).length === 1 && !/\b(?:up to|maximum|at most|cap(?:ped)?|limit)\b/i.test(s) ? [fines[0]![0], fines[0]![1] ?? fines[0]![3]!, fines[0]![2] ?? fines[0]![4]!] : null;
  const end = from + n * 86_400_000, late = Math.round((act - end) / 86_400_000), say = (t: number) => { const d = new Date(t); return `${d.getUTCDate()} ${MONTH.split('|')[d.getUTCMonth()]} ${d.getUTCFullYear()}`; };
  return `${late > 0 ? `${late} ${late === 1 ? 'day' : 'days'} late` : late === 0 ? 'Not late: it was on the last day' : `Not late: ${-late} ${late === -1 ? 'day' : 'days'} before the end`}. The last day was ${say(end)}, ${n} days after ${say(from)} without counting that day itself, and it was done on ${say(act)}. ${late > 0 && cost ? `At ${cost[1]}${cost[2]} for each day late, that is ${cost[1]}${Math.round(late * Number(cost[2]) * 100) / 100}. ` : ''}`;
}
/** "In at most 15 words", "under 20 words", "exactly three bullet points". */
export function shape(s: string): { words: number | null; bullets: number | null } {
  const N = ['one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'], val = (x: string) => (/^\d/.test(x) ? Number(x) : N.indexOf(x.toLowerCase()) + 1);
  const w = /\b(at most|no more than|not more than|up to|max(?:imum)?(?: of)?|under|fewer than|less than|within|in)\s+(\d{1,3})\s+words?\b/i.exec(s), b = new RegExp(`\\b(\\d{1,2}|${N.join('|')})\\s+(?:short\\s+|brief\\s+|concise\\s+)?bullet(?:ed)?(?:\\s+points?|s)?\\b`, 'i').exec(s);
  return { words: w ? Number(w[2]) - (/^(?:under|fewer|less)/i.test(w[1]!) ? 1 : 0) : null, bullets: b ? val(b[1]!) : /\bbullet(?:ed)?\b/i.test(s) ? 0 : null };
}
