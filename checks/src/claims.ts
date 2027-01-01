import { clean } from './errors.ts';
import { list, round } from './get.ts';

/**
 * The question often holds the thing to check: "the forecast said 20°C, did it come true?" or "will it stay below 30 km/h of wind?".
 * These read such numbers from the text and compare them. What the text does not say plainly is left out.
 */
export const DEG = String.raw`(-?\d{1,3}(?:\.\d+)?)(?![\d.]*\s*(?:%|percent|mm\b|cm\b|inch|in\b|km|mph|m\/s|knots|kt|hours?|days?|am\b|pm\b|:|\/|st\b|nd\b|rd\b|th\b))\s*(?:°|º|deg(?:rees?)?)?\s*(C|F|celsius|fahrenheit)?\b`;
const c = (n: number, unit: string | undefined, fahrenheit: boolean) => (/^f/i.test(unit ?? '') || (!unit && fahrenheit) ? round((n - 32) / 1.8, 2) : n);
/** A number without a unit is in °F only for the United States, or when the text speaks of °F. */
export const isF = (t: string, country: string) => /°\s*F\b|fahrenheit|\d\s*F\b/i.test(t) || (country === 'US' && !/°\s*C\b|celsius|\d\s*C\b/i.test(t));
const num = (m: RegExpExecArray | null) => (m ? Number(m[1]) : null);

