import { clean, type Answer } from './errors.ts';
import { inUtc, stamps } from './lock.ts';

const M = 'jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec', DATE = String.raw`(?:(\d{1,2})(?:st|nd|rd|th)?\s+(${M})[a-z]*\.?,?\s+(20\d\d)|(${M})[a-z]*\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(20\d\d)|(20\d\d)-(\d\d)-(\d\d))`, DAY = 86_400_000;
/** A day that exists, as a number, from the groups of DATE. */
export function dayOf(m: (string | undefined)[]): number | null {
  const mo = (x: string) => M.split('|').indexOf(x.slice(0, 3).toLowerCase()), [y, n, d] = m[1] ? [+m[3]!, mo(m[2]!), +m[1]] : m[4] ? [+m[6]!, mo(m[4]), +m[5]!] : [+m[7]!, +m[8]! - 1, +m[9]!], t = Date.UTC(y, n, d);
  return new Date(t).getUTCDate() === d && new Date(t).getUTCMonth() === n ? t : null;
}
/** "Promised for 20 December, delivered on 23 December: how many days late?" The parcel is there, so this is arithmetic and no forecast. */
export function arrived(question: string): Answer | null {
  // "Today is 31 December 2026." is the day of the question, and none of the two.
  const whole = clean(question, 1500), day = new RegExp(String.raw`\btoday is\s+(?:the\s+)?${DATE}(?!\d)[.,;]?`, 'i').exec(whole), today = day ? dayOf(day) : null, text = today === null ? whole : whole.replace(day![0], ' ');
  const all = [...text.matchAll(new RegExp(String.raw`(?<!\d)${DATE}(?!\d)`, 'gi'))]; if (all.length !== 2 || /(?:\b(?:not|never)|n't)\b[^.?!]{0,30}\b(?:deliver|arriv|receiv|c[ao]me|here|got|get)/i.test(text)) return null;
  // A hub on the way is not the door.
  if (/\b(?:sorting|hub|facility|cent(?:er|re)|depot|port|airport|customs|warehouse|terminal|station|out for delivery|in transit|attempt\w*)\b/i.test(text)) return null;
  if (!/\blate\b|\bon time\b|\bdelay(?:ed)?\b|\bearly\b|\bhow many days\b/i.test(text)) return null;
  // The word before a day tells which one it is.
  const kind = all.map((m, i) => { const s = text.slice(i ? all[i - 1]!.index + all[i - 1]![0].length : 0, m.index), due = /\b(?:promised|due|expected|estimated|scheduled|guaranteed|planned|supposed)\b/i.test(s), here = /\b(?:was|were|got|been|actually|finally|only|it|and|but)\s+(?:only\s+|actually\s+|finally\s+)?(?:delivered|arrived|came|received)\b|\bactual(?:ly)?\s+(?:arrival|delivery|receipt|arrived|delivered|received)\b/i.test(s); return due && !here ? 'due' : here && !due ? 'here' : null; });
  const i = kind.indexOf('due'), j = kind.indexOf('here'); if (i < 0 || j < 0) return null;
  const a = dayOf(all[i]!), b = dayOf(all[j]!); if (a === null || b === null) return null;
  if (today !== null && b > today + DAY) { const on = (t: number) => new Date(t).toISOString().slice(0, 10), over = Math.round((today - a) / DAY); return { status: 'dates_do_not_fit', risk_level: null, delay_probability: null, days_late: null, promised: on(a), delivered: null, source: 'the dates in the question', as_of: new Date().toISOString(), answer: `The dates do not fit: the delivery is on ${on(b)}, but by your question today is ${on(today)}. A parcel cannot have come on a later day, so one of the two is wrong.${over > 0 ? ` By today the parcel is ${over} ${over === 1 ? 'day' : 'days'} past the promised day, ${on(a)}.` : ''}` }; }
  // Two hours with their zones, or two hours without any, are finer than two days.
  const at = stamps(inUtc(text), Date.now()), due = at[i], here = at[j];
  if (at.length === 2 && due!.timed && here!.timed && due!.zoned === here!.zoned) {
    const min = Math.round((here!.at - due!.at) / 60_000), gap = Math.abs(min), size = `${gap >= 1440 ? `${Math.floor(gap / 1440)} ${gap < 2880 ? 'day' : 'days'} and ` : ''}${Math.floor((gap % 1440) / 60)} hours${gap % 60 ? ` and ${gap % 60} minutes` : ''}`, say = (t: number) => `${new Date(t).toISOString().slice(0, 16).replace('T', ' ')}${due!.zoned ? ' UTC' : ''}`;
    return { status: min > 0 ? 'arrived_late' : min < 0 ? 'arrived_early' : 'arrived_on_time', risk_level: null, delay_probability: null, days_late: Math.trunc(min / 1440), minutes_late: min, promised: say(due!.at), delivered: say(here!.at), source: 'the two times in the question', as_of: new Date().toISOString(),
      answer: `${min > 0 ? `Yes, it was late, by ${size}` : min < 0 ? `No, it was not late: it came ${size} before the promised time` : 'It came at the promised minute'}. Promised for ${say(due!.at)}, delivered at ${say(here!.at)}.${due!.zoned ? '' : ' The question names no time zone, so we took one zone for both.'} Both times are from your question, and we did not check them with the carrier.` };
  }
  const n = Math.round((b - a) / DAY), show = (t: number) => new Date(t).toISOString().slice(0, 10), days = `${Math.abs(n)} ${Math.abs(n) === 1 ? 'day' : 'days'}`; let work = 0; for (let t = Math.min(a, b) + DAY; t <= Math.max(a, b); t += DAY) if (![0, 6].includes(new Date(t).getUTCDay())) work++;
  const g = /\bgrace(?: period)?(?: of| is| was|:)?\s+(\d{1,2})[\s-]*(?:calendar\s+)?days?\b|\b(\d{1,2})[\s-]*(?:calendar\s+)?days?(?:'|’)?(?:\s+of)?\s+grace\b/i.exec(whole), grace = g ? Number(g[1] ?? g[2]) : null;
  return { status: n > 0 ? 'arrived_late' : n < 0 ? 'arrived_early' : 'arrived_on_time', risk_level: null, delay_probability: null, days_late: n, ...(grace !== null && n > 0 ? { days_beyond_grace: Math.max(0, n - grace) } : {}), promised: show(a), delivered: show(b), source: 'the two dates in the question', as_of: new Date().toISOString(),
    answer: `${n === 0 ? 'It came on the promised day' : `It came ${days} ${n > 0 ? 'late' : 'early'}`}: promised for ${show(a)}, delivered on ${show(b)}.${n ? ` These are calendar days. Without Saturdays and Sundays it is ${work}; public holidays are not taken out.` : ''}${grace !== null && n > 0 ? ` With ${grace} day${grace === 1 ? '' : 's'} of grace it is ${n > grace ? `${n - grace} day${n - grace === 1 ? '' : 's'} beyond the grace period` : 'still inside the grace period'}.` : ''} Both dates are from your question, and we did not check them with the carrier.` };
}

/** "Due on 5 January and still in transit. Is it late yet?" The day decides, and no forecast. */
export function lateYet(question: string, now = Date.now()): Answer | null {
  const text = clean(question, 1500); if (!/\b(?:is|are) (?:it|they|this|my \w+|the \w+) (?:already |now )?(?:late|overdue|delayed)(?: yet| already| now)?\s*\?|\bhow (?:late|overdue|delayed|many days (?:late|overdue)) (?:is|are) (?:it|they|this|my \w+|the \w+)\b/i.test(text)) return null;
  // "Has not arrived" is still on the way. "Arrived" without a "not" is not.
  if (/\b(?:delivered|received|arrived|came)\b/i.test(text.replace(/\b(?:not|never|hasn't|haven't|wasn't|isn't|didn't)\s+(?:yet\s+|been\s+|yet been\s+)?(?:delivered|received|arrived)\b/gi, ' '))) return null;
  const all = [...text.matchAll(new RegExp(String.raw`(?<!\d)${DATE}(?!\d)`, 'gi'))], before = (m: RegExpMatchArray) => text.slice(Math.max(0, m.index! - 40), m.index).split(/[.;?!]\s/).at(-1)!;
  const today = all.find((m) => /\b(?:today|now|it) is\s+(?:the\s+)?$/i.test(before(m))), due = all.filter((m) => m !== today); if (due.length !== 1 || !/\b(?:due|promised|expected|estimated|scheduled|guaranteed)\b[^.;?!]{0,30}$/i.test(before(due[0]!))) return null;
  const a = dayOf(due[0]!), t = today ? dayOf(today) : Math.floor(now / DAY) * DAY; if (a === null || t === null) return null;
  const n = Math.round((t - a) / DAY), show = (x: number) => new Date(x).toISOString().slice(0, 10), days = `${Math.abs(n)} ${Math.abs(n) === 1 ? 'day' : 'days'}`;
  // An hour on the promised day itself is finer than the days that are counted here.
  if (n === 0 && /\b\d{1,2}(?::\d\d)?\s?(?:[ap]\.?m\b|o'clock)|\b\d{1,2}:\d\d\b|\b(?:noon|midnight|morning)\b/i.test(text)) return null;
  return { status: n > 0 ? 'overdue' : 'not_late_yet', risk_level: null, delay_probability: null, days_late: Math.max(0, n), promised: show(a), delivered: null, source: 'the dates in the question', as_of: new Date(now).toISOString(),
    answer: `${n > 0 ? `Yes, it is ${days} overdue` : n === 0 ? 'Not yet: today is the promised day' : `No, not yet: the promised day is ${days} ahead`}. Promised for ${show(a)}, and ${today ? 'by your question today is' : 'today (UTC) is'} ${show(t)}. ${n > 0 ? 'Ask the carrier for a trace.' : 'It is late only if it has not come by the end of that day.'} We do not see the tracking of the parcel.` };
}
