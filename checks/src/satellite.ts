import { InputError, UpstreamError, clean, type Answer } from './errors.ts';
import { grab, grabJson, list, round } from './get.ts';
import { locate, UnknownPlace, which, type Cities, type Place } from './place.ts';
import { type Open } from './price.ts';

/*
 * What the newest clear Sentinel-2 pass shows over a place. We read the pixels of the red, the near infrared and the scene map,
 * at 20 metres, and count them. Nobody looks at a picture here, so an answer is a number that anybody can compute again.
 */
const CATALOG = 'https://earth-search.aws.element84.com/v1/search', FILES = 'https://sentinel-cogs.s3.us-west-2.amazonaws.com/', DAY = 86_400_000;
type Asset = { href: string };
export type Scene = { id: string; bbox?: number[]; properties: { datetime: string; 'eo:cloud_cover'?: number; 's2:cloud_shadow_percentage'?: number; 'proj:epsg'?: number; 'proj:code'?: string; 's2:processing_baseline'?: string; 'earthsearch:boa_offset_applied'?: boolean }; assets: Record<string, Asset & { 'proj:transform'?: number[] }> };

/** Longitude and latitude to metres in one UTM zone, on WGS84 (Snyder 1987, equations 8-9 to 8-15). */
export function utm(lat: number, lon: number, epsg: number): [number, number] {
  const zone = epsg % 100, a = 6378137, e2 = 0.00669437999014, k = 0.9996, r = Math.PI / 180, p = lat * r, ep = e2 / (1 - e2);
  const dl = ((lon - (zone * 6 - 183) + 540) % 360 - 180) * r, n = a / Math.sqrt(1 - e2 * Math.sin(p) ** 2), t = Math.tan(p) ** 2, c = ep * Math.cos(p) ** 2, A = dl * Math.cos(p);
  const m = a * ((1 - e2 / 4 - 3 * e2 ** 2 / 64 - 5 * e2 ** 3 / 256) * p - (3 * e2 / 8 + 3 * e2 ** 2 / 32 + 45 * e2 ** 3 / 1024) * Math.sin(2 * p) + (15 * e2 ** 2 / 256 + 45 * e2 ** 3 / 1024) * Math.sin(4 * p) - 35 * e2 ** 3 / 3072 * Math.sin(6 * p));
  const x = k * n * (A + (1 - t + c) * A ** 3 / 6 + (5 - 18 * t + t ** 2 + 72 * c - 58 * ep) * A ** 5 / 120) + 500_000;
  const y = k * (m + n * Math.tan(p) * (A ** 2 / 2 + (5 - t + 9 * c + 4 * c ** 2) * A ** 4 / 24 + (61 - 58 * t + t ** 2 + 600 * c - 330 * ep) * A ** 6 / 720));
  return [x, y + (Math.floor(epsg / 100) === 327 ? 10_000_000 : 0)];
}

