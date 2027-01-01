import { InputError, UpstreamError, clean, type Answer } from './errors.ts';
import { grab, grabJson, round } from './get.ts';
import { hourIn, hourSaid } from './asked.ts';
import { localDay, moment } from './place.ts';
import { cached, type Open } from './price.ts';

const HOUR = 3600_000;
type Zone = { grid: 'CAISO' | 'NYISO' | 'Europe' | 'GB'; id: string; label: string; zone: string };
const HUBS: [RegExp, string][] = [[/\bnp[\s-]?15\b|northern california/i, 'NP15'], [/\bsp[\s-]?15\b|southern california/i, 'SP15'], [/\bzp[\s-]?26\b|central california/i, 'ZP26']];
const NY: [RegExp, string][] = [[/\bn\.?y\.?c\b|new york city|\bzone j\b/i, 'N.Y.C.'], [/long ?island|\blongil\b|\bzone k\b/i, 'LONGIL'], [/hud(son)? ?v(alley|l)|\bzone g\b/i, 'HUD VL'], [/mhk ?vl|mohawk|\bzone e\b/i, 'MHK VL'], [/\bcapitl\b|capital|\bzone f\b/i, 'CAPITL'], [/\bcentrl\b|\bzone c\b/i, 'CENTRL'], [/dunwod|\bzone i\b/i, 'DUNWOD'], [/genese|\bzone b\b/i, 'GENESE'], [/millwd|millwood|\bzone h\b/i, 'MILLWD'], [/\bnorth\b|\bzone d\b/i, 'NORTH'], [/\bwest\b|\bzone a\b/i, 'WEST']];
/** The price zones of Sweden and Norway, each with the city that names it. */
const NORDIC: Record<string, [string, string]> = { SE1: ['lule[aå]', 'northern Sweden (Luleå)'], SE2: ['sundsvall', 'the middle north of Sweden (Sundsvall)'], SE3: ['stockholm', 'middle Sweden (Stockholm)'], SE4: ['malm[oö]', 'southern Sweden (Malmö)'], NO1: ['oslo', 'eastern Norway (Oslo)'], NO2: ['kristiansand', 'southern Norway (Kristiansand)'], NO3: ['trondheim', 'middle Norway (Trondheim)'], NO4: ['troms[oø]', 'northern Norway (Tromsø)'], NO5: ['bergen', 'western Norway (Bergen)'] };
/** A code of two letters counts only when it stands alone: "be" and "at" are also words. */
const EU: [string, RegExp, string, string][] = [['DE-LU', /\bde[-_/ ]?lu\b|german/i, 'Germany and Luxembourg', 'Europe/Berlin'], ['FR', /france|french/i, 'France', 'Europe/Paris'], ['BE', /belgi/i, 'Belgium', 'Europe/Brussels'], ['NL', /netherlands|dutch/i, 'the Netherlands', 'Europe/Amsterdam'], ['AT', /austria/i, 'Austria', 'Europe/Vienna'], ['CH', /switzerland|swiss/i, 'Switzerland', 'Europe/Zurich'], ['PL', /poland|polish/i, 'Poland', 'Europe/Warsaw'], ['CZ', /czech/i, 'the Czech Republic', 'Europe/Prague'], ['DK1', /\bdk[-_ ]?1\b/i, 'western Denmark', 'Europe/Copenhagen'], ['DK2', /\bdk[-_ ]?2\b/i, 'eastern Denmark', 'Europe/Copenhagen'], ['IT-North', /ital.*north|north.*ital|\bit[-_ ]north\b/i, 'northern Italy', 'Europe/Rome'], ['HU', /hungar/i, 'Hungary', 'Europe/Budapest'], ['SI', /sloveni/i, 'Slovenia', 'Europe/Ljubljana'], ...Object.entries(NORDIC).map(([id, [names, label]]): [string, RegExp, string, string] => [id, new RegExp(`\\b${id.slice(0, 2)}[-_ ]?${id[2]}\\b|\\b(?:${names})(?!\\p{L})(?!\\s*,\\s*(?!(?:sweden|sverige|norway|norge|se|no)\\b)\\p{L})`, 'iu'), label, id.startsWith('SE') ? 'Europe/Stockholm' : 'Europe/Oslo'])];

