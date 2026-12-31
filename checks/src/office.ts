import { grabJson, grabWiki, list, plain } from './get.ts';

/** Who holds an office now. An encyclopaedia page speaks of all holders; Wikidata (CC0) has one record for each, with its first and last day. */
const SHORT: Record<string, string> = { us: 'United States', 'u.s': 'United States', usa: 'United States', america: 'United States', uk: 'United Kingdom', 'u.k': 'United Kingdom', britain: 'United Kingdom', 'great britain': 'United Kingdom', uae: 'United Arab Emirates' };
const POST = 'head of state|head of government|president|prime minister|premier|chancellor|king|queen|monarch|emperor|governor|mayor|taoiseach';
const ASKED = new RegExp(String.raw`^(?:who(?:['’]s|\s+is|\s+are)?\s+)?(?:currently\s+)?(?:the\s+)?(?:current(?:ly)?\s+|present\s+|sitting\s+)?(?:the\s+)?(${POST})\s+of\s+(?:the\s+)?(\p{L}[\p{L}.'’ -]{1,40}?)(?:\s+(?:now|today|right now|currently|at the moment))?\s*[?.!]*$`, 'iu');
export function officeIn(query: string): { post: string; place: string } | null {
  const m = ASKED.exec(query.trim()); if (!m) return null; const place = m[2]!.replace(/\.$/, '').trim();
  return { post: m[1]!.toLowerCase(), place: SHORT[place.toLowerCase()] ?? place };
}
type Snak = { datavalue?: { value?: { id?: string; time?: string; precision?: number } } };
type Claim = { rank: string; mainsnak: Snak; qualifiers?: Record<string, Snak[]> };
const api = 'https://www.wikidata.org/w/api.php?format=json&';
const claims = async (id: string, p: string) => ((await grabWiki<{ claims?: Record<string, Claim[]> }>(`${api}${new URLSearchParams({ action: 'wbgetclaims', entity: id, property: p })}`))?.claims?.[p] ?? []).filter((c) => c.rank !== 'deprecated');
const idOf = (c: Claim | undefined) => c?.mainsnak.datavalue?.value?.id;
/** The one record that is in force: the preferred one, or the only one without a last day. An elected successor who has not started yet does not count. */
function open(all: Claim[], now: number): Claim | null {
  const time = (c: Claim, p: string) => { const t = c.qualifiers?.[p]?.[0]?.datavalue?.value?.time; return t ? Date.parse(t.slice(1).replace(/-00/g, '-01')) : null; }, live = all.filter((c) => idOf(c) && !((time(c, 'P580') ?? 0) > now) && !(c.qualifiers?.P582 && !((time(c, 'P582') ?? 0) > now))), best = live.filter((c) => c.rank === 'preferred'), left = best.length ? best : live; return left.length === 1 ? left[0]! : null;
}
const fits = (post: string, label: string) => new RegExp(post === 'king' || post === 'queen' || post === 'monarch' ? String.raw`\b(?:king|queen|monarch)\b` : post === 'premier' ? String.raw`\b(?:premier|prime minister)\b` : String.raw`\b${post}\b`, 'i').test(label) && !/\b(?:vice|deputy|former)\b/i.test(label);
export async function holderOf(q: { post: string; place: string }, now = Date.now()): Promise<{ name: string; title: string; url: string; text: string } | null> {
  const found = await grabWiki<{ search?: { id: string; label?: string; match?: { text?: string } }[] }>(`${api}${new URLSearchParams({ action: 'wbsearchentities', search: q.place, language: 'en', type: 'item', limit: '3' })}`), item = found?.search?.find((x) => /^Q\d+$/.test(x.id) && plain(x.match?.text ?? x.label ?? '') === plain(q.place)); if (!item) return null;
  // P35 and P1906: head of state and the name of that office. P6 and P1313: head of government.
  const [state, stateOffice, gov, govOffice] = await Promise.all(['P35', 'P1906', 'P6', 'P1313'].map((p) => claims(item.id, p))), pairs = [{ who: open(state!, now), office: open(stateOffice!, now), kind: 'head of state' }, { who: open(gov!, now), office: open(govOffice!, now), kind: 'head of government' }].filter((x) => x.who);
  const ids = [...new Set(pairs.flatMap((x) => [idOf(x.who!), idOf(x.office ?? undefined)]).filter((x): x is string => !!x))]; if (!ids.length) return null;
  const names = (await grabWiki<{ entities?: Record<string, { labels?: { en?: { value: string }; mul?: { value: string } } }> }>(`${api}${new URLSearchParams({ action: 'wbgetentities', ids: ids.join('|'), props: 'labels', languages: 'en|mul' })}`))?.entities ?? {}, label = (id: string | undefined) => (id ? names[id]?.labels?.en?.value ?? names[id]?.labels?.mul?.value ?? null : null);
  const hit = pairs.find((x) => x.kind === q.post || fits(q.post, label(idOf(x.office ?? undefined)) ?? '')), name = label(idOf(hit?.who ?? undefined)); if (!hit || !name) return null;
  const office = label(idOf(hit.office ?? undefined)) ?? `${hit.kind} of ${q.place}`, start = hit.who!.qualifiers?.P580?.[0]?.datavalue?.value, day = start?.time && /^\+\d{4}/.test(start.time) ? start.time.slice(1, start.precision === 11 ? 11 : start.precision === 10 ? 8 : 5) : null, url = `https://www.wikidata.org/wiki/${item.id}`;
  return { name, title: `${item.label ?? q.place}: ${hit.kind}`, url, text: `${name} is the ${office.replace(/^the /i, '')}${day ? `, in office since ${day}` : ''}. This is the record in force in Wikidata (CC0), read on ${new Date(now).toISOString().slice(0, 10)}. A change of the last hours can still be missing.` };
}