export type Bytes = (url: string, from: number, to: number) => Promise<Uint8Array>;
const range: Bytes = async (url, from, to) => {
  if (!url.startsWith(FILES)) throw new UpstreamError('a scene file at an unknown host');
  const res = await grab(url, { headers: { range: `bytes=${from}-${to}` } }, 12, 1); if (!res) throw new UpstreamError('a scene file is gone');
  // Without a partial answer the file would be 200 MB.
  if (res.status !== 206) { await res.body?.cancel(); throw new UpstreamError('the store of the scenes ignored the range'); }
  return new Uint8Array(await res.arrayBuffer());
};
/** Unpacks a tile, and stops at the size that it must have. */
async function inflate(b: Uint8Array, size: number): Promise<Uint8Array> {
  const out = new Uint8Array(size), reader = new Blob([b as BlobPart]).stream().pipeThrough(new DecompressionStream('deflate')).getReader(); let n = 0;
  try { for (;;) { const { done, value } = await reader.read(); if (done) break; if (n + value.length > size) { await reader.cancel(); n = -1; break; } out.set(value, n); n += value.length; } } catch { n = -1; }
  if (n !== size) throw new UpstreamError('a damaged scene tile'); return out;
}
type Level = { width: number; height: number; bits: number; tile: number; offsets: number[]; sizes: number[] };
/** The levels of a cloud optimized GeoTIFF whose tables are in the first bytes of the file. */
export function levels(b: Uint8Array): Level[] {
  const d = new DataView(b.buffer, b.byteOffset, b.byteLength), out: Level[] = []; if (b.length < 16 || d.getUint32(0, true) !== 0x2a4949) throw new UpstreamError('a scene file of an unknown form');
  for (let at = d.getUint32(4, true), turn = 0; at && turn < 8; turn++) {
    if (at + 2 > b.length) break;
    const n = d.getUint16(at, true), end = at + 2 + n * 12; if (end + 4 > b.length) break;
    const tag = new Map<number, number[]>(); let complete = true;
    for (let i = 0; i < n; i++) {
      const p = at + 2 + i * 12, key = d.getUint16(p, true), type = d.getUint16(p + 2, true), count = d.getUint32(p + 4, true), size = type === 3 ? 2 : 4; if (![256, 257, 258, 259, 317, 322, 323, 324, 325].includes(key) || ![3, 4].includes(type)) continue;
      const from = count * size <= 4 ? p + 8 : d.getUint32(p + 8, true); if (count > 5000 || from + count * size > b.length) { complete = false; break; }
      tag.set(key, Array.from({ length: count }, (_, k) => size === 2 ? d.getUint16(from + k * 2, true) : d.getUint32(from + k * 4, true)));
    }
    if (!complete) break;
    const one = (k: number) => tag.get(k)?.[0] ?? 0; if (one(259) !== 8 || one(317) !== 2 || one(322) !== one(323) || one(322) < 16 || one(322) > 4096 || ![8, 16].includes(one(258)) || !one(256) || !one(257)) throw new UpstreamError('a scene file with an unknown compression');
    out.push({ width: one(256), height: one(257), bits: one(258), tile: one(322), offsets: tag.get(324) ?? [], sizes: tag.get(325) ?? [] }); at = d.getUint32(end, true);
  }
  return out;
}
/** A square of pixels from one level, row by row. A pixel outside the scene is 0, which means "no data" in all three files. */
export async function crop(url: string, width: number, x0: number, y0: number, n: number, get: Bytes = range): Promise<Uint16Array> {
  const l = levels(await get(url, 0, 16_383)).find((v) => v.width === width); if (!l) throw new UpstreamError('a scene file without a 20 metre level');
  const out = new Uint16Array(n * n), across = Math.ceil(l.width / l.tile), down = Math.ceil(l.height / l.tile), jobs: Promise<void>[] = [];
  for (let ty = Math.max(0, Math.floor(y0 / l.tile)); ty <= Math.min(down - 1, Math.floor((y0 + n - 1) / l.tile)); ty++) for (let tx = Math.max(0, Math.floor(x0 / l.tile)); tx <= Math.min(across - 1, Math.floor((x0 + n - 1) / l.tile)); tx++) {
    const i = ty * across + tx, at = l.offsets[i], size = l.sizes[i]; if (!at || !size) continue; // an empty tile has no bytes
    if (size > 4_000_000) throw new UpstreamError('a scene tile that is too large');
    jobs.push((async () => {
      const t = l.tile, wide = l.bits === 16, raw = await inflate(await get(url, at, at + size - 1), t * t * (wide ? 2 : 1));
      const v = wide ? new Uint16Array(raw.buffer, raw.byteOffset, t * t) : raw, mask = wide ? 0xffff : 0xff;
      for (let y = Math.max(0, y0 - ty * t); y < Math.min(t, y0 + n - ty * t); y++) {
        // Each value is the difference from its left neighbour.
        let sum = 0; const last = Math.min(t, x0 + n - tx * t);
        for (let x = 0; x < last; x++) { sum = (sum + v[y * t + x]!) & mask; const cx = tx * t + x - x0; if (cx >= 0) out[(ty * t + y - y0) * n + cx] = sum; }
      }
    })());
  }
  await Promise.all(jobs); return out;
}

