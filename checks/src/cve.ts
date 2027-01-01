import { grabJson } from './get.ts';
import { InputError, UpstreamError, clean, type Answer } from './errors.ts';

export type Score = { by: string; version: string; score: number; severity: string };
export type Cve = { id: string; state: 'published' | 'rejected' | 'missing' | 'unread'; title: string; text?: string; /** The products that the record names. */ affects?: string; scores: Score[]; /** CISA's own reading of the exploitation: none, poc or active. */ seen: string | null; /** For a rejected number: the CVE that stands for it now. */ now?: string };
type Kev = { added: string; /** The name that CISA gives the flaw. */ name?: string; /** null: CISA does not know. */ ransomware: true | null };
export type Sources = { record(id: string): Promise<Cve>; /** null: could not be read. */ nvd(id: string): Promise<Score[] | null>; kev(): Promise<Map<string, Kev> | null>; /** `day`: the date of the values, when the source gave one. */ epss(ids: string[]): Promise<(Map<string, number> & { day?: string }) | null> };

const NOTICE = 'This product uses the NVD API but is not endorsed or certified by the NVD.';
const word = (score: number) => (score === 0 ? 'none' : score < 4 ? 'low' : score < 7 ? 'medium' : score < 9 ? 'high' : 'critical');
/** CVSS 2.0 has no "critical". */
const named = (version: string, score: number) => (version.startsWith('2') ? (score < 4 ? 'low' : score < 7 ? 'medium' : 'high') : word(score));
const scored = (by: string, d: any): Score[] => (typeof d?.baseScore === 'number' && d.baseScore >= 0 && d.baseScore <= 10 ? [{ by, version: String(d.version ?? '').slice(0, 4), score: d.baseScore, severity: named(String(d.version ?? ''), d.baseScore) }] : []);

/** The number of CISA in the CVE Program. A name alone could be used by anybody who writes a record. */
const CISA = '134c704f-9b21-4f2e-91b3-4a467353bcc0';

/** The short name of an organisation is one word. Anything longer is text from outside and is not passed on. */
const giver = (c: any, other: string) => (/^[A-Za-z0-9][\w.-]{0,31}$/.test(c?.providerMetadata?.shortName ?? '') ? String(c.providerMetadata.shortName) : other);

/** The first sentences of a description, up to 300 letters, cut at the end of a sentence where there is one. */
const gist = (s: string) => { const t = clean(s, 2000); if (t.length <= 300) return t; const cut = t.slice(0, 300), at = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('.\n')); return at > 60 ? cut.slice(0, at + 1) : `${cut.replace(/\s+\S*$/, '')} ...`; };

