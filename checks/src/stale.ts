import { type Answer } from './errors.ts';

/** "Our cached value is from 12:40 and it is 14:00 now": the age decides, and no new price changes that. */
const OWN = /\b(?:cached|stored|saved|no newer|(?:most recent|latest|last)\b[^.;?]{0,40}\b(?:observation|value|reading|quote|update|price)\b[^.;?]{0,40}\b(?:is|was) from)\b/i;
const MONTH = 'jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec', ORDER = MONTH.split('|');
export function stale(question: string): Answer | null {
  if (!OWN.test(question)) return null;
  const seen = [...question.matchAll(new RegExp(String.raw`\b([01]?\d|2[0-3]):([0-5]\d)\b(?:[^.;?\d]{0,30}?\bon (\d{1,2}) (${MONTH})[a-z]*)?`, 'gi'))].map((m) => ({ said: `${m[1]}:${m[2]}`, minute: Number(m[1]) * 60 + Number(m[2]), day: m[3] ? Date.UTC(/\b(20\d\d)\b/.exec(question) ? Number(/\b(20\d\d)\b/.exec(question)![1]) : 2000, ORDER.indexOf(m[4]!.toLowerCase()), Number(m[3])) / 60_000 : null, ago: /\byesterday\b/i.test(question.slice(Math.max(0, m.index - 22), m.index + m[0].length + 12).split(/[.;?]/).find((x) => x.includes(m[1]!)) ?? '') }));
  if (seen.length !== 2 || new Set((question.match(/\b(?:UTC|GMT|EST|EDT|CET|New York|London|Tokyo|local) ?(?:time)?/gi) ?? []).map((x) => x.replace(/ ?time$/i, '').trim().toLowerCase())).size > 1) return null;
  // Without a day, a jump over more than half a day can go over midnight: we do not guess.
  const at = seen.map((s) => (s.day ?? seen.find((x) => x.day !== null)?.day ?? 0) + s.minute - (s.ago && s.day === null ? 1440 : 0)); if (seen.every((s) => s.day === null && !s.ago) && Math.abs(at[0]! - at[1]!) > 720) return null; const age = Math.abs(at[0]! - at[1]!); if (!age) return null;
  const [old, now] = at[0]! < at[1]! ? [seen[0]!, seen[1]!] : [seen[1]!, seen[0]!], h = Math.floor(age / 60), m = age % 60, long = [h && `${h} hour${h === 1 ? '' : 's'}`, m && `${m} minute${m === 1 ? '' : 's'}`].filter(Boolean).join(' ');
  const words: Record<string, number> = { one: 1, two: 2, five: 5, ten: 10, fifteen: 15, thirty: 30 }, e = /\bevery (\d{1,3}|one|two|five|ten|fifteen|thirty)[ -]?(minute|hour)s?\b/i.exec(question), gap = e ? (words[e[1]!.toLowerCase()] ?? Number(e[1])) * (/hour/i.test(e[2]!) ? 60 : 1) || null : null, late = gap !== null && age > gap;
  // The clock of the question against ours, both in minutes of the day.
  const here = new Date().getUTCHours() * 60 + new Date().getUTCMinutes(), apart = Math.abs(now.minute - here), other = /\b(?:UTC|GMT)\b/i.test(question) && Math.min(apart, 1440 - apart) > 30 ? { other_moment: true } : {};
  if (gap !== null && !late) return { status: 'inside_interval', ...other, current: null, age_minutes: age, source: 'the times in the question, calculated by code', as_of: new Date().toISOString(), answer: `The value is ${long} old (${old.said}, and your clock says ${now.said}), which is inside the promised ${gap} minutes, so no update is late. Show it with its time: the price can have moved since.` };
  return { status: 'old_value', ...other, current: false, age_minutes: age, source: 'the times in the question, calculated by code', as_of: new Date().toISOString(),
    answer: `No, not as a current price. The value that you hold is from ${old.said} and your clock says ${now.said}, so it is ${long} old.${late ? ` An update is promised every ${gap} minutes, so it is overdue: ${Math.floor(age / gap!) - 1 > 0 ? `at least ${Math.floor(age / gap!) - 1} more updates` : 'an update'} should have come.` : ''} Show no current price, or show the old value with its time and the words "last known value". It is also no proof of a trade: a feed writes a middle price.` };
}
