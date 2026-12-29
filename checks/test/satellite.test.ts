import { deflateSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { resolve } from '../src/place.ts';
import { before, box, count, crop, levels, limits, most, period, same, satellite, utm, type Scene } from '../src/satellite.ts';
const NOW = Date.parse('2026-12-30T00:00:00Z'), F = 'https://sentinel-cogs.s3.us-west-2.amazonaws.com/';
/** A small file with one level of 5490 pixels in tiles of 2745, all with one value, except the first column. */
function tiff(value: number, bits: 8 | 16): Uint8Array {
  const t = 2745, raw = bits === 16 ? new Uint16Array(t * t) : new Uint8Array(t * t); for (let y = 0; y < t; y++) raw[y * t] = value; // differences: the first value, then zeros
  const z = deflateSync(new Uint8Array(raw.buffer)), tags: [number, number, number, number][] = [[256, 3, 1, 5490], [257, 3, 1, 5490], [258, 3, 1, bits], [259, 3, 1, 8], [317, 3, 1, 2], [322, 3, 1, t], [323, 3, 1, t], [324, 4, 4, 200], [325, 4, 4, 216]];
  const b = new Uint8Array(300 + z.length), d = new DataView(b.buffer); b.set([0x49, 0x49, 0x2a, 0]); d.setUint32(4, 8, true); d.setUint16(8, tags.length, true);
  tags.forEach(([k, ty, n, v], i) => { const p = 10 + i * 12; d.setUint16(p, k, true); d.setUint16(p + 2, ty, true); d.setUint32(p + 4, n, true); if (ty === 3) d.setUint16(p + 8, v, true); else d.setUint32(p + 8, v, true); });
  for (let i = 0; i < 4; i++) { d.setUint32(200 + i * 4, 300, true); d.setUint32(216 + i * 4, z.length, true); } b.set(z, 300); return b;
}
const files: Record<string, Uint8Array> = { scl4: tiff(4, 8), scl6: tiff(6, 8), scl9: tiff(9, 8), red: tiff(500, 16), nir: tiff(1500, 16), nirLow: tiff(700, 16) };
const get = async (u: string, a: number, b: number) => files[u.slice(F.length)]!.slice(a, b + 1);
const scene = (day: string, scl = 'scl4', nir = 'nir'): Scene => ({ id: `S-${day}`, properties: { datetime: `${day}T01:00:00Z`, 'proj:epsg': 32654, 'earthsearch:boa_offset_applied': true }, assets: { scl: { href: F + scl, 'proj:transform': [20, 0, 300000, 0, -20, 4000020] }, red: { href: `${F}red` }, nir: { href: F + nir } } });
const between = (all: Scene[]) => async (b: unknown) => { const [x, y] = (b as { datetime: string }).datetime.split('/').map(Date.parse) as [number, number]; return all.filter((s) => { const t = Date.parse(s.properties.datetime); return t >= x && t <= y; }); };
const cities = { zones: ['Asia/Tokyo'], rows: [] }, here = '35.6895, 139.6917';
describe('/satellite', () => {
  it('puts a point into its UTM zone like a map tool does', () => { // the values of pyproj 3
    for (const [lat, lon, epsg, x, y] of [[35.6895, 139.692, 32654, 381649.376, 3950298.546], [-33.87, 151.21, 32756, 334435.706, 6250816.398], [69.65, 18, 32633, 616391.694, 7729700.579]] as const) { const p = utm(lat, lon, epsg); expect(p[0]).toBeCloseTo(x, 2); expect(p[1]).toBeCloseTo(y, 2); }
  });
  it('reads a tile, and leaves what is outside the scene empty', async () => {
    expect(levels(files.red!)[0]).toMatchObject({ width: 5490, tile: 2745, bits: 16 }); const c = await crop(`${F}red`, 5490, -2, 2744, 4, get); expect([...c.slice(0, 4)]).toEqual([0, 0, 500, 500]); expect([...c.slice(12)]).toEqual([0, 0, 500, 500]);
    await expect(crop(`${F}red`, 10980, 0, 0, 4, get)).rejects.toThrow('20 metre');
  });
  it('counts only land that can be seen', () => {
    const map = Uint16Array.from([...Array(20).fill(4), 9, 9, 6, 11, 0]), a = new Uint16Array(25).fill(1500), b = new Uint16Array(25).fill(4000);
    expect(count(map, a, b, 1000)).toMatchObject({ valid: 96, hidden: 8.3, ndvi: 0.714, water: 4.5, snow: 4.5, dense: 90.9 });
  });
  it('skips a cloudy pass and compares with the time in the question', async () => {
    const r = await satellite({ location: here, question: 'Has the vegetation index changed since last month?' }, cities, NOW, new Map(), between([scene('2026-12-29', 'scl9'), scene('2026-12-24'), scene('2026-12-01', 'scl4', 'nirLow'), scene('2025-12-28')]), get);
    expect(r).toMatchObject({ status: 'compared', capture_date: '2026-12-24', vegetation_index: 0.5, change: 0.333, compared_with: { date: '2026-12-01', vegetation_index: 0.167 } });
  });
  it('says so when there is no clear pass, no earlier pass, or a thing too small to see', async () => {
    expect((await satellite({ location: here, question: 'x' }, cities, NOW, new Map(), between([scene('2026-12-29', 'scl9')]), get)).status).toBe('no_clear_image');
    const r = await satellite({ location: here, question: 'Count the ships' }, cities, NOW, new Map(), between([scene('2026-12-29')]), get); expect(r.status).toBe('one_image'); expect(r.answer).toContain('neither confirm nor rule');
    await expect(satellite({ location: here, question: 'x' }, cities, NOW, new Map(), between([scene('2026-12-29')]), async () => new Uint8Array(100))).rejects.toThrow('no scene file');
  });
  it('compares only ground that both passes show', () => {
    // 40 pixels with index 0.8, 20 with 0.5 and 40 with 0.2 on both dates, and each date hides another end
    const v = [...Array(40).fill(0.8), ...Array(20).fill(0.5), ...Array(40).fill(0.2)], red = Uint16Array.from(v, (x) => Math.round(1000 * (1 - x))), nir = Uint16Array.from(v, (x) => Math.round(1000 * (1 + x)));
    const pass = (hide: (i: number) => boolean) => ({ map: Uint16Array.from(v, (_, i) => (hide(i) ? 9 : 4)), red, nir, minus: 0 }), s = same(pass((i) => i < 40), pass((i) => i >= 60));
    expect(s.shared).toBe(20); expect(s.now.ndvi).toBe(0.5); expect(s.then.ndvi).toBe(0.5);
    const land = { map: new Uint16Array(100).fill(4), red: new Uint16Array(100).fill(1500), nir: Uint16Array.from({ length: 100 }, (_, i) => (i < 50 ? 1500 : 4500)), minus: 1000 }, black = { ...land, red: Uint16Array.from({ length: 100 }, (_, i) => (i < 50 ? 1000 : 1500)), nir: Uint16Array.from({ length: 100 }, (_, i) => (i < 50 ? 1000 : 4500)) }, z = same(land, black); expect(z.now.ndvi).toBe(z.then.ndvi);
  });
  it('stops at a damaged file, at a tile that unpacks to more, and after forty calls', async () => {
    expect(() => levels(new Uint8Array([0x49, 0x49, 0x2a]))).toThrow('unknown form');
    const none = Uint8Array.from(files.red!); none.set([0, 0], 10 + 5 * 12 + 8); none.set([0, 0], 10 + 6 * 12 + 8); expect(() => levels(none)).toThrow('unknown compression');
    const half = Uint8Array.from(files.red!); new DataView(half.buffer).setUint16(10 + 2 * 12 + 8, 8, true); await expect(crop(`${F}red`, 5490, 0, 0, 4, async (_, a, b) => half.slice(a, b + 1))).rejects.toThrow('damaged');
    let n = 0; const mid = '36.140, 138.888'; await satellite({ location: mid, question: 'x' }, cities, NOW, new Map(), between(['2026-12-29', '2026-12-28', '2026-12-27', '2026-12-26', '2026-12-25', '2025-12-30', '2025-12-29', '2025-12-28'].map((d, i) => scene(d, i === 4 || i === 7 ? 'scl4' : 'scl9'))), async (u, a, b) => { n++; return get(u, a, b); }); expect(n).toBeLessThanOrEqual(40);
  });
  it('says that the newest pass is as old as the time in the question', async () => { expect((await satellite({ location: here, question: 'since last week?' }, cities, NOW, new Map(), between([scene('2026-12-24'), scene('2026-12-01')]), get)).answer).toContain('about as old as');
    expect((await satellite({ location: here, question: 'since last week?' }, cities, NOW, new Map(), between([scene('2026-11-01')]), get)).answer).toContain('is older than'); });
  it('answers what a picture can prove when no place is named', async () => {
    const net = globalThis.fetch; globalThis.fetch = async () => new Response('[]', { headers: { 'content-type': 'application/json' } });
    try {
      const r = await satellite({ location: 'an oil field', question: 'Does this hotspot prove an attack?' }, cities, NOW, new Map(), between([]), get); expect(r).toMatchObject({ status: 'no_place', capture_date: null }); expect(r.answer).toMatch(/^No: .*gas flare/);
      expect((await satellite({ location: 'some hills', question: 'What do you see?' }, cities, NOW, new Map(), between([]), get)).answer).toContain('names no place');
    } finally { globalThis.fetch = net; }
    expect(limits('is the ice thinning and does the glacier front retreat').length).toBe(2); expect(limits('how green is it')).toEqual([]);
  });
  it('names the class that changed most, and keeps a short sentence whole', async () => {
    const r = await satellite({ location: here, question: 'Which class changed most?' }, cities, NOW, new Map(), between([scene('2026-12-24'), scene('2025-12-24', 'scl6')]), get);
    expect(r.answer).toContain('largest change is vegetation: it rose by 100 percentage points, from 0% to 100%'); expect(String(r.brief).length).toBeLessThanOrEqual(80); expect(r.brief).toMatch(/%$/);
    const z = { valid: 100, hidden: 0, ndvi: null, dense: 0, plants: 10, water: 5, snow: 0, bare: 85 }; expect(most(z, { ...z, plants: 30, bare: 65 })).toMatchObject({ by: -20, name: 'vegetation' });
  });
  it('takes the clearest scene when the question asks for it, and compares with a year before that scene', async () => {
    const cloudy = (d: string, c: number, s: number) => { const x = scene(d); return { ...x, properties: { ...x.properties, 'eo:cloud_cover': c, 's2:cloud_shadow_percentage': s } }; };
    const all = [cloudy('2026-12-24', 5, 9), cloudy('2026-11-02', 8, 1), cloudy('2025-12-30', 0, 0), cloudy('2025-11-01', 0, 0)];
    expect(await satellite({ location: here, question: 'report the clearest scene' }, cities, NOW, new Map(), between(all), get)).toMatchObject({ scene: 'S-2026-11-02', scene_cloud_and_shadow_percent: 9, compared_with: { date: '2025-11-01' } });
    expect(period('from 2026-10-01 to 2026-11-30', NOW)).toEqual({ from: Date.parse('2026-10-01T00:00:00Z'), to: Date.parse('2026-11-30T23:59:59Z') }); for (const x of ['2026-11-30 to 2026-10-01', '2026-02-30 to 2026-03-10', '2015-01-01 to 2015-02-01']) expect(() => period(x, NOW), x).toThrow(); expect(period('since 2026-10-01', NOW)).toBeNull(); expect(period('2026-10-01T00:00:00Z/2026-11-30T00:00:00Z', NOW)).toMatchObject({ from: Date.parse('2026-10-01T00:00:00Z') });
    expect((await satellite({ location: here, question: 'the clearest scene' }, cities, NOW, new Map(), between([scene('2026-12-24')]), get)).answer).toContain('no value for shadow');
    expect(await satellite({ location: here, question: 'NDVI 2026-10-01/2026-11-30' }, cities, NOW, new Map(), between(all), get)).toMatchObject({ capture_date: '2026-11-02' });
  });
  it('takes the point and not the words around it', () => {
    for (const s of ['40.9, -97.6 (fields near York, Nebraska)', 'fields (40.9, -97.6)', '40.9,-97.6 in Nebraska']) expect(resolve(s, cities), s).toMatchObject({ lat: 40.9, lon: -97.6 });
    for (const s of ['40.9, -97.6 and 41.2, -96.1', 'Compare 40.9, -97.6 and 41, -98', 'Field 40.9, 97.6 w']) expect(() => resolve(s, cities), s).toThrow();
  });
  it('reads boxes and times', () => {
    expect(() => box('10,0,11,100')).toThrow('west, south');
    expect(box('-60.05, -3.15, -60.0, -3.1')).toMatchObject({ lat: -3.125 }); expect(() => box('10, 5, 9, 6')).toThrow('west, south'); expect(box(here)).toBeNull();
    expect(before('since last month', NOW).words).toBe('a month earlier'); expect(before('over the past 5 years', NOW).words).toBe('5 years earlier'); expect(before('since 2020', NOW).ms).toBe(Date.parse('2020-12-30T12:00:00Z')); expect(before('compared to June 2024', NOW).words).toBe('June 2024'); expect(before('what is there', NOW).words).toContain('year');
  });
});