/** "Microsoft Office", "Apache Log4j2": the products that the assigner of the number names, without "n/a". */
const affected = (l: unknown): string => {
  const names = (Array.isArray(l) ? l : []).filter((a: any) => a?.defaultStatus === 'affected' || (Array.isArray(a?.versions) ? a.versions : []).some((v: any) => v?.status === 'affected')) /* a record also lists products that are not affected */.map((a: any) => { const v = clean(String(a?.vendor ?? ''), 50), p = clean(String(a?.product ?? a?.packageName ?? ''), 70), first = v.split(' ')[0]!.toLowerCase(); return !p || /^(?:n\/a|unspecified|unknown)$/i.test(p) ? '' : !v || /^(?:n\/a|unspecified|unknown)$/i.test(v) || p.toLowerCase().includes(first) ? p : `${v} ${p}`; }).filter(Boolean), all = [...new Set(names)]; return all.length > 4 ? `${all.slice(0, 4).join(', ')} and ${all.length - 4} more` : all.join(', ');
};
export function readRecord(id: string, r: any): Cve {
  const state = r?.cveMetadata?.cveId === id ? r.cveMetadata.state === 'PUBLISHED' ? ('published' as const) : r.cveMetadata.state === 'REJECTED' ? ('rejected' as const) : undefined : undefined;
  if (!state) return { id, state: 'unread', title: '', scores: [], seen: null };
  const boxes = [{ by: giver(r?.containers?.cna, 'the CVE assigner'), c: r?.containers?.cna }, ...(Array.isArray(r?.containers?.adp) ? r.containers.adp : []).map((c: any) => ({ by: giver(c, 'an added source'), c }))];
  const metrics = boxes.flatMap(({ by, c }) => (Array.isArray(c?.metrics) ? c.metrics : []).map((m: any) => ({ by, m })));
  const ssvc = (Array.isArray(r?.containers?.adp) ? r.containers.adp : []).filter((c: any) => c?.providerMetadata?.orgId === CISA).flatMap((c: any) => (Array.isArray(c.metrics) ? c.metrics : [])).find((m: any) => m?.other?.type === 'ssvc')?.other.content?.options;
  const en = r?.containers?.cna?.descriptions?.find((d: any) => /^en/i.test(d?.lang ?? ''))?.value;
  const cna = r?.containers?.cna, next = [...(Array.isArray(cna?.replacedBy) ? cna.replacedBy : []), ...(Array.isArray(cna?.rejectedReasons) ? cna.rejectedReasons : []).map((x: any) => /\bduplicate of (CVE-\d{4}-\d{4,})/i.exec(String(x?.value ?? ''))?.[1])].find((x) => /^CVE-\d{4}-\d{4,19}$/.test(String(x)) && x !== id);
  return { id, state, ...(state === 'rejected' && next && { now: String(next) }), title: clean(String(r?.containers?.cna?.title ?? en ?? ''), 140), text: gist(String(en ?? '')), affects: affected(cna?.affected), seen: ((x) => (typeof x === 'string' ? x.toLowerCase() : null))(Array.isArray(ssvc) ? ssvc.map((o: any) => o?.Exploitation).find(Boolean) : null),
    scores: metrics.flatMap(({ by, m }) => ['cvssV4_0', 'cvssV3_1', 'cvssV3_0', 'cvssV2_0'].flatMap((k) => scored(by, m?.[k]))) };
}
export const readNvd = (r: any): Score[] => {
  const m = r?.vulnerabilities?.[0]?.cve?.metrics ?? {};
  return ['cvssMetricV40', 'cvssMetricV31', 'cvssMetricV30', 'cvssMetricV2'].flatMap((k) => (m[k] ?? []).filter((x: any) => x?.source === 'nvd@nist.gov').flatMap((x: any) => scored('NVD', x.cvssData)));
};

const get = async (url: string, seconds = 300) => fetch(url, { headers: { 'user-agent': 'false-green/0.1', accept: 'application/json' }, signal: AbortSignal.timeout(9000), cf: { cacheTtl: seconds, cacheEverything: true } } as RequestInit);
const json = async (url: string, seconds?: number): Promise<any> => { const r = await get(url, seconds); if (!r.ok) { await r.body?.cancel(); return null; } return r.json(); };
const soft = <T>(work: Promise<T>) => work.catch(() => null);
const live: Sources = {
  async record(id) {
    const none = { id, title: '', scores: [], seen: null };
    try {
      const r = await get(`https://cveawg.mitre.org/api/cve/${id}`);
      if (r.status === 404) { const b: any = await r.json().catch(() => null); return { ...none, state: b?.error === 'CVE_RECORD_DNE' ? 'missing' : 'unread' }; }
      if (r.ok) return readRecord(id, await r.json());
      await r.body?.cancel();
    } catch { /* the caller says that it was not read */ }
    return { ...none, state: 'unread' };
  },
  nvd: (id) => soft(json(`https://services.nvd.nist.gov/rest/json/cves/2.0?cveId=${id}`, 3600).then((r) => (r?.totalResults >= 0 ? readNvd(r) : null))),
  kev: () => soft(json('https://www.cisa.gov/sites/default/files/feeds/known_exploited_vulnerabilities.json', 3600).then((r) => (r?.vulnerabilities?.length > 1000 ? new Map<string, Kev>(r.vulnerabilities.map((v: any) => [v.cveID, { added: v.dateAdded, name: clean(String(v.vulnerabilityName ?? ''), 140), ransomware: v.knownRansomwareCampaignUse === 'Known' || null }])) : null))),
  epss: (ids) => soft(json(`https://api.first.org/data/v1/epss?cve=${ids.join(',')}`, 3600).then((r) => (r?.status === 'OK' ? Object.assign(new Map<string, number>(r.data.filter((d: any) => /^(0(\.\d+)?|1(\.0+)?)$/.test(d?.epss)).map((d: any) => [d.cve, Number(d.epss)])), { day: r.data.map((d: any) => String(d?.date ?? '')).find((d: string) => /^\d{4}-\d\d-\d\d$/.test(d)) }) : null))),
};

