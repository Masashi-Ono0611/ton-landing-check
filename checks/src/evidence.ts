import { InputError, UpstreamError, clean, type Answer } from './errors.ts';
import { grab, grabJson, list, plain } from './get.ts';
import { core } from './search.ts';

/*
 * "Studies show." Which studies, of which kind, and what do they conclude in their own words?
 * A review of many trials weighs more than one trial, and a retracted paper weighs nothing. We rank by that, and quote the conclusion of the abstract.
 */
type Paper = { id?: string; doi?: string; title?: string; pubYear?: string; citedByCount?: number; abstractText?: string; journalInfo?: { journal?: { title?: string } }; pubTypeList?: { pubType?: string[] }; authorString?: string; source?: string };
export type Study = { title: string; year: number | null; kind: string; rank: number; cited: number | null; doi: string | null; url: string; says: string; where: string; text: string; fit: number };
const KINDS: [RegExp, string, number][] = [[/meta-analysis/i, 'meta-analysis', 5], [/systematic review/i, 'systematic review', 5], [/umbrella review/i, 'umbrella review', 5], [/practice guideline|^guideline/i, 'guideline', 4], [/randomi[sz]ed controlled trial/i, 'randomised trial', 4], [/clinical trial/i, 'clinical trial', 3], [/^review/i, 'review', 3], [/preprint/i, 'preprint, not checked by reviewers', 1], [/observational|cohort/i, 'observational study', 2]];
const strip = (s: string) => s.replace(/<\/?h4>/gi, '\u0001').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&').replace(/<\/?[a-z][a-z0-9]{0,9}(?:\s[^>]*)?\/?>/gi, '').replace(/[ \t\r\n]+/g, ' ').trim();
const cut = (s: string, max: number) => { if (s.length <= max) return s; const all = s.split(/(?<=[.!?])\s+(?=[A-Z])/); let out = ''; for (const x of all) { if (out && out.length + x.length + 1 > max) break; out = out ? `${out} ${x}` : x; } return out.length <= max + 80 ? out : `${out.slice(0, out.lastIndexOf(' ', max - 4))} ...`; };
/** The conclusion of an abstract: under its own heading, or the last sentences that speak of a result. */
export function conclusion(abstract: string, max = 380): string {
  const t = strip(abstract), part = /\u0001\s*(?:[^\u0001]{0,30}\b)?(?:conclusions?|interpretation|implications)[^\u0001]{0,40}\u0001:?\s*([^\u0001]+)/i.exec(t)?.[1] ?? /\b(?:CONCLUSIONS?|Conclusions?|INTERPRETATION)(?:\s*(?:and|&|\/)\s*\w+)?\s*:\s*(.+)$/.exec(t.replace(/\u0001/g, ' '))?.[1];
  if (part && part.trim().length > 30) return cut(part.trim(), max);
  const all = t.replace(/\u0001[^\u0001]*\u0001/g, ' ').replace(/\u0001/g, ' ').split(/(?<=[.!?])\s+(?=[A-Z])/).map((s) => s.trim()).filter((s) => s.length > 3), cue = /\b(?:we (?:conclude|show|find|found|demonstrate|observe)|our (?:results|findings|experiments|study)|these (?:results|findings|data)|this (?:study|review|work) (?:shows|suggests|finds|found|provides)|in conclusion|overall|suggests? that|indicates? that|results show|findings|thus|therefore)\b/i;
  const from = Math.max(0, all.length - 5), hit = all.findIndex((s, i) => i >= from && cue.test(s)), end = hit >= 0 ? all.slice(hit) : all.slice(-2);
  // The last word of an abstract can turn the rest around, so it is never cut off: sentences go from the front.
  while (end.length > 1 && /\b(?:will help|will inform|registration|PROSPERO|funded by|future (?:research|studies|work) (?:should|could|will|is|are)|(?:further|more|additional) (?:research|studies|work) (?:is|are) (?:needed|required|warranted))\b/i.test(end.at(-1)!)) end.pop();
  while (end.length > 1 && end.join(' ').length > max) end.shift(); return cut(end.join(' '), max);
}
const FILL = new Set('study studies research researchers evidence effect effects affect affects cause causes caused impact show shows shown say says does scientific science literature paper papers review reviews meta analysis finding findings conclude conclusion summarize summarise summary cite cited sources key main help helps work works really actually true role influence relationship link linked between among versus vs compared than on into over under more less better worse people person someone long short term improve improves improving increase increases increasing reduce reduces reducing decrease decreases prevent prevents preventing cause causing harm harms harmful effective effectiveness efficacy efficient advance advances development developments progress'.split(' '));
/** The words that a paper must hold. "Remote work" is one thing, and "does it work" is none. */
export const topics = (q: string) => {
  const t = q.replace(/\bcovid[- ]?19\b/gi, 'covid').replace(/\bstate of the art\b/gi, ' '), noun = /\b([a-z]{3,})[- ]work\b(?!\s+(?:for|against|as|in|on|to|better|well)\b|\s*[?.!]|\s*$)/i.exec(t)?.[1]?.toLowerCase(), pair = noun && !FILL.has(noun) && core(noun).length ? `${noun} work` : null;
  const w = [...new Set(core(t))].filter((x) => !pair || (x !== noun && x !== 'work')), strong = w.filter((x) => !FILL.has(x) && !/^(?:19|20)\d\d$/.test(x)); return [...(pair ? [pair] : []), ...(strong.length || pair ? strong : w)].slice(0, 6);
};
const SAME: Record<string, string[]> = { teenage: ['adolescent', 'adolescents', 'teenagers'], teenagers: ['adolescents', 'adolescent'], teens: ['adolescents', 'adolescent', 'teenagers'], youth: ['adolescents', 'young people'], elderly: ['older adults', 'older people'], llms: ['large language models', 'llm', 'language models'], llm: ['large language models', 'llms'], ai: ['artificial intelligence'], kids: ['children'], cancer: ['carcinoma', 'neoplasms'], 'remote work': ['remote working', 'telework', 'teleworking', 'working from home', 'work from home'], covid: ['covid-19', 'sars-cov-2'] };
/** A word, its plural or singular, and other names of the same thing. No open end: "creatin*" also finds "creating". */
const forms = (w: string) => [...new Set([w, ...(/ies$/.test(w) ? [w.replace(/ies$/, 'y')] : /(?:s|x|ch|sh)es$/.test(w) ? [w.replace(/es$/, '')] : /[^s]s$/.test(w) ? [w.slice(0, -1)] : /[^aeiou]y$/.test(w) ? [w.replace(/y$/, 'ies')] : [`${w}s`]), ...(Object.hasOwn(SAME, w) ? SAME[w]! : [])])];
const holds = (k: string[], text: string) => { const t = ` ${plain(text)} `; return k.filter((w) => forms(w).some((f) => t.includes(` ${plain(f)} `))).length; };
const fitOf = (k: string[], title: string, abstract: string) => (holds(k, `${title} ${strip(abstract)}`) * 0.6 + holds(k, title) * 0.4) / k.length;

