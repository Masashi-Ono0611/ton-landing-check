import { InputError, UpstreamError, clean, type Answer } from './errors.ts';
import { grabJson, list, plain, round } from './get.ts';
import { DEG, isF, judge, plan } from './claims.ts';
import { cached, type Open } from './price.ts';
import { UnknownPlace, areaIn, localDay, locate, moment, nearZone, regionIn, resolve, which, type Cities, type Place } from './place.ts';

const HOUR = 3600_000;
type Block = { summary?: { symbol_code: string }; details?: { precipitation_amount?: number; air_temperature_max?: number; air_temperature_min?: number; probability_of_precipitation?: number } };
type Step = { time: string; data: { instant: { details: { air_temperature: number; wind_speed: number; wind_speed_of_gust?: number } }; next_1_hours?: Block; next_6_hours?: Block } };
type Series = { uom?: string; values: { validTime: string; value: number | null }[] };
type Grid = Record<'windGust' | 'windSpeed' | 'probabilityOfThunder' | 'probabilityOfPrecipitation' | 'quantitativePrecipitation' | 'temperature', Series | undefined>;
const MET = 'MET Norway', NWS = 'US National Weather Service';

const WEEK = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
const TIME = String.raw`(?:(?:for|over|in|on|during|within)\s+)?(?:(?:the|this|next|coming|following)\s+)*(?:(?:\d{1,3}|two|three|five|seven|ten)[\s-]*(?:hours?|hrs?|h|days?)|week(?:end)?|tomorrow|today|tonight|now|morning|afternoon|evening|night|${WEEK.join('|')})(?:\s+(?:morning|afternoon|evening|night))?`;
/** "Chicago tomorrow" is the city of Chicago. The words for the time go, and the time is read from the full text. */
export function placeOnly(text: string): string {
  const t = clean(text, 300).replace(/[?!.\s]+$/, '');
  const short = t.replace(new RegExp(String.raw`(?:[\s,;:-]+(?:${TIME}|(?:weather\s+)?forecast|weather))+$`, 'i'), '').replace(/^(?:the\s+)?(?:weather|forecast)(?:\s+forecast)?\s+(?:for|in|at)\s+/i, '');
  return /\p{L}{2}|\d/u.test(short) ? short : t;
}
/** "between noon and 6 pm" or "afternoon" inside one named day: the hours of that day, from 0 to 24. */
export function partOf(text: string): [number, number] | null {
  const t = text.toLowerCase().replace(/\bnoon\b|\bmidday\b/g, '12 pm').replace(/\bmidnight\b/g, '24:00'), T = '(\\d{1,2})(?::(\\d{2}))?(?:\\s*([ap])\\.?m\\b\\.?)?';
  const m = new RegExp(`\\b(?:between|from)\\s+${T}\\s*(?:to|and|until|till|through|-|–)\\s*${T}(?![\\d°%])`).exec(t);
  if (m && (m[3] || m[6] || (m[2] && m[5]))) { const at = (h: string, half?: string) => (half ? (+h % 12) + (half === 'p' ? 12 : 0) : +h), b = at(m[4]!, m[6]), a = at(m[1]!, m[3] ?? (m[6] && at(m[1]!, m[6]) < b ? m[6] : undefined)), late = m[5] && +m[5] ? 1 : 0, end = b === 0 && !late ? 24 : b + late; if (a % 24 < end && end <= 24) return [a % 24, end]; }
  return /\bafternoon\b/.test(t) ? [12, 18] : /\bmorning\b/.test(t) ? [6, 12] : /\bevening\b/.test(t) ? [18, 24] : null;
}
/** "on 3 January 2027", "3 to 5 January", "2027-01-03": the days that the question names. A day without its year is the next one. */
export function daysNamed(text: string, today: string): [string, string] | null {
  const M = 'jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec', NAME_ = `(${M})[a-z]*\\.?`, t = text.replace(new RegExp(`\\btoday is\\s+(?:the\\s+)?(?:\\w+day,?\\s+)?(?:\\d{1,2}(?:st|nd|rd|th)?\\s+${NAME_}|${NAME_}\\s+\\d{1,2}(?:st|nd|rd|th)?)(?:,?\\s+20\\d\\d)?`, 'gi'), ' ');
  const iso = (y: number, m: number, d: number) => { const x = new Date(Date.UTC(y, m, d)); return x.getUTCMonth() === m && x.getUTCDate() === d ? x.toISOString().slice(0, 10) : null; }, mon = (s: string) => M.split('|').indexOf(s.slice(0, 3).toLowerCase());
  const at = (y: string | undefined, m: number, d: number) => { if (y) return iso(+y, m, d); const y0 = +today.slice(0, 4), one = iso(y0, m, d); return one && Date.parse(one) < Date.parse(today) - 30 * 24 * HOUR ? iso(y0 + 1, m, d) : one; }, out: string[] = [];
  for (const m of t.matchAll(/\b(20\d\d)-(\d\d)-(\d\d)\b/g)) { const x = iso(+m[1]!, +m[2]! - 1, +m[3]!); if (x) out.push(x); }
  for (const m of t.matchAll(new RegExp(`\\b(?:(\\d{1,2})(?:st|nd|rd|th)?\\s*(?:-|–|to|and|until)\\s*)?(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?${NAME_}(?![a-z])(?:,?\\s+(20\\d\\d))?`, 'gi'))) for (const d of [m[1], m[2]]) { const x = d ? at(m[4], mon(m[3]!), +d) : null; if (x) out.push(x); }
  for (const m of t.matchAll(new RegExp(`\\b${NAME_}\\s+(\\d{1,2})(?:st|nd|rd|th)?(?!\\d)(?:,?\\s+(20\\d\\d))?`, 'gi'))) { if (/^may$/i.test(m[0].split(/\s/)[0]!) && !/^May/.test(m[0])) continue; const x = at(m[3], mon(m[1]!), +m[2]!); if (x) out.push(x); }
  return out.length ? [out.sort()[0]!, out.at(-1)!] : null;
}
/** The hours that the caller asked for. The answer always repeats them. */
export function span(text: string, zone: string | null, now: number): { from: number; to: number; label: string } {
  const t = clean(text, 300).toLowerCase();
  const n = /^\s*(-?\d+(?:\.\d+)?)\s*$/.exec(t)?.[1] ?? /(-?\d+(?:\.\d+)?)[\s-]*(?:hours?|hrs?|h)\b/.exec(t)?.[1];
  const days = /(-?\d+(?:\.\d+)?)[\s-]*days?\b/.exec(t)?.[1];
  if (/\btomorrow\b/.test(t) && !n) {
    if (!zone) throw new InputError('Give a city, not coordinates, to ask about tomorrow.');
    const after = (d: string) => new Date(Date.parse(d) + 24 * HOUR).toISOString().slice(0, 10);
    const day = after(localDay(now, zone));
    const from = moment(day, '00:00:00', zone);
    return { from, to: moment(after(day), '00:00:00', zone), label: `${day} (local day)` };
  }
  if (/\btonight\b/.test(t) && !n && zone) {
    const today = localDay(now, zone), next = new Date(Date.parse(today) + 24 * HOUR).toISOString().slice(0, 10);
    return { from: Math.max(now, moment(today, '18:00:00', zone)), to: moment(next, '06:00:00', zone), label: `tonight, ${today} 18:00 to 06:00 (local time)` };
  }
  const name = !n && !days ? new RegExp(`\\b(weekend|${WEEK.join('|')})\\b`).exec(t)?.[1] : undefined;
  if (name && zone) {
    const today = localDay(now, zone), at = new Date(today).getUTCDay(), plus = (i: number) => new Date(Date.parse(today) + i * 24 * HOUR).toISOString().slice(0, 10);
    // On a Saturday or a Sunday, the weekend is the rest of this one.
    const first = name === 'weekend' ? (at === 0 || at === 6 ? 0 : 6 - at) : (WEEK.indexOf(name) - at + 7) % 7, last = name === 'weekend' ? (at === 0 ? 1 : first + 2) : first + 1;
    return { from: Math.max(now, moment(plus(first), '00:00:00', zone)), to: moment(plus(last), '00:00:00', zone), label: name === 'weekend' ? `the weekend, ${plus(first)} to ${plus(last - 1)} (local days)` : `${name[0]!.toUpperCase()}${name.slice(1)}, ${plus(first)} (local day)` };
  }
  const hours = n ? Number(n) : days ? Number(days) * 24 : /\bweek\b/.test(t) ? 168 : 24;
  if (!Number.isInteger(hours) || hours < 1 || hours > 240) throw new InputError('The window must be 1 to 240 full hours.');
  // The source ends before the tenth day is over.
  if (hours > 216) return { from: now, to: now + 216 * HOUR, label: `the next 216 hours (the forecast does not reach ${hours})` };
  return { from: now, to: now + hours * HOUR, label: `the next ${hours} hour${hours === 1 ? '' : 's'}` };
}

const KINDS: [RegExp, string][] = [[/thunder/, 'thunderstorms'], [/heavysnow/, 'heavy snow'], [/heavyrain/, 'heavy rain'], [/sleet/, 'sleet'], [/snow/, 'snow'], [/lightrain/, 'light rain'], [/rain/, 'rain'], [/fog/, 'fog'], [/^cloudy/, 'cloudy'], [/partlycloudy/, 'partly cloudy'], [/fair/, 'mostly clear'], [/clearsky/, 'clear sky']];
const rank = (code: string) => { const i = KINDS.findIndex(([r]) => r.test(code)); return i < 0 ? KINDS.length : i; };