const ids = (text: string) => [...new Set([...text.matchAll(/(?<![\w-])CVE[-\s_\u2010-\u2015]?((?:19|20)\d{2})[-\s_\u2010-\u2015](\d{4,19})(?![\w])/gi)].map((m) => `CVE-${m[1]}-${m[2]}`))];
/** The score that people mean when they ask for "the" score: NVD before others, CVSS 3 before 4 and 2. */
const RANK = (s: Score) => (s.by === 'NVD' ? 0 : 10) + (s.version.startsWith('3.1') ? 0 : s.version.startsWith('3') ? 1 : s.version.startsWith('4') ? 2 : 3);
/** The number that a CVSS version 3 question is about. */
const third = (l: Score[]) => best(l.filter((s) => s.version.startsWith('3')));
const best = (l: Score[]) => [...l].sort((a, b) => RANK(a) - RANK(b))[0] as Score | undefined;
const pct = (p: number) => (p >= 0.9995 ? 'over 99.9%' : p < 0.001 ? 'under 0.1%' : `${(p * 100).toFixed(1)}%`);
const said = (s: Score) => `${s.score.toFixed(1)} (${s.severity}, CVSS ${s.version}, scored by ${s.by})`;

/** The severity score of one CVE, with the other scores that exist and the signs of real attacks. */
export async function cve(q: { cve: string; version: string; what?: boolean }, from: Sources = live, now = Date.now()): Promise<Answer> {
  const found = ids(q.cve);
  if (found.length !== 1) throw new InputError(found.length ? 'Send one CVE number at a time.' : 'Send a CVE number, for example CVE-2021-44228.');
  const want = q.version.trim() ? /^(?:cvss)?[\s:]*v?(4(?:\.0)?|3(?:\.[01])?|2(?:\.0)?)$/i.exec(q.version.trim())?.[1] : '';
  if (want === undefined) throw new InputError('"version" must be a CVSS version: 2.0, 3.0, 3.1 or 4.0.');
  const id = found[0], [r, nvd, kev, epss] = await Promise.all([from.record(id), from.nvd(id), from.kev(), from.epss([id])]);
  const as_of = new Date(now).toISOString(), base = { cve: id, source: `CVE Program record, NVD, CISA KEV and FIRST EPSS. ${NOTICE}`, as_of };
  const none = { cvss_score: null, score: null, severity: null, cvss_version: null, scored_by: null, exploited: null, epss: null };
  const listed = kev?.get(id), p = epss?.get(id) ?? null;
  if (r.state === 'missing' && !nvd?.length && !listed && p === null) return { ...base, ...none, status: 'not_found', answer: `${id} has no record in the CVE Program. The number may be wrong, or it may be reserved and not yet published. That does not mean that the software is safe.` };
  if (r.state === 'rejected') return { ...base, ...none, status: 'rejected', duplicate_of: r.now ?? null, answer: `${id} was rejected by the CVE Program, so it has no valid score. ${r.now ? `Its record names it a duplicate of ${r.now}: ask for that number, because no score of it belongs to ${id}.` : 'A rejected number is often a duplicate of another CVE.'} No score is not a low score.` };
  if (r.state === 'unread' && nvd === null) throw new UpstreamError('the CVE record could not be read');
  const all = [...(nvd ?? []), ...r.scores], top = best(all.filter((s) => !want || s.version.startsWith(want)));
  const exploited = listed || r.seen === 'active' ? true : null; // no list can prove that nobody attacks it
  const attack = listed ? `Attackers are known to use it: CISA put it on the list of exploited vulnerabilities on ${listed.added}${listed.ransomware ? ', and ransomware groups use it' : '. CISA does not say that ransomware uses it (its entry says unknown)'}.` : r.seen === 'active' ? 'CISA has marked it as actively exploited.' : kev ? `It is not on the CISA list of exploited vulnerabilities${r.seen === 'poc' ? ', but attack code is public' : ''}.` : 'The CISA list of exploited vulnerabilities could not be read.';
  const chance = p === null ? '' : ` EPSS${epss?.day ? ` of ${epss.day}` : ''} gives ${p.toFixed(5).replace(/0+$/, '').replace(/\.$/, '.0')} (${pct(p)}) for the chance of attacks in the next 30 days.`;
  const extra = { exploited, in_kev: kev ? !!listed : null, epss: p, epss_date: epss?.day ?? null, all_scores: all, cvss_score: third([...(nvd ?? []), ...r.scores])?.score ?? null };
  const unread = nvd === null ? ' NVD could not be read just now, so its own score may differ.' : r.state === 'missing' ? ' The CVE Program has no record under this number, so check that it is right.' : '';
  if (!top) return { ...base, ...none, ...extra, status: 'no_score', answer: `${id} has no ${want ? `CVSS ${want}` : 'CVSS'} score in the sources that were read.${unread} No score is not a low score. ${attack}${chance}` };
  const others = all.filter((s, i) => s !== top && (s.score !== top.score || s.version !== top.version) && all.findIndex((o) => o.by === s.by && o.version === s.version && o.score === s.score) === i);
  return { ...base, ...extra, status: 'scored', score: top.score, severity: top.severity, cvss_version: top.version, scored_by: top.by,
    answer: `${q.what && r.text ? `The CVE record says: "${r.text}" ` : ''}${id} has a CVSS score of ${said(top)}.${others.length ? ` Other scores exist: ${others.slice(0, 4).map(said).join('; ')}.` : ''}${unread} The score says how bad an attack would be, not how likely it is. ${attack}${chance}` };
}

