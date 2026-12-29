// Prediction markets on past earthquakes. The settlement source is the catalogue of the US Geological Survey.
// The second source is the European-Mediterranean Seismological Centre, which locates and measures the same events by itself.
import { each, get, longDay, tagged, type Case, type Field, type Pick } from './lib.ts';

export type Quake = { id: string; time: number; mag: number; lat: number; lon: number; place: string };
const CITIES: [string, number, number, string][] = [
  ['Tokyo', 35.68, 139.69, 'Asia/Tokyo'], ['Sendai', 38.27, 140.87, 'Asia/Tokyo'], ['Sapporo', 43.06, 141.35, 'Asia/Tokyo'], ['Kagoshima', 31.6, 130.56, 'Asia/Tokyo'], ['Naha', 26.21, 127.68, 'Asia/Tokyo'],
  ['Taipei', 25.03, 121.57, 'Asia/Taipei'], ['Hualien', 23.99, 121.6, 'Asia/Taipei'], ['Manila', 14.6, 120.98, 'Asia/Manila'], ['Davao', 7.07, 125.61, 'Asia/Manila'], ['Jakarta', -6.21, 106.85, 'Asia/Jakarta'],
  ['Padang', -0.95, 100.35, 'Asia/Jakarta'], ['Banda Aceh', 5.55, 95.32, 'Asia/Jakarta'], ['Palu', -0.9, 119.87, 'Asia/Makassar'], ['Ambon', -3.7, 128.18, 'Asia/Jayapura'], ['Jayapura', -2.53, 140.72, 'Asia/Jayapura'],
  ['Port Moresby', -9.44, 147.18, 'Pacific/Port_Moresby'], ['Lae', -6.73, 147.0, 'Pacific/Port_Moresby'], ['Honiara', -9.43, 159.95, 'Pacific/Guadalcanal'], ['Port Vila', -17.73, 168.32, 'Pacific/Efate'], ['Nuku\'alofa', -21.14, -175.2, 'Pacific/Tongatapu'],
  ['Wellington', -41.29, 174.78, 'Pacific/Auckland'], ['Christchurch', -43.53, 172.64, 'Pacific/Auckland'], ['Anchorage', 61.22, -149.9, 'America/Anchorage'], ['Kodiak', 57.79, -152.41, 'America/Anchorage'], ['Eureka, California', 40.8, -124.16, 'America/Los_Angeles'],
  ['Los Angeles', 34.05, -118.24, 'America/Los_Angeles'], ['Mexico City', 19.43, -99.13, 'America/Mexico_City'], ['Oaxaca', 17.07, -96.72, 'America/Mexico_City'], ['Guatemala City', 14.63, -90.51, 'America/Guatemala'], ['San Salvador', 13.69, -89.22, 'America/El_Salvador'],
  ['Managua', 12.11, -86.24, 'America/Managua'], ['San Jose, Costa Rica', 9.93, -84.08, 'America/Costa_Rica'], ['Quito', -0.18, -78.47, 'America/Guayaquil'], ['Lima', -12.05, -77.04, 'America/Lima'], ['Arequipa', -16.41, -71.54, 'America/Lima'],
  ['Antofagasta', -23.65, -70.4, 'America/Santiago'], ['Valparaiso', -33.05, -71.61, 'America/Santiago'], ['Concepcion, Chile', -36.83, -73.05, 'America/Santiago'], ['Kathmandu', 27.72, 85.32, 'Asia/Kathmandu'], ['Kabul', 34.56, 69.21, 'Asia/Kabul'],
  ['Kashgar', 39.47, 75.99, 'Asia/Shanghai'], ['Chengdu', 30.57, 104.07, 'Asia/Shanghai'], ['Mandalay', 21.96, 96.09, 'Asia/Yangon'], ['Tehran', 35.69, 51.39, 'Asia/Tehran'], ['Izmir', 38.42, 27.14, 'Europe/Istanbul'], ['Athens', 37.98, 23.73, 'Europe/Athens'], ['Gaziantep', 37.07, 37.38, 'Europe/Istanbul'],
];
export function distance(aLat: number, aLon: number, bLat: number, bLon: number): number {
  const r = Math.PI / 180;
  const h = Math.sin(((bLat - aLat) * r) / 2) ** 2 + Math.cos(aLat * r) * Math.cos(bLat * r) * Math.sin(((bLon - aLon) * r) / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(h));
}
type Usgs = { features: { id: string; properties: { mag: number; time: number; place: string; status: string; type: string }; geometry: { coordinates: number[] } }[] };
async function catalogue(year: number): Promise<Quake[]> {
  const r = await get<Usgs>(`https://earthquake.usgs.gov/fdsnws/event/1/query?format=geojson&starttime=${year}-01-01&endtime=${year + 1}-01-02&minmagnitude=5&eventtype=earthquake`);
  return r!.features.map((f) => ({ id: f.id, time: f.properties.time, mag: f.properties.mag, place: f.properties.place, lon: f.geometry.coordinates[0], lat: f.geometry.coordinates[1] }));
}
const iso = (ms: number) => new Date(ms).toISOString();
const day = (ms: number) => iso(ms).slice(0, 10);
const localDay = (ms: number, zone: string) => new Intl.DateTimeFormat('en-CA', { timeZone: zone }).format(ms);
const DAY = 864e5;