export type Seen = { max: number; min: number; mm: number | null; estimate: boolean; wet: boolean; snow: boolean; storm: boolean; fog: boolean };
type Point = { what: string; ok: boolean | null; say: string };
/** Compares the forecast in the question with the record. `null` when the question holds no forecast. */
export function judge(question: string, s: Seen, country: string): { verdict: 'came_true' | 'partly' | 'missed' | 'cannot_say'; say: string } | null {
  let t = clean(question, 800).replace(/[−–](?=\d)/g, '-').replace(/(?<!\bor )\b(?:minus|negative)\s+(?=\d)/gi, '-');
  if (!/\b(?:forecast\w*|predict\w*|call(?:ed|s)? for|said|expect\w*|outlook|promised|warned|projected|verif\w*|came true|come true|accurate|correct|right|wrong)\b/i.test(t)) return null;
  const f = isF(t, country), margin = /(?:within|margin of|tolerance of|give or take|plus or minus|±|\+\/-)\s*(\d+(?:\.\d+)?)\s*(?:°|degrees?)?\s*(C|F|celsius|fahrenheit|mm|%)?/i.exec(t);
  if (margin) t = t.replace(margin[0], ' ');
  const own = margin && !/mm|%/i.test(margin[2] ?? '') ? round(Number(margin[1]) / (/^f/i.test(margin[2] ?? '') || (!margin[2] && f) ? 1.8 : 1), 2) : null, near = own ?? 2;
  const wetOwn = margin && /mm/i.test(margin[2] ?? '') ? Number(margin[1]) : null, wetPart = margin && margin[2] === '%' ? Number(margin[1]) / 100 : 0.25;
  const out: Point[] = [];
  // The dates in the text are no temperatures.
  const u = t.replace(/\b20\d\d-\d\d-\d\d\b|\b\d{1,2}\/\d{1,2}\/\d{2,4}\b|\b(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+\d{1,2}(?:st|nd|rd|th)?\b(?:,?\s*20\d\d)?|\b\d{1,2}(?:st|nd|rd|th)?\s+(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\b\.?(?:,?\s*20\d\d)?|\b20\d\d\b/gi, ' ');
  const temp = (what: 'high' | 'low', told: number, real: number) => { const said = round(told), d = round(told - real), F = (c: number) => f ? ` (${round(c * 1.8 + 32)}°F)` : ''; out.push({ what, ok: Math.abs(d) <= near + 1e-9, say: `the forecast ${what} was ${said}°C${F(told)} and the recorded ${what} was ${real}°C${F(real)}, ${d === 0 ? 'exactly the same' : `so the forecast was ${Math.abs(d)}°C${f ? ` (${round(Math.abs(told - real) * 1.8)}°F)` : ''} too ${d > 0 ? 'high' : 'low'}`}` }); };
  const range = new RegExp(String.raw`\bbetween\s+(-?\d{1,3}(?:\.\d+)?)\s*(?:°\s*)?(?:C|F)?\s+and\s+${DEG}`, 'i').exec(u);
  const highs = new RegExp(String.raw`\b(?:highs?|max(?:imum)?s?|peak\w*|top(?:ped|ping)?|daytime)\b[^.;\d-]{0,28}?${DEG}`, 'i').exec(u) ?? new RegExp(String.raw`${DEG}\s*(?:daytime\s+)?(?:high|max(?:imum)?)\b`, 'i').exec(u);
  const lows = new RegExp(String.raw`\b(?:lows?|min(?:imum)?s?|overnight)\b[^.;\d-]{0,28}?${DEG}`, 'i').exec(u) ?? new RegExp(String.raw`${DEG}\s*(?:overnight\s+)?(?:low|min(?:imum)?)\b`, 'i').exec(u);
  if (range && /°|degree|celsius|fahrenheit|\d\s*[CF]\b/i.test(range[0])) { const x = c(Number(range[1]), range[3], f), y = c(Number(range[2]), range[3], f); temp('high', Math.max(x, y), s.max); temp('low', Math.min(x, y), s.min); }
  else {
    if (highs) temp('high', c(Number(highs[1]), highs[2], f), s.max);
    if (lows) temp('low', c(Number(lows[1]), lows[2], f), s.min);
    if (!highs && !lows) { const one = /(-?\d{1,3}(?:\.\d+)?)\s*(?:(?:°|º|degrees?)\s*(C|F|celsius|fahrenheit)?|(C|F|celsius|fahrenheit))(?![a-z])/i.exec(u); if (one) temp('high', c(Number(one[1]), one[2] ?? one[3], f), s.max); }
  }
  const amount = /(\d+(?:\.\d+)?)\s*(mm|millimet\w+|cm|centimet\w+|inch(?:es)?|in(?=\s+of\b)|")(?![a-z])/i.exec(u), deep = amount && /snow/i.test(u.slice(Math.max(0, amount.index - 25), amount.index + amount[0].length + 25));
  const fell = s.mm === null ? null : `${s.estimate ? 'about ' : ''}${s.mm} mm${s.estimate ? ' (a model estimate)' : ''}`;
  if (amount && !deep) {
    const said = round(Number(amount[1]) * (/^c/i.test(amount[2]!) ? 10 : /^(?:in|")/i.test(amount[2]!) ? 25.4 : 1));
    if (s.mm === null) out.push({ what: 'rain', ok: null, say: `the forecast rain was ${said} mm, and no recorded amount exists to compare it with` });
    else { const d = round(said - s.mm), room = wetOwn ?? Math.max(1, wetPart * said); out.push({ what: 'rain', ok: Math.abs(d) <= room + 1e-9, say: `the forecast rain was ${said} mm and the recorded amount was ${fell}, ${d === 0 ? 'exactly the same' : `so the forecast was ${Math.abs(d)} mm too ${d > 0 ? 'high' : 'low'}`}` }); }
  }
  const chance = num(/(\d{1,3})\s*(?:%|percent)\s*(?:(?:chance|probability|likelihood|risk)\b|(?:of\s+)?(?:rain|precip\w*|showers?|thunder\w*|snow))/i.exec(u) ?? /\b(?:chance|probability|likelihood)\b[^.;%\d]{0,40}?(\d{1,3})\s*(?:%|percent)/i.exec(u)), rained = s.wet || (s.mm ?? 0) >= (s.estimate ? 1 : 0.2);
  // The airport saw nothing, and the model has a little. Nobody can say then.
  const unsure = !rained && s.estimate && (s.mm ?? 0) >= 0.2, little = `no rain or snow was reported at the airport, but a model estimate has ${s.mm} mm`;
  if (chance !== null && chance <= 100) out.push({ what: 'chance', ok: unsure ? null : chance >= 60 ? rained : chance <= 40 ? !rained : null, say: `the forecast gave a ${chance}% chance of rain, and ${unsure ? little : `it ${rained ? 'did rain' : 'did not rain'}`}${chance > 0 && chance < 100 ? ' (one day cannot prove a chance right or wrong)' : ''}` });
  const none = /\b(?:no|without(?: any)?|not(?: any)?)\s+(?:snow|fog|thunder)\w*/i.exec(u)?.[0], no = /\b(?:no (?:rain|precipitation|showers)|dry|rain-?free|without (?:any )?rain)\b/i.test(u);
  if (!amount && chance === null) {
    if (none) { const it = /snow/i.test(none) ? s.snow : /fog/i.test(none) ? s.fog : s.storm, name = /snow/i.test(none) ? 'snow' : /fog/i.test(none) ? 'fog' : 'thunder'; out.push({ what: 'none', ok: !it, say: `the forecast had no ${name}, and ${name} was ${it ? '' : 'not '}reported` }); }
    else if (unsure && (no || /\b(?:rain|shower|wet|snow)/i.test(u))) out.push({ what: 'unsure', ok: null, say: little });
    else if (no) out.push({ what: 'dry', ok: !rained, say: `the forecast was dry, and it ${rained ? `did rain${fell ? `: ${fell}` : ''}` : 'stayed dry'}` });
    else if (/\b(?:sunny|sunshine|clear(?: sk(?:y|ies))?)\b/i.test(u)) out.push({ what: 'sun', ok: rained ? false : null, say: `the forecast was sunny or clear, and ${rained ? 'it did rain' : 'no rain was reported, but this record does not show the sun'}` });
    else if (/\b(?:thunder\w*)\b/i.test(u)) out.push({ what: 'storm', ok: s.storm, say: `the forecast had thunderstorms, and ${s.storm ? 'they were reported' : 'none was reported'}` });
    else if (/\bsnow\w*\b/i.test(u)) out.push({ what: 'snow', ok: s.snow, say: `the forecast had snow, and ${s.snow ? 'snow was reported' : 'no snow was reported'}` });
    else if (/\b(?:rain(?:y|fall)?|showers?|wet)\b/i.test(u)) out.push({ what: 'rain', ok: rained, say: `the forecast had rain, and it ${rained ? `did rain${fell ? `: ${fell}` : ''}` : 'did not rain'}` });
    else if (/\bfog\w*\b/i.test(u)) out.push({ what: 'fog', ok: s.fog, say: `the forecast had fog, and ${s.fog ? 'fog was reported' : 'no fog was reported'}` });
  }
  if (!out.length) return null;
  // "Did it actually reach 19°C?" asks about the mark itself, and not if the forecast was close enough.
  const mark = /\b(?:reach(?:ed)?|hit|touch(?:ed)?|climb(?:ed)? to|ris(?:e|en) to|rose to|get to|got to|make it to)\b/i.test(t) && highs && !range && out.length === 1 && !margin && out[0]!.what === 'high' ? c(Number(highs[1]), highs[2], f) : null;
  const other = mark === null ? null : new RegExp(String.raw`\b(?:reach(?:ed)?|hit|touch(?:ed)?|to)\s+(?:the\s+|a\s+)?${DEG}`, 'i').exec(u); if (mark !== null && !(other && Math.abs(c(Number(other[1]), other[2], f) - mark) > 1e-6)) { const ok = s.max >= mark - 1e-9, F = (x: number) => `${x}°C${f ? ` (${round(x * 1.8 + 32)}°F)` : ''}`, d = round(Math.abs(s.max - mark)); return { verdict: ok ? 'came_true' : 'missed', say: `${ok ? 'Yes, it reached' : 'No, it did not reach'} ${F(round(mark))}: the recorded high was ${F(s.max)}, ${d ? `${d}°C ${s.max > mark ? 'above' : 'below'} that mark` : 'exactly that mark'}.` }; }
  // "The diary gives a minimum of 12°C. Did it fall below that figure?" asks about the mark, too.
  if (lows && !highs && !range && out.length === 1 && !margin && out[0]!.what === 'low' && /\b(?:fall|fell|falls|drop(?:ped)?|go|went|dip(?:ped)?|sink|sank|get|got)\s+(?:below|under)\b/i.test(t)) { const told = c(Number(lows[1]), lows[2], f), ok = s.min < told - 1e-9, F = (x: number) => `${round(x)}°C${f ? ` (${round(x * 1.8 + 32)}°F)` : ''}`, d = round(Math.abs(s.min - told)); return { verdict: ok ? 'came_true' : 'missed', say: `${ok ? 'Yes, it fell below' : 'No, it did not fall below'} ${F(told)}: the recorded low was ${F(s.min)}, ${d ? `${d}°C ${ok ? 'below' : 'above'} that mark` : 'exactly that mark'}.` }; }
  const yes = out.filter((x) => x.ok).length, bad = out.filter((x) => x.ok === false).length, verdict = yes && bad ? 'partly' : bad ? 'missed' : yes ? 'came_true' : 'cannot_say';
  const rule = [out.some((x) => /^(?:high|low)$/.test(x.what)) && `${near}°C for a temperature`, out.some((x) => x.what === 'rain' && /amount was/.test(x.say)) && (wetOwn !== null ? `${wetOwn} mm for rain` : `${Math.round(wetPart * 100)}% or 1 mm for rain`)].filter(Boolean) as string[];
  return { verdict, say: `${{ came_true: 'Yes, the forecast came true', partly: 'The forecast was only partly right', missed: 'No, the forecast did not come true', cannot_say: 'This record cannot prove the forecast right or wrong' }[verdict]}: ${out.map((x) => x.say).join('; ')}.${rule.length ? ` We count it as right within ${list(rule)}${margin ? ' (your question gave a margin)' : ''}.` : ''}` };
}

const DEGREES = new RegExp(String.raw`\b(?:at least|above|over|below|under|at most)\s+${DEG}`, 'i');
const strict = (s: string) => /^(?:above|over|exceed|hotter|warmer|higher|below|under|colder|cooler|lower)/i.test(s);
export type Ahead = { max: number; min: number; mm: number; chance: number | null; sky: string | null; wind: number; gust: number | null; windAt?: string | null };
/** The direct answers to the questions about a forecast that the text asks plainly. */
export function plan(question: string, a: Ahead, country: string): string {
  const t = clean(question, 800).replace(/[−–](?=\d)/g, '-'), f = isF(t, country), out: string[] = [], show = (x: number) => (f ? `${round(x * 1.8 + 32)}°F` : `${x}°C`);
  const wind = /\bwinds?\b[^.?]{0,40}?(\d+(?:\.\d+)?)\s*(km\/?h|kph|mph|m\/s|knots?|kts?)/i.exec(t) ?? /(\d+(?:\.\d+)?)\s*(km\/?h|kph|mph|m\/s|knots?|kts?)[^.?]{0,20}\b(?:winds?|gusts?)\b/i.exec(t);
  if (wind) { const lim = round(Number(wind[1]) * (/^mph/i.test(wind[2]!) ? 1.609 : /^m\/s/i.test(wind[2]!) ? 3.6 : /^k(?:n|t)/i.test(wind[2]!) ? 1.852 : 1)), held = /\b(?:sustained|average|mean|steady|constant)\b/i.test(t), top = held ? a.wind : Math.max(a.wind, a.gust ?? 0); const low = /\b(?:below|under|less than|lower than|slower than|at most|(?:no|not) (?:more|greater|higher|stronger|faster) than|not (?:to )?exceed(?:ing)?|(?:at|to|has|have) (?:a )?maximum(?: of)?|up to)\b/i.test(t.slice(Math.max(0, wind.index - 30), wind.index + wind[0].length)); if (held) out.push(`${a.wind > lim ? `${low ? 'No' : 'Yes'}, the sustained wind goes over` : a.wind === lim ? 'The sustained wind just reaches' : `${low ? 'Yes' : 'No'}, the sustained wind stays below`} ${wind[1]} ${wind[2]}: up to ${a.wind} km/h${/^km|^kph/i.test(wind[2]!) || !lim ? '' : ` (${round(a.wind / (lim / Number(wind[1])))} ${wind[2]})`}${a.windAt ? `, strongest at ${a.windAt}` : ''}${a.gust !== null && a.gust > a.wind ? `. Gusts are stronger, up to ${a.gust} km/h` : ''}${/\b(?:average|mean)\b/i.test(t) ? '. This is the strongest hour and not the mean of the whole time' : ''}`); else out.push(`${top > lim ? 'The wind goes over' : top === lim ? 'The wind just reaches' : 'The wind stays below'} ${wind[1]} ${wind[2]}: up to ${top} km/h${a.gust !== null ? ' in gusts' : ''}`); }
  if (/\b(?:consecutive|continuous|straight|successive)\s+hours?\b/i.test(t) && DEGREES.test(t) || /\b(?:earliest|first)\b[^.?!]{0,40}\bhours?\b/i.test(t) && new RegExp(DEG, 'i').test(t) && /°|\btemperatures?\b|\bdegrees?\b/i.test(t)) return out.length ? `${out.join('. ')}. ` : '';
  if (/\btemperature\s+(?:increase|rise|gain|decrease|drop|fall)\s+of\b/i.test(t)) return out.length ? `${out.join('. ')}. ` : '';
  const over = new RegExp(String.raw`\b(?:above|over|exceed\w*|reach\w*|hotter than|warmer than|higher than|at least|hit(?:ting)?|top)\s+${DEG}`, 'i').exec(t), under = new RegExp(String.raw`\b(?:below|under|colder than|cooler than|lower than|drop(?:s|ping)? to|fall(?:s|ing)? to|dip(?:s|ping)? to)\s+${DEG}`, 'i').exec(t);
  // "At least 8 degrees all day" is about the coldest hour, and not about the high.
  const floor = new RegExp(String.raw`\b(?:at least|above|over|no less than|not below|never below|not under)\s+${DEG}`, 'i').exec(t), hold = floor && /\b(?:all (?:day|night|the time)|whole (?:day|night)|throughout|at all times|always|stays?|staying|remain\w*|keeps?|never below|day and night|around the clock)\b/i.test(t.slice(Math.max(0, floor.index - 30), floor.index + floor[0].length + 30));
  if (hold) { const lim = c(Number(floor![1]), floor![2], f), ok = strict(floor![0]) ? a.min > lim : a.min >= lim; out.push(`${ok ? 'Yes, it stays at' : 'No, it does not stay at'} ${show(lim)} or more: the low is ${show(a.min)}`); }
  // "Reaches 0°C or lower" is about the coldest hour: a high of 3.4°C says nothing about it.
  else if (over && /^\s*,?\s*(?:or|and)\s+(?:lower|below|colder|cooler|less|under)\b/i.test(t.slice(over.index + over[0].length))) { const lim = c(Number(over[1]), over[2], f); out.push(`${a.min <= lim ? 'Yes, it gets to' : 'No, it does not get to'} ${show(lim)} or lower: the low is ${show(a.min)}`); }
  else if (over) { const lim = c(Number(over[1]), over[2], f); out.push(`${(strict(over[0]) ? a.max > lim : a.max >= lim) ? `Yes, it gets ${strict(over[0]) ? 'above' : 'to'}` : `No, it does not get ${strict(over[0]) ? 'above' : 'to'}`} ${show(lim)}: the high is ${show(a.max)}`); }
  // "Will it stay below 30?" is about the warmest hour.
  if (under && /\b(?:stays?|staying|remain\w*|keeps?)\s*$/i.test(t.slice(0, under.index))) { const lim = c(Number(under[1]), under[2], f), ok = strict(under[0]) ? a.max < lim : a.max <= lim; out.push(`${ok ? 'Yes, it stays' : 'No, it does not stay'} below ${show(lim)}: the high is ${show(a.max)}`); }
  else if (under) { const lim = c(Number(under[1]), under[2], f); out.push(`${(strict(under[0]) ? a.min < lim : a.min <= lim) ? `Yes, it falls ${strict(under[0]) ? 'below' : 'to'}` : `No, it does not fall ${strict(under[0]) ? 'below' : 'to'}`} ${show(lim)}: the low is ${show(a.min)}`); }
  else if (/\b(?:above|over|exceed\w*|warmer than)\s+(?:the\s+)?freezing\b/i.test(t)) out.push(/\b(?:stays?|staying|remain\w*|keeps?|holds?|all (?:day|night)|throughout|never)\b/i.test(t) && a.min <= 0 ? `No, it does not stay above freezing: the low is ${show(a.min)}` : a.max > 0 ? (a.min > 0 ? `Yes, it stays above freezing: the low is ${show(a.min)}` : `Yes, it gets above freezing: the high is ${show(a.max)}, but the low is ${show(a.min)}`) : `No, it does not get above freezing: the high is ${show(a.max)}`);
  else if (/\b(?:freez\w*|frost\w*)\b/i.test(t)) out.push(`${a.min <= 0 ? 'Yes, it freezes' : 'No, it does not freeze'}: the low is ${show(a.min)}`);
  const wetTop = /\b(?:less than|under|below|at most|no more than|max(?:imum)?(?: of)?)\s+(\d+(?:\.\d+)?)\s*mm\b/i.exec(t);
  if (/\bsnow\w*\b/i.test(t)) out.push(/snow/.test(a.sky ?? '') ? 'Yes, snow is in the forecast' : a.min > 3 ? 'No snow: it is too warm' : 'No snow is in this forecast');
  else if (wetTop) out.push(`${a.mm < Number(wetTop[1]) ? 'The rain stays under' : 'The rain does not stay under'} ${wetTop[1]} mm: about ${a.mm} mm${a.chance === null ? '' : `, with a chance of up to ${a.chance}%`}`);
  else if (/\b(?:rain\w*|umbrella|wet|dry|showers?|precipitation|outdoors?|picnic|hike|hiking|barbecue|bbq|garden|wedding)\b/i.test(t)) out.push(a.mm >= 0.5 || (a.chance ?? 0) >= 50 ? `Rain or snow is ${a.chance !== null && a.chance < 50 ? 'forecast, but not likely' : 'likely'}: about ${a.mm} mm${a.chance === null ? '' : `, with a chance of up to ${a.chance}%`}` : `It stays mostly dry: about ${a.mm} mm${a.chance === null ? '' : `, with a chance of up to ${a.chance}%`}`);
  return out.length ? `${out.join('. ')}. ` : '';
}