export function zone(text: string): Zone | null {
  const t = clean(text, 300);
  const raw = /\b[A-Z0-9]+(?:_[A-Z0-9]+)+(?:-[A-Z]+)?\b/.exec(t.toUpperCase())?.[0];
  const pt = 'America/Los_Angeles';
  if (/ercot|\bpjm\b|\bmiso\b|iso-?ne|\bspp\b|texas|\b(HB|LZ)_/i.test(t)) return null;
  if (raw && !/^(NO|SE|DK|DE)_/.test(raw)) { const hub = /^(?:TH_|DLAP_)/.test(raw) ? raw : /^(?:CAISO_)?(NP15|SP15|ZP26)(?:_(?:GEN|HUB))?$/.exec(raw)?.[1]; return { grid: 'CAISO', id: hub && !hub.includes('_') ? `TH_${hub}_GEN-APND` : raw, label: hub && !hub.includes('_') ? `${hub} hub` : raw, zone: pt }; }
  const hub = HUBS.find(([r]) => r.test(t));
  if (hub) return { grid: 'CAISO', id: `TH_${hub[1]}_GEN-APND`, label: `${hub[1]} hub`, zone: pt };
  if (!/northern ireland|belfast|derry|ulster|\bsem\b|new (?:britain|england|south wales)|\d ?gb\b|\b(?:usa?|united states|connecticut)\b|,\s*(?!(?:the )?(?:uk|gb|united kingdom|great britain|england|scotland|wales)\b)[a-z]/i.test(t) && /\bG\.?B\b|\bU\.?K\b|\b(?:britain|united kingdom|england|scotland|wales)\b/i.test(t)) return { grid: 'GB', id: 'GB', label: 'Great Britain', zone: 'Europe/London' };
  const code = /^(?:(?:bidding )?zone )?([a-z]{2})(?: (?:bidding )?zone)?$/i.exec(t)?.[1].toUpperCase();
  const eu = EU.find(([id, r]) => r.test(t) || id === code || (code === 'DE' && id === 'DE-LU'));
  if (eu) return { grid: 'Europe', id: eu[0], label: eu[2], zone: eu[3] };
  const ny = NY.find(([r]) => r.test(t));
  if (ny && (/nyiso|new york|\bny\b|\bzone [a-k]\b/i.test(t) || t.replace(/\W/g, '').toUpperCase() === ny[1].replace(/\W/g, ''))) return { grid: 'NYISO', id: ny[1], label: `zone ${ny[1]}`, zone: 'America/New_York' };
  return null;
}

