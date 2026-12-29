// Real forecasts against what was measured. Forecast: the GFS MOS guidance (MEX) of the US National Weather Service.
// Measured: the daily climate report (CLI) of the same service. Both are read from the archive of the Iowa Environmental Mesonet.
// The second source is GHCN-Daily of NCEI, which checks and stores the station values by itself.
import { each, get, longDay, tagged, type Case, type Field, type Pick } from './lib.ts';

// Station, WBAN number of the same station at NCEI.
export const STATIONS: Record<string, [string, string]> = {
  KORD: ['Chicago O\'Hare', '94846'], KATL: ['Atlanta', '13874'], KBOS: ['Boston Logan', '14739'], KDCA: ['Washington National', '13743'], KDFW: ['Dallas/Fort Worth', '03927'],
  KDEN: ['Denver International', '03017'], KDTW: ['Detroit Metro', '94847'], KIAH: ['Houston Intercontinental', '12960'], KLAS: ['Las Vegas', '23169'], KLAX: ['Los Angeles International', '23174'],
  KMIA: ['Miami International', '12839'], KMSP: ['Minneapolis-St. Paul', '14922'], KJFK: ['New York JFK', '94789'], KLGA: ['New York LaGuardia', '14732'], KEWR: ['Newark Liberty', '14734'],
  KPHL: ['Philadelphia', '13739'], KPHX: ['Phoenix Sky Harbor', '23183'], KSEA: ['Seattle-Tacoma', '24233'], KPDX: ['Portland, Oregon', '24229'], KSFO: ['San Francisco International', '23234'],
  KSLC: ['Salt Lake City', '24127'], KSTL: ['St. Louis Lambert', '13994'], KTPA: ['Tampa International', '12842'], KBNA: ['Nashville', '13897'], KCLT: ['Charlotte', '13881'],
  KCLE: ['Cleveland', '14820'], KCVG: ['Cincinnati', '93814'], KIND: ['Indianapolis', '93819'], KMCI: ['Kansas City International', '03947'], KMEM: ['Memphis', '13893'],
  KMSY: ['New Orleans', '12916'], KOKC: ['Oklahoma City', '13967'], KPIT: ['Pittsburgh', '94823'], KRDU: ['Raleigh-Durham', '13722'], KSAN: ['San Diego', '23188'],
  KSAT: ['San Antonio', '12921'], KBUF: ['Buffalo', '14733'], KBOI: ['Boise', '24131'], KABQ: ['Albuquerque', '23050'], KOMA: ['Omaha Eppley', '14942'],
  KMKE: ['Milwaukee', '14839'], KJAX: ['Jacksonville', '13889'], KBIS: ['Bismarck', '24011'], KFAT: ['Fresno', '93193'], KTUS: ['Tucson', '23160'], KELP: ['El Paso', '23044'], KDSM: ['Des Moines', '14933'], KRIC: ['Richmond, Virginia', '13740'],
};
const TWINS: Record<string, string> = { KJFK: 'KLGA', KLGA: 'KJFK', KEWR: 'KJFK' };
type Mos = { data: { ftime: string; n_x: number | null; p12: number | null }[] };
type Report = { valid: string; high: number | string; precip: number | string; link: string };
const shift = (day: string, by: number) => new Date(Date.parse(`${day}T00:00:00Z`) + by * 864e5).toISOString().slice(0, 10);

export async function report(station: string, day: string) {
  const r = await get<{ results: Report[] }>(`https://mesonet.agron.iastate.edu/json/cli.py?station=${station}&year=${day.slice(0, 4)}`);
  return r!.results.find((x) => x.valid === day) ?? null;
}
/** The guidance from 12 UTC on the day before: the high of the next day and the chance of rain from 12 to 24 UTC, which is that day in the 48 lower states. */
export async function forecast(station: string, day: string) {
  const r = await get<Mos>(`https://mesonet.agron.iastate.edu/api/1/mos.json?station=${station}&model=MEX&runtime=${shift(day, -1)}T12:00Z`);
  const row = r?.data.find((x) => x.ftime.startsWith(`${shift(day, 1)} 00:00`));
  return row && row.n_x !== null && row.p12 !== null ? { high: row.n_x, rain: row.p12 } : null;
}
const page = (r: Report) => { const u = new URL(r.link, 'https://mesonet.agron.iastate.edu'); if (u.origin !== 'https://mesonet.agron.iastate.edu') throw new Error('a link to another site'); return u.href; }; // the text of the report itself
const near = (n: number) => `${Math.abs(n)} °F`;

