import { clean, type Answer } from './errors.ts';

const M = 'jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec', DATE = String.raw`(?:(\d{1,2})(?:st|nd|rd|th)?\s+(${M})[a-z]*\.?,?\s+(20\d\d)|(${M})[a-z]*\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(20\d\d)|(20\d\d)-(\d\d)-(\d\d))`, DAY = 86_400_000;
/** A day that exists, as a number, from the groups of DATE. */
export function dayOf(m: (string | undefined)[]): number | null {
  const mo = (x: string) => M.split('|').indexOf(x.slice(0, 3).toLowerCase()), [y, n, d] = m[1] ? [+m[3]!, mo(m[2]!), +m[1]] : m[4] ? [+m[6]!, mo(m[4]), +m[5]!] : [+m[7]!, +m[8]! - 1, +m[9]!], t = Date.UTC(y, n, d);
  return new Date(t).getUTCDate() === d && new Date(t).getUTCMonth() === n ? t : null;
}
/** "Promised for 20 December, delivered on 23 December: how many days late?" The parcel is there, so this is arithmetic and no forecast. */
export function arrived(question: string): Answer | null {
  const text = clean(question, 1500), all = [...text.matchAll(new RegExp(String.raw`(?<!\d)${DATE}(?!\d)`, 'gi'))]; if (all.length !== 2 || /(?:\b(?:not|never)|n't)\b[^.?!]{0,30}\b(?:deliver|arriv|receiv|c[ao]me|here|got|get)/i.test(text)) return null;
  // A hub on the way is not the door.
  if (/\b(?:sorting|hub|facility|cent(?:er|re)|depot|port|airport|customs|warehouse|terminal|station|out for delivery|in transit|attempt\w*)\b/i.test(text)) return null;
  if (!/\blate\b|\bon time\b|\bdelay(?:ed)?\b|\bearly\b|\bhow many days\b/i.test(text)) return null;
  // The word before a day tells which one it is.
  const kind = all.map((m, i) => { const s = text.slice(i ? all[i - 1]!.index + all[i - 1]![0].length : 0, m.index), due = /\b(?:promised|due|expected|estimated|scheduled|guaranteed|planned|supposed)\b/i.test(s), here = /\b(?:was|were|got|been|actually|finally|only|it|and|but)\s+(?:only\s+|actually\s+|finally\s+)?(?:delivered|arrived|came|received)\b/i.test(s); return due && !here ? 'due' : here && !due ? 'here' : null; });
  const i = kind.indexOf('due'), j = kind.indexOf('here'); if (i < 0 || j < 0) return null;
  const a = dayOf(all[i]!), b = dayOf(all[j]!); if (a === null || b === null) return null;
  const n = Math.round((b - a) / DAY), show = (t: number) => new Date(t).toISOString().slice(0, 10), days = `${Math.abs(n)} ${Math.abs(n) === 1 ? 'day' : 'days'}`; let work = 0; for (let t = Math.min(a, b) + DAY; t <= Math.max(a, b); t += DAY) if (![0, 6].includes(new Date(t).getUTCDay())) work++;
  return { status: n > 0 ? 'arrived_late' : n < 0 ? 'arrived_early' : 'arrived_on_time', risk_level: null, delay_probability: null, days_late: n, promised: show(a), delivered: show(b), source: 'the two dates in the question', as_of: new Date().toISOString(),
    answer: `${n === 0 ? 'It came on the promised day' : `It came ${days} ${n > 0 ? 'late' : 'early'}`}: promised for ${show(a)}, delivered on ${show(b)}.${n ? ` These are calendar days. Without Saturdays and Sundays it is ${work}; public holidays are not taken out.` : ''} Both dates are from your question, and we did not check them with the carrier.` };
}
