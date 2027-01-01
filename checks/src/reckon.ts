import { clean, type Answer } from './errors.ts';
import { dates } from './ontime.ts';
import { countryOf, resolve, type Cities } from './place.ts';

/*
 * Sums that a question settles with its own figures, and that the checks left out or read wrongly.
 * Each function gives null when a word, a number or a second condition is not understood. Then the check answers as before.
 */
const NUM = String.raw`\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?`, val = (s: string) => Number(s.replace(/,/g, '')), cash = (n: number) => n.toLocaleString('en-US', Number.isInteger(n) ? {} : { minimumFractionDigits: 2, maximumFractionDigits: 2 }), stamp = () => new Date().toISOString(), DAY = 86_400_000;

/** "Debt payments of $2,040 a month. What gross income keeps my ratio at or below 32%?" */
export function leastIncome(s: string): Answer | null {
  if (!/\b(?:debt[- ]to[- ]income|DTI)\b/i.test(s) || !/\b(?:minimum|lowest|least|smallest|how much|what)\b[^.?!]{0,40}\b(?:income|salary|earn\w*)\b/i.test(s)) return null;
  // The ratio takes the income before tax. A second debt, a plan or a yearly figure asks for another sum.
  if (/\b(?:net|after[- ]tax|take[- ]home|annual\w*|year\w*|per annum|weekly|week|bi-?weekly|fortnight\w*|quarter\w*|daily|missed|late|arrears|front[- ]end|another|additional|extra|new|plus|add(?:ing|ed)?|increase\w*|if i|not|excluding|except|between|receiv\w*|paid to me|owed to me)\b/i.test(s.replace(/\bnot (?:more than|over|above|exceed\w*)\b/gi, ' '))) return null;
  const sum = [...s.matchAll(new RegExp(String.raw`([$€£])\s?(${NUM})(?![\d,.]*\d)(?!\s*(?:k\b|thousand|million))`, 'gi'))], pct = [...s.matchAll(/(?<![\d.])(\d{1,2}(?:\.\d+)?)\s*(?:%|per ?cent\b)/gi)]; if (sum.length !== 1 || pct.length !== 1) return null;
  const rest = s.replace(sum[0]![0], ' ').replace(pct[0]![0], ' '); if (/\d/.test(rest) || /\.\d{3}$/.test(sum[0]![2]!)) return null;
  // A debt is a balance, and only what is paid each month counts. "Monthly" has to belong to the payment and not to the income.
  const part = (at: number) => { const a = Math.max(...['. ', '? ', '! ', '; '].map((x) => s.lastIndexOf(x, at))) + 1, b = s.slice(at).search(/[.?!;](?:\s|$)/); return s.slice(a, b < 0 ? s.length : at + b); }, pays = part(sum[0]!.index).replace(/\b(?:(?:gross|minimum|least|lowest)\s+)*(?:monthly\s+)?(?:gross\s+)?(?:income|salary|earnings?)\b(?:\s+(?:a|per|each) month)?/gi, ' # ');
  if (!/\b(?:debts?|loans?|(?:re)?payments?|instal?lments?|obligations?)\b/i.test(pays) || !/\bmonthly\b|\b(?:a|per|each|every) month\b|\/\s?mo(?:nth)?\b/i.test(pays) || /\b(?:balances?|owe[sd]?|owing|outstanding|principal|remaining|in debt|total debt (?:of|is)|earn\w*|borrow\w*)\b/i.test(pays) || new RegExp(String.raw`#\s*(?:(?:is|of|was|=|:)\s*)+[$€£]`).test(pays)) return null;
  // The percentage is the upper limit of the ratio. A lower limit, or the rate of a loan, asks for another sum.
  const cap = part(pct[0]!.index); if (!/\b(?:DTI|debt[- ]to[- ]income|ratio|threshold|limit|cap|maximum)\b/i.test(cap) || /\b(?:interest|APR|down payment|tax)\b/i.test(cap) || /\b(?:above|over|exceed\w*|at least|more than|higher than|greater than)\b/i.test(cap.replace(/\b(?:not|no|never|without)\s+(?:to\s+)?(?:more than|higher than|greater than|over|above|exceed\w*)/gi, ' '))) return null;
  const debt = val(sum[0]![2]!), p = Number(pct[0]![1]), strict = /\b(?:below|under|less than)\s+(?:\w+\s+){0,6}$/i.test(s.slice(0, pct[0]!.index)) && !/\bat or (?:below|under)\b/i.test(s); if (!(debt > 0) || !(p > 0)) return null;
  // In whole cents. One cent less would not keep the limit, and "below" needs one cent more than the exact sum where that is a whole cent.
  const exact = debt / (p / 100), raw = Number((exact * 100).toFixed(6)), least = (strict ? Math.floor(raw) + 1 : Math.ceil(raw)) / 100, whole = Number.isInteger(raw), c = sum[0]![1]!;
  return { status: 'calculated', minimum_monthly_income: least, debt_to_income_limit_percent: p, monthly_debt: debt, source: 'the figures in the question', as_of: stamp(), answer: `You need at least ${c}${cash(least)} a month before tax: ${c}${cash(debt)} / ${p}% = ${c}${whole ? cash(raw / 100) : exact.toFixed(4)}${strict ? `, and a ratio below ${p}% needs more than that, in whole cents ${c}${cash(least)}` : whole ? '' : ', rounded up to the cent'}. Check: ${c}${cash(debt)} / ${c}${cash(least)} = ${Number((debt / least * 100).toFixed(strict || !whole ? 6 : 3))}%. This counts all the monthly debt payments that you name and the gross income, that is before tax. The ${p}% is the limit of your question and no general rule: each lender sets its own limit, and it can count other payments, such as the new loan itself.` };
}

