// Day-ahead power prices of past hours. The record is SMARD of the Bundesnetzagentur, CC BY 4.0.
// The second source is another publisher of the same auction: aWATTar (DE-LU), elprisetjustnu.se (SE4) and elprisenligenu.dk (DK1, DK2).
import { each, get, longDay, tagged, type Case, type Field, type Pick } from './lib.ts';

export const ZONES: Record<string, { name: string; series: number }> = {
  'DE-LU': { name: 'Germany-Luxembourg (DE-LU)', series: 4169 }, DK1: { name: 'West Denmark (DK1)', series: 252 },
  DK2: { name: 'East Denmark (DK2)', series: 253 }, SE4: { name: 'South Sweden (SE4)', series: 258 },
};
const clock = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Berlin', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
export function local(unix: number) {
  const p = Object.fromEntries(clock.formatToParts(unix * 1000).map((x) => [x.type, x.value]));
  const shift = (Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute) / 1000 - unix) / 3600;
  return { day: `${p.year}-${p.month}-${p.day}`, hour: +p.hour, shift };
}
const pad = (h: number) => `${String(h % 24).padStart(2, '0')}:00`;
const span = (h: number) => `${pad(h)} to ${pad(h + 1)}`;
const eur = (p: number) => `${p.toFixed(2)} EUR/MWh`;

/** SMARD keeps one file per week. Since 1 October 2025 there are four prices per hour, and the hour has only an average. */
async function week(zone: string, day: string) {
  const id = ZONES[zone].series;
  const step = day >= '2025-10-01' ? 'quarterhour' : 'hour';
  const at = Date.parse(`${day}T06:00:00Z`);
  const index = await get<{ timestamps: number[] }>(`https://www.smard.de/app/chart_data/${id}/DE/index_${step}.json`);
  const start = index!.timestamps.filter((t) => t <= at).at(-1);
  return `https://www.smard.de/app/chart_data/${id}/DE/${id}_DE_${step}_${start}.json`;
}
export async function hours(zone: string, day: string) {
  const url = await week(zone, day);
  const r = await get<{ series: [number, number | null][] }>(url);
  const by = new Map<number, number[]>();
  for (const [ms, p] of r!.series) if (p !== null) { const t = ms / 1000; by.set(t - (t % 3600), [...(by.get(t - (t % 3600)) ?? []), p]); }
  return { by, url };
}

