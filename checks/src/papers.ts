import { InputError, UpstreamError, clean, type Answer } from './errors.ts';
import { grab, grabJson, plain, until } from './get.ts';

type Update = { DOI: string; type: string; source?: string; updated?: { 'date-parts': (number | null)[][] } };
export type Work = { /** the day on which arXiv got the first version */ submitted?: string; DOI: string; title?: string[]; type: string; publisher?: string; author?: { family?: string; given?: string; name?: string }[]; issued?: { 'date-parts': (number | null)[][] }; 'container-title'?: string[]; volume?: string; issue?: string; page?: string; 'is-referenced-by-count'?: number; 'updated-by'?: Update[]; 'update-to'?: Update[] };
const FIELDS = 'DOI,title,type,publisher,author,issued,container-title,volume,issue,page,is-referenced-by-count,updated-by,update-to';
const HOST = 'https://api.crossref.org/works';
const FILL = new Set('a an and any about academic abstract are article articles best by can cited did do doc does doi evidence find findings for from get give has have how i in into is it journal key latest list literature locate look me most of on or paper papers peer please published publication publications recent relevant research results review reviewed scholarly search show some studies study such that the there their these this title titles to top was were what when where which who with would you your'.split(' '));
// "Full title, lead authors, year" says what to print. It is not the topic. One such phrase alone can be the topic ("full name matching"), two are an order.
const PRINT = /\b(?:full|exact|complete) (?:title|name)s?\b|\b(?:lead|first|main|corresponding) authors?\b|\b(?:bibliography|citation|reference) check\b|\bpublication years?\b|\b(?:authors?|years?) and (?=(?:journal|title|doi|year|author)s?\b)/g;
const topic = (s: string) => (s.match(PRINT)?.length ?? 0) > 1 ? s.replace(PRINT, ' ') : s;
/** "Scholarly query: locate a peer-reviewed article (2023+) studying X, including exact DOI, title and journal": X is the topic, and 2023 the first year. */
export function wish(raw: string): { text: string; since: number | null; reviewed: boolean } {
  const reviewed = /\bpeer[- ]reviewed\b/i.test(raw); if (/\b10\.\d{4,9}\//.test(raw)) return { text: raw, since: null, reviewed: false };
  const y = /\(((?:19|20)\d\d)\s?\+\)|\(?\b((?:19|20)\d\d)\s(?:or|and) (?:later|newer|after)\b\)?|\b(?:published|(?<=\b(?:papers|articles|publications|preprints) ))\s?(since|after)\s+((?:19|20)\d\d)\b/i.exec(raw), since = y ? Number(y[1] ?? y[2] ?? y[4]) + (/after/i.test(y[3] ?? '') ? 1 : 0) : null;
  const t = (y ? raw.replace(y[0], ' ') : raw).replace(/^[^:"“]{0,60}\b(?:query|search|request|task)\s*:\s*/i, '').replace(/,?\s*\b(?:including|with|giving|and give|give me|return)\s+(?:(?:the|its|their|an?|exact|full|complete)\s+)*(?:DOIs?|titles?|authors?|links?|citations?|journals?|years?)(?=\s*(?:[,.;)]|and\b|$))[^?]*$/i, '').replace(/^\s*(?:please\s+)?(?:locate|find|identify|look for|search for|get)\s+(?:me\s+)?(?:an?\s+|the\s+|some\s+)?(?:(?:recent|peer-reviewed|scholarly|academic|published)\s+)*(?:articles?|papers?|stud(?:y|ies)|publications?)\s+(?:studying|about|on|that stud(?:y|ies)|covering|investigating|examining)\s+/i, '').replace(/\s+/g, ' ').trim();
  // "recent papers on …" and "from the last 5 years" set a first year too. A quoted title does not.
  const last = /\b(?:in|from|over|of|within)?\s*the (?:last|past)\s+(?:(\d{1,2}|two|three|five|ten)\s+)?years?\b(?!\s+of\b)/i.exec(raw), new_ = /\b(?:recent|latest|newest)\s+(?:[\w-]+\s+){0,2}?(?:papers?|articles?|stud(?:y|ies)|publications?|preprints?|research|work|literature)\b/i.exec(raw), now = new Date().getUTCFullYear();
  const span = last ? Number(last[1]) || ({ two: 2, three: 3, five: 5, ten: 10 } as Record<string, number>)[last[1]?.toLowerCase() ?? ''] || 1 : new_ ? 2 : 0;
  if (since === null && span && !/["“]/.test(raw)) { const u = last ? t.replace(last[0], ' ') : t.replace(/\b(?:recent|latest|newest)\s+/i, ''); return { text: words(u).length ? u : raw, since: now - span, reviewed }; }
  return { text: words(t).length ? t : raw, since, reviewed };
}
export const words = (s: string) => [...new Set(topic(plain(s)).split(' ').filter((w) => w.length > 1 && !FILL.has(w)))];
const stem = (w: string) => w.length > 5 ? w.slice(0, Math.max(5, w.length - 3)) : w;
const day = (d?: (number | null)[][]) => d?.[0]?.filter((x) => x !== null).map((x) => String(x).padStart(2, '0')).join('-') || null;

const GRAVE: Record<string, string> = { retraction: 'retracted', partial_retraction: 'partly retracted', withdrawal: 'withdrawn', removal: 'removed', expression_of_concern: 'under an expression of concern' };
/** What the publisher or Retraction Watch says about this paper now. */
export function standing(w: Work): { label: string | null; since: string | null; notice: string | null } {
  const own = w.DOI.toLowerCase();
  const all = Object.keys(GRAVE).flatMap((k) => (w['updated-by'] ?? []).filter((u) => u.type === k));
  const hit = all.find((u) => u.DOI.toLowerCase() !== own) ?? all[0];
  if (hit) return { label: GRAVE[hit.type], since: day(hit.updated?.['date-parts']), notice: hit.DOI };
  const t = w.title?.[0] ?? '';
  // Some publishers change only the title.
  if (/^\W*(RETRACTED|WITHDRAWN)\b/.test(t) || /^\W*(retracted|withdrawn)( article)?\s*[:\])]/i.test(t)) return { label: /^\W*w/i.test(t) ? 'withdrawn' : 'retracted', since: null, notice: null };
  return { label: null, since: null, notice: null };
}
/** A notice about another paper is not a finding of its own. */
const isNotice = (w: Work) => /^(faculty opinions recommendation|f1000prime recommendation|peer review) of\b/i.test(w.title?.[0] ?? '') || /^\W*(retraction|expression of concern|correction|corrigendum|erratum|withdrawal|notice of retraction|retraction note)\b/i.test(w.title?.[0] ?? '') && (w['update-to']?.length ?? 0) > 0;
/** Pages of a book or a journal that are no paper. */
const isPage = (w: Work) => /^\W*((table of )?contents|(front|back) (matter|cover)|(author|subject) index|editorial board|(guide|guidelines|instructions|information|notice) (for|to) authors( for paper submission.*)?)\W*$/i.test(w.title?.[0] ?? '');

type Paper = ReturnType<typeof tidy>;
const clear = (p: { standing: string }) => ['no retraction notice', 'preprint, not checked'].includes(p.standing);
const tidy = (w: Work) => {
  const s = standing(w), first = w.author?.[0];
  return { submitted: w.submitted && /^\d{4}-\d\d-\d\d$/.test(w.submitted) ? w.submitted : null, title: clean((w.title?.[0] ?? '').replace(/<[^<>]+>/g, '').replace(/&amp;/g, '&'), 220), doi: w.DOI, year: w.issued?.['date-parts']?.[0]?.[0] ?? null, first_author: first ? clean(first.family ?? first.name ?? '', 60) || null : null, /* all of them when few: one surname alone hides the others */ authors: (w.author ?? []).slice(0, 5).map((a) => clean([a.given, a.family].filter(Boolean).join(' ') || a.name || '', 60)).filter(Boolean), author_count: w.author?.length ?? 0, journal: w['container-title']?.[0] ? clean(w['container-title'][0], 100) : null, volume: w.volume ?? null, issue: w.issue ?? null, pages: w.page ?? null, publisher: w.publisher ? clean(w.publisher, 100) : null, type: w.type, cited_by: w['is-referenced-by-count'] ?? null, standing: s.label ?? (/^10\.48550\//i.test(w.DOI) ? 'preprint, not checked' : 'no retraction notice'), notice_date: s.since, notice_doi: s.notice };
};
type Preprint = { id: string; attributes: { titles?: { title: string }[]; creators?: { familyName?: string; givenName?: string; name?: string }[]; publicationYear?: number; dates?: { date?: string; dateType?: string }[]; types?: { resourceTypeGeneral?: string } } };
const part = (x: string, tag: string) => (new RegExp(`<${tag}(?: [^>]*)?>([\\s\\S]*?)</${tag}>`).exec(x)?.[1] ?? '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
/** The entries of the own search of arXiv (metadata is CC0), in the form of the other lists. */
export const atom = (xml: string): Work[] => xml.split('<entry>').slice(1).flatMap((e) => {
  const id = /arxiv\.org\/abs\/([a-z.-]+\/\d{7}|\d{4}\.\d{4,5})(?:v\d+)?$/.exec(part(e, 'id'))?.[1], title = part(e, 'title'), year = Number(part(e, 'published').slice(0, 4));
  return id && title && year ? [{ DOI: `10.48550/arxiv.${id}`, type: 'preprint', title: [title], author: [...e.matchAll(/<author>[\s\S]*?<\/author>/g)].map((a) => { const n = part(a[0], 'name').split(' '); return { family: n.at(-1), given: n.slice(0, -1).join(' ') }; }), issued: { 'date-parts': [[year]] }, submitted: part(e, 'published').slice(0, 10), 'container-title': ['arXiv'] } as Work] : [];
});
/** DataCite can need 20 seconds. arXiv itself answers in one, so whichever is first with a paper is used. */
async function arxiv(want: string[], text: string): Promise<Work[]> {
  const some = (w: Work[]) => { if (!w.length) throw new UpstreamError('no paper'); return w; };
  const names = [...text.matchAll(/["“]([^"”]{4,})["”]|(?<![\p{L}\p{N}])['‘]([^'’]{8,}?)['’](?![\p{L}\p{N}])/gu)].slice(0, 4).map((m) => `ti:"${plain(m[1] ?? m[2]!)}"`);
  const search = names.length ? names.join(' OR ') : want.slice(0, 6).map((w) => `ti:${w}`).join(' AND ');
  const own = grab(`https://export.arxiv.org/api/query?${new URLSearchParams({ search_query: search, max_results: '15' })}`, {}, 8, 1).then(async (r) => some(atom(r?.ok ? await r.text() : '')));
  const other = datacite(want, text);
  return Promise.any([own, other.then(some)]).catch(() => other);
}
/** arXiv gives its DOIs through DataCite (CC0), and Crossref does not have them. */
async function datacite(want: string[], text: string): Promise<Work[]> {
  // The title can stand inside a longer question ("attention is all you need transformer"): also ask for runs of nearly all words.
  const t = plain(text).split(' '), runs: string[] = [];
  for (let n = t.length - 1; n >= Math.max(4, t.length - 2); n--) for (let i = 0; i + n <= t.length; i++) runs.push(`titles.title:"${t.slice(i, i + n).join(' ')}"`);
  const quoted = [...text.matchAll(/["“]([^"”]{4,})["”]|(?<![\p{L}\p{N}])['‘]([^'’]{8,}?)['’](?![\p{L}\p{N}])/gu)].map((m) => `titles.title:"${plain(m[1] ?? m[2]!)}"`);
  const p = new URLSearchParams({ query: [`(${want.map((w) => `titles.title:${w}`).join(' AND ')})`, ...quoted, ...(t.length <= 14 ? runs : [])].join(' OR '), 'client-id': 'arxiv.content', 'page[size]': '25', sort: 'relevance' });
  const r = await grabJson<{ data: Preprint[] }>(`https://api.datacite.org/dois?${p}`, {}, 30);
  if (!Array.isArray(r?.data)) throw new UpstreamError('DataCite: no list');
  return r.data.map(preprint);
}
const isPreprint = (w: Work) => /^10\.48550\//i.test(w.DOI);
const preprint = ({ id, attributes: a }: Preprint): Work => ({ DOI: id, type: a.types?.resourceTypeGeneral ? a.types.resourceTypeGeneral.toLowerCase() : 'preprint', title: a.titles?.slice(0, 1).map((t) => t.title), author: a.creators?.map((c) => ({ family: c.familyName ?? c.name, given: c.givenName })), issued: { 'date-parts': [[a.publicationYear ?? null]] }, submitted: (a.dates ?? []).filter((d) => d.dateType === 'Submitted' && d.date).map((d) => d.date!.slice(0, 10)).sort()[0], 'container-title': [/^10\.48550\//i.test(id) ? 'arXiv' : ''].filter(Boolean) });
const short = (s: string) => (s.length > 80 ? `${s.slice(0, 79)}…` : s);

/** Crossref can take 20 seconds for one question, and we ask it twice. The first search may use most of the time. */
const FIRST = 16_000, ALL = 21_000;

/** Papers that people name by the thing they introduced. The words of such a name are not in the title, so a search cannot find them. */
const KNOWN: [RegExp, string][] = [
  [/alpha ?fold ?-?2/i, '10.1038/s41586-021-03819-2'], [/alpha ?fold ?-?3/i, '10.1038/s41586-024-07487-w'], [/\bBERT\b/, '10.48550/arXiv.1810.04805'], [/\bGPT-?3\b/i, '10.48550/arXiv.2005.14165'], [/\btransformers?\b/i, '10.48550/arXiv.1706.03762'],
  [/\bResNets?\b/i, '10.48550/arXiv.1512.03385'], [/\bAdam optimi[sz]er\b/i, '10.48550/arXiv.1412.6980'], [/\bGANs?\b|[Gg]enerative [Aa]dversarial [Nn]et(?:work)?s?\b/, '10.48550/arXiv.1406.2661'], [/\bword2vec\b/i, '10.48550/arXiv.1301.3781'], [/\bLoRA\b/, '10.48550/arXiv.2106.09685'],
  [/chain[- ]of[- ]thought/i, '10.48550/arXiv.2201.11903'], [/\b(?:ViT|vision transformers?)\b/i, '10.48550/arXiv.2010.11929'], [/\bAlexNet\b/i, '10.1145/3065386'], [/\bMapReduce\b/i, '10.1145/1327452.1327492'], [/\bdouble helix\b/i, '10.1038/171737a0'],
];
/** The number of arXiv, or the one well-known paper that "the X paper" or "the paper that introduced X" means. */
export function byNickname(text: string): string | null {
  const n = [...text.matchAll(/\barxiv(?:\.org\/(?:abs|pdf)\/|\s*(?:id|number|no\.?)?\s*[: ]\s*)(\d{4}\.\d{4,5})(?:v\d+)?\b/gi)]; if (n.length === 1 && !/\b10\.\d{4,9}\//.test(text)) return `10.48550/arXiv.${n[0]![1]}`;
  if (!/\b(?:the|original|first)\s+(?:[\w-]+\s+){0,3}(?:paper|preprint)\b|\bpaper\s+(?:(?:that|which)\s+)?(?:first\s+)?(?:introduced|proposed|presented|described)\b/i.test(text) || /\bpapers\b|\b(?:about|since|after|review|survey|criti\w*|against|other|newer|latest|recent)\b|\b(?:paper|preprint)\s+(?:on|for|in|using|with|applied)\b/i.test(text)) return null;
  const hit = KNOWN.filter(([r]) => r.test(text)); return hit.length === 1 ? hit[0]![1] : /vision transformers?/i.test(text) && hit.length === 2 ? '10.48550/arXiv.2010.11929' : null;
}
/** The title in plain words. Crossref keeps the markup of the publisher: "points in <i>n</i> -person games". */
const nameOf = (w: Work): string => plain((w.title?.[0] ?? '').replace(/<[^>]{1,40}>/g, ' ').replace(/^\W*(?:RETRACTED|WITHDRAWN)(?:\s+ARTICLE)?\s*[:\])]\s*/i, ''));
export async function papers(q: { query: string }, first_ms = FIRST, all_ms = ALL): Promise<Answer> {
  const start = Date.now(), end = start + all_ms;
  const raw = clean(q.query, 500), { text, since, reviewed } = wish(raw);
  if (!text) throw new InputError('Give "query": a topic, a title or a DOI.');
  const base = { source: 'Crossref with the notices of Retraction Watch, and arXiv, from its own search or through DataCite', as_of: new Date().toISOString() };
  const found = (byNickname(raw) ?? /\b10\.\d{4,9}\/[^\s"<>?]+/.exec(text)?.[0])
    // "(10.1/x)." ends with signs of the sentence; "10.1016/S0140-6736(20)31180-6" has its own brackets.
    ?.replace(/[.,;:'\]]+$/, '');
  if (found) {
    let doi = found;
    while (doi.endsWith(')') && doi.split(')').length > doi.split('(').length) doi = doi.slice(0, -1).replace(/[.,;:]+$/, '');
    const r = await until(end, 'Crossref', grabJson<{ message: Work }>(`${HOST}/${encodeURIComponent(doi)}`, {}, 20, 4, 2000));
    const other = r ? null : await until(end, 'DataCite', grabJson<{ data: Preprint }>(`https://api.datacite.org/dois/${encodeURIComponent(doi)}`, {}, 30));
    if (other && !other.data?.attributes) throw new UpstreamError('DataCite: no record');
    if (!r && !other) return { ...base, source: 'Crossref and DataCite', status: 'not_found', paper_titles: [], dois: [], total_matches: 0, papers: [], brief: 'Crossref and DataCite have no such DOI.', answer: `Neither Crossref nor DataCite has a work with the DOI ${doi}. The DOI can be wrong, or another agency has it. A citation that nobody can find is a warning.` };
    if (!r) {
      const own = tidy(preprint(other!.data)), bad = /retracted|withdrawn/.test(own.standing), p = { ...own, standing: bad ? own.standing : 'not checked' };
      const paper = /preprint|article|paper|text|dissertation|book|report|chapter/.test(own.type);
      return { ...base, source: 'DataCite', status: bad ? 'found_but_flagged' : paper ? 'found' : 'found_but_not_a_paper', paper_titles: [p.title], dois: [p.doi], total_matches: 1, papers: [p], brief: short(p.title), answer: `${p.title} (${[p.first_author, p.year, p.journal].filter(Boolean).join(', ')}), DOI ${p.doi}. ${bad ? `Do not rely on it: its own title says that it is ${p.standing}. ` : ''}${paper ? '' : `DataCite lists it as "${clean(own.type, 40)}", not as a paper. `}This record is in DataCite, which holds no retraction notices, so we could not check for one.` };
    }
    const p = tidy(r.message);
    const bad = p.standing !== 'no retraction notice';
    return { ...base, status: bad ? 'found_but_flagged' : 'found', paper_titles: [p.title], dois: [p.doi], total_matches: 1, papers: [p], brief: short(bad ? `This paper is ${p.standing}.` : `${p.title}`), answer: `${p.title} (${[p.first_author, p.year, p.journal].filter(Boolean).join(', ')}), DOI ${p.doi}. ${bad ? `Do not rely on it: it is ${p.standing}${p.notice_doi ? ` (notice of ${p.notice_date ?? 'unknown date'}, ${p.notice_doi})` : ''}.` : 'We found no retraction or expression of concern in Crossref. A publisher can be late with one.'}` };
  }
  const want = words(text);
  if (!want.length) throw new InputError('Give a topic with at least one specific word.');
  const p = new URLSearchParams({ 'query.bibliographic': want.join(' '), rows: '25', select: FIELDS, ...(since ? { filter: `from-pub-date:${since}` } : {}) });
  type Page = { message: { 'total-results': number; items: Work[] } };
  // "Who wrote the paper X, and when?": only X is a title. The words around it lead the search to other papers.
  const title = /["“]([^"”]{4,})["”]|(?<![\p{L}\p{N}])['‘]([^'’]{8,}?)['’](?![\p{L}\p{N}])/u.exec(text)?.slice(1).find(Boolean) ?? /^\s*(?:who (?:wrote|authored|published)|when was)\s+(?:the\s+)?(?:(?:famous|original|classic)\s+)?(?:(?:paper|article|study)\s+)?(.{8,}?)(?:,?\s+(?:and|published|written)\b\s*(?:when|where|in (?:which|what) year|published)?[^?]{0,20})?\s*\??$/i.exec(raw)?.[1] ?? text;
  const byTitle = new URLSearchParams({ 'query.title': title, rows: '10', select: FIELDS });
  // arXiv takes up to 20 seconds, so it starts now. Crossref wants one question at a time.
  const waiting = until(end, 'DataCite', arxiv(want, title === text ? text : `"${title}"`)).catch(() => null);
  let lost: unknown = null;
  const r = await until(Math.min(start + first_ms, end), 'Crossref', grabJson<Page>(`${HOST}?${p}`, {}, 25, 4, 2000)).catch((e) => { lost = e; return null; });
  const titled = lost ? null : await until(end, 'Crossref', grabJson<Page>(`${HOST}?${byTitle}`, {}, 25, 3, 2000)).catch(() => null);
  const main = Array.isArray(r?.message?.items) ? r.message.items : null;
  const seen = new Set<string>();
  // The question can hold the whole title of one paper. That paper comes first.
  const asked = ` ${plain(text)} `, quoted = [...text.matchAll(/["“]([^"”]{4,})["”]|(?<![\p{L}\p{N}])['‘]([^'’]{8,}?)['’](?![\p{L}\p{N}])/gu)]
    .map((m) => plain(m[1] ?? m[2]!)); if (!quoted.length && title !== text) quoted.push(plain(title));
  const full = (w: Work) => { const t = nameOf(w); return !!t && (` ${t} ` === asked || quoted.includes(t)); };
  const named = (w: Work) => { const t = nameOf(w); return full(w) || (t.split(' ').length >= 3 && asked.includes(` ${t} `)); };
  // "The 1953 paper by Watson and Crick": the year and the authors choose among works with one title. A later reprint or a review is not that paper.
  const bare = text.replace(/["“][^"”]{4,}["”]|(?<![\p{L}\p{N}])['‘][^'’]{8,}?['’](?![\p{L}\p{N}])/gu, ' '); let year = Number(/\b(?:the|in|from|of|published|dated|their|his|her)\s+(1[5-9]\d\d|20\d\d)\b(?!-)|\((1[5-9]\d\d|20\d\d)\)/.exec(bare)?.slice(1).find(Boolean) ?? 0) || null;
  // "Alan Turing's 1950 article".
  const his = /(\p{Lu}[\p{L}-]+)['’]s\s+(1[5-9]\d\d|20\d\d)\b/u.exec(bare); if (his) year ??= Number(his[2]);
  const by = [...(/\b(?:by|authored by|written by|authors?:?)\s+((?:\p{Lu}(?:\.|[\p{L}'’-]+)(?:\s+\p{Lu}(?:\.|[\p{L}'’-]+|(?![\p{L}]))){0,2}(?:,\s*|\s+(?:and|&)\s+|,\s+(?:and|&)\s+)?){1,6})/u.exec(bare)?.[1] ?? '').matchAll(/(\p{Lu}[\p{L}'’-]+)(?=\s*(?:,|and\b|&|$))/gu)].map((m) => plain(m[1]!)).filter((n) => n.length > 1);
  if (!by.length && his) by.push(plain(his[1]!));
  // "Garrett Hardin's article 'The Tragedy of the Commons'".
  const owner = !by.length ? /(\p{Lu}[\p{L}-]+)['’]s\s+(?:\w+\s+){0,2}(?:article|paper|essay|study)\b/u.exec(bare)?.[1] : undefined; if (owner && !/^(?:Today|Nature|Science|Cell|Lancet|University)$/.test(owner)) by.push(plain(owner));
  // "Has the Wakefield 1998 paper been retracted?": the name and the year stand side by side.
  const cite = !by.length && /\b(?:retract\w*|withdrawn?|pulled)\b/i.test(raw) ? /(\p{Lu}[\p{L}'’-]{2,})(?:\s+et al\.?)?,?\s+\(?((?:19|20)\d\d)\)?/u.exec(bare) : null; if (cite && !/^(?:In|The|Since|From|January|February|March|April|May|June|July|August|September|October|November|December|Lancet|Nature|Science|Cell)$/.test(cite[1]!)) { by.push(plain(cite[1]!)); year ??= Number(cite[2]); }
  const wrote = (w: Work) => by.length > 0 && by.every((n) => (w.author ?? []).some((a) => plain(a.family ?? a.name ?? '').split(' ').includes(n)));
  const steer = (w: Work) => (year && w.issued?.['date-parts']?.[0]?.[0] === year ? 2 : 0) + (wrote(w) ? 1 : 0), aim = (year ? 2 : 0) + (by.length ? 1 : 0);
  const narrow = aim && !lost ? await until(end, 'Crossref', grabJson<Page>(`${HOST}?${new URLSearchParams({ 'query.bibliographic': (quoted[0] ?? want.join(' ')), ...(by.length ? { 'query.author': by.join(' ') } : {}), ...(year ? { filter: `from-pub-date:${year},until-pub-date:${year}` } : {}), rows: '10', select: FIELDS })}`, {}, 25, 3, 2000)).catch(() => null) : null;
  // A withdrawn paper often has a title without the words that people know it by: "Wakefield 1998, MMR and autism".
  const pulled = year && by.length && /\b(?:retract\w*|withdrawn?|pulled|discredited)\b/i.test(raw) && !lost ? (await until(end, 'Crossref', grabJson<Page>(`${HOST}?${new URLSearchParams({ 'query.author': by.join(' '), 'query.title': 'RETRACTED', filter: `from-pub-date:${year},until-pub-date:${year}`, rows: '5', select: FIELDS })}`, {}, 25, 3, 2000)).catch(() => null))?.message?.items?.filter((w) => wrote(w) && !isNotice(w) && /^\W*(?:RETRACTED|WITHDRAWN)\b/i.test(w.title?.[0] ?? '')).map(tidy).filter((x) => !cite || !!x.journal && ` ${plain(raw)} `.includes(` ${plain(x.journal).replace(/^the /, '')} `)) ?? [] : [];
  const classic = by.length && quoted.length && !year && !lost ? (await until(end, 'Crossref', grabJson<Page>(`${HOST}?${new URLSearchParams({ 'query.title': quoted[0]!, 'query.author': by.join(' '), sort: 'is-referenced-by-count', order: 'desc', rows: '5', select: FIELDS })}`, {}, 25, 3, 2000)).catch(() => null))?.message?.items ?? [] : [];
  const aimed = [...classic, ...(narrow?.message?.items ?? [])].filter((w) => steer(w) === aim && (!quoted.length || quoted.some((t) => ` ${nameOf(w)} `.includes(` ${t} `) || ` ${t} `.includes(` ${nameOf(w)} `))));
  const near = [...aimed, ...(main ?? []), ...(titled?.message?.items ?? []).filter(named)];
  const arx = /\barxiv|\bpreprint/i.test(raw), known = near.filter((w) => full(w) && (w['is-referenced-by-count'] ?? 0) >= 1000), sure = !arx && known.length > 0 && quoted.every((t) => known.some((w) => nameOf(w) === t));
  const pre = sure ? [] : await waiting;
  if (!main && !pre?.length) throw lost ?? new UpstreamError('Crossref: no list');
  const all = [...near, ...(pre ?? [])];
  const yearOf = (w: Work) => w.issued?.['date-parts']?.[0]?.[0] ?? 9999, first = Math.min(...all.filter(named).map(yearOf));
  // Others copy a famous title. The much cited work comes first, then the preprint, then the rest.
  const rank = (w: Work) => (arx && isPreprint(w) ? 3 : (w['is-referenced-by-count'] ?? 0) >= 50 && yearOf(w) <= first + 2 ? 2 : isPreprint(w) ? 1 : 0);
  const fit = [...all.filter(named).sort((a, b) => Number(full(b)) - Number(full(a)) || rank(b) - rank(a) || (b['is-referenced-by-count'] ?? 0) - (a['is-referenced-by-count'] ?? 0)), ...all.filter((w) => !named(w))].filter((w) => w.title?.[0] && !isNotice(w) && !isPage(w) && !['component', 'journal', 'peer-review', 'grant'].includes(w.type) && !(reviewed && isPreprint(w)) && (!since || yearOf(w) !== 9999 && yearOf(w) >= since)).map((w) => {
    const have = new Set(plain(`${w.title![0]!.replace(/<[^>]{1,40}>/g, ' ')} ${w['container-title']?.[0] ?? ''} ${(w.author ?? []).map((a) => a.family ?? '').join(' ')} ${w.issued?.['date-parts']?.[0]?.[0] ?? ''}`).split(' ').map(stem));
    // The year alone says nothing about the subject.
    const hits = want.filter((x) => have.has(stem(x))); return { w, share: want.length > 1 && hits.every((x) => /^(?:1[5-9]|20)\d\d$/.test(x)) ? 0 : hits.length / want.length };
  }).filter(({ w }) => { const k = w.DOI.toLowerCase(); return seen.has(k) ? false : (seen.add(k), true); }).map((x, i) => ({ ...x, i })).sort((a, b) => (aim ? steer(b.w) - steer(a.w) : 0) || a.i - b.i);
  // Crossref always gives something. A paper that shares few words with the question is not an answer.
  const good = fit.filter((x) => x.share >= 0.5 || named(x.w) || aimed.includes(x.w) && (quoted.length > 0 || by.length > 0 || x.share >= 0.34));
  const off = aim > 0 && good.length > 0 && !good.some((x) => steer(x.w) === aim);
  // Copies carry the title and the author of a famous paper under another DOI. One line for each paper is enough, but a flagged one always shows.
  const lines: Paper[] = [], copies: { of: Paper; doi: string }[] = [], seenKeys = new Map<string, Paper>();
  for (const { w } of good.length ? good : fit) {
    const one = tidy(w), by = w.author?.[0], own = by?.family && by.given ? `${nameOf(w)}|${plain(by.family)}|${plain(by.given).split(' ')[0]}` : null;
    const first = own ? seenKeys.get(own) : undefined;
    if (first && clear(one)) { copies.push({ of: first, doi: one.doi }); continue; }
    if (own && !first) seenKeys.set(own, one);
    lines.push(one);
  }
  // A retracted paper further down the list takes the last line: nobody would see it otherwise.
  const late = lines.slice(5).filter((x) => !clear(x));
  const top = late.length ? [...lines.slice(0, 4), late[0]!] : lines.slice(0, 5), twins = copies.filter((c) => top.includes(c.of));
  const more = { total_matches: good.length, crossref_loose_matches: main ? r!.message['total-results'] : null, papers: top, paper_titles: top.map((x) => x.title), dois: top.map((x) => x.doi) };
  if (year && year > new Date().getUTCFullYear() && !good.length) return { ...base, status: 'nothing_found', ...more, papers: [], paper_titles: [], dois: [], brief: `The year ${year} has not come yet.`, answer: `No paper: the year ${year} has not come yet, so nothing is published in it yet. A register that shows this year for a work has a wrong or a planned date. Ask without the year to get the newest papers.` };
  if (!top.length && !pre) return { ...base, status: 'search_incomplete', ...more, brief: 'No paper was found, but one source did not answer.', answer: `Crossref gave no paper for "${want.join(' ')}", and the preprints of arXiv could not be read. Try again later.` };
  if (!top.length && !titled) return { ...base, status: 'search_incomplete', ...more, brief: 'No paper was found, but one search did not finish.', answer: `Crossref gave no paper for "${want.join(' ')}", and its search by title alone did not finish. Try again later.` };
  if (!top.length) return { ...base, status: 'nothing_found', ...more, brief: 'No paper was found.', answer: `Crossref gave no paper for "${want.join(' ')}". This does not show that there is no research on it.` };
  const flagged = top.filter((x) => !clear(x)), drafts = top.filter((x) => x.standing === 'preprint, not checked').length;
  const line = top.map((x, i) => `${i + 1}. ${x.title} (${[x.author_count > 1 && x.author_count <= 5 && x.authors.length === x.author_count ? x.authors.join(', ') : x.author_count > 5 ? `${x.first_author} and ${x.author_count - 1} more` : x.first_author, x.year].filter(Boolean).join(', ')}${i === 0 && x.journal ? `; ${[x.journal, x.volume && `volume ${x.volume}`, x.issue && `issue ${x.issue}`, x.pages && (/\D/.test(x.pages) ? `pages ${x.pages}` : `from page ${x.pages}`)].filter(Boolean).join(', ')}` : ''}${i === 0 && x.publisher && /\bpublish(?:er|ed by|ing house)\b/i.test(raw) ? `; publisher ${x.publisher}` : ''}${i === 0 && x.submitted && /\bsubmi(?:t|ss)/i.test(raw) ? `; first version submitted to arXiv on ${x.submitted}` : ''}; DOI ${x.doi})${x.standing === 'no retraction notice' ? '' : x.standing === 'preprint, not checked' ? ' [arXiv preprint]' : ` [${x.standing.toUpperCase()}${x.notice_date ? ` ${x.notice_date}` : ''}]`}`).join(' ');
  return {
    ...base, status: !good.length ? 'only_weak_matches' : flagged.length || pulled.length ? 'found_some_flagged' : 'found', ...more, brief: short(!good.length ? arx && !pre ? 'arXiv could not be read, so we cannot say.' : 'No close match. Only weak ones.' : flagged.length ? `${flagged.length} of ${top.length} papers shown is retracted or in doubt.` : `Found: ${top[0].title}`),
    ...(pulled.length ? { retracted_by_same_author: pulled.map((x) => x.doi) } : {}),
    answer: `${pulled.length ? `Yes, a paper of ${by.map((n) => n[0]!.toUpperCase() + n.slice(1)).join(' and ')} of ${year} is retracted: ${pulled.slice(0, 2).map((x) => `${x.title} (DOI ${x.doi}${x.notice_date ? `, notice of ${x.notice_date}` : ''})`).join('; ')}. Its title can lack the words of your question, so check that you mean this one. Do not rely on it. Other works: ` : ''}${off ? `No record here has ${[year ? `the year ${year}` : '', by.length ? `the author${by.length > 1 ? 's' : ''} that you name` : ''].filter(Boolean).join(' and ')}, so these are other works with such a title, not the one you ask for. ` : ''}${good.length ? `Papers found: ${line}` : arx && !pre ? `We cannot say: you ask for a preprint, and arXiv did not answer in time. Ask again in some minutes. Crossref, which holds few preprints, has only works that share few words with the question: ${line}` : `No paper is a close match. The nearest ones share few words with the question: ${line}`} ${flagged.length ? `Do not rely on the ${flagged.length === 1 ? 'one' : flagged.length} marked in capitals.${late.length > 1 ? ` ${late.length - 1} more further down the list ${late.length === 2 ? 'is' : 'are'} flagged too.` : ''}` : main ? 'None of these has a retraction notice in Crossref.' : ''}${drafts ? ' A preprint is not peer reviewed, and Crossref holds no notices about it.' : ''}${pre ? '' : ' The preprints of arXiv could not be read.'}${main ? (titled ? '' : ' A second search, by title alone, did not finish.') : ' Crossref did not answer, so this list has only preprints of arXiv.'}${twins.length ? ` ${twins.length} more record${twins.length === 1 ? ' has' : 's have'} the same title and first author under another DOI (${twins.length > 3 ? 'for example ' : ''}${twins.slice(0, 3).map((c) => c.doi).join(', ')}): check which one you cite.` : ''} We matched words in the title, authors and journal. We did not read the papers, so this list does not say what they prove. ${main ? `Crossref gives ${r!.message['total-results'].toLocaleString('en-US')} loose matches. ` : ''}We looked at ${fit.length} work${fit.length === 1 ? '' : 's'}, by relevance and not by date, and ${good.length} ${good.length === 1 ? 'fits' : 'fit'}.`,
  };
}
