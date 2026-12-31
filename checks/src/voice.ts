import { InputError, clean, type Answer } from './errors.ts';
import { list } from './get.ts';

/*
 * A text, made ready to be read aloud. A speech engine reads "Dr. Lee lives on Elm Dr." without a doubt, and it can be wrong without a sound of doubt.
 * So each sign that is not a word gets its spoken form, and each word with two readings is named. We make the script and no sound.
 */
const ONES = 'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen'.split(' '), TENS = '- - twenty thirty forty fifty sixty seventy eighty ninety'.split(' ');
const BIG: [number, string][] = [[1e12, 'trillion'], [1e9, 'billion'], [1e6, 'million'], [1e3, 'thousand']];
export function say(n: number): string {
  if (n < 20) return ONES[n]!; if (n < 100) return `${TENS[Math.floor(n / 10)]}${n % 10 ? `-${ONES[n % 10]}` : ''}`; if (n < 1000) return `${ONES[Math.floor(n / 100)]} hundred${n % 100 ? ` ${say(n % 100)}` : ''}`;
  const [size, name] = BIG.find(([s]) => n >= s)!; return `${say(Math.floor(n / size))} ${name}${n % size ? ` ${say(n % size)}` : ''}`;
}
const digits = (s: string) => [...s.replace(/\D/g, '')].map((d) => ONES[+d]).join(' ');
/** "1,234.50" as words. A very long number, or one with a zero in front, is read digit by digit. */
const number = (s: string) => { const [a = '0', b] = s.replace(/,/g, '').split('.'); return `${a.length > 15 || /^0\d/.test(a) ? digits(a) : say(Number(a))}${b ? ` point ${digits(b)}` : ''}`; };
const ORD: Record<string, string> = { one: 'first', two: 'second', three: 'third', five: 'fifth', eight: 'eighth', nine: 'ninth', twelve: 'twelfth' };
export const ordinal = (n: number) => say(n).replace(/[a-z]+$/, (w) => ORD[w] ?? (w.endsWith('y') ? `${w.slice(0, -1)}ieth` : `${w}th`));
const year = (n: number) => (n >= 2000 && n < 2010 ? say(n) : n % 100 === 0 ? (n % 1000 ? `${say(n / 100)} hundred` : say(n)) : `${say(Math.floor(n / 100))} ${n % 100 < 10 ? `oh ${ONES[n % 100]}` : say(n % 100)}`);
const MONTHS = 'January February March April May June July August September October November December'.split(' '), MON = MONTHS.map((m) => m.slice(0, 3)).join('|');
const MONEY: Record<string, [string, string, string, string]> = { $: ['dollar', 'dollars', 'cent', 'cents'], US$: ['US dollar', 'US dollars', 'cent', 'cents'], '€': ['euro', 'euros', 'cent', 'cents'], '£': ['pound', 'pounds', 'penny', 'pence'], '¥': ['yen', 'yen', 'sen', 'sen'], '₹': ['rupee', 'rupees', 'paisa', 'paise'] };
const SCALE: Record<string, string> = { k: 'thousand', K: 'thousand', m: 'million', M: 'million', mn: 'million', b: 'billion', B: 'billion', bn: 'billion', T: 'trillion', tn: 'trillion' };
const UNIT: Record<string, [string, string]> = { km: ['kilometer', 'kilometers'], m: ['meter', 'meters'], cm: ['centimeter', 'centimeters'], mm: ['millimeter', 'millimeters'], kg: ['kilogram', 'kilograms'], g: ['gram', 'grams'], mg: ['milligram', 'milligrams'], lb: ['pound', 'pounds'], lbs: ['pound', 'pounds'], oz: ['ounce', 'ounces'], ft: ['foot', 'feet'], mph: ['mile per hour', 'miles per hour'], 'km/h': ['kilometer per hour', 'kilometers per hour'], kWh: ['kilowatt hour', 'kilowatt hours'], GB: ['gigabyte', 'gigabytes'], MB: ['megabyte', 'megabytes'], TB: ['terabyte', 'terabytes'], GHz: ['gigahertz', 'gigahertz'], ms: ['millisecond', 'milliseconds'], ml: ['milliliter', 'milliliters'], min: ['minute', 'minutes'], mins: ['minute', 'minutes'], hr: ['hour', 'hours'], hrs: ['hour', 'hours'], sec: ['second', 'seconds'], secs: ['second', 'seconds'], '°C': ['degree Celsius', 'degrees Celsius'], '°F': ['degree Fahrenheit', 'degrees Fahrenheit'], '°': ['degree', 'degrees'] };
const SHORT: Record<string, string> = { 'Mr.': 'Mister', 'Mrs.': 'Missus', 'Ms.': 'Miz', 'Prof.': 'Professor', 'vs.': 'versus', 'e.g.': 'for example', 'i.e.': 'that is', 'etc.': 'et cetera', 'approx.': 'approximately', 'Jr.': 'Junior', 'Sr.': 'Senior', 'Inc.': 'Incorporated', 'Ltd.': 'Limited', 'Corp.': 'Corporation', 'Gen.': 'General', 'Gov.': 'Governor', 'Sen.': 'Senator', 'Ave.': 'Avenue', 'Blvd.': 'Boulevard', 'w/o': 'without', 'w/': 'with', '&': 'and' };
const ROMAN: Record<string, number> = { II: 2, III: 3, IV: 4, VI: 6, VII: 7, VIII: 8, IX: 9, XI: 11, XII: 12, XIII: 13, XIV: 14, XV: 15, XVI: 16 };
/** Capitals that people say as a word. All others are said letter by letter. */
const WORDS = new Set('NASA NATO UNESCO UNICEF OPEC LASER RADAR SCUBA NAFTA ASAP COVID AIDS FIFA UEFA NASDAQ PIN SIM RAM GIF JPEG SWAT OK'.split(' '));
/** The same letters, two sounds. */
const TWO: Record<string, string> = { read: '"reed" now, "red" in the past', lead: '"leed" to guide, "led" the metal', live: '"liv" the verb, "lyve" as in a live show', wind: '"wind" in the air, "wined" to turn', tear: '"teer" from the eye, "tair" to rip', bass: '"base" in music, "bass" the fish', close: '"klohs" near, "klohz" to shut', minute: '"MIN-it" of time, "my-NYOOT" very small', record: 'REC-ord the thing, re-CORD the act', object: 'OB-ject the thing, ob-JECT the act', present: 'PRES-ent the gift or now, pre-SENT the act', desert: 'DES-ert the dry land, de-SERT to leave', bow: '"bo" the ribbon, "bau" to bend', wound: '"woond" the injury, "waund" turned', dove: '"duv" the bird, "dohv" did dive', content: 'CON-tent what is inside, con-TENT happy', resume: '"re-ZOOM" to go on, "REZ-oo-may" the paper', contract: 'CON-tract the paper, con-TRACT to shrink', polish: '"POL-ish" to shine, "POH-lish" from Poland', refuse: 'REF-use the waste, re-FUSE to say no', invalid: 'in-VAL-id not valid, IN-va-lid a sick person' };