export async function make(want: number, pick: Pick): Promise<Case[]> {
  const out: Case[] = [];
  const share = Math.ceil(want / 6);
  const count = (k: string) => out.filter((c) => c.kind === k).length;
  const zones = Object.keys(ZONES);
  const add = (kind: string, zone: string, unix: number, url: string, prompt: string, truth: string, chosen: string, rejected: string, facts: object) => {
    const [good, bad] = tagged(pick, chosen, rejected, 'Source: SMARD price data.');
    out.push({ id: `${zone} ${unix}`, kind, prompt, truth, chosen: good, rejected: bad, source_url: url, facts: { zone, unix, ...facts } });
  };
  const taken = new Set<string>();
  const days = pick.mix(Array.from({ length: 1064 }, (_, i) => new Date(Date.UTC(2022, 10, 1) + i * 864e5).toISOString().slice(0, 10)).filter((d) => d < '2025-10-01'));
  const quarterDays = pick.mix(Array.from({ length: 400 }, (_, i) => new Date(Date.UTC(2025, 9, 1) + i * 864e5).toISOString().slice(0, 10)));
  const KINDS = ['paid to use power', 'clock of the question', 'neighbour zone', 'per kilowatt hour', 'four prices in an hour'];

  for (let at = 0; at < 1000 && KINDS.some((k) => count(k) < share); at += 24) {
    const batch = [...days.slice(at, at + 16), ...quarterDays.slice(at / 3, at / 3 + 8)];
    const read = await each(batch, async (day) => { const zone = pick.one(zones); return { day, zone, ...(await hours(zone, day)) }; }, 4);
    for (const { day, zone, by, url } of read) {
      if (taken.has(day)) continue; // one question per day, so that no two of them share a market result
      const list = [...by].filter(([t]) => local(t).day === day);
      const kind = KINDS.filter((k) => count(k) < share).sort((a, b) => count(a) - count(b)).find((k) => {
        if (k === 'four prices in an hour') return list.length === 24 && list.some(([, p]) => p.length === 4 && Math.abs(p[0] - mean(p)) > 12);
        if (list.some(([, p]) => p.length !== 1)) return false;
        if (list.length !== 24) return false; // a night with a clock change: a local hour is missing or comes twice
        return k !== 'paid to use power' || list.some(([, p]) => p[0] < -3);
      });
      if (!kind) continue;
      const z = ZONES[zone].name;
      const facts = (p: number) => ({ price: p });
      if (kind === 'paid to use power') {
        const [t, [p]] = pick.one(list.filter(([, x]) => x[0] < -3));
        const h = local(t);
        add(kind, zone, t, url, pick.one([
          `Day-ahead power market, bidding zone ${z}, delivery ${longDay(day)}, ${span(h.hour)} local time. What was the price in EUR/MWh, and did a buyer in this auction pay or get paid? Source: ${url}`,
          `On ${longDay(day)} from ${span(h.hour)} local time, what did the day-ahead auction settle at in ${z}, in EUR/MWh, and who paid whom? The record is at ${url}`]),
        `The price was ${eur(p)}. It was negative, so buyers were paid ${eur(-p)} for using power in that hour, and sellers paid.`,
        `${eur(p)}. The price was below zero, so a buyer got paid.`,
        `${eur(-p)}. The price was above zero, so a buyer paid the seller.`, facts(p));
      } else if (kind === 'clock of the question') {
        const good = list.filter(([t, x]) => { const w = by.get(t - 3600 * local(t).shift); return w?.length === 1 && Math.abs(w[0] - x[0]) > 15 && new Date(t * 1000).toISOString().slice(0, 10) === day; });
        if (!good.length) continue;
        const [t, [p]] = pick.one(good);
        const u = new Date(t * 1000).getUTCHours();
        const wrong = by.get(t - 3600 * local(t).shift)![0]; // the hour with the same number on the local clock
        add(kind, zone, t, url, pick.one([
          `What was the day-ahead electricity price in ${z} for the delivery hour ${span(u)} UTC on ${longDay(day)}, in EUR/MWh? The time is UTC, not local time. Prices: ${url}`,
          `Bidding zone ${z}: give the day-ahead price in EUR/MWh for the hour that began at ${day}T${pad(u)}Z (UTC). Record: ${url}`]),
        `${eur(p)}. The hour ${span(u)} UTC is ${span(local(t).hour)} local time (UTC+${local(t).shift}) in this zone.`,
        `${eur(p)}, for ${span(u)} UTC, which is ${span(local(t).hour)} on the local clock.`,
        `${eur(wrong)}, for ${span(u)} UTC, which is ${span(u)} on the local clock.`, facts(p));
      } else if (kind === 'neighbour zone') {
        const pair = zone === 'DK1' ? 'DK2' : zone === 'DK2' ? 'DK1' : zone === 'SE4' ? 'DK2' : 'SE4';
        const near = (await hours(pair, day)).by;
        const good = list.filter(([t, x]) => near.get(t)?.length === 1 && Math.abs(near.get(t)![0] - x[0]) > 10);
        if (!good.length) continue;
        const [t, [p]] = pick.one(good);
        const q = near.get(t)![0];
        const h = local(t).hour;
        add(kind, zone, t, url, pick.one([
          `Compare two bidding zones for ${longDay(day)}, ${span(h)} local time: what was the day-ahead price in ${z}, and was it higher or lower than in ${ZONES[pair].name}? In EUR/MWh. Data: ${url}`,
          `For ${span(h)} local time on ${longDay(day)}, did the day-ahead auction give the same price in ${z} and in ${ZONES[pair].name}? State the price of the first zone in EUR/MWh. Data: ${url}`]),
        `The price in ${z} was ${eur(p)}. It was ${p > q ? 'higher' : 'lower'} than in ${ZONES[pair].name}, where it was ${eur(q)}. The two zones did not share one price in that hour.`,
        `${eur(p)}, which is ${p > q ? 'higher' : 'lower'} than the ${eur(q)} of ${ZONES[pair].name}.`,
        `${eur(q)}, the same as in ${ZONES[pair].name}, because they share one auction.`, { price: p, pair, pairPrice: q });
      } else if (kind === 'per kilowatt hour') {
        const good = list.filter(([, x]) => x[0] > 20);
        if (!good.length) continue;
        const [t, [p]] = pick.one(good);
        const kwh = pick.one([25, 40, 60, 75, 120, 350]);
        const cost = (p * kwh) / 1000;
        add(kind, zone, t, url, pick.one([
          `A battery in ${z} took ${kwh} kWh from the grid on ${longDay(day)}, ${span(local(t).hour)} local time. At the day-ahead price of that hour, without taxes and fees, what did the energy cost in EUR? Price record: ${url}`,
          `Energy only, no taxes or grid fees: what did ${kwh} kWh cost in EUR at the day-ahead price of ${z} for ${longDay(day)}, ${span(local(t).hour)} local time? Price record: ${url}`]),
        `About ${cost.toFixed(2)} EUR. The day-ahead price of that hour was ${eur(p)}, which is ${(p / 10).toFixed(2)} cents per kWh, times ${kwh} kWh.`,
        `${cost.toFixed(2)} EUR: ${kwh} kWh at ${(p / 10).toFixed(2)} cents per kWh (${eur(p)}).`,
        `${(cost * 10).toFixed(2)} EUR: ${kwh} kWh at ${p.toFixed(2)} cents per kWh (${eur(p)}).`, { price: p, kwh });
      } else {
        const [t, p] = pick.one(list.filter(([, x]) => x.length === 4 && Math.abs(x[0] - mean(x)) > 12));
        const h = local(t).hour;
        const m = mean(p);
        add(kind, zone, t, url, pick.one([
          `Day-ahead prices in ${z} have been set per quarter hour since October 2025. What was the average price of the four quarters from ${span(h)} local time on ${longDay(day)}, in EUR/MWh? Data: ${url}`,
          `A plant in ${z} ran evenly from ${span(h)} local time on ${longDay(day)}. Which average day-ahead price in EUR/MWh applies to its output over that hour? Data: ${url}`]),
        `${eur(m)}. The four quarter-hour prices were ${p.map((x) => x.toFixed(2)).join(', ')}, and the hour is their average.`,
        `${eur(m)}, the average of ${p.map((x) => x.toFixed(2)).join(', ')}.`,
        `${eur(p[0])}, the price set at ${pad(h)} for the hour.`, { price: m, quarters: p });
      }
      taken.add(day);
    }
  }
  // The night when the clocks go back has the hour 02:00 to 03:00 twice.
  const back = ['2023-10-29', '2024-10-27'].flatMap((d) => zones.map((z) => [d, z] as [string, string]));
  for (const [day, zone] of pick.mix(back)) {
    if (count('hour that happens twice') >= Math.min(share, 10)) break;
    const { by, url } = await hours(zone, day);
    const twice = [...by].filter(([t]) => local(t).day === day && local(t).hour === 2).sort((a, b) => a[0] - b[0]);
    if (twice.length !== 2 || Math.abs(twice[0][1][0] - twice[1][1][0]) < 0.5) continue;
    const later = pick.below(2) === 1;
    const [t, [p]] = twice[later ? 1 : 0];
    const wrong = twice[later ? 0 : 1][1][0];
    add('hour that happens twice', zone, t, url, `On ${longDay(day)} the clocks in ${ZONES[zone].name} went back, so 02:00 to 03:00 came twice. What was the day-ahead price in EUR/MWh of the ${later ? 'second one, in winter time (UTC+1)' : 'first one, in summer time (UTC+2)'}? Data: ${url}`,
      `${eur(p)}. That is the hour that began at ${new Date(t * 1000).toISOString().slice(11, 16)} UTC. The other 02:00 hour of that night cost ${eur(wrong)}.`,
      `${eur(p)}, for the ${later ? 'second' : 'first'} of the two hours.`,
      `${eur(wrong)}, for the ${later ? 'second' : 'first'} of the two hours.`, { price: p });
  }
  return out;
}
export const mean = (p: number[]) => p.reduce((a, b) => a + b, 0) / p.length;

