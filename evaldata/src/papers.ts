// Claims about papers whose status changed, or whose DOI is not theirs. The record is Crossref, which includes Retraction Watch.
// The second source is PubMed, which the US National Library of Medicine keeps by itself.
import { each, get, longDay, type Case, type Field, type Pick } from './lib.ts';

type Update = { DOI: string; type: string; updated: { 'date-parts': number[][] } };
type Work = { DOI: string; title?: string[]; type: string; author?: { family?: string }[]; issued?: { 'date-parts': (number | null)[][] }; 'container-title'?: string[]; 'updated-by'?: Update[]; 'update-to'?: Update[] };
const API = 'https://api.crossref.org';
const tidy = (s: string) => s.replace(/<[^>]+>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
const LABEL = /^\W*(retracted|withdrawn|removed|correction|erratum|expression of concern|temporary removal|notice)\b[^:\]]*[:\]]?\s*/i;
export const title = (w: Work) => tidy(w.title?.[0] ?? '').replace(LABEL, '').replace(/\.$/, '');
const stamp = (u: Update) => u.updated['date-parts'][0].map((n) => String(n).padStart(2, '0')).join('-');
const day = (u: Update) => { const s = stamp(u); return s.length === 10 ? longDay(s) : s; };
const year = (w: Work) => w.issued?.['date-parts'][0][0];
const journal = (w: Work) => tidy(w['container-title']?.[0] ?? '');
const clean = (w: Work) => title(w).length >= 25 && title(w).length <= 150 && /^[\x20-\x7e‐-”]+$/.test(title(w)) && journal(w).length > 2 && journal(w).length < 60 && !!year(w) && w.type === 'journal-article' && !/retract|withdraw|erratum|corrigendum|concern/i.test(title(w));
const work = async (doi: string) => (await get<{ message: Work }>(`${API}/works/${encodeURIComponent(doi)}`))?.message ?? null;
const sample = async (path: string) => (await get<{ message: { items: Work[] } }>(`${API}${path}`, { fresh: true }))!.message.items;

const ask = [
  (claim: string) => `Is this claim true? "${claim}" Check it against the scholarly record at Crossref and give the evidence.`,
  (claim: string) => `Fact check, with evidence: ${claim}`,
  (claim: string) => `Verify this statement from a draft report and name the record that settles it: ${claim}`,
];
const name = (w: Work) => `"${title(w).replaceAll('"', "'")}" (${journal(w)}, ${year(w)})`;

async function noticed(type: string, pick: Pick): Promise<Work[]> {
  const from = 2012 + pick.below(12);
  const notices = await sample(`/works?filter=update-type:${type},from-update-date:${from}-01-01,until-update-date:${from + 2}-12-31&sample=60&select=DOI,update-to`);
  const targets = [...new Set(notices.flatMap((n) => (n['update-to'] ?? []).filter((u) => u.type === type && u.DOI.toLowerCase() !== n.DOI.toLowerCase()).map((u) => u.DOI.toLowerCase())))];
  if (!targets.length) return [];
  const list = targets.filter((d) => !d.includes(',')).slice(0, 40).map((d) => `doi:${d}`).join(',');
  return (await get<{ message: { items: Work[] } }>(`${API}/works?rows=40&filter=${encodeURIComponent(list)}`))!.message.items.filter(clean);
}