const PRIZES: [RegExp, string][] = [[/\bphysics\b/i, 'phy'], [/\bchemistry\b/i, 'che'], [/\b(?:medicine|physiology)\b/i, 'med'], [/\bliterature\b/i, 'lit'], [/\bpeace\b/i, 'pea'], [/\beconom(?:ics?|ic sciences)\b/i, 'eco']];
/** "Who won the 2026 Nobel Prize in Physics?": the field and the year. Without a year or with two fields this is another question. */
export function nobelIn(query: string): { field: string; year: number } | null {
  if (!/\bnobel\b/i.test(query) || !/\b(?:who|winners?|won|laureates?|awarded|recipients?|received|goes|went)\b/i.test(query) || /\b(?:nominat\w*|nominees?|why|refus\w*|declin\w*|how much|speech|lecture|snub\w*|not)\b/i.test(query)) return null;
  const f = PRIZES.filter(([re]) => re.test(query)), y = [...new Set(query.match(/\b(?:19|20)\d\d\b/g) ?? [])]; return f.length === 1 && y.length === 1 ? { field: f[0]![1], year: Number(y[0]) } : null;
}
type Prize = { nobelPrizes?: { awardYear: string; categoryFullName?: { en?: string }; dateAwarded?: string; topMotivation?: { en?: string }; laureates?: { knownName?: { en?: string }; orgName?: { en?: string }; portion?: string; motivation?: { en?: string } }[] }[] };
/** The register of the Nobel Foundation (CC0). */
export async function nobelOf(q: { field: string; year: number }): Promise<{ name: string; title: string; url: string; text: string; from: string } | null> {
  const r = await grabJson<Prize>(`https://api.nobelprize.org/2.1/nobelPrizes?nobelPrizeYear=${q.year}&nobelPrizeCategory=${q.field}`, {}, 7, 1), p = r?.nobelPrizes?.find((x) => x.awardYear === String(q.year)); if (!p) return null;
  const who = (p.laureates ?? []).flatMap((l) => { const name = l.knownName?.en ?? l.orgName?.en; return name ? [{ name, share: l.portion ?? '1', why: l.motivation?.en ?? '' }] : []; }), prize = p.categoryFullName?.en ?? 'The Nobel Prize', path = { phy: 'physics', che: 'chemistry', med: 'medicine', lit: 'literature', pea: 'peace', eco: 'economic-sciences' }[q.field], url = `https://www.nobelprize.org/prizes/${path}/${q.year}/summary/`;
  if (!who.length) return { name: '', title: `${prize} ${q.year}`, url, from: 'nobelprize.org', text: `${prize} ${q.year} has no winner in the register of the Nobel Foundation: ${p.topMotivation?.en ?? 'it was not awarded, or not yet'}.` };
  const reasons = [...new Set(who.map((w) => w.why))];
  return { name: who[0]!.name, title: `${prize} ${q.year}`, url, from: 'nobelprize.org', text: `${prize} ${q.year} went to ${reasons.length === 1 ? `${list(who.map((w) => w.name))} "${reasons[0]}"` : list(reasons.map((why) => `${list(who.filter((w) => w.why === why).map((w) => w.name))} "${why}"`))}.${p.dateAwarded ? ` It was announced on ${p.dateAwarded}.` : ''}` };
}
