import { clean, type Answer } from './errors.ts';
import { list } from './get.ts';
import { evidence } from './evidence.ts';
import { pool } from './pool.ts';
import { FENCE, input, quota, rows, str, type Ask } from './reader.ts';
import { answer as fromPages, sentences, strangers } from './wiki.ts';
import { cited, end, many, MODEL, now } from './words.ts';

/*
 * One study is a hint. Do several of them agree, and if not, why? The model puts each study on a side, but only with words that really stand in its conclusion.
 * Code counts the sides and gives the verdict, so a smooth text cannot hide a study that disagrees.
 */
type Item = { name: string; text: string; url: string | null; kind: string };
type Find = (question: string) => Promise<Answer>;
type Row = { title: string; year: number | null; kind: string; url: string; says: string };
const SIDES = ['for', 'against', 'mixed', 'open'];

export const synthesis = (q: { question: string }, ask: Ask, find: Find = (question) => evidence({ question }), pages: Find = (question) => fromPages({ question }, ask)): Promise<Answer> => quota(async () => {
  const text = input(q.question, 'question'), sum = pool(text); if (sum) return sum;
  const p = await ask(`You prepare a synthesis of research. ${FENCE} Form: {"given":[{"name":"","words":""}],"searches":[""],"claim":""}.
"given": only if the request itself brings findings of studies or sources, such as "Study A found ...": one entry for each, "words" copied exactly from the request. Else []. "searches": one or two short searches for a register of papers, each with two to four content words that a paper would use in its title, without words such as "study", "evidence" or "effect". The first is the most exact one, the second a wider one or another name of the same thing. "claim": the statement to test, in one neutral sentence that studies can speak for or against. If the request is an open question, use the most likely answer as the statement.`, text, 'searches', 'strong');
  const claim = clean(str(p.claim), 240), searches = (p.searches as unknown[]).filter((x): x is string => typeof x === 'string' && x.trim().length > 2).slice(0, 2);
  let items: Item[] = rows(p.given).flatMap((g) => { const w = cited(text, str(g.words)); return w && w.split(/\s+/).length >= 4 ? [{ name: clean(str(g.name), 60) || 'a source', text: w, url: null, kind: 'given in the request' }] : []; }).slice(0, 8);
  const own = items.length >= 2, single = items; let failed = 0;
  if (!own) {
    const got = await Promise.all(searches.map((s) => find(s).catch(() => { failed++; return null; }))), seen = new Set<string>();
    items = got.flatMap((a) => (a && Array.isArray(a.studies) ? a.studies as Row[] : [])).filter((s) => !seen.has(s.url) && seen.add(s.url)).slice(0, 7).map((s) => ({ name: s.title, text: s.says, url: s.url, kind: `${s.kind}${s.year ? `, ${s.year}` : ''}` }));
    // One finding of the request stands beside those of the registers, and is not lost.
    if (items.length) items = [...single, ...items];
  }
  const base = { claim: claim || null, as_of: now() }, source = own ? `${MODEL}, from the findings in the request` : `Europe PMC; arXiv; sorted by a ${MODEL[0]!.toLowerCase()}${MODEL.slice(1)}`;
  const elsewhere = async (): Promise<Answer> => { const a = await pages(text), given = a.status === 'answered' && (text.match(/\d+(?:\.\d+)?/g) ?? []).length >= 4; return { ...a, studies: [], agreement: 'no_studies', source_count: Array.isArray(a.sources) ? a.sources.length : 0, answer: `${a.answer}${given ? ' We used no published study for it.' : ` This is no synthesis of studies: ${failed ? 'the registers of papers did not answer' : 'we found no study on it in Europe PMC or arXiv'}.`}` }; };
  if (!items.length) return elsewhere();
  // The sentences have numbers, and the model names a number. So the words that we show are always the words of the source.
  const lines = items.map((s) => sentences(s.text).filter((x) => x.trim())), shown = items.map((s, i) => `[${i + 1}] ${s.name} (${s.kind}): ${lines[i]!.map((x, k) => `(s${k + 1}) ${x}`).join(' ')}`).join('\n');
  const r = await ask(`You compare studies. ${FENCE} Form: {"studies":[{"n":1,"side":"","sentence":1}],"synthesis":"","differ":"","gap":"","brief":""}.
The text has a request, a statement and numbered findings. "studies": one entry for each finding. "side": "for" if it supports the statement, "against" if it speaks against it or found no effect, "mixed" if it holds only for some cases, "open" if it says that the evidence is not enough, "off" if it is about something else. "sentence": the number of the one sentence of that finding, marked (s1), (s2), that shows this side best; 0 for "off". "synthesis": what the findings say together, as an answer to the request, in two to four sentences and at most 90 words. Say for whom and under which conditions. Use only these findings, copy their numbers exactly, and refer to them only as [1] or [2], never as "Study 1". A review of many studies weighs more than one study. "differ": why the findings differ (people, dose, method, time), at most 30 words, or "" if they agree. "gap": what these findings leave open, at most 25 words. "brief": the result in one sentence of at most 25 words.`, `Request: ${text.slice(0, 3000)}\nStatement: ${claim}\n${shown}`, 'studies', 'strong');
  const taken = new Set<number>(), aside = new Set<number>();
  const sorted = rows(r.studies).flatMap((s) => {
    const n = Number(s.n), item = items[n - 1], side = str(s.side).toLowerCase(); if (!item || taken.has(n)) return []; if (side === 'off') { aside.add(n); return []; }
    const words = SIDES.includes(side) ? lines[n - 1]![Number(s.sentence) - 1] ?? null : null; if (!words) return []; taken.add(n);
    return [{ n, title: item.name, kind: item.kind, url: item.url, side, words }];
  });
  // A finding that the model left out counts as lost too: it can be the one that disagrees.
  const lost = items.filter((_, i) => !taken.has(i + 1) && !aside.has(i + 1)).length;
  if (!sorted.length) return own ? { ...base, status: 'not_shown', agreement: null, studies: [], source_count: 0, sources: [], brief: null, source, answer: 'No synthesis: we could not tie any of the findings in the request to a side with its own words. Give each study with its result in one sentence.' } : elsewhere();
  const count = (s: string) => sorted.filter((x) => x.side === s).length, yes = count('for'), no = count('against'), half = count('mixed') + count('open'), all = sorted.length;
  const agreement = all === 1 ? 'one_study_only' : yes && no ? 'they_disagree' : yes === all || no === all ? (lost ? 'agree_as_far_as_read' : 'they_agree') : 'partly';
  const whole = `${text}\n${shown}`, odd = strangers(str(r.synthesis), whole), said = odd.length ? '' : end(clean(str(r.synthesis), 900)), brief = strangers(str(r.brief), whole).length ? '' : end(clean(str(r.brief), 220));
  const wrong = [...said.matchAll(/\[([\d, -]+)\]/g)].some((m) => m[1]!.split(/[ ,-]+/).some((x) => x && !taken.has(Number(x)))) || (!own && /\bstud(?:y|ies) \d/i.test(said));
  const label = { they_agree: 'They agree', agree_as_far_as_read: 'Those that we could read agree', they_disagree: 'They do not agree', partly: 'They agree only in part', one_study_only: 'Only one of them speaks to the question' }[agreement];
  const votes = [yes && `${yes} for`, no && `${no} against`, count('mixed') && `${count('mixed')} only for some cases`, count('open') && `${count('open')} without a clear result`].filter(Boolean) as string[];
  const show = sorted.map((s) => `[${s.n}] ${s.side}: "${clean(s.words, 260)}" (${s.title}, ${s.kind}${s.url ? `, ${s.url}` : ''})`).join(' '), differ = strangers(str(r.differ), whole).length ? '' : end(clean(str(r.differ), 240)), gap = end(clean(str(r.gap), 200));
  return { ...base, status: 'synthesised', agreement, for: yes, against: no, unclear: half, source_count: all, sources: sorted.flatMap((s) => (s.url ? [s.url] : [])), studies: sorted, brief: brief || `${label}: ${list(votes)}.`, dropped: lost, source,
    answer: `${said && !wrong ? `${said}. ` : brief ? `${brief}. ` : ''}${label}${claim ? ` on "${end(claim)}"` : ''}: ${list(votes)}, out of ${many(all, own ? 'finding' : 'study').replace('studys', 'studies')}.${differ && !['they_agree', 'agree_as_far_as_read'].includes(agreement) ? ` Why they differ: ${differ}.` : ''}${gap ? ` Still open: ${gap}.` : ''} ${show}.${lost ? ` ${lost} could not be tied to their own words and ${lost === 1 ? 'is' : 'are'} not counted.` : ''} ${own ? 'We used only the findings that you gave, and did not check them.' : 'We read the conclusions of abstracts only, and this is a small choice of papers and no systematic review.'}` };
}, { agreement: null, studies: [], brief: null });
