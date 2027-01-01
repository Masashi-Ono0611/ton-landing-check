import { InputError, UpstreamError, clean, type Answer } from './errors.ts';
import { grab, grabJson, list, round } from './get.ts';
import { cached, type Open } from './price.ts';
import { locate, which, type Cities, type Place } from './place.ts';

/** The steps of the US air quality index: lowest and highest index, lowest and highest micrograms per cubic metre (EPA, in force since May 2024). */
const PM25 = [[0, 50, 0, 9], [51, 100, 9.1, 35.4], [101, 150, 35.5, 55.4], [151, 200, 55.5, 125.4], [201, 300, 125.5, 225.4], [301, 500, 225.5, 325.4]];
const PM10 = [[0, 50, 0, 54], [51, 100, 55, 154], [101, 150, 155, 254], [151, 200, 255, 354], [201, 300, 355, 424], [301, 500, 425, 604]];
const NAMES: [number, string][] = [[50, 'Good'], [100, 'Moderate'], [150, 'Unhealthy for Sensitive Groups'], [200, 'Unhealthy'], [300, 'Very Unhealthy'], [Infinity, 'Hazardous']];
export const category = (aqi: number) => NAMES.find(([top]) => aqi <= top)![1];
export function index(value: number, kind: 'PM2.5' | 'PM10'): number {
  // The rule cuts the value to one decimal, or to a whole number for PM10. It does not round.
  const v = kind === 'PM2.5' ? Math.floor(value * 10 + 1e-9) / 10 : Math.floor(value), step = (kind === 'PM2.5' ? PM25 : PM10).find(([, , , top]) => v <= top);
  if (!step) return 500;
  const [a, b, x, y] = step;
  return Math.round(a + ((v - x) / (y - x)) * (b - a));
}

