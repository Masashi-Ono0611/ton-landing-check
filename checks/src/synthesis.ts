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
/** "none": the study looked and found no clear effect. That is not the same as the opposite effect. */
const SIDES = ['for', 'against', 'none', 'mixed', 'open'];

/** The conclusion first, and then the sentences of the abstract that hold a result: the conclusion alone often only says what should be done. */
const full = (s: Row & { abstract?: string }): string => { const says = str(s.says), rest = sentences(str(s.abstract)).map((x) => x.trim()).filter((x) => x && !says.includes(x.slice(0, 60)) && /\d|\b(?:increas|decreas|reduc|improv|lower|higher|greater|less|more|significan|no (?:difference|effect|change)|did not|declin|rose|fell|associated|compared)/i.test(x)); let out = says; for (const x of rest) { if (out.length + x.length > 1500) break; out += `${/[.!?]$/.test(out) ? '' : '.'} ${x}`; } return out; };

export const synthesis = (q: { question: string }, ask: Ask, find: Find = (question) => evidence({ question }, undefined, true), pages: Find = (question) => fromPages({ question }, ask)): Promise<Answer> => quota(async () => {
  const text = input(q.question, 'question'), sum = pool(text); if (sum) return sum;
  const p = await ask(`You prepare a synthesis of research. ${FENCE} Form: {"given":[{"name":"","words":""}],"searches":[""],"claim":""}.
"given": only if the request itself brings findings of studies or sources, such as "Study A found ...": one entry for each, "words" copied exactly from the request. Else []. "searches": one or two short searches for a register of papers, each with two to four content words that a paper would use in its title, without words such as "study", "evidence" or "effect". The first is the most exact one, the second a wider one or another name of the same thing. "claim": the statement to test, in one neutral sentence that studies can speak for or against. If the request is an open question, use the most likely answer as the statement.`, text, 'searches', 'strong');
  const claim = clean(str(p.claim), 240), searches = (p.searches as unknown[]).filter((x): x is string => typeof x === 'string' && x.trim().length > 2).slice(0, 2);
  let items: Item[] = rows(p.given).flatMap((g) => { const w = cited(text, str(g.words)); return w && w.split(/\s+/).length >= 4 ? [{ name: clean(str(g.name), 60) || 'a source', text: w, url: null, kind: 'given in the request' }] : []; }).slice(0, 8);
  const own = items.length >= 2, single = items; let failed = 0;
  if (!own) {
    const got = await Promise.all(searches.map((s) => find(s).catch(() => { failed++; return null; }))), seen = new Set<string>();
    items = got.flatMap((a) => (a && Array.isArray(a.studies) ? a.studies as Row[] : [])).filter((s) => !seen.has(s.url) && seen.add(s.url)).slice(0, 7).map((s) => ({ name: s.title, text: full(s), url: s.url, kind: `${s.kind}${s.year ? `, ${s.year}` : ''}` }));
    // One finding of the request stands beside those of the registers, and is not lost.
    if (items.length) items = [...single, ...items];
  }
  const base = { claim: claim || null, as_of: now() }, source = own ? `${MODEL}, from the findings in the request` : `Europe PMC; arXiv; sorted by a ${MODEL[0]!.toLowerCase()}${MODEL.slice(1)}`;
  const elsewhere = async (): Promise<Answer> => { const a = await pages(text), given = a.status === 'answered' && (text.match(/\d+(?:\.\d+)?/g) ?? []).length >= 4; return { ...a, studies: [], agreement: 'no_studies', source_count: Array.isArray(a.sources) ? a.sources.length : 0, answer: `${a.answer}${given ? ' We used no published study for it.' : ` This is no synthesis of studies: ${failed ? 'the registers of papers did not answer' : 'we found no study on it in Europe PMC or arXiv'}.`}` }; };
  // Papers on the subject that state no result for the statement are an answer too, and not "no study".
  const unsettled = (): Answer => ({ ...base, status: 'synthesised', agreement: 'not_settled', for: 0, against: 0, unclear: items.length, source_count: items.length, sources: items.flatMap((s) => (s.url ? [s.url] : [])), studies: items.map((s, i) => ({ n: i + 1, title: s.name, kind: s.kind, url: s.url, side: 'open', words: '' })), brief: 'The papers that we read do not settle it.', source, answer: `Not settled by the abstracts that we read: 0 for, 0 against, ${items.length} unresolved${claim ? ` on "${end(claim)}"` : ''}. They are about the subject, but none of them states a result for this very comparison: ${list(items.map((s, i) => `[${i + 1}] ${s.name} (${s.kind}${s.url ? `, ${s.url}` : ''})`))}. This is a small choice of papers and no systematic review.` });
  if (!items.length) return elsewhere();
  // The sentences have numbers, and the model names a number. So the words that we show are always the words of the source.
  const lines = items.map((s) => sentences(s.text).filter((x) => x.trim())), shown = items.map((s, i) => `[${i + 1}] ${s.name} (${s.kind}): ${lines[i]!.map((x, k) => `(s${k + 1}) ${x}`).join(' ')}`).join('\n');
  const r = await ask(`You compare studies. ${FENCE} Form: {"studies":[{"n":1,"side":"","sentence":1}],"synthesis":"","apart":"","differ":"","gap":"","brief":""}.
The text has a request, a statement and numbered findings. "studies": one entry for each finding. "side": "for" if it reports a result that supports the statement, "against" if it reports the opposite result, "none" if it looked for the effect and found no clear difference, "mixed" if it holds only for some cases, "open" if it says that the evidence is not enough or only speaks of a part of the chain, "off" if it is about something else. Be strict: a finding counts as "for" or "against" only if its own words give a result for the very comparison and the very outcome of the statement. A remark in passing, a mechanism, another outcome, or a study whose main subject is another cause is "off" or "open". "sentence": the number of the one sentence of that finding, marked (s1), (s2), that states this result itself, with the cause and the outcome in it, and not a general remark; 0 for "off". "synthesis": what the findings say together, as an answer to the request, in two to four sentences and at most 90 words. Say for whom and under which conditions. Use only these findings, copy their numbers exactly, and refer to them only as [1] or [2], never as "Study 1". A review of many studies weighs more than one study. Do not write "all", "universal" or "consistently" of a handful of studies. "apart": if the request asks to keep two outcomes, measures or designs apart, say in at most 45 words which findings, as [1], measured which, and that none did if so; else "". "differ": why the findings differ (people, dose, method, time), at most 30 words, or "" if they agree. "gap": what these findings leave open, at most 25 words. "brief": the result in one sentence of at most 25 words.`, `Request: ${text.slice(0, 3000)}\nStatement: ${claim}\n${shown}`, 'studies', 'strong');
  const taken = new Set<number>(), aside = new Set<number>(); let weak = 0;
  const sorted = rows(r.studies).flatMap((s) => {
    const n = Number(s.n), item = items[n - 1]; let side = str(s.side).toLowerCase(); if (!item || taken.has(n)) return []; if (side === 'off') { aside.add(n); return []; }
    // A side without its sentence proves nothing, so the paper counts as unresolved, with its conclusion.
    let words = SIDES.includes(side) ? lines[n - 1]![Number(s.sentence) - 1] ?? null : null; if (!words && !own && lines[n - 1]![0]) { side = 'open'; words = lines[n - 1]![0]!; } if (!words) return []; taken.add(n);
    return [{ n, title: item.name, kind: item.kind, url: item.url, side, words }];
  });
  // A second look at each quote alone: a sentence that only speaks of the subject is no result, whatever the first look made of it.
  const firm = sorted.filter((s) => s.side !== 'open' && !own);
  if (firm.length) {
    const c = await ask(`You check quotes. ${FENCE} Form: {"checks":[{"n":1,"shows":""}]}. For each quote, what does its own wording report on the cause and the outcome of the STATEMENT? "for": a result in the direction of the statement. "against": the opposite result. "none": it looked and found no difference. "no": it only speaks of the subject, of another outcome, of a mechanism, of a method or of what should be done.`, `STATEMENT: ${claim}
${firm.map((s) => `[${s.n}] ${s.title}: "${s.words}"`).join('\n')}`, 'checks').catch(() => null);
    for (const x of c ? rows(c.checks) : []) { const s = sorted.find((y) => y.n === Number(x.n)); const shows = str(x.shows).toLowerCase(); if (!s) continue;
      // Two readings that point to opposite sides decide nothing.
      if (shows === 'no' || (['for', 'against', 'none'].includes(shows) && s.side !== 'mixed' && shows !== s.side)) { s.side = 'open'; weak++; } }
  }
  // A finding that the model left out counts as lost too: it can be the one that disagrees.
  const lost = items.filter((_, i) => !taken.has(i + 1) && !aside.has(i + 1)).length;
  if (!sorted.length) return own ? { ...base, status: 'not_shown', agreement: null, studies: [], source_count: 0, sources: [], brief: null, source, answer: 'No synthesis: we could not tie any of the findings in the request to a side with its own words. Give each study with its result in one sentence.' } : unsettled();
  const count = (s: string) => sorted.filter((x) => x.side === s).length, yes = count('for'), no = count('against'), flat = count('none'), half = flat + count('mixed') + count('open'), all = sorted.length;
  const agreement = count('open') === all ? 'not_settled' : all === 1 ? 'one_study_only' : yes && no ? 'they_disagree' : [yes, no, flat].includes(all) ? (lost ? 'agree_as_far_as_read' : 'they_agree') : 'partly';
  const whole = `${text}\n${shown}`, odd = strangers(str(r.synthesis), whole), said = odd.length ? '' : end(clean(str(r.synthesis), 900)), brief = strangers(str(r.brief), whole).length ? '' : end(clean(str(r.brief), 220));
  const wrong = [...said.matchAll(/\[([\d, -]+)\]/g)].some((m) => m[1]!.split(/[ ,-]+/).some((x) => x && !taken.has(Number(x)))) || (!own && /\bstud(?:y|ies) \d/i.test(said));
  const label = { they_agree: 'They agree', agree_as_far_as_read: 'Those that we could read agree', they_disagree: 'They do not agree', partly: 'They agree only in part', one_study_only: 'Only one of them speaks to the question', not_settled: 'None of them settles it' }[agreement];
  const votes = [yes && `${yes} for`, no && `${no} against`, flat && `${flat} with no clear effect`, count('mixed') && `${count('mixed')} only for some cases`, count('open') && `${count('open')} without a clear result`].filter(Boolean) as string[];
  // Who asks for a count wants the empty classes too.
  const tally = /\b(?:count|tally|tallies|how many|number of)\b/i.test(text) ? `${yes} for, ${no} against, ${half} unresolved${half ? ` (${votes.filter((v) => !/ (?:for|against)$/.test(v)).join(', ')})` : ''}` : list(votes);
  const split = strangers(str(r.apart), whole).length || [...str(r.apart).matchAll(/\[(\d+)\]/g)].some((m) => !taken.has(Number(m[1]))) ? '' : end(clean(str(r.apart), 360));
  const show = sorted.map((s) => `[${s.n}] ${s.side === 'none' ? 'no clear effect' : s.side}: "${clean(s.words, 260)}" (${s.title}, ${s.kind}${s.url ? `, ${s.url}` : ''})`).join(' '), differ = strangers(str(r.differ), whole).length ? '' : end(clean(str(r.differ), 240)), gap = end(clean(str(r.gap), 200));
  return { ...base, status: 'synthesised', agreement, for: yes, against: no, unclear: half, source_count: all, sources: sorted.flatMap((s) => (s.url ? [s.url] : [])), studies: sorted, brief: (!weak && brief) || `${label}: ${list(votes)}.`, dropped: lost, source,
    answer: `${weak && !yes && !no && !flat ? '' : said && !wrong && !weak ? `${said}. ` : brief && !weak ? `${brief}. ` : ''}${label}${claim ? ` on "${end(claim)}"` : ''}: ${tally}, out of ${many(all, own ? 'finding' : 'study').replace('studys', 'studies')}.${split ? ` Kept apart: ${split}.` : ''}${differ && !['they_agree', 'agree_as_far_as_read'].includes(agreement) ? ` Why they differ: ${differ}.` : ''}${gap ? ` Still open: ${gap}.` : ''} ${show}.${lost ? ` ${lost} could not be tied to their own words and ${lost === 1 ? 'is' : 'are'} not counted.` : ''} ${own ? 'We used only the findings that you gave, and did not check them.' : 'We read the conclusions of abstracts only, and this is a small choice of papers and no systematic review.'}` };
}, { agreement: null, studies: [], brief: null });
