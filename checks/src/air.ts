import { UpstreamError, clean, type Answer } from './errors.ts';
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
type Sensor = { timestamp: string; location: { id: number; latitude: string; longitude: string; indoor: number }; sensor: { id: number; sensor_type: { name: string } }; sensordatavalues: { value_type: string; value: string }[] };
const km = (p: Place, lat: number, lon: number) => { const r = Math.PI / 180; return 6371 * Math.hypot((lon - p.lon) * r * Math.cos(((lat + p.lat) / 2) * r), (lat - p.lat) * r); };
const quantile = (a: number[], q: number) => { const s = [...a].sort((x, y) => x - y), i = (s.length - 1) * q, l = Math.floor(i); return s[l] + (s[Math.min(l + 1, s.length - 1)] - s[l]) * (i - l); };
const MAX_KM = 60;

export async function air(q: { location: string }, cities: Cities, now = Date.now(), open: Open = new Map()): Promise<Answer> {
  const p = await locate(q.location, cities, open);
  const base = { location: p.name, as_of: new Date(now).toISOString() };
  const none = { aqi: null, category: null, main_pollutant: null, pm25_ug_m3: null, pm10_ug_m3: null };
  let silent = false;
  if (['US', 'CA', 'MX', 'PR', ''].includes(p.country)) {
    const all = await cached(open, 'airnow', 600, async () => { const r = rows(await (await grab('https://files.airnowtech.org/airnow/today/reportingarea.dat', {}, 20))?.text() ?? ''); if (r.length < 100) throw new UpstreamError('AirNow: the file is too short'); return r; }).catch(() => { silent = true; return []; });
    const near = all.map((r) => ({ r, d: km(p, r.lat, r.lon) })).filter((x) => x.d <= MAX_KM && x.r.at !== null && now - x.r.at < 4 * 3600_000 && x.r.at - now < 3600_000).sort((a, b) => a.d - b.d);
    if (near.length) {
      const { area, state } = near[0].r, same = near.filter((x) => x.r.area === area && x.r.state === state).map((x) => x.r).sort((a, b) => b.at! - a.at!);
      const here = same.filter((x, i) => same.findIndex((y) => y.kind === x.kind) === i); // the newest value of each pollutant
      const top = here.reduce((a, b) => (b.aqi > a.aqi ? b : a)), d = round(near[0].d, 0);
      const others = here.filter((x) => x !== top).map((x) => `${x.kind} ${x.aqi}`);
      return {
        ...base, status: 'measured', ...none, aqi: top.aqi, category: category(top.aqi), main_pollutant: top.kind, by_pollutant: Object.fromEntries(here.map((x) => [x.kind, x.aqi])), area: `${area}, ${state}`, distance_km: d, measured_at: new Date(top.at!).toISOString(), stations: null, source: 'AirNow (US EPA and partner agencies), preliminary data',
        answer: `The US air quality index for ${area}, ${state} is ${top.aqi} (${category(top.aqi)}), from ${top.kind}, measured at ${top.time}.${others.length ? ` Also: ${list(others)}.` : ''}${others.length || top.kind === 'PM2.5' ? '' : ` Only ${top.kind} was reported, so other pollution can be higher.`}${d > 15 ? ` The middle of this area is ${d} km from ${p.name}.` : ''} This is one value for the whole area, and a street or a place near smoke can be much worse. Data: ${clean(top.by, 80)} through AirNow, not yet checked.${which(p)}`,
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
  if (fine.length < 3) return { ...base, status: 'no_reading', ...none, stations: fine.length, source: 'AirNow and Sensor.Community', answer: `We found no reliable reading of the air in ${p.name}: ${silent ? 'the AirNow file could not be read' : 'no AirNow area with a fresh value is within 60 km'}, and only ${fine.length} public sensor${fine.length === 1 ? ' is' : 's are'} within 25 km (we want at least 3). That does not mean that the air is clean.${which(p)}` };
  const mid = quantile(fine, 0.5), mid10 = coarse.length >= 3 ? quantile(coarse, 0.5) : null, m = round(mid), m10 = mid10 === null ? null : round(mid10);
  const a = index(mid, 'PM2.5'), b = mid10 === null ? -1 : index(mid10, 'PM10'), aqi = Math.max(a, b);
  const damp = wet.length ? round(quantile(wet, 0.5), 0) : null;
  const low = round(quantile(fine, 0.25)), high = round(quantile(fine, 0.75));
  return {
    ...base, status: 'estimated', aqi, category: category(aqi), main_pollutant: b > a ? 'PM10' : 'PM2.5', pm25_ug_m3: m, pm10_ug_m3: m10, stations: fine.length, humidity_pct: damp, source: 'Sensor.Community, public sensors (ODbL)',
    answer: `The air in ${p.name} is ${category(aqi)} by our estimate: US air quality index about ${aqi}, from ${b > a ? 'PM10' : 'PM2.5'}. The middle value of ${fine.length} public sensors within 25 km is ${m} µg/m³ of PM2.5${m10 === null ? '' : ` and ${m10} µg/m³ of PM10`}; half of them read PM2.5 between ${low} and ${high}. This is not an official index: that one uses many hours, and these are readings of the last minutes from low-cost sensors.${damp !== null && damp >= 75 ? ` The air is humid (${damp}%), and such sensors then read too high.` : ''} Ozone and nitrogen dioxide were not measured.${silent ? ' The AirNow file could not be read.' : ''}${which(p)}`,
  };
}