const clockOf = (h: string, m: string | undefined, half: string | undefined): number => { let x = Number(h); const y = Number(m ?? 0); if (half) { if (x < 1 || x > 12) return NaN; x = x % 12 + (/^p/i.test(half) ? 12 : 0); } return x < 24 && y < 60 ? x * 60 + y : NaN; };
/** The moment of a wall clock in a zone. NaN for a clock time that this day does not have there, or has twice. */
export function wall(day: number, minutes: number, zone: string): number {
  const want = day + minutes * 60_000, seen = (t: number) => { const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(t).map((x) => [x.type, x.value])); return Date.parse(`${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}Z`); };
  const all = [...new Set([want - DAY, want, want + DAY].map((t) => want - (seen(t) - t)))].filter((t) => seen(t) === want); return all.length === 1 ? all[0]! : NaN;
}
/** The one time zone of a named place. An island group can be in no list of cities, and its zone carries its name. */
export function zoneIn(place: string, cities: Cities, at: number): string | null {
  const isle = /^(.+?)\s+islands?$/i.exec(place)?.[1];
  if (isle) { let all: string[] = []; try { all = Intl.supportedValuesOf('timeZone'); } catch { /* an old runtime */ } const hit = all.filter((z) => z.split('/').at(-1)!.replace(/_/g, ' ').toLowerCase() === isle.toLowerCase()); if (hit.length === 1) return hit[0]!; }
  try {
    // "Queenstown, New Zealand" is not in the list of cities, but its country has one clock for nearly all of its towns.
    const land = /,\s*(\p{Lu}[\p{L} .'’-]+)$/u.exec(place)?.[1], code = land ? countryOf(land) : null;
    if (code && !cities.rows.some((r) => r[3] === code && r[0].toLowerCase() === place.split(',')[0]!.trim().toLowerCase())) { const all = new Set(cities.rows.filter((r) => r[3] === code).map((r) => cities.zones[r[6]]!)); return all.size === 1 ? [...all][0]! : null; }
    const p = resolve(place, cities); if (!p.zone) return null;
    if (code && p.country !== code) return null;
    // A country or a state with two clocks names no single one.
    if (p.area) { const off = (z: string) => new Intl.DateTimeFormat('en-GB', { timeZone: z, timeZoneName: 'longOffset' }).formatToParts(at).find((x) => x.type === 'timeZoneName')?.value; if (new Set(cities.rows.filter((r) => r[3] === p.country).map((r) => off(cities.zones[r[6]]!))).size > 1) return null; }
    return p.zone;
  } catch { return null; }
}
const span = (ms: number) => { const m = Math.round(Math.abs(ms) / 60_000), d = Math.floor(m / 1440), h = Math.floor((m % 1440) / 60), r = m % 60, n = (x: number, w: string) => (x ? `${x} ${w}${x === 1 ? '' : 's'}` : ''); return [n(d, 'day'), n(h, 'hour'), n(r, 'minute')].filter(Boolean).join(' ') || 'less than a minute'; };
/** "Holds my seat until 10:30 local time on 2 January and guarantees my fare until 10:05 that morning. At 20:00 UTC on 1 January, how much time is left?" */
export function twoEnds(s: string, cities: Cities, now: number): Answer | null {
  // "16:35 Finnish local time" is the local time of the place that the text names.
  s = s.replace(/\b\p{Lu}\p{Ll}+(?:ish|ian|ese|ic|an|ch|i)\s+(?=local time\b)/gu, '');
  // A zone without summer time that carries the name of its country is the local time of a town there.
  for (const [r, zone] of [[/\bKorea(?:n)? Standard Time\b/g, 'Asia/Seoul'], [/\bJapan(?:ese)? Standard Time\b/g, 'Asia/Tokyo'], [/\bSingapore (?:Standard )?Time\b/g, 'Asia/Singapore'], [/\bHong Kong (?:Standard )?Time\b/g, 'Asia/Hong_Kong'], [/\bIndian? Standard Time\b/g, 'Asia/Kolkata']] as const) { const town = /\b(?:in|at)\s+(\p{Lu}[\p{L}'’-]+(?:\s\p{Lu}[\p{L}'’-]+)?)/u.exec(s)?.[1]; if (r.test(s) && town && zoneIn(town, cities, now) === zone) { r.lastIndex = 0; s = s.replace(r, 'local time'); } }
  if (!/\b(?:how (?:much time|long)|time (?:remains?|left)|remain\w*|left|still|expire\w*|when must|by when|latest (?:time|moment)|deadline)\b/i.test(s) || /\b(?:extend\w*|extension|renew\w*|cancel\w*|released?|withdr\w+|waitlist\w*|refus\w*|declin\w*|den(?:y|ies|ied)|reject\w*|disput\w*|unless|either|whichever|no longer|not (?:held|guaranteed|valid|protected)|if (?:i|we) (?:pay|do))\b|n['’]t\b/i.test(s)) return null;
  // What the text states about the ticket, and not what it asks. A fee for a ticket is no ticket, and with an issued ticket the holds do not count any more.
  const told = s.split(/(?<=[.?!])\s+/).filter((x) => !/\?\s*$/.test(x)).join(' ') , NO = /\b(?:no|without an?)\s+(?:e-?)?tickets?(?:\s+numbers?)?\s+(?:(?:has|have|had|is|was|are)\s+)?(?:yet\s+|been\s+)*(?:exists?|issued|yet)\b|\btickets?\s+(?:has|have|is|was|are)\s+(?:still\s+)?not\s+(?:yet\s+)?(?:been\s+)?issued(?:\s+yet)?\b|\btickets?\s+(?:still\s+)?(?:remains?|stays?|is|are)\s+(?:still\s+)?(?:unissued|unconfirmed)\b|\bunticketed\b|\bno\s+(?:issued|confirmed)\s+(?:e-?)?tickets?\b/gi, none = told.search(NO) >= 0, plain = s.replace(NO, ' ');
  if (/\btickets?\b(?!\s+(?:fee|price|office))[^.?!]{0,40}\b(?:issued|confirmed|exists?)\b|\bissued\b[^.?!]{0,20}\btickets?\b|\bticket number\b/i.test(told.replace(NO, ' ')) || /\b(?:not|never|neither|nor)\b/i.test(plain)) return null;
  const T = String.raw`(\d{1,2})(?::(\d\d))?\s*([ap]\.?m\b\.?)?(?:\s*(UTC|GMT|Z\b))?`, times = [...s.matchAll(new RegExp(String.raw`(?<![\d:.,/$€£-])${T}(?![\d:%]|[.,]\d)`, 'gi'))].filter((m) => m[2] || m[3]), ends: { name: string; day: number | null; min: number; utc: boolean }[] = []; let here: { day: number | null; min: number; utc: boolean } | null = null, last: number | null = null;
  const days = dates(s, now); if (times.length < 2 || times.length > 3 || !days.length) return null;
  for (const [i, m] of times.entries()) {
    const min = clockOf(m[1]!, m[2], m[3]), from = i ? times[i - 1]!.index + times[i - 1]![0].length : 0, to = times[i + 1]?.index ?? s.length, before = s.slice(from, m.index), behind = s.slice(m.index + m[0].length, to); if (!Number.isFinite(min)) return null;
    // The date stands right behind its clock time, or right before it. "That morning" is the date of the clock time before.
    const after = days.find((d) => d.at >= m.index && d.at < to && /^[\s,]*(?:(?:UTC|GMT|local(?: time)?|in the (?:morning|afternoon|evening)|\p{Lu}\p{L}+ (?:local )?time)[\s,]*)*(?:on\s+)?(?:the\s+)?(?:\p{Lu}\p{L}+day,?\s+)?$/u.test(s.slice(m.index + m[0].length, d.at))), front = days.filter((d) => d.at >= from && d.at < m.index).at(-1), close = front && /^.{4,20}?,?\s+(?:at\s+)?$/.test(s.slice(front.at, m.index)) && !/[.?!]\s/.test(s.slice(front.at, m.index)) ? front : undefined;
    const day: number | null = (after ?? close)?.day ?? (/^[\s,]*(?:local time[\s,]*)?(?:on\s+)?(?:that|the same)\s+(?:morning|day|afternoon|evening|date)\b/i.test(behind) ? last : null), utc = !!m[4]; if (day !== null) last = day;
    if (/\b(?:until|till|through|expires? at|ends? at|(?:valid|good|held|open) (?:to|by))\s+(?:\p{L}+\s+)?$/iu.test(before) || /\b(?:until|till)\b[^.?!]{0,25}$/i.test(before) && close) { const noun = [...before.matchAll(/\b(seat|fare|price|room|rate|booking|reservation|table|offer|quote|cabin|berth|car|discount|slot|vehicle|place|spot)s?\b/gi)].at(-1)?.[1]?.toLowerCase() ?? /\b(?:hold|reserve|keep|guarantee|secure|lock|block|save)s?\s+(?:my|our|your|the)\s+(?:[a-z-]+\s+){0,2}?([a-z-]{3,20})\s+(?:until|till|through)\b/i.exec(before)?.[1]?.toLowerCase(); if (!noun) return null; ends.push({ name: noun, day, min, utc }); }
    else if (/\b(?:at|it is(?: now)?|now|currently)\s*$/i.test(before)) { if (here) return null;
      // Without a day, only a sentence of its own tells the present: "At 12:15 UTC, my ticket is open". "The desk closes at 12:15 UTC" does not.
      if (day === null && (!/(?:^|[.?!]\s+)(?:at|(?:it is|it's)(?: now)?|now|now it is)\s*$/i.test(s.slice(0, m.index)) || /\b(?:clos\w+|opens?|opened|depart\w*|leaves?|start\w*|begins?|ends?|yesterday|tomorrow)\b/i.test(behind.split(/[.?!]/)[0]!))) return null; here = { day, min, utc }; }
    else return null;
  }
  if (ends.length !== 2 || ends[0]!.name === ends[1]!.name || times.length === 3 && !here) return null;
  // Another zone by its letters ("EST", "CET") can mean two things, so it is left to the older reading.
  if (/\b(?:[ECMP][SD]T|CES?T|BST|IST|JST|AE[SD]T|NZ[SD]T|WES?T|EES?T|SGT|HKT|KST)\b|\b(?:UTC|GMT)\s*[+-−]\s*\d/.test(s)) return null;
  const local = [...ends, ...(here ? [here] : [])].some((x) => !x.utc), named = [...new Set([...s.matchAll(/\b(?:in|at|from|to)\s+(?:the\s+)?(\p{Lu}[\p{L}'’-]+(?:\s\p{Lu}[\p{L}'’-]+){0,2})|(\p{Lu}[\p{L}'’-]+(?:\s\p{Lu}[\p{L}'’-]+)?)\s+(?:local\s+)?time\b/gu)].map((m) => m[1] ?? m[2]!).filter((x) => !/^(?:UTC|GMT|January|February|March|April|May|June|July|August|September|October|November|December|(?:Mon|Tues|Wednes|Thurs|Fri|Satur|Sun)day)\b/.test(x)))]; if (local && named.length !== 1) return null;
  const after = local ? new RegExp(`${named[0]!.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')},\\s+(\\p{Lu}[\\p{L}'’-]+(?:\\s\\p{Lu}[\\p{L}'’-]+){0,2})`, 'u').exec(s)?.[1] : undefined, zone = local ? zoneIn(after && countryOf(after) ? `${named[0]!}, ${after}` : named[0]!, cities, now) : 'UTC'; if (!zone) return null;
  // "Until 14:40 on 1 January, and the price until 15:05": the same day, if the clock runs on from the dated end in one sentence.
  const [e0, e1] = ends as [(typeof ends)[0], (typeof ends)[0]]; if (e0.utc === e1.utc && (e0.day === null) !== (e1.day === null) && e1.min >= e0.min && !/[.?!]\s/.test(s.slice(s.search(/\b(?:until|till|through|expires? at|ends? at|(?:valid|good|held|open) (?:to|by))\b/i), times[1]!.index))) e0.day = e1.day = e0.day ?? e1.day;
  // One date in the whole text, no word of another day, and ends that lie close together: it is the date of both. An end at 09:05 beside one at 14:40 can be the next morning.
  if (days.length === 1 && Math.abs(e0.min - e1.min) <= 120 && e0.utc === e1.utc && (e0.day === null) !== (e1.day === null) && !/\b(?:next|following|tomorrow|overnight|midnight|later that|day after|earlier)\b/i.test(s)) e0.day = e1.day = e0.day ?? e1.day;
  // "At 12:15 UTC" without a day is the moment on that same day at the place. Ends on two days leave it open.
  let sameDay = false; if (here && here.day === null) { if (e0.day === null || e0.day !== e1.day) return null; const D = e0.day, min = here.min; if (!here.utc) here.day = D; else { const fits = [D - DAY, D, D + DAY].filter((d) => { const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: e0.utc ? 'UTC' : zone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(d + min * 60_000).map((x) => [x.type, x.value])); return Date.parse(`${p.year}-${p.month}-${p.day}`) === D; }); if (fits.length !== 1) return null; here.day = fits[0]!; } sameDay = true; }
  const at = (x: { day: number | null; min: number; utc: boolean }) => (x.day === null ? NaN : x.utc ? x.day + x.min * 60_000 : wall(x.day, x.min, zone)), t = here ? at(here) : now, l = ends.map((e) => ({ name: e.name, at: at(e) })).sort((a, b) => a.at - b.at); if (!Number.isFinite(t) || l.some((x) => !Number.isFinite(x.at))) return null;
  const [a, b] = l as [{ name: string; at: number }, { name: string; at: number }], utc = (x: number) => `${new Date(x).toISOString().slice(0, 16).replace('T', ' ')} UTC`, side = (x: number) => (local ? `${new Intl.DateTimeFormat('en-GB', { timeZone: zone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(x)} there is ${utc(x)}` : utc(x)), left = (x: { name: string; at: number }) => (x.at > t ? `the ${x.name} is protected for ${span(x.at - t)} more` : x.at === t ? `the ${x.name} ends at this very moment` : `the ${x.name} ended ${span(t - x.at)} ago`), say = `${left(a)}, and ${left(b)}`;
  const off = local ? new Intl.DateTimeFormat('en-GB', { timeZone: zone, timeZoneName: 'longOffset' }).formatToParts(a.at).find((x) => x.type === 'timeZoneName')!.value.replace('GMT', 'UTC') : '', first = Math.min(...l.filter((x) => x.at > t).map((x) => x.at));
  return { status: t < a.at ? 'locked' : t < b.at ? 'partly_open' : 'expired', locked: t < a.at, ends: { [a.name]: new Date(a.at).toISOString(), [b.name]: new Date(b.at).toISOString() }, minutes_left: { [a.name]: Math.max(0, Math.round((a.at - t) / 60_000)), [b.name]: Math.max(0, Math.round((b.at - t) / 60_000)) }, ticketed: none ? false : null, source: 'the times in the question and the time zone rules', as_of: new Date(now).toISOString(),
    answer: `${say[0]!.toUpperCase()}${say.slice(1)}, counted from ${utc(t)}${here ? (sameDay ? ', the time in your question on that day' : '') : ' (now)'}. ${local ? `${clean(named[0]!, 40)} is at ${off} on that day (${zone}). ` : ''}For the ${a.name}: ${side(a.at)}. For the ${b.name}: ${side(b.at)}. ${t < a.at ? `Both are protected together for ${span(a.at - t)}${a.at === b.at ? '' : `; after that only the ${b.name} is, for another ${span(b.at - a.at)}`}. ` : t < b.at ? `Only the ${b.name} is still open. ` : ''}${none ? `No ticket is issued, so nothing holds after these ends${Number.isFinite(first) ? `: pay and get the ticket before ${utc(first)}` : ''}. ` : ''}These are the times of your text; the seller's own record decides.` };
}

/** "Its dashboard labels overhead as 25% of total consumption": the same part has another share of the whole site than of the IT load. */
export function shareClaim(s: string, total: number | null, it: number | null): { ok: boolean; line: string } | null {
  if (!(total! > 0) || !(it! > 0) || total! < it!) return null;
  const m = [...s.matchAll(/\b(?:overhead|non-IT (?:load|power|share))\b([^.?!%\d]{0,30}?)(?<![\d.,])(\d{1,3}(?:\.\d+)?)\s*(?:%|per ?cent)\s+of\s+([^.?!,;:]{1,60})/gi)]; if (m.length !== 1) return null;
  // Only "is", "labels ... as" and the like state a share. A limit, a plan or an older value is no such claim.
  if (/\b(?:not|never|above|over|more|least|below|under|less|most|up to|exceed\w*|within|limit\w*|target\w*|goal|should|must|would|could|will|if|reduc\w*|cut|drop\w*|fell|rose|was|were|from|by)\b|n['’]t\b/i.test(m[0]![1]!)) return null;
  // The words behind "of", up to the verb of the next thought. "Total IT power" is the IT load and not the whole site.
  const base = m[0]![3]!.split(/\s(?:is|are|was|were|which|that|while|but|when|if|according|as|on|in|by|right|correct)\b/i)[0]!, mineIt = /\b(?:IT|servers?|comput(?:e|ing))\b/.test(base.replace(/\bnon-?\s?IT\b/gi, 'nonit')), site = /\b(?:total|overall|whole|entire|facility|site|building|campus|all)\b/i.test(base); if (/\b(?:and|or|plus|non-?it|cooling|loss(?:es)?|overhead|costs?|budget|bill|spend\w*|price|capacity|contract\w*|last|previous)\b/i.test(base.replace(/\bnon-?\s?IT\b/gi, 'nonit')) || /nonit|non-?\s?IT/i.test(base) || !mineIt && !site) return null;
  const said = Number(m[0]![2]), over = total! - it!, r = (x: number) => Number(x.toFixed(1)), all = over / total! * 100, own = over / it! * 100, whole = !mineIt || /\b(?:facility|site|building|campus)\s+(?:power|load|consumption|energy|draw)\b/i.test(base), real = whole ? all : own, other = whole ? own : all, fits = (x: number) => Math.abs(x - said) < 0.051 || Number.isInteger(said) && Math.abs(x - said) < 0.5;
  const names = ['the power of the whole site', 'the power of the IT equipment'], [mine, theirs] = whole ? names : [...names].reverse();
  return { ok: fits(real), line: fits(real) ? `Yes, the overhead is ${r(real)}% of ${mine}: ${r(over)} of ${r(whole ? total! : it!)}. Of ${theirs} it is ${r(other)}%.` : `No, the overhead is ${r(real)}% of ${mine}, and not ${said}%: ${r(over)} of ${r(whole ? total! : it!)}.${fits(other) ? ` The ${said}% is its share of ${theirs} (${r(over)} of ${r(whole ? it! : total!)}), so the label names the wrong base.` : ` Of ${theirs} it is ${r(other)}%, so the ${said}% fits neither.`}` };
}