export function daySaid(text: string, zone: string, now: number): string | null {
  const t = text.toLowerCase(), day = /\b(yesterday|today|tomorrow)\b/.exec(t)?.[1], clock = /\b(noon|midday)\b|\b(1[0-2]|0?[1-9])(?::([0-5]\d))?\s?([ap])\.?m\b|\b([01]?\d|2[0-3]):([0-5]\d)\b/.exec(t);
  // Another zone, a range of hours or an offset is more than this reads.
  if (/\b(?:e[sd]?t|c[sd]t|m[sd]t|p[sd]t|bst|cest?|jst|ist)\b|\b(?:utc|gmt)\s*[+-]|\bfrom\s+\d|\bbetween\s+\d|\d\s*(?:-|to|until)\s*\d/.test(t.replace(/\d{4}-\d\d-\d\d/g, ' '))) return null;
  if (!day || !clock || /\b\d{4}-\d\d-\d\d\b/.test(t)) return null;
  const utc = /\b(?:utc|gmt)\b/.test(t), base = localDay(now, utc ? 'UTC' : zone), date = new Date(Date.parse(base) + { yesterday: -1, today: 0, tomorrow: 1 }[day]! * 86_400_000).toISOString().slice(0, 10);
  const hour = clock[1] ? 12 : clock[2] ? Number(clock[2]) % 12 + (clock[4] === 'p' ? 12 : 0) : Number(clock[5]);
  return `${date}T${String(hour).padStart(2, '0')}:${clock[3] ?? clock[6] ?? '00'}${utc ? 'Z' : ''}`;
}
/** The start of the interval. A clock time without a zone is taken as the time of the market, and the answer says so. */
export function start(text: string, z: string): { ms: number; assumed: boolean } {
  const t = clean(text, 300);
  const m = /(\d{4}-\d{2}-\d{2})(?:[T\s]+(\d{1,2})(?::(\d{2}))?(?::\d{2}(?:\.\d+)?)?\s*(Z|UTC|GMT|[+-]\d{2}:?\d{2})?)?/i.exec(t);
  if (!m || Number.isNaN(Date.parse(m[1])) || new Date(m[1]).toISOString().slice(0, 10) !== m[1]) throw new InputError('Give "interval_start" as a date and time, for example 2026-12-28T17:00:00Z.');
  if (!m[2]) throw new InputError('Give the hour too, for example 2026-12-28T17:00:00Z. The price changes every hour.');
  if (/\b\d{1,2}(:\d{2})? ?[ap]\.?m\b/i.test(t) || /^\s*([+-]\d|[A-Z]{2,4}\b)/.test(t.slice(m.index + m[0].length))) throw new InputError('Give the time with 24 hours, and the time zone as Z or +01:00, for example 2026-12-28T17:00:00Z.');
  const h = Number(m[2]), min = Number(m[3] ?? 0);
  if (h > 23 || min > 59) throw new InputError('This is not a time of the day.');
  const clock = `${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}:00`;
  if (!m[4]) {
    const ms = moment(m[1], clock, z);
    const shows = (x: number) => new Intl.DateTimeFormat('en-GB', { timeZone: z, hourCycle: 'h23', hour: '2-digit', minute: '2-digit' }).format(x) === clock.slice(0, 5) && localDay(x, z) === m[1];
    if (!shows(ms) || shows(ms + HOUR) || shows(ms - HOUR)) throw new InputError('On this day the clock changes, and this local time comes twice or not at all. Give the time in UTC.');
    return { ms, assumed: true };
  }
  const off = /^[+-]/.test(m[4]) ? `${m[4].slice(0, 3)}:${m[4].slice(-2)}` : 'Z';
  const ms = Date.parse(`${m[1]}T${clock}${off}`);
  if (Number.isNaN(ms)) throw new InputError('This is not a time zone.');
  return { ms, assumed: false };
}

/** One named file of a ZIP archive with many files: the month archive of NYISO holds one CSV for each day. Null when it is not inside. */
export async function unzipNamed(b: Uint8Array, name: string): Promise<string | null> {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength); let e = b.length - 22;
  while (e >= 0 && v.getUint32(e, true) !== 0x06054b50) e--;
  if (e < 0) throw new UpstreamError('not a ZIP archive');
  for (let c = v.getUint32(e + 16, true), n = v.getUint16(e + 10, true); n > 0 && c + 46 <= b.length && v.getUint32(c, true) === 0x02014b50; n--) {
    const len = v.getUint16(c + 28, true), file = new TextDecoder().decode(b.subarray(c + 46, c + 46 + len));
    if (file.endsWith(name)) { const method = v.getUint16(c + 10, true), size = v.getUint32(c + 20, true), at = v.getUint32(c + 42, true), from = at + 30 + v.getUint16(at + 26, true) + v.getUint16(at + 28, true), data = b.slice(from, from + size); return method === 0 ? new TextDecoder().decode(data) : new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).text(); }
    c += 46 + len + v.getUint16(c + 30, true) + v.getUint16(c + 32, true);
  }
  return null;
}
/** The first file of a ZIP archive. */
export async function unzip(b: Uint8Array): Promise<string> {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  let e = b.length - 22;
  while (e >= 0 && v.getUint32(e, true) !== 0x06054b50) e--;
  if (e < 0) throw new UpstreamError('CAISO: not a ZIP archive');
  const c = v.getUint32(e + 16, true);
  const method = v.getUint16(c + 10, true), size = v.getUint32(c + 20, true), at = v.getUint32(c + 42, true);
  const from = at + 30 + v.getUint16(at + 26, true) + v.getUint16(at + 28, true);
  const data = b.slice(from, from + size);
  if (method === 0) return new TextDecoder().decode(data);
  return new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).text();
}