export type Counts = { valid: number; hidden: number; ndvi: number | null; dense: number; plants: number; water: number; snow: number; bare: number };
type Pixels = { map: Uint16Array; red: Uint16Array; nir: Uint16Array; minus: number };
type Look = Counts & { id: string; date: string; pixels: Pixels };
const seen = (m: number) => m > 1 && m !== 3 && !(m >= 8 && m <= 10), wet = (m: number) => m === 6 || m === 11;
/** No value for an index: a missing pixel, or no light in both bands. */
const dark = (p: Pixels, i: number) => !p.red[i] || !p.nir[i] || (p.red[i]! <= p.minus && p.nir[i]! <= p.minus);
/** Counts two passes over the same pixels: only what both show, and the vegetation index only where both show land. */
export function same(a: Pixels, b: Pixels): { now: Counts; then: Counts; shared: number } {
  const x = Uint16Array.from(a.map), y = Uint16Array.from(b.map), ar = Uint16Array.from(a.red), br = Uint16Array.from(b.red); let both = 0;
  for (let i = 0; i < x.length; i++) { if (!seen(x[i]!) || !seen(y[i]!)) { x[i] = 0; y[i] = 0; } else { both++; if (wet(x[i]!) || wet(y[i]!) || dark(a, i) || dark(b, i)) { ar[i] = 0; br[i] = 0; } } }
  return { now: count(x, ar, a.nir, a.minus), then: count(y, br, b.nir, b.minus), shared: round(both / x.length * 100) };
}
/** Counts the pixels. The scene map names cloud, shadow, water and snow; the vegetation index is only for land that is not hidden. */
export function count(map: Uint16Array, red: Uint16Array, nir: Uint16Array, minus: number): Counts {
  let read = 0, hidden = 0, water = 0, snow = 0, bare = 0, dense = 0, plants = 0, sum = 0, land = 0;
  for (let i = 0; i < map.length; i++) {
    const m = map[i]!; if (m === 0 || m === 1) continue; read++;
    if (m === 3 || (m >= 8 && m <= 10)) { hidden++; continue; }
    if (m === 6) { water++; continue; } if (m === 11) { snow++; continue; } if (m === 5) bare++; if (m === 4) plants++;
    if (!red[i] || !nir[i]) continue;
    const r = Math.max(0, red[i]! - minus), n = Math.max(0, nir[i]! - minus); if (r + n === 0) continue;
    const v = (n - r) / (n + r); sum += v; land++; if (v >= 0.5) dense++;
  }
  const clear = read - hidden, share = (k: number, of = clear) => of ? round(k / of * 100) : 0;
  return { valid: round(read / map.length * 100), hidden: read ? round(hidden / read * 100) : 100, ndvi: land >= Math.max(20, map.length * 0.05) ? round(sum / land, 3) : null, dense: share(dense), plants: share(plants), water: share(water), snow: share(snow), bare: share(bare) };
}

const epsgOf = (s: Scene) => s.properties['proj:epsg'] ?? Number(s.properties['proj:code']?.split(':')[1]);
export type Search = (body: unknown) => Promise<Scene[]>;
const search: Search = async (body) => (await grabJson<{ features?: Scene[] }>(CATALOG, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }, 12))?.features ?? [];