/** "deserialization CVE (CVSS 9.8), authorization bypass (CVSS 7.1)": without the numbers only the given scores can make an order. */
function scoresOnly(text: string, now: number): Answer | null {
  const rows = [...text.matchAll(/([^,;()\n]{3,80}?)\s*[(,:]?\s*CVSS(?:\s*v?[234](?:\.[01])?(?=\s*(?:(?:base\s+)?score\s*)?[:= ]\s*\d))?(?:\s+(?:base\s+)?score)?\s*[:=]?\s*(\d{1,2}(?:\.\d)?)\b\s*\)?/gi)].map((m) => ({ name: clean(m[1]!.replace(/^\s*(?:and|or|vs\.?|versus)\s+/i, ''), 80), score: Number(m[2]) })).filter((r) => r.name && r.score <= 10);
  if (rows.length < 2 || rows.length > 12) return null;
  rows.sort((a, b) => b.score - a.score);
  const word = (n: number) => (n >= 9 ? 'critical' : n >= 7 ? 'high' : n >= 4 ? 'medium' : n > 0 ? 'low' : 'none'), tie = rows[0]!.score === rows[1]!.score;
  return { status: 'ranked_by_given_scores', first: tie ? null : rows[0]!.name, cvss_base_score: rows[0]!.score, scored_by: 'the request', order: rows.map((r) => r.name), ranking: rows.map((r, i) => ({ rank: i + 1, name: r.name, cvss: r.score, severity: word(r.score) })), source: 'The scores in the request', as_of: new Date(now).toISOString(),
    answer: `${tie ? `The first two have the same score, ${rows[0]!.score}, so the score alone gives no first one.` : `Fix the ${rows[0]!.name} first.`} ${rows.map((r, i) => `${i + 1}. ${r.name}: CVSS ${r.score.toFixed(1)}, ${word(r.score)}.`).join(' ')} This order uses only the scores that you sent. A lower score with known attacks can come before a higher one, so send the CVE numbers and we look up the known attacks (CISA) and the chance of attacks (EPSS).` };
}

