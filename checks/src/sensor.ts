import { InputError, UpstreamError, clean, type Answer } from './errors.ts';
import { grab, grabJson, list, round } from './get.ts';
import { ago } from './price.ts';

/*
 * Is a sensor live, is its value in range, and is the message real? A gauge that stopped can still answer with its last value, so the
 * time of the reading decides and not the reply. Public gauges are read; for a private device only the given numbers are checked.
 */
type Reading = { value: number; unit: string; at: number; what: string; place: string; quality: string | null; every: number };
type Usgs = { value?: { timeSeries?: { sourceInfo: { siteName: string; siteCode?: { value: string }[] }; variable: { variableCode: { value: string }[]; variableName: string; unit: { unitCode: string }; noDataValue: number }; values: { value: { value: string; dateTime: string; qualifiers: string[] }[] }[] }[] } };
/** Words for a quantity, the code at USGS, the product at NOAA tide stations and the column at NOAA buoys. */
const WHAT: { re: RegExp; usgs?: string; tide?: string; buoy?: string }[] = [
  // The short codes of the buoy files and of the river service.
  ...['WDIR', 'WSPD', 'GST', 'WVHT', 'DPD', 'PRES', 'ATMP', 'WTMP'].map((c) => ({ re: new RegExp(`\\b${c}\\b`), buoy: c })), ...['00060', '00065', '00010', '00095', '00300', '00400', '63680', '00045', '99133'].map((c) => ({ re: new RegExp(`(?<!\\d)${c}(?!\\d)`), usgs: c })),
  { re: /\b(?:discharge|stream ?flow|flow)\b/i, usgs: '00060' }, { re: /\b(?:gage|gauge|stage|water level|river level|height of the (?:water|river)|tide|sea level)\b/i, usgs: '00065', tide: 'water_level', buoy: 'TIDE' },
  { re: /\b(?:water|sea|ocean|river|surface)[ -]*(?:surface )?temp\w*/i, usgs: '00010', tide: 'water_temperature', buoy: 'WTMP' }, { re: /\bair temp\w*/i, tide: 'air_temperature', buoy: 'ATMP' },
  { re: /\bwave (?:period)\b/i, buoy: 'DPD' }, { re: /\b(?:waves?|swell)\b/i, buoy: 'WVHT' }, { re: /\bgusts?\b/i, buoy: 'GST' }, { re: /\bwind (?:direction|bearing)\b/i, buoy: 'WDIR' }, { re: /\bwind\b/i, buoy: 'WSPD', tide: 'wind' }, { re: /\b(?:pressure|barometer)\b/i, buoy: 'PRES', tide: 'air_pressure' },
  { re: /\bconductance|conductivity|salinity\b/i, usgs: '00095', tide: 'conductivity' }, { re: /\b(?:dissolved )?oxygen\b/i, usgs: '00300' }, { re: /\bph\b/i, usgs: '00400' }, { re: /\bturbidity\b/i, usgs: '63680' }, { re: /\bnitrate\b/i, usgs: '99133' }, { re: /\b(?:rain|precipitation)\b/i, usgs: '00045' },
  { re: /\btemp(?:erature)?\b/i, usgs: '00010', tide: 'water_temperature', buoy: 'WTMP' },
];
const BUOY: Record<string, [string, string]> = { WDIR: ['wind direction', '°'], WSPD: ['wind speed', 'm/s'], GST: ['gusts', 'm/s'], WVHT: ['wave height', 'm'], DPD: ['dominant wave period (DPD)', 's'], PRES: ['air pressure', 'hPa'], ATMP: ['air temperature', '°C'], WTMP: ['water temperature', '°C'], TIDE: ['water level', 'ft'] };
const TIDE: Record<string, [string, string]> = { water_level: ['water level above mean lower low water', 'm'], water_temperature: ['water temperature', '°C'], air_temperature: ['air temperature', '°C'], wind: ['wind speed', 'm/s'], air_pressure: ['air pressure', 'hPa'], conductivity: ['conductivity', 'mS/cm'] };

