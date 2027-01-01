import { clean, type Answer } from './errors.ts';

/*
 * A quotation next to its original, both in one request. Code compares them word by word, so a small word such as "not" cannot get lost.
 */
const QUOTED = /"([^"]+)"|“([^”]+)”|(?<![\p{L}\p{N}])'((?:[^']|'(?=[\p{L}\p{N}]))+)'(?![\p{L}\p{N}])|(?<![\p{L}\p{N}])‘([^‘]+)’(?![\p{L}\p{N}])/gu;
const words = (s: string) => s.replace(/(\d)\s+%/g, '$1%').replace(/(\d)\s+per\s?cent\b/gi, '$1%').replace(/(?<![\d.,])\d{1,3}(?:,\d{3})+(?![\d,])/g, (x) => (/\b(?:german|french|spanish|italian|european|dutch|comma)\b/i.test(s) ? x : x.replace(/,/g, ''))).match(/(?:(?<![\p{L}\p{N}])[-−$€£¥]+)?[\p{L}\p{N}]+(?:['’.,:-][\p{L}\p{N}]+)*%?|[<>!=]=|[<>≤≥=≠]/gu) ?? [];

/** The original and the copy, when a request holds exactly two passages of 4 or more words and says which one is the original. */
export function twins(s: string): { original: string; copy: string } | null {
  const all = [...s.matchAll(QUOTED)].map((m) => ({ t: (m[1] ?? m[2] ?? m[3] ?? m[4])!.trim(), at: m.index, end: m.index + m[0].length })).filter((x) => words(x.t).length >= 4 || (words(x.t).length > 1 && /\b(?:original|source|quote|quotation|copy|excerpt|version)\s*:\s*$/i.test(s.slice(0, x.at)))); // a label with a colon names a short text too
  if (all.length !== 2 || /‘[^‘]*’(?![\p{L}\p{N}])[^‘]*’(?![\p{L}\p{N}])/u.test(s)) return null; // "the workers’ wages" in single marks: where the quotation ends is not sure
  const before = [s.slice(0, all[0]!.at), s.slice(all[0]!.end, all[1]!.at)].map((x) => x.split(/(?<=[.?!])\s+/).at(-1)!), is = before.map((x) => /\b(?:original|source|minutes|resolution|transcript|official|true|supplied)\b|\b(?:logbook|diary|manuscript|testimony|deposition|speech)\s*:\s*$|\b(?:actually|really|in fact)\s+(?:says?|reads?|states?|said|stated|wrote)\b|\b(?:real|actual) (?:text|wording|words)\b/i.test(x)), copy = before.map((x) => /\b(?:quot\w*|excerpt|copy|version|proposed|published|brochure|claimed|draft|article|post|reproduc\w*|newsletter|reprint\w*|paraphras\w*|documentary|narration)\b/i.test(x));
  const i = is[0] && !is[1] ? 0 : is[1] && !is[0] ? 1 : is[0] && is[1] && copy[1] && !copy[0] ? 0 : is[0] && is[1] && copy[0] && !copy[1] ? 1 : !is[0] && !is[1] && copy[0] !== copy[1] ? (copy[0] ? 1 : 0) : -1;
  // "to reproduce this seed packet instruction ... Packet: '...' Magazine: '...'": the label that stands after the verb is the source.
  if (i < 0) { const label = before.map((x) => /(?:^|\s)(\p{L}{3,})\s*:\s*$/u.exec(x)?.[1]?.toLowerCase() ?? ''), what = /\b(?:reproduc\w*|quot(?:e|es|ing)|reprint\w*|copy(?:ing)?|copied|repeat\w*|cit(?:e|es|ing))\s+(?:this|the|that|an?|our|your|its)\s+([^.?!:]{3,80})/i.exec(before.length ? s.slice(0, all[0]!.at) : '')?.[1]?.toLowerCase() ?? '', [x, y] = label.map((l) => l !== '' && new RegExp(`\\b${l}\\b`, 'u').test(what)); if (label[0] && label[1] && x !== y) return { original: all[x ? 0 : 1]!.t, copy: all[x ? 1 : 0]!.t }; }
  return i < 0 ? null : { original: all[i]!.t, copy: all[1 - i]!.t };
}

const OPPOSITE = [['after', 'before'], ['above', 'below'], ['over', 'under'], ['north', 'south'], ['northern', 'southern'], ['east', 'west'], ['eastern', 'western'], ['always', 'never'], ['all', 'none'], ['more', 'less', 'fewer'], ['first', 'last'], ['with', 'without'], ['up', 'down'], ['inside', 'outside'], ['early', 'late'], ['earlier', 'later'], ['minimum', 'maximum'], ['increase', 'decrease'], ['increased', 'decreased']];
type Change = { kind: 'changed' | 'left_out' | 'added'; original: string; copy: string };
/** The longest common run of words decides what was changed. */
export function changes(original: string, copy: string): { list: Change[]; same: number; of: number } {
  const a = words(original), b = words(copy), eq = (x: string, y: string) => x.toLowerCase() === y.toLowerCase(), n = a.length, m = b.length, t = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) t[i]![j] = eq(a[i]!, b[j]!) ? t[i + 1]![j + 1]! + 1 : Math.max(t[i + 1]![j]!, t[i]![j + 1]!);
  const list: Change[] = []; let i = 0, j = 0, out: string[] = [], put: string[] = [];
  // "shortly after" became "before": one word was left out and the other turned to its opposite. Those are two changes.
  const split = (x: string[], y: string[]): Change[] | null => { const [long, short] = x.length > y.length ? [x, y] : [y, x], k = short.length === 1 && long.length > 1 && long.length < 4 ? long.findIndex((w) => OPPOSITE.some((p) => p.includes(w.toLowerCase()) && p.includes(short[0]!.toLowerCase()) && w.toLowerCase() !== short[0]!.toLowerCase())) : -1; if (k < 0) return null; const gone = long === x, rest = (l: string[]): Change[] => (l.length ? [{ kind: gone ? 'left_out' : 'added', original: gone ? l.join(' ') : '', copy: gone ? '' : l.join(' ') }] : []); return [...rest(long.slice(0, k)), { kind: 'changed', original: gone ? long[k]! : short[0]!, copy: gone ? short[0]! : long[k]! }, ...rest(long.slice(k + 1))]; };
  const flush = () => { const two = out.length && put.length ? split(out, put) : null; if (two) list.push(...two); else if (out.length || put.length) list.push({ kind: out.length && put.length ? 'changed' : out.length ? 'left_out' : 'added', original: out.join(' '), copy: put.join(' ') }); out = []; put = []; };
  while (i < n || j < m) {
    if (i < n && j < m && eq(a[i]!, b[j]!)) { flush(); i++; j++; }
    else if (j >= m || (i < n && t[i + 1]![j]! >= t[i]![j + 1]!)) out.push(a[i++]!);
    else put.push(b[j++]!);
  }
  flush(); return { list, same: t[0]![0]!, of: Math.max(n, m) };
}
const TURNS = /^(?:not|no|never|none|without|cannot|can't|don't|didn't|won't|isn't|aren't|nor|only|unless|except|before|after|until|above|below|more|less|minimum|maximum)$/i;
export function compared(s: string): Answer | null {
  const t = twins(s); if (!t || t.original.length > 4000 || t.copy.length > 4000) return null;
  const d = changes(t.original, t.copy), base = { original_text: clean(t.original, 600), copy_text: clean(t.copy, 600), changes: d.list, words_same: d.same, words_total: d.of, source: 'the two texts in the request, compared word by word by code', as_of: new Date().toISOString() }, tail = ' We compared only the two texts that you sent. If the original itself is right, we did not check.';
  if (!d.list.length) { const exact = t.original === t.copy; return { ...base, status: 'compared', verdict: exact ? 'word_for_word' : 'same_words', answer: `Yes, it is accurate: all ${d.of} words are the same and in the same order${exact ? ', and so are the signs' : '. Only capital letters, punctuation or the way a number is written differ'}. Nothing was changed, added or left out.${tail}` }; }
  const turned = d.list.some((c) => [...words(c.original), ...words(c.copy)].some((w) => TURNS.test(w))), figures = d.list.some((c) => /\d|\b(?:two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|twenty|thirty|fifty|hundred|thousand|million)\b/i.test(`${c.original} ${c.copy}`));
  const say = d.list.slice(0, 8).map((c) => (c.kind === 'changed' ? `"${clean(c.original, 160)}" became "${clean(c.copy, 160)}"` : c.kind === 'left_out' ? `"${clean(c.original, 160)}" was left out` : `"${clean(c.copy, 160)}" was added`));
  return { ...base, status: 'compared', verdict: 'altered', answer: `No, it is not word for word: ${say.join('; ')}${d.list.length > 8 ? `; and ${d.list.length - 8} more changes` : ''}. ${d.same} of ${d.of} words are the same.${turned ? ' A small word such as "not" can turn the meaning around, so do not judge this by the share of equal words.' : figures ? ' The change touches a number, so the statement itself is different.' : ''}${t.original.length <= 400 ? ` The exact wording is: "${clean(t.original, 400)}"` : ''}${tail}` };
}