/** Puts CVEs in the order to fix them: known attacks first, then the chance of attacks, then the score. */
export async function triage(q: { cves: string }, from: Sources = live, now = Date.now()): Promise<Answer> {
  const list = ids(q.cves);
  if (!list.length) { const byScore = scoresOnly(q.cves, now); if (byScore) return byScore; }
  if (!list.length) throw new InputError('Send the CVE numbers, for example "CVE-2021-44228, CVE-2024-3094".');
  if (list.length > 12) throw new InputError(`Send at most 12 CVE numbers at a time. There are ${list.length}.`);
  const [records, kev, epss] = await Promise.all([Promise.all(list.map((id) => from.record(id))), from.kev(), from.epss(list)]);
  if (!kev && !epss) throw new UpstreamError('neither the list of exploited vulnerabilities nor the EPSS scores could be read');
  // NVD allows five requests in 30 seconds, so a long list asks it only about records without a score.
  const bare = records.filter((r) => (!r.scores.length || list.length <= 3) && r.state !== 'rejected').sort((a, b) => Number(a.state === 'missing') - Number(b.state === 'missing')), unasked = new Set(bare.slice(3).map((r) => r.id)), one = list.length === 1 ? records[0] : null;
  await Promise.all(bare.slice(0, 3).map(async (r) => { const s = await from.nvd(r.id); if (s) r.scores = [...s, ...r.scores]; else unasked.add(r.id); }));
  const main = one && one.state !== 'rejected' ? third(one.scores) : undefined, shown = main ?? (one ? best(one.scores) : undefined);
  const rows = records.map((r) => {
    const listed = kev?.get(r.id), p = epss?.get(r.id) ?? null, s = best(r.scores) ?? null, known = listed || r.seen === 'active';
    const dead = r.state === 'rejected' || (r.state !== 'published' && !known && p === null && !s); // nothing shows that it exists
    const tier = dead ? 4 : known ? 1 : (p ?? 0) >= 0.1 ? 2 : 3;
    const why = r.state === 'rejected' ? 'rejected number, nothing to fix under it' : dead ? (r.state === 'missing' ? 'no such record, check the number' : 'its record could not be read, so it has no place in the order')
      : [listed ? `attacks are known (on the CISA list since ${listed.added}${listed.ransomware ? ', used by ransomware' : ''})` : r.seen === 'active' ? 'CISA marks it as actively exploited' : r.seen === 'poc' ? 'attack code is public' : '', p === null ? 'no EPSS value' : `EPSS ${pct(p)}${epss?.day ? ` on ${epss.day}` : ''}`, s ? `CVSS ${s.score.toFixed(1)}` : unasked.has(r.id) ? 'CVSS score not read' : 'no CVSS score found'].filter(Boolean).join(', ');
    return { cve: r.id, tier, exploited: known ? true : null, ransomware: listed?.ransomware ?? null, epss: p, cvss: s?.score ?? null, why };
  }).sort((a, b) => a.tier - b.tier || Number(b.ransomware ?? 0) - Number(a.ransomware ?? 0) || (b.epss ?? 0) - (a.epss ?? 0) || (b.cvss ?? -1) - (a.cvss ?? -1));
  const real = rows.filter((r) => r.tier < 4), byScore = [...real].sort((a, b) => (b.cvss ?? -1) - (a.cvss ?? -1))[0], first = real[0];
  const twist = first && byScore && (byScore.cvss ?? 0) > (first.cvss ?? 0) && first.tier < byScore.tier && (first.tier === 1 || (first.epss !== null && byScore.epss !== null)) ? ` By score alone, ${byScore.cve} would come first, but ${first.tier === 1 ? `attackers already use ${first.cve}` : `an attack on ${first.cve} is more likely`}.` : '';
  const gaps = `${kev ? '' : ' The CISA list could not be read, so known attacks may be missing.'}${epss ? '' : ' The EPSS values could not be read.'}${unasked.size ? ` The NVD score of ${[...unasked].join(', ')} was not read, so ${one ? 'the score can differ' : 'the order among equals can change'}.` : ''}${list.length > 3 ? ' In a list of more than three, NVD is asked only where the CVE record has no score.' : ''}`;
  // For a list, the score belongs to the one to fix first, as in its line of the ranking.
  const lead = main ?? (one ? undefined : best(records.find((r) => r.id === first?.cve)?.scores ?? []));
  // "CVE-2021-44228X" is no number, and a list from a table can hold one twice.
  const odd = [...new Set((q.cves.match(/\bCVE[-_ ]\d{4}[-_ ]\d{4,}[A-Za-z]\w*/gi) ?? []).map((x) => clean(x, 40)))], twice = list.filter((id) => (q.cves.toUpperCase().match(new RegExp(`${id}(?!\\w)`, 'g')) ?? []).length > 1);
  const notes = `${odd.length ? ` Not a valid CVE number, so left out and not guessed: ${odd.join(', ')}. Correct it at its source.` : ''}${odd.length && twice.length ? ` ${twice.join(', ')} is counted once.` : ''}`;
  const whole = kev && epss && !unasked.size && !records.some((r) => r.state === 'unread');
  return { status: !first ? 'nothing_to_rank' : whole ? 'ranked' : 'ranked_in_part', first: first?.cve ?? null, cvss_base_score: lead?.score ?? null, scored_by: lead?.by ?? null, order: real.map((r) => r.cve), ranking: rows.map((r, i) => ({ rank: r.tier < 4 ? i + 1 : null, ...r })), source: `CISA KEV, FIRST EPSS, CVE Program records and NVD. ${NOTICE}`, as_of: new Date(now).toISOString(),
    answer: `${first && one ? `${first.cve} ${first.tier === 1 ? 'should be fixed now' : first.tier === 2 ? 'should be fixed soon' : 'can wait behind holes that are attacked'}. ` : first ? `Fix ${first.cve} first. ` : 'None of these numbers can be put in an order. '}${one && first && kev?.get(first.cve)?.name ? `CISA calls it "${kev.get(first.cve)!.name}". ` : ''}${one && first ? `${shown ? `Its CVSS base score is ${said(shown)}. ` : ''}The reasons: ${first.why}.${one.affects ? ` What is affected, by the CVE record: ${one.affects}.` : ''}${one.text ? ` The record says: "${one.text.replace(/"/g, "'")}"` : ''}${kev && first.tier > 1 && !first.exploited ? ' It is not on the CISA list of exploited vulnerabilities, so no attack and no use by ransomware is confirmed there. That is no proof that there is none.' : ''}` : rows.map((r, i) => `${r.tier < 4 ? `${i + 1}.` : 'Not ranked:'} ${r.cve}: ${r.why}.`).join(' ')}${one && first && kev?.get(first.cve) ? (kev.get(first.cve)!.ransomware ? ' CISA also says that ransomware groups use it.' : ' CISA has no record that ransomware uses it: its entry says "unknown", which is no proof that it does not.') : ''}${twist}${notes}${gaps} The order is: known attacks (those by ransomware groups first), then the chance of attacks in the next 30 days (EPSS), then the score. It does not know your systems: a machine that is open to the internet comes before one that is not.` };
}

