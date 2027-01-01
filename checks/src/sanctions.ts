import { InputError, clean, type Answer } from './errors.ts';

/** l: list, i: id on that list, t: person, entity, vessel or aircraft, n: names, g: programme, b: birth date, p: place of birth, c: nationality, w: wallets. */
export type Entry = { l: 'SDN' | 'OFAC-other' | 'UN' | 'UK' | 'EU'; i: string; t: 'p' | 'e' | 'v' | 'a'; n: string[]; g: string; b?: string; p?: string; c?: string; w?: string[] };
export type Lists = { read: string; dates: Record<Entry['l'], string>; entries: Entry[] };

const TITLE: Record<Entry['l'], string> = { SDN: 'the OFAC SDN list', 'OFAC-other': "OFAC's other lists (non-SDN)", UN: 'the UN Security Council list', UK: 'the UK Sanctions List', EU: 'the EU consolidated list' };
const NAME: Record<Entry['l'], string> = { SDN: 'OFAC SDN', 'OFAC-other': 'OFAC non-SDN', UN: 'UN Security Council', UK: 'UK Sanctions List', EU: 'EU consolidated list' };
const KIND = { p: 'person', e: 'organisation', v: 'ship', a: 'aircraft' };
/** What a programme code stands for. The files hold the code, and a reader asks why somebody is listed. */
const MEANS: Record<string, string> = { 'RUSSIA-EO14024': 'harmful foreign activities of the Russian government', 'UKRAINE-EO13660': 'acts against the peace or the sovereignty of Ukraine', 'UKRAINE-EO13661': 'Russian officials and those who support them, over Ukraine', 'UKRAINE-EO13662': 'sectors of the Russian economy, over Ukraine', 'UKRAINE-EO13685': 'dealings with Crimea', SDGT: 'global terrorism', FTO: 'foreign terrorist organizations', SDNTK: 'drug trafficking', 'ILLICIT-DRUGS-EO14059': 'the trade in illicit drugs', NPWMD: 'the spread of weapons of mass destruction', GLOMAG: 'serious human rights abuse or corruption', MAGNIT: 'the Magnitsky Act, on human rights abuse in Russia', CYBER2: 'malicious cyber activities', 'ELECTION-EO13848': 'interference in US elections', TCO: 'transnational crime', 'IRAN-HR': 'human rights abuse in Iran',
  Somalia: 'the Al-Shabaab sanctions regime', UKR: 'acts against the territory and independence of Ukraine', TAQA: 'ISIL (Da\'esh) and Al-Qaida', HR: 'serious human rights abuse', TERR: 'terrorism', CHEM: 'chemical weapons', CYB: 'cyber attacks' };
const FORMS = new Set('llc ltd limited inc incorporated co company corp corporation plc sa ag gmbh jsc pjsc ojsc cjsc pao ooo oao zao ao bv nv srl spa sarl fze fzc fzco pte pty kk kg as ab oy the of and for de la el al bin ibn mr mrs ms dr'.split(' '));
const MAX_AGE_DAYS = 7;
/** Every word of a name, with nothing left out, to see if two names are really written the same. */
const full = (s: string) => shortForm(fold(s)).split(/[^\p{L}\p{N}]+/u).filter(Boolean);
const within = (a: string[], b: string[]) => { const left = [...b]; return a.every((w) => { const i = left.indexOf(w); if (i < 0) return false; left.splice(i, 1); return true; }); };