async function usgs(id: string, what: (typeof WHAT)[number] | undefined): Promise<Reading[]> {
  if (what && !what.usgs) return [];
  const r = await grabJson<Usgs>(`https://waterservices.usgs.gov/nwis/iv/?format=json&siteStatus=all&sites=${id}${what?.usgs ? `&parameterCd=${what.usgs}` : ''}`, {}, 12);
  return (r?.value?.timeSeries ?? []).flatMap((t) => { const v = t.values.flatMap((x) => x.value).sort((a, b) => Date.parse(b.dateTime) - Date.parse(a.dateTime))[0]; if (!v || Number(v.value) === t.variable.noDataValue) return []; return [{ value: Number(v.value), unit: t.variable.unit.unitCode.replace('deg C', '°C'), at: Date.parse(v.dateTime), what: clean(t.variable.variableName.replace(/&#(\d+);/g, (_, n: string) => String.fromCharCode(Number(n))).replace(/, (?:°C|ft|ft³\/s|mg\/L|unfiltered|water|field|standard units|in situ|monochrome).*$/i, ''), 80), place: clean(t.sourceInfo.siteName, 80), quality: v.qualifiers.includes('A') ? 'approved by USGS' : v.qualifiers.includes('P') ? 'provisional: USGS has not checked it yet' : null, every: 80 }]; });
}
async function tide(id: string, what: (typeof WHAT)[number] | undefined): Promise<Reading[]> {
  const product = what ? what.tide : 'water_level'; if (!product) return [];
  const r = await grabJson<{ metadata?: { name: string }; data?: { t: string; v?: string; s?: string; q?: string }[] }>(`https://api.tidesandcurrents.noaa.gov/api/prod/datagetter?date=latest&station=${id}&product=${product}&datum=MLLW&time_zone=gmt&units=metric&format=json`, {}, 12), d = r?.data?.[0], raw = product === 'wind' ? d?.s : d?.v;
  return d && raw && Number.isFinite(Number(raw)) ? [{ value: Number(raw), unit: TIDE[product]![1], at: Date.parse(`${d.t.replace(' ', 'T')}Z`), what: TIDE[product]![0], place: clean(r!.metadata?.name ?? id, 80), quality: d.q === 'v' ? 'checked by NOAA' : d.q === 'p' ? 'preliminary: NOAA has not checked it yet' : null, every: 6 }] : [];
}
/** A buoy sends waves only once an hour, so each column has its own last time. "MM" is a missing value. */
export function buoyRows(text: string, column: string): { value: number; at: number } | null {
  const l = text.split('\n'), head = l[0]!.replace('#', '').split(/\s+/), k = head.indexOf(column); if (k < 0) return null;
  for (const row of l.slice(2)) { const c = row.trim().split(/\s+/); if (c.length > k && c[k] !== 'MM') return { value: Number(c[k]), at: Date.UTC(Number(c[0]), Number(c[1]) - 1, Number(c[2]), Number(c[3]), Number(c[4])) }; }
  return null;
}
async function buoy(id: string, what: (typeof WHAT)[number] | undefined): Promise<Reading[]> {
  const res = await grab(`https://www.ndbc.noaa.gov/data/realtime2/${id.toUpperCase()}.txt`, {}, 12); if (!res) return [];
  const text = await res.text(); return (what ? (what.buoy ? [what.buoy] : []) : ['WVHT', 'WTMP', 'WSPD', 'PRES']).flatMap((c) => { const r = buoyRows(text, c); return r ? [{ ...r, unit: BUOY[c]![1], what: BUOY[c]![0], place: `buoy ${id.toUpperCase()}`, quality: null, every: 60 }] : []; });
}

const N = '(-?\\d+(?:\\.\\d+)?)', UNIT: Record<string, number> = { s: 1, m: 60, h: 3600, d: 86_400, w: 604_800 };
const secs = (n: string, u: string) => Number(n) * UNIT[u[0]!.toLowerCase()]!, T = '(\\d+(?:\\.\\d+)?)\\s*(s(?:ec(?:ond)?s?)?|m(?:in(?:ute)?s?)?|h(?:(?:ou)?rs?)?|d(?:ays?)?|w(?:eeks?)?)\\b';
/** The numbers that a question brings: the reading, its limits, its age and how often the device should report. */
export function given(text: string): { value: number | null; low: number | null; high: number | null; age: number | null; every: number | null } {
  const t = text.replace(/[−–]/g, '-').replace(/(\d),(?=\d{3}(?!\d))/g, '$1'), get = (re: string) => new RegExp(re, 'i').exec(t);
  const r = get(`\\b(?:range|limits?|bounds?|band|between|spec(?:ification)?|calibrat\\w+)\\b[^\\d-]{0,30}${N}\\s*[°%a-z/]{0,6}\\s*(?:-|to|and|\\.\\.)\\s*${N}`), pm = get(`${N}\\s*[°%a-z/]{0,6}\\s*(?:±|\\+/-|\\+-)\\s*(\\d+(?:\\.\\d+)?)`);
  const rest = r ? t.replace(r[0], ' ') : pm ? t.replace(pm[0], ' ') : t;
  const v = new RegExp(`\\b(?:readings?|value|reads?|reported|reports|measured|measures|shows?|sent|temperature|humidity|pressure|level|voltage|ph)\\b(?:\\s+(?:is|was|of|at|are|a|value|now|currently))*\\s*[:=]?\\s*${N}(?![\\d.]*\\d|\\s*(?:s|sec|min|h|hours?|days?|minutes?|seconds?|m\\s+(?:ago|old))\\b|[-:]\\d)`, 'i').exec(rest);
  const a = new RegExp(`${T}\\s+(?:ago|old)\\b`, 'i').exec(t) ?? new RegExp(`\\b(?:silent|quiet|offline|no (?:data|message|report)s?)\\b[^\\d]{0,20}${T}`, 'i').exec(t), e = new RegExp(`\\b(?:every|each|interval(?: of)?|period(?: of)?)\\s*[:=]?\\s*${T}`, 'i').exec(t);
  const low = r ? Number(r[1]) : pm ? Number(pm[1]) - Number(pm[2]) : null, high = r ? Number(r[2]) : pm ? Number(pm[1]) + Number(pm[2]) : null;
  return { value: v ? Number(v[1]) : null, low: low !== null && high !== null ? Math.min(low, high) : null, high: low !== null && high !== null ? Math.max(low, high) : null, age: a ? secs(a[1]!, a[2]!) : null, every: e ? secs(e[1]!, e[2]!) : null };
}
/** HMAC-SHA256 of a payload. Null when the text does not hold all three parts. */
export async function hmac(text: string): Promise<boolean | null> {
  const mac = /(?<![0-9a-f])[0-9a-f]{64}(?![0-9a-f])/i.exec(text)?.[0], key = /\b(?:key|secret)\s*[:=]\s*["']?([^\s"',;]+)/i.exec(text)?.[1], load = /\b(?:payload|message|body)\s*[:=]?\s*(\{[^}]*\}|"[^"]*"|'[^']*')/i.exec(text)?.[1];
  if (!mac || !key || !load) return null; const e = new TextEncoder(), k = await crypto.subtle.importKey('raw', e.encode(key), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const hex = [...new Uint8Array(await crypto.subtle.sign('HMAC', k, e.encode(load.startsWith('{') ? load : load.slice(1, -1))))].map((b) => b.toString(16).padStart(2, '0')).join(''); return hex === mac.toLowerCase();
}

/** "the Potomac River at Little Falls": the words of the name of a gauge. */
export const riverIn = (t: string): string[] | null => { const m = /\b((?:\p{Lu}[\p{L}'’-]+\s+){1,3}(?:River|Creek|Brook|Bayou|Fork|Canal|Slough|Run))\b(?:\s+(?:at|near|below|above|in|by)\s+((?:\p{Lu}[\p{L}.'’-]+[ ,]*){1,4}))?/u.exec(t.replace(/^\s*(?:What|Is|Are|How|Does|Can)\b/, ' ')); return m ? [m[1]!.trim(), (m[2] ?? '').replace(/[.,\s]+$/, '')].filter(Boolean) : null; };
type Site = { monitoring_location_number: string; monitoring_location_name: string };
/** Finds the gauge by its name in the list of the USGS. */
async function site(words: string[]): Promise<{ id: string; note: string } | null> {
  if (words.length < 2) return null; // a whole river has many gauges
  const p = new URLSearchParams({ f: 'json', limit: '30', q: words.join(' ').replace(/,/g, ' '), site_type_code: 'ST', skipGeometry: 'true', properties: 'monitoring_location_number,monitoring_location_name' });
  const r = await grabJson<{ features?: { properties: Site }[] }>(`https://api.waterdata.usgs.gov/ogcapi/v0/collections/monitoring-locations/items?${p}`, {}, 12), all = (r?.features ?? []).map((x) => x.properties).filter((x) => /^\d{8}$/.test(x.monitoring_location_number) && words.join(' ').toLowerCase().match(/[a-z]{4,}/g)!.filter((w) => !/^(?:river|creek|brook|near|fork|canal)$/.test(w)).every((w) => x.monitoring_location_name.toLowerCase().includes(w))).slice(0, 12); if (!all.length) return null;
  if (all.length === 1) return { id: all[0]!.monitoring_location_number, note: '' };
  // Most names in the list are old. The one that sends values now is the one that is asked for.
  const now_ = await grabJson<Usgs>(`https://waterservices.usgs.gov/nwis/iv/?format=json&siteStatus=active&sites=${all.map((x) => x.monitoring_location_number).join(',')}`, {}, 12), live = [...new Set((now_?.value?.timeSeries ?? []).map((t) => t.sourceInfo.siteCode?.[0]?.value).filter((x): x is string => !!x))];
  return live.length ? { id: live[0]!, note: live.length > 1 ? ` ${live.length} gauges have such a name and send values: USGS ${live.slice(0, 5).join(', ')}. This is the first one.` : '' } : null;
}
/** The same value in the metric unit that the question names. */
export const metricOf = (v: number, unit: string, asked: string): string => (/^ft\W*3\/s$|^ft³\/s$|^cfs$/i.test(unit) && /cubic met(?:er|re)s?|\bm(?:\^?3|³)\s*\/\s*s|\bcumecs?\b/i.test(asked) ? ` (${round(v * 0.028316846592, 2)} m³/s)` : /^ft$/i.test(unit) && /\bmet(?:er|re)s?\b|\bin m\b/i.test(asked) ? ` (${round(v * 0.3048, 3)} m)` : /^°?C$|deg C/i.test(unit) && /fahrenheit|°F/i.test(asked) ? ` (${round(v * 1.8 + 32, 1)} °F)` : '');
export async function sensor(q: { sensor: string; metric: string; question?: string }, now = Date.now()): Promise<Answer> {
  const name = clean(q.sensor, 1500), metric = clean(q.metric, 1500); if (!name && !metric) throw new InputError('Give "sensor": the number of a public station (USGS, NOAA) or what you know about your device.');
  const text = name === metric ? name : `${name}. ${metric}`, what = [metric, q.question ?? '', name].map((t) => WHAT.find((x) => x.re.test(t.replace(/\b(?:USGS |stream |river )?gau?ge(?=\s*(?:#|no\.?|number|station)?\s*\d)/gi, ' ')))).find(Boolean), as_of = new Date(now).toISOString(), g = given(text), none = { sensor: clean(name || metric, 120), metric: clean(metric, 80) || null, value: null, unit: null, observed_at: null };
  let u = /\bUSGS\b[^\d]{0,30}(\d{8,15})(?!\d)/i.exec(text)?.[1] ?? /(?<![\d.])(0\d{7}|1[0-6]\d{6})(?!\d|\.\d)/.exec(text)?.[1], b = /\b(?:buoy|NDBC|station)\b[^\d]{0,20}(\d{5}|[a-z]{4}\d)(?!\d|\.\d)/i.exec(text)?.[1] ?? /(?<![\d.])([1-6]\d{4}|[a-z]{4}\d)\s+(?:NDBC\s+)?(?:buoy|NDBC)\b/i.exec(text)?.[1] ?? /^\s*([1-6]\d{4})\s*$/.exec(name)?.[1], c = /(?<![\d.])([89]\d{6})(?!\d|\.\d)/.exec(text)?.[1] ?? /\b(?:tide|tidal|water[- ]level|CO-OPS|NOAA)\b[^\d]{0,30}(1\d{6}|2\d{6})(?!\d|\.\d)/i.exec(text)?.[1];
  let named = '';
  if (!u && !b && !c) { const place = riverIn(text), found = place ? await site(place).catch(() => null) : null; if (found) { u = found.id; named = found.note; } }
  if (u || b || c) {
    const from = u ? 'U.S. Geological Survey, public domain' : c ? 'NOAA Tides and Currents, public domain' : 'NOAA National Data Buoy Center, public domain', id = u ? `USGS ${u}` : c ? `NOAA ${c}` : `NDBC ${b!.toUpperCase()}`;
    let all: Reading[]; try { all = u ? await usgs(u, what) : c ? await tide(c, what) : await buoy(b!, what); } catch (e) { if (e instanceof UpstreamError && /HTTP 400/.test(e.message)) all = []; else throw e; }
    if (!all.length) return { ...none, sensor: id, status: 'no_reading', live: false, source: from, as_of, answer: `${id} gives no ${what ? 'such reading' : 'reading'} now.${what && /^NDBC/.test(id) ? ` Its file of the last 45 days at ${from} has no value in that column, or the station is not there: look at the page for the sensors that do send.` : ''} Either no station has this number, or it has no sensor for it, or the sensor sends nothing. A reachable station page does not prove a working sensor.` };
    all.sort((x, y) => y.at - x.at); const r = all[0]!, age = Math.max(0, Math.floor((now - r.at) / 1000)), old = age > r.every * 60 * 3, inside = g.low === null ? null : r.value >= g.low && r.value <= g.high!, value = round(r.value, 3);
    const more = all.slice(1, 5).map((x) => `${x.what} ${round(x.value, 3)} ${x.unit} (${ago(Math.max(0, Math.floor((now - x.at) / 1000)))} ago)`);
    return { sensor: id, metric: r.what, value, unit: r.unit, observed_at: new Date(r.at).toISOString(), status: old ? 'stopped' : 'live', live: !old, age_seconds: age, in_range: inside, quality: r.quality, place: r.place, other_readings: more, source: from, as_of,
      answer: `${old ? `No, ${id} (${r.place}) is not live for this quantity. It still answers with ${value} ${r.unit}, but that reading is ${ago(age)} old, from ${new Date(r.at).toISOString().slice(0, 16).replace('T', ' ')} UTC.` : `${id} (${r.place}) is live: ${r.what} is ${value} ${r.unit}${metricOf(r.value, r.unit, `${metric} ${q.question ?? ''}`)}, measured ${ago(age)} ago, at ${new Date(r.at).toISOString().slice(0, 16).replace('T', ' ')} UTC.`}${inside === null ? '' : ` It is ${inside ? 'inside' : 'outside'} your range of ${g.low} to ${g.high}.`}${r.quality ? ` Quality: ${r.quality}.` : ''}${more.length ? ` Other readings: ${list(more)}.` : ''} The station publishes no signature, so we cannot prove that nobody changed the message.` };
  }
  if (/\b(?:USGS|earthquakes?)\b/i.test(text) && /\b(?:seism\w*|earthquakes?|quakes?)\b/i.test(text) && g.value === null) {
    const f = await grabJson<{ metadata?: { generated: number }; features?: { properties: { mag: number | null; place: string | null; time: number; url: string; status: string } }[] }>('https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/all_day.geojson', {}, 12), l = (f?.features ?? []).sort((x, y) => y.properties.time - x.properties.time), e = l[0]?.properties, made = f?.metadata?.generated;
    if (e && made) { const age = Math.max(0, Math.floor((now - e.time) / 1000)), live = now - made < 900_000 && age < 10_800, iso = (n: number) => new Date(n).toISOString(); return { sensor: 'USGS earthquake network', metric: 'magnitude', value: e.mag === null ? null : round(e.mag, 2), unit: 'magnitude', observed_at: iso(e.time), status: live ? 'live' : 'stopped', live, age_seconds: age, quality: e.status === 'reviewed' ? 'checked by a person' : 'automatic, not checked by a person yet', place: clean(e.place ?? '', 80), source: 'U.S. Geological Survey, public domain', sources: [e.url], as_of,
      answer: `${live ? 'The earthquake feed of the USGS is live' : `The earthquake feed of the USGS answers, but ${now - made < 900_000 ? 'its newest event is old' : 'nobody has updated it for more than 15 minutes'}`}: it was made at ${iso(made).slice(0, 16).replace('T', ' ')} UTC and holds ${l.length} events of the last day. The newest one is ${e.mag === null ? 'without a magnitude yet' : `magnitude ${round(e.mag, 2)}`}, ${clean(e.place ?? 'place not given', 80)}, at ${iso(e.time).slice(0, 16).replace('T', ' ')} UTC, ${ago(age)} ago (${e.status === 'reviewed' ? 'checked by a person' : 'automatic, not checked by a person yet'}). ${e.url} . This shows that the network as a whole reports. For one station, give its code. The feed has no signature, so we cannot prove that nobody changed it.` }; }
  }
  const real = await hmac(text), say: string[] = [], open: string[] = []; let bad = false;
  if (real !== null) { say.push(real ? 'the HMAC-SHA256 fits the payload and the key, so the message was not changed after it was signed' : 'the HMAC-SHA256 does NOT fit the payload and the key, so do not trust this message'); bad ||= !real; } else open.push('the payload, its HMAC-SHA256 and a test key (never send a real key to a public service)');
  if (g.value !== null && g.low !== null) { const ok = g.value >= g.low && g.value <= g.high!; say.push(`the reading ${g.value} is ${ok ? 'inside' : 'OUTSIDE'} the range of ${g.low} to ${g.high}`); bad ||= !ok; } else open.push(g.value === null ? 'the last reading and its allowed range' : 'the allowed range');
  if (g.age !== null) { const lim = g.every ? g.every * 3 : null, ok = lim === null ? null : g.age <= lim; say.push(lim === null ? `the last message is ${ago(g.age)} old, and without the normal interval nobody can say if that is late` : `the last message is ${ago(g.age)} old and one is due every ${ago(g.every!)}, so the device ${ok ? 'reports as it should' : 'is LATE by more than two messages'}`); bad ||= ok === false; } else open.push('the time of the last message and how often the device should report');
  return { ...none, value: g.value, status: say.length ? bad ? 'problem_found' : 'numbers_fit' : 'not_reachable', live: null, in_range: g.value !== null && g.low !== null ? g.value >= g.low && g.value <= g.high! : null, signature_valid: real, source: say.length ? 'The numbers in your question, checked by calculation' : 'none', as_of,
    answer: `${say.length ? `From your numbers: ${list(say)}. ` : ''}We cannot say that this device is live: it is private, and no public feed or broker of it is open to us. ${say.length ? '' : 'Nobody outside its network can confirm its readings, its calibration or its signature, so a "yes" without this data would be a guess. '}${open.length ? `To check more, send ${list(open)}. ` : ''}A reading in range is not yet a good one: a stuck sensor also stays in range, so look if the last values change at all.` };
}