type Prices = { at: number; price: number | null }[];
/** An empty field is not a price of 0. */
const amount = (s: string | undefined) => { const n = s?.trim() ? Number(s) : NaN; if (!Number.isFinite(n)) throw new UpstreamError('a price is empty'); return n; };
const next = (day: string) => new Date(Date.parse(day) + 24 * HOUR).toISOString().slice(0, 10);
async function california(id: string, day: string, z: string): Promise<Prices> {
  const f = (ms: number) => `${new Date(ms).toISOString().slice(0, 16).replace(/-/g, '')}-0000`;
  const a = moment(day, '00:00:00', z), b = moment(next(day), '00:00:00', z);
  const res = await grab(`https://oasis.caiso.com/oasisapi/SingleZip?queryname=PRC_LMP&version=12&startdatetime=${f(a)}&enddatetime=${f(b)}&market_run_id=DAM&node=${encodeURIComponent(id)}&resultformat=6`, {}, 30, 4, 5500); // it takes one question every 5 seconds
  if (!res) throw new UpstreamError('CAISO: HTTP 404');
  const text = await unzip(new Uint8Array(await res.arrayBuffer()));
  if (text.startsWith('<?xml')) { if (/<m:ERR_CODE>1000</.test(text)) return []; throw new UpstreamError(`CAISO: ${/<m:ERR_DESC>([^<]{0,80})/.exec(text)?.[1] ?? 'error'}`); }
  const [head, ...rows] = text.trim().split(/\r?\n/).map((l) => l.split(','));
  const c = (n: string) => { const i = head.indexOf(n); if (i < 0) throw new UpstreamError(`CAISO: no column ${n}`); return i; };
  const [s, k, p] = [c('INTERVALSTARTTIME_GMT'), c('LMP_TYPE'), c('MW')];
  return rows.filter((r) => r[k] === 'LMP').map((r) => ({ at: Date.parse(r[s].replace(/-00:00$/, 'Z')), price: amount(r[p]) }));
}
async function newYork(id: string, day: string, z: string): Promise<Prices> {
  const file = `${day.replace(/-/g, '')}damlbmp_zone.csv`, res = await grab(`https://mis.nyiso.com/public/csv/damlbmp/${file}`, {}, 20);
  // NYISO keeps single days for a short time. Older days are in its archive of the month, at the same place.
  const old = res ? null : await grab(`https://mis.nyiso.com/public/csv/damlbmp/${day.slice(0, 7).replace('-', '')}01damlbmp_zone_csv.zip`, {}, 25), csv = res ? await res.text() : old ? await unzipNamed(new Uint8Array(await old.arrayBuffer()), file) : null;
  if (!csv) return [];
  const first = moment(day, '00:00:00', z);
  // The file has local times. The place in the list also works on the day when a clock hour comes twice.
  return csv.trim().split(/\r?\n/).slice(1).map((l) => l.replace(/"/g, '').split(',')).filter((r) => r[1] === id).map((r, i) => {
    const at = first + i * HOUR;
    const clock = new Intl.DateTimeFormat('en-GB', { timeZone: z, hourCycle: 'h23', hour: '2-digit', minute: '2-digit' }).format(at);
    if (r[0].slice(11, 16) !== clock) throw new UpstreamError('NYISO: an hour is missing');
    return { at, price: amount(r[3]) };
  });
}
/** Great Britain has one price for the whole country. This is the index of its short-term trades, for each half hour. */
async function britain(day: string, z: string): Promise<Prices> {
  const f = (ms: number) => new Date(ms).toISOString().slice(0, 16) + 'Z';
  const r = await grabJson<{ data: { startTime: string; dataProvider: string; price: number; volume: number }[] }>(`https://data.elexon.co.uk/bmrs/api/v1/balancing/pricing/market-index?from=${f(moment(day, '00:00:00', z))}&to=${f(moment(next(day), '00:00:00', z) - HOUR / 2)}&dataProviders=APXMIDP`, {}, 12);
  if (!Array.isArray(r?.data)) throw new UpstreamError('Elexon: no list');
  // A volume of 0 means that nothing was traded, or too little for an index. Then the 0 in the price field is not a price.
  return r.data.filter((x) => x.dataProvider === 'APXMIDP').map((x) => ({ at: Date.parse(x.startTime), price: x.volume > 0 && Number.isFinite(x.price) ? x.price : null })).sort((a, b) => a.at - b.at);
}
class Closed extends Error {}
/** The numbers of the price series at the German regulator. Southern Sweden is missing, because the public description gives no clear number for it. */
const SMARD: Record<string, number> = { 'DE-LU': 4169, AT: 4170, BE: 4996, NO2: 4997, DK1: 252, DK2: 253, FR: 254, 'IT-North': 255, NL: 256, PL: 257, CH: 259, SI: 260, CZ: 261, HU: 262 };
/** The German regulator has the same prices for its own zone and its neighbours (CC BY 4.0), one file for each week. */
async function smard(id: number, day: string): Promise<Prices> {
  const at = `https://www.smard.de/app/chart_data/${id}/DE`, from = moment(day, '00:00:00', 'Europe/Berlin');
  const weeks = (await grabJson<{ timestamps: number[] }>(`${at}/index_quarterhour.json`, {}, 8))?.timestamps;
  if (!Array.isArray(weeks)) throw new UpstreamError('SMARD: no list of weeks');
  const week = Math.max(...weeks.filter((t) => t <= from));
  if (!Number.isFinite(week)) return [];
  const r = await grabJson<{ series: [number, number | null][] }>(`${at}/${id}_DE_quarterhour_${week}.json`, {}, 8);
  if (!Array.isArray(r?.series)) throw new UpstreamError('SMARD: no prices');
  return r.series.filter(([t]) => localDay(t, 'Europe/Berlin') === day).map(([t, price]) => ({ at: t, price: typeof price === 'number' ? price : null }));
}
const site = (id: string) => (id.startsWith('SE') ? 'www.elprisetjustnu.se' : 'www.hvakosterstrommen.no');
/** Two sites give the day-ahead prices of Sweden and Norway to everybody, for any use. The numbers are euros for a kWh, without tax. */
async function nordic(id: string, day: string): Promise<Prices> {
  const r = await grabJson<{ EUR_per_kWh?: number; time_start?: string }[]>(`https://${site(id)}/api/v1/prices/${day.slice(0, 4)}/${day.slice(5)}_${id}.json`, {}, 8, 2, 500, true);
  return (r ?? []).flatMap((x) => { const at = Date.parse(x.time_start ?? ''); return Number.isFinite(at) ? [{ at, price: typeof x.EUR_per_kWh === 'number' ? round(x.EUR_per_kWh * 1000, 2) : null }] : []; });
}
async function europe(id: string, day: string): Promise<Prices> {
  if (Object.hasOwn(NORDIC, id)) return nordic(id, day);
  // Energy-Charts can hang for minutes. Then the answer comes from the source behind it, where we know one.
  const other = SMARD[id];
  if (!other) return energyCharts(id, day);
  const first = await energyCharts(id, day).catch((e) => { if (e instanceof Closed) throw e; return []; });
  if (first.length && first.every((x) => x.price !== null)) return first;
  // A list with a hole is still better than nothing.
  const second = await smard(other, day).catch((e) => { if (first.length) return []; throw e; });
  return second.some((x) => x.price !== null) || !first.length ? second : first;
}
async function energyCharts(id: string, day: string): Promise<Prices> {
  const r = await grabJson<{ license_info: string; unix_seconds: number[]; price: (number | null)[]; unit: string }>(`https://api.energy-charts.info/price?bzn=${id}&start=${day}&end=${day}`, {}, SMARD[id] ? 5 : 9, SMARD[id] ? 1 : 2, 1000);
  if (!r) return [];
  if (!Array.isArray(r.unix_seconds) || !Array.isArray(r.price) || r.price.length !== r.unix_seconds.length) throw new UpstreamError('energy-charts: no list');
  if (!r.unix_seconds.length) return [];
  if (!/CC BY 4\.0/.test(r.license_info)) throw new Closed();
  if (r.unit.replace(/\s/g, '') !== 'EUR/MWh') throw new UpstreamError('energy-charts: another unit');
  return r.unix_seconds.map((s, i) => ({ at: s * 1000, price: typeof r.price[i] === 'number' ? r.price[i]! : null }));
}