type Piece = { a: number; b: number; mm: number };
/** "How many hourly forecasts from 8 am through 6 pm are at 0°C or lower?" counts the hours of the forecast, and both ends of the window count. */
export function hourCount(asked: string, points: { at: number; t: number }[], from: number, to: number, country: string, zone?: string | null): string {
  if (!/\bhow many\b[^.?!]{0,30}\bhour(?:s|ly)\b/i.test(asked) || /\b(?:consecutive|rain\w*|winds?|gusts?|snow\w*|humid\w*|cloud\w*|dry|feels?)\b/i.test(asked)) return '';
  const low = [...asked.matchAll(new RegExp(String.raw`(?:\b(?:below|under|colder than|lower than|at or below|at most|no more than)\s+${DEG})|(?:${DEG}\s*,?\s*or\s+(?:lower|below|colder|less|under)\b)`, 'gi'))], high = [...asked.matchAll(new RegExp(String.raw`(?:\b(?:above|over|warmer than|higher than|at or above|at least)\s+${DEG})|(?:${DEG}\s*,?\s*or\s+(?:higher|above|warmer|more)\b)`, 'gi'))];
  if (low.length + high.length !== 1) return '';
  const m = (low[0] ?? high[0])!, f = isF(asked, country), n = Number(m[1] ?? m[3]), unit = m[2] ?? m[4], lim = /^f/i.test(unit ?? '') || (!unit && f) ? (n - 32) / 1.8 : n, equal = /\bor\b|at most|at least|no more/i.test(m[0]), ok = (t: number) => (low.length ? (equal ? t <= lim + 1e-9 : t < lim - 1e-9) : equal ? t >= lim - 1e-9 : t > lim + 1e-9);
  const list = points.filter((x) => x.at >= from && x.at <= to).sort((x, y) => x.at - y.at); if (list.length < 2 || list.some((x, i) => i > 0 && x.at - list[i - 1]!.at !== HOUR)) return '';
  const hits = list.filter((x) => ok(x.t)), at = (t: number) => new Intl.DateTimeFormat('en-GB', { timeZone: zone || 'UTC', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(t), best = list.reduce((x, y) => ((low.length ? y.t < x.t : y.t > x.t) ? y : x)), show = (t: number) => (f ? `${round(t * 1.8 + 32)}°F` : `${round(t)}°C`);
  return `${hits.length} of the ${list.length} hourly values from ${at(list[0]!.at)} to ${at(list.at(-1)!.at)} ${zone ? 'local time' : 'UTC'} ${hits.length === 1 ? 'is' : 'are'} ${low.length ? (equal ? 'at or below' : 'below') : equal ? 'at or above' : 'above'} ${show(lim)}${hits.length ? ` (${hits.slice(0, 12).map((x) => at(x.at)).join(', ')})` : ''}. The ${low.length ? 'lowest' : 'highest'} is ${show(best.t)} at ${at(best.at)}. `;
}
/** "How many hours exceed 35 km/h?": the sustained wind of each hour against the limit. None is an answer too. A question about gusts needs other values. */
/** "Will it stay below -2°C, and which hour comes closest to that limit?": the hour whose temperature is nearest to the one limit of the question, with ties. */
export function nearest(asked: string, points: { at: number; t: number }[], from: number, to: number, country: string, zone?: string | null): string {
  asked = asked.replace(/[−–](?=\d)/g, '-');
  if (!/\b(?:closest|nearest|closer|comes? close)\b/i.test(asked) || !/\b(?:hours?|hourly|times?|when|values?|readings?)\b/i.test(asked) || !/\b(?:temperatures?|degrees?|warm\w*|cold\w*|cool\w*|hot|hotter|freez\w*|frost)\b|°/i.test(asked) || /\b(?:winds?|gusts?|rain\w*|humid\w*|feels?|closest (?:city|town|station|airport))\b/i.test(asked)) return '';
  const all = [...asked.matchAll(new RegExp(DEG, 'gi'))].filter((m) => m[2] !== undefined || /(?:above|below|under|over|than|at|of|to|exceed|reach|least|most)\s*$/i.test(asked.slice(0, m.index))).filter((m) => !/^\s*(?:[ap]\.?m\b|:\d|January|February|March|April|May|June|July|August|September|October|November|December|hours?|%|km|mph|mm)/i.test(asked.slice(m.index + m[0].length))), lims = new Set(all.map((m) => `${m[1]}${(m[2] ?? '').slice(0, 1).toUpperCase()}`));
  if (lims.size !== 1) return ''; const f = isF(asked, country), n = Number(all[0]![1]), unit = all[0]![2], lim = /^f/i.test(unit ?? '') || (!unit && f) ? (n - 32) / 1.8 : n; let list = points.filter((x) => x.at >= from && (x.at < to || x.at === to && to - from < 20 * HOUR /* midnight at the end of a whole day is the next day */)).sort((x, y) => x.at - y.at); if (list.length < 2 || list.some((x, i) => i > 0 && x.at - list[i - 1]!.at !== HOUR)) return '';
  // "Closest without exceeding it" looks at one side only. Another condition that we do not read leaves the answer to others.
  const cap = /\b(?:without|not|never|no)\s+(?:ever\s+)?(?:exceed\w*|(?:going|rising|climbing|getting|go|goes|rise)\s+(?:over|above|past|beyond)|(?:being\s+|be\s+)?(?:over|above|warmer|higher|hotter)|surpass\w*|more than)\b|\b(?:but|while|yet|and)\s+(?:still\s+)?(?:stay(?:s|ing)?|remain(?:s|ing)?|is|being|keep(?:s|ing)?)?\s*(?:at or\s+)?(?:below|under|beneath)\b|\bfrom\s+(?:below|under(?:neath)?)\b/i.test(asked), foot = /\b(?:without|not|never|no)\s+(?:ever\s+)?(?:(?:going|falling|dropping|dipping|sinking|getting|go|goes|fall|drop)\s+(?:below|under|beneath)|(?:being\s+|be\s+)?(?:below|under|colder|lower|cooler)|less than)\b|\b(?:but|while|yet|and)\s+(?:still\s+)?(?:stay(?:s|ing)?|remain(?:s|ing)?|is|being|keep(?:s|ing)?)?\s*(?:at or\s+)?(?:above|over)\b|\bfrom\s+above\b/i.test(asked);
  const cue = asked.slice(Math.max(0, asked.search(/\b(?:closest|nearest|closer|comes? close)\b/i))), other = /\b(?:without|but|while|only|unless|except|excluding|not|never|second|strictly|among|above|below|over|under|reach(?:es|ing)?)\b|n['’]t\b/i; if (/\b(?:second|third|next|least|not)[- ](?:the\s+)?(?:closest|nearest)\b/i.test(asked) || cap && foot || !cap && !foot && other.test(cue)) return '';
  const strict = /\b(?:but|while|yet|and)\s+(?:still\s+)?(?:stay\w*|remain\w*|is|being|keep\w*)?\s*(?:below|under|beneath|above|over)\b|\bfrom\s+(?:below|above|underneath)\b/i.test(asked), every = list; list = list.filter((x) => (cap ? x.t <= lim + 1e-9 : foot ? x.t >= lim - 1e-9 : true) && !(strict && Math.abs(x.t - lim) < 1e-9)); const edge = cap ? `${strict ? 'below' : 'at or below'}` : `${strict ? 'above' : 'at or above'}`; if (!list.length) return `No hour of the window is ${edge} ${f ? `${round(lim * 1.8 + 32)}°F` : `${round(lim)}°C`}, so none comes close from that side. `;
  const gap = Math.min(...list.map((x) => Math.abs(x.t - lim))), hits = list.filter((x) => Math.abs(x.t - lim) < gap + 1e-9), at = (t: number) => new Intl.DateTimeFormat('en-GB', { timeZone: zone || 'UTC', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(t), show = (t: number) => (f ? `${round(t * 1.8 + 32)}°F` : `${round(t)}°C`), temps = [...new Set(hits.map((x) => show(x.t)))];
  return `Closest to ${show(lim)}${cap || foot ? `, of the hours that are ${edge} it` : ''}: ${hits.length > 1 ? 'the hours' : 'the hour'} ${hits.map((x) => at(x.at)).join(', ')} ${zone ? 'local time' : 'UTC'} with ${temps.join(' and ')}, ${round(f ? gap * 1.8 : gap)} degrees away${hits.length > 1 ? ' each' : ''} (${every.length} hourly values from ${at(every[0]!.at)} to ${at(every.at(-1)!.at)}). `;
}
export function windHours(asked: string, points: { at: number; v: number }[], from: number, to: number, zone?: string | null): string {
  if (!/\bhow many\b[^.?!]{0,40}\b(?:hours?|hourly)\b/i.test(asked) || !/\bwind\w*\b/i.test(asked) || /\b(?:gusts?|gusty|consecutive|in a row|rain\w*|snow\w*|temperature|not|never|without|fail\w*|outside|increas\w*|decreas\w*|rise|rises|rose|drops?|falls?|chang\w*|differ\w*|between \d+(?:\.\d+)? and|and (?:below|above|under|over)|between \d+ and \d+ (?:km|m|mph|knots))\b|n['’]t\b/i.test(asked)) return '';
  const U = String.raw`(\d+(?:\.\d+)?)\s*(km\/h|kmh|kph|kilomet(?:er|re)s? (?:per|an) hour|m\/s|met(?:er|re)s? (?:per|a) second|mph|miles? (?:per|an) hour|knots?|kn|kts?)(?![\w/])`, all = [...asked.matchAll(new RegExp(U, 'gi'))], m = [...asked.matchAll(new RegExp(String.raw`\b(at or (?:above|over|below|under)|(?:equal to or )?(?:more|less|greater|higher|lower|stronger|weaker|faster|slower) than(?: or equal to)?|(?:above|over|below|under) or (?:equal to|at)|no (?:more|less|higher|lower|stronger|weaker|greater|faster|slower) than|up to|exceed(?:s|ed|ing)?|above|over|more than|stronger than|faster than|higher than|greater than|at least|at or above|reach(?:es)?|below|under|less than|weaker than|at most)\s+(?:a\s+)?(?:(?:sustained\s+)?wind(?:s| speeds?)?\s+of\s+)?${U}(?!\s*,?\s*or\s+(?:more|less|above|below|higher|lower|stronger|weaker|over|under|faster|slower)\b)`, 'gi')), ...asked.matchAll(new RegExp(String.raw`(?<!\b(?:above|over|below|under|than|least|most|to|exceed(?:s|ed|ing)?)\s+)()${U}\s*,?\s*or\s+(more|less|above|below|higher|lower|stronger|weaker|over|under|faster|slower)\b`, 'gi'))]; if (all.length !== 1 || m.length !== 1) return '';
  const n = Number(m[0]![2]), u = m[0]![3]!.toLowerCase(), k = /^k(?:m|p|il)/.test(u) ? 1 : /^m(?:\/|et)/.test(u) ? 3.6 : /^m/.test(u) ? 1.609344 : 1.852, lim = n * k, behind = m[0]![4]?.toLowerCase(), w = (behind ?? m[0]![1]!).toLowerCase(), turn = /^no /.test(w), low = /below|under|less|lower|weaker|slower|most|up to/.test(w) !== turn, equal = turn || !!behind || /\bat\b|equal|reach|up to/.test(w), ok = (v: number) => (low ? (equal ? v <= lim + 1e-9 : v < lim - 1e-9) : equal ? v >= lim - 1e-9 : v > lim + 1e-9);
  const list = points.filter((x) => x.at >= from && x.at <= to && Number.isFinite(x.v)).sort((x, y) => x.at - y.at); if (list.length < 2 || list.some((x, i) => i > 0 && x.at - list[i - 1]!.at !== HOUR)) return '';
  const hits = list.filter((x) => ok(x.v * 3.6)), at = (t: number) => new Intl.DateTimeFormat('en-GB', { timeZone: zone || 'UTC', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(t), best = list.reduce((x, y) => ((low ? y.v < x.v : y.v > x.v) ? y : x)), show = (v: number) => `${round(v * 3.6)} km/h${k === 1 ? '' : ` (${round(v * 3.6 / k)} ${m[0]![3]})`}`;
  return `${hits.length || 'None'} of the ${list.length} hourly values from ${at(list[0]!.at)} to ${at(list.at(-1)!.at)} ${zone ? 'local time' : 'UTC'} ${hits.length === 1 || !hits.length ? 'is' : 'are'} ${low ? (equal ? 'at or below' : 'below') : equal ? 'at or above' : 'above'} ${n} ${m[0]![3]}${hits.length ? ` (${hits.slice(0, 12).map((x) => at(x.at)).join(', ')})` : ', so the count is 0'}. The ${low ? 'weakest' : 'strongest'} sustained wind is ${show(best.v)} at ${at(best.at)}. Gusts are stronger than the sustained wind and are not counted here. `;
}
/** "Will it climb above -10°C between 8 am and 4 pm, and what does each forecast say about the first hour?" */
export function firstHour(asked: string, met: { at: number; t: number }[], nws: { at: number; end: number; t: number }[], from: number, to: number, country: string, zone?: string | null): string {
  if (!/\b(?:first|earliest)\s+(?:\w+\s+)?hour\b|\bwhen\b[^.?!]{0,70}\bfirst\b/i.test(asked) || /\b(?:consecutive|rain\w*|winds?|gusts?|snow\w*|humid\w*|cloud\w*|dry|feels?|UV|index)\b/i.test(asked)) return '';
  asked = asked.replace(/[−–](?=\d)/g, '-'); const up = [...asked.matchAll(new RegExp(String.raw`\b(at or above|at least|above|over|warmer than|higher than|exceed|reach(?:es|ed)?|hits?)\s+${DEG}`, 'gi'))], down = [...asked.matchAll(new RegExp(String.raw`\b(at or below|below|under|colder than|lower than)\s+${DEG}`, 'gi'))]; if (up.length + down.length !== 1) return '';
  const m = (up[0] ?? down[0])!, f = isF(asked, country), n = Number(m[2]), lim = /^f/i.test(m[3] ?? '') || (!m[3] && f) ? (n - 32) / 1.8 : n, equal = /\bat\b|^reach|^hit/i.test(m[1]!); let rising = up.length > 0; const ok = (t: number) => (rising ? (equal ? t >= lim - 1e-9 : t > lim + 1e-9) : equal ? t <= lim + 1e-9 : t < lim - 1e-9);
  const list = met.filter((x) => x.at >= from && x.at < to).sort((x, y) => x.at - y.at); if (!list.length || list.some((x, i) => i > 0 && x.at - list[i - 1]!.at !== HOUR)) return '';
  // "First hit 0°C tonight" from 2°C means the way down. Words for the other way than the start allows are not decided.
  if (/^(?:reach|hit)/i.test(m[1]!)) { if (/^[^.?!]{0,12}\bor\s+(?:higher|more|above|lower|less|below|warmer|colder)\b/i.test(asked.slice(m.index! + m[0].length))) return ''; const falls = /\b(?:cool\w*|drop\w*|decreas\w*|declin\w*|fall\w*|freez\w*)\b/i.test(asked), climbs = /\b(?:warm\w*|ris\w*|climb\w*|heat\w*|thaw\w*)\b/i.test(asked); rising = list[0]!.t <= lim + 1e-9; if (rising ? falls && list[0]!.t < lim - 1e-9 : climbs) return ''; }
  const at = (t: number) => new Intl.DateTimeFormat('en-GB', { timeZone: zone || 'UTC', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(t), show = (t: number) => (f ? `${round(t * 1.8 + 32)}°F` : `${round(t)}°C`), side = rising ? (equal ? 'at or above' : 'above') : equal ? 'at or below' : 'below';
  const a = list.find((x) => ok(x.t)), b = [...nws].sort((x, y) => x.at - y.at).find((x) => x.end > from && x.at < to && ok(x.t)), say = (who: string, x: { at: number; t: number } | undefined) => `${who}: ${x ? `${at(Math.max(from, x.at))} (${show(x.t)})` : 'no hour of the window'}`;
  return `First hour ${side} ${show(lim)}, in ${zone ? 'local time' : 'UTC'}: ${say(MET, a)}${nws.length ? `; ${say(NWS, b)}` : ''}.${a && a.at === list[0]!.at ? ' That is the start of your window, so it can be so before it too.' : ''} `;
}
/** "How much does the temperature change between 7 am and 11 am?": the two ends, and not the highest and the lowest. */
export function tempChange(asked: string, met: { at: number; t: number }[], from: number, to: number, country: string, zone?: string | null): string {
  if (!/\bhow (?:much|many degrees)\b[^.?!]{0,80}\b(?:change|rise|fall|drop|climb|warm|cool|increase|decrease|differ\w*)\b|\b(?:change|difference|rise|drop) in (?:the )?(?:air )?temperature\b|\btemperature (?:increase|decrease|rise|drop|fall|gain)\b/i.test(asked) || !/\btemperatures?\b|\bwarm|\bcool|\bdegrees\b/i.test(asked) || !/\bbetween\b[^.?!]{0,60}\band\b|\bfrom\b[^.?!]{0,60}\b(?:to|until|through)\b/i.test(asked) || /\b(?:rain\w*|winds?|gusts?|snow\w*|humid\w*|feels?)\b/i.test(asked)) return '';
  const a = met.find((x) => x.at === from), b = met.find((x) => x.at === to); if (!a || !b || to <= from) return '';
  const f = isF(asked, country), v = (t: number) => round(f ? t * 1.8 + 32 : t), u = f ? '°F' : '°C', at = (t: number) => new Intl.DateTimeFormat('en-GB', { timeZone: zone || 'UTC', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(t), d = round(v(b.t) - v(a.t));
  // "A temperature increase of at least 4°C": the difference is asked, and not if it gets to 4°C.
  const w = new RegExp(String.raw`\btemperature\s+(increase|rise|gain|decrease|drop|fall)\s+of\s+(at least|more than|over)\s+(\d+(?:\.\d+)?)\s*°?\s*([CF])?\b`, 'i').exec(asked), need = w ? Number(w[3]) * (/c/i.test(w[4] ?? u) === !f ? 1 : f ? 1.8 : 1 / 1.8) : 0, move = w && /^(?:d|f)/i.test(w[1]!) ? v(a.t) - v(b.t) : v(b.t) - v(a.t), ok = w ? (/least/i.test(w[2]!) ? move >= need - 1e-9 : move > need + 1e-9) : null;
  return `${ok === null ? '' : `${ok ? 'Yes' : 'No'}: `}${ok === null ? 'The' : 'the'} air temperature ${d > 0 ? `rises by ${d}${u}` : d < 0 ? `falls by ${-d}${u}` : 'is the same at both ends'}: ${v(a.t)}${u} at ${at(from)} and ${v(b.t)}${u} at ${at(to)} (${zone ? 'local time' : 'UTC'}, ${MET}). Between them it can be higher or lower. `;
}
/** "Any transition from an hour at or below freezing to one above it?", "How many times will the wind cross from below 15 km/h to at least that?" */
export function crossings(asked: string, met: { at: number; t: number; v: number }[], from: number, to: number, zone?: string | null): string {
  const cold = /\btransition\b[^.?!]{0,60}\bat or below freezing\b[^.?!]{0,30}\bto\b[^.?!]{0,20}\babove freezing\b/i.test(asked), wind = cold ? null : /\bsustained\s+winds?\s+(?:reach|reaches|of at least)\s+(\d{1,3})\s*(km\/h|mph|m\/s)/i.exec(asked); if (!cold && (!wind || !/\bhow many times\b[^?]{0,80}\bcross\w*\b[^?]{0,40}\bfrom below\b[^?]{0,40}\bto at least\b/i.test(asked)) || /\b(?:gusts?|feels?|rain\w*)\b/i.test(asked) || wind && [...asked.matchAll(/\b(\d{1,3})\s*(?:km\/h|mph|m\/s)/gi)].some((m) => m[1] !== wind[1])) return '';
  const list = met.filter((x) => x.at >= from && x.at <= to).sort((x, y) => x.at - y.at); if (list.length < 2 || list.some((x, i) => i > 0 && x.at - list[i - 1]!.at !== HOUR)) return '';
  const lim = wind ? Number(wind[1]) / (wind[2]!.toLowerCase() === 'km/h' ? 3.6 : wind[2]!.toLowerCase() === 'mph' ? 2.23694 : 1) : 0, up = (x: { t: number; v: number }) => (cold ? x.t > 0 : x.v >= lim - 1e-9), hits = list.slice(1).filter((x, i) => up(x) && !up(list[i]!)), at = (t: number) => new Intl.DateTimeFormat('en-GB', { timeZone: zone || 'UTC', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(t), what = cold ? 'from at or below 0°C to above 0°C' : `from below ${wind![1]} ${wind![2]} to at least that`;
  return `${hits.length ? `${hits.length === 1 ? 'Once' : `${hits.length} times`}, ${what}: at ${hits.map((x) => at(x.at)).join(', ')}` : `No: in none of the hours does it go ${what}; it is ${list.every(up) ? (cold ? 'above 0°C' : 'at or over that') : (cold ? 'at or below 0°C' : 'below that')} ${list.every(up) || !list.some(up) ? 'in all of them' : 'at the end'}`} (${zone ? 'local time' : 'UTC'}, hourly values of ${MET}). `;
}
/** "At least 14°C for three consecutive hours: when does the earliest stretch begin?" Only hourly values decide, and not the highest of the day. */
export function warmRun(asked: string, met: { at: number; t: number }[], from: number, to: number, country: string, zone?: string | null): string {
  const N = ['', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve'], m = [...asked.matchAll(/(?<![\w.,])(\d{1,2}|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)[\s-]+(?:consecutive|continuous|straight|successive)\s+hours?\b/gi)], d = [...asked.matchAll(new RegExp(String.raw`\b(at least|above|over|below|under|at most|no more than)\s+${DEG}`, 'gi'))].filter((x) => x[3] !== undefined || /\btemperatures?\b/i.test(asked)); if (m.length !== 1 || d.length !== 1 || !/\btemperatures?\b|°|\bdegrees?\b/i.test(asked) || /\b(?:rain\w*|dry|winds?|gusts?|snow\w*|humid\w*|feels?|precipitation|cloud\w*|sun\w*|not|never|without)\b|\btemperature\s+(?:increase|rise|gain|decrease|drop|fall|change)\b|\b(?:increase|rise|drop|fall)\s+(?:of|by)\b/i.test(asked)) return '';
  const f = isF(asked, country), w = m[0]![1]!.toLowerCase(), n = N.indexOf(w) > 0 ? N.indexOf(w) : Number(w), word = d[0]![1]!.toLowerCase(), unit = d[0]![3], lim = /^f/i.test(unit ?? '') || (!unit && f) ? (Number(d[0]![2]) - 32) / 1.8 : Number(d[0]![2]), fits = (t: number) => (word === 'at least' ? t >= lim - 1e-9 : /above|over/.test(word) ? t > lim + 1e-9 : /below|under/.test(word) ? t < lim - 1e-9 : t <= lim + 1e-9);
  const list = met.filter((x) => x.at >= from && x.at <= to).sort((x, y) => x.at - y.at); if (!(n > 1) || list.length < n || list.some((x, i) => i > 0 && x.at - list[i - 1]!.at !== HOUR)) return '';
  const at = (t: number) => new Intl.DateTimeFormat('en-GB', { timeZone: zone || 'UTC', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(t), show = (t: number) => (f ? `${round(t * 1.8 + 32)}°F` : `${round(t)}°C`), run = list.findIndex((_, i) => i + n <= list.length && list.slice(i, i + n).every((x) => fits(x.t))), local = zone ? 'local time' : 'UTC';
  let best = 0, now_ = 0; for (const x of list) { now_ = fits(x.t) ? now_ + 1 : 0; best = Math.max(best, now_); }
  return run >= 0 ? `The earliest stretch of ${n} hourly values in a row begins at ${at(list[run]!.at)} ${local}: ${list.slice(run, run + n).map((x) => `${at(x.at)} ${show(x.t)}`).join(', ')}, each ${word} ${show(lim)} (hourly values of ${MET}). ` : `There is none: the longest run of hourly values ${word} ${show(lim)} in this window is ${best}, and you need ${n}. `;
}
/** "At least three consecutive hours without precipitation, and when does the first one begin?" Only for hourly steps: a block of six hours does not say which hour is dry. */
export function dryRun(asked: string, rain: Piece[], zone?: string | null): string {
  const N = ['', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve'], m = [...asked.matchAll(/(?<![\w.,])(\d{1,2}|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)[\s-]+(?:consecutive|continuous|straight|successive|uninterrupted|(?:dry|rain-free) )(?:\s*(?:dry|rain-free))?\s*hours?\b/gi)];
  if (m.length !== 1 || !/\bdry\b|\brain-free\b|\b(?:without|no|free of)\s+(?:any\s+)?(?:measurable\s+)?(?:precipitation|rain)\b/i.test(asked) || /\b(?:at most|no more than|fewer than|less than|more than|over|up to|exactly|only|just|next|first|last|coming|following|half|and a half|point)\s*$/i.test(asked.slice(0, m[0]!.index))) return '';
  // A second condition, such as a temperature, a wind or a chance, is not checked here.
  if (/°|%|\d\s*[CF]\b|\b(?:above|below|under|over|between \d+ and \d+ [CF]|degrees?|celsius|fahrenheit|temperatures?|warm\w*|cold\w*|cool\w*|hot|freez\w*|frost\w*|winds?|windy|gusts?|calm|breez\w*|cloud\w*|sun\w*|clear|fog\w*|humid\w*|visib\w*|daylight|dark|probabilit\w*|chances?|likelihood|percent|snow\w*|thunder\w*|storms?)\b/i.test(asked)) return '';
  const w = m[0]![1]!.toLowerCase(), n = N.indexOf(w) > 0 ? N.indexOf(w) : Number(w), list = [...rain].sort((x, y) => x.a - y.a); if (!(n > 0) || !list.length) return '';
  if (!list.every((x) => x.b - x.a <= HOUR)) return 'Unknown: the forecast for this window is in blocks of six hours, so it does not say which single hours are dry. ';
  const at = (t: number) => new Intl.DateTimeFormat('en-GB', { timeZone: zone || 'UTC', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(t), runs: { a: number; b: number }[] = [];
  for (const x of list) { const last = runs.at(-1); if (x.mm > 0) continue; if (last && last.b === x.a) last.b = x.b; else runs.push({ a: x.a, b: x.b }); }
  const hit = runs.find((r) => r.b - r.a >= n * HOUR), best = runs.reduce((x, y) => Math.max(x, (y.b - y.a) / HOUR), 0), local = zone ? 'local time' : 'UTC';
  return hit ? `Yes: the first dry stretch of at least ${n} hour${n === 1 ? '' : 's'} begins at ${at(hit.a)} ${local} and lasts until ${hit.b >= list.at(-1)!.b ? 'the end of the window' : `${at(hit.b)} ${local}`}, with 0 mm in each hour. ` : `No: the longest dry stretch of this window has ${round(best)} hour${best === 1 ? '' : 's'}, and you need ${n}. `;
}
/** The most rain in any 24 hours. An average over two days can hide one very wet day. */
/** "More than 5 mm in any single hour": the sum of the window does not answer that, the wettest hour does. */
export function perHour(asked: string, most: { a: number; mm: number } | null, zone?: string | null): string {
  const m = [...asked.matchAll(/\b(more than|over|above|at least)\s+(\d+(?:\.\d+)?)\s*(mm|millimet(?:re|er)s?)\b/gi)]; if (m.length !== 1 || !most || !/\b(?:any|one|single|in an)(?: (?:one|single|given))? hour\b/i.test(asked) || /\b(?:each|every|all|per)\b/i.test(asked) || /\b(?:no|not|n['’]t)\b/i.test(asked)) return '';
  const v = Number(m[0]![2]), w = m[0]![1]!.toLowerCase(), mm = round(most.mm), yes = w === 'at least' ? most.mm >= v : most.mm > v, at = new Intl.DateTimeFormat('en-GB', { timeZone: zone || 'UTC', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(most.a);
  return `${yes ? 'Yes' : 'No'}: ${most.mm > 0 ? `the wettest hour of this window begins at ${at} ${zone ? 'local time' : 'UTC'} with ${mm} mm` : 'no hour of this window has any rain in the forecast'}, which is ${yes ? '' : 'not '}${w} ${v} mm. `;
}
export function wettest(p: Piece[]) {
  const inside = (from: number) => p.reduce((s, x) => s + x.mm * Math.max(0, Math.min(x.b, from + 24 * HOUR) - Math.max(x.a, from)) / (x.b - x.a), 0);
  return Math.max(0, ...p.map((x) => inside(x.a)));
}
/** Reads the global forecast for the window. Steps are one hour at first and six hours later. A gap stops it. */
function read(steps: Step[], from: number, to: number) {
  let max = -Infinity, min = Infinity, wind = 0, gust: number | null = null, worst = KINDS.length, end = from, chance: number | null = null;
  const rain: Piece[] = [];
  for (const s of steps) {
    const at = Date.parse(s.time);
    const block = s.data.next_1_hours ?? s.data.next_6_hours;
    const long = s.data.next_1_hours ? HOUR : 6 * HOUR;
    if (at + long <= from || at >= to) continue;
    const d = s.data.instant.details;
    if (at >= from - HOUR) { max = Math.max(max, d.air_temperature); min = Math.min(min, d.air_temperature); wind = Math.max(wind, d.wind_speed); if (d.wind_speed_of_gust !== undefined) gust = Math.max(gust ?? 0, d.wind_speed_of_gust); }
    if (!block) continue;
    if (at > end) throw new UpstreamError('the forecast has a gap');
    if (long > HOUR && at >= from && at + long <= to) { max = Math.max(max, block.details?.air_temperature_max ?? -Infinity); min = Math.min(min, block.details?.air_temperature_min ?? Infinity); }
    const mm = block.details?.precipitation_amount;
    if (typeof mm !== 'number') throw new UpstreamError('the forecast has no amount of rain');
    // Only the part of a step that is inside the window counts.
    const a = Math.max(at, from), b = Math.min(at + long, to);
    rain.push({ a, b, mm: mm * (b - a) / long });
    if (block.details?.probability_of_precipitation !== undefined) chance = Math.max(chance ?? 0, block.details.probability_of_precipitation);
    worst = Math.min(worst, rank(block.summary?.symbol_code ?? ''));
    end = Math.max(end, at + long);
  }
  if (max === -Infinity || !rain.length || end < to) throw new UpstreamError('the forecast does not cover the window');
  return { max: round(max), min: round(min), rain: round(rain.reduce((s, x) => s + x.mm, 0)), day: wettest(rain), pieces: rain, most: rain.length > 1 && rain.every((x) => x.b - x.a <= HOUR) ? rain.reduce((x, y) => (y.mm > x.mm ? y : x)) : null, wind: round(wind * 3.6), gust: gust === null ? null : round(gust * 3.6), chance, sky: KINDS[worst]?.[1] ?? null };
}
// MET Norway asks its users to keep a forecast for some time and not to read it again at once.
const global = (p: Place, open: Open = new Map()) => cached(open, `met ${p.lat.toFixed(2)} ${p.lon.toFixed(2)}`, 900, () => fresh(p));
async function fresh(p: Place) {
  const r = await grabJson<{ geometry?: { coordinates?: number[] }; properties: { meta: { updated_at: string }; timeseries: Step[] } }>(`https://api.met.no/weatherapi/locationforecast/2.0/complete?lat=${p.lat.toFixed(2)}&lon=${p.lon.toFixed(2)}`);
  if (!r?.properties?.timeseries?.length) throw new UpstreamError('MET Norway: no forecast');
  return { ...r.properties, height: r.geometry?.coordinates?.[2] ?? null };
}
/** The local forecast grid of the US service, or null where it has none. */
/** The land that the US National Weather Service looks after: the states and the islands. */
const NWS_LAND = new Set(['US', 'PR', 'VI', 'GU', 'AS', 'MP']);
async function american(p: Place): Promise<Grid | null> {
  if (p.country && !NWS_LAND.has(p.country)) return null;
  const at = await grabJson<{ properties: { forecastGridData: string } }>(`https://api.weather.gov/points/${p.lat.toFixed(3)},${p.lon.toFixed(3)}`);
  if (!at) return null;
  if (!/^https:\/\/api\.weather\.gov\//.test(at.properties.forecastGridData)) throw new UpstreamError('NWS: no grid');
  return (await grabJson<{ properties: Grid }>(at.properties.forecastGridData))?.properties ?? null;
}
const LONG = /^P(?:(\d+)D)?(?:T(?:(\d+)H)?)?$/;
/** Values of a grid series that touch the window, with the part of each that is inside. */
function cells(s: Series | undefined, from: number, to: number, unit: string): (Piece & { value: number; part: number })[] {
  // Another unit than the usual one is not guessed.
  if (!s?.uom?.endsWith(unit)) return [];
  return (s?.values ?? []).flatMap(({ validTime, value }) => {
    const [start, len] = validTime.split('/');
    const m = LONG.exec(len ?? '');
    const a = Date.parse(start), size = m ? (Number(m[1] ?? 0) * 24 + Number(m[2] ?? 0)) * HOUR : 0;
    if (value === null || !size || a + size <= from || a >= to) return [];
    const x = Math.max(a, from), y = Math.min(a + size, to), part = (y - x) / size;
    return [{ value, part, a: x, b: y, mm: value * part }];
  });
}
const top = (c: { value: number }[]) => c.length ? Math.max(...c.map((x) => x.value)) : null;

export async function forecast(q: { location: string; window_hours: string; question?: string }, cities: Cities, now = Date.now(), open: Open = new Map()): Promise<Answer> {
  const place = placeOnly(q.location), after = clean(q.location, 300).slice(place.length);
  const p = await locate(place, cities, open);
  // A day in the question says more than a number of hours that somebody counted from it.
  const asked = clean(q.question ?? '', 800), named = new RegExp(`\\b(?:tomorrow|tonight|weekend|${WEEK.join('|')})\\b`, 'i').test(asked) && (p.zone || !/tomorrow/i.test(asked));
  const w = span(named ? asked.replace(/\b\d+[\s-]*(?:hours?|hrs?|h|days?)\b/gi, ' ') : q.window_hours || asked || `${after.length > 3 && q.location.trim().startsWith(place) ? after : q.location} `.replace(/^\s*-?\d+(?:\.\d+)?\s*$/, 'place'), p.zone, now);
  const days = p.zone ? daysNamed(asked, localDay(now, p.zone)) : null;
  if (days) {
    const today = localDay(now, p.zone!), past = days[1] < today, far = Date.parse(days[0]) - Date.parse(today) > 8 * 24 * HOUR, name_ = days[0] === days[1] ? days[0] : `${days[0]} to ${days[1]}`;
    if (past || far) return { status: past ? 'day_is_over' : 'too_far_ahead', location: p.name, window: name_, source: 'none', as_of: new Date(now).toISOString(), answer: `No forecast: ${name_} ${past ? 'is over, and a forecast is only for the days to come. A record of the station has the weather of that day' : `is more than 8 days ahead of today (${today} in ${p.name}). The sources that we read end at about nine days, and no forecast for one day is reliable so far ahead. Ask again nearer to the day`}.` } as Answer;
    const next = new Date(Date.parse(days[1]) + 24 * HOUR).toISOString().slice(0, 10); w.from = Math.max(now, moment(days[0], '00:00:00', p.zone!)); w.to = Math.min(moment(next, '00:00:00', p.zone!), now + 216 * HOUR); w.label = days[0] === days[1] ? `${days[0]} (local day)` : `${name_} (local days)`;
  }
  const piece = (named || days) && p.zone && w.to - w.from >= 20 * HOUR && w.to - w.from <= 25 * HOUR ? partOf(asked) : null;
  if (piece) { const day = localDay(w.to - 12 * HOUR, p.zone!), two = (h: number) => `${String(h).padStart(2, '0')}:00`, from = Math.max(now, moment(day, `${String(piece[0]).padStart(2, '0')}:00:00`, p.zone!)), to = piece[1] === 24 ? w.to : moment(day, `${String(piece[1]).padStart(2, '0')}:00:00`, p.zone!); if (from < to) { w.from = from; w.to = to; w.label = `${day}, ${two(piece[0])} to ${two(piece[1])} (local time)`; } }
  const [met, us] = await Promise.all([global(p, open), american(p).catch(() => undefined)]);
  const a = read(met.timeseries, w.from, w.to);
  const theirs = top(cells(us?.probabilityOfPrecipitation, w.from, w.to, 'percent'));
  const chance = theirs ?? (a.chance === null ? null : round(a.chance));
  const all = cells(us?.temperature, w.from, w.to, 'degC');
  // Two forecasts are compared only when both cover the full window.
  const heat = all.reduce((s, x) => s + x.b - x.a, 0) >= w.to - w.from - HOUR ? all : [];
  const high = top(heat), low = heat.length ? Math.min(...heat.map((x) => x.value)) : null;
  const gusty = cells(us?.windSpeed, w.from, w.to, 'km_h-1'), blow = gusty.reduce((s, x) => s + x.b - x.a, 0) >= w.to - w.from - HOUR ? top(gusty) : null, blown = blow === null || !/\bwinds?\b/i.test(asked) ? '' : ` The ${NWS} gives sustained wind up to ${round(blow)} km/h in the same hours, and ${MET} up to ${a.wind} km/h.`;
  const gap = high === null || low === null ? null : round(Math.max(Math.abs(high - a.max), Math.abs(low - a.min)));
  const apart = gap !== null && gap >= 3;
  // The hour of the lowest temperature, in the time of the place. Only when a reading of an hour is that low: a low of a block of six hours has no hour.
  const cold = met.timeseries.map((s) => ({ at: Date.parse(s.time), t: s.data.instant.details.air_temperature })).filter((x) => x.at >= w.from - HOUR && x.at < w.to).sort((x, y) => x.t - y.t)[0];
  const warm = met.timeseries.map((s) => ({ at: Date.parse(s.time), t: s.data.instant.details.air_temperature })).filter((x) => x.at >= w.from - HOUR && x.at < w.to).sort((x, y) => y.t - x.t)[0], highAt = warm && Math.abs(warm.t - a.max) < 0.051 ? `${warm.at.valueOf() <= now ? 'now, in the hour from ' : ''}${new Intl.DateTimeFormat('en-GB', { timeZone: p.zone || 'UTC', weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(warm.at)} ${p.zone ? 'local time' : 'UTC'}` : null;
  const lowAt = cold && Math.abs(cold.t - a.min) < 0.051 ? `${cold.at.valueOf() <= now ? 'now, in the hour from ' : ''}${new Intl.DateTimeFormat('en-GB', { timeZone: p.zone || 'UTC', weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(cold.at)} ${p.zone ? 'local time' : 'UTC'}` : null;
  const inside = met.timeseries.map((s) => ({ at: Date.parse(s.time), v: s.data.instant.details.wind_speed })).filter((x) => x.at >= w.from && x.at <= w.to), calm = /\bcalm(?:est)?\b|\b(?:least|lightest|weakest) wind|\bwind\w*\b[^.?!]{0,40}\b(?:lightest|weakest|lowest)\b/i.test(asked) && inside.length > 1 ? inside.reduce((m, x) => (x.v < m.v ? x : m)) : null;
  const windy = met.timeseries.map((s) => ({ at: Date.parse(s.time), v: s.data.instant.details.wind_speed })).filter((x) => x.at >= w.from - HOUR && x.at <= w.to).sort((x, y) => y.v - x.v)[0], windAt = windy && round(windy.v * 3.6) === a.wind ? `${new Intl.DateTimeFormat('en-GB', { timeZone: p.zone || 'UTC', weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(windy.at)} ${p.zone ? 'local time' : 'UTC'}` : null;
  // A question about a chance that the source does not give has no yes or no: "Unknown" comes first, and 0 mm is not 0%.
  const odds = /\b(?:probabilit\w+|chances?|likelihood|odds|percent|\d+\s*%)/i.test(asked), blind = odds && chance === null;
  // The two sources on rain: an amount from one and a chance from the other. They disagree when one is dry and the other expects rain.
  const wet = a.rain >= 0.2, both = theirs !== null ? ` On rain: ${MET} gives about ${a.rain} mm${a.chance === null ? '' : ` and a chance of up to ${round(a.chance)}%`}, and the ${NWS} a chance of up to ${round(theirs)}%. ${wet && theirs < 20 || !wet && theirs >= 50 ? 'The two do not agree on rain, so plan for rain.' : 'The two agree on rain.'} One is an amount and the other a chance, so they are not the same measure.` : us ? '' : /\b(?:national weather service|nws|noaa|compare|both|second)\b/i.test(asked) ? ` The ${NWS} covers only the United States, so there is no second forecast for this place.` : '';
  // One source can answer "yes" and the other "no": then the first word must not be either.
  const side = (max: number, min: number) => plan(asked, { max, min, mm: a.rain, chance, sky: a.sky, wind: a.wind, gust: a.gust, windAt }, p.country), mine = side(a.max, a.min), other = high !== null && low !== null ? side(round(high), round(low)) : mine;
  const clash = /^(?:Yes|No)\b/.test(mine) && /^(?:Yes|No)\b/.test(other) && mine.slice(0, 2) !== other.slice(0, 2) ? `The two forecasts do not agree on this. By the ${NWS}: ${other.trim()} By ${MET}: ` : '';
  return {
    status: apart ? 'forecasts_differ' : 'forecast', location: p.name, temp_min_at: lowAt, temp_max_at: highAt, ...(blind ? { asked_probability: 'unknown' } : {}), when: w.label, temp_max_c: a.max, temp_min_c: a.min,
    precipitation_probability_pct: chance, precipitation_mm: a.rain, condition: a.sky, wind_max_kmh: a.wind,
    second_temp_max_c: high === null ? null : round(high), second_temp_min_c: low === null ? null : round(low), largest_difference_c: gap,
    source: us ? `${MET} (CC BY 4.0) and ${NWS}` : `${MET} (CC BY 4.0)`, issued_at: met.meta.updated_at, as_of: new Date(now).toISOString(),
    held: `Each hour of the window by ${MET}, in the time of the place (temperature C; rain mm in the next hour; chance of rain %; wind km/h; gusts km/h): ${met.timeseries.filter((s) => Date.parse(s.time) >= w.from - HOUR && Date.parse(s.time) <= w.to).slice(0, 50).map((s) => { const d = s.data.instant.details, h = s.data.next_1_hours?.details; return `${new Intl.DateTimeFormat('en-GB', { timeZone: p.zone || 'UTC', weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(Date.parse(s.time))} ${d.air_temperature}; ${h?.precipitation_amount ?? '-'}; ${h?.probability_of_precipitation ?? '-'}; ${round(d.wind_speed * 3.6)}; ${d.wind_speed_of_gust === undefined ? '-' : round(d.wind_speed_of_gust * 3.6)}`; }).join(' | ')}.`,
    answer: `${clash}${blind ? `Unknown: ${MET} gives no chance of rain for this place, so we cannot say if the chance stays under a limit. It gives about ${a.rain} mm for the window, and an amount of 0 is not a chance of 0%. ` : crossings(asked, met.timeseries.map((s) => ({ at: Date.parse(s.time), t: s.data.instant.details.air_temperature, v: s.data.instant.details.wind_speed })), w.from, w.to, p.zone) || warmRun(asked, met.timeseries.map((s) => ({ at: Date.parse(s.time), t: s.data.instant.details.air_temperature })), w.from, w.to, p.country, p.zone) || tempChange(asked, met.timeseries.map((s) => ({ at: Date.parse(s.time), t: s.data.instant.details.air_temperature })), w.from, w.to, p.country, p.zone) || windHours(asked, met.timeseries.map((s) => ({ at: Date.parse(s.time), v: s.data.instant.details.wind_speed })), w.from, w.to, p.zone) || hourCount(asked, met.timeseries.map((s) => ({ at: Date.parse(s.time), t: s.data.instant.details.air_temperature })), w.from, w.to, p.country, p.zone) || ((x) => (x ? `${/\b(?:reach\w*|hits?)\b/i.test(asked) ? '' : mine}${x}` : ''))(firstHour(asked, met.timeseries.map((s) => ({ at: Date.parse(s.time), t: s.data.instant.details.air_temperature })), heat.map((x) => ({ at: x.a, end: x.b, t: x.value })), w.from, w.to, p.country, p.zone)) || perHour(asked, a.most, p.zone) || dryRun(asked, a.pieces, p.zone) || plan(asked, { max: a.max, min: a.min, mm: a.rain, chance, sky: a.sky, wind: a.wind, gust: a.gust, windAt }, p.country)}${nearest(asked, met.timeseries.map((s) => ({ at: Date.parse(s.time), t: s.data.instant.details.air_temperature })), w.from, w.to, p.country, p.zone)}${p.name}, ${w.label}: high ${a.max}°C${highAt ? ` (at ${highAt})` : ''}, low ${a.min}°C${lowAt ? ` (at ${lowAt})` : ''}${p.country === 'US' || /\bfahrenheit\b|°\s?F\b/i.test(asked) ? ` (${Math.round(a.max * 1.8 + 32)}°F and ${Math.round(a.min * 1.8 + 32)}°F)` : ''}, ${a.sky ?? 'sky not given'}, about ${a.rain} mm of rain or melted snow${/\b(?:which|what) hours?\b|\bwettest hour\b/i.test(asked) && a.most && a.most.mm > 0 ? ` (the most in one hour: ${round(a.most.mm)} mm from ${new Intl.DateTimeFormat('en-GB', { timeZone: p.zone || 'UTC', weekday: 'short', hour: '2-digit', minute: '2-digit' }).format(a.most.a)})` : ''}, wind up to ${a.wind} km/h${a.gust ? ` with gusts up to ${a.gust} km/h` : ''}${calm ? `, calmest at ${new Intl.DateTimeFormat('en-GB', { timeZone: p.zone || 'UTC', weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(calm.at)} ${p.zone ? 'local time' : 'UTC'} with ${round(calm.v * 3.6)} km/h` : ''}.${chance === null ? ' The source gives no chance of rain for this place, so we give none.' : ` ${theirs === null ? MET : `The ${NWS}`} gives a highest chance of rain of ${chance}% in any part of it.`}${gap === null ? us === undefined || us ? ' The second forecast could not be read in full.' : ' This is one forecast, and we had no second one to compare.' : apart ? ` A second forecast (${NWS}) says ${round(high!)} and ${round(low!)}°C: the two differ by up to ${gap}°C, so plan for both.` : ` A second forecast (${NWS}) is within ${gap}°C.`}${blown}${both} Source: ${MET}, forecast issued ${String(met.meta.updated_at).slice(0, 16).replace('T', ' ')} UTC${us ? `, and the ${NWS}` : ''}.${which(p)}`,
  };
}

/** Each kind of alert with the time from which and until which it is in force, in the time of the place. */
export function valid(live: { event: string; ends: string | null; expires: string; onset: string | null }[], zone: string | null): string[] {
  const at = (x: string | null) => { const t = Date.parse(x ?? ''); return Number.isFinite(t) ? new Intl.DateTimeFormat('en-GB', { timeZone: zone || 'UTC', weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(t) : null; }, seen = new Set<string>();
  // "expires" is the end of the message and not of the event, so it is named as what it is.
  return live.map((x) => { const from = at(x.onset), to = at(x.ends), until = at(x.expires); return `${clean(x.event)}${from || to || until ? ` (${[from && `from ${from}`, to ? `until ${to}` : until && `no end is given; this notice runs until ${until}`].filter(Boolean).join(from && !to ? ', ' : ' ')}, ${zone ? 'local time' : 'UTC'})` : ''}`; }).filter((x) => !seen.has(x) && seen.add(x)).slice(0, 5);
}
type Alerts = { features: { properties: { event: string; severity: string; ends: string | null; expires: string; onset: string | null } }[] };
const GRADES = ['LOW', 'MODERATE', 'HIGH', 'SEVERE'];
/** Our own fixed steps, not an official scale: [gust km/h, wind km/h, rain mm in a day]. */
const STEPS = [[50, 39, 20], [75, 62, 50], [103, 89, 100]];

type Zones = { features: { id: string; properties: { name: string; state: string | null } }[] };
type Shape = { geometry: { coordinates?: unknown; geometries?: { coordinates?: unknown }[] } | null };
/** A point that is surely inside the largest part of an area: the middle of its widest stretch at half its height. The middle of all corners can lie on an island. */
function middle(shape: unknown): { lat: number; lon: number; size: number } | null {
  const rings: [number, number][][] = [], walk = (x: unknown) => { if (!Array.isArray(x)) return; if (Array.isArray(x[0]) && typeof x[0][0] === 'number') rings.push(x as [number, number][]); else x.forEach(walk); };
  walk(shape);
  const wide = (r: [number, number][]) => { const a = r.map((p) => p[0]), b = r.map((p) => p[1]); return (Math.max(...a) - Math.min(...a)) * (Math.max(...b) - Math.min(...b)); };
  const main = rings.sort((a, b) => wide(b) - wide(a))[0];
  if (!main || main.length < 4) return null;
  const ys = main.map((p) => p[1]), lat = (Math.min(...ys) + Math.max(...ys)) / 2 + 1e-7;
  // Every ring counts, so a hole for an island is left out.
  const xs = rings.flatMap((r) => r.flatMap(([x, y], i) => { const [u, v] = r[(i + 1) % r.length]!; return (y > lat) !== (v > lat) ? [x + ((lat - y) / (v - y)) * (u - x)] : []; })).sort((a, b) => a - b);
  let best: [number, number] | null = null;
  for (let i = 0; i + 1 < xs.length; i += 2) if (!best || xs[i + 1]! - xs[i]! > best[1] - best[0]) best = [xs[i]!, xs[i + 1]!];
  return best && { lat: round(lat, 3), lon: round((best[0] + best[1]) / 2, 3), size: wide(main) };
}
/** US storm alerts name their own areas, such as "Point Piedras Blancas to Point Sal". No map has these names, but the weather service lists them. */
async function zone(e: UnknownPlace, cities: Cities, open: Open): Promise<Place & { area_id: string }> {
  const want = plain(e.asked), named = areaIn(e.asked), found = await cached(open, `zone ${want} ${named?.state ?? ''}`, 86_400, async () => {
    for (const type of ['coastal,offshore', 'public', 'fire']) {
      const all = await grabJson<Zones>(`https://api.weather.gov/zones?type=${type}`), names = (all?.features ?? []).map((x) => ({ ...x, n: plain(x.properties.name) }));
      const exact = names.filter((x) => x.n === want || x.id.endsWith(`/${want.toUpperCase()}`));
      // "Boise Mountains area of Idaho": the list has the name and the state apart.
      const same = exact.length || !named || type !== 'public' ? exact : names.filter((x) => x.n === named.name && x.properties.state === named.state);
      // "A to B" can have a part near the coast and a part farther out. The first one is near the coast.
      const parts = same.length || want.split(' ').length < 4 ? [] : names.filter((x) => x.n.startsWith(`${want} `)), hits = same.length ? same : parts.slice(0, 1);
      if (hits.length === 1) {
        const shape = await grabJson<Shape>(hits[0]!.id), g = shape?.geometry;
        // Some areas, such as Pinellas, are a list of shapes. The largest one counts.
        const at = (g?.geometries ?? [g]).map((x) => middle(x?.coordinates)).filter((x) => x !== null).sort((a, b) => b.size - a.size)[0];
        if (at) return { id: hits[0]!.id.split('/').at(-1)!, name: hits[0]!.properties.name, region: hits[0]!.properties.state ?? '', lat: at.lat, lon: at.lon, more: parts.length > 1 };
      }
      if (hits.length) break;
    }
    return null;
  });
  if (!found) throw e;
  const { more, id, ...at } = found;
  return { ...at, area_id: id, name: `${clean(found.name, 80)}, US`, country: 'US', zone: nearZone(found.lat, found.lon, cities), also: null, note: `This is an area of the ${NWS}. The point that we used is near its middle (${found.lat}, ${found.lon}).${more ? ' There are more areas with this name, farther from the coast.' : ''}` };
}

/** "Any hurricanes in the Atlantic?" asks about an ocean, and Atlantic City is no ocean. */
export const oceanIn = (s: string): 'al' | 'ep' | 'cp' | 'all' | null => { if (!/\b(?:hurricanes?|tropical (?:storms?|cyclones?|depressions?)|(?:active|named|any) storms?)\b/i.test(s) || /\b(?:will|would|could|next|tomorrow|forecast|risk|hit|landfall|last|yesterday|season|history|19\d\d|20\d\d)\b/i.test(s)) return null; if (/\batlantic(?! city)\b/i.test(s) && /\bpacific\b/i.test(s)) return 'all'; return /\b(?:atlantic(?! city)|caribbean|gulf of (?:mexico|america))\b/i.test(s) ? 'al' : /\b(?:eastern?|north-?east(?:ern)?) pacific\b/i.test(s) ? 'ep' : /\bcentral pacific\b/i.test(s) ? 'cp' : /\b(?:active|any|current\w*)\b[^?]*\b(?:right now|now|today|at the moment|currently|anywhere)\b/i.test(s) && !/\b(?:in|near|for|at|hit|over)\s+(?:the\s+)?\p{Lu}/u.test(s) ? 'all' : null; };
/** "Any cyclone near Mauritius or northern Australia?": seas that the US hurricane center does not read, and the Joint Typhoon Warning Center does. */
export const farSea = (s: string): boolean => /\b(?:typhoons?|cyclones?|tropical (?:storms?|depressions?))\b/i.test(s) && !/\b(?:will|would|could|next|tomorrow|forecast|risk|landfall|last|yesterday|season|history|19\d\d|20\d\d)\b/i.test(s) && /\b(?:Mauritius|R[ée]union|Madagascar|Mozambique|Australia|Darwin|Fiji|Vanuatu|New Caledonia|Samoa|Tonga|Indian Ocean|Bay of Bengal|Arabian Sea|South(?:ern)? (?:Pacific|Hemisphere)|(?:north)?west(?:ern)? (?:North )?Pacific|Philippines|Taiwan|Japan|Okinawa|Guam|Vietnam|Bangladesh|Sri Lanka)\b/i.test(s);
const JTWC = 'https://www.metoc.navy.mil/jtwc/rss/jtwc.rss';
export async function cyclones(read: () => Promise<string> = async () => { const r = await fetch(JTWC, { headers: { 'user-agent': 'false-green/1.0' }, signal: AbortSignal.timeout(8000) }).catch(() => null); if (!r?.ok) throw new UpstreamError('The Joint Typhoon Warning Center did not answer.'); return (await r.text()).slice(0, 60_000); }, now = Date.now()): Promise<Answer> {
  const x = await read(), when = /<lastBuildDate>([^<]+)</.exec(x)?.[1], t = Date.parse(when ?? ''); if (!/JTWC/.test(x) || !Number.isFinite(t) || now - t > 2 * 86_400_000) throw new UpstreamError('The Joint Typhoon Warning Center gave no fresh list.');
  const none = /No Active Tropical Warnings in ([^<]{10,220})</i.exec(x)?.[1], live = [...new Set([...x.matchAll(/\b((?:Super )?Typhoon|Tropical (?:Cyclone|Storm|Depression))\s+(\d\d[A-Z])\s*(?:\(([^)<]{2,30})\))?/gi)].map((m) => clean(`${m[1]} ${m[2]}${m[3] ? ` (${m[3]})` : ''}`, 70)))]; if (!none && !live.length) throw new UpstreamError('The list of the Joint Typhoon Warning Center could not be read.');
  const at = new Date(t).toISOString().slice(0, 16).replace('T', ' ');
  return { status: live.length ? 'active' : 'none_active', storms: live, source: `Joint Typhoon Warning Center, ${JTWC}`, as_of: new Date(now).toISOString(), answer: live.length ? `Active now by the Joint Typhoon Warning Center, for all the seas that it reads: ${live.join('; ')} (list of ${at} UTC).${none ? ` It has none in ${clean(none, 200)}.` : ''} We do not work out how near one of them is to your place, so look at its map. Follow the warnings of the national weather service.` : `No. The Joint Typhoon Warning Center has no active warning for a tropical cyclone in ${clean(none!, 220)} (list of ${at} UTC). A weaker low can still bring heavy rain, and a new storm can form within a day or two. The national weather service of the place gives the official warning.` };
}
type Nhc = { activeStorms?: { id: string; name: string; classification: string; intensity: string; latitude: string; longitude: string; lastUpdate: string }[] };
const KIND: Record<string, string> = { HU: 'hurricane', MH: 'major hurricane', TS: 'tropical storm', TD: 'tropical depression', STS: 'subtropical storm', STD: 'subtropical depression', PTC: 'post-tropical or potential cyclone', PC: 'post-tropical cyclone' };
export async function hurricanes(sea: 'al' | 'ep' | 'cp' | 'all', read = () => grabJson<Nhc>('https://www.nhc.noaa.gov/CurrentStorms.json'), now = Date.now()): Promise<Answer> {
  const d = await read(); if (!Array.isArray(d?.activeStorms)) throw new UpstreamError('The US National Hurricane Center did not answer.');
  const rows = d.activeStorms.filter((x) => sea === 'all' || x.id.toLowerCase().startsWith(sea)), where = { al: 'the Atlantic, the Caribbean and the Gulf', ep: 'the eastern Pacific', cp: 'the central Pacific', all: 'the Atlantic and the eastern and central Pacific' }[sea], strong = rows.filter((x) => /^(?:HU|MH)$/.test(x.classification)).length;
  return { status: rows.length ? 'active' : 'none_active', storms: rows.slice(0, 10).map((x) => ({ name: clean(x.name, 40), kind: KIND[x.classification] ?? 'storm', wind_knots: Number(x.intensity) || null, position: clean(`${x.latitude} ${x.longitude}`, 30), updated: clean(x.lastUpdate, 30) })), source: 'US National Hurricane Center', as_of: new Date(now).toISOString(),
    answer: rows.length ? `${strong ? `${strong} hurricane${strong === 1 ? '' : 's'}` : 'No hurricane'}${rows.length > strong ? ` and ${rows.length - strong} weaker storm${rows.length - strong === 1 ? '' : 's'}` : ''} in ${where} now, taken as one basin, so look at the position: ${list(rows.slice(0, 10).map((x) => `${clean(x.name, 40)} (${KIND[x.classification] ?? 'storm'}, wind ${Number(x.intensity) || 'unknown'} knots, at ${clean(`${x.latitude} ${x.longitude}`, 30)})`))}. Source: the list of active storms of the US National Hurricane Center. Follow its warnings and not this answer.` : `No. The US National Hurricane Center lists no active tropical cyclone in ${where} now, so no hurricane, tropical storm or depression. It does not cover the western Pacific and the Indian Ocean.` };
}
/** "Which hours are the worst?": the window in pieces of up to three hours, in the time of the place. The US service gives a chance of thunder, and others only a sign for the sky. */
export type Period = { from: string; to: string; gust_kmh: number | null; thunder_percent: number | null };
function periods(steps: Step[], us: Grid | null | undefined, from: number, to: number, zone: string | null): { rows: Period[]; say: string } {
  const none = { rows: [], say: '' }, first = Math.floor(from / HOUR) * HOUR, hours = Math.round((to - first) / HOUR); if (!zone || hours < 4 || hours > 26) return none;
  const clock = (t: number) => new Intl.DateTimeFormat('en-GB', { timeZone: zone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(t), size = hours <= 8 ? 2 : hours <= 16 ? 3 : 4, rows: Period[] = [], bolt = us?.probabilityOfThunder ? { uom: 'percent', values: us.probabilityOfThunder.values } : undefined;
  for (let a = first; a < to; a += size * HOUR) {
    const b = Math.min(a + size * HOUR, Math.ceil(to / HOUR) * HOUR); let own: number | null = null; try { own = read(steps, Math.max(a, from), Math.min(b, to)).gust; } catch { return none; }
    const theirs = top(cells(us?.windGust, a, b, 'km_h-1')), blow = own === null && theirs === null ? null : round(Math.max(own ?? 0, theirs ?? 0)); rows.push({ from: clock(Math.max(a, from)), to: clock(Math.min(b, to)), gust_kmh: blow, thunder_percent: top(cells(bolt, a, b, 'percent')) });
  }
  if (rows.some((r) => r.gust_kmh === null)) return none;
  const most = rows.reduce((x, y) => (y.gust_kmh! > x.gust_kmh! ? y : x)), thunder = rows.every((r) => r.thunder_percent !== null), loud = thunder ? rows.reduce((x, y) => (y.thunder_percent! > x.thunder_percent! ? y : x)) : null, name = (r: Period) => `${r.from} to ${r.to}`, level = rows.every((r) => r.gust_kmh === most.gust_kmh);
  return { rows, say: ` By local time: ${rows.map((r) => `${name(r)} gusts ${r.gust_kmh} km/h${thunder ? `, thunder ${r.thunder_percent}%` : ''}`).join('; ')}. ${level ? 'The gusts are equally strong in all of these periods' : `The strongest gusts come from ${rows.filter((r) => r.gust_kmh === most.gust_kmh).map(name).join(' and from ')}`}${loud ? loud.thunder_percent! > 0 ? `, and the highest chance of thunder is ${loud.thunder_percent}%, from ${rows.filter((r) => r.thunder_percent === loud.thunder_percent).map(name).join(' and from ')}` : ', and no period has a chance of thunder' : ''}.` };
}

export async function storm(q: { location: string; window_hours: string }, cities: Cities, now = Date.now(), open: Open = new Map(), window?: ReturnType<typeof span>): Promise<Answer> {
  const wide = regionIn(q.location);
  if (wide) {
    // One window for all: "tomorrow" can be two dates in two time zones.
    const when = span(q.window_hours || q.location, resolve(wide.cities[0], cities).zone, now);
    const parts = (await Promise.all(wide.cities.map((c) => storm({ location: c, window_hours: '' }, cities, now, open, when).catch((e) => { if (e instanceof InputError) throw e; return null; })))).filter((x) => x !== null);
    if (!parts.length) throw new UpstreamError('The weather services did not answer.');
    const by = [...parts].sort((x, y) => Number(y.risk_score) - Number(x.risk_score) || Number(y.peak_gust_kmh) - Number(x.peak_gust_kmh)), top_ = by[0];
    const live = [...new Set(parts.flatMap((x) => (x.official_alerts as string[] | null) ?? []))], part = parts.length < wide.cities.length || parts.some((x) => x.official_alerts === null), events = part && !live.length ? null : live;
    const told = by.map((x) => `${x.location} ${x.risk_level} (${x.risk_score}${(x.official_alerts as string[] | null)?.length ? `, official alerts: ${list(x.official_alerts as string[])}` : ''}${x.official_alerts === null ? ', official alerts not read' : ''}; ${x.peak_gust_kmh === null ? `wind up to ${x.wind_max_kmh} km/h` : `gusts up to ${x.peak_gust_kmh} km/h`}, ${x.precipitation_mm} mm)`);
    return {
      ...top_, location: wide.name, status: live.length ? 'alert_in_force' : events ? 'no_alert_in_force' : 'alerts_not_read', official_alerts: events, alerts_complete: !part, highest_at: top_.location,
      by_city: by.map((x) => ({ location: x.location, risk_score: x.risk_score, risk_level: x.risk_level, peak_gust_kmh: x.peak_gust_kmh, precipitation_mm: x.precipitation_mm, official_alerts: x.official_alerts })),
      answer: `${wide.name}, ${top_.window}: storm risk ${top_.risk_level} (${top_.risk_score}), the highest of the ${parts.length} cities that we read. ${told.join('; ')}.${parts.length < wide.cities.length ? ` ${wide.cities.length - parts.length} more could not be read.` : ''} A region has more places than these, so a storm between them is not seen here. The grade comes from our own fixed limits, not from an official scale.`,
    };
  }
  const p = await locate(q.location, cities, open).catch((e) => (e instanceof UnknownPlace ? zone(e, cities, open) : Promise.reject(e)));
  const w = window ?? span(q.window_hours || q.location, p.zone, now);
  const maybe = NWS_LAND.has(p.country) || !p.country;
  const [met, us, alerts] = await Promise.all([global(p, open), american(p).catch(() => undefined), maybe ? grabJson<Alerts>(`https://api.weather.gov/alerts/active?${'area_id' in p ? `zone=${p.area_id}` : `point=${p.lat.toFixed(3)},${p.lon.toFixed(3)}`}`).catch(() => null) : null]);
  // Coordinates have no country. The US service then shows by its forecast if the point is inside its area.
  const read_ = Array.isArray(alerts?.features);
  const covered = NWS_LAND.has(p.country) || !!us || (read_ && alerts!.features.length > 0);
  const a = read(met.timeseries, w.from, w.to);
  const g = us ? top(cells(us.windGust, w.from, w.to, 'km_h-1')) : null;
  const rainUs = us ? cells(us.quantitativePrecipitation, w.from, w.to, 'mm') : [];
  const gust = g !== null ? round(Math.max(g, a.gust ?? 0)) : a.gust;
  const rain = round(Math.max(a.rain, rainUs.reduce((s, x) => s + x.mm, 0)));
  const daily = Math.max(a.day, wettest(rainUs));
  let level = STEPS.reduce((l, [x, y, z], i) => (gust ?? 0) >= x || a.wind >= y || daily >= z ? i + 1 : l, 0);
  if (a.sky === 'thunderstorms') level = Math.max(level, 1);
  const live = (read_ ? alerts!.features : []).map((f) => f.properties).filter((x) => !(Date.parse(x.onset ?? '') >= w.to) && !(Date.parse(x.ends ?? x.expires) <= w.from));
  for (const x of live) level = Math.max(level, x.severity === 'Extreme' ? 3 : x.severity === 'Severe' ? 2 : 1);
  const events = [...new Set(live.map((x) => clean(x.event)))];
  const seen = covered && read_;
  const score = round([0.1, 0.4, 0.7, 0.95][level], 2), parts = periods(met.timeseries, us, w.from, w.to, p.zone);
  return {
    periods: parts.rows,
    status: seen ? events.length ? 'alert_in_force' : 'no_alert_in_force' : 'alerts_not_read', location: p.name, risk_score: score, risk_level: GRADES[level], peak_gust_kmh: gust, wind_max_kmh: a.wind,
    precipitation_mm: rain, window: w.label, official_alerts: seen ? events : null, source: `${MET} (CC BY 4.0)${us ? ` and ${NWS}` : ''}${seen ? ', with its active alerts' : ''}`, as_of: new Date(now).toISOString(),
    answer: `${p.name}, ${w.label}: storm risk ${GRADES[level]} (${score}). ${seen ? events.length ? `Official alerts of the ${NWS} for this time: ${list(valid(live, p.zone))}.` : `The ${NWS} has no alert for this point and time at the moment.` : `No official alert was read${covered ? ' (the service did not answer)' : ', because we read alerts only for the United States'}: this is not the same as "no warning". Check the national weather service.`} Forecast: ${gust === null ? `sustained wind up to ${a.wind} km/h (the source gives no gusts here, and gusts are stronger)` : `gusts up to ${gust} km/h`}, about ${rain} mm of rain or melted snow.${parts.say} The grade comes from our own fixed limits, not from an official scale.${which(p)}`,
  };
}

const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
export function day(text: string, today: string): string {
  const t = clean(text, 300).toLowerCase();
  let r: string | null = null;
  const iso = /\b(\d{4})-(\d{2})-(\d{2})(?!\d)/.exec(t), words = /\b([a-z]{3,9})\.? (\d{1,2})(?:st|nd|rd|th)?,? (\d{4})\b/.exec(t), back = /\b(\d{1,2})(?:st|nd|rd|th)? ([a-z]{3,9})\.?,? (\d{4})\b/.exec(t);
  const make = (y: string, m: string, d: string) => { const i = MONTHS.findIndex((x) => x === m || x.slice(0, 3) === m || (m === 'sept' && x === 'september')); return i < 0 ? null : `${y}-${String(i + 1).padStart(2, '0')}-${d.padStart(2, '0')}`; };
  if (iso) r = iso[0];
  else if (words) r = make(words[3], words[1], words[2]);
  else if (back) r = make(back[3], back[2], back[1]);
  else if (/\b\d{1,2}\/\d{1,2}\/20\d\d\b/.test(t)) { const [, a, b, y] = /\b(\d{1,2})\/(\d{1,2})\/(20\d\d)\b/.exec(t)!, [m, d] = Number(a) > 12 ? [b, a] : [a, b]; r = `${y}-${m!.padStart(2, '0')}-${d!.padStart(2, '0')}`; } // the American order, unless it cannot be
  else if (/\b[a-z]{3,9}\.? \d{1,2}\b|\b\d{1,2} [a-z]{3,9}\b/.test(t) && !/\d{4}/.test(t)) {
    // Without a year, it is the last such day.
    const [, m1, d1, d2, m2] = /\b([a-z]{3,9})\.? (\d{1,2})\b|\b(\d{1,2}) ([a-z]{3,9})\b/.exec(t.replace(/(\d)(?:st|nd|rd|th)\b/g, '$1'))!, y = Number(today.slice(0, 4)), one = make(String(y), (m1 ?? m2)!, (d1 ?? d2)!);
    r = one; for (let i = 1; i < 9 && r && (r > today || Number.isNaN(Date.parse(r)) || new Date(r).toISOString().slice(0, 10) !== r); i++) r = make(String(y - i), (m1 ?? m2)!, (d1 ?? d2)!);
  }
  else if (/\byesterday\b/.test(t)) r = new Date(Date.parse(today) - 24 * HOUR).toISOString().slice(0, 10);
  if (!r || Number.isNaN(Date.parse(r)) || new Date(r).toISOString().slice(0, 10) !== r) throw new InputError('Give "date" as YYYY-MM-DD.');
  return r;
}

type Station = { id: string; icaoId: string | null; faaId: string | null; site: string; lat: number; lon: number; state: string | null; country: string; siteType: string[] };
type Daily = { data: { max_tmpf: number | null; min_tmpf: number | null; precip: number | null; precip_est?: boolean; max_gust: number | null; tmpf_est: boolean; name: string }[] };
type Reports = { data: { utc_valid: string; wxcodes: string | null }[] };
const PROVINCES = new Set(['AB', 'BC', 'MB', 'NB', 'NL', 'NS', 'NT', 'NU', 'ON', 'PE', 'QC', 'SK', 'YT']);
const away = (p: Place, s: { lat: number; lon: number }) => { const r = Math.PI / 180, x = (s.lon - p.lon) * r * Math.cos((s.lat + p.lat) / 2 * r), y = (s.lat - p.lat) * r; return Math.hypot(x, y) * 6371; };
const celsius = (f: number) => round((f - 32) / 1.8);

type Power = { properties?: { parameter?: Record<string, Record<string, number>> } };
/** NASA's estimate for one day in a cell of about 50 km. It is a model fed with measurements, so the answer always calls it an estimate. */
async function estimate(p: Place, date: string) {
  const d = date.replaceAll('-', '');
  if (date < '1981-01-01') return null;
  const r = await grabJson<Power>(`https://power.larc.nasa.gov/api/temporal/daily/point?parameters=T2M_MAX,T2M_MIN,PRECTOTCORR&community=RE&latitude=${p.lat.toFixed(2)}&longitude=${p.lon.toFixed(2)}&start=${d}&end=${d}&format=JSON&time-standard=LST`, {}, 15);
  // -999 means that there is no value yet.
  const v = (k: string) => { const n = r?.properties?.parameter?.[k]?.[d]; return typeof n === 'number' && n > -900 ? round(n) : null; };
  return { max: v('T2M_MAX'), min: v('T2M_MIN'), mm: v('PRECTOTCORR') };
}
const NASA = 'NASA POWER (model estimate)';

type Old = { icaoId?: string; obsTime?: number; temp?: number | null; wgst?: number | null; wxString?: string | null };
/** The reports of airports on one local day. The US aviation weather service keeps them for some weeks. */
async function earlier(ids: string[], date: string, zone: string | null, now: number) {
  const days = new Map<string, { d: Daily['data'][0]; o: Reports['data'] }>();
  if (!zone || !ids.length || Date.parse(date) < now - 20 * 24 * HOUR) return days;
  const from = moment(date, '00:00:00', zone), to = moment(new Date(Date.parse(date) + 24 * HOUR).toISOString().slice(0, 10), '00:00:00', zone);
  const all = await grabJson<Old[]>(`https://aviationweather.gov/api/data/metar?ids=${ids.join(',')}&hours=${Math.ceil((to - from) / HOUR) + 1}&date=${new Date(to).toISOString().slice(0, 19)}Z&format=json`, {}, 12, 2, 400, true);
  for (const id of ids) {
    const rows = (all ?? []).filter((r) => r.icaoId === id && typeof r.obsTime === 'number' && r.obsTime * 1000 >= from && r.obsTime * 1000 < to), warm = rows.filter((r) => typeof r.temp === 'number'), t = warm.map((r) => r.temp!), gusts = rows.flatMap((r) => (typeof r.wgst === 'number' ? [r.wgst] : []));
    if (new Set(warm.map((r) => Math.floor(r.obsTime! / 3600))).size < 18) continue;
    days.set(id, { d: { max_tmpf: Math.max(...t) * 1.8 + 32, min_tmpf: Math.min(...t) * 1.8 + 32, precip: null, max_gust: gusts.length ? Math.max(...gusts) : null, tmpf_est: false, name: id }, o: rows.map((r) => ({ utc_valid: new Date(r.obsTime! * 1000).toISOString(), wxcodes: r.wxString ?? null })) });
  }
  return days;
}
type Found = { results?: { stations?: { id?: string; name?: string }[]; location?: { coordinates?: [number, number] } }[] };
/** The official daily record of the United States for one day (GHCN-Daily). It holds the numbers of the daily climate reports of the National Weather Service, and it comes some days late. */
async function official(p: Place, date: string) {
  if (p.country && p.country !== 'US') return null;
  const wide = 0.4 / Math.max(0.2, Math.cos(p.lat * Math.PI / 180));
  // This list leaves out stations now and then, the large airports too: two readings are put together.
  const lists = await Promise.all([25, 40].map((limit) => grabJson<Found>(`https://www.ncei.noaa.gov/access/services/search/v1/data?dataset=daily-summaries&bbox=${round(p.lat + 0.4, 2)},${round(p.lon - wide, 2)},${round(p.lat - 0.4, 2)},${round(p.lon + wide, 2)}&startDate=${date}&endDate=${date}&dataTypes=TMAX&limit=${limit}`, {}, 9, 1).catch(() => null))), have = new Set<string>();
  const found = { results: lists.flatMap((l) => l?.results ?? []).filter((r) => { const id = r.stations?.[0]?.id ?? ''; return !have.has(id) && !!have.add(id); }) };
  // The day of a volunteer (USC) ends in the morning. The day of an airport or an office (USW) is the calendar day, so those come first.
  let near = found.results.flatMap((r) => { const id = r.stations?.[0]?.id ?? '', [lon, lat] = r.location?.coordinates ?? []; const named = /^USC\d{8}$/.test(id) && String(r.stations?.[0]?.name ?? '').split(',')[0]!.trim().toLowerCase().replace(/ (?:national park|np)$/, '') === p.name.split(',')[0]!.trim().toLowerCase().replace(/ (?:national park|np)$/, ''); return (/^USW\d{8}$/.test(id) || named) && typeof lat === 'number' && typeof lon === 'number' ? [{ id, named, name: String(r.stations![0]!.name ?? id), km: away(p, { lat, lon }) }] : []; }).filter((x) => x.km <= 45).sort((a, b) => a.km - b.km);
  // Without an airport or an office near by, the volunteer station that has the very name of the place is the one that is meant.
  const close = near.some((x) => !x.named && x.km <= 15); near = [...(close ? [] : near.filter((x) => x.named)), ...near.filter((x) => !x.named)].slice(0, 4);
  if (!near.length) return null;
  const days = await grabJson<Record<string, string>[]>(`https://www.ncei.noaa.gov/access/services/data/v1?dataset=daily-summaries&stations=${near.map((x) => x.id).join(',')}&startDate=${date}&endDate=${date}&units=metric&format=json&includeAttributes=true`, {}, 9, 1, 400, true);
  const n = (v?: string) => (v?.trim() && Number.isFinite(Number(v)) ? Number(v) : null);
  for (const x of near) {
    const d = days?.find((r) => r.STATION === x.id && r.DATE === date), max = n(d?.TMAX), min = n(d?.TMIN), mm = n(d?.PRCP);
    // A volunteer counts only when the reading was at midnight, so that the day is the calendar day.
    if (x.named && d?.PRCP_ATTRIBUTES?.split(',')[3]?.trim() !== '2400') continue;
    // A second field in the attributes is a failed quality check.
    const bad = (k: string) => !!d?.[`${k}_ATTRIBUTES`]?.split(',')[1]?.trim();
    const flag = (k: string) => d?.[`${k}_ATTRIBUTES`]?.split(',')[0]?.trim(), seen = (k: string) => !bad(k) && !!n(d?.[k]);
    if (d && max !== null && min !== null && mm !== null && ![ 'TMAX', 'TMIN', 'PRCP' ].some(bad)) return { ...x, max, min, mm, trace: flag('PRCP') === 'T', snow: bad('SNOW') ? null : n(d.SNOW), snowed: !bad('SNOW') && ((n(d.SNOW) ?? 0) > 0 || flag('SNOW') === 'T'), storm: seen('WT03'), fog: seen('WT01') || seen('WT02'), hail: seen('WT05'), gust: !bad('WSF5') && n(d.WSF5) !== null ? Math.round(n(d.WSF5)! * 3.6) : null };
  }
  return null;
}
const GHCN = 'GHCN-Daily, the official daily record of the US National Centers for Environmental Information (NOAA)';

export async function recorded(q: { location: string; date: string; question?: string }, cities: Cities, now = Date.now(), open: Open = new Map()): Promise<Answer> {
  const p = await locate(q.location, cities, open);
  const today = localDay(now, p.zone);
  const date = day(q.date, today);
  const base = { location: p.name, date, as_of: new Date(now).toISOString() };
  if (date >= today) return { ...base, status: 'not_over_yet', temp_max_c: null, temp_min_c: null, precipitation_mm: null, condition: null, answer: `${date} is not over yet in ${p.name}, where it is ${today}. There is no record to check a forecast against, so we give none.` };
  const guess = estimate(p, date).catch(() => undefined);
  const own = await official(p, date).catch(() => null);
  if (own) {
    const wet = own.mm > 0 || own.trace, kinds = [own.storm && 'thunderstorms', own.snowed && 'snow', own.hail && 'hail', own.fog && 'fog'].filter(Boolean) as string[];
    const told = q.question ? judge(q.question, { max: own.max, min: own.min, mm: own.mm, estimate: false, wet: own.mm > 0, snow: own.snowed, storm: own.storm, fog: own.fog }, 'US') : null;
    const f = (c: number) => round(c * 1.8 + 32, 0), rain = own.mm > 0 ? `${own.mm} mm (${(own.mm / 25.4).toFixed(2)} in) of rain or melted snow` : own.trace ? (own.min > 6 ? 'only a trace of rain, too little to measure, and no snow at these temperatures' : 'only a trace of rain or snow, too little to measure') : 'no rain or snow';
    return { ...base, status: 'recorded', forecast_verdict: told?.verdict ?? null, temp_max_c: own.max, temp_min_c: own.min, precipitation_mm: own.mm, peak_gust_kmh: own.gust, precipitation_is: 'measured', snowfall_mm: own.snow, condition: kinds.length ? `${list(kinds)} reported` : wet ? 'rain or snow measured' : 'dry', station: `${own.id} ${clean(own.name)}`, station_distance_km: round(own.km), source: GHCN,
      answer: `${told ? `${told.say} ` : ''}Measured on ${date} (local day) at ${clean(own.name)}, ${round(own.km)} km from the centre of ${p.name}: high ${own.max}°C (${f(own.max)}°F), low ${own.min}°C (${f(own.min)}°F), ${rain}.${own.snow ? ` New snow: ${round(own.snow / 10)} cm.` : ''}${own.gust !== null ? ` Highest gust: ${own.gust} km/h (${Math.round(own.gust / 1.609)} mph, the fastest 5 seconds).` : ''}${kinds.length ? ` Reported: ${list(kinds)}.` : ''} Source: the official daily record of NOAA (GHCN-Daily, station ${own.id}).${which(p)}` };
  }
  const wide = 0.7 / Math.max(0.2, Math.cos(p.lat * Math.PI / 180));
  let failed = 0;
  const found = await grabJson<Station[]>(`https://aviationweather.gov/api/data/stationinfo?bbox=${round(p.lat - 0.7, 2)},${round(p.lon - wide, 2)},${round(p.lat + 0.7, 2)},${round(p.lon + wide, 2)}&format=json`, {}, 12, 2, 400, true).catch(() => { failed++; return null; });
  const near = (found ?? []).filter((s) => s.siteType?.includes('METAR') && (s.icaoId || s.faaId)).map((s) => ({ s, km: away(p, s) })).sort((a, b) => a.km - b.km).filter((x) => x.km <= 80)
    .slice(0, 6);
  const past = await earlier(near.flatMap((x) => (x.s.icaoId ? [x.s.icaoId] : [])), date, p.zone, now).catch(() => new Map<string, { d: Daily['data'][0]; o: Reports['data'] }>());
  let shut = false;
  for (const { s, km } of near) {
    const us = s.country === 'US', id = us ? s.faaId ?? s.icaoId!.replace(/^K/, '') : s.icaoId;
    if (!id || !/^[A-Z0-9]{3,4}$/.test(id) || !/^[A-Z]{2}$/.test(s.country) || (us && !/^[A-Z]{2}$/.test(s.state ?? ''))) continue;
    const network = us ? `${s.state}_ASOS` : s.country === 'CA' && PROVINCES.has(s.state ?? '') ? `CA_${s.state}_ASOS` : `${s.country}__ASOS`;
    const ask = `station=${id}&network=${network}&date=${date}`;
    let d: Daily['data'][0] | undefined, o: Reports['data'] | undefined;
    let kept = us ? undefined : past.get(s.icaoId ?? '');
    // The Iowa archive has the measured rain of an airport in the United States, so there it comes first.
    if (!kept && !shut) try {
      const [x, y] = await Promise.all([grabJson<Daily>(`https://mesonet.agron.iastate.edu/api/1/daily.json?${ask}`), grabJson<Reports>(`https://mesonet.agron.iastate.edu/api/1/obhistory.json?${ask}`)]);
      if ((x && !Array.isArray(x.data)) || (y && !Array.isArray(y.data))) throw new UpstreamError('no list');
      d = x?.data[0]; o = y?.data ?? [];
    } catch (e) { failed++; shut = /HTTP 403/.test(String(e)); } // a source that refuses us is not asked again
    if (!d) kept ??= past.get(s.icaoId ?? '');
    if (kept) { d = kept.d; o = kept.o; }
    if (!o) continue;
    // A few reports do not show the high and the low of a day.
    const hours = new Set(o.map((r) => r.utc_valid.slice(0, 13))).size;
    if (!d || d.max_tmpf === null || d.min_tmpf === null || d.tmpf_est || hours < 18) continue;
    const max = celsius(d.max_tmpf), min = celsius(d.min_tmpf);
    // VCSH is a shower somewhere near, not at the airport.
    const codes = o.map((r) => (r.wxcodes ?? '').split(' ').filter((c) => !c.includes('VC')).join(' '));
    const wx = codes.join(' ');
    const kinds = [/TS/.test(wx) && 'thunderstorms', /SN|SG|PL/.test(wx) && 'snow', /RA|DZ/.test(wx) && 'rain', /GR|GS/.test(wx) && 'hail', /FZ/.test(wx) && 'freezing fog or rain', /\bFG|FG\b/.test(wx) && 'fog'].filter(Boolean) as string[];
    // The archive writes 0.0001 inch for a trace: something fell, but too little to measure.
    const nasa = await guess;
    const trace = us && d.precip !== null && d.precip > 0 && d.precip < 0.005;
    const rain = us && d.precip !== null && !d.precip_est ? round(d.precip * 25.4) : null;
    const wet = codes.filter((c) => /RA|DZ|SN|SG|PL|GR|GS|UP/.test(c)).length;
    const model = rain === null ? nasa?.mm ?? null : null;
    const told = q.question ? judge(q.question, { max, min, mm: rain ?? model, estimate: rain === null, wet: wet > 0, snow: /SN|SG|PL/.test(wx), storm: /TS/.test(wx), fog: kinds.includes('fog') }, p.country) : null;
    const condition = kinds.length ? `${list(kinds)} reported` : rain ? 'rain or snow measured' : 'no rain, snow or fog reported';
    return {
      ...base, status: 'recorded', forecast_verdict: told?.verdict ?? null, temp_max_c: max, temp_min_c: min, precipitation_mm: rain ?? model, precipitation_is: rain !== null ? 'measured' : model !== null ? 'model estimate' : 'not known', condition, max_gust_kmh: d.max_gust === null ? null : round(d.max_gust * 1.852), reports: o.length, reports_with_rain_or_snow: wet,
      station: `${id} ${clean(s.site)}`, station_distance_km: round(km), source: `Airport weather reports (METAR), ${kept ? 'Aviation Weather Center of the United States' : 'archive of the Iowa Environmental Mesonet'}${model === null ? '' : `, and ${NASA}`}`,
      answer: `${told ? `${told.say} ` : ''}Measured on ${date} (local day) at ${clean(s.site)} (station ${id}), ${round(km)} km from the centre of ${p.name}: high ${max}°C, low ${min}°C${q.question && /\bfahrenheit\b|°\s?F\b/i.test(q.question) ? ` (${Math.round(max * 1.8 + 32)}°F and ${Math.round(min * 1.8 + 32)}°F)` : ''}.${us ? '' : ` These are whole degrees out of ${o.length} reports of that day, not the official extremes: the true high can lie between two reports and be a little more, and the low a little less.`} ${condition[0].toUpperCase()}${condition.slice(1)} (${wet} of ${o.length} reports with rain or snow).${model !== null ? ` Amount: about ${model} mm. This one number is a model estimate by NASA for an area of about 50 km and for the day by the sun, which can differ from the local day by an hour or more, because the airport gives no amount.` : rain === null ? us ? ' The station gave no amount of rain for this day.' : ' Airports outside the United States do not report the amount of rain here, so we give no amount. That is not zero.' : trace ? ' Amount: a trace, which means that some fell but too little to measure (written as 0).' : ` Amount: ${rain} mm.`}${told ? '' : ' The temperatures are a measurement, not an earlier forecast. A forecast came true only if it is close to these numbers.'}${which(p)}`,
    };
  }
  const m = await guess;
  if (m && (m.max !== null || m.min !== null || m.mm !== null)) return {
    ...base, status: 'estimated', temp_max_c: m.max, temp_min_c: m.min, precipitation_mm: m.mm, precipitation_is: m.mm === null ? 'not known' : 'model estimate', condition: m.mm === null ? null : m.mm >= 1 ? 'wet' : 'mostly dry', source: NASA,
    answer: `Estimate for ${date} at ${p.name}: ${m.max === null ? 'high not known' : `high ${m.max}°C`}, ${m.min === null ? 'low not known' : `low ${m.min}°C`}${m.mm === null ? '' : `, about ${m.mm} mm of rain or melted snow`}. This is not a measurement: ${failed ? 'the archive of airport reports did not answer' : 'no airport within 80 km has a full day of reports'}, so these numbers come from a model of NASA for an area of about 50 km. The real high and low at one point can be some degrees away.${which(p)}`,
  };
  if (failed) throw new UpstreamError('the archive of weather reports did not answer');
  return { ...base, status: 'no_station', temp_max_c: null, temp_min_c: null, precipitation_mm: null, condition: null, answer: `We asked ${near.length} airport${near.length === 1 ? '' : 's'} within 80 km of ${p.name}, and none has a full day of weather reports for ${date}.${m === undefined ? ' The estimates of NASA could not be read at the moment, so ask again later.' : ' NASA has no estimate for this day either, so there is no record to give.'}` };
}

type Metar = { icaoId: string; obsTime: number; temp: number | null; lat: number; lon: number; elev: number | null; name: string };
const MINUTE = 60_000;
/** The air temperature now: a thermometer near the place when there is a fresh one that stands at about the same height, else the forecast model for this hour. */
export async function temperature(q: { location: string }, cities: Cities, now = Date.now(), open: Open = new Map()): Promise<Answer> {
  const p = await locate(q.location, cities, open);
  const wide = 0.5 / Math.max(0.2, Math.cos(p.lat * Math.PI / 180));
  const [found, met] = await Promise.all([
    cached(open, `metar ${p.lat.toFixed(1)} ${p.lon.toFixed(1)}`, 300, async () => (await grabJson<Metar[]>(`https://aviationweather.gov/api/data/metar?bbox=${round(p.lat - 0.5, 2)},${round(p.lon - wide, 2)},${round(p.lat + 0.5, 2)},${round(p.lon + wide, 2)}&format=json`, {}, 12, 2, 400, true)) ?? []).catch(() => null),
    global(p, open).catch(() => null),
  ]);
  if (!found && !met) throw new UpstreamError('no source for the temperature answered');
  // The model gives full hours. Between two of them the value is on the line from one to the other.
  const i = met ? met.timeseries.findIndex((s) => Date.parse(s.time) > now) : -1, b = met?.timeseries[i], a = met?.timeseries[i - 1] ?? b;
  const part = a && b && a !== b ? (now - Date.parse(a.time)) / (Date.parse(b.time) - Date.parse(a.time)) : 0;
  const model = a && b && Date.parse(b.time) - Date.parse(a.time) <= HOUR && Date.parse(b.time) - now <= HOUR ? round(a.data.instant.details.air_temperature * (1 - part) + b.data.instant.details.air_temperature * part) : null;
  const near = (found ?? []).filter((s) => typeof s.temp === 'number' && Math.abs(s.temp) < 65).map((s) => ({ s, km: away(p, s), age: Math.round((now - s.obsTime * 1000) / MINUTE) }))
    .filter((x) => x.km <= 45 && x.age >= -10 && x.age <= 95).sort((x, y) => x.km - y.km);
  // On a mountain or in a valley, a thermometer far above or below measures other air.
  const level = near.filter((x) => met?.height == null || x.s.elev === null || Math.abs(x.s.elev - met.height) <= 200), best = level[0];
  const base = { location: p.name, as_of: new Date(now).toISOString() }, f = (c: number) => round(c * 9 / 5 + 32);
  const source = `Airport weather reports (METAR) from the US Aviation Weather Center, and ${MET} (CC BY 4.0)`;
  if (!best) {
    if (model === null) return { ...base, status: 'not_known', temperature_c: null, temperature_f: null, answer: `The temperature in ${p.name} is not known at the moment: no fresh report of a thermometer nearby, and no value of a weather model for this hour.` };
    return { ...base, status: 'model_only', temperature_c: model, temperature_f: f(model), measured: false, model_c: model, source: `${MET} (CC BY 4.0)`, answer: `It is about ${model}°C (${f(model)}°F) in ${p.name} now. This is the value of the weather model of ${MET} for this hour, not a measurement: ${!found ? 'the airport reports did not answer' : near.length ? `the nearest thermometer (${clean(near[0].s.name)}) stands ${Math.round(Math.abs(near[0].s.elev! - met!.height!))} m ${near[0].s.elev! > met!.height! ? 'higher' : 'lower'}` : 'no airport within 45 km has a fresh report'}.${which(p)}` };
  }
  const c = round(best.s.temp!), age = Math.max(0, best.age), gap = model === null ? null : round(Math.abs(c - model)), apart = gap !== null && gap > 3;
  // The thermometer is far from the centre and the model says something else. On 29 December 2026, in the 4 of 20 Japanese cities where this was so, the middle was nearer to the city's own thermometer than either (1.1 degrees off, against 1.8 and 2.5).
  if (apart && best.km > 10) {
    const mid = round((c + model!) / 2);
    return { ...base, status: 'estimate', temperature_c: mid, temperature_f: f(mid), measured: false, observed_at: new Date(best.s.obsTime * 1000).toISOString(), age_minutes: age, station: `${best.s.icaoId} ${clean(best.s.name)}`, station_distance_km: round(best.km), station_c: c, model_c: model, difference_c: gap, source,
      answer: `It is about ${mid}°C (${f(mid)}°F) in ${p.name}. This is an estimate between two sources that differ: ${clean(best.s.name)}, ${round(best.km)} km from the centre, measured ${c}°C ${age} minutes ago, and the weather model of ${MET} says ${model}°C for the centre now, ${round(Math.abs(model! - c))}°C ${model! < c ? 'lower' : 'higher'} than the thermometer.${which(p)}` };
  }
  return {
    ...base, status: apart ? 'sources_differ' : 'measured', temperature_c: c, temperature_f: f(c), measured: true, observed_at: new Date(best.s.obsTime * 1000).toISOString(), age_minutes: age, station: `${best.s.icaoId} ${clean(best.s.name)}`, station_distance_km: round(best.km), model_c: model, difference_c: gap, source: model === null ? source.split(', and')[0] : source,
    answer: `It is ${c}°C (${f(c)}°F) in ${p.name}, measured ${age} minutes ago at ${clean(best.s.name)}, ${round(best.km)} km from the centre.${model === null ? '' : apart ? ` The weather model of ${MET} says ${model}°C for the centre now, which is ${gap}°C away, so the city itself can differ from the airport.` : ` The weather model of ${MET} says ${model}°C for the centre now, a difference of ${gap}°C${gap! <= 1.5 ? ', so the two agree' : ''}.`}${which(p)}`,
  };
}