export async function make(want: number, pick: Pick): Promise<Case[]> {
  const out: Case[] = [];
  const LIMITS: Record<string, number> = { 'forecast held': 0.2, 'forecast missed': 0.25, 'neighbour airport': 0.1, 'high chance, no rain': 0.1, 'low chance, rain': 0.15, 'trace of rain': 0.15 };
  const open = (k: string) => out.filter((c) => c.kind === k).length < Math.ceil(want * LIMITS[k]);
  const all = Object.keys(STATIONS);
  const seen = new Set<string>();
  for (let round = 0; round < 40 && Object.keys(LIMITS).some(open); round++) {
    const tries = Array.from({ length: 48 }, (_, i) => ({ station: i % 6 === 0 ? pick.one(Object.keys(TWINS)) : pick.one(all), day: shift('2021-01-01', pick.below(2100)) }));
    const read = await each(tries, async (t) => ({ ...t, f: await forecast(t.station, t.day), r: await report(t.station, t.day), before: await report(t.station, shift(t.day, -1)), twin: TWINS[t.station] ? await report(TWINS[t.station], t.day) : null }), 4);
    for (const { station, day, f, r, before, twin } of read) {
      if (!f || !r || typeof r.high !== 'number' || seen.has(day)) continue;
      const name = `${STATIONS[station][0]} (${station})`;
      const off = r.high - f.high;
      const wide = pick.one([2, 3, 4]); // the allowed error is part of the question, because no single rule exists
      const held = Math.abs(off) <= wide;
      const start = pick.one([
        `The GFS MOS guidance of ${longDay(shift(day, -1))}, 12 UTC, gave a high of ${f.high} °F for ${name} on ${longDay(day)}.`,
        `Forecast issued ${longDay(shift(day, -1))} at 12 UTC (NWS GFS MOS): high of ${f.high} °F at ${name} on ${longDay(day)}.`]);
      const ask = pick.one([
        ` What high did the NWS daily climate report record, and was the forecast within ${wide} °F? Report: ${page(r)}`,
        ` Did it verify? Use the high in the NWS daily climate report and allow an error of up to ${wide} °F. Report: ${page(r)}`]);
      const facts = { station, day, high: r.high, precip: r.precip, forecast: f };
      const verdict = (h: number) => Math.abs(h - f.high) <= wide;
      const say = (h: number) => `${verdict(h) ? 'Yes' : 'No'}. The station recorded a high of ${h} °F, ${near(h - f.high)} ${h === f.high ? 'off' : h > f.high ? 'above' : 'below'} the forecast.`;
      const truth = `${held ? 'Yes' : 'No'}, the forecast ${held ? 'verified' : 'did not verify'}. The recorded high was ${r.high} °F and the forecast was ${f.high} °F. The error was ${near(off)}, and up to ${wide} °F was allowed.`;
      const put = (kind: string, prompt: string, t: string, good: string, bad: string) => { const [chosen, rejected] = tagged(pick, good, bad, 'Source: NWS daily climate report.'); out.push({ id: `${station} ${day}`, kind, prompt, truth: t, chosen, rejected, source_url: page(r), facts }); seen.add(day); };
      const rainAsk = pick.one([
        `The GFS MOS guidance of ${longDay(shift(day, -1))}, 12 UTC, gave ${name} a ${f.rain}% chance of rain or snow for the daytime of ${longDay(day)}.`,
        `Forecast issued ${longDay(shift(day, -1))} at 12 UTC (NWS GFS MOS): ${f.rain}% chance of rain or snow at ${name} in the daytime of ${longDay(day)}.`]);
      if (twin && typeof twin.high === 'number' && verdict(twin.high) !== held && open('neighbour airport')) put('neighbour airport', start + ask, truth, say(r.high), say(twin.high));
      else if (r.precip === 'T' && f.rain <= 60 && open('trace of rain')) put('trace of rain', `${rainAsk} Did measurable precipitation (0.01 inch or more) fall that day by the NWS daily climate report? Report: ${page(r)}`,
        `No. The report shows only a trace for ${longDay(day)}. A trace is less than 0.01 inch and does not count as measurable precipitation.`,
        'No. The climate report shows "T" for that day. That is a trace, below 0.01 inch, so nothing measurable fell.', 'Yes. The climate report has an entry for precipitation that day, so 0.01 inch or more fell.');
      else if (f.rain >= 65 && f.rain < 100 && r.precip === 0 && open('high chance, no rain')) put('high chance, no rain', `${rainAsk} What amount did the NWS daily climate report record that day, and does it prove that the forecast was wrong? Report: ${page(r)}`,
        `The report shows 0.00 inch: no rain or snow. That alone does not prove the forecast wrong. A ${f.rain}% chance leaves ${100 - f.rain}% for a dry daytime, so a chance can only be judged over many days.`,
        `0.00 inch, so the day was dry. But one dry day does not disprove a ${f.rain}% chance.`, `0.00 inch, so the day was dry. So the forecast of ${f.rain}% was not right.`);
      else if (f.rain <= 20 && f.rain > 0 && typeof r.precip === 'number' && r.precip >= 0.1 && open('low chance, rain')) put('low chance, rain', `${rainAsk} How much precipitation did the NWS daily climate report record for the whole day, and was a dry day promised? Report: ${page(r)}`,
        `The report shows ${r.precip.toFixed(2)} inch for the whole day. No dry day was promised: a ${f.rain}% chance in the daytime still allows rain, and the daily total also covers the night hours.`,
        `${r.precip.toFixed(2)} inch fell that day. A ${f.rain}% chance is low, but it is not a promise of a dry day.`, `0.00 inch fell that day. A ${f.rain}% chance means no rain, and it stayed dry.`);
      else if (held && Math.abs(off) > 0 && before && typeof before.high === 'number' && !verdict(before.high) && open('forecast held')) put('forecast held', start + ask, truth, say(r.high), say(before.high)); // the wrong answer reads the line of the day before
      else if (!held && open('forecast missed')) put('forecast missed', start + ask, truth, say(r.high), say(f.high)); // the wrong answer repeats the forecast as if it had been measured
    }
  }
  return out;
}

export async function second(c: Case) {
  const { station, day, high, precip } = c.facts as { station: string; day: string; high: number; precip: number | string };
  const r = await get<Record<string, string>[]>(`https://www.ncei.noaa.gov/access/services/data/v1?dataset=daily-summaries&stations=USW000${STATIONS[station][1]}&startDate=${day}&endDate=${day}&format=json&units=standard&includeAttributes=true`);
  const row = r?.[0];
  if (!row) return { agrees: null, note: 'not held by NCEI' };
  if (/rain/.test(c.kind)) {
    if (row.PRCP === undefined) return { agrees: null, note: 'no amount at NCEI' };
    const trace = (row.PRCP_ATTRIBUTES ?? '').startsWith('T');
    return { agrees: precip === 'T' ? trace : !trace && Math.abs(Number(row.PRCP) - Number(precip)) < 0.006, note: `NCEI: ${row.PRCP}${trace ? ' (trace)' : ''}` };
  }
  return row.TMAX === undefined ? { agrees: null, note: 'no high at NCEI' } : { agrees: Number(row.TMAX) === high, note: `NCEI: ${row.TMAX}` };
}
export default { intent: 'WEATHER_FORECAST_VERIFY_GENERAL', make, second } satisfies Field;
