import { InputError, UpstreamError, clean, type Answer } from './errors.ts';
import { grabJson, plain } from './get.ts';

type Update = { DOI: string; type: string; source?: string; updated?: { 'date-parts': (number | null)[][] } };
export type Work = { DOI: string; title?: string[]; type: string; author?: { family?: string; name?: string }[]; issued?: { 'date-parts': (number | null)[][] }; 'container-title'?: string[]; 'is-referenced-by-count'?: number; 'updated-by'?: Update[]; 'update-to'?: Update[] };
const FIELDS = 'DOI,title,type,author,issued,container-title,is-referenced-by-count,updated-by,update-to';
const HOST = 'https://api.crossref.org/works';
const FILL = new Set('a an and any about academic abstract are article articles best by can cited did do doc does doi evidence find findings for from get give has have how i in into is it journal key latest list literature locate look me most of on or paper papers peer please published publication publications recent relevant research results review reviewed scholarly search show some studies study such that the there their these this title titles to top was were what when where which who with would you your'.split(' '));
export const words = (s: string) => [...new Set(plain(s).split(' ').filter((w) => w.length > 1 && !FILL.has(w)))];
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

const tidy = (w: Work) => {
  const s = standing(w), first = w.author?.[0];
  return { title: clean((w.title?.[0] ?? '').replace(/<[^>]+>/g, ''), 220), doi: w.DOI, year: w.issued?.['date-parts']?.[0]?.[0] ?? null, first_author: first ? clean(first.family ?? first.name ?? '', 60) || null : null, journal: w['container-title']?.[0] ? clean(w['container-title'][0], 100) : null, type: w.type, cited_by: w['is-referenced-by-count'] ?? null, standing: s.label ?? 'no retraction notice', notice_date: s.since, notice_doi: s.notice };
};
const short = (s: string) => (s.length > 80 ? `${s.slice(0, 79)}…` : s);

export async function papers(q: { query: string }): Promise<Answer> {
  const text = clean(q.query, 500);
  if (!text) throw new InputError('Give "query": a topic, a title or a DOI.');
  const base = { source: 'Crossref, with the notices of Retraction Watch', as_of: new Date().toISOString() };
  const found = /\b10\.\d{4,9}\/[^\s"<>?]+/.exec(text)?.[0]
    // "(10.1/x)." ends with signs of the sentence; "10.1016/S0140-6736(20)31180-6" has its own brackets.
    .replace(/[.,;:'\]]+$/, '');
  if (found) {
    let doi = found;
    while (doi.endsWith(')') && doi.split(')').length > doi.split('(').length) doi = doi.slice(0, -1).replace(/[.,;:]+$/, '');
    const r = await grabJson<{ message: Work }>(`${HOST}/${encodeURIComponent(doi)}`, {}, 20, 4, 2000);
    if (!r) return { ...base, status: 'not_found', paper_titles: [], dois: [], total_matches: 0, papers: [], brief: 'Crossref has no such DOI.', answer: `Crossref has no work with the DOI ${doi}. Another agency (DataCite, for example) may have it, or the DOI is wrong. A citation that nobody can find is a warning.` };
    const p = tidy(r.message);
    const bad = p.standing !== 'no retraction notice';
    return { ...base, status: bad ? 'found_but_flagged' : 'found', paper_titles: [p.title], dois: [p.doi], total_matches: 1, papers: [p], brief: short(bad ? `This paper is ${p.standing}.` : `${p.title}`), answer: `${p.title} (${[p.first_author, p.year, p.journal].filter(Boolean).join(', ')}), DOI ${p.doi}. ${bad ? `Do not rely on it: it is ${p.standing}${p.notice_doi ? ` (notice of ${p.notice_date ?? 'unknown date'}, ${p.notice_doi})` : ''}.` : 'We found no retraction or expression of concern in Crossref. A publisher can be late with one.'}` };
  }
  const want = words(text);
  if (!want.length) throw new InputError('Give a topic with at least one specific word.');
  const p = new URLSearchParams({ 'query.bibliographic': want.join(' '), rows: '25', select: FIELDS });
  const r = await grabJson<{ message: { 'total-results': number; items: Work[] } }>(`${HOST}?${p}`, {}, 25, 4, 2000);
  if (!Array.isArray(r?.message?.items)) throw new UpstreamError('Crossref: no list');
  const seen = new Set<string>();
  const fit = r.message.items.filter((w) => w.title?.[0] && !isNotice(w) && !['component', 'journal', 'peer-review', 'grant'].includes(w.type)).map((w) => {
    const have = new Set(plain(`${w.title![0]} ${w['container-title']?.[0] ?? ''} ${(w.author ?? []).map((a) => a.family ?? '').join(' ')} ${w.issued?.['date-parts']?.[0]?.[0] ?? ''}`).split(' ').map(stem));
    return { w, share: want.filter((x) => have.has(stem(x))).length / want.length };
  }).filter(({ w }) => { const k = w.DOI.toLowerCase(); return seen.has(k) ? false : (seen.add(k), true); });
  // Crossref always gives something. A paper that shares few words with the question is not an answer.
  const good = fit.filter((x) => x.share >= 0.5);
  const top = (good.length ? good : fit).slice(0, 5).map((x) => tidy(x.w));
  const more = { total_matches: good.length, crossref_loose_matches: r.message['total-results'], papers: top, paper_titles: top.map((x) => x.title), dois: top.map((x) => x.doi) };
  if (!top.length) return { ...base, status: 'nothing_found', ...more, brief: 'No paper was found.', answer: `Crossref gave no paper for "${want.join(' ')}". This does not show that there is no research on it.` };
  const flagged = top.filter((x) => x.standing !== 'no retraction notice');
  const line = top.map((x, i) => `${i + 1}. ${x.title} (${[x.first_author, x.year].filter(Boolean).join(', ')}; DOI ${x.doi})${x.standing === 'no retraction notice' ? '' : ` [${x.standing.toUpperCase()}${x.notice_date ? ` ${x.notice_date}` : ''}]`}`).join(' ');
  return {
    ...base, status: !good.length ? 'only_weak_matches' : flagged.length ? 'found_some_flagged' : 'found', ...more, brief: short(!good.length ? 'No close match. Only weak ones.' : flagged.length ? `${flagged.length} of ${top.length} papers found is retracted or in doubt.` : `Found: ${top[0].title}`),
    answer: `${good.length ? `Papers found: ${line}` : `No paper is a close match. The nearest ones share few words with the question: ${line}`} ${flagged.length ? `Do not rely on the ${flagged.length === 1 ? 'one' : flagged.length} marked in capitals.` : 'None of these has a retraction notice in Crossref.'} We matched words in the title, authors and journal. We did not read the papers, so this list does not say what they prove. Crossref gives ${r.message['total-results'].toLocaleString('en-US')} loose matches. ${want.length ? `We looked at the first 25, by relevance and not by date, and ${good.length} ${good.length === 1 ? 'fits' : 'fit'}.` : ''}`,
  };
}