/** The corners of a box in a text: west, south, east, north, as GeoJSON writes them. */
export function box(s: string): { lat: number; lon: number; km: number } | null {
  const m = /(?<![\d.])(-?\d{1,3}(?:\.\d+)?)\s*,\s*(-?\d{1,3}(?:\.\d+)?)\s*,\s*(-?\d{1,3}(?:\.\d+)?)\s*,\s*(-?\d{1,3}(?:\.\d+)?)(?![\d.]*\d)/.exec(s); if (!m) return null;
  const [w, so, e, n] = m.slice(1).map(Number) as [number, number, number, number]; if (e <= w || n <= so || Math.abs(w) > 180 || Math.abs(e) > 180 || Math.abs(so) > 84 || Math.abs(n) > 84) throw new InputError('Give the box as west, south, east, north in degrees.');
  const lat = (so + n) / 2; return { lat, lon: (w + e) / 2, km: Math.max((n - so) * 111.2, (e - w) * 111.2 * Math.cos(lat * Math.PI / 180)) };
}
const SEASON = 'a year earlier, in the same season';
/** Which earlier time to compare with: what the question names, else the same season a year before. */
export function before(q: string, now: number): { ms: number; words: string } {
  const m = /\b(?:since|over|in|during|within|from|for|compared (?:to|with)|than)?\s*(?:the )?(?:last|past|previous)\s+(\d{1,2}\s+)?(week|month|quarter|year|decade)s?\b|\b(\d{1,2})\s+(week|month|year)s?\s+ago\b/i.exec(q);
  if (m) { const n = Number(m[1] ?? m[3] ?? 1) || 1, u = (m[2] ?? m[4])!.toLowerCase(), days = { week: 7, month: 30, quarter: 91, year: 365, decade: 3650 }[u]! * n; return { ms: now - days * DAY, words: `${n === 1 ? 'a' : n} ${u}${n === 1 ? '' : 's'} earlier` }; }
  const month = /\b(?:since|before|than|from|in|with|to)\s+(january|february|march|april|may|june|july|august|september|october|november|december)\s+(20[12]\d)\b/i.exec(q); if (month) { const t = Date.parse(`${month[1]} 15, ${month[2]} UTC`); if (t < now - 10 * DAY) return { ms: t, words: `${month[1]} ${month[2]}` }; }
  const day = /\b(20[12]\d)-(\d\d)-(\d\d)\b/.exec(q); if (day) { const t = Date.parse(`${day[0]}T12:00:00Z`); if (t < now - 3 * DAY) return { ms: t, words: day[0] }; }
  const year = /\b(?:since|before|than|from|in|with|to)\s+(20[12]\d)\b/i.exec(q); if (year) { const t = Date.parse(`${year[1]}-${new Date(now).toISOString().slice(5, 10).replace('02-29', '02-28')}T12:00:00Z`); if (t < now - 60 * DAY) return { ms: t, words: year[1]! }; }
  return { ms: now - 365 * DAY, words: SEASON };
}
const SMALL = /\b(?:ships?|vessels?|boats?|cars?|vehicles?|trucks?|planes?|aircraft|people|crowds?|tents?|tanks?|houses?|roofs?|buildings?|construction|cranes?|roads?|bridges?|damage[ds]?|fires?|smoke|troops|containers?|solar panels?)\b/i;
const FIRST = Date.UTC(2017, 3, 1);
/** What a question can ask that these pictures cannot show, whatever the place is. */
export function limits(q: string): string[] {
  const out: string[] = [];
  if (/\b(?:were|was|are|is|any|how many|where|show|list|detect\w*)\b[^.?!]{0,40}\b(?:fires?|wildfires?|hot ?spots?)\b/i.test(q)) out.push('This service does not read the list of fires, so it cannot say if there was one: NASA FIRMS (firms.modaps.eosdis.nasa.gov) shows each hot spot of the last hours on a map.');
  if (/\b(?:hot ?spots?|thermal|fires?|flares?|flaring|strikes?|attacks?|conflict|explosions?|arson)\b/i.test(q)) out.push('A hotspot shows only that a spot was hot when the satellite passed. It does not show the cause: a gas flare, a farm fire, a wildfire, a factory and a strike can all look the same. A flare in an oil field comes back at the same point for months, so the history of that point is the first thing to check. Then a clear picture from before and after must show new damage, and a report on the ground must agree.');
  if (/\b(?:thick\w*|thinn\w*|height|elevations?|depth|volume|ice mass|mass balance)\b/i.test(q)) out.push('A picture from above does not measure thickness, height or volume. That needs a radar or laser altimeter, or two elevation models of different dates.');
  if (/\b(?:terminus|calving|(?:glacier|ice)(?:'s)? (?:front|edge|tongue)|retreat\w*|advanc\w+)\b/i.test(q)) out.push('We count the ice, snow, water and ground inside one square and do not trace the front, so we give no distance for a retreat.');
  return out;
}
/** A period that the question names with two dates. */
export function period(q: string, now: number): { from: number; to: number } | null {
  const m = /\b(20[12]\d-\d\d-\d\d)(?:T[\d:.]+Z?)?\s*(?:to|and|until|through|\/|\.\.|–|-)\s*(20[12]\d-\d\d-\d\d)(?![\d-])/i.exec(q); if (!m) return null;
  const [from, last] = [Date.parse(`${m[1]}T00:00:00Z`), Date.parse(`${m[2]}T23:59:59Z`)] as [number, number], real = (t: number, d: string) => Number.isFinite(t) && new Date(t).toISOString().startsWith(d);
  if (!real(from, m[1]!) || !real(last, m[2]!) || last < from) throw new InputError(`"${m[0]}" is not a period. Give two real dates, the earlier one first.`);
  if (from < FIRST || from > now) throw new InputError(`"${m[0]}" is outside the archive, which goes from April 2017 to today.`);
  return { from, to: Math.min(now, last) };
}
const CLASSES = [['plants', 'vegetation'], ['bare', 'bare, built or thinly covered ground'], ['water', 'water'], ['snow', 'snow and ice']] as const;
/** The class whose share changed most, in percentage points. */
export const most = (a: Counts, b: Counts) => CLASSES.map(([k, name]) => ({ name, from: b[k], to: a[k], by: round(a[k] - b[k]) })).sort((x, y) => Math.abs(y.by) - Math.abs(x.by))[0]!;

export async function satellite(q: { location: string; question: string }, cities: Cities, now = Date.now(), open: Open = new Map(), find: Search = search, get: Bytes = range): Promise<Answer> {
  const asked = clean(q.question, 500), as_of = new Date(now).toISOString(), corners = box(q.location) ?? box(asked);
  const cannot = limits(asked), source = 'Copernicus Sentinel-2 L2A at 20 metres, pixels read now from the open archive on AWS through the Earth Search catalog. Contains modified Copernicus Sentinel data';
  let p: Place;
  if (corners) p = { name: `the middle of the box (${round(corners.lat, 3)}, ${round(corners.lon, 3)})`, lat: corners.lat, lon: corners.lon, country: '', region: '', zone: null, also: null };
  else try {
    // "Cairo Nile Delta" is no name on the map, and "Cairo" is.
    const name = q.location || asked, area = name.replace(/[\s,]+(?:delta|valley|basin|region|area|surroundings|outskirts|farmland|coast|metropolitan(?: area)?)$/iu, '').trim(), town = /\b(?:delta|valley|basin)$/i.test(name) ? area.replace(/\s+\p{Lu}\p{L}+$/u, '') : area;
    const tries = [...new Set([name, area, town])].filter(Boolean); let found: Place | null = null;
    for (const t of tries) { try { found = await locate(t, cities, open); break; } catch (e) { if (!(e instanceof UnknownPlace) || t === tries.at(-1)) throw e; } }
    p = found!;
  } catch (e) {
    // "An oil field" is no place on a map. What a picture can prove does not depend on the place.
    if (!(e instanceof UnknownPlace) || !asked) throw e;
    const lead = !cannot.length ? 'No picture was read, because the question names no place that the map knows' : /\b(?:proves?|proof|confirms?|mean|shows?|is|was|does|did)\b/i.test(asked) && cannot.some((x) => /hotspot shows only/.test(x)) && !/list of fires/.test(cannot[0]!) ? 'No: a hotspot alone does not prove that' : 'A satellite picture alone cannot answer that';
    return { location: clean(q.location, 80), status: 'no_place', findings: cannot, capture_date: null, vegetation_index: null, compared_with: null, change: null, summary: lead, brief: lead.slice(0, 80), as_of, source: 'general limits of satellite pictures, no picture was read', answer: `${lead}. ${cannot.length ? `${cannot.join(' ')} ` : ''}"${clean(q.location || asked, 60)}" is not a place that we found on the map, so we read no picture. With a name, a point (latitude, longitude) or a box we compare the newest clear Sentinel-2 image with an earlier one.` };
  }
  const side = corners ? Math.min(6, Math.max(1, corners.km)) : 3, n = Math.round(side * 50);
  // One request may make fifty calls to the outside, and a place name and the catalog need some of them.
  let calls = 0; const paid: Bytes = (u, a, b) => { if (++calls > 40) throw new UpstreamError('too many calls for one answer'); return get(u, a, b); };
  const none = (answer: string): Answer => ({ location: p.name, status: 'no_clear_image', findings: [], capture_date: null, vegetation_index: null, compared_with: null, change: null, summary: answer.split('. ')[0]!, as_of, source, answer });
  if (Math.abs(p.lat) > 83) return none('Sentinel-2 does not pass so near to the pole.');
  const scenes = async (from: number, to: number, near: number, least = false) => {
    const all = await find({ collections: ['sentinel-2-l2a'], intersects: { type: 'Point', coordinates: [p.lon, p.lat] }, datetime: `${new Date(from).toISOString()}/${new Date(to).toISOString()}`, query: { 'eo:cloud_cover': { lt: 75 } }, limit: 40, sortby: [least ? { field: 'properties.eo:cloud_cover', direction: 'asc' } : { field: 'properties.datetime', direction: 'desc' }] });
    return all.filter((s) => s.assets?.red && s.assets.nir && s.assets.scl && Number.isFinite(Date.parse(s.properties?.datetime))).sort((a, b) => Math.abs(Date.parse(a.properties.datetime) - near) - Math.abs(Date.parse(b.properties.datetime) - near));
  };
  const at = async (s: Scene): Promise<Look | null> => {
    const epsg = epsgOf(s), t = s.assets.scl!['proj:transform']; if (!epsg || !t || t[0] !== 20) return null;
    const [x, y] = utm(p.lat, p.lon, epsg), x0 = Math.round((x - t[2]!) / 20 - n / 2), y0 = Math.round((t[5]! - y) / 20 - n / 2), cut = (k: string) => crop(s.assets[k]!.href, 5490, x0, y0, n, paid);
    const map = await cut('scl'), part = count(map, map, map, 0); if (part.valid < 60 || part.hidden > 40) return null;
    const [red, nir] = await Promise.all([cut('red'), cut('nir')]);
    // Since version 04.00 the archive adds 1000 to each value, and the catalog says if it is already taken off.
    const minus = s.properties['earthsearch:boa_offset_applied'] === false && Number(s.properties['s2:processing_baseline']) >= 4 ? 1000 : 0;
    return { id: s.id, date: s.properties.datetime.slice(0, 10), ...count(map, red, nir, minus), pixels: { map, red, nir, minus } };
  };
  // A cloudy pass costs two to five calls, and one answer has fifty.
  const clear = async (all: Scene[], tries: number, good: (l: Look) => boolean = () => true) => { let broken = 0, k = 0; for (const s of all.slice(0, tries)) { k++; try { const r = await at(s); if (r && good(r)) return r; } catch (e) { if (!(e instanceof UpstreamError)) throw e; broken++; } } if (k && broken === k) throw new UpstreamError('no scene file could be read'); return null; };
  const best = /\b(?:clearest|cloud[- ]?free|(?:least|lowest|fewest|minimum|min)\b.{0,30}cloud)/i.test(asked);
  const then = before(asked, now), span = period(asked, now), end = span?.to ?? now, newest = await scenes(span?.from ?? now - 75 * DAY, end, end, best), grid = (s: Scene) => `${epsgOf(s)} ${s.assets.scl!['proj:transform']}`, day = (s: Scene) => `${s.properties.datetime.slice(0, 10)} ${grid(s)}`;
  // One pass can be in the catalog twice, and two tiles of one day can cover different parts of the square.
  const days = newest.filter((s, i) => newest.findIndex((o) => day(o) === day(s)) === i), cloud = (s: Scene) => (s.properties['eo:cloud_cover'] ?? 100) + (s.properties['s2:cloud_shadow_percentage'] ?? 0);
  // The four newest, and then those with the fewest clouds.
  const new_ = await clear(best ? [...days].sort((a, b) => cloud(a) - cloud(b)) : [...days.slice(0, 4), ...days.slice(4).sort((a, b) => cloud(a) - cloud(b))], 7);
  if (!new_) return none(`No clear Sentinel-2 image of ${p.name} was found ${span ? 'in the period that you name' : 'in the last 75 days'}. Clouds hid the place in the newest passes, or no pass covered it. We tried ${best ? 'the seven images' : 'the newest four images and the three'} with the fewest clouds. A radar satellite sees through clouds, and we do not read one.${which(p)}`);
  // The same season is a year before the picture, which can be older than today.
  if (then.words === SEASON) then.ms = Date.parse(new_.date) - 365 * DAY;
  const gap = (Date.parse(new_.date) - then.ms) / DAY, width = Math.min(45, Math.max(6, gap / 3)) * DAY;
  let old: Look | null = null, unread = false, instead = false;
  // Two scenes of one tile have the same pixels, and scenes of different tiles do not.
  const chosen = newest.find((s) => s.id === new_.id)!, tile = grid(chosen);
  const past = async (ms: number, wide: number, tries: number) => clear((await scenes(ms - wide, Math.min(ms + wide, Date.parse(new_.date) - DAY), ms)).filter((s) => s.properties.datetime.slice(0, 10) !== new_.date && grid(s) === tile), tries, (l) => same(new_.pixels, l.pixels).shared >= 40);
  const near = gap <= 3; let pair: ReturnType<typeof same> | null = null;
  if (then.ms >= FIRST && !near) try { old = await past(then.ms, width, 3); if (!old && gap < 200) { old = await past(Date.parse(new_.date) - 365 * DAY, 45 * DAY, 2); instead = !!old; } } catch (e) { if (!(e instanceof UpstreamError)) throw e; unread = true; }
  if (old) pair = same(new_.pixels, old.pixels);
  const a: Counts = pair?.now ?? new_, b = pair?.then ?? null;
  const green = (v: number) => v < 0.1 ? 'almost no living plants' : v < 0.25 ? 'sparse plants' : v < 0.5 ? 'moderate plant cover' : 'dense green plants';
  const diff = b && b.ndvi !== null && a.ndvi !== null ? round(a.ndvi - b.ndvi, 3) : null, word = diff === null ? null : Math.abs(diff) < 0.05 ? 'about the same' : diff > 0 ? 'higher' : 'lower';
  const facts = [a.ndvi === null ? 'too little land without water or cloud for a vegetation index' : `mean vegetation index (NDVI) ${a.ndvi}, which means ${green(a.ndvi)}${a.snow > 25 ? ' that can be seen, because snow hides the ground' : ''}`, `${a.plants}% vegetation, ${a.bare}% bare, built or thinly covered ground, ${a.water}% water, ${a.snow}% snow`, `${new_.hidden}% hidden by cloud or shadow`];
  if (old && b) { if (diff !== null) facts.push(`NDVI ${word}${word === 'about the same' ? '' : ` by ${Math.abs(diff)}`} compared with ${b.ndvi} on ${old.date}`); for (const [k, name] of CLASSES) if (Math.abs(a[k] - b[k]) >= 3) facts.push(`${name} went from ${b[k]}% to ${a[k]}%`); }
  if (old && b && Math.abs(a.water - b.water) < 3) facts.push(a.water === b.water ? `water was ${a.water}% on both dates` : `water went from ${b.water}% to ${a.water}%, which is no clear change`); if (old && b) facts.push(`${old.hidden}% was hidden by cloud or shadow on ${old.date}`);
  const top = b ? most(a, b) : null, moved = top && top.by !== 0 ? `${top.name} ${top.by > 0 ? 'rose' : 'fell'} by ${Math.abs(top.by)} percentage point${Math.abs(top.by) === 1 ? '' : 's'}, from ${top.from}% to ${top.to}%` : null;
  const shade = chosen.properties['s2:cloud_shadow_percentage'] !== undefined, small = SMALL.exec(asked)?.[0], km = round(n / 50, 1), index = diff !== null ? `vegetation index ${a.ndvi} on ${new_.date}, ${word === 'about the same' ? 'about the same as' : `${word} than`} ${b!.ndvi} on ${old!.date}` : a.ndvi === null ? null : `vegetation index ${a.ndvi} on ${new_.date}, ${green(a.ndvi)}`;
  // The question decides which number stands first.
  const which_ = /\b(?:class|classes|land ?(?:cover|use)|largest|biggest|chang\w+|differ\w*)\b/i.test(asked) && !/\b(?:ndvi|vegetation index|green\w*)\b/i.test(asked), scene = best ? `the clearest scene is ${new_.id}, with ${round(cloud(chosen), 1)}% ${shade ? 'cloud and cloud shadow' : 'cloud (the catalog gives no value for shadow)'} over the whole scene and ${new_.hidden}% over your place, where vegetation covers ${a.plants}%` : null;
  const CLASS: [RegExp, 'snow' | 'bare' | 'water' | 'plants', string][] = [[/\bsnow\b/i, 'snow', 'snow'], [/\b(?:bare|exposed|open) (?:ground|soil|land|rock)\b/i, 'bare', 'bare, built or thinly covered ground'], [/\bwater\b/i, 'water', 'water'], [/\bvegetation (?:cover|share|percent\w*)\b/i, 'plants', 'vegetation']], named = old && b ? CLASS.filter(([re]) => re.test(asked)) : [];
  const lead = scene ?? (named.length && /\bpercent\w*|\bshares?\b|%|\bchang\w*/i.test(asked) && !/\b(?:largest|biggest|ndvi|vegetation index)\b/i.test(asked) ? `${named.map(([, k, n]) => `${n} ${a[k] === b![k] ? `was ${a[k]}% on both dates` : `went from ${b![k]}% to ${a[k]}% (${a[k] > b![k] ? '+' : ''}${round(a[k] - b![k], 1)} points)`}`).join(' and ')}, between ${old!.date} and ${new_.date}` : null) ?? (top && (which_ || !index) ? moved ? `the class with the largest change is ${top.name}: it ${moved.slice(top.name.length + 1)}, between ${old!.date} and ${new_.date}${Math.abs(top!.by) < 3 ? '. That is too small to call it a real change' : ''}` : `the share of each class of ground was the same on ${old!.date} and ${new_.date}` : index ?? `on ${new_.date} the ground was ${facts[1]}`), head = `${p.name}: ${lead}`;
  const brief = [head, `${lead[0]!.toUpperCase()}${lead.slice(1)}`, scene && `Clearest: ${new_.id}, ${round(cloud(chosen), 1)}% hidden, ${a.plants}% vegetation`, moved && `${moved[0]!.toUpperCase()}${moved.slice(1)}`, top && moved && `Largest change: ${top.name} ${top.from}% to ${top.to}%`, `On ${new_.date}: ${a.plants}% vegetation, ${a.water}% water, ${a.snow}% snow`].find((x): x is string => !!x && x.length <= 80)!;
  if (moved) facts.push(`the class with the largest change: ${moved}`);
  return { location: p.name, status: old ? 'compared' : 'one_image', findings: facts, capture_date: new_.date, scene: new_.id, area_km: km, vegetation_index: a.ndvi, water_percent: a.water, snow_percent: a.snow, bare_percent: a.bare, vegetated_percent: a.plants, cloud_percent: new_.hidden, scene_cloud_percent: chosen.properties['eo:cloud_cover'] === undefined ? null : round(chosen.properties['eo:cloud_cover'], 1), scene_cloud_and_shadow_percent: shade ? round(cloud(chosen), 1) : null, compared_with: old && b ? { date: old.date, scene: old.id, vegetation_index: b.ndvi, water_percent: b.water, snow_percent: b.snow, bare_percent: b.bare, vegetated_percent: b.plants } : null, change: diff, summary: head, brief, as_of, source,
    answer: `${/list of fires/.test(cannot[0] ?? '') ? `${cannot[0]} What we read is the state of the ground: ` : ''}${head}. ${best ? 'That pass' : `The newest clear pass ${span ? 'in your period ' : ''}among those we tried`} was on ${new_.date}, over a square of ${km} by ${km} km: ${list(facts)}. ${old ? instead ? `No clear image was found for ${then.words}, so we compared it with the same season a year earlier.` : `We compared it with the clear pass nearest to ${then.words}.` : near ? `That pass is ${gap < -3 ? 'older than' : 'about as old as'} the time you compare with (${then.words}), so there is no newer image to compare.` : unread ? 'The earlier images could not be read, so there is no comparison.' : then.ms < FIRST ? 'The archive that we read starts in 2017, so there is no comparison with that time.' : `No clear image of the same ground was found for ${then.words}, so there is no comparison.`}${old && b ? ` Change in percentage points: ${CLASSES.map(([k, name]) => { const d = round(a[k] - b[k], 1); return `${name} ${d > 0 ? '+' : ''}${d}`; }).join(', ')}. Two passes always differ a little in light and haze, so we call a change under 3 points no change.` : ''}${pair ? ` Except for the cloud, all values are for the ${pair.shared}% of the square that both passes show.` : ''}${cannot.length ? ` ${cannot.join(' ')}` : ''}${small && !cannot.length ? ` You asked about "${small}". A pixel here is 20 metres wide and we only measure plants, water, snow and bare ground, so we can neither confirm nor rule that out.` : ''}${diff !== null && Math.abs(diff) >= 0.05 ? ' Season, harvest, rain or a different angle of the sun can also cause such a change.' : ''}${corners && corners.km > 6 ? ` Your box is about ${Math.round(corners.km)} km wide, and we read only the middle ${km} km.` : ''}${which(p)}` };
}
