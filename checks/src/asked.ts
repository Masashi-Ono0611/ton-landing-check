import { InputError, clean, type Answer } from './errors.ts';
import { localDay } from './place.ts';
import { placeOnly } from './weather.ts';

/** The network often puts a whole question in the field of one value. These take the value out of it. When there is no single one, the text stays as it is and the check says what is missing. */

/** "Is api.github.com up?" is api.github.com. Two different addresses are not one. */
export function siteIn(text: string): string {
  const t = text.trim();
  if (!/\s/.test(t)) return t;
  const found = (t.match(/\b(?:h(?:tt|xx)ps?:\/\/[^\s"'<>]+|(?:[\w.+-]+@)?(?:[a-z0-9_-]+(?:\.|\[\.\]))+[a-z]{2,}(?::\d+)?(?:\/[^\s"'<>]*)?)/gi) ?? []).map((x) => x.replace(/[?!.,;:)\]]+$/, ''));
  return new Set(found.map((x) => x.replace(/^(?:[^/]*:\/\/)?[^/]*/, (h) => h.toLowerCase()))).size === 1 ? found[0]! : t;
}

const FAMOUS: Record<string, string> = { log4shell: '2021-44228', heartbleed: '2014-0160', shellshock: '2014-6271', eternalblue: '2017-0144', meltdown: '2017-5754', bluekeep: '2019-0708', zerologon: '2020-1472', printnightmare: '2021-34527', dirtycow: '2016-5195', dirtypipe: '2022-0847', follina: '2022-30190', spring4shell: '2022-22965', text4shell: '2022-42889', regresshion: '2024-6387', citrixbleed: '2023-4966', pwnkit: '2021-4034', smbghost: '2020-0796', sigred: '2020-1350', poodle: '2014-3566' };
/** A famous bug has a name that people use in place of its number. */
export function cveIn(text: string): string {
  if (/CVE-\d{4}-\d{4,}/i.test(text)) return text;
  const t = text.toLowerCase().replace(/[\s_-]+/g, ''), hit = Object.keys(FAMOUS).filter((k) => new RegExp(k.replace(/^dirty|^citrix/, '$&[\\s_-]?'), 'i').test(text) && t.includes(k) && !new RegExp(`${k}[\\s_-]?2\\b|bleed[\\s_-]?2\\b`, 'i').test(text));
  return hit.length === 1 ? `CVE-${FAMOUS[hit[0]!]}` : text;
}

/** "CVE-2022-22965, the Log4Shell vulnerability": the name belongs to another number, and an answer without a word on it would confirm it. */
export function nickname(text: string, a: Answer): Answer {
  const ids = [...new Set((text.match(/\bCVE-\d{4}-\d{4,}\b/gi) ?? []).map((x) => x.toUpperCase()))], id = ids[0]; if (ids.length !== 1 || !id) return a;
  const show = (k: string) => (k === 'smbghost' ? 'SMBGhost' : k === 'printnightmare' ? 'PrintNightmare' : k[0]!.toUpperCase() + k.slice(1).replace(/shell$/, 'Shell').replace(/keep$/, 'Keep').replace(/logon$/, 'logon')), mine = Object.keys(FAMOUS).find((k) => `CVE-${FAMOUS[k]}` === id);
  const rest = text.replace(new RegExp(id, 'i'), '\u0001'), near = Object.keys(FAMOUS).find((k) => { const n = k.replace(/^dirty|^citrix/, '$&[\\s_-]?'); return new RegExp(`\u0001[^.?!]{0,24}?\\b${n}\\b|\\b${n}\\b[^.?!]{0,12}?\u0001`, 'i').test(rest); });
  const between = near ? new RegExp(`\u0001[^.?!]*?${near.slice(0, 5)}|${near.slice(0, 5)}[^.?!]*?\u0001`, 'i').exec(rest)?.[0] ?? '' : '';
  if (near && `CVE-${FAMOUS[near]}` !== id && !/\b(?:not|unlike|than|and|versus|vs|nor|like|after|before|or|related|similar)\b/i.test(between)) return { ...a, name_fits: false, answer: `Note: ${show(near)} is the name of CVE-${FAMOUS[near]}, and not of ${id}${mine ? `, which is known as ${show(mine)}` : ''}. ${a.answer}` };
  if (near && `CVE-${FAMOUS[near]}` === id && /^(?:is|was)\b/i.test(text) && !/\b(?:not|n't|before|after|worse|related|similar|like)\b/i.test(between)) return { ...a, name_fits: true, answer: `Yes, ${id} is ${show(near)}. ${a.answer}` };
  if (/\bwanna ?cry\b/i.test(text) && id === 'CVE-2017-0144') return { ...a, answer: `WannaCry spread through this flaw, with the EternalBlue exploit. ${a.answer}` };
  return a;
}

/** Words that stand before a legal form without being a name: "a German AG", "the company Ltd". */
const NO_NAME = new Set('the a an and or of for to in on at by as is are was were be any our my your his her its their this that these those with from about into than not no new old big small large private public listed unlisted german swiss french dutch british english italian spanish danish swedish austrian belgian european american foreign local parent holding group company companies firm firms entity entities business supplier suppliers vendor vendors client customer counterparty issuer subsidiary identify find check verify confirm register registered called named versus every each some one two which what whose typical standard'.split(' '));
/** "adidas AG", "easyJet plc", "bet365 Group Limited": a name that its owner writes with a small first letter, in front of a legal form. Null when there is none, or more than one. */
export function lowerFirm(text: string): string | null {
  const hits = [...text.matchAll(/(?<![\p{L}\d.@/-])(\p{Ll}[\p{L}\d&'’-]{1,30}(?:\s+\p{Lu}[\p{L}\d&'’-]{1,30}){0,3}),?\s+(AG|SE|S\.A\.|SA|SpA|S\.p\.A\.|N\.V\.|NV|B\.V\.|BV|PLC|plc|Inc\.?|Corp\.?|Corporation|Ltd\.?|Limited|LLC|LLP|GmbH|KGaA|AB|ASA|A\/S|Oyj)(?![\p{L}\d])/gu)]
    // A capital behind a word of plain small letters starts the name itself: "identify Siemens AG". Only "bet365 Group" and "easyJet Airline" go on.
    .filter((m) => !NO_NAME.has(m[1]!.split(/\s/)[0]!.toLowerCase()) && (!/\s/.test(m[1]!) || /^\p{Ll}+[\p{Lu}\d]/u.test(m[1]!) || /^\S+(?:\s+(?:Group|Holdings?|International))+$/.test(m[1]!)));
  const names = [...new Set(hits.map((m) => `${m[1]} ${m[2]!.replace(/(?<=\b(?:Inc|Corp|Ltd))\.$/, '')}`))]; return names.length === 1 ? names[0]! : null;
}
/** "A corporate record for Beiersdorf Aktiengesellschaft, the German skincare manufacturer": the one name with its legal form inside a sentence. Null when there is none, or more than one. */
export function firmIn(text: string): string | null {
  const all = [...text.matchAll(/(?<![\p{L}\d])((?:\p{Lu}[\p{L}\d&.'’-]*\s+){1,5})(Aktiengesellschaft|AG|SE|GmbH|KGaA|PLC|plc|Inc\.?|Corporation|Corp\.?|Limited|Ltd\.?|N\.V\.|S\.p\.A\.|ASA|AB|Oyj|Company)(?![\p{L}\d])/gu)].map((m) => `${m[1]!.trim().replace(/^(?:(?:The|Our|We|Is|Are|Does|Did|Has|Can|Could|Please|For|German|French|Swiss|Dutch|Italian|Swedish|Danish|Norwegian|Finnish|Austrian|Belgian|Spanish)\s+)+/u, '')} ${m[2]!}`.trim()).filter((x) => /\s/.test(x)); const one = [...new Set(all)]; return one.length === 1 ? one[0]! : null;
}
/** "Is Siemens AG an active company in Germany?" asks about Siemens AG. */
export function companyIn(text: string): { name: string; where: string } {
  const t = clean(text, 400).replace(/[?.!\s]+$/, ''), none = { name: text, where: '' };
  const firm = t.split(/\s+/).length > 12 && !/\b(?:incorporated|registered)\s+in\b/i.test(t) ? firmIn(t) : null, land = firm ? /\b(?:this|the)\s+(German|French|Swiss|Dutch|British|Italian|Swedish|Danish|Norwegian|Finnish|Austrian|Belgian|Spanish)\s+(?:entity|company|group|firm|[a-z]+\s+company)\b/.exec(t)?.[1] : undefined; if (firm) return { name: firm, where: !land ? /\b(?:headquartered|based)\s+in\s+(?:the\s+)?(Germany|France|Switzerland|Sweden|Denmark|Norway|Finland|Austria|Belgium|Spain|Italy|Netherlands|United Kingdom|United States|Ireland|Japan|Canada)\b/.exec(t)?.[1] ?? '' : land ? ({ German: 'Germany', French: 'France', Swiss: 'Switzerland', Dutch: 'Netherlands', British: 'United Kingdom', Italian: 'Italy', Swedish: 'Sweden', Danish: 'Denmark', Norwegian: 'Norway', Finnish: 'Finland', Austrian: 'Austria', Belgian: 'Belgium', Spanish: 'Spain' } as Record<string, string>)[land]! : '' };
  // "Which GLEIF entry matches Danone incorporated in France, and what legal identifier does it contain?"
  const entry = /\bwhich\s+(?:GLEIF|LEI|register|registry)\s+(?:entry|record)\s+(?:matches|belongs to|is for|describes)\s+((?:\p{Lu}[\p{L}\d.&'’-]*)(?:\s+\p{Lu}[\p{L}\d.&'’-]*){0,4}),?\s+(?:incorporated|registered|headquartered|based)\s+in\s+(?:the\s+)?(\p{Lu}\p{L}+(?:\s+\p{Lu}\p{L}+)?)/iu.exec(t); if (entry && /^\p{Lu}/u.test(entry[1]!) && /^\p{Lu}/u.test(entry[2]!)) return { name: entry[1]!, where: entry[2]! };
  // "An identifier for Deutsche Lufthansa Aktiengesellschaft, incorporated in Germany."
  const whole = /(?<![\p{L}\d])((?:\p{Lu}[\p{L}.&'’-]*\s+){1,5}(?:Aktiengesellschaft|AG|SE|SA|S\.A\.|AB|ASA|A\/S|N\.V\.|NV|GmbH|KGaA|Ltd\.?|Limited|PLC|plc|Inc\.?|Corporation|Corp\.?|S\.p\.A\.|Oyj)),\s+(?:incorporated|registered|headquartered|based)\s+in\s+(?:the\s+)?(\p{Lu}\p{L}+(?:\s+\p{Lu}\p{L}+)?)/u.exec(t), named = whole?.[1]!.replace(/^(?:(?:Is|Are|Was|Does|Did|Has|Have|Can|Could|What|Which|Who|Where|Our|My|For|Of|The|Please|Find|Identify|Check|Confirm|Show|Give|Tell|Look)\s+)+/u, ''); if (whole && named && /\s/.test(named)) return { name: named, where: whole[2]! };
  // "a vendor entry for A.P. Møller - Mærsk A/S, the Danish shipping group": a name with its legal form, and a dash inside.
  const dash = /(?<![\p{L}\d])((?:\p{Lu}[\p{L}.&]*\s+){1,4}[-–]\s+(?:\p{Lu}[\p{L}.&]*\s+){1,3}(?:A\/S|AG|SE|SA|AB|ASA|Ltd|PLC|plc|NV|Inc\.?))(?![\p{L}\d])/u.exec(t); if (dash) return { name: dash[1]!, where: '' };
  const is = /^(?:is|are)\s+(.+?)\s+(?:(?:(?:an?|the|still|currently|really|actually)\s+)+(?:real|legal|active|legitimate)|active|registered|legitimate|legit|incorporated|dissolved|in good standing)\b(?:.*?\b(?:in|of)\s+(?:the state of\s+)?(\p{Lu}[\p{L} .]*))?/iu.exec(t);
  if (is) return { name: is[1]!, where: is[2] && /^\p{Lu}/u.test(is[2]) ? is[2] : '' };
  const formal = /^what (?:is|was) the legal name of\s+(.+?)(?:['’]s\s+(?:parent|holding)(?:\s+company)?)?(?:,|\s+and\s+(?:where|who|when|what|how|does|is)\b|$)/i.exec(t); if (formal) return { name: formal[1]!, where: '' };
  const lei = /\b(?:LEI|legal entity identifier|registration number|register number|company number)\s+(?:of|for)\s+(\p{Lu}.+?)(?:,|;|\s+(?:in|as)\s|\s+and\s+(?=\p{Ll})|$)/u.exec(t); if (lei) return { name: lei[1]!, where: '' };
  const m = /^what (?:does|do)\s+(.+?)\s+(?:do|make|sell)$/i.exec(t) ?? /^(?:who|what) (?:is|are) the (?:CIK(?: number)?|ticker(?: symbol)?|legal name|ceo|cfo|chairman|chairwoman|chairperson|chair|president|chief executive|headquarters|industry|founders?|size|website) of\s+(.+)$/i.exec(t) ?? /^how many (?:people|employees|staff) (?:does|do|work (?:at|for))\s+(.+?)(?:\s+(?:have|employ))?$/i.exec(t) ?? /^(?:where|when) (?:is|was|are)\s+(.+?)\s+(?:based|headquartered|located|founded|started)$/i.exec(t) ?? /^(?:tell me about|company profile (?:of|for)|profile (?:of|for))\s+(?:the company\s+)?(.+)$/i.exec(t);
  if (m) return { name: m[1]!, where: '' };
  const trade = /^(?:what|which) (?:industry|sector|business|field) (?:is|are)\s+(.+?)\s+(?:in|part of|active in)$/i.exec(t); if (trade) return { name: trade[1]!, where: '' };
  const staff = /^(?:does|do)\s+(.+?)\s+(?:have|employ)\s+(?:more|over|fewer|less|at least|above|under)\b/i.exec(t); if (staff) return { name: staff[1]!, where: '' };
  const who = /^who\s+(?:founded|started|created|runs|leads|owns|chairs)\s+(.+?)(?:,?\s+and\s+(?:when|where|in what year)\b.*)?$/i.exec(t) ?? /^(?:what year|when) (?:was|did)\s+(.+?)\s+(?:founded|started|start|begin)(?:,?\s+and\s+.*)?$/i.exec(t); if (who) return { name: who[1]!, where: '' };
  // "Our file for a new counterparty, Airbus SE, needs the LEI": the one name with a legal form is the company.
  const legal = [...new Set([...clean(text, 800).matchAll(/(?<![\p{L}\d])((?:\p{Lu}[\p{L}\d&.'’-]*\s+(?:(?:of|de|du|la|&)\s+)?){0,4}\p{Lu}[\p{L}\d&.'’-]*,?\s+(?:AG|SE|S\.?A\.?|SpA|S\.p\.A\.|N\.?V\.?|B\.?V\.?|PLC|plc|Inc\.?|Corp\.?|Corporation|Ltd\.?|Limited|LLC|LLP|GmbH|KGaA|AB|ASA|A\/S|Oyj))(?![\p{L}\d])/gu)].map((x) => x[1]!.replace(/^(?:(?:Is|Are|Was|Does|Did|Has|Can|Please|Check|Verify|For|Our|The|We|Give|Find|Look|On|In|Before|Whether|That|LEI|KYC)\s+)+/, '').replace(/(?<=\p{L}{2})\.$/u, (d, at: number, s: string) => (/\b(?:Inc|Corp|Ltd)\.$/.test(s) ? d : ''))))];
  const low = lowerFirm(clean(text, 800)); if (low && text.split(/\s+/).length > 5 && (!legal.length || legal.length === 1 && low.endsWith(legal[0]!))) return { name: low, where: '' };
  return text.split(/\s+/).length > 5 && legal.length === 1 && /\s/.test(legal[0]!) ? { name: legal[0]!, where: '' } : none;
}

/** "How has Lake Mead changed?" asks about Lake Mead. */
export function changedPlace(text: string): string {
  const t = clean(text, 400).replace(/[?.!\s]+$/, '');
  return /^how (?:green|dry|wet|snowy|built[- ]up|bare)\s+(?:is|was|are)\s+(?:the (?=(?:lake|city|area|region)\b))?(\p{Lu}.*?)(?=\s+(?:now|today|right|this|compared|versus|vs|than|in|at)\b|,|$)/iu.exec(t)?.[1] ?? /^(?:how (?:much )?)?(?:has|have|did|is|was)\s+(?:the (?=(?:lake|city|area|region)\b))?(\p{Lu}.*?)\s+(?:chang|shr[aiu]nk|gr[eo]w|flood|burn|expand|recover|dr(?:y|ied))\w*\b/iu.exec(t)?.[1] ?? text;
}

const TOPIC = String.raw`(?:tornado|hurricane|typhoon|cyclone|tropical|severe|thunder|wind|storm|flood|flash|blizzard|winter|snow|weather|warnings?|watch(?:es)?|alerts?|risk|advisory|advisories|PM ?(?:2\.5|10)|ozone|smog|pollution|AQI|air|quality|index|levels?)`;
/** Only after the map did not know the full text: "Storm Lake" is a city, and "Los Angeles PM2.5" is not. */
export const withoutTopic = (text: string) => { const t = placeOnly(text).replace(/^(?:the\s+)?(?:(?:central|downtown|midtown|inner|greater|metropolitan|rural|city cent(?:er|re) of|cent(?:er|re) of|city of|outskirts of|suburbs of|middle of)\s+)+/i, ''), s = placeOnly(t.replace(new RegExp(String.raw`(?:[\s,:-]+${TOPIC})+$`, 'i'), '')); return /\p{L}{2}/u.test(s) ? s : t; };

const MONTH = String.raw`(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)`;
/** The month in a question for a yearly number, and the question without it. */
export function monthIn(text: string): { month: string; rest: string } | null {
  const m = new RegExp(String.raw`\s*\b(?:in|for|as of|during)?\s*\b(${MONTH}\.?,?\s+(?:of\s+)?20\d\d)\b`, 'i').exec(text);
  return m ? { month: m[1]!, rest: `${text.slice(0, m.index)}${text.slice(m.index + m[0].length)}`.trim() } : null;
}
/** Asks once more without the month, and says so first. */
export async function withoutMonth(indicator: string, ask: (indicator: string) => Promise<Answer>): Promise<Answer> {
  try { return await ask(indicator); } catch (e) {
    const m = e instanceof InputError ? monthIn(indicator) : null;
    if (!m) throw e;
    const a = await ask(m.rest);
    return { ...a, answer: `We have no figure for ${m.month}, because this source has yearly figures only. ${a.answer}` };
  }
}

const OFF: Record<string, string> = { EST: '-05:00', EDT: '-04:00', CST: '-06:00', CDT: '-05:00', MST: '-07:00', MDT: '-06:00', PST: '-08:00', PDT: '-07:00', CET: '+01:00', CEST: '+02:00', BST: '+01:00', GMT: 'Z', UTC: 'Z' };
const LONG: Record<string, string> = { 'eastern standard': 'EST', 'eastern daylight': 'EDT', 'pacific standard': 'PST', 'pacific daylight': 'PDT', 'central european summer': 'CEST', 'central european': 'CET', 'british summer': 'BST' };
/** "December 22, 2026, from 07:00 to 08:00 Eastern Standard Time": one day in words and the first clock time after it or before it. */
export function hourSaid(text: string): string | null {
  const t = clean(text, 900).replace(/\bChristmas(?: Day)?,?\s+(20\d\d)\b/gi, '25 December $1').replace(/\bChristmas Eve,?\s+(20\d\d)\b/gi, '24 December $1').replace(/\bNew Year['’]?s Day,?\s+(20\d\d)\b/gi, '1 January $1').replace(/\b(?:noon|midday)\b/gi, '12:00').replace(/\bbetween midnight\b|\bfrom midnight\b|\bat midnight\b/gi, (w) => `${w.slice(0, -8)}00:00`), N = 'january|february|march|april|may|june|july|august|september|october|november|december', a = [...t.matchAll(new RegExp(`\\b(${N})\\s+(\\d{1,2})(?:st|nd|rd|th)?,?\\s+(20\\d\\d)\\b`, 'gi'))].map((m) => [m[3]!, m[1]!, m[2]!]), b = [...t.matchAll(new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+(${N}),?\\s+(20\\d\\d)\\b`, 'gi'))].map((m) => [m[3]!, m[2]!, m[1]!]), c = [...t.matchAll(/\b(20\d\d)-(\d\d)-(\d\d)\b/g)].map((m) => m[0]);
  const days = [...new Set([...[...a, ...b].map(([y, m, d]) => `${y}-${String(N.split('|').indexOf(m!.toLowerCase()) + 1).padStart(2, '0')}-${d!.padStart(2, '0')}`), ...c])]; if (days.length !== 1) return null;
  const h = /\b(\d{1,2})(?::(\d{2}))?\s*([ap])\.?m\b\.?|\b(\d{1,2}):(\d{2})(?!\d)/i.exec(t); if (!h) return null;
  // "from 5 to 6 pm": the half of the day stands only behind the second time.
  const first = /(?:\b(?:from|between)\s+|(?<![\d:.-])(?=\d{1,2}(?::\d{2})?\s*[-–]))(\d{1,2})(?::(\d{2}))?\s*(?:to|and|-|–)\s*(\d{1,2})(?::\d{2})?\s*([ap])\.?m\b/i.exec(t), half = first?.[4] ?? h[3], raw = first ? +first[1]! : h[3] ? +h[1]! : +h[4]!, min = (first ? first[2] : h[3] ? h[2] : h[5]) ?? '00';
  const pm = half ? /p/i.test(half) !== (!!first && +first[3]! % 12 < raw % 12 ) : false, hour = half ? (raw % 12) + (pm ? 12 : 0) : raw; if (hour > 23) return null;
  const word = Object.keys(LONG).find((k) => new RegExp(`\\b${k} time\\b`, 'i').test(t)), shift = /\b(?:UTC|GMT)\s?([+-])(\d{1,2})(?::?(\d{2}))?\b/.exec(t), zone = word ? LONG[word]! : /\b(EST|EDT|CST|CDT|MST|MDT|PST|PDT|CET|CEST|BST|GMT|UTC)\b/.exec(t)?.[1];
  return `${days[0]}T${String(hour).padStart(2, '0')}:${min}${shift ? `${shift[1]}${shift[2]!.padStart(2, '0')}:${shift[3] ?? '00'}` : zone ? OFF[zone] : ''}`;
}
/** The hour that a question about a price means. `taken` is true when we chose the hour. */
export function hourIn(text: string, zone: string, now: number): { text: string; taken: boolean } {
  const t = clean(text, 300);
  if (/\d{4}-\d{2}-\d{2}/.test(t)) return { text, taken: false };
  // Another day that we do not read must not become today.
  if (/\b(?:yesterday|last|next|ago|(?:mon|tues|wednes|thurs|fri|satur|sun)day|20\d\d)\b|\d\/\d/i.test(t) || new RegExp(String.raw`\b${MONTH}\.?\s+\d|\d\s+${MONTH}\b`, 'i').test(t)) return { text, taken: false };
  const today = localDay(now, zone), day = /\btomorrow\b/i.test(t) ? new Date(Date.parse(today) + 86_400_000).toISOString().slice(0, 10) : today, at = /\b(\d{1,2})(?::(\d{2}))?\s*([ap])\.?m\b|\b(\d{1,2}):(\d{2})(?!\d)/i.exec(t);
  // A time zone of its own, or a time in words, is not read here. The check then asks for the full time.
  if (/\d{1,2}:\d{2}(?::\d{2})?\s*(?:Z\b|[+-]\d)|\b(?:noon|midnight|midday|morning|afternoon|evening|night|hours?|o'?clock|[ECMP][SD]?T|CES?T)\b/i.test(t) || /\d\s*[ap]\.?m\.?.*(?:[+-]\d)/i.test(t)) return { text, taken: false };
  if (at) {
    const h = at[3] ? (Number(at[1]) % 12) + (/p/i.test(at[3]) ? 12 : 0) : Number(at[4]);
    return { text: `${day} ${String(h).padStart(2, '0')}:${at[2] ?? at[5] ?? '00'}${/\b(?:UTC|GMT)\b/.test(t) ? 'Z' : ''}`, taken: false };
  }
  if (!/\btomorrow\b/i.test(t)) return { text: `${new Date(now).toISOString().slice(0, 13)}:00Z`, taken: true };
  return { text: `${day} ${new Intl.DateTimeFormat('en-GB', { timeZone: zone, hourCycle: 'h23', hour: '2-digit' }).format(now)}:00`, taken: true };
}
/** "Miami yesterday" and "Lisbon on Dec 27" without the day. Only a record of the past may use this. */
export const withoutDate = (text: string) => { const s = clean(text, 300).replace(new RegExp(String.raw`[\s,]+(?:on\s+)?(?:yesterday|\d{4}-\d{2}-\d{2}|\d{1,2}/\d{1,2}/\d{4}|${MONTH}\.?\s+\d{1,2}(?:st|nd|rd|th)?(?:,?\s+\d{4})?|\d{1,2}(?:st|nd|rd|th)?\s+${MONTH}\.?(?:,?\s+\d{4})?)[?.!\s]*$`, 'i'), ''); return /\p{L}{2}/u.test(s) ? s : text; };
