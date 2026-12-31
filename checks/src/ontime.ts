import { type Answer } from './errors.ts';
import { moment, type Cities } from './place.ts';

/*
 * "3 to 5 business days, ordered on the 24th, came on the 4th. Late?" is a count. A language model gets such counts wrong, so code does them.
 * Null means that the text is not clear enough for a count, and then nothing is claimed here.
 */
const DAY = 86_400_000, M = '(jan|feb|mar|apr|may|june?|july?|aug|sept?|oct|nov|dec)[a-z]*\\.?', MONTHS = 'jan feb mar apr may jun jul aug sep oct nov dec'.split(' ');
const START = /\b(?:order(?:ed)?(?: placed)?|bought|purchased|shipped|sent|posted|mailed|dispatched|picked up|pick-?up|collected|handed (?:over|in)|tendered)\b/gi, END = /\b(?:deliver(?:ed|y)|arriv(?:ed|al)|received|came|got here|turned up)\b/gi, DUE = /\b(?:promised|due|guaranteed|expected|estimated|scheduled|deadline|no later than|on or before)\b/gi;
type Role = 'start' | 'end' | 'due';
const show = (d: number) => new Date(d).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).replace(',', '');
const n = (x: number, one: string) => `${x} ${one}${x === 1 ? '' : 's'}`;
export function dates(text: string, now: number): { at: number; day: number }[] {
  const out: { at: number; y: number | null; m: number; d: number }[] = [], month = (s: string) => MONTHS.indexOf(s.slice(0, 3).toLowerCase());
  for (const x of text.matchAll(/\b(20\d\d)-(\d\d)-(\d\d)\b/g)) out.push({ at: x.index, y: +x[1]!, m: +x[2]! - 1, d: +x[3]! });
  for (const x of text.matchAll(new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?${M}(?:,?\\s+(20\\d\\d))?\\b`, 'gi'))) out.push({ at: x.index, y: x[3] ? +x[3] : null, m: month(x[2]!), d: +x[1]! });
  for (const x of text.matchAll(new RegExp(`\\b${M}\\s+(\\d{1,2})(?:st|nd|rd|th)?(?![\\d:])(?:,?\\s+(20\\d\\d))?\\b`, 'gi'))) if (!out.some((o) => o.at < x.index && x.index - o.at < 12 && o.m === month(x[1]!))) out.push({ at: x.index, y: x[3] ? +x[3] : null, m: month(x[1]!), d: +x[2]! });
  // Without a year, the date nearest to the ones with a year is meant: "31 December 2025 ... 1 January".
  const sure = out.find((o) => o.y), near = sure ? Date.UTC(sure.y!, sure.m, sure.d) : now, base = new Date(near).getUTCFullYear(), yearOf = (o: { m: number; d: number }) => [base - 1, base, base + 1].reduce((a, b) => (Math.abs(Date.UTC(b, o.m, o.d) - near) < Math.abs(Date.UTC(a, o.m, o.d) - near) ? b : a));
  return out.sort((a, b) => a.at - b.at).flatMap((o) => { const day = Date.UTC(o.y ?? yearOf(o), o.m, o.d), v = new Date(day); return v.getUTCMonth() === o.m && v.getUTCDate() === o.d ? [{ at: o.at, day }] : []; });
}
/** What a date is, from the nearest word before it in the same sentence. */
function roles(text: string, all: { at: number; day: number }[]): Partial<Record<Role, number>> | null {
  const got: Partial<Record<Role, number>> = {}; let from = 0;
  for (const x of all) {
    const before = text.slice(from, x.at).split(/[.;?!]\s/).at(-1)!, last = (re: RegExp) => [...before.matchAll(re)].at(-1)?.index ?? -1, s = last(START), e = last(END), d = last(DUE), top = Math.max(s, e, d); from = x.at;
    if (top < 0) return null; // a date whose role we do not know can change the result
    // "Delivery due by the 18th" is a promise, and so is "guaranteed delivery by the 18th".
    const role: Role = d >= 0 && (d === top || (e === top && /\b(?:delivery|arrival)\b/i.test(before.slice(e)))) ? 'due' : e === top ? 'end' : 'start';
    if (got[role] !== undefined && got[role] !== x.day) return null; got[role] = x.day;
  }
  return got;
}
type Kind = 'business' | 'calendar';
/** Only the two days on which nearly every carrier rests. Other holidays depend on the country. */
const rest = (d: number) => /-(?:12-25|01-01)$/.test(new Date(d).toISOString().slice(0, 10));
export const works = (d: number, saturday: boolean, holidays: boolean) => { const w = new Date(d).getUTCDay(); return w !== 0 && (saturday || w !== 6) && !(holidays && rest(d)); };
export const add = (from: number, count: number, kind: Kind, saturday = false, holidays = false) => { if (kind === 'calendar') return from + count * DAY; let d = from; for (let left = count; left > 0;) { d += DAY; if (works(d, saturday, holidays)) left--; } return d; };
const count = (from: number, to: number, saturday: boolean) => { let c = 0; for (let d = from + DAY; d <= to; d += DAY) if (works(d, saturday, false)) c++; return c; };

const zoneOf = (text: string, cities: Cities | null): string | null | undefined => {
  if (!cities) return null; const names = new Set([...text.matchAll(/\b(?:in|at|to|near)\s+(\p{Lu}[\p{L}.'-]+(?:\s\p{Lu}[\p{L}.'-]+){0,2})/gu)].flatMap((m) => { const w = m[1]!.split(' '); return w.map((_, i) => w.slice(0, i + 1).join(' ')); }));
  const zones = new Set<string>(); for (const name of names) { const best = cities.rows.filter((r) => r[0] === name).sort((a, b) => b[5] - a[5])[0]; if (best) zones.add(cities.zones[best[6]]!); }
  return zones.size > 1 ? undefined : [...zones][0] ?? null;
};
const minute = (h: string, m: string | undefined, half: string | undefined) => { let x = +h; if (half) { if (x < 1 || x > 12) return NaN; x = x % 12 + (/p/i.test(half) ? 12 : 0); } const y = +(m ?? 0); return x < 24 && y < 60 ? x * 60 + y : NaN; };
const clock = (x: number) => `${String(Math.floor(x / 60)).padStart(2, '0')}:${String(x % 60).padStart(2, '0')}`;
/** A time slot, and the clock time of the arrival. */
function slot(text: string, all: { day: number }[], cities: Cities | null): string | null {
  const T = '(\\d{1,2})(?::(\\d\\d))?\\s*(am|pm)?', s = [...text.matchAll(new RegExp(`\\b${T}\\s*(?:-|–|to|and)\\s*${T}\\b`, 'gi'))].filter((x) => (x[2] || x[3] || x[6]) && (x[5] || x[6])); if (s.length !== 1) return null;
  if (new Set(all.map((d) => d.day)).size > 1) return null;
  const [w] = s as [RegExpMatchArray], open = minute(w[1]!, w[2], w[3] ?? (w[6] && +w[1]! <= 12 && !(+w[1]! > +w[4]! && +w[1]! !== 12 && /p/i.test(w[6])) ? w[6] : w[6] ? 'am' : undefined)), close = minute(w[4]!, w[5], w[6]); if (!(open < close)) return null;
  const rest_ = text.slice(0, w.index) + ' '.repeat(w[0].length) + text.slice(w.index! + w[0].length), a = [...rest_.matchAll(/\b(?:arrived|delivered|came|got there|checked in|showed up)\b[^.?!]{0,40}?\b(\d{1,2})(?::(\d\d))?\s*(am|pm)?(?:\s*(UTC|GMT|Z\b))?/gi)].filter((x) => x[2] || x[3]); if (a.length !== 1) return null;
  // Another named zone needs a table of names, and "CST" has three meanings.
  if (/\b(?:[ECMP][SD]?T|CES?T|BST|IST|JST|AEST|(?:UTC|GMT)\s*[+-]\s*\d)\b/.test(text)) return null;
  const [x] = a as [RegExpMatchArray]; let at = minute(x[1]!, x[2], x[3]), how = ''; if (Number.isNaN(at)) return null;
  if (x[4]) {
    const zone = zoneOf(text, cities), days = new Set(all.map((d) => d.day)); if (!zone || days.size !== 1 || /\b(?:UTC|GMT)\b/.test(text.slice(w.index!, w.index! + w[0].length + 5))) return null;
    const iso = new Date([...days][0]!).toISOString().slice(0, 10), utc = Date.parse(`${iso}T${clock(at)}:00Z`), off = Math.round((utc - moment(iso, `${clock(at)}:00`, zone)) / 60_000), local = at + off; how = `${clock(at)} UTC is ${clock((local + 1440) % 1440)} in ${zone.split('/').at(-1)!.replace(/_/g, ' ')} (${zone}, UTC${off < 0 ? '-' : '+'}${clock(Math.abs(off))})${local < 0 ? ', on the day before' : local >= 1440 ? ', on the day after' : ''}. `; if (local < 0 || local >= 1440) return null; at = local;
  }
  const range = `${clock(open)} to ${clock(close)}`;
  return at > close ? `Late by ${n(at - close, 'minute')}. ${how}The slot was ${range}, and ${clock(at)} is after its end.` : at < open ? `Early by ${n(open - at, 'minute')}, so outside the slot. ${how}The slot was ${range}.` : `On time. ${how}The slot was ${range}, and ${clock(at)} is inside it, ${n(close - at, 'minute')} before its end.`;
}
export type Terms = { min: number | null; max: number; kind: Kind | null; saturday: boolean; from: string };
/** The promise that stands in the text itself. */
export function promised(text: string): Terms | null {
  const all = [...text.matchAll(/\b(?:(\d{1,2})\s*(?:-|–|to)\s*)?(\d{1,2})[\s-]*(business|working|week|calendar)?[\s-]*days?\b/gi)].filter((m) => !/\b(?:took|after|for|late|early|waited|only)\s+(?:\w+\s+)?$/i.test(text.slice(0, m.index)) && !/^\s*(?:late|early|ago|after|before|later)\b/i.test(text.slice(m.index + m[0].length))); if (new Set(all.map((m) => m[0].toLowerCase())).size !== 1) return null;
  const m = all[0]!, kind = m[3] ? (/calendar/i.test(m[3]) ? 'calendar' : 'business') : /\b(?:FedEx|UPS)\b.{0,20}$/i.test(text.slice(0, m.index)) && /^(?:2|3)[- ]?Day\b/i.test(m[0]) ? 'business' : null; // the name of a service, and not a count of calendar days
  return { min: m[1] ? +m[1] : null, max: +m[2]!, kind, saturday: false, from: 'the promise in the question' };
}
export function onTime(text: string, terms: Terms | null, cities: Cities | null, now = Date.now()): { status: string; on_time: boolean | null; answer: string } | null {
  if (/\bnot (?:yet )?(?:been )?(?:delivered|arrived|received)\b|\bstill (?:waiting|not)\b|n't (?:arrived?|come|been)\b/i.test(text)) return null;
  const all = dates(text, now), s = slot(text, all, cities); if (s) return { status: s.startsWith('On time') ? 'on_time' : s.startsWith('Late') ? 'late' : 'early', on_time: s.startsWith('On time'), answer: s };
  if (!all.length) return null; const r = roles(text, all); if (!r) return null;
  // On the day of the deadline the clock decides, and here we count only days.
  if (r.due !== undefined && r.due === r.end && /\d\s*(?:am|pm)\b|\d:\d\d|\bnoon\b/i.test(text)) return null;
  if (r.due !== undefined && r.end !== undefined) { const late = Math.round((r.end - r.due) / DAY); return { status: late > 0 ? 'late' : 'on_time', on_time: late <= 0, answer: late > 0 ? `Late by ${n(late, 'calendar day')}. It was due on ${show(r.due)} and came on ${show(r.end)}.` : `On time${late < 0 ? `, ${n(-late, 'calendar day')} early` : ''}. It was due on ${show(r.due)} and came on ${show(r.end)}.` }; }
  const t = terms ?? promised(text); if (!t || r.start === undefined || t.max > 90 || (t.min !== null && t.min > t.max)) return null;
  const start = r.start, span = t.min !== null && t.min !== t.max ? `${t.min} to ${t.max}` : `${t.max}`, sat = t.saturday, name = sat ? 'working day' : 'weekday', days = sat ? 'working days, with Saturday' : 'weekdays';
  const kinds: Kind[] = t.kind ? [t.kind] : ['calendar', 'business'], last = (k: Kind) => ({ plain: add(start, t.max, k, sat), rested: add(start, t.max, k, sat, true) });
  if (r.end === undefined) {
    if (/\b(?:late|on time|met|inside|within)\b/i.test(text)) return null;
    const k = t.kind ?? 'business', to = last(k), first = add(start, t.min ?? t.max, k, sat), gap = r.due === undefined ? null : Math.round((r.due - to.rested) / DAY), due = gap === null ? '' : gap >= 0 ? `Yes by the published time, ${gap ? `with ${n(gap, 'calendar day')} to spare` : 'but with no day to spare'} before ${show(r.due!)}. ` : `No, that is not safe: the last day is ${n(-gap, 'calendar day')} after ${show(r.due!)}. `;
    return { status: 'expected', on_time: null, answer: `${due}Expected ${first === to.plain ? `on ${show(first)}` : `from ${show(first)} to ${show(to.plain)}`}. The count starts on the day after ${show(start)} and takes ${span} ${k === 'calendar' ? 'calendar days' : `${days}`}, by ${t.from}.${k === 'business' && to.rested !== to.plain ? ` 25 December and 1 January are normally no delivery days; without them the last day is ${show(to.rested)}.` : ''}` };
  }
  const end = r.end; if (end < start) return null;
  const took = `From ${show(start)} to ${show(end)} it took ${n(Math.round((end - start) / DAY), 'calendar day')}, or ${n(count(start, end, sat), name)}`;
  const see = kinds.map((k) => { const l = last(k); return { k, l, state: end <= l.plain ? 'yes' : end <= l.rested ? 'holiday' : 'no' }; }), states = new Set(see.map((x) => x.state)), limit = (x: (typeof see)[number]) => `${show(x.l.plain)}${t.kind ? '' : ` in ${x.k} days`}`;
  const rule = `The promise is ${span} ${t.kind === 'calendar' ? 'calendar days' : t.kind ? `${sat ? 'delivery' : 'business'} days` : 'days'}, by ${t.from}, so the last day was ${see.map(limit).filter((x, i, a) => a.indexOf(x) === i).join(', or ')}.`;
  if (states.size === 1 && states.has('yes')) return { status: 'on_time', on_time: true, answer: `On time. ${took}. ${rule}` };
  if (states.size === 1 && states.has('no')) { const best = Math.max(...see.map((x) => x.l.rested)); return { status: 'late', on_time: false, answer: `Late: it came after the promised time. ${took}. ${rule}${see.some((x) => x.l.rested !== x.l.plain) ? ` Even without 25 December and 1 January the last day was ${show(best)}.` : ''}` }; }
  if (see.every((x) => x.state !== 'no') && t.kind === 'business') return { status: 'on_time_with_holidays', on_time: true, answer: `On time if public holidays do not count, which is the usual rule for business days. ${took}. Without 25 December and 1 January the last day was ${show(see[0]!.l.rested)}; if those days counted, it was ${show(see[0]!.l.plain)} and the parcel would be late.` };
  return { status: 'depends_on_the_day_count', on_time: null, answer: `It depends on what "days" means here. ${took}. ${rule} The terms of the seller or the carrier say which days count; "business days" leave out weekends and public holidays.` };
}
export const fromPublished = (a: Answer): Terms | null => typeof a.transit_days_max === 'number' ? { min: typeof a.transit_days_min === 'number' ? a.transit_days_min : null, max: a.transit_days_max, kind: a.day_kind === 'business' || a.status === 'by_name' ? 'business' : null, saturday: a.saturday_counts === true, from: a.status === 'by_name' ? 'the name of the service' : 'the published time of the carrier' } : null;
/** "Shipped on Monday 21 December with a promise of 5 business days. It arrived on 30 December." */
export function counted(question: string): (Answer & { days_late: null }) | null {
  const text = question.replace(/,?\s*(?:and\s+)?(?:counting|treating|taking|with|if)\s+(?:we\s+(?:count|take)\s+)?(?:25 December|December 25|Christmas(?: Day)?|1 January|January 1|New Year(?:'s Day)?)(?:\s+and\s+(?:25 December|December 25|Christmas(?: Day)?|1 January|January 1|New Year(?:'s Day)?))?\s+(?:is |are |counts? )?(?:as\s+)?(?:a\s+)?(?:public\s+)?holidays?/gi, ''); if (!/\b(?:arrived|came|was delivered|were delivered|received|got here)\b/i.test(text)) return null;
  const terms = promised(text), r = terms && onTime(text, terms, null); if (!r || r.status === 'expected') return null;
  return { ...r, risk_level: null, delay_probability: null, days_late: null, source: 'the dates in the question, counted by code', as_of: new Date().toISOString(), answer: `${r.answer} The dates are from your question, and we did not check them with the carrier.` };
}