async function europe(k: string[], reviews: boolean): Promise<{ total: number; got: Study[]; pulled: string[] }> {
  const term = (w: string) => `(${forms(w).map((f) => `TITLE_ABS:"${f}"`).join(' OR ')})`, query = `${k.map(term).join(' AND ')} AND HAS_ABSTRACT:y${reviews ? ' AND (PUB_TYPE:"meta-analysis" OR PUB_TYPE:"systematic review")' : ''}`;
  const r = await grabJson<{ hitCount?: number; resultList?: { result?: Paper[] } }>(`https://www.ebi.ac.uk/europepmc/webservices/rest/search?${new URLSearchParams({ query, format: 'json', resultType: 'core', pageSize: '25' })}`, {}, 9, 1);
  const all = r?.resultList?.result ?? [], bad = (p: Paper) => (p.pubTypeList?.pubType ?? []).some((t) => /retract/i.test(t)) || /^\s*(?:retracted|withdrawn)\b/i.test(p.title ?? '');
  const got = all.filter((p) => p.title && p.abstractText && !bad(p) && !/\bprotocol\b/i.test(p.title)).map((p) => {
    const types = [...(p.pubTypeList?.pubType ?? []), ...(/\bmeta-analys[ie]s\b/i.test(p.title!) ? ['meta-analysis'] : []), ...(/\bsystematic review\b/i.test(p.title!) ? ['systematic review'] : []), ...(p.source === 'PPR' ? ['preprint'] : [])], kind = KINDS.filter(([re]) => types.some((t) => re.test(t))).sort((a, b) => b[2] - a[2])[0];
    return { title: clean(strip(p.title!).replace(/\.$/, ''), 220), year: Number(p.pubYear) || null, kind: kind?.[1] ?? 'single study', rank: kind?.[2] ?? 2, cited: p.citedByCount ?? null, doi: p.doi ?? null, url: p.doi ? `https://doi.org/${p.doi}` : `https://europepmc.org/article/${p.source}/${p.id}`, says: conclusion(p.abstractText!), where: clean(p.journalInfo?.journal?.title ?? 'Europe PMC', 80), text: strip(p.abstractText!), fit: fitOf(k, p.title!, p.abstractText!) } satisfies Study;
  });
  return { total: r?.hitCount ?? 0, got, pulled: all.filter(bad).map((p) => plain(p.title ?? '')) };
}
async function arxiv(k: string[]): Promise<{ total: number; got: Study[]; pulled: string[] }> {
  const res = await grab(`https://export.arxiv.org/api/query?${new URLSearchParams({ search_query: k.slice(0, 5).map((w) => `(${forms(w).map((f) => `abs:"${f}"`).join(' OR ')})`).join(' AND '), max_results: '15', sortBy: 'relevance' })}`, {}, 8, 1), xml = res ? await res.text() : '', one = (e: string, tag: string) => clean(strip(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)</${tag}>`).exec(e)?.[1] ?? ''), 6000);
  const got = xml.split('<entry>').slice(1).flatMap((e) => { const id = /arxiv\.org\/abs\/([^<v]+(?:v(?!\d)[^<v]*)*)/.exec(one(e, 'id'))?.[1], title = one(e, 'title'), text = one(e, 'summary'); return id && title && text && !/\bwithdrawn\b/i.test(`${text.slice(0, 200)} ${one(e, 'arxiv:comment')}`) ? [{ title: clean(title, 220), year: Number(one(e, 'published').slice(0, 4)) || null, kind: 'preprint, not checked by reviewers', rank: 1, cited: null, doi: `10.48550/arXiv.${id}`, url: `https://arxiv.org/abs/${id}`, says: conclusion(text), where: 'arXiv', text, fit: fitOf(k, title, text) } satisfies Study] : []; });
  return { total: Number(one(xml, 'opensearch:totalResults')) || 0, got, pulled: [] };
}
export async function evidence(q: { question: string }, now = Date.now()): Promise<Answer> {
  const question = clean(q.question, 800); if (!question) throw new InputError('Give "question": what you want to know from research.');
  const k = topics(question); if (!k.length) throw new InputError('Give "question": name the subject, for example "Does creatine help memory in older adults?".');
  const as_of = new Date(now).toISOString(); let failed = 0; const none = { total: 0, got: [] as Study[], pulled: [] as string[] }, safe = (p: Promise<typeof none>) => p.catch(() => { failed++; return none; });
  let use = k, [top, any, pre] = await Promise.all([safe(europe(k, true)), safe(europe(k, false)), safe(arxiv(k))]);
  // Too many words find nothing. Then the last ones go, and the answer says so.
  const ok = (s: Study) => holds(use, `${s.title} ${s.text}`) >= use.length - (use.length > 4 ? 1 : 0);
  if (k.length > 2 && ![...top.got, ...any.got, ...pre.got].some(ok)) { use = k.slice(0, Math.max(2, Math.ceil(k.length * 0.65))); [top, any, pre] = await Promise.all([safe(europe(use, true)), safe(europe(use, false)), safe(arxiv(use))]); }
  const age = (s: Study) => (s.year ? Math.max(0, new Date(now).getUTCFullYear() - s.year) : 20), score = (s: Study) => s.fit * 6 + s.rank * 0.7 + Math.min(2.5, Math.log10(1 + (s.cited ?? 0))) - Math.min(1.5, age(s) * 0.08), seen = new Set<string>();
  const all = [...top.got, ...any.got, ...pre.got].filter((s) => ok(s) && s.says.length > 30 && !seen.has(plain(s.title)) && seen.add(plain(s.title))).sort((a, b) => score(b) - score(a)), best = all.slice(0, 4), pulled = new Set([...top.pulled, ...any.pulled]).size;
  const base = { as_of, source: 'Europe PMC; arXiv', subject: use.join(' ') };
  if (!best.length) { if (failed) throw new UpstreamError('The registers of papers do not answer now.'); return { ...base, status: 'none_found', answer_from: null, source_count: 0, sources: [], studies: [], brief: null, answer: `No study with an abstract about ${list(use)} was found in Europe PMC or arXiv. This is no result, neither for nor against: these registers are strong in medicine, biology, physics and computing, and weak in law, history and business. Try the terms that a paper would use.` }; }
  const lead = best[0]!, reviews = best.filter((s) => s.rank === 5).length, left = k.filter((w) => !use.includes(w)), name = (s: Study) => `${s.kind}${s.year ? `, ${s.year}` : ''}${s.cited ? `, cited ${s.cited.toLocaleString('en-US')} times` : ''}`;
  const weight = reviews ? `${reviews} of the ${best.length} sum up many studies, and those weigh most.` : lead.rank >= 4 ? 'No review of many studies is among them.' : 'None of them is a review of many studies or a randomised trial, so take this as a first hint and not as settled.';
  return { ...base, status: 'found', source_count: best.length, total_found: Math.max(any.total, top.total) + pre.total, reviews_found: top.total, retracted_left_out: pulled, sources: best.map((s) => s.url), studies: best.map(({ fit: _, rank: __, text: ___, ...s }) => s), brief: clean(lead.says, 250),
    answer: `The strongest source that we found (${name(lead)}) concludes: "${lead.says}" (${lead.title}, ${lead.where}, ${lead.url})${best.length > 1 ? ` Others: ${best.slice(1).map((s, i) => `${i + 1}. ${name(s)}: "${cut(s.says, 260)}" (${s.title}, ${s.url})`).join(' ')}` : ''} ${weight}${pulled ? ` ${pulled} retracted ${pulled === 1 ? 'paper was' : 'papers were'} left out.` : ''}${left.length ? ` To find papers we left out the words ${list(left)}.` : ''}${failed ? ' One register did not answer.' : ''} We read abstracts only, not the full papers, and we do not judge if they agree: compare the quotes. In all, the registers hold ${(Math.max(any.total, top.total) + pre.total).toLocaleString('en-US')} papers with these words${/\b(?:dose|dosage|should i|can i take|safe (?:for me|to take)|my (?:doctor|symptoms|medication))\b/i.test(question) ? '. For your own health, ask a doctor' : ''}.` };
}
