type Answer = Record<string, unknown>;

/*
 * Two things in one question: "Are 8.8.8.8 and 185.220.101.1 on a blocklist?"
 * Each one is asked by itself, in the words of the question, and both answers stand with their names. One answer for two things misleads.
 */
export type Half = { name: string; field: string; value: string; question: string };
type Item = { text: string; at: number; value: string };
const JOIN = String.raw`\s*(?:[,;]\s*(?:and|or)?(?:\s*also)?|and also|and|or|vs\.?|versus|against|than|with|&)\s+(?:(?:is|are|was|were|does|do|of|for|in|on|at|to|by|the|that|about)\s+){0,3}`;
/** The question with one of the two taken out. Null when no plain "and" or "or" stands between them. */
export function halves(s: string, a: Item, b: Item, field: string): [Half, Half] | null {
  const m = new RegExp(`^(${JOIN})(?:(?:block|validator|token|version|company|site)\\s+(?:number\\s+)?#?)?$`, 'i').exec(s.slice(a.at + a.text.length, b.at)); if (!m) return null;
  const end = b.at + b.text.length, tail = (x: string) => x.replace(/\s+/g, ' ').replace(/\b(?:both|respectively|each)\b\s*/gi, '').replace(/\s+([?.,])/g, '$1').trim();
  return [{ name: a.text, field, value: a.value, question: tail(s.slice(0, a.at + a.text.length) + s.slice(end)) }, { name: b.text, field, value: b.value, question: tail(s.slice(0, a.at) + s.slice(b.at)) }];
}
/** All different matches of a form, in the order of the text. */
export function items(s: string, form: RegExp, value: (m: RegExpMatchArray) => string | null = (m) => m[0]): Item[] {
  const seen = new Set<string>(), out: Item[] = []; for (const m of s.matchAll(form)) { const v = value(m); if (!v || seen.has(v.toLowerCase())) continue; seen.add(v.toLowerCase()); out.push({ text: m[0], at: m.index!, value: v }); } return out;
}
export const COMPARES = /\b(?:which|who|more|less|larger|smaller|bigger|higher|lower|better|worse|cheaper|compar\w*|versus|vs|difference|by how much)\b/i;
/** Which one is ahead, when both have the figure. */
export function lead(s: string, names: [string, string], x: number, y: number, word: string, show: (n: number) => string, low = false): string {
  if (!COMPARES.test(s)) return ''; if (x === y) return `Equal: both stand at ${show(x)}. `; const a = low ? x < y : x > y;
  return `${a ? names[0] : names[1]} is ${word}: ${show(a ? x : y)} against ${show(a ? y : x)} for ${a ? names[1] : names[0]}. `;
}

/** The two things of a question, by the form that each check knows. */
export function pair(path: string, s: string): [Half, Half] | null {
  if (!s || s.length > 600) return null; const two = (l: Item[], field: string) => (l.length === 2 ? halves(s, l[0]!, l[1]!, field) : null);
  if (path === '/dns') return two(items(s, /(?<![\w@.-])(?:[a-z0-9_](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,12}(?![\w-])/gi), 'name');
  if (path === '/supply') return two(items(s, /\b(?:USDC|USDT|DAI|WETH|WBTC|UNI|LINK|AAVE|USDe|PYUSD|stETH|wstETH)\b|\b0x[0-9a-fA-F]{40}\b/g), 'token');
  if (path === '/validator') { const m = /\bvalidators?\s+(?:number\s+|index\s+|#)?(\d{1,8})\s+(?:and|or|vs|versus)\s+(?:(?:of|for|is)\s+)?(?:validator\s+|#)?(\d{1,8})\b/i.exec(s); if (!m) return null; const at = s.indexOf(m[1]!, m.index), to = m.index + m[0].length - m[2]!.length; return m[1] === m[2] ? null : halves(s, { text: m[1]!, at, value: m[1]! }, { text: m[2]!, at: to, value: m[2]! }, 'validator'); }
  if (path === '/hashprice') { const m = /\bblocks?\s+(?:number\s+|height\s+)?(\d{1,3}(?:,\d{3})+|\d{4,7})\s+(?:and|or|vs|versus|with|to)\s+(?:block\s+)?(\d{1,3}(?:,\d{3})+|\d{4,7})\b/i.exec(s); return !m || m[1] === m[2] ? null : ([m[1]!, m[2]!].map((x) => ({ name: `Block ${x}`, field: 'block_height', value: x.replace(/,/g, ''), question: '' })) as [Half, Half]); }
  return null;
}
export function joined(names: [string, string], x: Answer, y: Answer, first = ''): Answer {
  return { status: 'two_answers', results: [{ subject: names[0], ...x }, { subject: names[1], ...y }], source: x.source === y.source ? x.source : [x.source, y.source].filter(Boolean).join('; '), as_of: x.as_of ?? y.as_of ?? new Date().toISOString(), answer: `${first}${names[0]}: ${x.answer} ${names[1]}: ${y.answer}` };
}
