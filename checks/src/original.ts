import { attribution, parts, speaker, type Verdict } from './attribution.ts';
import { InputError, clean, type Answer } from './errors.ts';
import { grab, grabJson, grabWiki, list } from './get.ts';
import { target } from './health.ts';
import { flat } from './reader.ts';

const words = (s: string) => flat(s).match(/[\p{L}\p{N}]+(?:['-][\p{L}\p{N}]+)*/gu) ?? [];
const low = (s: string) => s.toLowerCase();
export type Change = { kind: 'changed' | 'added' | 'missing'; here: string; original: string };
export type Match = { share: number; changes: Change[]; passage: string };

/** With `whole`, the two are versions of one text, so also the ends count. Otherwise: lays a text on the place of a page that fits it best, and names each word that is not equal. Null: less than 60% is equal. */
export function lay(text: string, page: string, whole = false): Match | null {
  const a = words(text), b = words(page), x = a.map(low), y = b.map(low), n = x.length; if (!whole && (n < 4 || y.length < 4)) return null;
  const spot = new Map<string, number[]>(); for (let j = 0; j + 1 < y.length; j++) { const k = `${y[j]} ${y[j + 1]}`, l = spot.get(k); if (l) { if (l.length < 60) l.push(j); } else spot.set(k, [j]); }
  const votes = new Map<number, number>(); for (let i = 0; i + 1 < n; i++) for (const j of spot.get(`${x[i]} ${x[i + 1]}`) ?? []) { const d = Math.floor((j - i) / 8); votes.set(d, (votes.get(d) ?? 0) + 1); }
  if (!whole && !votes.size) return null;
  const sum = (d: number) => (votes.get(d) ?? 0) + (votes.get(d + 1) ?? 0) + (votes.get(d - 1) ?? 0), best = [...votes.keys()].sort((p, q) => sum(q) - sum(p) || p - q)[0] ?? 0, pad = 12 + Math.ceil(n / 10), from = whole ? 0 : Math.max(0, best * 8 - pad), to = whole ? y.length : Math.min(y.length, best * 8 + 8 + n + pad), z = y.slice(from, to), m = z.length;
  // The longest common row of words. The words of the page before and after the text cost nothing.
  const t = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1)); for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) t[i]![j] = x[i] === z[j] ? t[i + 1]![j + 1]! + 1 : Math.max(t[i + 1]![j]!, t[i]![j + 1]!);
  const pairs: [number, number][] = []; for (let i = 0, j = 0; i < n && j < m;) { if (x[i] === z[j] && t[i]![j] === t[i + 1]![j + 1]! + 1) { pairs.push([i++, j++]); } else if (t[i + 1]![j]! >= t[i]![j + 1]!) i++; else j++; }
  // The first and the last word can find a far twin. Pull them to their neighbours.
  while (!whole && pairs.length > 2 && pairs[1]![1] - pairs[0]![1] > pairs[1]![0] - pairs[0]![0] + 3) pairs.shift();
  while (!whole && pairs.length > 2 && pairs.at(-1)![1] - pairs.at(-2)![1] > pairs.at(-1)![0] - pairs.at(-2)![0] + 3) pairs.pop();
  const share = pairs.length / n; if (whole ? !pairs.length : share < 0.6) return null;
  const changes: Change[] = [], put = (here: string, original: string) => { if (low(here) !== low(original)) changes.push({ kind: here && original ? 'changed' : here ? 'added' : 'missing', here, original }); };
  const [i0, j0] = pairs[0]!, [i1, j1] = pairs.at(-1)!;
  // Words at the ends that have no partner are laid on the words beside them.
  const start = whole ? 0 : Math.max(from, from + j0 - i0), end = whole ? b.length : Math.min(b.length, from + j1 + n - i1);
  put(a.slice(0, i0).join(' '), b.slice(start, from + j0).join(' '));
  for (let k = 1; k < pairs.length; k++) put(a.slice(pairs[k - 1]![0] + 1, pairs[k]![0]).join(' '), b.slice(from + pairs[k - 1]![1] + 1, from + pairs[k]![1]).join(' '));
  put(a.slice(i1 + 1).join(' '), b.slice(from + j1 + 1, end).join(' '));
  return { share, changes, passage: b.slice(start, end).join(' ') };
}

