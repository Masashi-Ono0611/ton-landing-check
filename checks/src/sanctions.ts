import { InputError, clean, type Answer } from './errors.ts';

/** l: list, i: id on that list, t: person, entity, vessel or aircraft, n: names, g: programme, b: birth date, w: wallets. */
export type Entry = { l: 'SDN' | 'OFAC-other' | 'UN' | 'UK' | 'EU'; i: string; t: 'p' | 'e' | 'v' | 'a'; n: string[]; g: string; b?: string; w?: string[] };
export type Lists = { read: string; dates: Record<Entry['l'], string>; entries: Entry[] };

const TITLE: Record<Entry['l'], string> = { SDN: 'the OFAC SDN list', 'OFAC-other': "OFAC's other lists (non-SDN)", UN: 'the UN Security Council list', UK: 'the UK Sanctions List', EU: 'the EU consolidated list' };
const NAME: Record<Entry['l'], string> = { SDN: 'OFAC SDN', 'OFAC-other': 'OFAC non-SDN', UN: 'UN Security Council', UK: 'UK Sanctions List', EU: 'EU consolidated list' };
const KIND = { p: 'person', e: 'organisation', v: 'ship', a: 'aircraft' };
const FORMS = new Set('llc ltd limited inc incorporated co company corp corporation plc sa ag gmbh jsc pjsc ojsc cjsc pao ooo oao zao ao bv nv srl spa sarl fze fzc fzco pte pty kk kg as ab oy the of and for de la el al bin ibn mr mrs ms dr'.split(' '));
const MAX_AGE_DAYS = 7;
/** Every word of a name, with nothing left out, to see if two names are really written the same. */
const full = (s: string) => fold(s).split(/[^\p{L}\p{N}]+/u).filter(Boolean);
const within = (a: string[], b: string[]) => { const left = [...b]; return a.every((w) => { const i = left.indexOf(w); if (i < 0) return false; left.splice(i, 1); return true; }); };

