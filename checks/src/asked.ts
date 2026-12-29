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

/** "Is Siemens AG an active company in Germany?" asks about Siemens AG. */
export function companyIn(text: string): { name: string; where: string } {
  const t = clean(text, 400).replace(/[?.!\s]+$/, ''), none = { name: text, where: '' };
  const is = /^(?:is|are)\s+(.+?)\s+(?:(?:(?:an?|the|still|currently|really|actually)\s+)+(?:real|legal|active|legitimate)|active|registered|legitimate|legit|incorporated|dissolved|in good standing)\b(?:.*?\b(?:in|of)\s+(?:the state of\s+)?(\p{Lu}[\p{L} .]*))?/iu.exec(t);
  if (is) return { name: is[1]!, where: is[2] && /^\p{Lu}/u.test(is[2]) ? is[2] : '' };
  const m = /^what (?:does|do)\s+(.+?)\s+(?:do|make|sell)$/i.exec(t) ?? /^(?:who|what) (?:is|are) the (?:ceo|chief executive|headquarters|industry|founders?|size|website) of\s+(.+)$/i.exec(t) ?? /^how many (?:people|employees|staff) (?:does|do|work (?:at|for))\s+(.+?)(?:\s+(?:have|employ))?$/i.exec(t) ?? /^(?:where|when) (?:is|was|are)\s+(.+?)\s+(?:based|headquartered|located|founded|started)$/i.exec(t) ?? /^(?:tell me about|company profile (?:of|for)|profile (?:of|for))\s+(?:the company\s+)?(.+)$/i.exec(t);
  return m ? { name: m[1]!, where: '' } : none;
}

/** "How has Lake Mead changed?" asks about Lake Mead. */
export function changedPlace(text: string): string {
  const t = clean(text, 400).replace(/[?.!\s]+$/, '');
  return /^(?:how (?:much )?)?(?:has|have|did|is|was)\s+(?:the (?=(?:lake|city|area|region)\b))?(\p{Lu}.*?)\s+(?:chang|shr[aiu]nk|gr[eo]w|flood|burn|expand|recover|dr(?:y|ied))\w*\b/iu.exec(t)?.[1] ?? text;
}

const TOPIC = String.raw`(?:tornado|hurricane|typhoon|cyclone|tropical|severe|thunder|wind|storm|flood|flash|blizzard|winter|snow|weather|warnings?|watch(?:es)?|alerts?|risk|advisory|advisories|PM ?(?:2\.5|10)|ozone|smog|pollution|AQI|air|quality|index|levels?)`;
/** Only after the map did not know the full text: "Storm Lake" is a city, and "Los Angeles PM2.5" is not. */
export const withoutTopic = (text: string) => { const t = placeOnly(text), s = placeOnly(t.replace(new RegExp(String.raw`(?:[\s,:-]+${TOPIC})+$`, 'i'), '')); return /\p{L}{2}/u.test(s) ? s : t; };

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