const fold = (s: string) => s.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/ı/g, 'i').replace(/ß/g, 'ss').replace(/ø/g, 'o').replace(/ł/g, 'l').replace(/['’`ʼ.]/g, '');
/** A legal form that is written out becomes its short form: "Gazprombank Joint Stock Company" is Gazprombank, and "joint" and "stock" are no part of the name. */
const shortForm = (s: string) => s.replace(/\b(?:(public|open|closed)[\s-]+)?joint[\s-]+stock[\s-]+(?:company|co|society)\b/g, (_, k?: string) => (k === 'public' ? 'pjsc' : k === 'open' ? 'ojsc' : k === 'closed' ? 'cjsc' : 'jsc')).replace(/\blimited[\s-]+liability[\s-]+company\b/g, 'llc').replace(/\bpublic[\s-]+limited[\s-]+company\b/g, 'plc');
/** Words that carry the name. Legal forms and small words go, unless nothing else is left. */
export function words(s: string): string[] {
  const all = shortForm(fold(s)).split(/[^\p{L}\p{N}]+/u).filter(Boolean);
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
  for (const w of x.by.keys()) if (w.length >= 4) { const b = bones(w), l = x.bones.get(b); if (l) l.push(w); else x.bones.set(b, [w]); }
  for (const [w, at] of x.by) x.uses.set(w, new Set(at.map((i) => x.names[i]!.e)).size);
  built.set(lists, x);
  return x;
}
const BECH = /^(bc1|ltc1)[a-z0-9]{20,90}$|^(BC1|LTC1)[A-Z0-9]{20,90}$/;
const walletKey = (s: string) => (/^0x/i.test(s) || BECH.test(s) ? s.toLowerCase() : s);
/** 'yes' for formats that nothing else uses. 'maybe' for long mixed text, which can also be a name written in one word. */
export const isWallet = (s: string): 'yes' | 'maybe' | 'no' => (/^0x[0-9a-fA-F]{40}$/.test(s) || BECH.test(s) || /^T[1-9A-HJ-NP-Za-km-z]{33}$/.test(s) || /^[13][1-9A-HJ-NP-Za-km-z]{25,34}$/.test(s) ? 'yes' : /^(?=.*\d)(?=.*[a-z])(?=.*[A-Z])[A-Za-z0-9_-]{26,110}$/.test(s) ? 'maybe' : 'no');

/** Letters that change places when a name is written in Latin letters. "Tina" and "Tony" differ by others. */
const SWAP = new Set(['ae', 'ei', 'ou', 'iy', 'vw', 'kq']);
const SPELLING = 0.93, VOWEL = 0.9201; // no other score has this value
/** Letters that stand for one sound in two ways of writing a foreign name: Gaddafi and Qadhafi, Prigozhin and Prigojin. A letter more or less is not that: Morgan is not Moran. */
const sound = (w: string) => bones(w.replace(/zh/g, 'j')).replace(/g/g, 'k').replace(/j/g, 'z');
export type Hit = { entry: Entry; name: string; level: 'same' | 'close' | 'partial'; score: number; /** The words asked are how people usually write this longer name. */ usual: boolean; /** A word differs by a consonant and the listed name has more words: [asked, listed]. This is another name until shown otherwise. */ weak?: [string, string] };

/** "Abdul Malik", "Abd al-Malik" and "Abdulmalik" are one given name, written in two words or in one. Gives the other ways to write it. */
export function otherWays(text: string): string[] {
  const one = text.replace(/\babd(?:[uea]l|oul|ool)?[\s-]+(?:(?:[uae]l)[\s-]+)?(?=\p{L}{3})/giu, 'Abdul'), two = text.replace(/\babd([uea]l|oul|ool)(?=\p{L}{4})/giu, 'Abdul ');
  return [one, two].filter((x) => x !== text);
}
export function find(text: string, lists: Lists): Hit[] {
  const first = findAs(text, lists), more = otherWays(text).flatMap((x) => {
    // "Abdullatif" looks almost like "Abdullah", and is another name: the joined word must have the same consonants as a word of the entry.
    const glued = words(x).filter((w) => /^abdul\p{L}{3}/u.test(w)).map(bones); return findAs(x, lists).filter((h) => !glued.length || words(h.name).some((w) => glued.includes(bones(w))));
  }); if (!more.length) return first;
  const rank = { same: 3, close: 2, partial: 1 }, best = new Map<Entry, Hit>();
  // A name in another spelling is close, and not the same letter by letter.
  for (const h of [...first, ...more.map((x) => (x.level === 'same' ? { ...x, level: 'close' as const } : x))]) { const old = best.get(h.entry); if (!old || rank[h.level] > rank[old.level] || rank[h.level] === rank[old.level] && Number(!h.weak) > Number(!old.weak)) best.set(h.entry, h); }
  return [...best.values()].sort((a, b) => rank[b.level] - rank[a.level] || Number(!!a.weak) - Number(!!b.weak) || b.score - a.score);
}
/** Does the entry write this word, or one almost like it, more than once? */
const repeats = (name: string, k: string): boolean => name.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').split(/[^\p{L}]+/u).filter((w) => w === k).length > 1;
function findAs(text: string, lists: Lists): Hit[] {
  const x = index(lists), q = words(text);
  const total = x.names.length;
  const weight = (w: string) => Math.log(1 + total / (1 + (x.by.get(w)?.length ?? 0)));
  // For each word asked, the listed words that equal it or are spelled almost like it.
  const like = q.map((w) => {
    const m = new Map<string, number>();
    if (x.by.has(w)) m.set(w, 1);
    if (w.length >= 4) for (const k of x.by.keys()) if (Math.abs(k.length - w.length) <= 2 && k !== w && k.length >= 4) { const s = near(w, k); if (s >= 0.91 && !(Math.abs(k.length - w.length) === 2 && bones(k).length !== bones(w).length)) m.set(k, s); } // "Salameh" is not "Saleh": a consonant is missing
    // Short names need four consonants. With three, unrelated names look alike: "Garcia" and "Grace".
    const b = bones(w);
    if (w.length >= 5 && b.length >= (q.length <= 2 ? 4 : 3)) for (const k of x.bones.get(b) ?? []) if (k.length >= 5 && Math.abs(k.length - w.length) <= 2 && !((m.get(k) ?? 0) > SPELLING)) m.set(k, SPELLING);
    // "Adel" and "Adil": a short name in another spelling. It counts only beside a word that is the same letter by letter.
    if (w.length === 4 && q.length >= 2 && b.length >= 2) for (const k of x.bones.get(b) ?? []) if (k.length === 4 && !m.has(k) && [...k].filter((c, i) => c !== w[i]).length <= 2 && [...k].every((c, i) => c === w[i] || SWAP.has([c, w[i]!].sort().join('')))) m.set(k, VOWEL);
    return m;
  });
  const sums = new Map<number, { got: number; exact: number; used: Set<string>; off?: [string, string]; vowel?: boolean; again?: number }>();
  q.forEach((w, i) => {
    const best = new Map<number, [number, string]>();
    for (const [k, s] of like[i]!) for (const at of x.by.get(k)!) if (s > (best.get(at)?.[0] ?? 0)) best.set(at, [s, k]);
    for (const [at, [s, k]] of best) {
      const o = sums.get(at) ?? { got: 0, exact: 0, used: new Set<string>() };
      // "Muhamad Muhammad": the entry has the word twice too, and one of them is misspelled here.
      if (o.used.has(k)) { if (x.names[at]!.e.t === 'p' && words(x.names[at]!.text.replace(/,/g, ' ')).length >= 1 && repeats(x.names[at]!.text, k)) { o.got += weight(w) * s; o.again = (o.again ?? 0) + 1; } continue; }
      o.used.add(k); o.got += weight(w) * s; if (s === VOWEL) o.vowel = true; if (s === 1) o.exact++; else if (sound(k) !== sound(w)) o.off = [w, k];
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
    else if (n.e.t === 'p' && n.w.length >= 3 && o.used.size === n.w.length && o.exact === n.w.length && q.length === n.w.length + 1) level = 'close';
    // "Thomas Lubanga Dyilo" and the entry "THOMAS LUBANGA": both words of the entry, the first name in front, and one of them is rare on the lists.
    else if (n.e.t === 'p' && n.w.length === 2 && o.exact === 2 && o.used.size === 2 && q.length === 3 && o.used.has(q[0]!) && Math.min(...[...o.used].map((w) => x.uses.get(w) ?? 99)) <= 12) level = 'close';
    else if (cover >= 0.9 && back >= (o.exact ? 0.6 : 0.9) && o.used.size + (o.again ?? 0) === q.length && (q.length >= 2 || back >= 0.9)) level = 'close';
    // "Khin Dyilo Hlaing" and the entry "HLAING, Khin": both words are common, so it is only told.
    else if (n.e.t === 'p' && n.w.length === 2 && o.exact === 2 && o.used.size === 2 && q.length === 3 && o.used.has(q[0]!)) level = 'partial';
    else if (allExact || (cover >= 0.75 && back >= 0.6 && o.used.size >= 2)) level = 'partial';
    if (o.vowel && !o.exact) continue;
    if (!level) continue;
    const score = (cover + Math.min(1, back)) / 2, old = top.get(n.e), rank = { same: 3, close: 2, partial: 1 };
    const weak = level === 'close' && o.off && o.used.size < n.w.length ? o.off : undefined;
    // A weak likeness never takes the place of a better name of the same entry.
    if (!old || rank[level] > rank[old.level] || (level === old.level && (Number(!weak) > Number(!old.weak) || (!weak === !old.weak && score > old.score)))) top.set(n.e, { entry: n.e, name: n.text, level, score, usual: !weak && usual(n, o.used), ...(weak ? { weak } : {}) });
  }
  const rank = { same: 3, close: 2, partial: 1 };
  // "Bank Melli Iran" is the entry of that name before its branch, "Bank Melli Iran ZAO".
  const flat = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]/gu, ''), own = (h: Hit) => Number(flat(h.name) === flat(text));
  return [...top.values()].sort((a, b) => rank[b.level] - rank[a.level] || Number(!!a.weak) - Number(!!b.weak) || own(b) - own(a) || b.score - a.score);
}

/** "Viktor Viktorovich Vekselberg" and the entry "VEKSELBERG, Viktor Feliksovich": a rare family name and the first name are the same, and only the middle name differs. */
function middle(text: string, lists: Lists, shown: Entry['l'][]): { hits: Hit[]; yours: string; theirs: string } | null {
  const q = words(text), x = index(lists); if (q.length !== 3 || q[0] === q[2] || (x.uses.get(q[2]!) ?? 99) > 8) return null;
  const seen = new Set<Entry>(), good = (x.by.get(q[2]!) ?? []).flatMap((at) => { const name = x.names[at]!, [a, b] = name.text.split(','), n = b ? [...words(b), ...words(a!)] : words(a!); if (seen.has(name.e) || name.e.t !== 'p' || !shown.includes(name.e.l) || n.length !== 3 || n[0] !== q[0] || n[2] !== q[2] || n[1] === q[1] || q[1]!.length < 2 || n[1]!.length < 2) return []; seen.add(name.e); return [{ h: { entry: name.e, name: name.text, level: 'partial', score: 0.5, usual: false } as Hit, mid: n[1]! }]; }); if (!good.length) return null;
  const up = (w: string) => w.replace(/^./, (c) => c.toUpperCase()); return { hits: good.map((g) => g.h), yours: up(q[1]!), theirs: up(good[0]!.mid) };
}

const LISTY = /^(?:ofac|sdn|non|ssi|us|usa|un|unsc|uk|eu|ofsi|hmt|seco|dfat|treasury|sanctions?|sanctioned|lists?|listed|watchlists?|consolidated|specially|designated|nationals?|blocked|persons?|united|states|nations|kingdom|european|union|security|council|global|international|official|all|any|every|the|of|and|or|screening|programmes?|programs?|entity|entities)$/;
const OPEN = /^(?:Screen|Check|Search|Is|Are|Was|Does|Do|Did|Can|Could|Would|Should|Has|Have|Please|Our|My|The|A|An|We|I|Which|What|Who|Whom|Where|When|Why|How|Find|Look|Run|Tell|Give|Show|Confirm|Verify|Compare|Report|Use|For|On|In|If|Against|Name|Customer|Client|Counterparty|Supplier|Vendor|Mr|Mrs|Ms|Dr|It|This|That|And|But|Also|Onboarding|Compliance|Before|After|No|Yes|Not|Only|Then)$/;
/**
 * The name inside a whole question: "Screen Vladimir Vladimirovich Putin against the US OFAC SDN list by name."
 * Null when the text is already a bare name. Among several names, the one that the lists know best wins, so that a list or a country in the sentence does not hide a hit.
 */
export function nameIn(text: string, lists: Lists): string | null {
  if (text.split(/\s+/).length < 5 && !/[?]\s*$/.test(text) && !/^(?:screen|check|search|is|are|does|can|please|find|look|run)\s/i.test(text)) return null;
  const wallet = text.split(/[\s,;()"']+/).find((w) => isWallet(w.replace(/[.?!]+$/, '')) === 'yes'); if (wallet && !/\b(?:excluding|exclude|except|ignor\w+|not|without|skip)\b[^.;]{0,30}$/i.test(text.slice(0, text.indexOf(wallet)))) return wallet.replace(/[.?!]+$/, '');
  const cands = [...[...text.matchAll(/["“]([^"”]{2,80})["”]|(?<![\p{L}\p{N}])['‘]([^'’]{3,80}?)['’](?![\p{L}\p{N}])/gu)].map((m) => m[1] ?? m[2]!),
    ...[...text.matchAll(/\p{Lu}[\p{L}\p{N}'’&.-]*(?:\s+(?:(?:bin|bint|ibn|al|el|de|del|della|da|dos|van|von|der|den|la|le|of|for|and|&)\s+){0,2}(?:(?:al|el|ad|ar|as|ash|at|an|ul|ud|abu|d|l)[-'’])?\p{Lu}[\p{L}\p{N}'’&.-]*)*/gu)].map((m) => { const w = m[0].replace(/[.,'’]+$/, '').split(/\s+/); while (w.length && OPEN.test(w[0]!)) w.shift(); return w.join(' '); })]
    // "Everest Investment LLC. Is": the next sentence is no part of the name. Without this cut a listed company looked like an unknown one.
    .map((c) => { for (const m of c.matchAll(/\.\s+(\p{Lu}\p{L}+|[AI]$)(?![\p{L}.])/gu)) if (OPEN.test(m[1]!)) return c.slice(0, m.index! + 1); return c; })
    // The full stop behind "Akhundzada." ends the sentence, and the one behind "Ltd." belongs to the name.
    .map((c) => (/\p{Ll}{2}\.$/u.test(c) && !/\b(?:Ltd|Inc|Corp|Bros|Dept|Assn|Cia|Bhd|Pte|Pty|Sdn|Plc|Est|Gen|Intl|Mfg|Ind|Eng|Tech|Jnr|Snr|Esq)\.$/i.test(c) ? c.slice(0, -1) : c))
    // "The United Nations Security Council's Taliban register": who keeps the list is not the person to look up.
    .map((c) => c.replace(/^(?:(?:the\s+)?(?:United\s+(?:Nations|States|Kingdom)|UN|US|UK|EU|European\s+Union|Security\s+Council|Treasury|Council|Commission|Office|OFAC|OFSI|Department|of|the|and|Foreign|Assets|Control)\s*)+['’]s\s+/iu, ''))
    .map((c) => c.split(/(?<=\p{Ll}{3})\.\s+(?=\p{Lu})/u)[0]!.trim()).filter((c) => c.length > 1 && words(c).length > 0 && !words(c).every((w) => LISTY.test(w)));
  // A name with small words in it, such as "Obschestvo s ogranichennoj otvetstvennostju Servislajn", counts only when a list has all of it.
  for (const m of text.matchAll(/\b(?:screen|contains?|names?|includes?|lists?|is|are|check|for|against|called|from|to|with|by)\s+(\p{Lu}[^?;"“”]{5,110}?)(?=\s+(?:against|on|in|appears?|listed|sanctioned|and)\b|[?.](?:\s|$))/gu)) { const c = m[1]!.trim(); if (!cands.includes(c) && /\s\p{Ll}|, |['’]/u.test(c) && find(c, lists)[0]?.level === 'same') cands.push(c); }
  // "The name Can Yilmaz", "Al-Qaida in Syria" and "our supplier is ruska mornarica": a first word that also opens a question, a place inside the name, or a name
  // without a capital. Each counts only when a list has exactly that name, so no other question is read in another way.
  for (const r of [/(?<![\p{L}\p{N}])((?:Can|Will|Do|An|May|Mark|Name|Dr|My|Is)\s+\p{Lu}[\p{L}'’-]+(?:\s+\p{Lu}[\p{L}'’-]+){0,2})/gu, /(?<![\p{L}\p{N}-])(\p{Lu}[\p{L}'’-]+(?:\s+\p{Lu}[\p{L}'’-]+){0,3}\s+(?:in|on|at|for|[-–])\s+(?:the\s+)?\p{Lu}[\p{L}'’-]+(?:\s+\p{Lu}[\p{L}'’-]+){0,4})/gu, /\b(?:is|named|called|names?|contains?|screen|includes?|against|on)\s+(\p{Ll}[\p{Ll}'’-]+(?:\s+\p{Ll}[\p{Ll}'’-]+){1,4}?)(?=\s*[.,?;]|\s+(?:against|on|in|appears?|listed|and)\b)/gu])
    for (const m of text.matchAll(r)) { const c = m[1]!.trim(); if (!cands.includes(c) && words(c).length > 1 && !words(c).every((w) => LISTY.test(w)) && find(c, lists)[0]?.level === 'same') cands.push(c); }
  // "Mayegas, S.A. de C.V.": the form of the company is no name by itself.
  const form = /^S\.?\s?(?:A|de\s+R\.?\s?L)\.?(?:\s+de\s+C\.?\s?V\.?)*$/i;
  for (const m of text.matchAll(/(\p{Lu}[\p{L}\p{N}&'’ -]{1,70}),\s+(?:S\.?\s?(?:A|[Dd][Ee]\s+R\.?\s?L)(?!\p{L})|s\.\s?(?:a|de\s+r\.\s?l)\.)\.?(?:\s+[Dd][Ee]\s+[Cc]\.?\s?[Vv])?/gu)) { const w = m[1]!.split(/\s+/); while (w.length && (OPEN.test(w[0]!) || !/^\p{Lu}/u.test(w[0]!) || w.slice(1).some((x) => /^\p{Ll}{3,}/u.test(x)))) w.shift(); if (w.length) cands.push(`${w.join(' ')}${m[0].slice(m[1]!.length)}`); }
  if (cands.some((c) => !form.test(c))) for (let i = cands.length - 1; i >= 0; i--) if (form.test(cands[i]!)) cands.splice(i, 1);
  if (!cands.length) return null;
  const rank = { same: 3, close: 2, partial: 0 }, score = (c: string) => { const h = find(c, lists)[0]; return h ? (h.weak ? 1 : rank[h.level]) : 0; };
  // No hit for any: the longest one is the name, since a country or a month is one word.
  // "Registered as Hibatullah Akhundzada": a name that the text introduces goes before other capital letters.
  const told = /\b(?:registered as|(?:someone|person|man|woman|individual|customer|client|applicant|delegate|guest|vendor|supplier|buyer|seller|passenger|director|owner|operator|tenant|donor)(?:\s+(?:is|was))?\s+(?:named|called)|named|goes by|signs as|identified as|introduced (?:himself|herself|themselves) as)\s+(?:(?:\p{Lu}[\p{L}-]+\s+){0,3}\p{Lu}[\p{L}-]+['’]s\s+(?:former\s+|late\s+|close\s+)?(?:associate|aide|deputy|partner|assistant|adviser|advisor|successor|brother|sister|son|daughter|wife|husband)\s+)?(?:\p{Lu}[\p{L}'’-]+(?:\s+\p{Lu}[\p{L}'’-]+)?\s+(?:leader|commander|member|chief|founder|emir|minister|general|official|director|president|spokesman|financier)\s+)?(\p{Lu}[\p{L}'’-]+(?:\s+(?:(?:bin|ibn|al|el|de|van|von|der)\s+)?\p{Lu}[\p{L}'’-]+){1,4})/u.exec(text)?.[1];
  if (told && cands.includes(told)) return told;
  return [...new Set(cands)].map((c) => ({ c, s: score(c) })).sort((a, b) => b.s - a.s || words(b.c).length - words(a.c).length || b.c.length - a.c.length)[0]!.c;
}

/** "Viktor Yanukovych’s former prime minister, Mykola Azarov" is a question about Azarov. Both names must be whole. */
export const withoutKin = (t: string): string => t.replace(/(?:\p{Lu}[\p{L}-]+\s+){1,3}\p{Lu}[\p{L}-]+['’]s\s+(?:(?:former|late|close|longtime|one-time)\s+)?(?:prime minister|foreign minister|defen[cs]e minister|minister|associate|aide|deputy|partner|assistant|adviser|advisor|successor|predecessor|spokesman|spokeswoman|lawyer|brother|sister|son|daughter|wife|husband|father|mother|cousin|uncle|aunt|nephew|niece|relative|compatriot|colleague|countryman|countrywoman|namesake|neighbour|neighbor|friend|rival|ally|boss|employer|employee|business partner),?\s+(?=\p{Lu}[\p{L}-]+\s+\p{Lu}[\p{L}-]+)/gu, '');
export function sanctions(q: { name: string; list: string; question?: string }, lists: Lists, now: number): Answer {
  q = { ...q, name: withoutKin(q.name), ...(q.question && { question: withoutKin(q.question) }) };
  const sent = q.name.trim(), picked = nameIn(sent, lists), text = picked ?? sent;
  if (!text) throw new InputError('Give "name": a person, a company, a ship or a wallet address.');
  if (text.length > 200) throw new InputError('"name" is too long.');
  // "OFAC sanctions list" is the name of a list. A "No" for it would read as a clearance of somebody.
  if (words(text).every((w) => LISTY.test(w))) return { status: 'not_checked', listed: null, matched: null, lists: [], matches: [], match_score: null, query: clean(text, 100), as_of: new Date(now).toISOString(), answer: `Not checked: "${clean(text, 80)}" names a list or a kind of list, not a person, a company, a ship or a wallet. Give the name to screen. Nothing was searched, so this clears nobody.` };
  // In a whole question only the names of lists count, and "tell us" is not the USA.
  const from = q.list.trim() || q.question || (picked ? sent : ''), at = from.toLowerCase().indexOf(text.toLowerCase());
  const whole = !q.list.trim() || from.split(/\s+/).length > 6 || /[.?!]\s*$|^(?:please\s+)?(?:search|screen|check|look|find|is|are|does|can|run)\b/i.test(from.trim()) || (from.length > text.length && at >= 0), given = whole && at >= 0 ? `${from.slice(0, at)} ${from.slice(at + text.length)}` : from;
  const want = (whole ? [...given.replace(/\b(?:hm|his majesty'?s) treasury/gi, 'HMT').replace(/\b(U)\.(S|N|K)\./g, '$1$2').matchAll(/\b(?:US|UN|UK|EU|(?:non[- ]?)?SDN|SSI|(?:united) (?:states|nations|kingdom)|ofac(?:[- ](?:other|consolidated))?|ofsi|hmt|unsc|european union|security council|treasury|entity list|seco|swiss|switzerland|dfat|australian?|canadian?|sema|japan(?:ese)?|interpol|world bank|(?:new zealand|mfat|singapore(?:an)?|hong kong|hkma|chin(?:a|ese)|mofcom|meti|(?:south )?korean?|indian?|norw(?:ay|egian)|ukrain(?:e|ian)|israeli?|turk(?:ey|ish)|uae|emirat(?:es|i)|south african?|mexic(?:o|an)|brazil(?:ian)?|fr(?:ance|ench)|german(?:y)?|dutch|netherlands|russian?|fatf)(?=(?:[’']s)?(?:\W+\w+){0,2}?\W+(?:sanctions?(?! programme| program)|lists?|registers?|regimes?|watchlists?)\b))\b/gi)].map((m) => m[0]).filter((m) => m !== 'us').join(' ') : from).toLowerCase().replace(/\b(hm|his majesty'?s) treasury/g, 'hmt').replace(/\b(u)\.(s|n|k)\.(a\.)?/g, '$1$2').replace(/\be\.u\./g, 'eu').replace(/ofac[- ]other/g, 'non-sdn');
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
  const row = (e: Entry, name: string, level: string) => ({ list: NAME[e.l], id: e.i, name: clean(name, 100), listed_as: clean(e.n[0]!, 100), type: KIND[e.t], programme: e.g, birth: e.b ?? null, birthplace: e.p ? clean(e.p, 120) : null, nationality: e.c ? clean(e.c, 80) : null, other_names: e.n.filter((n) => n !== name && n !== e.n[0]).slice(0, 5).map((n) => clean(n, 80)), match: level });

  const wallet = isWallet(text);
  const any = /^(?:all|any|every|the|and|or|of|sanctions?|consolidated|global|international|major|official|lists?|watchlists?|[\s,&/-])*$/.test(want);
  // Every word must be one that is known here. What is left over names a list that is not held.
  const left = want.replace(/non[- ]?sdn|specially designated( nationals)?|blocked persons?|united (states|nations|kingdom)|security council|european (union|commission)|asset freezes?/g, ' ')
    .split(/[^\p{L}\p{N}]+/u).filter((w) => w && !/^(ofac|sdn|us|usa|treasury|department|un|unsc|uk|ofsi|hmt|brit(ish|ain)|eu|europe(an)?|all|any|every|the|and|or|of|by|in|for|on|sanctions?|sanctioned|consolidated|global|international|major|official|financial|targets?|government|council|names?|entit(y|ies)|individuals?|persons?|lists?|watchlists?|screening|programs?|programmes?)$/.test(w));
  // The Entity List belongs to another US office. SSI is a part of the non-SDN file that is not marked here.
  const only = left.length > 0 || /\bentity list/.test(want);
  const aside = only ? 'Not checked against the list you named, because it is not held here, so nothing here clears the name for that list. On the lists that are held: ' : '';
  const absent = shown.some((l) => !lists.dates[l]);
  const unsure = stale || only || absent;
  const old = stale ? ` The lists were last read ${age} days ago, so this may have changed.` : '';
  const gap = only ? '' : absent ? ' One of these lists could not be loaded, so this is no full answer.' : '';
  if (only && !picks.length) return { ...base, lists_searched: [], list_dates: {}, status: 'undetermined', listed: null, matched: null, lists: [], matches: [], match_score: null, answer: `Not checked: the list you named is not held here, so this is no clearance. This service holds ${all.map((l) => TITLE[l]).join(', ')}. Leave "list" empty to search those.` };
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
  const kin = strong.length ? null : middle(text, lists, shown); if (kin) return { ...base, status: only ? 'undetermined' : 'similar_name_listed', listed: null, matched: null, match_level: 'other_middle_name', identity_confirmed: false, lists: [...new Set(kin.hits.map((h) => NAME[h.entry.l]))], matches: kin.hits.slice(0, 8).map((h) => row(h.entry, h.name, 'partial')), match_score: only ? null : 0.5,
    limits: `Many people share a name. Searched: ${dates}.${missing}${narrow}`,
    answer: `${aside}No exact entry, but a near one that you must check: ${TITLE[kin.hits[0]!.entry.l]} has ${clean(kin.hits[0]!.entry.n[0]!, 80)}${kin.hits[0]!.entry.g ? `, under ${kin.hits[0]!.entry.g}` : ''}. The family name and the first name are the same, and the middle name is another one: "${kin.theirs}" there, "${kin.yours}" in your question. It can be an error in your record or another person, so this is no match and no clearance. Compare:${kin.hits[0]!.entry.b ? ` the entry says born ${kin.hits[0]!.entry.b}${kin.hits[0]!.entry.p ? ` in ${clean(kin.hits[0]!.entry.p, 120)}` : ''}` : ' the entry has no date of birth'}${kin.hits[0]!.entry.c ? `, nationality ${clean(kin.hits[0]!.entry.c, 80)}` : ''}${kin.hits[0]!.entry.n.length > 1 ? `, other names ${kin.hits[0]!.entry.n.slice(1, 5).map((n) => `"${clean(n, 60)}"`).join(', ')}` : ''}.${old}${gap} Searched: ${dates}.` };
  // When it is not clear that this is the same name, the birth date of the other person is left out.
  const matches = strong.slice(0, 8).map((h) => ({ ...row(h.entry, h.name, h.level), ...(!h.weak && (h.level === 'same' || h.score >= 0.85 || h.usual) ? {} : { birth: null, birthplace: null, nationality: null, other_names: [] }) }));
  const one = (h: Hit) => `${clean(h.entry.n[0]!, 80)}${h.name !== h.entry.n[0] ? ` (also "${clean(h.name, 60)}")` : ''}, ${/^[ao]/.test(KIND[h.entry.t]) ? 'an' : 'a'} ${KIND[h.entry.t]} on ${TITLE[h.entry.l]}${h.entry.g ? ` under ${h.entry.g}` : ''}${h.entry.b && !h.weak && (h.level === 'same' || h.score >= 0.85 || h.usual) ? `, born ${h.entry.b}` : ''}${h.entry.l === 'UN' && !h.weak && /^[A-Z]{2,3}[a-z]\.\d{1,4}$/.test(h.entry.i) ? `, permanent reference number ${h.entry.i}` : ''}`;
  /** What the entry says for a comparison, only when it is clear that the name is the same. */
  const more = (h: Hit) => { const e = h.entry; if (e.t !== 'p' || h.weak || !(h.level === 'same' || h.score >= 0.85 || h.usual)) return ''; const also = e.n.filter((n) => n !== e.n[0] && n !== h.name), none = [!e.b && 'date of birth', !e.p && 'place of birth', !e.c && 'nationality', e.n.length < 2 && 'other names'].filter(Boolean) as string[];
    return ` For the comparison, the entry gives:${e.b ? ` born ${e.b}` : ''}${e.p ? `${e.b ? ' in' : ' born in'} ${clean(e.p, 120)}` : ''}${e.c ? `${e.b || e.p ? ';' : ''} nationality ${clean(e.c, 80)}` : ''}${also.length ? `${e.b || e.p || e.c ? ';' : ''} other names ${also.slice(0, 4).map((n) => `"${clean(n, 60)}"`).join(', ')}${also.length > 4 ? ` and ${also.length - 4} more` : ''}` : ''}${!e.b && !e.p && !e.c && !also.length ? ' nothing but the name' : ''}.${none.length && none.length < 4 ? ` We have no ${none.join(' and no ')} from it.` : ''}`; };
  /** Exact or only near, and what the listing is about. The files that we hold give no reasons, so we say so. */
  const kindOf = (h: Hit) => { const e = h.entry, codes = e.g.split(/,\s*/).filter((c) => Object.hasOwn(MEANS, c) && (c !== 'Somalia' || e.l === 'UN')), aka = e.t === 'p' ? [] : e.n.filter((n) => n !== e.n[0] && n !== h.name);
    return `${h.level === 'same' ? ` This is an exact match with ${h.name === e.n[0] ? 'the main name' : 'another recorded name'} of the entry (word order, capital letters, accents and small words such as ${e.t === 'p' ? '"bin"' : '"Ltd"'} aside), not an approximate one.` : ` This is an approximate match, not an exact one: the entry writes "${clean(h.name, 80)}".`}${aka.length ? ` Other names in the entry: ${aka.slice(0, 4).map((n) => `"${clean(n, 60)}"`).join(', ')}${aka.length > 4 ? ` and ${aka.length - 4} more` : ''}.` : ''}${e.g ? `${codes.length ? ` What it is listed for, by programme: ${codes.slice(0, 4).map((c) => `${c} (${MEANS[c]})`).join('; ')}.` : ''} Our copy of the list holds the programme or regime, and not the written reasons.` : ''}`; };
  const best = (sure.length ? sure : [...strong].sort((a, b) => Number(!!a.weak) - Number(!!b.weak) || Number(b.usual) - Number(a.usual)))[0];
  if (best) {
    const firm = strong.filter((h) => !h.weak && (h.level === 'same' || h.score >= 0.85 || h.usual)), seen = [...new Set((firm.length ? firm : strong).map((h) => h.entry.l))];
    const people = best.entry.t === 'p';
    // "Maria Garcia" is a part of "GAXIOLA GARCIA, Maria Elena", and of many names that are on no list.
    const weak = best.weak, loose = !!weak || (!sure.length && best.score < 0.85 && !strong.some((h) => h.usual));
    const exact = [...new Set(sure.map((h) => h.entry.l))], almost = seen.filter((l) => !exact.includes(l)), names = (l: Entry['l'][]) => l.map((x) => TITLE[x]).join(', ').replace(/, ([^,]+)$/, ' and $1');
    const where = names(seen), have = seen.length > 1 ? 'have' : 'has';
    const lead = weak ? `No exact entry: "${asked}" itself is on none of ${names(shown)}. The nearest name on ${where} is written with "${weak[1]}" where you wrote "${weak[0]}", and it has more words, so it reads as another name. This is no clearance and no match: compare the birth date and the nationality before you decide.`
      : loose ? `Not clear: ${where} ${have} a longer name that contains "${asked}", but nothing shows that it is the same one.`
      : sure.length ? `Yes, "${asked}" is on ${names(exact)}.${almost.length ? ` ${names(almost)[0]!.toUpperCase()}${names(almost).slice(1)} ${almost.length > 1 ? 'have' : 'has'} a name in another spelling or a longer form.` : ''}` : `Yes, "${asked}" matches a name on ${where} ${best.level === 'close' && best.entry.t === 'p' && words(best.name).length < words(asked).length && !otherWays(asked).length ? 'that leaves out one of the names that you wrote' : 'in another spelling or a longer form'}.`;
    return { ...base, status: only ? 'undetermined' : sure.length ? 'name_listed' : 'similar_name_listed', listed: sure.length && !unsure ? true : null, matched: only || loose ? null : true, ...(weak ? { match_level: 'weak_likeness' } : {}), identity_confirmed: false, lists: seen.map((l) => NAME[l]), matches, match_score: only ? null : sure.length ? 1 : Math.round((weak ? Math.min(best.score, 0.5) : best.score) * 100) / 100,
      limits: `${people ? 'Many people share a name. Compare the birth date and the nationality.' : 'Compare the country and the registration number.'} Searched: ${dates}.${missing}${narrow}`,
      answer: `${aside}${lead} The ${weak ? 'nearest ' : ''}entry is ${one(best)}.${strong.length > 1 ? ` ${strong.length} entries ${weak ? 'are alike' : 'match'} in all.` : ''}${loose ? '' : kindOf(best)}${people && !loose ? ' A name match alone does not show that it is the same person: compare the birth date, the nationality and a document number.' : ''}${loose ? '' : more(best)}${seen.every((l) => l === 'OFAC-other') ? " OFAC's non-SDN lists restrict some dealings only. They are not a full block." : ''}${old}${gap} Searched: ${dates}.` };
  }
  // Asked for one list only: a name that another list here has is said, so that a "No" for one list is not read as a clearance.
  const beside = picks.length ? find(text, lists).filter((h) => !shown.includes(h.entry.l) && h.level !== 'partial' && !h.weak) : [];
  const also = beside.length ? ` You asked for ${shown.length > 1 ? 'these lists' : 'this list'} only. Another list that we hold does have ${beside[0]!.level === 'same' ? 'this name' : 'a name like it'}: ${clean(beside[0]!.entry.n[0]!, 80)} on ${[...new Set(beside.map((h) => TITLE[h.entry.l]))].join(', ')}.` : '';
  // "No" for a short company name must not hide a longer one that holds all of its words.
  const own = words(asked), longer = [...new Set(hits.filter((h) => h.entry.t === 'e' && own.length > 0 && own.every((w) => words(h.name).includes(w))).map((h) => clean(h.name, 80)))].slice(0, 3), hint = longer.length ? ` Longer names there do hold ${own.length > 1 ? 'these words' : 'this word'}: ${longer.join('; ')}. Check if one of them is the company that you mean.` : (() => { const short = own.length === 3 ? hits.find((h) => { const w = words(h.name.replace(/,/g, ' ')); return h.entry.t === 'p' && w.length === 2 && w.every((y) => own.includes(y)) && w.includes(own[0]!); }) : undefined; return short ? ` A shorter name is there: ${clean(short.name, 80)} on ${TITLE[short.entry.l]}. Both words are common, so this is no match; compare the birth date if your person also uses the shorter name.` : ''; })();
  const partial = hits.slice(0, 3).map((h) => ({ list: NAME[h.entry.l], id: h.entry.i, name: clean(h.name, 100) })); // no birth date: this is another person
  return { ...base, status: unsure ? 'undetermined' : 'no_match', listed: unsure ? null : false, matched: unsure ? null : false, lists: [], matches, partly_alike: partial, match_score: unsure ? null : 0,
    ...(beside.length ? { on_other_lists: beside.slice(0, 5).map((h) => row(h.entry, h.name, h.level)) } : {}),
    limits: `A company can be blocked without being named, because a listed person owns half of it. Searched: ${dates}.${missing}${narrow}`,
    answer: `${aside || (unsure ? 'Not clear: ' : 'No: ')}"${asked}" does not match any entry on ${shown.map((l) => TITLE[l]).join(', ').replace(/, ([^,]+)$/, ' or $1')}.${hint}${also}${old}${gap} This covers names only, not companies that a listed person owns. A name alone does not tell who somebody is: compare the date and place of birth, the nationality and the passport number with the entry. Searched: ${dates}.` };
}

/** "Rosneft, Siemens AG and Sberbank": each name is searched by itself. As one name they match nothing, and that would clear a listed firm. */
export function namesOf(text: string): { run: string; parts: string[] } | null {
  const W = String.raw`(?!(?:OFAC|SDN|EU|UK|US|USA|UN|UNSC|OFSI|HMT)\b)\p{Lu}[\p{L}\d'’-]*(?:\.[\p{L}\d]+)*(?:(?<=\b(?:Inc|Corp|Co|Ltd|Jr|Sr|St|Dr|Mr|S\.A|N\.V|S\.p\.A))\.)?`, N = String.raw`${W}(?:\s+(?:${W}|(?:of|de|la|al|el|bin|von|van|der|ibn)(?=\s+\p{Lu})))*`, J = String.raw`(?:\s*[,;]\s*(?:and\s+|or\s+)?|\s+(?:and|or|&)\s+)`;
  // Names in quotes are taken as they are written.
  const quoted = [...text.matchAll(/(?<![\p{L}\d])["“‘']([^"”’'?!]{3,80})["”’'](?![\p{L}\d])/gu)].map((m) => ({ all: m[0], name: m[1]!.trim(), at: m.index })).filter((x) => /^\p{Lu}/u.test(x.name)); if (quoted.length && quoted.length < 21) {
    // The quoted names and the plain ones beside them are one list.
    let marked = text; quoted.forEach((x, k) => { marked = marked.replace(x.all, `Quoted${k}x`); }); const back = (v: string, key: 'all' | 'name') => v.replace(/Quoted(\d+)x/g, (_, k: string) => quoted[Number(k)]![key]), all = namesOf(marked), names = [...new Set([...(all?.parts ?? []).map((v) => back(v, 'name')), ...quoted.map((x) => x.name)])];
    return names.length > 1 && names.length < 21 ? { run: all ? back(all.run, 'all') : text.slice(quoted[0]!.at, quoted.at(-1)!.at + quoted.at(-1)!.all.length), parts: names } : null;
  }
  const verb = /^(?:Are|Is|Was|Were|Check|Screen|Do|Does|Did|Can|Could|Please|Search|Find|Tell|We|I|Before|Whether|Look|List|Name|Which|What|Has|Have|Clear|Test|Run|Verify|Compare|Both)\s+/u, t = text.replace(verb, ''), all = [...t.matchAll(new RegExp(String.raw`(?<![\p{L}\d])${N}(?:${J}${N})+`, 'gu'))].sort((a, b) => b[0].length - a[0].length)[0]; if (!all) return null;
  const run = all[0].replace(/[.,;]+$/, ''), raw = run.split(new RegExp(J, 'u')).map((x) => x.replace(verb, '').trim().replace(/(?<!\b(?:Inc|Corp|Co|Ltd|Jr|Sr|S\.A|N\.V))\.$/, '')).filter(Boolean), parts: string[] = [];
  // "Rosneft Oil Company, Inc." has a comma inside one name.
  for (const p of raw) if (parts.length && words(p).length > 0 && p.split(/\s+/).every((w) => FORMS.has(w.toLowerCase().replace(/\./g, '')))) parts[parts.length - 1] += ` ${p}`; else if (!parts.includes(p)) parts.push(p);
  return parts.length > 1 && parts.length < 21 ? { run, parts } : null;
}
/** "Sperbank of Russia": one letter away from a listed name. It is no match, but it must not read as a clearance. */
function slip(name: string, lists: Lists, shown: unknown): { name: string; entry: Entry } | null {
  const a = words(name).join(''); if (a.length < 9 || !Array.isArray(shown)) return null;
  for (const entry of lists.entries) if (entry.t !== 'p') for (const n of shown.includes(NAME[entry.l]) ? entry.n : []) {
    if (n.length < a.length - 1) continue; const b = words(n).join(''); if (Math.abs(a.length - b.length) > 1 || a[0] !== b[0]) continue;
    if (a === b) return { name: n, entry }; let i = 0; while (i < a.length && a[i] === b[i]) i++; if (a.length === b.length ? a.slice(i + 1) === b.slice(i + 1) || a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2) : a.length > b.length ? a.slice(i + 1) === b.slice(i) : a.slice(i) === b.slice(i + 1)) return { name: n, entry };
  }
  return null;
}
function alone(q: { name: string; list: string; question?: string }, lists: Lists, now: number): Answer {
  const a = sanctions(q, lists, now); if (a.status !== 'no_match') return a; const near_ = slip(String(a.query ?? q.name), lists, a.lists_searched); if (!near_) return a;
  return { ...a, status: 'one_letter_from_a_listed_name', listed: null, matched: null, nearest: near_.name, answer: `Not cleared: "${a.query}" is on no list as it is written, but it is ${words(String(a.query ?? q.name)).join('') === words(near_.name).join('') ? 'only a space' : 'one letter'} away from "${near_.name}", which is on ${TITLE[near_.entry.l]}${near_.entry.g ? ` under ${near_.entry.g}` : ''}. That can be a typing error, or a name made to look alike. Do not pay before you have the exact legal name and the register number. This compares names only.` };
}
export function screen(q: { name: string; list: string; question?: string }, lists: Lists, now: number): Answer {
  q = { ...q, name: withoutKin(q.name), ...(q.question && { question: withoutKin(q.question) }) };
  // "the UN Security Council's ISIL and Al-Qaida sanctions list" is the name of a list, and not a name to look for.
  const bare = (t: string) => t.replace(/\b(?:(?:UN|United Nations)\s+)?(?:Security Council(?:['’]s)?\s+)?(?:ISIL|ISIS|Da['’]?esh)(?:\s*\([^)]{1,20}\))?\s*(?:,|and|&)\s*Al[- ]Qa(?:['’]?i|e)da\s+(?:sanctions?\s+)?(?:list|regime|committee)\b/gi, 'UN sanctions list'); q = { ...q, name: bare(q.name), ...(q.question !== undefined && { question: bare(q.question) }) };
  const whole = alone(q, lists, now), field = q.name.trim(), full = q.question?.trim() || '', from = namesOf(field) ? field : !field || field.length > 60 || full === field ? full : ''; const n = from ? namesOf(from) : null; if (!n) return whole;
  const each = n.parts.map((p) => ({ p, a: alone({ name: p, list: q.list, question: full.includes(n.run) ? full.replace(n.run, p) : full }, lists, now) })), hit = each.filter((e) => e.a.listed === true), like = each.filter((e) => e.a.listed !== true && /^Yes, /.test(String(e.a.answer))), open = each.filter((e) => e.a.listed !== true && !like.includes(e) && !/^(?:no_match|not_listed)$/.test(String(e.a.status))), firm = n.parts.length > 2 || n.parts.some((p) => /\s/.test(p));
  // "Marks and Spencer" is one name. It is taken apart only when a part of it is listed, or when the parts look like names.
  if (whole.listed === true && !firm || !hit.length && !like.length && !firm) return whole;
  const L = (l: typeof each) => l.map((e) => `"${e.p}"`).join(', ').replace(/, ([^,]+)$/, ' and $1'), clear = each.filter((e) => !hit.includes(e) && !like.includes(e) && !open.includes(e));
  return { ...(hit[0] ?? like[0] ?? open[0] ?? each[0]!).a, status: hit.length ? 'name_listed' : like.length ? String(like[0]!.a.status) : open.length ? String(open[0]!.a.status) : 'no_match', listed: hit.length ? true : like.length || open.length ? null : false, matched: hit.length ? true : like.length || open.length ? null : false, results: each.map((e) => ({ name: e.p, listed: e.a.listed ?? null, status: e.a.status })), query: clean(n.run, 100),
    answer: `${n.parts.length} names, searched one by one. ${hit.length ? `Listed: ${L(hit)}. ` : like.length || open.length ? '' : 'None of them is listed. '}${like.length ? `Listed in another spelling or a longer form: ${L(like)}. ` : ''}${open.length ? `Not cleared: ${L(open)}. ` : ''}${clear.length && (hit.length || like.length || open.length) ? `No entry found: ${L(clear)}. ` : ''}${each.map((e) => `${e.p}: ${clean(String(e.a.answer), 700)}`).join(' ')}` };
}