export type Row = { area: string; state: string; lat: number; lon: number; kind: string; aqi: number; at: number | null; time: string; by: string };
const HOURS: Record<string, number> = { AST: -4, EST: -5, EDT: -4, CST: -6, CDT: -5, MST: -7, MDT: -6, PST: -8, PDT: -7, AKST: -9, AKDT: -8, HST: -10, ADT: -3 };
/** Reads the hourly file of AirNow. Only observed values count, not forecasts and not yesterday. */
export function rows(file: string): Row[] {
  return file.split('\n').flatMap((line) => {
    const c = line.split('|');
    if (c.length < 17 || c[5] !== 'O' || !/^\d+$/.test(c[12])) return [];
    const d = /^(\d\d)\/(\d\d)\/(\d\d)$/.exec(c[1]), h = /^(\d{1,2}):(\d\d)$/.exec(c[2]), off = HOURS[c[3]];
    const at = d && h && off !== undefined ? Date.UTC(2000 + Number(d[3]), Number(d[1]) - 1, Number(d[2]), Number(h[1]) - off, Number(h[2])) : null;
    return [{ area: c[7], state: c[8], lat: Number(c[9]), lon: Number(c[10]), kind: c[11] === 'OZONE' ? 'ozone' : c[11], aqi: Number(c[12]), at, time: `${c[2]} ${c[3]}`, by: c[16].trim() }];
  });
}
export type Station = { name: string; state: string; country: string; lat: number; lon: number; agency: string; area: string; at: number; aqi: Record<string, number>; raw: string[] };
/** Reads the hourly file of AirNow with one line for each station. */
export function stations(file: string): Station[] {
  const [head = '', ...lines] = file.split('\n'), cut = (l: string) => l.trim().replace(/^"|"$/g, '').split('","'), at = new Map(cut(head).map((k, i) => [k, i]));
  return lines.flatMap((l) => {
    const c = cut(l), v = (k: string) => (c[at.get(k) ?? -1] ?? '').trim(), d = /^(\d\d)\/(\d\d)\/(\d{4})$/.exec(v('ValidDate')), h = /^(\d\d):(\d\d)$/.exec(v('ValidTime'));
    if (c.length < 20 || !d || !h || !v('SiteName')) return [];
    const aqi = Object.fromEntries(([['ozone', 'OZONE'], ['PM10', 'PM10'], ['PM2.5', 'PM25'], ['NO2', 'NO2']] as const).flatMap(([n, k]) => (/^\d+$/.test(v(`${k}_AQI`)) ? [[n, Number(v(`${k}_AQI`))]] : [])));
    const raw = ([['PM2.5', 'PM25'], ['PM10', 'PM10'], ['ozone', 'OZONE'], ['NO2', 'NO2'], ['SO2', 'SO2'], ['CO', 'CO']] as const).flatMap(([n, k]) => (/^\d+(?:\.\d+)?$/.test(v(k)) ? [`${n} ${Number(v(k))} ${v(`${k}_Unit`).replace(/UG\/M3/i, 'µg/m³').toLowerCase()}`] : []));
    return [{ name: v('SiteName'), state: v('StateName'), country: v('CountryCode'), lat: Number(v('Latitude')), lon: Number(v('Longitude')), agency: v('DataSource'), area: v('ReportingArea_PipeDelimited').split('|')[0]!, at: Date.UTC(+d[3]!, +d[1]! - 1, +d[2]!, +h[1]!), aqi, raw }];
  });
}
const words = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
/** The stations that the text names: "East HS station (Ohio EPA-DAPC)". The agency, the state or the area may stand in brackets or after a comma. */
export function named(text: string, all: Station[]): Station[] {
  const [, own = text, more = ''] = /^([^(,]+)[(,]?([^]*)$/.exec(text) ?? [], bare = (s: string) => words(s).replace(/\b(?:air|quality|monitoring|monitor|station|site|sensor|the|at|near)\b/g, ' ').replace(/\s+/g, ' ').trim(), key = bare(own);
  if (key.length < 3) return [];
  const hit = all.filter((s) => bare(s.name) === key), rest = words(more); if (!rest) return hit;
  const fit = hit.filter((s) => { const a = words(s.agency); if (/^[a-z]{2}$/.test(rest)) return rest === s.state.toLowerCase(); return (a !== '' && (` ${a} `.includes(` ${rest} `) || ` ${rest} `.includes(` ${a} `))) || rest.split(' ').includes(s.state.toLowerCase()) || (s.area !== '' && words(s.area).includes(rest)); });
  return fit;
}
const STATION = /\b(?:station|monitor|monitoring|site|hs|school|epa|deq|dep|dnr|daq|aqmd|apcd)\b/i;
type Sensor = { timestamp: string; location: { id: number; latitude: string; longitude: string; indoor: number }; sensor: { id: number; sensor_type: { name: string } }; sensordatavalues: { value_type: string; value: string }[] };
const km = (p: Place, lat: number, lon: number) => { const r = Math.PI / 180; return 6371 * Math.hypot((lon - p.lon) * r * Math.cos(((lat + p.lat) / 2) * r), (lat - p.lat) * r); };
const quantile = (a: number[], q: number) => { const s = [...a].sort((x, y) => x - y), i = (s.length - 1) * q, l = Math.floor(i); return s[l] + (s[Math.min(l + 1, s.length - 1)] - s[l]) * (i - l); };
const MAX_KM = 60;

/** What the number means for the one who asks, by the advice that the US EPA prints beside the index. */
export function forMe(question: string, aqi: unknown): string {
  if (typeof aqi !== 'number' || !/\b(?:asthma\w*|lungs?|copd|heart|pregnan\w*|child\w*|kids?|bab(?:y|ies)|elderly|sensitive|safe|ok(?:ay)?|run|running|jog\w*|cycl\w*|exercis\w*|train(?:ing)?|outside|outdoors?|mask|windows?)\b/i.test(question)) return '';
  const weak = /\b(?:asthma\w*|lungs?|copd|heart|pregnan\w*|child\w*|kids?|bab(?:y|ies)|elderly|sensitive)\b/i.test(question);
  return aqi <= 50 ? `Yes, by the index it is fine to be active outside${weak ? ', for sensitive people too' : ''}. ` : aqi <= 100 ? `Mostly yes: it is acceptable${weak ? ', but some people who are very sensitive can have symptoms, so take it easier and keep your medicine with you' : ', and only very sensitive people should take it easier'}. ` : aqi <= 150 ? (weak ? 'Better not for long: at this level sensitive people should cut down long or hard effort outside. ' : 'Yes for most people, but not for those with asthma, heart or lung disease, children and older people. ') : aqi <= 200 ? `No, not for long${weak ? ': sensitive people should stay away from hard effort outside' : ': everyone should cut down long or hard effort outside'}. ` : 'No: at this level everyone should stay away from effort outside. ';
}
export async function air(q: { location: string }, cities: Cities, now = Date.now(), open: Open = new Map()): Promise<Answer> {
  if (STATION.test(q.location)) {
    const file = await cached(open, 'airnow stations', 900, async () => {
      for (const back of [1, 2, 3]) {
        const s = new Date(now - back * 3600_000).toISOString(), day = s.slice(0, 10).replaceAll('-', ''), r = stations(await (await grab(`https://files.airnowtech.org/airnow/${s.slice(0, 4)}/${day}/HourlyAQObs_${day}${s.slice(11, 13)}.dat`, {}, 15, 1).catch(() => null))?.text() ?? '');
        if (r.filter((x) => Object.keys(x.aqi).length).length >= 300) return r;
      }
      throw new UpstreamError('AirNow: no hourly file');
    }).catch(() => []), hit = named(q.location, file), first = hit[0];
    // Two entries of one agency in one place are one station with two devices.
    if (first && hit.some((s) => s.agency !== first.agency || Math.hypot(s.lat - first.lat, s.lon - first.lon) > 0.05)) throw new InputError(`AirNow has ${hit.length} stations with this name: ${list(hit.slice(0, 5).map((s) => `${s.name} (${s.agency}, ${s.state})`))}. Name the state or the agency.`);
    if (first) {
      const one = { ...first, raw: [...new Set(hit.flatMap((s) => s.raw))], aqi: hit.reduce<Record<string, number>>((o, s) => { for (const [k, v] of Object.entries(s.aqi)) o[k] = Math.max(o[k] ?? 0, v); return o; }, {}) };
      const got = Object.entries(one.aqi).sort((a, b) => b[1] - a[1]), top = got[0], hour = `${new Date(one.at).toISOString().slice(0, 16).replace('T', ' ')} UTC`, name = `${clean(one.name, 60)}, ${/^(?:CC|)$/.test(one.state) ? (one.country === 'CA' ? 'Canada' : one.country) : one.state}`, src = 'AirNow (US EPA and partner agencies), preliminary data';
      const pm = (k: string) => { const x = one.raw.find((r) => r.startsWith(`${k} `)); return x ? Number(x.split(' ')[1]) : null; }, base = { location: name, as_of: new Date(now).toISOString(), area: one.area || null, distance_km: 0, measured_at: new Date(one.at).toISOString(), stations: 1, source: src, pm25_ug_m3: pm('PM2.5'), pm10_ug_m3: pm('PM10') };
      const tail = `${one.raw.length ? ` Measured in that hour: ${list(one.raw.map((r) => r))}.` : ''} The station belongs to ${clean(one.agency, 80)}${one.area ? `, in the area ${clean(one.area, 60)}` : ''}, at ${one.lat}, ${one.lon}. Data: AirNow, preliminary: the agencies check the figures later.`;
      if (!top) return { ...base, status: 'no_reading', aqi: null, category: null, main_pollutant: null, answer: `The station ${name} gave no air quality index for the hour ${hour}.${tail}` };
      return { ...base, status: 'measured', aqi: top[1], category: category(top[1]), main_pollutant: top[0], by_pollutant: one.aqi, answer: `The US air quality index at the station ${name} is ${top[1]} (${category(top[1])}), from ${top[0]}, for the hour ${hour}.${got.length > 1 ? ` Also: ${list(got.slice(1).map(([k, v]) => `${k} ${v}`))}.` : ''}${tail}` };
    }
  }
  const p = await locate(q.location, cities, open);
  const base = { location: p.name, as_of: new Date(now).toISOString() };
  const none = { aqi: null, category: null, main_pollutant: null, pm25_ug_m3: null, pm10_ug_m3: null };
  let silent = false;
  if (['US', 'CA', 'MX', 'PR', ''].includes(p.country)) {
    const all = await cached(open, 'airnow', 600, async () => { const r = rows(await (await grab('https://files.airnowtech.org/airnow/today/reportingarea.dat', {}, 20))?.text() ?? ''); if (r.length < 100) throw new UpstreamError('AirNow: the file is too short'); return r; }).catch(() => { silent = true; return []; });
    const near = all.map((r) => ({ r, d: km(p, r.lat, r.lon) })).filter((x) => x.d <= MAX_KM && x.r.at !== null && now - x.r.at < 4 * 3600_000 && x.r.at - now < 3600_000).sort((a, b) => a.d - b.d);
    if (near.length) {
      // New Jersey's area has its middle nearer to Manhattan than New York's own.
      const town = words(p.name.split(',')[0]!), own = near.find((x) => town.length > 3 && (words(x.r.area) === town || words(x.r.area).startsWith(`${town} `))); if (own) near.unshift(own);
      const { area, state } = near[0].r, same = near.filter((x) => x.r.area === area && x.r.state === state).map((x) => x.r).sort((a, b) => b.at! - a.at!);
      const here = same.filter((x, i) => same.findIndex((y) => y.kind === x.kind) === i); // the newest value of each pollutant
      const top = here.reduce((a, b) => (b.aqi > a.aqi ? b : a)), d = round(near[0].d, 0);
      const others = here.filter((x) => x !== top).map((x) => `${x.kind} ${x.aqi}`);
      return {
        ...base, status: 'measured', ...none, aqi: top.aqi, category: category(top.aqi), main_pollutant: top.kind, by_pollutant: Object.fromEntries(here.map((x) => [x.kind, x.aqi])), area: `${area}, ${state}`, distance_km: d, measured_at: new Date(top.at!).toISOString(), stations: null, source: 'AirNow (US EPA and partner agencies), preliminary data',
        answer: `The US air quality index for ${area}, ${state} is ${top.aqi} (${category(top.aqi)}), from ${top.kind}, measured at ${top.time} (${new Date(top.at!).toISOString().slice(0, 16).replace('T', ' ')} UTC).${others.length ? ` Also: ${list(others)}.` : ''}${others.length || top.kind === 'PM2.5' ? '' : ` Only ${top.kind} was reported, so other pollution can be higher.`}${d > 15 ? ` The middle of this area is ${d} km from ${p.name}.` : ''} This is one value for the whole area, and a street or a place near smoke can be much worse. Data: ${clean(top.by, 80)} through AirNow, preliminary: the agencies check the figures later.${which(p)}`,
      };
    }
  }
  const raw = await grabJson<Sensor[]>(`https://data.sensor.community/airrohr/v1/filter/area=${p.lat.toFixed(3)},${p.lon.toFixed(3)},25`, {}, 20, 2, 800, true) ?? [];
  const last = new Map<number, Sensor>();
  // PPD42NS counts particles and does not weigh them.
  const age = (s: Sensor) => now - Date.parse(`${s.timestamp.replace(' ', 'T')}Z`);
  for (const s of raw.filter((x) => typeof x.timestamp === 'string' && !Number.isNaN(age(x))).sort((a, b) => age(b) - age(a))) if (!s.location.indoor && s.sensor.sensor_type.name !== 'PPD42NS' && age(s) < 30 * 60_000 && age(s) > -5 * 60_000) last.set(s.sensor.id, s);
  // An empty text is no reading. It is not zero.
  const read = (k: string, max: number) => [...last.values()].flatMap((s) => { const t = String(s.sensordatavalues.find((x) => x.value_type === k)?.value ?? '').trim(), v = t ? Number(t) : NaN; return v >= 0 && v < max ? [v] : []; });
  const fine = read('P2', 900), coarse = read('P1', 1900), wet = read('humidity', 101);
  if (!fine.length) return { ...base, status: 'no_reading', ...none, stations: fine.length, source: 'AirNow and Sensor.Community', answer: `We found no reliable reading of the air in ${p.name}: ${silent ? 'the AirNow file could not be read' : 'no AirNow area with a fresh value is within 60 km'}, and no public sensor within 25 km gave a value in the last 30 minutes. That does not mean that the air is clean.${which(p)}` };
  const mid = quantile(fine, 0.5), mid10 = coarse.length >= 3 ? quantile(coarse, 0.5) : null, m = round(mid), m10 = mid10 === null ? null : round(mid10);
  const a = index(mid, 'PM2.5'), b = mid10 === null ? -1 : index(mid10, 'PM10'), aqi = Math.max(a, b);
  const damp = wet.length ? round(quantile(wet, 0.5), 0) : null;
  const low = round(quantile(fine, 0.25)), high = round(quantile(fine, 0.75));
  // One or two sensors are a hint. A reader who gets nothing at all would look for a worse source.
  if (fine.length < 3) return { ...base, status: 'few_sensors', aqi, category: category(aqi), main_pollutant: 'PM2.5', pm25_ug_m3: m, pm10_ug_m3: null, stations: fine.length, humidity_pct: damp, source: 'Sensor.Community, public sensors (ODbL)', answer: `The air in ${p.name} is ${category(aqi)} by a weak estimate: US air quality index about ${aqi}, from PM2.5 of ${m} µg/m³. It rests on only ${fine.length === 1 ? 'one low-cost public sensor' : `two low-cost public sensors (${low} to ${high} µg/m³)`} within 25 km, read in the last 30 minutes, and ${silent ? 'the AirNow file could not be read' : 'AirNow has no fresh value within 60 km'}. Do not decide about your health on it alone.${damp !== null && damp >= 75 ? ` The air is humid (${damp}%), and such sensors then read too high.` : ''} Ozone and nitrogen dioxide were not measured.${which(p)}` };
  return {
    ...base, status: 'estimated', aqi, category: category(aqi), main_pollutant: b > a ? 'PM10' : 'PM2.5', pm25_ug_m3: m, pm10_ug_m3: m10, stations: fine.length, humidity_pct: damp, source: 'Sensor.Community, public sensors (ODbL)',
    answer: `The air in ${p.name} is ${category(aqi)} by our estimate: US air quality index about ${aqi}, from ${b > a ? 'PM10' : 'PM2.5'}. The middle value of ${fine.length} public sensors within 25 km is ${m} µg/m³ of PM2.5${m10 === null ? '' : ` and ${m10} µg/m³ of PM10`}; half of them read PM2.5 between ${low} and ${high}. This is not an official index: that one uses many hours, and these are readings of the last minutes from low-cost sensors.${damp !== null && damp >= 75 ? ` The air is humid (${damp}%), and such sensors then read too high.` : ''} Ozone and nitrogen dioxide were not measured.${silent ? ' The AirNow file could not be read.' : ''}${which(p)}`,
  };
}