const fold = (s: string) => s.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/ı/g, 'i').replace(/ß/g, 'ss').replace(/ø/g, 'o').replace(/ł/g, 'l').replace(/['’`ʼ.]/g, '');
/** Words that carry the name. Legal forms and small words go, unless nothing else is left. */
export function words(s: string): string[] {
  const all = fold(s).split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  const kept = all.filter((w) => !FORMS.has(w));
  return [...new Set(kept.length ? kept : all)];
}

/**
 * The consonants of a word. Arabic, Persian and Russian names have no single spelling in Latin letters, and most of the
 * difference is in the vowels: Hezbollah, Hizballah and Hizbullah are one name. Our first version said "no match" for Hezbollah.
 */
export const bones = (w: string) => w.replace(/ph/g, 'f').replace(/kh/g, 'h').replace(/([dgt])h/g, '$1').replace(/ck|q|c(?!h)/g, 'k').replace(/x/g, 'ks').replace(/w/g, 'v')
  .replace(/(.)\1+/g, '$1').replace(/([aeiou])h$/, '$1').replace(/^[aeiouy]/, 'a').replace(/(?!^)[aeiouy]/g, '').replace(/(.)\1+/g, '$1');

/** Jaro-Winkler, 0 to 1. */
export function near(a: string, b: string): number {
  if (a === b) return 1;
  const reach = Math.max(0, Math.floor(Math.max(a.length, b.length) / 2) - 1);
  const used = new Array<boolean>(b.length).fill(false), hits: string[] = [];
  for (let i = 0; i < a.length; i++) for (let j = Math.max(0, i - reach); j < Math.min(b.length, i + reach + 1); j++) if (!used[j] && a[i] === b[j]) { used[j] = true; hits.push(a[i]!); break; }
  if (!hits.length) return 0;
  const other = [...b].filter((_, j) => used[j]);
  const swaps = hits.filter((c, i) => c !== other[i]).length / 2;
  const m = hits.length, jaro = (m / a.length + m / b.length + (m - swaps) / m) / 3;
  let p = 0;
  while (p < 4 && a[p] && a[p] === b[p]) p++;
  return jaro + p * 0.1 * (1 - jaro);
}

type Name = { e: Entry; text: string; w: string[] };
type Index = { names: Name[]; by: Map<string, number[]>; bones: Map<string, string[]>; /** How many entries use a word. */ uses: Map<string, number>; wallets: Map<string, Entry[]> };
const built = new WeakMap<Lists, Index>();
function index(lists: Lists): Index {
  const old = built.get(lists);
  if (old) return old;
  const x: Index = { names: [], by: new Map(), bones: new Map(), uses: new Map(), wallets: new Map() };
  for (const e of lists.entries) {
    for (const text of e.n) {
      const w = words(text), at = x.names.push({ e, text, w }) - 1;
      for (const t of w) { const l = x.by.get(t); if (l) l.push(at); else x.by.set(t, [at]); }
    }
    for (const k of e.w ?? []) { const key = walletKey(k); x.wallets.set(key, [...(x.wallets.get(key) ?? []), e]); }
  }
  for (const w of x.by.keys()) if (w.length >= 5) { const b = bones(w), l = x.bones.get(b); if (l) l.push(w); else x.bones.set(b, [w]); }
  for (const [w, at] of x.by) x.uses.set(w, new Set(at.map((i) => x.names[i]!.e)).size);
  built.set(lists, x);
  return x;
}
const BECH = /^(bc1|ltc1)[a-z0-9]{20,90}$|^(BC1|LTC1)[A-Z0-9]{20,90}$/;
const walletKey = (s: string) => (/^0x/i.test(s) || BECH.test(s) ? s.toLowerCase() : s);
/** 'yes' for formats that nothing else uses. 'maybe' for long mixed text, which can also be a name written in one word. */
export const isWallet = (s: string): 'yes' | 'maybe' | 'no' => (/^0x[0-9a-fA-F]{40}$/.test(s) || BECH.test(s) || /^T[1-9A-HJ-NP-Za-km-z]{33}$/.test(s) || /^[13][1-9A-HJ-NP-Za-km-z]{25,34}$/.test(s) ? 'yes' : /^(?=.*\d)(?=.*[a-z])(?=.*[A-Z])[A-Za-z0-9_-]{26,110}$/.test(s) ? 'maybe' : 'no');

const SPELLING = 0.93;
export type Hit = { entry: Entry; name: string; level: 'same' | 'close' | 'partial'; score: number; /** The words asked are how people usually write this longer name. */ usual: boolean };

export function find(text: string, lists: Lists): Hit[] {
  const x = index(lists), q = words(text);
  const total = x.names.length;
  const weight = (w: string) => Math.log(1 + total / (1 + (x.by.get(w)?.length ?? 0)));
  // For each word asked, the listed words that equal it or are spelled almost like it.
  const like = q.map((w) => {
    const m = new Map<string, number>();
    if (x.by.has(w)) m.set(w, 1);
    if (w.length >= 4) for (const k of x.by.keys()) if (Math.abs(k.length - w.length) <= 2 && k !== w && k.length >= 4) { const s = near(w, k); if (s >= 0.91) m.set(k, s); }
    // Short names need four consonants. With three, unrelated names look alike: "Garcia" and "Grace".
    const b = bones(w);
    if (w.length >= 5 && b.length >= (q.length <= 2 ? 4 : 3)) for (const k of x.bones.get(b) ?? []) if (Math.abs(k.length - w.length) <= 2 && !((m.get(k) ?? 0) > SPELLING)) m.set(k, SPELLING);
    return m;
  });
  const sums = new Map<number, { got: number; exact: number; used: Set<string> }>();
  q.forEach((w, i) => {
    const best = new Map<number, [number, string]>();
    for (const [k, s] of like[i]!) for (const at of x.by.get(k)!) if (s > (best.get(at)?.[0] ?? 0)) best.set(at, [s, k]);
    for (const [at, [s, k]] of best) {
      const o = sums.get(at) ?? { got: 0, exact: 0, used: new Set<string>() };
      if (o.used.has(k)) continue;
      o.used.add(k); o.got += weight(w) * s; if (s === 1) o.exact++;
      sums.set(at, o);
    }
  });
  // "Ramzan Kadyrov" leaves out the father's name, "Nicolas Maduro" the second family name. "Maria Garcia" is a part of several such names, and says nothing.
  const usual = (n: Name, used: Set<string>) => {
    if (used.size < 2) return false;
    const [a, b] = n.text.split(','), family = words(a!), given = b ? words(b) : [];
    const ends = b ? [family[0], given[0]] : [family[0], family.at(-1)];
    const both = ends.filter((w) => w !== undefined && used.has(w)).length;
    return both > 0 && Math.min(...[...used].map((w) => x.uses.get(w)!)) <= (both === 2 ? 25 : 8);
  };
  const whole = full(text);
  const asked = q.reduce((s, w) => s + weight(w), 0);
  const top = new Map<Entry, Hit>();
  for (const [at, o] of sums) {
    const n = x.names[at]!;
    const cover = o.got / asked, back = [...o.used].reduce((s, w) => s + weight(w), 0) / n.w.reduce((s, w) => s + weight(w), 0);
    const allExact = o.exact === q.length;
    let level: Hit['level'] | null = null;
    const listed = full(n.text);
    // "Example Ltd" is not "Example GmbH". Leaving the legal form out is fine, changing it is not.
    // One word alone: "Kraken" is not "Krakern". Two letters in the wrong order are a typing error.
    const letters = (w: string) => [...bones(w)].sort().join('');
    const other = q.length === 1 && !allExact && [...o.used].some((k) => letters(k) !== letters(q[0]!));
    if (other) level = 'partial';
    else if (allExact && o.used.size === n.w.length) level = within(whole, listed) && listed.every((w) => whole.includes(w) || FORMS.has(w)) ? 'same' : 'close';
    else if (allExact && (q.length >= 2 ? n.e.t === 'p' || back >= 0.5 : back >= 0.8)) level = 'close';
    else if (cover >= 0.9 && back >= (o.exact ? 0.6 : 0.9) && o.used.size === q.length && (q.length >= 2 || back >= 0.9)) level = 'close';
    else if (allExact || (cover >= 0.75 && back >= 0.6 && o.used.size >= 2)) level = 'partial';
    if (!level) continue;
    const score = (cover + Math.min(1, back)) / 2, old = top.get(n.e), rank = { same: 3, close: 2, partial: 1 };
    if (!old || rank[level] > rank[old.level] || (level === old.level && score > old.score)) top.set(n.e, { entry: n.e, name: n.text, level, score, usual: usual(n, o.used) });
  }
  const rank = { same: 3, close: 2, partial: 1 };
  return [...top.values()].sort((a, b) => rank[b.level] - rank[a.level] || b.score - a.score);
}

export function sanctions(q: { name: string; list: string; question?: string }, lists: Lists, now: number): Answer {
  const text = q.name.trim();
  if (!text) throw new InputError('Give "name": a person, a company, a ship or a wallet address.');
  if (text.length > 200) throw new InputError('"name" is too long.');
  // In a whole question only the names of lists count, and "tell us" is not the USA.
  const from = q.list.trim() || q.question || '', at = from.toLowerCase().indexOf(text.toLowerCase());
  const whole = !q.list.trim() || from.split(/\s+/).length > 6 || (from.length > text.length && at >= 0), given = whole && at >= 0 ? `${from.slice(0, at)} ${from.slice(at + text.length)}` : from;
  const want = (whole ? [...given.replace(/\b(?:hm|his majesty'?s) treasury/gi, 'HMT').replace(/\b(U)\.(S|N|K)\./g, '$1$2').matchAll(/\b(?:US|UN|UK|EU|(?:non[- ]?)?SDN|SSI|(?:united) (?:states|nations|kingdom)|ofac(?:[- ](?:other|consolidated))?|ofsi|hmt|unsc|european union|security council|treasury|entity list|seco|swiss|switzerland|dfat|australian?|canadian?|sema|japan(?:ese)?|interpol|world bank)\b/gi)].map((m) => m[0]).filter((m) => m !== 'us').join(' ') : from).toLowerCase().replace(/\b(hm|his majesty'?s) treasury/g, 'hmt').replace(/\b(u)\.(s|n|k)\.(a\.)?/g, '$1$2').replace(/\be\.u\./g, 'eu').replace(/ofac[- ]other/g, 'non-sdn');
  const all: Entry['l'][] = ['SDN', 'OFAC-other', 'UN', 'UK', 'EU'];
  // "Consolidated" is a word of the EU and the UN as well.
  const other = /non[- ]?sdn|\bssi\b|sectoral/.test(want) || (/consolidated/.test(want) && /ofac|\bus\b|usa|treasury|united states/.test(want) && !/\beu\b|europ|\bun\b|united nations|\buk\b|brit/.test(want)), sdn = /sdn|specially designated/.test(want.replace(/non[- ]?sdn/g, ''));
  const picks: Entry['l'][] = [...(sdn || (!other && /ofac|\bus\b|usa|treasury|united states/.test(want)) ? ['SDN' as const] : []), ...(other || (!sdn && /ofac|\bus\b|usa|treasury|united states/.test(want)) ? ['OFAC-other' as const] : []), ...(/\bun(sc)?\b|united nations|security council/.test(want) ? ['UN' as const] : []), ...(/\buk\b|ofsi|hmt|brit|united kingdom/.test(want) ? ['UK' as const] : []), ...(/\beu\b|europ/.test(want) ? ['EU' as const] : [])];
  const shown = picks.length ? picks : all;
  const age = Math.floor((now - Date.parse(lists.read)) / 86_400_000);
  const stale = now - Date.parse(lists.read) > MAX_AGE_DAYS * 86_400_000;
  const dates = shown.map((l) => `${TITLE[l]} of ${lists.dates[l]}`).join(', ');
  const missing = picks.length ? '' : ' Other national lists were not searched.';
  const base = { query: clean(text, 100), lists_searched: shown.map((l) => NAME[l]), list_dates: Object.fromEntries(shown.map((l) => [NAME[l], lists.dates[l]])), lists_read: lists.read, source: 'files published by OFAC, the UN Security Council, the EU and the UK government', as_of: new Date(now).toISOString() };
  const asked = clean(text, 100);
  const narrow = shown.includes('EU') ? ' The EU list holds asset freezes. EU limits on trade or loans with a company are in other texts.' : '';
  const row = (e: Entry, name: string, level: string) => ({ list: NAME[e.l], id: e.i, name: clean(name, 100), listed_as: clean(e.n[0]!, 100), type: KIND[e.t], programme: e.g, birth: e.b ?? null, match: level });

  const wallet = isWallet(text);
  const any = /^(?:all|any|every|the|and|or|of|sanctions?|consolidated|global|international|major|official|lists?|watchlists?|[\s,&/-])*$/.test(want);
  // Every word must be one that is known here. What is left over names a list that is not held.
  const left = want.replace(/non[- ]?sdn|specially designated( nationals)?|blocked persons?|united (states|nations|kingdom)|security council|european (union|commission)|asset freezes?/g, ' ')
    .split(/[^\p{L}\p{N}]+/u).filter((w) => w && !/^(ofac|sdn|us|usa|treasury|department|un|unsc|uk|ofsi|hmt|brit(ish|ain)|eu|europe(an)?|all|any|every|the|and|or|of|by|in|for|on|sanctions?|sanctioned|consolidated|global|international|major|official|financial|targets?|government|council|names?|entit(y|ies)|individuals?|persons?|lists?|watchlists?|screening|programs?|programmes?)$/.test(w));
  // The Entity List belongs to another US office. SSI is a part of the non-SDN file that is not marked here.
  const only = left.length > 0 || /\bentity list/.test(want);
  const aside = only ? 'Not checked against the list you named, because it is not held here. On the lists that are held: ' : '';
  const absent = shown.some((l) => !lists.dates[l]);
  const unsure = stale || only || absent;
  const old = stale ? ` The lists were last read ${age} days ago, so this may have changed.` : '';
  const gap = only ? '' : absent ? ' One of these lists could not be loaded, so this is no full answer.' : '';
  if (only && !picks.length) return { ...base, lists_searched: [], list_dates: {}, status: 'undetermined', listed: null, matched: null, lists: [], matches: [], match_score: null, answer: `Not checked: the list you named is not held here. This service holds ${all.map((l) => TITLE[l]).join(', ')}. Leave "list" empty to search those.` };
  // An odd name can have the form of an address. If a list has it as a name, the name counts.
  const named = wallet === 'yes' && words(text).length > 0 && find(text, lists).some((h) => h.level === 'same' && shown.includes(h.entry.l));
  if (wallet !== 'no') {
    const hits = (index(lists).wallets.get(walletKey(text)) ?? []).filter((e) => shown.includes(e.l));
    if (hits.length) return { ...base, status: only ? 'undetermined' : 'listed', listed: unsure ? null : true, matches: hits.map((e) => row(e, e.n[0]!, 'wallet')), matched: only ? null : true, lists: [...new Set(hits.map((e) => NAME[e.l]))], match_score: only ? null : 1, answer: `${only ? `${aside}this` : 'Yes: this'} wallet address is on ${TITLE[hits[0]!.l]}, under ${clean(hits[0]!.n[0]!, 80)} (${hits[0]!.g}). An address match is exact, unlike a name match.${old}${gap} Searched: ${dates}.` };
    if (wallet === 'yes' && !named && !shown.some((l) => l === 'SDN' || l === 'OFAC-other')) return { ...base, status: 'undetermined', listed: null, matched: null, lists: [], matches: [], match_score: null, answer: `Not checked: ${dates} ${shown.length > 1 ? 'name' : 'names'} no wallet addresses that can be searched here. Only OFAC does. Leave "list" empty to search the OFAC lists.` };
    if (wallet === 'yes' && !named) return { ...base, status: unsure ? 'undetermined' : 'not_listed', listed: unsure ? null : false, matched: unsure ? null : false, lists: [], matches: [], match_score: unsure ? null : 0, answer: `${aside}${only ? 'this' : 'This'} wallet address is not one of the addresses that the lists name.${old}${gap} That does not clear it: only OFAC names wallets here, and a listed person can open a new wallet at any time. Payments to and from the address were not checked. Searched: ${dates}.` };
  }
  if (!words(text).length) throw new InputError('"name" has no letters.');
  const hits = find(text, lists).filter((h) => shown.includes(h.entry.l));
  const strong = hits.filter((h) => h.level !== 'partial');
  if (!strong.length && /\p{L}/u.test(text) && !/\p{Script=Latin}/u.test(text)) return { ...base, status: 'undetermined', listed: null, matched: null, lists: [], matches: [], match_score: null, answer: 'Not checked: most names on the lists are in Latin letters, and this name is in another script. Send the usual Latin spelling. One name can have several, so try each.' };
  const sure = strong.filter((h) => h.level === 'same');
  // When it is not clear that this is the same name, the birth date of the other person is left out.
  const matches = strong.slice(0, 8).map((h) => ({ ...row(h.entry, h.name, h.level), ...(h.level === 'same' || h.score >= 0.85 || h.usual ? {} : { birth: null }) }));
  const one = (h: Hit) => `${clean(h.entry.n[0]!, 80)}${h.name !== h.entry.n[0] ? ` (also "${clean(h.name, 60)}")` : ''}, ${/^[ao]/.test(KIND[h.entry.t]) ? 'an' : 'a'} ${KIND[h.entry.t]} on ${TITLE[h.entry.l]}${h.entry.g ? ` under ${h.entry.g}` : ''}${h.entry.b && (h.level === 'same' || h.score >= 0.85 || h.usual) ? `, born ${h.entry.b}` : ''}`;
  const best = (sure.length ? sure : [...strong].sort((a, b) => Number(b.usual) - Number(a.usual)))[0];
  if (best) {
    const firm = strong.filter((h) => h.level === 'same' || h.score >= 0.85 || h.usual), seen = [...new Set((firm.length ? firm : strong).map((h) => h.entry.l))];
    const people = best.entry.t === 'p';
    // "Maria Garcia" is a part of "GAXIOLA GARCIA, Maria Elena", and of many names that are on no list.
    const loose = !sure.length && best.score < 0.85 && !strong.some((h) => h.usual);
    const exact = [...new Set(sure.map((h) => h.entry.l))], almost = seen.filter((l) => !exact.includes(l)), names = (l: Entry['l'][]) => l.map((x) => TITLE[x]).join(', ').replace(/, ([^,]+)$/, ' and $1');
    const where = names(seen), have = seen.length > 1 ? 'have' : 'has';
    const lead = loose ? `Not clear: ${where} ${have} a longer name that contains "${asked}", but nothing shows that it is the same one.`
      : sure.length ? `Yes, "${asked}" is on ${names(exact)}.${almost.length ? ` ${names(almost)[0]!.toUpperCase()}${names(almost).slice(1)} ${almost.length > 1 ? 'have' : 'has'} a name in another spelling or a longer form.` : ''}` : `Yes, "${asked}" matches a name on ${where} in another spelling or a longer form.`;
    return { ...base, status: only ? 'undetermined' : sure.length ? 'name_listed' : 'similar_name_listed', listed: sure.length && !unsure ? true : null, matched: only || loose ? null : true, identity_confirmed: false, lists: seen.map((l) => NAME[l]), matches, match_score: only ? null : sure.length ? 1 : Math.round(best.score * 100) / 100,
      limits: `${people ? 'Many people share a name. Compare the birth date and the nationality.' : 'Compare the country and the registration number.'} Searched: ${dates}.${missing}${narrow}`,
      answer: `${aside}${lead} The entry is ${one(best)}.${strong.length > 1 ? ` ${strong.length} entries match in all.` : ''}${people && !loose ? ' The name matches; compare the birth date to be sure of the person.' : ''}${seen.every((l) => l === 'OFAC-other') ? " OFAC's non-SDN lists restrict some dealings only. They are not a full block." : ''}${old}${gap}` };
  }
  const partial = hits.slice(0, 3).map((h) => ({ list: NAME[h.entry.l], id: h.entry.i, name: clean(h.name, 100) })); // no birth date: this is another person
  return { ...base, status: unsure ? 'undetermined' : 'no_match', listed: unsure ? null : false, matched: unsure ? null : false, lists: [], matches, partly_alike: partial, match_score: unsure ? null : 0,
    limits: `A company can be blocked without being named, because a listed person owns half of it. Searched: ${dates}.${missing}${narrow}`,
    answer: `${aside || (unsure ? 'Not clear: ' : 'No: ')}"${asked}" does not match any entry on ${shown.map((l) => TITLE[l]).join(', ').replace(/, ([^,]+)$/, ' or $1')}.${old}${gap} This covers names only, not companies that a listed person owns.` };
}