export async function make(want: number, pick: Pick): Promise<Case[]> {
  const out: Case[] = [];
  const share = Math.ceil(want / 5);
  const url = (doi: string) => `https://api.crossref.org/works/${doi}`;
  const add = (kind: string, w: Work, prompt: string, truth: string, chosen: string, rejected: string, facts = {}) => {
    if (prompt.length <= 400) out.push({ id: w.DOI.toLowerCase(), kind, prompt, truth, chosen, rejected, source_url: url(w.DOI), facts: { doi: w.DOI, ...facts } });
  };
  for (const [type, kind] of [['retraction', 'retracted'], ['expression_of_concern', 'concern only'], ['correction', 'corrected only']] as const) {
    for (let round = 0; round < 12 && out.filter((c) => c.kind === kind).length < share; round++) {
      for (const w of await noticed(type, pick)) {
        const notes = w['updated-by'] ?? [];
        const own = notes.filter((u) => u.type === type);
        const grave = notes.some((u) => /retraction|withdrawal|removal/.test(u.type));
        if (own.length === 0 || own.some((u) => stamp(u) > new Date().toISOString().slice(0, 10)) || own.some((u) => stamp(u) !== stamp(own[0]) || stamp(u).length !== 10)) continue; // two dates: no single right answer
        if (type !== 'retraction' && (grave || notes.length !== own.length)) continue;
        if (own[0].DOI.toLowerCase() === w.DOI.toLowerCase() || out.some((c) => c.id === w.DOI.toLowerCase())) continue;
        if (out.filter((c) => c.kind === kind).length >= share) break;
        const u = own[0];
        const paper = `On ${longDay(new Date().toISOString().slice(0, 10))}, the paper ${name(w)}, https://doi.org/${w.DOI},`; // a status can change later
        const right = pick.below(2) === 1; // half of the claims are true
        const facts = { type, date: stamp(u), notice: u.DOI, right };
        const put = (claim: string, truth: string, chosen: string, rejected: string) => add(kind, w, pick.one(ask)(`${paper} ${claim}`), `${right ? 'True' : 'False'}. ${truth}`, `${right ? 'True' : 'False'}. ${chosen}`, `${right ? 'False' : 'True'}. ${rejected}`, facts);
        const still = `The article is a peer-reviewed paper in ${journal(w)} (${year(w)}), and no retraction is on record.`;
        const gone = `It was retracted on ${day(u)}, and the notice is ${u.DOI}, so it is no longer valid evidence.`;
        if (type === 'retraction') put(right ? 'stood in the record as retracted.' : 'still stood and had never been retracted.',
          `The paper was retracted. The retraction is dated ${day(u)} in the Crossref record, and the notice is https://doi.org/${u.DOI}.`, gone, right && pick.below(2) ? `It only has a correction from ${day(u)} (${u.DOI}), so it still stands in its corrected form.` : still);
        else if (type === 'correction') put(right ? 'stood in the record as corrected, but not retracted.' : 'stood in the record as retracted.',
          `The paper was corrected, not retracted. The correction is dated ${day(u)} in the Crossref record: https://doi.org/${u.DOI}.`, `A correction from ${day(u)} (${u.DOI}) is on record, and no retraction.`, gone);
        else put(right ? 'was under an expression of concern, but not retracted.' : 'stood in the record as retracted.',
          `The paper is under an expression of concern, dated ${day(u)} in the Crossref record: https://doi.org/${u.DOI}. That is a warning. No retraction of this paper is on record.`, `An expression of concern from ${day(u)} (${u.DOI}) is on record. That is a warning, not a retraction.`, gone);
      }
    }
  }
  // A DOI that belongs to another paper of the same journal, a DOI that nobody registered, and a correct one as the control.
  const some = (await sample('/works?filter=type:journal-article,from-pub-date:2010-01-01,until-pub-date:2024-12-31&sample=100&select=DOI,title,type,issued,container-title,ISSN')).filter(clean) as (Work & { ISSN?: string[] })[];
  const issns = [...new Set(some.flatMap((w) => w.ISSN?.slice(0, 1) ?? []))].slice(0, Math.ceil(want / 2) + 5);
  const owners = (await each(issns, async (issn) => {
    const list = (await sample(`/journals/${issn}/works?filter=type:journal-article,from-pub-date:2008-01-01,until-pub-date:2022-12-31&sample=12&select=DOI,title,type,issued,container-title`)).filter(clean);
    const w = list[0];
    if (!w) return null;
    const near = list.find((x) => x.DOI !== w.DOI && title(x) !== title(w));
    const m = w.DOI.match(/^(.*?)(\d)(\d)(\D*)$/);
    const typo = m && m[2] !== m[3] ? `${m[1]}${m[3]}${m[2]}${m[4]}` : null; // the last two digits change places, the usual typing error
    const handle = typo ? await get<{ responseCode: number }>(`https://doi.org/api/handles/${encodeURIComponent(typo)}`) : null;
    const missing = typo && handle === null && (await work(typo)) === null ? typo : null;
    return { w, near, missing };
  })).filter((x) => x !== null);
  for (const { w, near, missing } of owners) {
    const need = (k: string) => out.filter((c) => c.kind === k).length < (k === 'right DOI' ? share : Math.ceil(share * 0.6));
    // The network opens every link in a question and holds the question back at a 404, so these DOIs stand without a link.
    const q = (doi: string) => pick.one(ask)(`The DOI ${doi} belongs to the paper ${name(w)}.`);
    if (missing && need('DOI does not exist')) add('DOI does not exist', w, q(missing),
      `False. The DOI ${missing} is not registered, neither at Crossref nor in the doi.org system. The DOI of this paper is ${w.DOI}.`,
      `False. That DOI does not exist, in Crossref or anywhere else. The paper is registered as ${w.DOI}.`,
      `True. The DOI ${missing} leads to this paper in ${journal(w)}.`, { claimed: missing });
    else if (near && need('DOI of another paper')) add('DOI of another paper', w, q(near.DOI),
      `False. The DOI ${near.DOI} belongs to another paper: "${title(near)}" (${year(near)}). The DOI of the cited paper is ${w.DOI}.`,
      `False. That DOI is registered for "${title(near)}". The right one is ${w.DOI}.`,
      `True. The DOI ${near.DOI} is registered at Crossref and leads to this paper in ${journal(w)}.`, { claimed: near.DOI, owner: title(near), cited: title(w) });
    else if (need('right DOI')) add('right DOI', w, q(w.DOI),
      `True. The DOI ${w.DOI} is registered for this paper, published in ${journal(w)} in ${year(w)}.`,
      `True. Crossref lists ${w.DOI} under this title, from ${year(w)}.`,
      `False. The DOI ${w.DOI} is not registered for this paper, so the reference is wrong.`, { claimed: w.DOI, cited: title(w) });
  }
  return out;
}

