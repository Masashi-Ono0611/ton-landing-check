import { InputError, UpstreamError, clean, type Answer } from './errors.ts';
import { grab, grabWiki, list } from './get.ts';
import { lay, split } from './original.ts';
import { papers } from './papers.ts';
import { flat } from './reader.ts';

/*
 * The words can be right and the name under them wrong. Wikiquote keeps, on the page of each person, a part for lines that the person never said, and a part for lines in doubt.
 * So we look for the line on the page of the person who is named, and tell in which part it stands.
 */
type Kind = 'sourced' | 'disputed' | 'misattributed' | 'about';
export type Found = { kind: Kind; share: number; turned?: boolean; cut?: boolean; line: string; note: string; page: string; url: string };
const words = (s: string): string[] => flat(s).toLowerCase().match(/[\p{L}\p{N}]+(?:['-][\p{L}\p{N}]+)*/gu) ?? [];
const HOST = { quote: 'https://en.wikiquote.org', source: 'https://en.wikisource.org' };
const link = (host: string, title: string) => `${host}/wiki/${encodeURIComponent(title.replace(/ /g, '_')).replace(/%2F/g, '/').replace(/%2C/g, ',')}`;
const ask = <T>(host: string, p: Record<string, string>) => grabWiki<T>(`${host}/w/api.php?${new URLSearchParams({ action: 'query', format: 'json', formatversion: '2', ...p })}`, 7);
const DOUBT = /\b(?:did(?: not|n't) (?:actually |really |ever )?(?:say|write) (?:this|it|that|these|those)\b|never (?:actually )?(?:said|wrote)\b|(?:is|a|as|probably|likely|apparently) (?:a )?misattribut\w*|apocryphal|no (?:known |reliable |primary |original |direct )?(?:evidence|record|source) (?:that|of|for|has|is|was)\b|unsourced)/i;
/** "Often misattributed to X" is a doubt on the page of X alone. */
const doubts = (s: string, title: string) => DOUBT.test(s) || new RegExp(`\\b(?:mis|wrongly |falsely |incorrectly |erroneously |mistakenly )(?:attributed|credited) to (?:\\S+ ){0,2}${(words(title).at(-1) ?? '-').replace(/[^\p{L}\p{N}]/gu, '.')}`, 'iu').test(s);

/** The names in the words around a quote, as they could stand over a page: "Albert Einstein", "Moby-Dick". */
export function namesIn(about: string): string[] {
  const s = flat(about).replace(/\b10\.\d{4,9}\/\S+|https?:\/\/\S+/g, ' '), out: string[] = [];
  const LEAD = /^(?:(?:is|are|was|were|did|does|do|has|can|could|please|check|verify|confirm|determine|assess|who|what|which|where|when|the|this|that|these|a|an|it|quote|quotation|text|passage|line|citation|source|attributed|authentic|genuine|real|true|fake|question|answer|and|or|by|from|in|of|to|if|speaker|author|claim|claimed|i|he|she|they|we|return|give|say|yes|no|on|at|for|opening|famous|original|january|february|march|april|may|june|july|august|september|october|november|december|copied|verbatim|paraphrased|compare|tell|passages?)\s+)+/i;
  for (const m of s.matchAll(/(?<![\p{L}\p{N}])\p{Lu}[\p{L}\p{M}.'-]*(?:\s+(?:(?:of|the|de|la|le|von|van|der|da|di|du|al|bin|and|in|to|a|for)\s+){0,2}\p{Lu}[\p{L}\p{M}.'-]*){0,6}/gu)) {
    const t = `${m[0]} `.replace(LEAD, '').trim().replace(/'s$/i, '').replace(/[.,'-]+$/, ''); if (t.length < 3 || /^(?:is|did|was|check|verify|quote|quotation|text|yes|no|true|false|doi|json|isbn|the|this|answer|return|who|what|copied|verbatim|paraphrased|compare|tell|passages?)$/i.test(t)) continue;
    out.push(t); const and = t.split(/\s+(?:in|and|from)\s+/); if (and.length > 1) out.push(...and.filter((x) => x.length > 2));
  }
  // "said by albert einstein", all in small letters.
  const small = /^.*\b(?:by|to|said|wrote)\s+((?:[a-z][a-z.'-]+\s+){1,2}[a-z][a-z.'-]+)\s*[?.!]*\s*$/.exec(s)?.[1]; if (small && !out.length) out.push(small.replace(/(^|\s)\p{L}/gu, (x) => x.toUpperCase()));
  return [...new Set(out)].slice(0, 8);
}

const kindOf = (heads: string[]): Kind => (heads.some((h) => /misattribut|wrongly attributed|falsely attributed|misquot|not by/i.test(h)) ? 'misattributed' : heads.some((h) => /disput|unsourced|unverified|^attributed|dubious|apocryph/i.test(h)) ? 'disputed' : heads.some((h) => /^(?:quotes|quotations|statements)? ?about\b|\babout (?:him|her|them)\b/i.test(h)) ? 'about' : 'sourced');
/** Wiki markup as plain words. The stars at the start stay: they tell which remark belongs to which line. */
export const bare = (s: string) => { let t = s.replace(/<!--[\s\S]*?-->/g, '').replace(/<ref\b[^>]*\/>|<ref\b[\s\S]*?<\/ref>/gi, '').replace(/<br\s*\/?>/gi, ' ').replace(/<[^<>]+>/g, ''); for (let k = 0; k < 3; k++) t = t.replace(/\{\{\s*(?:w|wikipedia)\s*\|([^{}|]*\|)?([^{}|]*)\}\}/gi, '$2').replace(/\{\{\s*(?:lang|quote|cquote|cite quote|blockquote)\s*\|([^{}]*)\}\}/gi, (_, x: string) => x.split('|').sort((a, b) => b.length - a.length)[0]!).replace(/\{\{[^{}]*\}\}/g, ''); return t.replace(/\[\[(?:File|Image|Category):[^\]]*\]\]/gi, '').replace(/\[\[(?:[^\]|]*\|)?([^\]]*)\]\]/g, '$1').replace(/\[https?:\/\/\S+\s*([^\]]*)\]/g, '$1').replace(/'{2,}/g, '').replace(/&nbsp;/g, ' ').replace(/&mdash;|&ndash;/g, '-').replace(/&quot;/g, '"').replace(/&amp;/g, '&'); };
/** The quote begins in the middle of a clause: "[The love of] money is the root of all evil". */
export function cutOff(line: string, want: string[]): boolean {
  const at = line.toLowerCase().search(new RegExp(want.slice(0, 4).map((x) => x.replace(/[^\p{L}\p{N}]/gu, '.')).join('[^\\p{L}\\p{N}]+'), 'u')); if (at < 1) return false;
  return /[\p{L}\p{N}]\s+$/u.test(line.slice(0, at)) && !/\b(?:that|and|but|for|so|because|or|yet|then|said|says|say)\s+$/i.test(line.slice(0, at)) && /[\p{L}\p{N}]\s+$/u.test(line.slice(0, at).replace(/^[*:#;\s]+/, '')) && !/^\p{Lu}/u.test(line.slice(at));
}
/** The line of a page that holds the quote, the part it stands in, and the remark under it. */
export function onPage(quote: string, page: { title: string; text: string }): Found | null {
  const want = words(quote), set = new Set(want), n = want.length, url = link(HOST.quote, page.title); if (n < 3) return null;
  const heads: string[] = [], hits: Found[] = [], lines = bare(page.text).split('\n').map((l) => l.trim()).filter(Boolean), flatQuote = want.join(' '), depth = (l: string) => /^[*:#;]*/.exec(l)![0].length;
  for (const [i, l] of lines.entries()) {
    const h = /^(={2,6})\s*(.+?)\s*\1$/.exec(l); if (h) { heads.length = h[1]!.length - 2; heads[h[1]!.length - 2] = h[2]!; continue; }
    const w = words(l); if (w.length < 3) continue;
    const here = new Set(w), near = [...set].filter((x) => here.has(x)).length / set.size; if (near < 0.65) continue;
    const all = ` ${w.join(' ')} `, spot = all.indexOf(` ${flatQuote} `), m = spot < 0 ? lay(quote, l) : null, share = spot >= 0 ? 1 : Math.min(m?.share ?? 0, m?.changes.length ? 0.95 : 1); if (share < 0.72) continue;
    // "I do not support it" is no source for "I support it".
    const NO = /(?:^| )(?:not|never|no|nobody|without|cannot|\S+n't)(?= |$)/i, turned = spot >= 0 ? NO.test(words(l.slice(0, Math.max(0, l.toLowerCase().search(new RegExp(`${want.slice(0, 3).map((x) => x.replace(/[^\p{L}\p{N}]/gu, '.')).join('\\W+')}`)))).split(/[.!?;:,"]/).at(-1)!).slice(-4).join(' ')) : !!m?.changes.some((c) => NO.test(` ${c.here}`) !== NO.test(` ${c.original}`));
    // The remarks under a line stand one star deeper. A remark that itself holds the words belongs to the line above it.
    const deep = depth(l), below: string[] = []; for (const x of lines.slice(i + 1, i + 12)) { if (/^==/.test(x) || depth(x) <= deep) break; below.push(x.replace(/^[*:#;\s]+/, '')); }
    let up = i - 1; while (deep > 1 && up > 0 && depth(lines[up]!) >= deep) up--; const above = deep > 1 && !/^==/.test(lines[up] ?? '==') ? lines[up]!.replace(/^[*:#;\s]+/, '') : '';
    const doubt = [...(w.length > n && !DOUBT.test(quote) ? [l.replace(/^[*:#;\s]+/, '')] : []), ...below, above].find((x) => doubts(x, page.title)) ?? null, part = kindOf(heads.filter(Boolean)), plainLine = l.replace(/^[*:#;\s]+/, ''), top = heads.filter(Boolean).at(-1);
    // Words inside a long remark are only spoken of there: "Tradition persists that she joked ...".
    const remark = part === 'sourced' && /^\*{2,}/.test(l) && (w.length > n * 2 || w.slice(0, 2).join(' ') !== want.slice(0, 2).join(' ')), cut = plainLine.toLowerCase().indexOf(want[0]!), about = clean(plainLine.slice(Math.max(0, cut - 120)), 420), legend = remark && /\b(?:tradition|legend|myth|however|supposedly|allegedly|popularly|attributed)\b/i.test(about);
    if (remark) { hits.push({ kind: legend || doubt ? 'disputed' : 'about', share, line: clean(plainLine, 400), note: about, page: page.title, url }); continue; }
    const mid = plainLine.toLowerCase().search(new RegExp(want.slice(0, 3).map((x) => x.replace(/[^\p{L}\p{N}]/gu, '.')).join('[^\\p{L}\\p{N}]+'), 'u')), start = mid > 0 ? plainLine.slice(0, mid).search(/[^.!?]*$/) : 0; hits.push({ kind: part === 'sourced' && doubt ? 'disputed' : part, share, turned, cut: spot >= 0 && cutOff(l, want), line: clean(plainLine.slice(start), 400), note: clean(doubt ?? below.find((x) => words(x).length > 1) ?? (top && part === 'sourced' && !/^(?:quotes|quotations|sourced)$/i.test(top) ? `It stands under the heading ${top}.` : ''), 420), page: page.title, url });
  }
  // A part that warns counts more than a line that is only alike.
  const order: Kind[] = ['misattributed', 'disputed', 'sourced', 'about'];
  return hits.sort((a, b) => (a.kind === 'about' ? 1 : 0) - (b.kind === 'about' ? 1 : 0) || (b.share >= 0.98 ? 1 : 0) - (a.share >= 0.98 ? 1 : 0) || order.indexOf(a.kind) - order.indexOf(b.kind) || b.share - a.share)[0] ?? null;
}

type Pages = { query?: { redirects?: { from: string; to: string }[]; pages?: { title: string; missing?: boolean; revisions?: { slots?: { main?: { content?: string } } }[] }[]; search?: { title: string }[] } };
const text = async (title: string) => { const r = await ask<Pages>(HOST.quote, { prop: 'revisions', rvprop: 'content', rvslots: 'main', redirects: '1', titles: title }), p = r?.query?.pages?.[0], c = p?.revisions?.[0]?.slots?.main?.content; return p && c ? { title: p.title, text: c } : null; };
/** Which of the names have a page of quotes. */
async function pagesOf(names: string[]): Promise<string[]> {
  if (!names.length) return []; const r = await ask<Pages>(HOST.quote, { prop: 'info', redirects: '1', titles: names.join('|') }); if (!r?.query) throw new UpstreamError('Wikiquote gave no list');
  const have = new Set((r.query.pages ?? []).filter((p) => !p.missing).map((p) => p.title)), to = new Map((r.query.redirects ?? []).map((x) => [x.from, x.to])); return [...new Set(names.map((n) => to.get(n) ?? n).filter((n) => have.has(n)))].slice(0, 3);
}
/** Pages that hold the words, wherever they are. */
async function holders(host: string, quote: string, whole = false): Promise<string[]> {
  const w = words(quote), rows: string[][] = []; for (let i = 0; i < w.length; i += 9) rows.push(w.slice(i, i + 9)); const use = whole ? rows : rows.slice(0, 1); if (use.length > 8) return []; const r = await ask<Pages>(host, { list: 'search', srlimit: '12', srprop: '', srsearch: use.map((x) => `"${x.join(' ')}"`).join(' ') }); return (r?.query?.search ?? []).map((x) => x.title).filter((t) => !/^(?:January|February|March|April|May|June|July|August|September|October|November|December) \d|^Wikiquote:|^User:/.test(t));
}

export type Verdict = { apart?: boolean; named: string[]; own: Found | null; other: Found | null; book: { loose: boolean; title: string; url: string; line: string; cut: boolean } | null };
/** The words that make a name: "Art of War" has only short ones, and they count too. */
const keyOf = (n: string) => { const w = words(n), long = w.filter((x) => x.length > 3), short = w.filter((x) => x.length === 3 && !/^(?:the|and|von|van|der|del|for|his|her)$/.test(x)); return long.length ? long : short.length > 1 ? short : []; };
/** The remark under the line names the one who was named: "Sun Tzu, Art of War" on a page about lies. */
const credits = (f: Found, names: string[]) => { const say = new Set(words(`${f.note} ${f.line}`)); return names.find((n) => { const k = keyOf(n); return k.length > 0 && k.every((x) => say.has(x)); }) ?? null; };

/** "Franklin D. Roosevelt, inaugural address (March 4, 1933)" under a line on the page "Fear" says who said it. */
export const sayer = (f: Pick<Found, 'note' | 'page'>): string | null => { const m = /^[~—–\s-]*((?:\p{Lu}[\p{L}.'’-]*\s){1,3}\p{Lu}[\p{L}'’-]+)(?:\s?,\s|\s+in:\s)/u.exec(f.note)?.[1]; return m && !/^(?:The|A|An|In|On|As|Speech|Letter|Address|Quoted|Interview|It|This|Act|Chapter|Book|Part|Reported|Attributed)\b|\b(?:Times|Journal|Magazine|News|Herald|Tribune|Weekly|Daily|Gazette|Bulletin|Report|University|Committee|Congress|Court)\b|^(?:Washington|New York|Saturday Evening|National|Denver|Houston) (?:Post|Review|Press)\b/.test(m) && m !== f.page ? m : null; };

/** "The Apology is Plato's version of the speech given by Socrates": one man speaks, and another one wrote it. */
export const speechIn = (intro: string): { speaker: string; writer: string } | null => { const m = /\bis (\p{Lu}[\p{L}.-]+(?:\s\p{Lu}[\p{L}.-]+)*)['’]s? (?:version|account|record|retelling) of (?:the|a) (?:speech|sermon|address|defen[cs]e) (?:given|made|delivered|held) by (\p{Lu}[\p{L}.-]+(?:\s\p{Lu}[\p{L}.-]+)*)/u.exec(intro); return m ? { writer: m[1]!, speaker: m[2]! } : null; };
/** The page of a person begins with the name and the years of life: "John F. Kennedy (29 May 1917 – 22 November 1963) was ...". */
export const personIn = (intro: string): boolean => /^[^(\n]{2,80}\([^)\n]{0,160}\b\d{2,4}\b[^)\n]{0,80}\)[^\n]{0,160}?\b(?:was|is) (?:an?|the)\b/u.test(intro) && !/^[^\n]{0,300}?\b(?:is|was) (?:an?|the) (?:[\p{L}\d-]+ ){0,5}?(?:film|series|novel|play|book|album|song|game|episode|show|band|company|war|battle|conflict|treatise|poem|comic|magazine|newspaper|country|city|empire)\b(?! (?:director|maker|producer|critic|writer|actor|actress|star|designer|leader|composer|singer))/u.test(intro);
/** Who wrote the work of a page: "... is a treatise published by René Descartes in 1637." A film has a director, and its lines belong to a character. */
export const writerIn = (intro: string): string | null => {
  const first = intro.split(/(?<=[a-z\d)]\.)\s+/)[0] ?? '';
  if (!/\b(?:book|novel|novella|treatise|essay|poem|play|tragedy|comedy|dialogue|pamphlet|memoir|autobiograph\w*|short story|collection|work)\b/i.test(first) || /\b(?:film|movie|series|television|game|album|song|musical|anthology|edited)\b/i.test(first)) return null;
  return /\b(?:(?:written|published|authored|composed) by|(?:book|novel|novella|treatise|essay|poem|play|tragedy|comedy|dialogue|pamphlet|memoir|autobiography|story|collection|work) by)\s+(?:(?:the|an?)\s+)?(?:(?:\p{Lu}?\p{Ll}+(?:-\p{L}+)?\s+){0,4}?(?:author|writer|novelist|poet|philosopher|playwright|dramatist|economist|scientist)\s+)?((?:\p{Lu}[\p{L}.'’-]*\s+){1,3}\p{Lu}[\p{L}'’-]+)/u.exec(first)?.[1] ?? null;
};
const writer = async (page: string, own = false): Promise<string | null> => { const r = await grabWiki<{ query?: { pages?: { extract?: string }[] } }>(`${HOST.quote}/w/api.php?${new URLSearchParams({ action: 'query', prop: 'extracts', exintro: '1', explaintext: '1', titles: page, format: 'json', formatversion: '2' })}`, 6).catch(() => null); const intro = r?.query?.pages?.[0]?.extract ?? '', t = speechIn(intro); return t ? `${t.speaker}, as ${t.writer} wrote it down`  : own && personIn(intro) ? `${page}, who has the line on the page of quotes` : writerIn(intro); };

/** The quote on the page of the one who is named; else in a book of that name; else on another page. */
export async function speaker(quote: string, about: string): Promise<Verdict> {
  const names = namesIn(about), named = await pagesOf(names), seen_ = (await Promise.all(named.map(text))).filter((p) => p !== null), own = seen_.flatMap((p) => { const f = onPage(quote, p); return f ? [f] : []; }).sort((a, b) => (a.kind === 'about' ? 1 : 0) - (b.kind === 'about' ? 1 : 0) || b.share - a.share)[0] ?? null;
  // A book and its writer name each other. When the page that has the line does not know the first name, the line belongs to somebody else.
  const key = words(named[0] ?? '').filter((x) => x.length > 2).at(-1) ?? '', apart = !!own && own.page !== named[0] && !words((seen_.find((p) => p.title === own.page)?.text ?? '').split('\n').filter((l, i, all) => /^==/.test(l) || i < all.findIndex((x) => /^==/.test(x))).join(' ')).includes(key);
  if (own && own.kind !== 'about') return apart ? { apart, named, own: null, other: own, book: null } : { named, own, other: null, book: null };
  // A book: the name of the work stands in the title of its chapters.
  const keys = [...new Set([...names, ...named])].map(keyOf).filter((k) => k.length), chapters = keys.length ? await holders(HOST.source, quote, true).catch(() => []) : [], book = chapters.find((t) => keys.some((k) => k.every((x) => words(t.replace(/[/()_-]/g, ' ')).includes(x) || (x.length > 3 && t.toLowerCase().includes(x)))));
  if (book) {
    const r = await grabWiki<{ query?: { pages?: { extract?: string }[] } }>(`${HOST.source}/w/api.php?${new URLSearchParams({ action: 'query', prop: 'extracts', explaintext: '1', titles: book, format: 'json', formatversion: '2' })}`, 6).catch(() => null), all = r?.query?.pages?.[0]?.extract ?? '', want = words(quote);
    const at = all.toLowerCase().search(new RegExp(want.slice(0, 5).map((x) => x.replace(/[^\p{L}\p{N}]/gu, '.')).join('[^\\p{L}\\p{N}]+'), 'u')), from = at < 0 ? 0 : Math.max(0, all.slice(0, at).search(/[^.!?\n]*$/)), line = at < 0 ? '' : clean(all.slice(from, at + quote.length + 60).split('\n')[0]!, 400);
    const whole = !all || !!lay(quote, all) && lay(quote, all)!.share >= 0.98 && !lay(quote, all)!.changes.length, loose = !all && want.length > 9;
    if (whole) return { named, own, other: null, book: { loose, title: book, url: link(HOST.source, book), line, cut: !!line && cutOff(line, want) } };
  }
  const rest = (await holders(HOST.quote, quote)).filter((t) => !named.includes(t)).slice(0, 10), seen = (await Promise.all(rest.map((t) => text(t).catch(() => null)))).flatMap((p) => { const f = p && onPage(quote, p); return f && f.share >= 0.9 ? [f] : []; });
  // Many pages repeat a famous line. The remarks of the others name the one who said it first.
  const votes = (f: Found) => (/[:(]|\bof\b|^List\b/.test(f.page) ? 0 : seen.filter((x) => x !== f && x.kind === 'sourced' && !/\b(?:incorrectly|wrongly|falsely|mis)\s?-?attributed\b|\bmisattributed\b/i.test(x.note) && credits(x, [f.page])).length);
  // No name was given, and two people have the line. The one whose name stands near it on more pages is the better known source.
  const near = new Map<string, number>(), rivals = names.length ? [] : seen.filter((f) => f.kind === 'sourced' && !/^List\b|\((?:[^)]*\b)?(?:film|book|novel|album|song|series|play|musical|game|show|season)\b[^)]*\)/i.test(f.page)).slice(0, 5);
  if (rivals.length > 1) await Promise.all(rivals.map(async (f) => { const r = await ask<{ query?: { searchinfo?: { totalhits?: number } } }>(HOST.quote, { list: 'search', srlimit: '1', srprop: '', srsearch: `"${words(quote).slice(0, 9).join(' ')}" "${f.page.replace(/\s*\(.*\)$/, '')}"` }).catch(() => null); near.set(f.page, r?.query?.searchinfo?.totalhits ?? 0); }));
  return { named, own, other: seen.sort((a, b) => (a.kind === 'misattributed' ? 1 : 0) - (b.kind === 'misattributed' ? 1 : 0) || votes(b) - votes(a) || (near.get(b.page) ?? 0) - (near.get(a.page) ?? 0) || (a.kind === 'sourced' ? 0 : 1) - (b.kind === 'sourced' ? 0 : 1) || b.share - a.share)[0] ?? null, book: null };
}

/** The quote and the words around it. */
export function parts(q: { text: string; question?: string }): { quote: string; about: string } {
  const t = flat(q.text ?? '').trim(), full = flat(q.question ?? '').trim(), bare = t.replace(/^["']|["']$/g, '').trim();
  if (full && full !== t && bare.length >= 8 && full.includes(bare)) { const s = split(t); if (s.text === t) return { quote: bare, about: full.replace(bare, ' ') }; }
  // The question stands beside the text and is no part of it.
  if (full && full !== t && !full.includes(t) && words(t).length >= 4 && !/"[^"]{8,}"/.test(full)) { const p = parts({ text: t }); return { quote: p.quote, about: `${p.about} ${full}` }; }
  const s = full && full !== t && !full.includes(t) ? `${t} ${full}` : full.length > t.length ? full : t, quoted = [...s.matchAll(/(?<![\p{L}\p{N}])"([^"]{8,})"(?![\p{L}\p{N}])/gu)].map((m) => m[1]!).sort((a, b) => b.length - a.length)[0];
  if (quoted && words(quoted).length >= 3) return { quote: quoted, about: s.replace(`"${quoted}"`, ' ') };
  const one = split(s); if (one.text !== s) return { quote: one.text, about: one.about };
  // The words, a dash, and a name.
  const dash = /^(.{12,}?[.!?,]?)\s+-{1,2}\s*(\p{Lu}[^-]{2,70})$/u.exec(s); return dash ? { quote: dash[1]!, about: dash[2]! } : { quote: s, about: '' };
}

/** Only one of the two texts denies, so they can say the opposite. */
const turned = (a: string, b: string) => { const no = (x: string) => /\b(?:not|never|no|cannot|without)\b|n't\b/i.test(x); return no(a) !== no(b); };
/** Standards that people name without the number of the document. */
const RFC: [RegExp, number][] = [[/\bTLS 1\.3\b/i, 8446], [/\bTLS 1\.2\b/i, 5246], [/\bHTTP\/2\b/i, 9113], [/\bHTTP\/3\b/i, 9114], [/\bQUIC\b/, 9000], [/\bOAuth(?: 2\.0)?\b/i, 6749], [/\bJWTs?\b|JSON Web Token/i, 7519], [/\bWebSockets?\b/i, 6455], [/\bDKIM\b/, 6376], [/\bDMARC\b/, 7489], [/\bSMTP\b/, 5321], [/\bIPv6\b/i, 8200], [/\bBGP\b/, 4271], [/\bHTTP\b/, 9110], [/\bJSON\b/, 8259], [/\bTCP\b/, 9293]];
/** The text beside the standard that it speaks of: the longest run of equal words, and the passage that is most alike. */
async function standard(quote: string, raw: string): Promise<{ rfc: number; url: string; run: number; words: string; near: string; akin: boolean } | null> {
  const n = Number(/\bRFC[\s-]?(\d{1,5})\b/i.exec(raw)?.[1] ?? RFC.find(([r]) => r.test(quote))?.[1] ?? 0), want = words(quote); if (!n || want.length < 5 || want.length > 400) return null;
  const url = `https://www.rfc-editor.org/rfc/rfc${n}.txt`, res = await grab(url, { headers: { accept: 'text/plain' } }, 9, 1); if (!res?.ok) return null;
  const body = (await res.text()).slice(0, 900_000).replace(/\n+.*\[Page \d+\]\n\f?.*\n+/g, '\n').replace(/\s+/g, ' '), have = words(body), at = new Map<string, number[]>(); have.forEach((w, i) => { const l = at.get(w); if (l) l.push(i); else at.set(w, [i]); });
  let run = 0, from = 0; for (let i = 0; i + run < want.length; i++) for (const j of at.get(want[i]!) ?? []) { let k = 0; while (i + k < want.length && want[i + k] === have[j + k]) k++; if (k > run) { run = k; from = i; } }
  const keys = [...new Set(want.filter((w) => w.length > 2 && !/^(?:the|and|for|with|that|this|are|from)$/.test(w)))], rare = (w: string) => 1 / (1 + (at.get(w)?.length ?? 1e9)) ** 0.5, near = body.split(/(?<=[.;])\s+(?=[A-Z-])/).filter((x) => x.length > 40 && x.length < 700).map((x) => { const h = new Set(words(x)); return { x, s: keys.reduce((a, w) => a + (h.has(w) ? rare(w) : 0), 0) / Math.sqrt(8 + h.size) }; }).sort((a, b) => b.s - a.s)[0]?.x ?? '';
  const of = new Set(words(near)), alike = keys.filter((w) => of.has(w)).length; return { rfc: n, url, run, words: want.slice(from, from + run).join(' '), near, akin: alike >= 3 && alike / keys.length >= 0.25 };
}

type Give = (status: string, verdict: string, confidence: number, reasons: string[], source: string, answer: string, more?: object) => Answer;
/** "Was it a human?" The style gives a hint and never a proof. */
async function authorship(text: string, style: ((text: string) => Promise<Answer>) | undefined, give: Give): Promise<Answer> {
  const r = await style?.(text).catch(() => null), p = typeof r?.ai_likelihood === 'number' ? r.ai_likelihood : null;
  if (r?.status === 'estimated' && p !== null) return give('style_estimate', p >= 0.65 ? 'Likely machine-generated' : p <= 0.35 ? 'Likely human-written' : 'Unverifiable', Math.round(Math.max(p, 1 - p) * 100) / 100, (r.cues as string[]).slice(0, 5), String(r.source), `${p >= 0.65 ? 'Probably machine-generated' : p <= 0.35 ? 'Probably human-written' : 'It cannot be told'}: ${r.answer}`, { ai_likelihood: p });
  const marks: string[] = [], n = words(text).length, sent = text.split(/(?<=[.!?])\s+/).map((x) => words(x).length).filter(Boolean), stock = text.match(/\b(?:delve|tapestry|it is important to note|in today's fast-paced|in conclusion|not only\b.{3,60}\bbut also|plays a (?:crucial|vital|pivotal) role|ever-evolving|seamless(?:ly)?|underscores? the importance|rich heritage)\b/gi) ?? [], own = text.match(/\b\d[\d.,]*\s?(?:%|[a-z]{1,3}\b)|\b(?:I|we|my|our)\b/gi) ?? [];
  if (stock.length) marks.push(`stock phrases of language models: ${list([...new Set(stock)].slice(0, 4).map((x) => `"${x}"`))}`); if (own.length) marks.push(`own details that point to a human writer or a real report: ${list([...new Set(own)].slice(0, 4).map((x) => `"${x.trim()}"`))}`); if (sent.length > 2) marks.push(`sentences of ${Math.min(...sent)} to ${Math.max(...sent)} words`);
  const ai = stock.length >= 2 && !own.length, human = own.length >= 1 && !stock.length;
  return give('style_only', ai ? 'Leans to machine-generated' : human ? 'Leans to human-written' : 'Unverifiable', ai || human ? 0.55 : 0.4, marks.length ? marks : [`only ${n} words, without a clear mark`], 'countable marks in the text', `${ai ? 'Leans to machine-generated' : human ? 'Leans to human-written' : 'It cannot be told'}, but not proven, confidence ${ai || human ? 0.55 : 0.4}. ${marks.length ? `What we counted: ${marks.join('; ')}.` : `The ${n} words show no clear mark.`} A language model can invent details as well, and a careful human can write evenly, so no test of the style alone settles it. Ask for the draft, the first place where it stood, or the data behind it.`);
}

const LIMITS = 'Wikiquote and Wikisource are written by volunteers. A line that they do not hold can still be real.';
export async function attribution(q: { text: string; question?: string }, style?: (text: string) => Promise<Answer>): Promise<Answer> {
  const ask_ = q.question || q.text || '', raw = `${q.text ?? ''} ${q.question ?? ''}`.trim(); if (!raw) throw new InputError('Give "text": the quote with the name under it, or a citation with its DOI.');
  const as_of = new Date().toISOString(), give = (status: string, verdict: string, confidence: number, reasons: string[], source: string, answer: string, more: object = {}): Answer => ({ status, verdict, confidence, reasons, source, as_of, limits: LIMITS, ...more, answer });
  const doi = /\b10\.\d{4,9}\/[!#-;=@-~]{1,200}/.exec(raw)?.[0];
  if (doi) {
    const r = await papers({ query: doi }), p = (r.papers as { title: string; year: number | null; first_author: string | null; journal: string | null; standing: string }[])[0], src = String(r.source);
    if (!p) return give('no_such_doi', 'Likely fabricated', 0.85, [`No register has the DOI ${doi}`], src, `Likely fabricated: ${r.answer} References that a language model invented look like this.`);
    const said = ` ${words(raw.replace(doi, ' ')).join(' ')} `, title = words(p.title).filter((w) => w.length > 3), hit = title.filter((w) => said.includes(` ${w} `)).length, claimed = words(raw.replace(doi, ' ')).filter((w) => w.length > 3 && !/^(?:verify|check|this|that|citation|reference|paper|article|authentic|genuine|real|fake|fabricated|does|exist|exists|please|valid|with|from|text|correct|published|journal|https?|following|whether|confirm|tell|have|been|https|link|study|work|lead|leads|belong|belongs|what|which|determine|assess)$/.test(w)).length >= 3, years = [...raw.replace(doi, ' ').matchAll(/\b(1[89]\d\d|20\d\d)\b/g)].map((m) => Number(m[1])), author = p.first_author ? words(p.first_author).at(-1)! : null;
    const what = `${p.title} (${[p.first_author, p.year, p.journal].filter(Boolean).join(', ')})`, off = [] as string[], good = [] as string[];
    if (title.length && hit / title.length >= 0.6) good.push('the title fits'); else if (claimed && title.length > 1 && hit / title.length < 0.3) off.push(`the DOI belongs to another work, "${clean(p.title, 160)}"`);
    if (years.length && p.year) (years.some((y) => Math.abs(y - p.year!) <= 1) ? good : off).push(years.some((y) => Math.abs(y - p.year!) <= 1) ? `the year ${p.year} fits` : `the register gives the year ${p.year}`);
    if (author && author.length > 2 && said.includes(` ${author} `)) good.push(`the first author ${p.first_author} fits`);
    const first = /(?:^|[:("]\s*)(\p{Lu}[\p{L}'-]+)(?:,?\s+(?:\p{Lu}\.?\s?){1,3}(?=[\s,.(])|\s+(?:et al|and|&)\b|,?\s*\(?\d{4}\b)/u.exec(flat(raw))?.[1] ?? null, plainName = (x: string) => x.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase(), known = plainName(`${p.first_author ?? ''} ${p.title} ${p.journal ?? ''}`);
    if (first && p.first_author && !known.includes(plainName(first))) off.push(`the register gives ${p.first_author} as the first author, not ${first}`);
    const bad = off.some((x) => x.startsWith('the DOI belongs')), flag = p.standing !== 'no retraction notice' && !/preprint|not checked/.test(p.standing) ? ` Do not rely on it: it is ${p.standing}.` : '';
    return bad ? give('wrong_doi', 'Likely fabricated', 0.85, off, src, `Likely fabricated: ${list(off)}. The DOI ${doi} is real, but it leads to ${what}.${flag}`)
      : off.length ? give('details_differ', 'Likely authentic', 0.6, [...good, ...off], src, `The work exists, but the citation is not exact: ${list(off)}. DOI ${doi} is ${what}.${flag}`)
        : give('citation_found', 'Authentic', good.length > 1 ? 0.97 : 0.85, good.length ? good : ['the DOI is registered'], src, `Authentic: the register has this work, ${what}, DOI ${doi}${good.length ? `, and ${list(good)}` : ''}.${flag}`);
  }
  const { quote, about } = parts(q); if (words(quote).length < 3) throw new InputError('Give the quote in full, with the name of the one who is said to have said it.');
  if (/\b(?:human|person|machine|ai|a\.i\.|llm|chatgpt|gpt|language model)\b[- ]?(?:written|generated|made|authored)|written by (?:a |an )?(?:human|person|machine|ai|llm|language model)|(?:ai|machine)[- ]generated/i.test(ask_)) return authorship(q.text || raw, style, give);
  const copied = /\b(?:verbatim|paraphras\w*|word[- ]for[- ]word|copied|copy|plagiari\w*)\b/i.test(ask_) ? await standard(quote, raw).catch(() => null) : null;
  if (copied) return copied.run === words(quote).length ? give('verbatim', 'Authentic', 0.95, [`All ${copied.run} words stand in RFC ${copied.rfc}`], copied.url, `Verbatim: all ${copied.run} words stand in RFC ${copied.rfc} (${copied.url}).`, { quote: clean(quote, 400), named: `RFC ${copied.rfc}` })
    : !copied.akin ? give('not_from_it', 'Unverifiable', 0.8, [`RFC ${copied.rfc} has no passage that is like it`], copied.url, `Not from this standard: RFC ${copied.rfc} (${copied.url}) holds neither this sentence nor one that is like it. So it is no copy and no paraphrase of it, as far as the words tell. We compared it with this standard alone.`, { quote: clean(quote, 400), named: `RFC ${copied.rfc}` })
    : give(turned(quote, copied.near) ? 'differs_in_not' : 'paraphrased', turned(quote, copied.near) ? 'Unverifiable' : 'Paraphrased', turned(quote, copied.near) ? 0.4 : 0.85, [`The longest run that is equal to RFC ${copied.rfc} has ${copied.run} words`, `The text has ${words(quote).length} words`], copied.url, `${turned(quote, copied.near) ? 'Not copied, and perhaps not the same meaning: only one of the two texts has a "not"' : 'Paraphrased, not copied from the standard'}: RFC ${copied.rfc} (${copied.url}) does not hold this sentence. The longest run of equal words is ${copied.run} of ${words(quote).length}${copied.run > 2 ? ` ("${copied.words}")` : ''}. The nearest passage reads: "${clean(copied.near, 420)}". We compared it with this standard alone, so it can still be a copy from another page.`, { quote: clean(quote, 400), named: `RFC ${copied.rfc}` });
  const v = await speaker(quote, about), o = v.own, who = v.named[0] ?? namesIn(about)[0] ?? null, exact = (f: Found) => (f.share >= 0.98 ? '' : ` The page has it with a few other words: "${clean(f.line, 260)}".`), note = (f: Found) => (f.note ? ` Its remark: "${clean(f.note, 320)}"` : ''), at = (f: Found) => `${f.page} on Wikiquote (${f.url})`;
  const src = (f: Found) => `Wikiquote (CC BY-SA 4.0): ${f.url}`, more = { quote: clean(quote, 400), named: who };
  if (o?.turned && o.kind === 'sourced') return give('altered', 'Likely fabricated', 0.8, ['The source has a "not" where the quote has none, or the other way round'], src(o), `Altered, and the sense is turned round: the page of ${at(o)} has "${clean(o.line, 300)}".`, more);
  if (o?.kind === 'misattributed') return give('misattributed', 'Likely fabricated', 0.93, [`Wikiquote lists it under the misattributed lines of ${o.page}`], src(o), `Misattributed: this line is wrongly given to ${o.page}. The words stand on the page of ${at(o)}, in the part for lines that are wrongly given to ${o.page}.${note(o)}${exact(o)}`, more);
  if (o?.kind === 'disputed') return give('disputed', 'Likely fabricated', 0.8, [`Wikiquote doubts that ${o.page} said it`], src(o), `In doubt: no first source shows that ${o.page} said this. The words stand on the page of ${at(o)}, but as a line in doubt.${note(o)}${exact(o)}`, more);
  const short_ = (line: string) => `The words are there, but they are cut out of a longer sentence, which can change the sense: "${clean(line, 300)}".`;
  if (o?.kind === 'sourced' && o.cut) return give('authentic_cut', 'Likely authentic', 0.7, ['The quote begins in the middle of a sentence of the source'], src(o), `${short_(o.line)} It stands on the page of ${at(o)}, among the lines with a source.`, more);
  if (v.book?.cut) return give('authentic_cut', 'Likely authentic', 0.7, ['The quote begins in the middle of a sentence of the source'], `Wikisource: ${v.book.url}`, `Not exact. ${short_(v.book.line)} It stands in ${clean(v.book.title, 160)} on Wikisource (${v.book.url}).`, more);
  if (o?.kind === 'sourced') return give(o.share >= 0.98 ? 'authentic' : 'authentic_altered', o.share >= 0.98 ? 'Authentic' : 'Likely authentic', o.share >= 0.98 ? 0.93 : 0.75, [`Wikiquote gives it with a source on the page of ${o.page}`], src(o), `${o.share >= 0.98 ? 'Authentic' : 'Likely authentic, but not word for word'}: the line stands on the page of ${at(o)}, among the lines with a source.${o.note ? ` The page says: "${clean(o.note, 260)}"` : ''}${exact(o)}`, more);
  if (v.book && !v.book.loose && /\b(?:verbatim|copied|word[- ]for[- ]word|match\w*|exact\w*)\b/i.test(ask_)) return give('authentic', 'Authentic', 0.93, [`The words stand in ${v.book.title} on Wikisource`], `Wikisource: ${v.book.url}`, `Yes, copied word for word${v.book.line ? '' : ', as far as the search of the source tells'}. What matches: all ${words(quote).length} words, in the same order, in ${clean(v.book.title, 160)} on Wikisource (${v.book.url})${v.book.line ? `, where the line reads "${clean(v.book.line, 240)}"` : ' (found as one phrase by its search; we did not get the page itself)'}. What does not match: nothing in the wording. We do not compare commas and capitals, and another edition or translation can word it differently.`, more);
  if (v.book) return give('authentic', v.book.loose ? 'Likely authentic' : 'Authentic', v.book.loose ? 0.8 : 0.93, [`The words stand in ${v.book.title} on Wikisource`], `Wikisource: ${v.book.url}`, `${v.book.loose ? 'Likely authentic: all parts of the line' : 'Authentic: the words'} stand in ${clean(v.book.title, 160)} on Wikisource (${v.book.url}).`, more);
  const x = v.other;
  // "Edmund Burke once wrote, ..." on the page of a series: the series only repeats the line, so its writer is looked up.
  const told = x && !who ? /(?:^|[.\s(])((?:\p{Lu}[\p{L}.'’-]+\s+){1,3}\p{Lu}[\p{L}'’-]+)\s+(?:once\s+)?(?:wrote|said|told us|put it)\b/u.exec(x.line)?.[1] : null;
  if (told) { const b = await attribution({ text: `"${quote}" ${told}` }, style).catch(() => null); if (b && /^(?:misattributed|disputed|authentic|altered)/.test(String(b.status))) return { ...b, answer: `You gave no name. ${x!.page} gives the line to ${told}, so we looked there. ${b.answer}` }; }
  if (x?.turned && x.kind === 'sourced') return give('altered', 'Likely fabricated', 0.75, ['The source has a "not" where the quote has none, or the other way round'], src(x), `Altered, and the sense is turned round: ${at(x)} has "${clean(x.line, 300)}".`, more);
  const credit = x?.kind === 'sourced' && !x.turned ? credits(x, [...namesIn(about), ...v.named]) : null;
  if (x && credit) return give(x.share >= 0.98 ? 'authentic' : 'authentic_altered', x.share >= 0.98 ? 'Authentic' : 'Likely authentic', x.share >= 0.98 ? 0.88 : 0.7, [`Wikiquote gives the line to ${credit}`], src(x), `${x.share >= 0.98 ? 'Authentic' : 'Likely authentic, but not word for word'}: ${at(x)} holds the line and gives it to ${credit}.${note(x)}${exact(x)}`, more);
  // "Ben Franklin, as quoted in Exercises in English Grammar (1909)": the remark names the person, but the book is from long after.
  const last_ = who?.trim().split(/\s+/).pop() ?? '', late = x?.kind === 'sourced' && last_.length > 3 && x.note.toLowerCase().includes(last_.toLowerCase()) ? /\bas (?:quoted|cited|reported) (?:in|by)\b[^()]{0,160}\((?:[^()]*\s)?(1[5-9]\d\d|20\d\d)\)/i.exec(x.note) : null;
  if (x && who && late) return give('unproven', 'Unverifiable', 0.45, [`Given to ${who} only "as quoted in" a book of ${late[1]}`, `Not on the page of ${who}`], src(x), `Not proved. People give this line to ${who}, but the only source that we found quotes it second hand, in a book of ${late[1]}, and not from a work of ${who}: see ${at(x)}.${note(x)}${v.named.length ? ` The page of ${who} on Wikiquote does not hold the line.` : ''} So do not print it as a sure quote: write "attributed to ${who}".${exact(x)}`, more);
  if (x && who) return x.kind === 'sourced' ? give('other_source', 'Likely fabricated', 0.6, [`Not on the page of ${who}`, `It stands with ${x.page}`], src(x), `The name is probably wrong: ${v.named.length ? `the page of ${who} on Wikiquote does not hold this line` : `we found no page of quotes for ${who}`}, but it stands with ${at(x)}.${note(x)}${exact(x)}`, more)
    : give('disputed', 'Likely fabricated', 0.65, [`Wikiquote holds it as a line in doubt, with ${x.page}`], src(x), `In doubt: the line is not on a page of ${who}, and ${at(x)} lists it as a line in doubt.${note(x)}`, more);
  const by = x && !who && x.kind !== 'misattributed' && x.kind !== 'disputed' && !sayer(x) ? await writer(x.page, x.kind === 'sourced') : null;
  if (x) return x.kind === 'misattributed' || x.kind === 'disputed' ? give(x.kind, 'Likely fabricated', 0.75, [`Wikiquote holds it as a line in doubt, with ${x.page}`], src(x), `A known line in doubt: ${at(x)} lists it as ${x.kind}.${note(x)}`, more) : give('found', 'Likely authentic', 0.8, [`It stands with ${x.page}`], src(x), `${sayer(x) ? `${sayer(x)}, by the source that Wikiquote gives.` : by && / who has the line on the page of quotes$/.test(by) ? `${x.page}, by the page of quotes.` : by ? `${by}, in the work "${x.page}": ${/ wrote it down$/.test(by) ? 'Wikiquote calls it his version of that speech' : `Wikiquote names ${by} as its writer`}.` : (/ \((?:\d{4} )?film\)$/.test(x.page) && x.kind === 'sourced' && /^It stands under the heading ((?:\p{Lu}[\p{L}.'’-]+ ){1,2}\p{Lu}[\p{L}.'’-]+)\.$/u.exec(x.note)?.[1]?.replace(/$/, `, a character in "${x.page.replace(/ \(.*$/, '')}", by the heading on Wikiquote.`)) || 'You gave no name.'} The line stands with ${at(x)}.${note(x)}${exact(x)}`, more);
  return give('not_found', 'Unverifiable', 0.3, [who ? `No page that we read gives this line to ${who}` : 'No page that we read holds this line'], 'Wikiquote and Wikisource', `Unverifiable: ${v.named.length ? `the page of ${who} on Wikiquote does not hold this line` : who ? `we found no page of quotes that gives this line to ${who}` : 'you gave no name to check, and the text holds no quote or citation that we could look up'}${who ? ', and neither does another page of Wikiquote or Wikisource that we found' : ''}. That is no proof that it is false. Ask for the first source: a book with its page, a speech with its day, or a recording.`, more);
}
