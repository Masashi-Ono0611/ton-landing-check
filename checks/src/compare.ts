import { swapped } from './figures.ts';
/* Some questions about two texts want one exact number and name the way to get it: count words, or take two vectors. Code does that, so that everybody gets the same number. */
/** Two texts that differ in one such pair say the opposite, or close to it. */
const OPPOSITE = [['if', 'unless'], ['with', 'without'], ['allowed', 'forbidden'], ['allowed', 'prohibited'], ['permitted', 'prohibited'], ['include', 'exclude'], ['includes', 'excludes'], ['included', 'excluded'], ['including', 'excluding'], ['increase', 'decrease'], ['increases', 'decreases'], ['always', 'never'], ['minimum', 'maximum'], ['accept', 'reject'], ['accepted', 'rejected'], ['enabled', 'disabled'], ['open', 'closed'], ['approved', 'rejected']];

const NUMBER = '-?\\d+(?:\\.\\d+)?', WORDS = ['one', 'two', 'three', 'four', 'five', 'six'];
const round = (n: number, d: number) => (Math.abs(n) < 0.5 * 10 ** -d ? 0 : n).toFixed(d);
/** "two decimals", "four-decimal", "to 3 decimal places". */
export const decimals = (s: string): number => { const m = /\b(one|two|three|four|five|six|[1-6])[- ](?:decimal|digits? after)/i.exec(s); return m ? (/\d/.test(m[1]!) ? Number(m[1]) : WORDS.indexOf(m[1]!.toLowerCase()) + 1) : 3; };
type Exact = { answer: string; score: number; others?: number[] };

/** "u = [3, 4] and v = [6, 8]" */
export function vectors(s: string): Exact | null {
  const all = [...s.matchAll(new RegExp(`[\\[(]\\s*(${NUMBER}(?:\\s*,\\s*${NUMBER})+)\\s*[\\])]`, 'g'))].map((m) => m[1]!.split(',').map(Number));
  if (all.length !== 2 || all[0]!.length !== all[1]!.length || !/cosine|similar|angle|vector/i.test(s) || (/jaccard|euclid|manhattan|hamming|pearson|correlation|distance/i.test(s) && !/cosine/i.test(s))) return null;
  const [u, v] = all as [number[], number[]], dot = u.reduce((a, x, i) => a + x * v[i]!, 0), sq = (a: number[]) => a.reduce((x, y) => x + y * y, 0), a = sq(u), b = sq(v), d = decimals(s), n = (x: number) => String(Math.round(x * 1e6) / 1e6);
  if (!a || !b) return { score: NaN, answer: 'The cosine similarity is not defined: one of the two vectors has the length 0, so the formula divides by 0.' };
  // Parallel is asked of the numbers themselves: a cosine that rounds to 1 is not yet the same direction.
  const f = u.findIndex((x) => x !== 0), times = v[f]! / u[f]!, line = u.every((x, i) => Math.abs(x * times - v[i]!) <= 1e-12 * Math.max(1, Math.abs(v[i]!))) && times !== 0, k = line && times > 0;
  const cos = line ? Math.sign(times) : Math.max(-1, Math.min(1, dot / Math.sqrt(a * b))), deg = Math.acos(cos) * 180 / Math.PI;
  return { score: cos, answer: `The cosine similarity is ${line ? `${cos}, exactly` : round(cos, d)}. Dot product: ${n(dot)}. Lengths: √${n(a)} = ${n(Math.sqrt(a))} and √${n(b)} = ${n(Math.sqrt(b))}. ${n(dot)} / (${n(Math.sqrt(a))} × ${n(Math.sqrt(b))}) = ${n(cos)}. The angle is ${n(Math.round(deg * 100) / 100)} degrees: ${k ? `both vectors point in the same direction${times !== 1 ? `, the second is ${n(times)} times the first` : ''}. The cosine sees the direction only and not the length` : line ? 'they point in opposite directions' : Math.abs(cos) < 1e-12 ? 'they stand at a right angle and share no direction' : cos > 0 ? 'they point in part in the same direction' : 'they point away from each other'}.${/distance/i.test(s) ? ` The cosine distance is 1 minus this: ${round(1 - cos, d)}.` : ''}` };
}