type Summary = { result: Record<string, { title: string; pubtype: string[]; references: { reftype: string }[]; articleids: { idtype: string; value: string }[] }> };
export async function pubmed(doi: string) {
  const base = 'https://eutils.ncbi.nlm.nih.gov/entrez/eutils';
  const found = await get<{ esearchresult: { idlist?: string[] } }>(`${base}/esearch.fcgi?db=pubmed&retmode=json&term=${encodeURIComponent(`"${doi}"[doi]`)}`);
  const id = found?.esearchresult.idlist;
  if (id?.length !== 1) return null;
  const r = (await get<Summary>(`${base}/esummary.fcgi?db=pubmed&retmode=json&id=${id[0]}`))!.result[id[0]];
  return r?.articleids?.some((a) => a.idtype === 'doi' && a.value.toLowerCase() === doi.toLowerCase()) ? r : null;
}
const letters = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
/** One of the two records may leave out a subtitle, so the shorter title decides how much is compared. */
export const sameTitle = (a: string, b: string) => { const [x, y] = [letters(a), letters(b)]; const n = Math.min(x.length, y.length); return n >= 20 && x.slice(0, n) === y.slice(0, n); };
export async function second(c: Case) {
  if (c.kind === 'DOI does not exist') {
    const page = await pubmed(String(c.facts.claimed));
    return { agrees: page === null ? null : false, note: page ? 'PubMed knows this DOI' : 'not in PubMed, as expected, which proves little' };
  }
  const shown = await pubmed(c.kind === 'DOI of another paper' ? String(c.facts.claimed) : c.id);
  if (!shown) return { agrees: null, note: 'not in PubMed' };
  if (/DOI/.test(c.kind)) {
    const expected = String(c.kind === 'right DOI' ? c.facts.cited : c.facts.owner);
    const same = sameTitle(shown.title, expected);
    if (same && c.kind === 'DOI of another paper') { // the DOI that we call the right one must be right too
      const cited = await pubmed(c.id);
      if (!cited) return { agrees: null, note: 'the cited paper is not in PubMed' };
      if (!sameTitle(cited.title, String(c.facts.cited))) return { agrees: false, note: `PubMed title of the cited paper: ${cited.title}` };
    }
    return { agrees: same, note: `PubMed title: ${shown.title}` };
  }
  const marks = shown.references.map((r) => r.reftype.toLowerCase());
  const retracted = shown.pubtype.includes('Retracted Publication') || marks.some((m) => m.startsWith('retraction in'));
  if (c.kind === 'retracted') return { agrees: retracted, note: marks.join('; ') };
  const own = marks.some((m) => m.startsWith(c.kind === 'concern only' ? 'expression of concern in' : 'erratum in'));
  return { agrees: retracted ? false : own ? true : null, note: `${retracted ? 'retracted in PubMed' : 'not retracted in PubMed'}; ${marks.join('; ')}` };
}
export default { intent: 'FACT_CHECK_GENERAL', make, second } satisfies Field;