/** The strongest events in the circle and the days, strongest first. */
export const found = (list: Quake[], lat: number, lon: number, km: number, from: string, to: string) =>
  list.filter((q) => day(q.time) >= from && day(q.time) <= to && distance(lat, lon, q.lat, q.lon) <= km).sort((a, b) => b.mag - a.mag);

export async function make(want: number, pick: Pick): Promise<Case[]> {
  const SHARE: Record<string, number> = { 'it happened': 0.35, 'just below the limit': 0.22, 'outside the circle': 0.2, 'day of the clock, yes': 0.13, 'day of the clock, no': 0.1 };
  const out: Case[] = [];
  const all = [...new Map((await each(Array.from({ length: 15 }, (_, i) => 2011 + i), catalogue, 3)).flat().map((q) => [q.id, q])).values()];
  const used = new Set<string>();
  const cities: Record<string, number> = {};
  for (const q of pick.mix(all.filter((x) => x.mag >= 5.5))) {
    const open = Object.keys(SHARE).filter((k) => out.filter((c) => c.kind === k).length < Math.ceil(want * SHARE[k]));
    if (!open.length) break;
    if (used.has(day(q.time))) continue;
    const near = CITIES.map((c) => ({ c, km: distance(c[1], c[2], q.lat, q.lon) })).filter((x) => x.km < 480 && (cities[x.c[0]] ?? 0) <= want / 25).sort((a, b) => a.km - b.km)[0];
    if (!near) continue;
    const [city, lat, lon, zone] = near.c;
    const at = day(q.time);
    const shifted = localDay(q.time, zone);
    for (const kind of pick.mix(open)) {
      let limit = Math.floor(q.mag * 2) / 2; // 5.5, 6.0, 6.5, …
      let km = [100, 150, 200, 250, 300, 400, 500].find((r) => r > near.km * 1.08) ?? 0;
      if (!km) continue;
      const before = pick.below(9);
      let from = day(q.time - before * DAY);
      let to = day(q.time + (1 + pick.below(17)) * DAY);
      if (from < '2011-01-01' || to > '2025-12-31') continue; // the catalogue was read for these years only
      if (kind === 'just below the limit') { limit = Math.ceil(q.mag * 2) / 2; if (limit - q.mag < 0.095 || limit - q.mag > 0.31) continue; }
      if (kind === 'outside the circle') { km = [100, 150, 200, 250, 300, 400].filter((r) => r < near.km * 0.93).at(-1)!; if (!km || near.km > km * 1.7) continue; }
      if (kind.startsWith('day of')) {
        if (shifted === at) continue;
        from = to = kind.endsWith('yes') ? at : shifted;
      }
      const hits = found(all, lat, lon, km, from, to);
      const top = hits[0];
      const yes = !!top && top.mag >= limit;
      if (hits[1] && hits[1].mag >= limit) continue; // two events would fulfil the contract, so none of them alone decides it
      if (yes !== (kind === 'it happened' || kind === 'day of the clock, yes')) continue;
      if (kind === 'it happened' && (top.id !== q.id || !hits[1])) continue;
      if (kind === 'just below the limit' && top?.id !== q.id) continue;
      // Our distances are for a sphere, off by up to about half a percent. A strong event close to the edge would make the answer depend on that.
      if (all.some((x) => day(x.time) >= from && day(x.time) <= to && x.mag >= limit && Math.abs(distance(lat, lon, x.lat, x.lon) / km - 1) < 0.03)) continue;
      const when = from === to ? `on ${longDay(from)} (UTC day)` : `from ${longDay(from)} to ${longDay(to)} (UTC, both days included)`;
      const ask = pick.one([
        `Resolve this market: "Earthquake of magnitude ${limit.toFixed(1)} or more within ${km} km of ${city} (${lat}, ${lon}) ${when}." The rules settle it by the USGS earthquake catalogue. Yes or no, and which event decides it?`,
        `A parametric contract pays if a quake of magnitude ${limit.toFixed(1)} or above struck within ${km} km of ${city} (${lat}, ${lon}) ${when}, by the USGS earthquake catalogue. Did the condition occur? Name the deciding event.`]);
      const size = (m: number) => (Math.abs(m * 10 - Math.round(m * 10)) < 1e-6 ? m.toFixed(1) : m.toFixed(2)); // 5.95 must not read as 6.0
      const tell = (x: Quake, clock = `${iso(x.time).slice(0, 16).replace('T', ' ')} UTC`) => `magnitude ${size(x.mag)}, ${clock}, ${Math.round(distance(lat, lon, x.lat, x.lon))} km from ${city}`;
      const local = `${shifted} ${new Intl.DateTimeFormat('en-GB', { timeZone: zone, hour: '2-digit', minute: '2-digit' }).format(q.time)} on the local clock`;
      const none = top ? `The strongest event there and then was ${tell(top)}` : 'The catalogue has no event of at least 5.0 there and then';
      const texts: Record<string, () => [string, string, string]> = {
        'it happened': () => [`Yes. The USGS catalogue lists an earthquake of ${tell(q)}.`, `Yes. Deciding event: ${tell(q)}.`, `No. Strongest event: ${tell(hits[1])}, below the limit.`],
        'just below the limit': () => [`No. ${none}. That is below ${limit.toFixed(1)}, and the contract does not round.`, `No. Strongest event: ${tell(q)}, which is below ${limit.toFixed(1)}.`, `Yes. Deciding event: ${tell(q)}, which counts as ${limit.toFixed(1)}.`],
        'outside the circle': () => [`No. ${none}. An earthquake of ${tell(q)} was outside the ${km} km circle.`, `No. The quake of ${tell(q)}, is outside the circle.`, `Yes. The quake of ${tell(q)}, is close enough and decides it.`],
        'day of the clock, yes': () => [`Yes. The USGS catalogue lists an earthquake of ${tell(q)}. On the local clock it was already or still ${longDay(shifted)}, but the contract uses the UTC day.`, `Yes. Deciding event: ${tell(q)}, inside the UTC day.`, `No. The quake of ${tell(q, local)}, is outside this day.`],
        'day of the clock, no': () => [`No. The earthquake of ${tell(q)}, falls on ${longDay(at)} in UTC. It was ${longDay(shifted)} only on the local clock, and the contract uses the UTC day.`, `No. The quake of ${tell(q)}, falls on another UTC day.`, `Yes. The quake of ${tell(q, local)}, is inside this day.`],
      };
      const [truth, good, bad] = texts[kind]();
      const [chosen, rejected] = tagged(pick, good, bad, 'Source: USGS catalogue.');
      out.push({ id: q.id, kind, prompt: ask, truth, chosen, rejected, source_url: `https://earthquake.usgs.gov/earthquakes/eventpage/${q.id}`, facts: { lat, lon, km, from, to, limit, yes, event: q } });
      used.add(at);
      cities[city] = (cities[city] ?? 0) + 1;
      break;
    }
  }
  return out;
}