/** Numbers in brackets stand in the text, outside of quotation marks: it is a sum to do and no text to turn into a vector. */
export const numeric = (s: string) => new RegExp(`\\[\\s*${NUMBER}(?:\\s*,\\s*${NUMBER})+\\s*\\]`).test(s.replace(/"[^"]*"|“[^”]*”/g, ''));
/** One vector brought to the length 1, or the mean of several. Only the plain cases; a mask, weights or a cut are left to a reader. */
export function reshaped(s: string): { vector: number[]; normalized: boolean; answer: string } | null {
  if (!numeric(s) || /\b(?:mask|weight|truncat|first|last|cut|max[- ]pool|softmax|min-?max|whiten|subtract|minus|sum|l1|l∞|max[- ]norm|why|quanti[sz])/i.test(s)) return null;
  const all = [...s.matchAll(new RegExp(`\\[\\s*(${NUMBER}(?:\\s*,\\s*${NUMBER})+)\\s*\\]`, 'g'))].map((m) => m[1]!.split(',').map(Number)), size = all[0]!.length; if (all.some((v) => v.length !== size)) return null;
  const mean = /\b(?:mean|average|centroid)/i.test(s), unit = /normali[sz]|unit (?:length|vector|norm)|length (?:of )?1\b/i.test(s) && !/\b(?:not|without|un)[- ]?normali[sz]/i.test(s), d = Math.max(4, decimals(s)), n = (x: number) => String(Math.round(x * 1e6) / 1e6);
  if (mean ? all.length < 2 : all.length !== 1 || !unit) return null; if (mean && unit && (!/then|the (?:mean|result)/i.test(s) || /normali[sz][\s\S]*\b(?:then|and|before)\b[\s\S]*\b(?:mean|average|centroid)/i.test(s))) return null;
  const pool = mean ? all[0]!.map((_, i) => all.reduce((x, v) => x + v[i]!, 0) / all.length) : all[0]!, sq = pool.reduce((x, y) => x + y * y, 0), len = Math.sqrt(sq); if (unit && !len) return { vector: pool, normalized: false, answer: 'This vector has the length 0. It cannot be brought to the length 1, because the formula divides by 0. Keep it as it is, or leave the text out.' };
  const out = unit ? pool.map((x) => x / len) : pool, show = (v: number[], k = d) => `[${v.map((x) => n(Number(x.toFixed(k)))).join(', ')}]`;
  return { vector: out, normalized: unit, answer: `${show(out)}.${mean ? ` The mean of ${all.length} vectors, place by place${unit ? `, is ${show(pool, 6)}` : ''}.` : ''}${unit ? ` Length before: √${n(sq)} = ${n(len)}, and each number is divided by it, so the new length is 1.` : ''}` };
}

const quotes = (s: string) => [...s.matchAll(/"([^"]{2,})"|“([^”]{2,})”|(?<![\p{L}\p{N}])'((?:[^']|'(?=[\p{L}\p{N}]))+)'(?![\p{L}\p{N}])/gu)].map((m) => (m[1] ?? m[2] ?? m[3])!.trim()).filter((t) => !/\[[^\]]*-[^\]]*\]|\\[wbsd]/.test(t));
const labelled = (s: string) => { const m = /\bA\s*[:=]\s*([\s\S]+?)\s*[;\n.]?\s*\bB\s*[:=]\s*([\s\S]+?)(?:\s*[;\n.]?\s*\bC\s*[:=]\s*([\s\S]+))?$/.exec(s); return m ? [m[1], m[2], m[3]].filter((x): x is string => !!x?.trim()).map((x) => x.replace(/[.!?;,]?\s+(?:Round|Give|Show|Report|Use|Return|Answer|Compute|Calculate|Ignore|Lowercase|State|Explain|Which|What)\b[\s\S]*$/, '')) : []; };

/** Which lengths of word groups count: "n in {1, 2, 3}", "bigrams", else single words. */
function sizes(s: string): number[] {
  const set = /\bn\s*(?:in|∈|=|from)\s*[{[(]?\s*([1-5](?:\s*(?:,|and|to|-|–|\.\.)\s*[1-5])*)/i.exec(s);
  if (set) { const n = set[1]!.match(/\d/g)!.map(Number); return /to|-|–|\.\./.test(set[1]!) && n.length === 2 ? Array.from({ length: n[1]! - n[0]! + 1 }, (_, i) => n[0]! + i) : [...new Set(n)]; }
  const named = [/\bunigram/i, /\bbigram|\b2-gram/i, /\btrigram|\b3-gram/i].flatMap((r, i) => (r.test(s) ? [i + 1] : [])); return named.length ? named : [1];
}
/** "don't" is one word, unless the question gives the letters of a word itself, as in [a-z0-9]+. */
const bag = (t: string, ns: number[], split: boolean) => { const w = t.toLowerCase().replace(/(?<=\p{L})['’](?=\p{L})/gu, split ? ' ' : '').match(/[\p{L}\p{N}]+/gu) ?? [], m = new Map<string, number>(); for (const n of ns) for (let i = 0; i + n <= w.length; i++) { const g = w.slice(i, i + n).join(' '); m.set(g, (m.get(g) ?? 0) + 1); } return m; };

/** "must" in one text and "may" in the other: near in words, and another rule. */
const force = (a: string[], b: string[]) => { const DUTY = /^(?:must|shall)$/, FREE = /^(?:may|can)$/, NOT = /^(?:not|never|no|cannot)$/; if (a.length > 2 || b.length > 2) return ''; return a.some((w) => DUTY.test(w)) && b.some((w) => FREE.test(w)) || b.some((w) => DUTY.test(w)) && a.some((w) => FREE.test(w)) ? ' The words are near, but "must" and "may" are not the same: as rules, the first is a duty and the second leaves the choice. So one text cannot stand in for the other.' : a.some((w) => NOT.test(w)) !== b.some((w) => NOT.test(w)) ? ' Only one of them has a "not", so they can say the opposite, however near the words are.' : ''; };
/** Cosine or Jaccard of the counted words, only when the question asks for that. */
export function counted(question: string, first: string, second: string): Exact | null {
  if (!/\bword[- ]?(?:count|n-?gram|frequenc|vector|overlap)|\bn-?gram|\bbag[- ]of[- ]words|\bterm[- ]frequenc|\bcounts of words|\bjaccard|\b(?:uni|bi|tri)gram|\btoken (?:count|overlap|set)/i.test(question) || /character n-?gram|tf-?idf|char(?:acter)?[- ]level/i.test(question)) return null;
  const inside = quotes(question), marked = labelled(question), texts = inside.length === 2 || inside.length === 3 ? inside : marked.length > 1 ? marked : [first, second].map((t) => t.replace(/^\s*[ABC]\s*:\s*/, ''));
  if (texts.length < 2 || texts.some((t) => !/[\p{L}\p{N}]/u.test(t))) return null;
  const ns = sizes(question), d = decimals(question), jac = /jaccard/i.test(question), bags = texts.map((t) => bag(t, ns, /\[a-z/i.test(question)));
  if (jac ? !bags[0]!.size && bags.slice(1).some((b) => !b.size) : bags.some((b) => !b.size)) return { score: NaN, answer: `The ${jac ? 'Jaccard' : 'cosine'} similarity is not defined here: a text has fewer words than one group of ${ns.join(', ')} needs, so there is nothing to count.` };
  const pair = (x: Map<string, number>, y: Map<string, number>) => {
    const same = [...x.keys()].filter((k) => y.has(k)), sq = (m: Map<string, number>) => [...m.values()].reduce((a, b) => a + b * b, 0);
    if (jac) { const all = new Set([...x.keys(), ...y.keys()]).size; return { score: same.length / all, how: `${same.length} equal of ${all} different ${ns.length > 1 ? 'groups' : 'words'}`, same }; }
    const dot = same.reduce((a, k) => a + x.get(k)! * y.get(k)!, 0), a = sq(x), b = sq(y); return { score: a && b ? dot / Math.sqrt(a * b) : 0, how: `${dot} / √(${a} × ${b})`, same };
  };
  const what = `${jac ? 'Jaccard similarity' : 'cosine similarity'} of the ${ns.length > 1 || ns[0] !== 1 ? `word groups of ${ns.join(', ')}` : jac ? 'words' : 'word counts'}`, show = (l: string[]) => (l.length ? ` Shared: ${l.slice(0, 12).join(', ')}${l.length > 12 ? ` and ${l.length - 12} more` : ''}.` : ' They share none.'), rule = ' Small letters, without punctuation.';
  const ab = pair(bags[0]!, bags[1]!);
  if (bags[2]) {
    const ac = pair(bags[0]!, bags[2]), s = [round(ab.score, d), round(ac.score, d)];
    return { score: ab.score, others: [ac.score], answer: `${ab.score === ac.score ? 'B and C are equally close to A' : `${ab.score > ac.score ? 'B' : 'C'} is closer to A`}: A and B ${s[0]}, A and C ${s[1]}. This is the ${what}. A-B: ${ab.how}.${show(ab.same)} A-C: ${ac.how}.${show(ac.same)}${rule}` };
  }
  return { score: ab.score, answer: `${round(ab.score, d)} is the ${what}. ${ab.how} = ${round(ab.score, Math.max(4, d))}.${show(ab.same)}${rule}${ab.score > 0.9999 && ns.every((n) => n === 1) ? turned(texts[0]!, texts[1]!) : ''}${scope(texts[0]!, texts[1]!) || (jac && ns.length === 1 && ns[0] === 1 ? alone([...bags[0]!.keys()].filter((w) => !bags[1]!.has(w)), [...bags[1]!.keys()].filter((w) => !bags[0]!.has(w)), [...bags[0]!.keys()][0] === [...bags[1]!.keys()][0] && !/^(?:the|an?|my|our|this|that)$/.test([...bags[0]!.keys()][0] ?? 'a') ? [...bags[0]!.keys()][0] : '') : '')}${jac && ![...bags[0]!.keys(), ...bags[1]!.keys()].filter((w) => /^(?:not|never|no|cannot)$/.test(w) && bags[0]!.has(w) && bags[1]!.has(w)).length ? force([...bags[0]!.keys()].filter((w) => !bags[1]!.has(w)), [...bags[1]!.keys()].filter((w) => !bags[0]!.has(w))) : ''}${/\bB or C\b/.test(question) ? ' This is for A and B. The third text, C, did not reach us, so we cannot say which one is closer.' : ''}` };
}

/** All words are equal and only their order differs: "from Dover to Calais" and "from Calais to Dover". */
export function turned(a: string, b: string): string {
  const w = (t: string) => (t.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).join(' '), x = w(a), y = w(b); if (x === y) return '';
  const way = (t: string) => /\bfrom ((?:\p{L}+ ){1,3}?)to (\p{L}+(?: \p{L}+)?)$/u.exec(t), p = way(x), q = way(y);
  if (p && q && p[1]!.trim() === q[2] && q[1]!.trim() === p[2]) return ` But the direction is the other way round: one goes from ${p[1]!.trim()} to ${p[2]}, the other from ${q[1]!.trim()} to ${q[2]}. So they do not stand for the same journey, and one cannot replace the other. The score does not see the order of the words.`;
  // "Children must accompany adults" and "Adults must accompany children": the two ends have changed places around the same duty. Words such as "and" or "meet" have no side.
  const A = x.split(' '), B = y.split(' '), MODAL = /^(?:must|shall|should|may|can|cannot|will|would|could)$/, k = A.findIndex((z) => MODAL.test(z)), j = B.findIndex((z) => MODAL.test(z)), one = A.slice(0, k).join(' '), two = B.slice(0, j).join(' ');
  if (k > 0 && j > 0 && k < 5 && j < 5 && one !== two && A.slice(k).join(' ').endsWith(` ${two}`) && B.slice(j).join(' ').endsWith(` ${one}`)) { const mid = A.slice(k, A.length - j).join(' '); if (mid && mid === B.slice(j, B.length - k).join(' ') && mid.split(' ').length > 1 && !/\b(?:meet|marry|match|equal|resemble|be|and|or|with|each|other|join|face)\b/.test(mid.replace(/\bbe (?=\w+ed by$)/, ''))) return ` But they do not say the same: who acts and who is acted on have changed places. In the first, "${one}" ${mid} "${two}"; in the second, "${two}" ${mid} "${one}". So the duty or the right lies with the other side, and one text cannot replace the other. The score does not see the order of the words.`; }
  const ends = swapped(a, b); if (ends) return ends;
  return ' The texts are not the same: the words stand in another order, which this score does not see. Read who does what in each of them before you take them for equal.';
}

/** Shared words say nothing about the meaning: the words that stand in one text only do. */
const COUNTWORD = /^(?:\d+|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|fifteen|twenty|thirty|forty|fifty|sixty|hundred|thousand|half|once|twice|first|second|third)$/;
const SPELLED = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve'], LARGE: Record<string, number> = { fifteen: 15, twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, hundred: 100, thousand: 1000, once: 1, twice: 2 };
const worth = (w: string): number | string => (/^\d+$/.test(w) ? Number(w) : SPELLED.includes(w) ? SPELLED.indexOf(w) : LARGE[w] ?? w);
function alone(a: string[], b: string[], first = ''): string {
  const PASSIVE = /^(?:was|were|is|are|been|being|by)$/, extra = a.length ? b.length ? [] : a : b; if (extra.includes('by') && extra.every((w) => PASSIVE.test(w))) return ` The other words (${extra.join(', ')}) only make the passive form. The score does not see who acts: "A did it to B" and "B was done by A" say the same, and with the names the other way round the opposite. ${first ? `Here both texts begin with "${first}", who acts in one of them and not in the other. Do not merge the two: that would lose who did it.` : 'Here read who stands after "by".'}`;
  if (!a.length || !b.length || a.length > 7 || b.length > 7) return ''; const n = a.filter((w) => COUNTWORD.test(w)), m = b.filter((w) => COUNTWORD.test(w));
  // "once a week" is every seven days, and "twice a week" is not every two weeks: how often, in times per day.
  const UNIT: Record<string, number> = { day: 1, week: 7 }, rate = (w: string[]): number | null => { const u = w.map((x) => UNIT[x.replace(/s$/, '')]).filter((x): x is number => !!x), k = w.filter((x) => COUNTWORD.test(x)).map(worth); if (u.length !== 1 || k.length !== 1 || typeof k[0] !== 'number' || !(k[0]! > 0) || w.length > 4) return null; return w.includes('every') ? (w.includes('times') || /^(?:once|twice)$/.test(w.find((x) => COUNTWORD.test(x))!) ? null : 1 / (k[0]! * u[0]!)) : w.some((x) => /^(?:once|twice|times)$/.test(x)) && w.some((x) => /^(?:a|per|each)$/.test(x)) ? k[0]! / u[0]! : null; }, ra = rate(a), rb = rate(b), both = ra !== null && rb !== null, alike = both && Math.abs(ra - rb) < 1e-9;
  return ` Only in the first: ${a.join(', ')}. Only in the second: ${b.join(', ')}.${alike ? ' Both say the same frequency in other words.' : both ? ` They do not say the same frequency: the first is ${ra! > rb! ? 'more' : 'less'} often, by ${Number((Math.max(ra!, rb!) / Math.min(ra!, rb!)).toFixed(2))} times. So they are no duplicates, however alike the words are.` : n.length === 1 && m.length === 1 && worth(n[0]!) === worth(m[0]!) ? ` "${n[0]}" and "${m[0]}" are the same number, written in two ways, which the score counts as different words.` : n.length === 1 && m.length === 1 ? ` The number differs ("${n[0]}" and "${m[0]}"), so they are no duplicates: to keep only one of them loses a fact.` : a.length === 1 && b.length === 1 && OPPOSITE.some((x) => x.includes(a[0]!.toLowerCase()) && x.includes(b[0]!.toLowerCase())) ? ` These two words turn the meaning around ("${a[0]}" against "${b[0]}"), so the two texts are not equivalent and no duplicates, however high the score is.` : ' The score does not see what these words mean. If they change who, what, when or how much, the texts are no duplicates, however high the score is.'}`;
}
const WEAK: string[] = ['all', 'every', 'each', 'some', 'most', 'many', 'few', 'none', 'always', 'sometimes', 'often', 'must', 'shall', 'may', 'might', 'should', 'only'];
/** Two sentences that are equal but for "all" and "some" share nearly every word and do not claim the same. */
export function scope(a: string, b: string): string {
  const turn = opposite(a, b); if (turn) return ` ${turn}`;
  const ORDER = /\b(?:before|after|then)\b/i; if (ORDER.test(a) && ORDER.test(b)) return ' Both texts set an order of steps, and a count of shared words does not see the order: the same words can give the opposite sequence. Compare which step comes first in each.';
  const w = (s: string): string[] => s.toLowerCase().match(/\p{L}+/gu) ?? [], x = w(a), y = w(b), p = x.filter((t) => WEAK.includes(t) && !y.includes(t)), q = y.filter((t) => WEAK.includes(t) && !x.includes(t)); if (p.length !== 1 || q.length !== 1) return '';
  if ([['all', 'every', 'each'], ['must', 'shall']].some((same) => same.includes(p[0]!) && same.includes(q[0]!))) return '';
  const wide: string[] = ['all', 'every', 'each'], less = ['some', 'most', 'many', 'few'], one = wide.includes(p[0]!) && less.includes(q[0]!), two = wide.includes(q[0]!) && less.includes(p[0]!);
  return ` The words do not show the meaning: one text says "${p[0]}" and the other "${q[0]}", so they do not claim the same.${one || two ? ` "${one ? q[0] : p[0]}" does not guarantee "${one ? p[0] : q[0]}".` : ''}`;
}
/** A vector of word counts over a vocabulary that the question gives: "over the vocabulary [glaze, pot, fire], normalised to unit length". */
export function termVector(s: string): { vector: number[]; vocabulary: string[]; normalized: boolean; answer: string } | null {
  const list = /vocab(?:ulary)?[^[({]{0,40}[[({]([^\])}]+)[\])}]/i.exec(s); if (!list || !/count|frequenc|bag[- ]of[- ]words|one-hot|binary/i.test(s) || /tf-?idf/i.test(s)) return null;
  const vocabulary = list[1]!.split(/[,;]/).map((w) => w.trim().replace(/^["'“”]|["'“”]$/g, '')).filter(Boolean), rest = s.replace(list[0], ' '), found = quotes(rest), text = found[0];
  // The wish is what stands outside the quoted text; a comparison of two texts is not one vector, and L1 is another scale.
  const wish = found.reduce((r, x) => r.replace(x, ' '), rest);
  if (found.length !== 1 || /\bL1\b|\bmax[- ]?norm|cosine|similarity|distance/i.test(wish)) return null;
  if (!text || vocabulary.length < 2 || vocabulary.some((w) => /\s/.test(w))) return null;
  const have = bag(text, [1], false), yes = /one-hot|binary/i.test(wish), counts = vocabulary.map((w) => { const n = have.get([...bag(w, [1], false).keys()][0] ?? w.toLowerCase()) ?? 0; return yes ? Math.min(1, n) : n; }), squares = counts.reduce((a, b) => a + b * b, 0);
  const unit = /unit[- ](?:length|norm|vector)|normali[sz]ed?\b|\bL2\b/i.test(wish) && !/(?:not|n't|without|no|un)[- ]?normali[sz]/i.test(wish), d = /decimal/i.test(s) ? decimals(s) : 6, head = `Counts in the order [${vocabulary.join(', ')}]: [${counts.join(', ')}].`;
  if (unit && !squares) return { vector: counts, vocabulary, normalized: false, answer: `[${counts.join(', ')}]. ${head} No word of the text is in the vocabulary, so the length is 0 and the vector cannot be scaled to length 1.` };
  const vector = unit ? counts.map((n) => Number((n / Math.sqrt(squares)).toFixed(d))) : counts;
  return { vector, vocabulary, normalized: unit, answer: `[${vector.map((n) => (unit ? n.toFixed(d) : n)).join(', ')}]. ${head}${unit ? ` Length: √${squares} = ${Number(Math.sqrt(squares).toFixed(6))}, and each count is divided by it.` : ''}` };
}

/** Two texts that differ in one pair of words with opposite meanings, and in nothing else: then the meaning is settled, whatever the score is. */
export function opposite(a: string, b: string): string | null {
  const flat = (x: string) => ` ${x.toLowerCase().replace(/[^\p{L}\p{N}\s-]/gu, ' ').replace(/\s+/g, ' ').trim()} `, x = flat(a), y = flat(b), NOT = 'So they are not interchangeable, whatever the score says.';
  const PAIRS: [string, string, string][] = [['before', 'after', 'The order of the two steps is the opposite one'], ['except on', 'only on', 'One text leaves out just the case that the other one allows alone'], ['except', 'only', 'One text leaves out just the case that the other one allows alone'], ['up to', 'at least', '"Up to" is an upper limit and "at least" a lower one'], ['at most', 'at least', '"At most" is an upper limit and "at least" a lower one'], ['above', 'below', 'The one is the opposite of the other'], ['more than', 'less than', 'The one is the opposite of the other'], ['over', 'under', 'The one is the opposite of the other'], ['always', 'never', 'The one is the opposite of the other'], ['allowed', 'forbidden', 'The one is the opposite of the other'], ['open', 'closed', 'The one is the opposite of the other'], ['with', 'without', 'The one is the opposite of the other'], ['increase', 'decrease', 'The one is the opposite of the other'], ['enter', 'leave', 'The one is the opposite of the other'], ['by', 'to', '"By" gives the size of the change and "to" the size that is left after it']];
  // "May be open" and "may be closed" can both hold.
  if (/ (?:may|might|can|could|sometimes|often|usually|possibly) /.test(x)) return null;
  for (const [p, q, why] of PAIRS) for (const [m, n] of [[p, q], [q, p]] as const) if (x.split(` ${m} `).length === 2 && y.split(` ${n} `).length === 2 && x.replace(` ${m} `, ' # ') === y.replace(` ${n} `, ' # ')) return `They do not mean the same: they differ only in "${m}" against "${n}". ${why}. ${NOT}`;
  // "Under twelve" leaves out the twelve-year-old, and "twelve and under" does not.
  const L = (t: string, w: string) => new RegExp(` ${w} ([a-z]+|\\d+) `).exec(t), I = (t: string, w: string) => new RegExp(` ([a-z]+|\\d+) (?:and|or) ${w} `).exec(t);
  for (const w of ['under', 'over', 'below', 'above']) for (const [s1, s2] of [[x, y], [y, x]] as const) { const i = I(s2, w), l = i ? L(s1, w) : null; if (l && i && l[1] === i[1] && s1.replace(l[0], ' # ') === s2.replace(i[0], ' # ')) return `They do not mean the same: "${w} ${l[1]}" leaves out ${l[1]} itself, and "${i[1]} and ${w}" takes it in. ${NOT}`; }
  // "The fountain is north of the statue" and "the statue is south of the fountain" are one fact.
  const WAY: [string, string][] = [['north of', 'south of'], ['east of', 'west of'], ['above', 'below'], ['left of', 'right of'], ['larger than', 'smaller than'], ['older than', 'younger than'], ['before', 'after'], ['behind', 'in front of']], F = (t: string) => WAY.flat().flatMap((w) => { const m = new RegExp(`^ (.{2,40}?) (?:is|are|lies|stands) (?:to the )?${w} (.{2,40}?) $`).exec(t); return m ? [{ l: m[1]!, r: m[2]!, w }] : []; })[0], f = F(x), g = F(y);
  if (f && g) { const pair = WAY.find((w) => w.includes(f.w)), back = pair ? pair[0] === f.w ? pair[1] : pair[0] : null; if (f.l === g.r && f.r === g.l && g.w === back) return 'They say the same: the two things change places and the direction turns with them, so both texts describe one arrangement. The lower score comes only from the other word for the direction.'; if (f.l === g.l && f.r === g.r && g.w === back || f.l === g.r && f.r === g.l && g.w === f.w) return `They say the opposite of each other about the same two things. ${NOT}`; }
  return null;
}
