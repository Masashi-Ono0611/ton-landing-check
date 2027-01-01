// Builds yaml/lists.json from the lists that OFAC, the UN, the EU and the UK publish.
// Usage: node scripts/lists.ts
import { readFileSync, writeFileSync } from 'node:fs';
import type { Entry, Lists } from '../src/sanctions.ts';

const get = async (url: string) => {
  const res = await fetch(url, { headers: { 'user-agent': 'false-green/0.1 (list builder)' }, signal: AbortSignal.timeout(90_000) });
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  return { text: await res.text(), changed: res.headers.get('last-modified') };
};
/** CSV with quotes, commas and line breaks inside a field. */
function csv(text: string, mark = ','): string[][] {
  const rows: string[][] = [];
  let row: string[] = [], field = '', quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!;
    if (quoted) { if (c !== '"') field += c; else if (text[i + 1] === '"') { field += '"'; i++; } else quoted = false; }
    else if (c === '"' && !field) quoted = true; // a quote inside a plain field is only a character
    else if (c === mark) { row.push(field.trim()); field = ''; }
    else if (c === '\n') { row.push(field.trim()); rows.push(row); row = []; field = ''; }
    else if (c !== '\r') field += c;
  }
  if (field || row.length) { row.push(field.trim()); rows.push(row); }
  return rows.filter((r) => r.length > 1);
}
const none = (s?: string) => (!s || s === '-0-' ? '' : s);
const day = (s: string | null) => { const t = Date.parse(/:/.test(s ?? '') ? s! : `${s} UTC`); if (Number.isNaN(t)) throw new Error(`No date in "${s}".`); return new Date(t).toISOString().slice(0, 10); };