type Emsc = { features: { properties: { time: string; lat: number; lon: number; mag: number; unid: string } }[] };
export async function second(c: Case) {
  const f = c.facts as { lat: number; lon: number; km: number; from: string; to: string; limit: number; yes: boolean; event: Quake };
  const span = (from: string, to: string) => `https://www.seismicportal.eu/fdsnws/event/1/query?format=json&limit=200&minmag=5&lat=${f.lat}&lon=${f.lon}&maxradius=8&start=${from}&end=${day(Date.parse(to) + DAY)}`;
  const from = f.from < day(f.event.time) ? f.from : day(f.event.time);
  const to = f.to > day(f.event.time) ? f.to : day(f.event.time);
  const r = await get<Emsc>(span(from, to));
  const list = (r?.features ?? []).map(({ properties: p }) => ({ id: p.unid, time: Date.parse(p.time), mag: p.mag, lat: p.lat, lon: p.lon, place: '' }));
  const same = list.find((q) => Math.abs(q.time - f.event.time) < 60_000 && distance(q.lat, q.lon, f.event.lat, f.event.lon) < 120);
  if (!same) return { agrees: null, note: 'EMSC does not hold this event' };
  const yes = (found(list, f.lat, f.lon, f.km, f.from, f.to)[0]?.mag ?? 0) >= f.limit;
  return { agrees: yes === f.yes, note: `EMSC: magnitude ${same.mag} (USGS ${f.event.mag}), result ${yes ? 'yes' : 'no'}` };
}
export default { intent: 'EVENT_OUTCOME_RESOLUTION_GENERAL', make, second } satisfies Field;