const STAMP = /\d{4}-\d{2}-\d{2}[T\s]+\d{1,2}(?::\d{2}){0,2}(?:\.\d+)?\s*(?:Z\b|UTC\b|GMT\b|[+-]\d{2}:?\d{2})?(?!:?\d)(?!\s*[ap]\.?m\b)/i;
export async function power(q: { node_or_zone: string; interval_start: string; question?: string }, open: Open = new Map(), now = Date.now()): Promise<Answer> {
  if (!clean(q.node_or_zone)) throw new InputError('Give "node_or_zone", for example TH_NP15_GEN-APND, NYISO N.Y.C. or DE-LU.');
  const z = zone(q.node_or_zone) ?? (q.question ? zone(q.question) : null);
  const none = { lmp_usd_per_mwh: null, price_per_mwh: null, currency: null, market: 'day-ahead', as_of: new Date(now).toISOString() };
  if (!z) return { status: 'not_covered', node_or_zone: clean(q.node_or_zone), interval_start: null, ...none, answer: `"${clean(q.node_or_zone, 60)}" is not a place that we read. We read California (CAISO nodes, hubs NP15, SP15, ZP26), New York (NYISO zones), Great Britain, Sweden, Norway and some other European bidding zones. We do not give the price of a nearby market in its place.` };
  // A full time anywhere in what was sent is the hour that is asked: "for the hour beginning 2026-12-15T14:00:00-05:00".
  const stamp = [q.interval_start, q.question ?? '', q.node_or_zone].map((t) => STAMP.exec(t)?.[0]).find(Boolean) ?? hourSaid(q.question ?? '');
  // "yesterday at noon" and "tomorrow at 6 pm" are days of the market.
  const said = stamp ? null : daySaid(`${q.interval_start} ${q.question ?? ''}`, z.zone, now);
  const h = said ? { text: said, taken: false } : stamp ? { text: stamp, taken: false } : hourIn(q.interval_start || q.node_or_zone, z.zone, now), s = start(h.text, z.zone);
  const day = localDay(s.ms, z.zone);
  const at = new Date(s.ms).toISOString();
  const gb = z.grid === 'GB', kind = gb ? 'market index' : 'day-ahead';
  if (gb) none.market = 'short-term market index';
  const base = { node_or_zone: z.id, interval_start: at, market_day: day };
  const say = `${z.grid === 'Europe' || gb ? '' : `${z.grid} `}${z.label}`;
  // The market sets a day on the day before.
  let all: Prices = [];
  if (day <= localDay(now + 24 * HOUR, z.zone)) try { all = await cached(open, `power ${z.id} ${day}`, (p: Prices) => (p.length && !(gb && day >= localDay(now - 6 * HOUR, z.zone)) ? 3600 : 120), () => z.grid === 'CAISO' ? california(z.id, day, z.zone) : z.grid === 'NYISO' ? newYork(z.id, day, z.zone) : gb ? britain(day, z.zone) : europe(z.id, day)); } catch (e) {
    if (e instanceof Closed) return { status: 'not_licensed', ...base, ...none, answer: `The price for ${say} is not open data, so we do not repeat it.` };
    if (e instanceof UpstreamError) return { status: 'source_unavailable', ...base, ...none, answer: `We could not read the price for ${say} at ${at}: the source did not give a usable answer. This does not mean that there is no price. Nothing is estimated here. Ask again in a few minutes.` };
    throw e;
  }
  // The shortest gap between two prices is the length of one interval.
  const step = gb ? HOUR / 2 : z.grid !== 'Europe' ? HOUR : all.slice(1).reduce((m, x, i) => Math.min(m, x.at - all[i].at), HOUR);
  const hit = all.find((x) => s.ms >= x.at && s.ms < x.at + step);
  if (!hit || hit.price === null) {
    const late = gb ? !hit && s.ms > now - 6 * HOUR : s.ms > now && all.every((x) => x.price === null);
    return { status: late ? 'not_published_yet' : 'no_price', ...base, ...none, answer: late && !gb ? `Not published yet: ${say} has no day-ahead price for ${at}. Day-ahead prices come out on the day before delivery${day > localDay(now + 24 * HOUR, z.zone) ? `, and the last day that can be published now is ${localDay(now + 24 * HOUR, z.zone)}` : ''}. We do not guess it, and we give no forecast or price of another day in its place.` : `We found no ${kind} price for ${say} at ${at}${gb && hit ? '. Too little was traded for an index in this half hour.' : late && gb ? '. This index is made from trades close to delivery, so it is not published yet. We do not guess it.' : late ? '. The market sets the prices one day before, so it is not published yet. We do not guess it.' : z.grid === 'CAISO' ? '. The public data gave no row for it, which does not show that no price exists: the node name may be another one there, or no longer used.' : ' in the public data.'}` };
  }
  const usd = z.grid === 'CAISO' || z.grid === 'NYISO', price = round(hit.price, 5);
  const hour = Math.floor(hit.at / HOUR) * HOUR, four = all.filter((x) => x.at >= hour && x.at < hour + HOUR);
  // "between 08:00 and 09:00" asks for the hour, and the market has four prices in it.
  const span = /\b(\d{1,2}):00\s*(?:and|to|until|-|–)\s*(\d{1,2}):00\b/.exec(`${q.interval_start} ${q.question ?? ''}`), whole = !!span && (Number(span[1]) + 1) % 24 === Number(span[2]) % 24;
  const mean = step < HOUR && four.length === HOUR / step && four.every((x) => x.price !== null) ? round(four.reduce((a, x) => a + x.price!, 0) / four.length, 2) : null;
  return {
    status: 'published', ...base, interval_start: new Date(hit.at).toISOString(), interval_minutes: step / 60000, lmp_usd_per_mwh: usd ? price : null, price_per_mwh: price, hour_average_per_mwh: mean, currency: usd ? 'USD' : gb ? 'GBP' : 'EUR', market: none.market, as_of: none.as_of,
    source: gb ? `Contains BMRS data © Elexon Limited copyright and database right ${at.slice(0, 4)}. Licence: https://www.elexon.co.uk/bsc/data/balancing-mechanism-reporting-agent/copyright-licence-bmrs-data/` : z.grid === 'CAISO' ? 'California ISO, OASIS' : z.grid === 'NYISO' ? 'New York ISO' : Object.hasOwn(NORDIC, z.id) ? `Prices from ${z.id.startsWith('SE') ? 'Elpriset just nu.se' : 'Hva koster strømmen.no'}` : SMARD[z.id] ? 'Bundesnetzagentur | SMARD.de (CC BY 4.0), read there or through Energy-Charts' : 'Energy-Charts, from Bundesnetzagentur SMARD.de (CC BY 4.0)',
    answer: `${mean !== null && whole ? `${mean} ${usd ? 'US dollars' : gb ? 'pounds' : 'euros'} per MWh is the ${gb ? 'market index' : 'day-ahead'} price for ${say} over the full hour from ${new Date(hour).toISOString()}. ` : ''}${gb ? 'Market index' : 'Day-ahead'} price for ${say}, the ${step / 60000} minutes from ${new Date(hit.at).toISOString()}: ${price} ${usd ? 'US dollars' : gb ? 'pounds' : 'euros'} per MWh.${mean === null ? '' : ` The average of that full hour is ${mean}, the plain mean of its ${four.length} prices (${four.map((x) => round(x.price!, 2)).join(', ')}).`}${h.taken ? ' You gave no hour, so we took the hour of the clock now. The price changes every hour.' : s.assumed ? ` You gave no time zone, so we took ${z.zone}, the time of this market.` : ''}${usd ? '' : ` It is in ${gb ? 'pounds' : 'euros'}: we did not turn it into dollars.`}${price < 0 ? ' The price is below zero: a producer pays to deliver.' : ''} ${gb ? 'This is the average of short-term trades for that half hour (Elexon, from the APX exchange), not the day-ahead auction. Great Britain has no separate prices by node.' : `This is the price set one day before, not the real-time price.${z.grid === 'NYISO' ? ' Source: the day-ahead market file of the New York ISO (mis.nyiso.com).' : z.grid === 'CAISO' ? ' Source: OASIS of the California ISO.' : SMARD[z.id] ? ' Source: the result of the European day-ahead auction, as the Bundesnetzagentur publishes it on SMARD.de.' : ' Source: the result of the European day-ahead auction.'}`} It is not what a household pays.`,
  };
}