type Part = { as: string; say: string };
const RULES: [RegExp, (m: string[]) => string | null][] = [
  // "Flight BA117" is read by its letters and digits, "gate B32" as a letter and a number.
  [/(?<=\b[Ff]light\s(?:number\s|no\.\s)?)([A-Z]{2})\s?(\d{1,4})\b/, (m) => `${[...m[1]!].join(' ')} ${digits(m[2]!)}`], [/(?<=\b(?:[Gg]ate|[Ss]eat|[Rr]oom|[Pp]latform|[Tt]erminal|[Dd]esk|[Bb]ay)\s)([A-Z])(\d{1,3})\b/, (m) => `${m[1]} ${number(m[2]!)}`],
  [/https?:\/\/(?:www\.)?([^\s<>")]*[^\s<>").,;:!?])|\b[\w.+-]+@[\w-]+(?:\.[\w-]+)+|\b(?:[a-z0-9-]+\.)+(?:com|org|net|io|dev|ai|gov|edu|xyz)\b/, (m) => (m[1] ?? m[0]!).replace(/-/g, ' dash ').replace(/\d+/g, (d) => ` ${d.length > 4 ? digits(d) : say(+d)} `.trimEnd()).replace(/\//g, ' slash ').replace(/\?/g, ' question mark ').replace(/=/g, ' equals ').replace(/&/g, ' and ').replace(/_/g, ' underscore ').replace(/@/g, ' at ').replace(/\./g, ' dot ')],
  [/\b(\d{4})-(\d\d)-(\d\d)\b/, (m) => (+m[2]! >= 1 && +m[2]! <= 12 && +m[3]! >= 1 && +m[3]! <= 31 ? `${MONTHS[+m[2]! - 1]} ${ordinal(+m[3]!)}, ${year(+m[1]!)}` : null)],
  [new RegExp(`\\b((?:${MON})[a-z]*)\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?(?:,?\\s+((?:1[1-9]|20)\\d\\d))?\\b`), (m) => { const mo = MONTHS.find((x) => x === m[1] || x.slice(0, 3) === m[1] || (m[1] === 'Sept' && x === 'September')); return mo && +m[2]! > 0 && +m[2]! < 32 ? `${mo} ${ordinal(+m[2]!)}${m[3] ? `, ${year(+m[3])}` : ''}` : null; }],
  [/(US\$|[$€£¥₹])\s?(\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?)(?:\s?(k|K|mn?|M|bn?|B|tn?|T)\b|\s(thousand|million|billion|trillion)\b)?/, (m) => { const c = MONEY[m[1]!]!, big = m[4] ?? SCALE[m[3] ?? '']; if (big) return `${number(m[2]!)} ${big} ${c[1]}`; const [a, b] = m[2]!.replace(/,/g, '').split('.'), n = Number(a); if (a!.length > 15) return `${digits(a!)} ${c[1]}`; if (b && b.length !== 2) return `${number(m[2]!)} ${c[1]}`; const cents = b ? Number(b) : 0; return `${n || !cents ? `${say(n)} ${n === 1 ? c[0] : c[1]}` : ''}${n && cents ? ' and ' : ''}${cents ? `${say(cents)} ${cents === 1 ? c[2] : c[3]}` : ''}`; }],
  [/(?<![\d-])(?:\+\d{1,3}[\s-]?)?(?:\(\d{3}\)\s?|\d{3}[-.\s])\d{3}[-.\s]\d{4}(?!\d)|\b\d{3}-\d{4}\b/, (m) => m[0]!.replace(/^\+/, 'plus ').split(/[-.\s()]+/).filter(Boolean).map((x) => (x === 'plus' ? x : digits(x))).join(', ')],
  [/\b([01]?\d|2[0-3]):([0-5]\d)(?:\s?([ap])\.?m\b\.?)?/i, (m) => { const h = +m[1]!, mi = +m[2]!; return `${say(h)}${mi ? ` ${mi < 10 ? `oh ${ONES[mi]}` : say(mi)}` : m[3] ? '' : h > 12 || h === 0 ? ' hundred' : " o'clock"}${m[3] ? ` ${m[3].toUpperCase()} M` : ''}`; }],
  // "Your code is 4071": a code is read digit by digit.
  [/(?<=\b(?:code|PIN|passcode|OTP|extension|ext\.)(?:\s+(?:number|is))?\s*[:#]?\s*)\d{3,8}(?![\d]|[.,]\d|[\w%]|\s+(?:lines?|times|people|users|words|characters|days|hours|minutes)\b)/i, (m) => digits(m[0]!)],
  [/\b(1[0-2]|[1-9])\s?([ap])\.?m\b\.?/i, (m) => `${say(+m[1]!)} ${m[2]!.toUpperCase()} M`],
  [/(?<![\d/])(\d{1,2})\/(\d{1,2})\/((?:1[1-9]|20)\d\d)(?![\d/])/, (m) => { const [mo, d] = +m[1]! > 12 ? [+m[2]!, +m[1]!] : [+m[1]!, +m[2]!]; return mo > 0 && mo < 13 && d > 0 && d < 32 ? `${MONTHS[mo - 1]} ${ordinal(d)}, ${year(+m[3]!)}` : null; }],
  [/(?<![\d.-])(\d{1,4}(?:\.\d+)?)%?\s?[-–]\s?(\d{1,4}(?:\.\d+)?)\s?(%|km\/h|kWh|°C|°F|°|km|cm|mm|kg|mg|lbs|lb|oz|ft|mph|GB|MB|TB|GHz|mins|min|hrs|hr|secs|sec|ms|ml|m|g)(?![\w/])/, (m) => `${number(m[1]!)} to ${number(m[2]!)} ${m[3] === '%' ? 'percent' : UNIT[m[3]!]![1]}`],
  [/(?<![\w.])(-?)((?:\d{1,3}(?:,\d{3})+(?!\d)|\d+)(?:\.\d+)?)\s?%/, (m) => `${m[1] ? 'minus ' : ''}${number(m[2]!)} percent`],
  // "4 g/day": a dose with its rate. Half of it spoken as letters is a risk.
  [/(?<![\w.])((?:\d{1,3}(?:,\d{3})+(?!\d)|\d+)(?:\.\d+)?)\s?(kg|mg|ml|km|g|m)\/(day|week|month|year|dose|kg|ml|min|hr|h|s)(?![\w/])/, (m) => `${number(m[1]!)} ${UNIT[m[2]!]![m[1] === '1' ? 0 : 1]} per ${({ kg: 'kilogram', ml: 'milliliter', min: 'minute', hr: 'hour', h: 'hour', s: 'second' } as Record<string, string>)[m[3]!] ?? m[3]!}`],
  [/(?<![\w.])(-?)((?:\d{1,3}(?:,\d{3})+(?!\d)|\d+)(?:\.\d+)?)\s?(km\/h|kWh|°C|°F|°|km|cm|mm|kg|mg|lbs|lb|oz|ft|mph|GB|MB|TB|GHz|mins|min|hrs|hr|secs|sec|ms|ml|m|g)(?![\w/])/, (m) => `${m[1] ? 'minus ' : ''}${number(m[2]!)} ${UNIT[m[3]!]![m[2] === '1' ? 0 : 1]}`],
  [/\b(\d{1,4})(?:st|nd|rd|th)\b/, (m) => ordinal(+m[1]!)],
  [/(?<![\d/.])1\/2(?![\d/])/, () => 'one half'], [/(?<![\d/.])([13])\/4(?![\d/])/, (m) => (m[1] === '1' ? 'one quarter' : 'three quarters')],
  [/(?<![\d.-])(\d{1,4}(?:\.\d+)?)\s?[-–]\s?(\d{1,4}(?:\.\d+)?)(?![\d-]|\.\d)/, (m) => (+m[1]! < +m[2]! ? `${number(m[1]!)} to ${number(m[2]!)}` : null)],
  [/(?<=\b(?:in|since|by|until|from|of|year|before|after|during)\s)((?:1[1-9]|20)\d\d)(?![\d,.]\d|\d|\s?%)\b/i, (m) => year(+m[1]!)],
  [/\bNo\.\s?(\d+)\b/, (m) => `number ${number(m[1]!)}`], [/#(\d+)\b/, (m) => `number ${number(m[1]!)}`],
  [/(?<!\d\s(?:[A-Z][a-z]+\s){1,3}|\d(?:st|nd|rd|th)\s)\bDr\.(?=\s+[A-Z])/, () => 'Doctor'], [/(?<=[A-Z][a-z]+\s|\d(?:st|nd|rd|th)\s)Dr\./, () => 'Drive'],
  [/(?<=[A-Z][a-z]+\s|\d(?:st|nd|rd|th)\s)St\.(?!\s+[A-Z][a-z]+\s(?:St|Ave|Rd)\b)/, () => 'Street'], [/\bSt\.(?=\s+[A-Z])/, () => 'Saint'],
  [/(?<![\w.])(?:Mr\.|Mrs\.|Ms\.|Prof\.|vs\.|e\.g\.|i\.e\.|etc\.|approx\.|Jr\.|Sr\.|Inc\.|Ltd\.|Corp\.|Gen\.|Gov\.|Sen\.|Ave\.|Blvd\.|w\/o\b|w\/(?=\s)|&(?=\s))/, (m) => SHORT[m[0]!] ?? null],
  [/(?<=\b(?:World War|Chapter|Part|Phase|Act|Type|Title|Volume|Super Bowl|Rocky|Final Fantasy)\s)(?:XVI|XV|XIV|XIII|XII|XI|IX|VIII|VII|VI|IV|III|II)\b/, (m) => say(ROMAN[m[0]!]!)],
  [/(?<=\b(?:King|Queen|Pope|Elizabeth|Henry|Louis|Charles|George|Edward|James|William|John Paul|Benedict|Philip|Richard)\s)(?:XVI|XV|XIV|XIII|XII|XI|IX|VIII|VII|VI|IV|III|II)\b/, (m) => `the ${ordinal(ROMAN[m[0]!]!)}`],
  [/(?<![\w-])[A-Z]{2,5}(?:s\b|\b)(?![\w-])/, (m) => { const w = m[0]!.replace(/s$/, ''); return WORDS.has(w) ? null : `${[...w].join(' ')}${m[0]!.endsWith('s') ? "'s" : ''}`; }],
  [/(?<![\w.])-?(?:\d{1,3}(?:,\d{3})+(?!\d)|\d+)(?:\.\d+)?(?![\w]|\.\d)/, (m) => `${m[0]!.startsWith('-') ? 'minus ' : ''}${number(m[0]!.replace(/^-/, ''))}`],
];
/** Finds the first sign in the text that is not said as it is written, and goes on behind it. */
export function speakable(text: string): (string | Part)[] {
  const out: (string | Part)[] = []; let from = 0, plain = '';
  while (from < text.length) {
    let best: { at: number; end: number; say: string } | null = null;
    for (const [r, f] of RULES) { const g = new RegExp(r.source, `g${r.flags}`); g.lastIndex = from; for (let m = g.exec(text); m; m = g.exec(text)) { if (best && m.index >= best.at) break; const s = f([...m] as string[]); if (s) { best = { at: m.index, end: m.index + m[0].length, say: s.replace(/\s+/g, ' ').trim() }; break; } if (!m[0]) g.lastIndex++; } }
    if (!best) break;
    plain = text.slice(from, best.at); if (plain) out.push(plain); out.push({ as: text.slice(best.at, best.end), say: best.say }); from = best.end;
  }
  if (from < text.length) out.push(text.slice(from)); return out;
}
const xml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
/** The text to read, without the order that stands around it. */
export function toRead(raw: string): { text: string; order: string } {
  const t = raw.trim(), q = [...t.matchAll(/"([^"]{2,})"|“([^”]{2,})”|«([^»]{2,})»|(?<!\w)'([^']{12,})'(?!\w)/g)].sort((a, b) => b[0].length - a[0].length)[0], cue = /\b(?:speech|aloud|voice|audio|narrat\w*|read|say|speak|spoken|tts|synthesi[sz]e|pronounce)\b/i;
  const c = /^([^:\n]{3,160}):\s+([\s\S]{2,})$/.exec(t); if (c && cue.test(c[1]!) && !(q && c[2]!.trim().startsWith(q[0]))) { const tail = /\s+(?:in|with|using)\s+(?:an?\s+)?[\w\s,-]{0,40}\b(?:Spanish|French|German|Italian|Portuguese|Japanese|Chinese|Korean|Russian|Arabic|Hindi|Dutch|Polish|Turkish|voice|accent|wpm|words per minute)\.?$/i.exec(c[2]!); return tail && tail.index > 1 ? { text: c[2]!.slice(0, tail.index).trim(), order: `${c[1]!} ${tail[0]}` } : { text: c[2]!.trim(), order: c[1]! }; }
  if (q && cue.test(t.replace(q[0], ' '))) return { text: (q[1] ?? q[2] ?? q[3] ?? q[4])!.trim(), order: t.replace(q[0], ' ') };
  const ja = /^([\s\S]{2,}?)[。]?(?:を|と)(?:読み上げて|音声にして|話して)[^\n]{0,12}$/.exec(t); if (ja) return { text: ja[1]!.replace(/^「([\s\S]*)」$/, '$1'), order: t.slice(ja[1]!.length) };
  return { text: t, order: '' };
}

/** Sentences at the end that speak to us and not to the listener: "Include an estimated speaking time.", "Can this be sent to speech synthesis?" */
const TASK = /\b(?:ssml|durations?|speaking time|pronunciation|scripts?|audio|speech|synthesi[sz]\w*|tts|voice|listening|by ear|quantities|numbers|digits|clock|aloud|spoken|ambigu\w*|read(?:ing)? time)\b/i, ORDER = /^(?:and\s+|then\s+|also,?\s+|please\s+)*(?:include|provide|give|add|write out|spell out|estimate|show|list|return|output|make sure|use|keep|flag|tell|explain|check|note|mark|supply|produce|generate|convert|render|read|expand|say)\b/i, ASKS = /^(?:can|could|should|shall|is|are|does|do|will|would|what|how|which|may)\b[^.]*\?$/i, META = /\b(?:the (?:source|original|sender|system|booking system|record|author)\b[^.]{0,40}\b(?:did not|does not|didn't|doesn't|gave no|gives no|has no|had no)\b|\b(?:date|country|locale|time[- ]zone) (?:convention|format)\b)/i;
function tail(text: string): { text: string; order: string } {
  const all = text.split(/(?<=[.!?])\s+(?=[\p{Lu}"“])/u), cut: string[] = [];
  while (all.length > 1) { const s = all[all.length - 1]!.trim(); if ((ORDER.test(s) || ASKS.test(s)) && TASK.test(s) || (cut.length && META.test(s))) cut.unshift(all.pop()!); else break; }
  return { text: all.join(' '), order: cut.join(' ') };
}
export function voice(q: { text: string; question: string }, now = Date.now()): Answer {
  const first = toRead(q.text || q.question), end = q.text ? { text: first.text, order: '' } : tail(first.text), pair = { text: end.text, order: `${first.order} ${end.order}` }, text = pair.text.replace(/[^\S\n]+/g, ' ').slice(0, 5000), order = `${pair.order} ${q.text && q.question !== q.text ? q.question.replace(text, ' ') : ''}`; if (!/[\p{L}\p{N}]/u.test(text)) throw new InputError('Give "text": the words to read aloud.');
  if (pair.text.length > 5000) throw new InputError('Send at most 5,000 characters.');
  const tongue = /\b(Spanish|French|German|Italian|Portuguese|Japanese|Chinese|Korean|Russian|Arabic|Hindi|Dutch|Polish|Turkish)\b/.exec(order)?.[1] ?? null, latin = (text.match(/\p{Script=Latin}/gu) ?? []).length >= (text.match(/\p{L}/gu) ?? []).length * 0.8, english = !tongue && latin;
  const LANG: Record<string, string> = { Spanish: 'es-ES', French: 'fr-FR', German: 'de-DE', Italian: 'it-IT', Portuguese: 'pt-PT', Japanese: 'ja-JP', Chinese: 'zh-CN', Korean: 'ko-KR', Russian: 'ru-RU', Arabic: 'ar-SA', Hindi: 'hi-IN', Dutch: 'nl-NL', Polish: 'pl-PL', Turkish: 'tr-TR' }, lang = english ? (/\bBritish|UK\b/.test(order) ? 'en-GB' : 'en-US') : tongue ? LANG[tongue]! : /[\u3040-\u30ff]/.test(text) ? 'ja-JP' : /[\uac00-\ud7af]/.test(text) ? 'ko-KR' : /\p{Script=Han}/u.test(text) ? 'zh-CN' : /\p{Script=Cyrillic}/u.test(text) ? 'ru-RU' : /\p{Script=Arabic}/u.test(text) ? 'ar-SA' : 'und';
  const given = /\b(\d{2,3})\s*(?:words per minute|wpm)\b/i.exec(order), pace = given ? Math.min(300, Math.max(60, Number(given[1]))) : /\b(?:slow\w*|calm\w*|sooth\w*|relax\w*)\b/i.test(order) ? 125 : /\b(?:fast\w*|quick\w*|energetic|excited|upbeat)\b/i.test(order) ? 180 : 150, rate = Math.round((pace / 150) * 100), kind = /\b(?:female|woman|her voice)\b/i.test(order) ? 'female' : /\b(?:male|man|deep)\b/i.test(order) ? 'male' : 'neutral';
  // What the order says about the clock and the date. Without a word on it, a date such as 07/08/2027 has two readings.
  const h12 = /\b(?:twelve|12)[- ]hour\b|\bam\/pm\b|\ba\.?m\.? (?:and|or|\/) p\.?m\b/i.test(order), dayFirst = /\b(?:British|UK|European?|Australian|day[- ]first|DD\/MM)\b/i.test(order), monthFirst = /\b(?:US|American|month[- ]first|MM\/DD)\b/.test(order), SLASH = /^(\d{1,2})\/(\d{1,2})\/((?:1[1-9]|20)\d\d)$/;
  const both = (p: Part) => { const m = SLASH.exec(p.as); return m && +m[1]! <= 12 && +m[2]! <= 12 && m[1] !== m[2] ? { us: `${MONTHS[+m[1]! - 1]} ${ordinal(+m[2]!)}, ${year(+m[3]!)}`, other: `${MONTHS[+m[2]! - 1]} ${ordinal(+m[1]!)}, ${year(+m[3]!)}` } : null; };
  const fit = (p: string | Part): string | Part => { if (typeof p === 'string') return p; const t = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(p.as), d = both(p); if (t && h12) { const h = +t[1]!, mi = +t[2]!; return { as: p.as, say: `${say(h % 12 || 12)}${mi ? ` ${mi < 10 ? `oh ${ONES[mi]}` : say(mi)}` : ''} ${h < 12 ? 'A' : 'P'} M` }; } return d && dayFirst ? { as: p.as, say: d.other } : p; };
  const base = english ? speakable(text) : [text], parts = base.map(fit), twice = english && !dayFirst && !monthFirst ? parts.flatMap((p) => (typeof p === 'string' ? [] : both(p) ? [{ as: p.as, ...both(p)! }] : [])) : [], changed = parts.filter((p): p is Part => typeof p !== 'string'), spoken = parts.map((p) => (typeof p === 'string' ? p : p.say)).join('').replace(/\s+/g, ' ').trim();
  const body = parts.map((p) => (typeof p === 'string' ? xml(p) : `<sub alias="${xml(p.say)}">${xml(p.as)}</sub>`)).join('').split(/\n\s*\n/).map((p) => `<p>${p.trim()}</p>`).join('<break time="700ms"/>');
  const ssml = `<speak version="1.1" xmlns="http://www.w3.org/2001/10/synthesis" xml:lang="${lang}"><voice gender="${kind}"><prosody rate="${rate}%">${body}</prosody></voice></speak>`;
  const cjk = (spoken.match(/[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/g) ?? []).length, words = (spoken.replace(/[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/g, ' ').match(/[\p{L}\p{N}']+/gu) ?? []).length, stops = (spoken.match(/[.!?。！？](?=\s|$)/g) ?? []).length, commas = (spoken.match(/[,;:、](?=\s|$)/g) ?? []).length, seconds = Math.round(((words / pace) * 60 + (cjk / 330) * 60 * (150 / pace) + Math.max(0, stops - 1) * 0.5 + commas * 0.2) * 10) / 10;
  const doubt = english ? [...new Set((text.toLowerCase().match(/[a-z]+/g) ?? []).filter((w) => Object.hasOwn(TWO, w)))].map((w) => ({ word: w, readings: TWO[w]! })) : [], slash = english ? /(?<![\d/])(\d{1,2})\/(\d{1,2})\/(\d{2,4})(?![\d/])/.exec(text) : null; if (slash && +slash[1]! <= 12 && +slash[2]! <= 12 && slash[1] !== slash[2]) doubt.unshift({ word: slash[0], readings: dayFirst ? 'we read the day first, as the order says' : monthFirst ? 'we read the month first, as in the US' : 'we read the month first, as in the US; most other countries put the day first' });
  const other = twice.length ? parts.map((p) => (typeof p === 'string' ? p : both(p)?.other ?? p.say)).join('').replace(/\s+/g, ' ').trim() : '', warn = twice.length ? `Not ready to send yet: ${list(twice.map((d) => `${d.as} can be ${d.us} or ${d.other}`))}, and nothing in the text or the order names a country or a date convention. Ask the sender which one is meant; a speech engine would choose without a word of doubt. The script below reads the month first. With the day first it says: "${clean(other, 600)}" ` : '';
  const show = changed.filter((c) => c.as.toLowerCase() !== c.say.toLowerCase()).slice(0, 8);
  return { status: twice.length ? 'ambiguous_date' : 'script_ready', text: clean(text, 5000), spoken_text: spoken, ssml, estimated_duration_sec: seconds, word_count: words || cjk, language: lang, voice_profile: `${kind} voice, ${pace} words per minute`, replaced: changed.map((c) => ({ written: c.as, spoken: c.say })), two_readings: doubt, audio_url: null, source: 'rules for reading aloud; SSML 1.1 of the W3C', as_of: new Date(now).toISOString(),
    answer: `${warn}${twice.length ? 'The script, about' : 'Ready to be spoken, about'} ${seconds} seconds (${words || cjk} ${words ? 'words' : 'characters'}) with a ${kind} voice at ${pace} words per minute, ${lang}. Spoken text: "${clean(spoken, 1200)}"${show.length ? ` Written out for the voice: ${list(show.map((c) => `${clean(c.as, 40)} as "${clean(c.say, 90)}"`))}.` : ''}${!doubt.length && show.length ? ` Check by ear: ${list(show.slice(0, 4).map((c) => `"${clean(c.say, 60)}"`))}.` : ''}${doubt.length ? ` Check by ear: ${list(doubt.slice(0, 5).map((d) => `${d.word} (${d.readings})`))}.` : ''} SSML: ${clean(ssml, 2500)} This is the script for a speech engine such as Polly, Google or Azure. We made no sound file.${english ? '' : ' For this language we changed no numbers or short forms.'}` };
}