/** The versions that carry the fix, by the record of the vendor in the CVE Program. Empty when the record gives none in a form that can be read. */
export function fixesIn(r: any): string {
  const V = /^v?\d[\w.+-]{0,30}$/, list = Array.isArray(r?.containers?.cna?.affected) ? r.containers.cna.affected : [], out: string[] = [];
  for (const p of list) {
    const name = clean(String(p?.product && !/^n\/a$/i.test(p.product) ? p.product : ''), 60), got = new Set<string>(); if (!name || !Array.isArray(p.versions)) continue;
    for (const v of p.versions) {
      if (v?.status !== 'affected') continue; const back = (Array.isArray(v.changes) ? v.changes : []).filter((c: any) => c?.status === 'unaffected' && V.test(String(c.at))).map((c: any) => String(c.at));
      if (back.length) back.forEach((x: string) => got.add(x)); else if (V.test(String(v.lessThan ?? ''))) got.add(String(v.lessThan));
    }
    if (got.size && got.size <= 12) out.push(`${name} ${[...got].join(', ')}`);
  }
  return out.length ? `Fixed in, by the vendor's record in the CVE Program: ${out.slice(0, 4).join('; ')}${out.length > 4 ? `; and ${out.length - 4} more products` : ''}. Each release line has its own fixed version, so take the one of your line or a newer line. ` : '';
}
export async function fixed(a: Answer, s: string, read = (id: string) => grabJson<unknown>(`https://cveawg.mitre.org/api/cve/${id}`, {}, 8)): Promise<Answer> {
  if (typeof a.cve !== 'string' || typeof a.answer !== 'string' || !/\b(?:fix\w*|patch(?:ed|es)?|which version|what version|upgrade|update to|safe version)\b/i.test(s)) return a;
  const r = await read(a.cve).catch(() => null), t = fixesIn(r); if (!r) return { ...a, answer: `The fixed version could not be read just now, so ask again or look at the notice of the vendor. ${a.answer}` }; return t ? { ...a, fixed_in: t.replace(/^[^:]*: |\. Each[\s\S]*$/g, ''), answer: `${t}${a.answer}` } : { ...a, answer: `The record of the CVE Program names no fixed version in a form that we can read, so look at the notice of the vendor. ${a.answer}` };
}