const OFAC = 'https://sanctionslistservice.ofac.treas.gov/api/PublicationPreview/exports';
async function ofac(prim: string, alt: string, comments: string, list: Entry['l']) {
  const [p, a, c] = await Promise.all([prim, alt, comments].map((f) => get(`${OFAC}/${f}.CSV`)));
  const enough = { SDN: [15_000, 15_000, 20], 'OFAC-other': [300, 300, 0], UN: [], UK: [], EU: [] }[list];
  [p, a, c].forEach((f, i) => { const n = csv(f!.text).length; if (n < enough[i]!) throw new Error(`${[prim, alt, comments][i]} has only ${n} rows.`); });
  const alts = new Map<string, string[]>(), notes = new Map<string, string>();
  for (const r of csv(a!.text)) if (none(r[3])) alts.set(r[0]!, [...(alts.get(r[0]!) ?? []), r[3]!]);
  for (const r of csv(c!.text)) notes.set(r[0]!, `${notes.get(r[0]!) ?? ''}${none(r[1])}`);
  const out = csv(p!.text).filter((r) => none(r[1])).map((r): Entry => {
    const note = `${none(r[11])}${notes.get(r[0]!) ?? ''}`;
    const kind = none(r[2]);
    const birth = note.match(/\bDOB ([^;.]+)/)?.[1]?.trim();
    const place = note.match(/\b(?:alt\. )?POB ([^;]+?)(?:;|\.?$)/)?.[1]?.trim(), land = note.match(/\b(?:nationality|citizen) ([^;.]+)/)?.[1]?.trim();
    const wallets = [...note.matchAll(/Digital Currency Address - \w+ ([A-Za-z0-9]{20,120})/g)].map((m) => m[1]!);
    return { l: list, i: r[0]!, t: kind === 'individual' ? 'p' : kind === 'vessel' ? 'v' : kind === 'aircraft' ? 'a' : 'e', n: [...new Set([r[1]!, ...(alts.get(r[0]!) ?? [])])], g: none(r[3]).replace(/\] \[/g, ', '), ...(birth ? { b: birth } : {}), ...(kind === 'individual' && place ? { p: place } : {}), ...(kind === 'individual' && land ? { c: land } : {}), ...(wallets.length ? { w: [...new Set(wallets)] } : {}) };
  });
  return { entries: out, date: day(p!.changed) };
}
const xml = (s: string, tag: string) => s.match(new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`))?.[1]?.replace(/&amp;/g, '&').replace(/&apos;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/\s+/g, ' ').trim() ?? '';
async function un() {
  const { text } = await get('https://scsanctions.un.org/resources/xml/en/consolidated.xml');
  const entries = [...text.matchAll(/<(INDIVIDUAL|ENTITY)>([\s\S]*?)<\/\1>/g)].map(([, kind, b]): Entry => {
    const main = ['FIRST_NAME', 'SECOND_NAME', 'THIRD_NAME', 'FOURTH_NAME'].map((k) => xml(b!, k)).filter(Boolean).join(' ');
    const also = [...b!.matchAll(/<ALIAS_NAME>([\s\S]*?)<\/ALIAS_NAME>/g)].map((m) => xml(m[0], 'ALIAS_NAME')).filter(Boolean);
    const birth = xml(b!, 'DATE') || xml(b!, 'YEAR');
    const at = xml(b!, 'INDIVIDUAL_PLACE_OF_BIRTH'), place = ['CITY', 'STATE_PROVINCE', 'COUNTRY'].map((k) => xml(at, k)).filter(Boolean).join(', '), land = xml(xml(b!, 'NATIONALITY'), 'VALUE');
    return { l: 'UN', i: xml(b!, 'REFERENCE_NUMBER'), t: kind === 'INDIVIDUAL' ? 'p' : 'e', n: [...new Set([main, ...also])].filter(Boolean), g: xml(b!, 'UN_LIST_TYPE'), ...(kind === 'INDIVIDUAL' && birth ? { b: birth } : {}), ...(kind === 'INDIVIDUAL' && place ? { p: place } : {}), ...(kind === 'INDIVIDUAL' && land ? { c: land } : {}) };
  });
  return { entries, date: day(text.match(/dateGenerated="([^"]+)"/)?.[1] ?? null) };
}
async function uk() {
  const { text } = await get('https://sanctionslist.fcdo.gov.uk/docs/UK-Sanctions-List.csv');
  const rows = csv(text);
  const top = rows.findIndex((r) => r[0] === 'Last Updated');
  const col = (n: string) => { const i = rows[top]!.indexOf(n); if (i < 0) throw new Error(`The UK list has no column "${n}".`); return i; };
  const at = { id: col('Unique ID'), regime: col('Regime Name'), kind: col('Designation Type'), dob: col('D.O.B'), town: col('Town of birth'), land: col('Country of birth'), nation: col('Nationality(/ies)'), names: ['Name 1', 'Name 2', 'Name 3', 'Name 4', 'Name 5', 'Name 6'].map(col) };
  const by = new Map<string, Entry>();
  for (const r of rows.slice(top + 1)) {
    const name = at.names.map((i) => r[i]).filter(Boolean).join(' ');
    if (!r[at.id] || !name) continue;
    const kind = r[at.kind] ?? '';
    const e: Entry = by.get(r[at.id]!) ?? { l: 'UK', i: r[at.id]!, t: /individual/i.test(kind) ? 'p' : /ship/i.test(kind) ? 'v' : 'e', n: [], g: (r[at.regime] ?? '').replace(/^The /, '').replace(/ \(Sanctions\).*$/, '') };
    if (!e.n.includes(name)) e.n.push(name);
    if (r[at.dob] && !e.b) e.b = r[at.dob];
    if (e.t === 'p') { const place = [r[at.town], r[at.land]].filter(Boolean).join(', '); if (place && !e.p) e.p = place; if (r[at.nation] && !e.c) e.c = r[at.nation]; }
    by.set(e.i, e);
  }
  return { entries: [...by.values()], date: day(text.match(/Report Date: ([^\r\n,]+)/)?.[1] ?? null) };
}

/** The European Commission publishes this address on data.europa.eu, with the token in it, for reuse under CC BY 4.0. */
async function eu() {
  const { text } = await get('https://webgate.ec.europa.eu/fsd/fsf/public/files/csvFullSanctionsList_1_1/content?token=dG9rZW4tMjAxNw');
  const rows = csv(text.replace(/^\ufeff/, ''), ';'), head = rows[0]!;
  const col = (n: string) => { const i = head.indexOf(n); if (i < 0) throw new Error(`The EU list has no column "${n}".`); return i; };
  const at = { date: col('fileGenerationDate'), id: col('Entity_EU_ReferenceNumber'), kind: col('Entity_SubjectType_ClassificationCode'), g: col('Entity_Regulation_Programme'), name: col('NameAlias_WholeName'), born: col('BirthDate_BirthDate'), year: col('BirthDate_Year'), city: col('BirthDate_City'), land: col('BirthDate_CountryDescription'), nation: col('Citizenship_CountryDescription') };
  if (rows.some((r) => r.length !== head.length)) throw new Error('The EU list has a broken row, so the download is not complete.');
  const by = new Map<string, Entry>();
  for (const r of rows.slice(1)) {
    if (!r[at.id]) continue;
    const e: Entry = by.get(r[at.id]!) ?? { l: 'EU', i: r[at.id]!, t: r[at.kind] === 'person' ? 'p' : 'e', n: [], g: r[at.g] ?? '' };
    const name = (r[at.name] ?? '').replace(/\s+/g, ' ').trim();
    if (name && !e.n.includes(name)) e.n.push(name);
    if (e.t === 'p') { const known = (v?: string) => (v && !/^unknown/i.test(v) ? v : ''), place = [known(r[at.city]), known(r[at.land])].filter(Boolean).join(', '); if (place && !e.p) e.p = place; if (known(r[at.nation]) && !e.c) e.c = r[at.nation]!; }
    if (!e.b && (r[at.born] || r[at.year])) e.b = r[at.born] || r[at.year]!;
    by.set(e.i, e);
  }
  const [d, m, y] = (rows[1]![at.date] ?? '').split('/');
  return { entries: [...by.values()].filter((e) => e.n.length), date: day(`${y}-${m}-${d}`) };
}

const lists_wallets = (e: Entry[]) => e.reduce((s, x) => s + (x.w?.length ?? 0), 0);
const before = JSON.parse(readFileSync(new URL('../yaml/lists.json', import.meta.url), 'utf8')) as Lists;
const [sdn, cons, u, k, x] = await Promise.all([ofac('SDN', 'ALT', 'SDN_COMMENTS', 'SDN'), ofac('CONS_PRIM', 'CONS_ALT', 'CONS_COMMENTS', 'OFAC-other'), un(), uk(), eu()]);
const size = { SDN: sdn.entries.length, 'OFAC-other': cons.entries.length, UN: u.entries.length, UK: k.entries.length, EU: x.entries.length };
const wallets = lists_wallets(sdn.entries), aliases = u.entries.filter((e) => e.n.length > 1).length;
if (wallets < 800 || aliases < 500) throw new Error(`A part is missing: ${wallets} wallets, ${aliases} UN entries with aliases.`);
// A short download must not turn into "not listed".
// One download of the EU file stopped at 6,343 of 8,009 entries without an error, so the limits are close to the real sizes.
if (size.SDN < 18_500 || size['OFAC-other'] < 440 || size.UN < 950 || size.UK < 6_000 || size.EU < 7_600) throw new Error(`A list is too short: ${JSON.stringify(size)}`);
// The EU does not say how many entries there are, so read it twice, and compare every list with the last one.
const again = await eu();
if (JSON.stringify(again) !== JSON.stringify(x)) throw new Error(`Two downloads of the EU list differ: ${x.entries.length} and ${again.entries.length} entries.`);
// An address or an alias can get lost while its entry stays, so those are compared as well.
const every = [...sdn.entries, ...cons.entries, ...u.entries, ...k.entries, ...x.entries], here = new Map(every.map((e) => [`${e.l} ${e.i}`, { n: new Set(e.n), w: new Set(e.w) }]));
const gone = before.entries.flatMap((e) => {
  const now = here.get(`${e.l} ${e.i}`), lost = now ? e.n.filter((v) => !now.n.has(v)).length + (e.w ?? []).filter((v) => !now.w.has(v)).length : -1;
  return lost ? [`${e.l} ${e.i}: ${lost < 0 ? 'the whole entry' : `${lost} names or addresses`}`] : [];
});
if (gone.length && !process.argv.includes('--removed-is-right')) {
  throw new Error(`${gone.length} entries are gone or lost something. Look them up, and if they were really taken off, run again with --removed-is-right:\n${gone.slice(0, 40).join('\n')}`);
}
const lists: Lists = { read: new Date().toISOString().slice(0, 10), dates: { SDN: sdn.date, 'OFAC-other': cons.date, UN: u.date, UK: k.date, EU: x.date }, entries: every };
const body = JSON.stringify(lists);
writeFileSync(new URL('../yaml/lists.json', import.meta.url), body);
console.log(size, lists.dates, `${(body.length / 1e6).toFixed(1)} MB`, 'wallets', wallets);