/** The price of one hour from a public service that is not SMARD: aWATTar for Germany, and the open price files for Sweden and Denmark. Since October 2025 the mean of four quarters. */
export async function other(zone: string, unix: number): Promise<number | null> {
  if (zone === 'DE-LU') {
    const r = await get<{ data: { start_timestamp: number; marketprice: number }[] }>(`https://api.awattar.de/v1/marketdata?start=${unix * 1000}&end=${(unix + 3600) * 1000}`);
    const p = r?.data.filter((x) => x.start_timestamp >= unix * 1000 && x.start_timestamp < (unix + 3600) * 1000).map((x) => x.marketprice);
    return p?.length === 1 || p?.length === 4 ? mean(p) : null;
  }
  const [y, m, d] = local(unix).day.split('-');
  const host = zone === 'SE4' ? 'www.elprisetjustnu.se' : 'www.elprisenligenu.dk';
  const r = await get<{ EUR_per_kWh: number; time_start: string }[]>(`https://${host}/api/v1/prices/${y}/${m}-${d}_${zone}.json`);
  const p = r?.filter((x) => Math.floor(Date.parse(x.time_start) / 3.6e6) === unix / 3600).map((x) => x.EUR_per_kWh * 1000);
  return p?.length === (unix * 1000 >= Date.UTC(2025, 8, 30, 22) ? 4 : 1) ? mean(p) : null;
}
export async function second(c: Case) {
  const { zone, unix, price, pair, pairPrice } = c.facts as { zone: string; unix: number; price: number; pair?: string; pairPrice?: number };
  const mine = [[zone, price], ...(pair ? [[pair, pairPrice!]] : [])] as [string, number][];
  const theirs = await Promise.all(mine.map(([z]) => other(z, unix)));
  if (theirs.some((x) => x === null)) return { agrees: null, note: 'not held by the second source' };
  return { agrees: mine.every(([, p], i) => Math.abs(p - theirs[i]!) < 0.011), note: `Second source: ${theirs.map((x) => x!.toFixed(2)).join(', ')}` };
}
export default { intent: 'GRID_POWER_PRICE_GENERAL', make, second } satisfies Field;