/** The text in question, without the words of the question around it, and what the question says about its origin. */
export function split(raw: string): { text: string; about: string; other: string | null } {
  const s = flat(raw).trim(), quotes = [...s.matchAll(/(?<![\p{L}\p{N}])(["'])((?:(?!\1(?![\p{L}\p{N}])).){12,}?)\1(?![\p{L}\p{N}])/gsu)].map((m) => ({ at: m.index, end: m.index + m[0].length, text: m[2]! })).filter((x) => words(x.text).length >= 4);
  // "Original: ... Copy: ..." names both sides.
  const two = /\b(?:original|source|official|published)(?: (?:text|version|wording|statement))?\s*:\s*(.+?)\s*\b(?:copy|received|suspect|shared|forwarded|this|altered|new|current|second)(?: (?:text|version|wording|statement|copy))?\s*:\s*(.+)$/is.exec(s);
  if (two && words(two[1]!).length >= 4 && words(two[2]!).length >= 4) return { text: two[2]!, other: two[1]!, about: '' };
  if (quotes.length) { const long = [...quotes].sort((p, q) => q.text.length - p.text.length)[0]!; return { text: long.text, about: `${s.slice(0, long.at)} ${s.slice(long.end)}`.trim(), other: null }; }
  const m = /^([^:]{0,160}(?:\b(?:this|text|statement|quote|clause|excerpt|passage|content|release|verify|check|genuine|authentic)\b)[^:]{0,80}):\s+(.{20,})$/is.exec(s); return m ? { text: m[2]!, about: m[1]!, other: null } : { text: s, about: '', other: null };
}

/** At most 1.5 MB of a page. */
async function head(r: Response): Promise<string> {
  const from = r.body?.getReader(), d = new TextDecoder(); let out = ''; if (!from) return '';
  for (;;) { const { done, value } = await from.read(); if (done) return out + d.decode(); out += d.decode(value, { stream: true }); if (out.length > 1_500_000) { await from.cancel(); return out; } }
}
type Page = { name: string; url: string; text: string };
const read = (html: string) => html.replace(/<(script|style|noscript|svg)\b[\s\S]*?<\/\1>/gi, ' ').replace(/<[^<>]+>/g, ' ').replace(/&nbsp;|&#160;/g, ' ').replace(/&amp;/g, '&').replace(/&quot;|&#34;|&ldquo;|&rdquo;/g, '"').replace(/&#0?39;|&rsquo;|&lsquo;|&apos;/g, "'").replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Math.min(+n, 0x10ffff)));
const WIKIS = [['en.wikisource.org', 'Wikisource'], ['en.wikiquote.org', 'Wikiquote'], ['en.wikipedia.org', 'Wikipedia']] as const;

/** Pages of the free libraries that hold some four words in a row of the text. */
async function search(text: string, about: string): Promise<{ pages: Page[]; failed: string[] }> {
  const w = words(text), rows: string[] = [], step = Math.max(4, Math.floor(w.length / 6)); for (let i = 0; i + 4 <= w.length && rows.length < 6; i += step) rows.push(`"${w.slice(i, i + 4).join(' ')}"`);
  const failed: string[] = [], official = (async () => {
    // The gazette of the United States: public domain, and each notice as plain text.
    try {
      const u = `https://www.federalregister.gov/api/v1/documents.json?${new URLSearchParams([['conditions[term]', rows.join(' | ')], ['per_page', '4'], ['order', 'relevance'], ['fields[]', 'title'], ['fields[]', 'raw_text_url'], ['fields[]', 'html_url']])}`, r = await grabJson<{ results?: { title: string; raw_text_url: string; html_url: string }[] }>(u, {}, 6, 1);
      return (await Promise.all((r?.results ?? []).filter((x) => /^https:\/\/www\.federalregister\.gov\//.test(x.raw_text_url ?? '')).map(async (x) => { const t = await grab(x.raw_text_url, {}, 7, 1).catch(() => { failed.push('the Federal Register'); return null; }); return t ? [{ name: `the Federal Register: ${clean(x.title, 100)}`, url: x.html_url, text: read(await head(t)) }] : []; }))).flat();
    } catch { failed.push('the Federal Register'); return []; }
  })(), pages = (await Promise.all(WIKIS.map(async ([host, name]) => {
    try {
      const api = `https://${host}/w/api.php?`, found = await grabWiki<{ query?: { search?: { title: string }[] } }>(`${api}${new URLSearchParams({ action: 'query', list: 'search', srsearch: rows.join(' OR '), srlimit: '5', srprop: '', format: 'json', formatversion: '2' })}`, 6), known = words(about).map(low), rank = (t: string) => words(t).filter((x) => x.length > 3 && known.includes(low(x))).length, titles = (found?.query?.search ?? []).map((x, i) => ({ t: x.title, i })).sort((p, q) => rank(q.t) - rank(p.t) || p.i - q.i).slice(0, 3);
      return (await Promise.all(titles.map(async ({ t }) => { const r = await grabWiki<{ query?: { pages?: { title: string; extract?: string }[] } }>(`${api}${new URLSearchParams({ action: 'query', prop: 'extracts', explaintext: '1', titles: t, redirects: '1', format: 'json', formatversion: '2' })}`, 6).catch(() => { failed.push(name); return null; }), p = r?.query?.pages?.[0]; return p?.extract ? [{ name: `${name}: ${p.title}`, url: `https://${host}/wiki/${encodeURIComponent(p.title.replace(/ /g, '_')).replace(/%2F/g, '/')}`, text: p.extract }] : []; }))).flat();
    } catch { failed.push(name); return []; }
  }))).flat();
  return { pages: [...(await official), ...pages], failed: [...new Set(failed)] };
}

/** A text of its own first, then a page that only quotes it. */
const weight = (p: { name: string }) => (/^Wikipedia/.test(p.name) ? 2 : /^Wikiquote/.test(p.name) ? 1 : 0);
const hex = async (s: string) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)))].map((x) => x.toString(16).padStart(2, '0')).join('');
const told = (c: Change) => (c.kind === 'changed' ? `"${clean(c.here, 120)}" stands where the source has "${clean(c.original, 120)}"` : c.kind === 'added' ? `"${clean(c.here, 120)}" is not in the source` : `"${clean(c.original, 120)}" is left out`);

export async function original(q: { content: string }): Promise<Answer> {
  const raw = q.content.slice(0, 12_000); if (!raw.trim()) throw new InputError('Give "content": the text to verify, and the link of its source if you know it.');
  const as_of = new Date().toISOString(), link = /https?:\/\/[^\s"'<>)\]]+/i.exec(raw)?.[0].replace(/[.,;]+$/, '') ?? null, sum = /\b[0-9a-f]{64}\b/i.exec(raw)?.[0].toLowerCase() ?? null, rfc = /\bRFC[\s-]?(\d{1,5})\b/i.exec(raw)?.[1] ?? null;
  // A citation is not a text to compare. Its DOI tells if the work exists and if the details are those of the work.
  if (!split(raw).other && /\b10\.\d{4,9}\/\S/.test(raw) && raw.split(/\s+/).length < 80 && !/["“”]\S+\s+\S+\s+\S+\s+\S+/.test(raw)) {
    const c = await attribution({ text: raw }).catch(() => null), as = ({ citation_found: 'genuine', wrong_doi: 'altered', details_differ: 'altered', no_such_doi: 'no_such_work' } as Record<string, string>)[String(c?.status)];
    if (c && as) return { status: as, equal_share: null, compared_with: 'the DOI register', original: null, source: c.source ?? 'doi.org', as_of, answer: c.answer };
  }
  const pair = split(raw), { text, about, other } = pair.other || !link ? pair : split(raw.replace(link, ' ')), n = words(text).length;
  const bare = !about && !other && text === flat(raw).trim();
  const base = { words: n, differences: [] as Change[], compared_with: null as string | null, as_of };
  if (sum && !link && !other) { const body = split(raw.replace(new RegExp(sum, 'i'), ' ')).text, own = await hex(body), same = own === sum; return { ...base, status: same ? 'genuine' : 'not_verified', sha256: own, source: 'SHA-256 of the text', answer: same ? 'The SHA-256 of this text is equal to the one that you gave, so not one character is different.' : `The SHA-256 of the text as it came to us is ${own}, and you gave ${sum}. One space or line end that got lost on the way also changes it, so this alone does not prove a change of the words.` }; }
  if (n < 4 && !other) throw new InputError('The text is too short to find its original. Give one full sentence or more.');
  let pages: Page[] = [], failed: string[] = [];
  if (other) pages = [{ name: 'the original that you gave', url: '', text: other }];
  else if (link || rfc) {
    const url = link ? target(link).href : `https://www.rfc-editor.org/rfc/rfc${rfc}.txt`;
    try { const r = await grab(url, { headers: { accept: 'text/html,text/plain' } }, 9, 1), type = r?.headers.get('content-type') ?? ''; if (r && /text\/|json|xml/.test(type)) { const body = await head(r); pages = [{ name: link ? new URL(url).hostname : `RFC ${rfc}`, url, text: /html|xml/.test(type) ? read(body) : body }]; } else failed = [new URL(url).hostname]; } catch { failed = [new URL(url).hostname]; }
  }
  const named = !!other || !!link;
  if (named && !pages.length) return { ...base, status: 'not_verified', source: link ?? 'none', answer: `Not verified: we could not read ${clean(link ?? '', 200)}, so there was nothing to compare the text with. This is neither a yes nor a no.` };
  if (!pages.length || (rfc && !lay(text, pages[0]!.text))) { const more = await search(text, about); pages = more.pages; failed.push(...more.failed); }
  const fits = pages.flatMap((p) => { const m = lay(text, p.text, !!other); return m && (named || m.share >= 0.75) ? [{ ...m, page: p }] : []; }).sort((p, q) => q.share - p.share || p.changes.length - q.changes.length || weight(p.page) - weight(q.page)), top = fits[0];
  const gone = failed.length ? ` Not read: ${list([...new Set(failed)])}.` : '', at = (p: Page) => `${p.name}${p.url ? ` (${p.url})` : ''}`;
  // The words can be right and the name under them wrong. Both must fit before we say "genuine".
  const say = named ? null : parts({ text: raw }), v: Verdict | null = say?.about ? await speaker(say.quote, say.about).catch(() => null) : null, o = v?.own;
  if (o && (o.kind === 'misattributed' || o.kind === 'disputed')) return { ...base, status: o.kind === 'misattributed' ? 'wrong_name' : 'name_in_doubt', compared_with: `Wikiquote: ${o.page}`, original: o.line, source: o.url, answer: `Not genuine as it is given: ${o.kind === 'misattributed' ? `the line is wrongly given to ${o.page}` : `no first source shows that ${o.page} said it`}. The page of ${o.page} on Wikiquote (${o.url}) lists it among the lines ${o.kind === 'misattributed' ? 'that are misattributed' : 'in doubt'}.${o.note ? ` Its remark: "${o.note}"` : ''} The words themselves are a well-known line, but the name under them is not proven.` };
  if ((!top || (weight(top.page) > 0 && !top.changes.length)) && o?.kind === 'sourced' && o.share >= 0.98 && !o.turned) return { ...base, status: 'genuine', equal_share: 100, compared_with: `Wikiquote: ${o.page}`, original: o.line, source: o.url, answer: `Genuine: the line stands on the page of ${o.page} on Wikiquote (${o.url}), among the lines with a source.${o.note ? ` The page says: "${o.note}"` : ''}` };
  if (top && !top.changes.length && (weight(top.page) > 0 || v?.other?.kind === 'sourced') && v?.named.length && (!o || o.kind === 'about') && !v.book) return { ...base, status: 'name_in_doubt', equal_share: 100, compared_with: top.page.name, original: clean(top.passage, 600), source: top.page.url, answer: `The wording is genuine, but the name is not confirmed: all ${n} words stand in ${top.page.name} (${top.page.url}), while the page of ${v.named[0]} on Wikiquote does not hold this line.` };
  if (!top) return { ...base, status: 'not_verified', ...(bare && !named ? { loose: true } : {}), source: pages.map((p) => p.url).filter(Boolean).slice(0, 3).join(' ') || 'none', answer: named ? `Not verified: this text does not stand on ${at(pages[0]!)}, also not with a few other words.${gone}` : `Not verified: we found no original of this text in Wikisource, Wikiquote, Wikipedia or the Federal Register, so we cannot say that it is genuine or altered. Compare it with the copy on the site of the one who published it; send its link with the text and we compare each word.${gone}` };
  const same = !top.changes.length, others = fits.slice(1).filter((f) => !f.changes.length).length;
  return { ...base, status: same ? 'genuine' : 'altered', equal_share: Math.round(top.share * 1000) / 10, ...(bare && !named && weight(top.page) === 2 ? { loose: true } : {}), differences: top.changes.slice(0, 12), compared_with: top.page.name, original: clean(top.passage, 600), source: top.page.url || 'the original that you gave',
    answer: same ? `${!named && /\b(?:is|was) (?:this|it|that)(?: an?)? original\b(?! (?:wording|version))|\bplagiari/i.test(raw) ? 'Not a new text of its own: these words were published before. ' : ''}Genuine wording: all ${n} words stand in the same order in ${at(top.page)}${others ? `, and in ${others} more page${others > 1 ? 's' : ''}` : ''}. We compared the words, not the punctuation or the layout.${gone}`
      : `Altered: ${top.changes.length} ${top.changes.length > 1 ? 'places differ' : 'place differs'} from ${at(top.page)}. ${top.changes.slice(0, 5).map(told).join('; ')}${top.changes.length > 5 ? `; and ${top.changes.length - 5} more` : ''}. ${Math.round(top.share * 100)}% of the ${n} words are equal.${n <= 60 ? ` The source says: "${clean(top.passage, 420)}".` : ''}${named ? '' : ' Another edition of the same text can have other words, so look at the source before you call it a forgery.'}${gone}` };
}
