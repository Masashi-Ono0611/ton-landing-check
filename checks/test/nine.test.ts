import { readFileSync, readdirSync } from 'node:fs';
import { deflateRawSync } from 'node:zlib';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { forget } from '../src/price.ts';
import { merge, packages, target } from '../src/packages.ts';
import { papers, standing, words } from '../src/papers.ts';
import { REGIONS, areaIn, countryOf, localDay, moment, regionIn, resolve, type Cities, locate } from '../src/place.ts';
import { power, start, unzip, zone } from '../src/power.ts';
import { rates, type Table } from '../src/rates.ts';
import { core, registry, vendor } from '../src/registry.ts';
import { day, forecast, recorded, span, storm } from '../src/weather.ts';

const cities = JSON.parse(readFileSync(new URL('../yaml/cities.json', import.meta.url), 'utf8')) as Cities;
const NOW = Date.parse('2026-12-29T02:00:00Z');
/** Answers each request from a table of [part of the URL, answer]. An address that is not in it fails the test. */
const web = (table: [string, unknown][]) => {
  forget();
  const asked: string[] = [];
  vi.stubGlobal('fetch', async (url: string) => {
    asked.push(url);
    const hit = table.find(([k]) => url.includes(k));
    if (!hit) throw new Error(`not expected: ${url}`);
    return typeof hit[1] === 'number' ? new Response('', { status: hit[1] }) : hit[1] instanceof Uint8Array ? new Response(hit[1] as BodyInit) : typeof hit[1] === 'string' ? new Response(hit[1]) : Response.json(hit[1]);
  });
  return asked;
};
beforeEach(() => forget());
afterEach(() => vi.unstubAllGlobals());

describe('place', () => {
  const at = (t: string) => resolve(t, cities).name;
  it('takes the state or country that was given', () => {
    expect(at('Paris')).toBe('Paris, FR');
    expect(at('Paris, Texas')).toBe('Paris, TX, US');
    expect(at('Birmingham, UK')).toBe('Birmingham, GB');
    expect(at('New York')).toBe('New York City, NY, US');
    expect(at('What is the risk of a storm in New Orleans over the next 48 hours?')).toBe('New Orleans, LA, US');
  });
  it('takes a state or a country as its largest city, and says so', () => {
    expect(resolve('Florida', cities)).toMatchObject({ name: 'Jacksonville, FL, US', area: 'Florida' });
    expect(resolve('What is the storm risk in Florida today?', cities)).toMatchObject({ area: 'Florida' });
    expect(resolve('Philippines', cities)).toMatchObject({ country: 'PH', area: 'Philippines' });
    expect(resolve('Kansas', cities)).toMatchObject({ region: 'KS', area: 'Kansas' });
    expect(resolve('Singapore', cities).area).toBeUndefined();
    expect(at('New York')).toBe('New York City, NY, US');
    expect(() => at('Georgia')).toThrow(/a US state and a country/);
  });
  it('reads the port, the bay and the airport of a city', () => {
    expect(at('Port of Miami')).toBe('Miami, FL, US');
    expect(at('Tampa Bay')).toBe('Tampa, FL, US');
    expect(at('Port Elizabeth')).toBe('Gqeberha, ZA');
    expect(at('Port Arthur, Texas')).toBe('Port Arthur, TX, US');
    expect(resolve('lat 25.76, lon -80.19', cities)).toMatchObject({ lat: 25.76, lon: -80.19 });
    for (const x of ['North Sea', 'Outer Banks, North Carolina', 'Bay of Bengal']) expect(() => at(x)).toThrow(/No place/);
  });
  it('reads labelled coordinates in any order, and names with a prefix', () => {
    expect(resolve('lon -80.19, lat 25.76', cities)).toMatchObject({ lat: 25.76, lon: -80.19 });
    expect(resolve('latitude: 35.68 N, longitude: 139.69 E', cities)).toMatchObject({ lat: 35.68, lon: 139.69 });
    expect(at('Port of Spain, Trinidad and Tobago')).toMatch(/^Port of Spain/i);
    expect(resolve('UK', cities)).toMatchObject({ country: 'GB', area: 'UK' });
    expect(() => at('DE')).toThrow(/a country and a US state/);
    expect(resolve('lat 25, -80', cities)).toMatchObject({ lat: 25, lon: -80 });
    expect(() => at('lat 25, lon -80 or lat 35, lon 139')).toThrow(/one latitude/);
    expect(resolve('Washington', cities).also).toContain('the state of Washington');
    expect(() => at('What is the storm risk in Florida and Miami?')).toThrow(/More than one place/);
  });
  it('asks a map for a place that is not a city, and takes no church for a region', async () => {
    const spot = (more: object) => ({ category: 'place', type: 'island', importance: 0.5, lat: '35.5663', lon: '-75.4684', display_name: 'Outer Banks, Dare County, North Carolina, United States', boundingbox: ['35.2', '35.8', '-75.7', '-75.1'], address: { country_code: 'us', 'ISO3166-2-lvl4': 'US-NC' }, ...more });
    web([['nominatim', [spot({ category: 'amenity' }), spot({})]]]);
    expect(await locate('Outer Banks, North Carolina', cities)).toMatchObject({ name: 'Outer Banks, US', country: 'US', region: 'NC', lat: 35.566, note: expect.stringContaining('OpenStreetMap') });
    web([['nominatim', [spot({ boundingbox: ['5', '22', '78', '94'], address: {}, display_name: 'Bay of Bengal' })]]]);
    expect((await locate('Bay of Bengal', cities)).note).toContain('is large');
    // a village with a name that only looks alike
    web([['nominatim', [spot({ importance: 0.147, display_name: 'Gagza, Chatang town, China' })]]]); await expect(locate('Xanadu Bay Town', cities)).rejects.toThrow('No place');
    web([['nominatim', [spot({ category: 'water', type: 'reservoir', display_name: 'Lake Mead, Nevada' })]]]); expect((await locate('Lake Mead, Zzyx', cities)).name).toContain('Lake Mead');
    web([['nominatim', [spot({ category: 'amenity' })]]]);
    await expect(locate('Gulf Church Region', cities)).rejects.toThrow(/No place/);
    expect(web([])).toEqual([]);
    expect((await locate('Tokyo', cities)).name).toBe('Tokyo, JP');
  });
  it('does not take another place when one word is unknown', () => {
    expect(() => at('Paris, Narnia')).toThrow(/No place/);
    expect(() => at('Xyzzyville')).toThrow(/No place/);
    expect(() => at('Tokyo, Germany')).toThrow(/No place/);
    expect(() => at('91, 10')).toThrow();
    expect(() => at('Glasgow, England')).toThrow(/No place/);
    expect(at('Glasgow, Scotland')).toBe('Glasgow, GB');
    expect(at('What is the weather in Paris, texas?')).toBe('Paris, TX, US');
    expect(at('What is the weather in Austin in Texas tomorrow?')).toBe('Austin, TX, US');
    expect(at('Washington D.C.')).toBe('Washington, DC, US');
    expect(() => at('Washington DC, UK')).toThrow();
    expect(() => at('Weather in Paris and in London?')).toThrow(/More than one/);
    expect(() => at('What is the weather in Paris and London?')).toThrow(/More than one/);
    expect(() => at('-33.9S, 151.2E')).toThrow(/minus/);
    expect(resolve('35.68, 139.69', cities).zone).toBe('Asia/Tokyo');
  });
  it('names the second place when it is large too', () => expect(resolve('Venice', cities).also).toBe('Venice, FL, US'));
  it('does not use codes of countries that ended', () => {
    expect(['Germany', 'Vietnam', 'Serbia', 'Zimbabwe'].map(countryOf)).toEqual(['DE', 'VN', 'RS', 'ZW']);
    expect(countryOf('DD')).toBeNull();
  });
  it('knows the local day and the change of the clock', () => {
    expect(localDay(Date.parse('2026-12-29T16:00:00Z'), 'Asia/Tokyo')).toBe('2026-12-30');
    expect(new Date(moment('2026-07-01', '00:00:00', 'America/New_York')).toISOString()).toBe('2026-07-01T04:00:00.000Z');
    expect(new Date(moment('2026-11-01', '12:00:00', 'America/New_York')).toISOString()).toBe('2026-11-01T17:00:00.000Z');
  });
});

const hour = (h: number, t: number, extra: object = {}, rain = 0, code = 'clearsky_day') => ({ time: new Date(NOW + h * 3600e3).toISOString(), data: { instant: { details: { air_temperature: t, wind_speed: 5, ...extra } }, next_1_hours: { summary: { symbol_code: code }, details: { precipitation_amount: rain } } } });
const met = (steps: object[]) => ({ properties: { meta: { updated_at: '2026-12-29T01:00:00Z' }, timeseries: steps } });
const cell = (value: number, uom = '') => ({ uom, values: [{ validTime: '2026-12-29T02:00:00+00:00/P1D', value }] });
const grid = (temp: number) => ({ properties: { windGust: cell(120, 'wmoUnit:km_h-1'), probabilityOfPrecipitation: cell(40, 'wmoUnit:percent'), quantitativePrecipitation: cell(3, 'wmoUnit:mm'), temperature: cell(temp, 'wmoUnit:degC') } });
const point = { properties: { forecastGridData: 'https://api.weather.gov/gridpoints/X/1,1' } };
const day24 = Array.from({ length: 25 }, (_, h) => hour(h, 10));

describe('weather', () => {
  it('reads the window from words', () => {
    expect(span('48', null, NOW).to - NOW).toBe(48 * 3600e3);
    expect(span('', null, NOW).label).toBe('the next 24 hours');
    expect(span('next 3 days', null, NOW).to - NOW).toBe(72 * 3600e3);
    expect(span('tomorrow', 'Asia/Tokyo', NOW)).toEqual({ from: Date.parse('2026-12-29T15:00:00Z'), to: Date.parse('2026-12-30T15:00:00Z'), label: '2026-12-30 (local day)' });
    for (const w of ['900', '1000', '1.5 hours', '0', '-5']) expect(() => span(w, null, NOW)).toThrow();
    const d = span('tomorrow', 'America/New_York', Date.parse('2026-03-07T17:00Z'));
    expect((d.to - d.from) / 3600e3).toBe(23);
    expect(span('tomorrow', 'America/New_York', Date.parse('2026-03-08T04:30Z')).label).toContain('2026-03-08');
  });
  it('says when two forecasts do not agree', async () => {
    web([['api.met.no', met(day24)], ['/points/', point], ['gridpoints', grid(19)]]);
    const a = await forecast({ location: 'Austin, Texas', window_hours: '24' }, cities, NOW);
    expect(a).toMatchObject({ status: 'forecasts_differ', temp_max_c: 10, largest_difference_c: 9, precipitation_probability_pct: 40 });
  });
  it('gives no chance of rain that the source does not have', async () => {
    web([['api.met.no', met(day24)]]);
    expect((await forecast({ location: 'Tokyo', window_hours: '24' }, cities, NOW)).precipitation_probability_pct).toBeNull();
  });
  it('fails when the forecast is shorter than the window', async () => {
    web([['api.met.no', met(day24)]]);
    await expect(forecast({ location: 'Tokyo', window_hours: '72' }, cities, NOW)).rejects.toThrow(/does not cover/);
  });
  it('stops at a gap or a missing amount of rain', async () => {
    web([['api.met.no', met([...day24.slice(0, 5), ...day24.slice(9)])]]);
    await expect(forecast({ location: 'Tokyo', window_hours: '24' }, cities, NOW)).rejects.toThrow(/gap/);
    const dry = hour(0, 10); delete (dry.data.next_1_hours.details as { precipitation_amount?: number }).precipitation_amount;
    web([['api.met.no', met([dry, hour(1, 10)])]]);
    await expect(forecast({ location: 'Tokyo', window_hours: '1' }, cities, NOW)).rejects.toThrow(/rain/);
  });
  it('takes the wettest day, not the average', async () => {
    web([['api.met.no', met(Array.from({ length: 49 }, (_, h) => hour(h, 10, {}, h < 24 ? 5 : 0)))]]);
    expect(await storm({ location: 'Tokyo', window_hours: '48' }, cities, NOW)).toMatchObject({ risk_level: 'SEVERE', precipitation_mm: 120 });
  });
  it('knows the areas that US storm alerts name', async () => {
    const area = (id: string, name: string) => ({ id: `https://api.weather.gov/zones/forecast/${id}`, properties: { name, state: null } }), square = { geometry: { type: 'Polygon', coordinates: [[[-122, 35], [-120, 35], [-120, 36], [-122, 36], [-122, 35]]] } };
    const feeds: [string, unknown][] = [['zones?type=fire', { features: [] }], ['api.met.no', met(Array.from({ length: 30 }, (_, h) => hour(h, 10)))], ['zones?type=coastal', { features: [area('PZZ645', 'Point A to Point B Bay out to 10 NM'), area('PZZ670', 'Point A to Point B Bay from 10 to 60 NM')] }], ['zones?type=public', { features: [] }], ['zones/forecast/PZZ645', square], ['/points/', 404], ['/alerts/', { features: [] }], ['nominatim', []]];
    web(feeds);
    const a = await storm({ location: 'Point A to Point B Bay', window_hours: '24' }, cities, NOW);
    expect(a).toMatchObject({ location: 'Point A to Point B Bay out to 10 NM, US', status: 'no_alert_in_force' }); expect(a.answer).toContain('(35.5, -121)');
    await expect(storm({ location: 'Point C to Point D Bay', window_hours: '24' }, cities, NOW)).rejects.toThrow(/No place/);
  });
  it('reads a large region at several cities, and says where the risk is highest', async () => {
    const alert = { features: [{ properties: { event: 'Winter Storm Warning', severity: 'Severe', ends: null, expires: '', onset: null } }] };
    web([['api.met.no', met(day24)], ['/points/', 404], ['point=44.', alert], ['/alerts/', { features: [] }]]);
    const a = await storm({ location: 'US Midwest', window_hours: '24' }, cities, NOW);
    expect(a).toMatchObject({ location: 'Midwest', status: 'alert_in_force', highest_at: 'Minneapolis, MN, US', official_alerts: ['Winter Storm Warning'], risk_level: 'HIGH' }); expect(a.by_city).toHaveLength(4);
    expect(a.answer).toMatch(/highest of the 4 cities.*Minneapolis, MN, US HIGH.*Chicago/);
    expect(await storm({ location: 'What is the storm risk in the US Midwest over the next 24 hours?', window_hours: '' }, cities, NOW)).toMatchObject({ location: 'Midwest', window: 'the next 24 hours' });
    // One city whose alerts are not read must hide neither a warning nor the gap.
    web([['api.met.no', met(day24)], ['/points/', 404], ['point=44.', alert], ['point=41.', 500], ['/alerts/', { features: [] }]]);
    expect(await storm({ location: 'Midwest', window_hours: '24' }, cities, NOW)).toMatchObject({ status: 'alert_in_force', official_alerts: ['Winter Storm Warning'], alerts_complete: false });
    web([['api.met.no', met(day24)], ['/points/', 404], ['point=41.', 500], ['/alerts/', { features: [] }]]);
    expect(await storm({ location: 'Midwest', window_hours: '24' }, cities, NOW)).toMatchObject({ status: 'alerts_not_read', official_alerts: null });
    web([['api.met.no', 500], ['/points/', 404], ['/alerts/', { features: [] }]]); await expect(storm({ location: 'Midwest', window_hours: '24' }, cities, NOW)).rejects.toThrow(/did not answer/);
  });
  it('tells a region from a town with the same name', () => {
    for (const t of ['Midwest, WY', 'Midwest City, Oklahoma', 'Southeast Asia', 'Plains, Georgia', 'What is the storm risk in Plains in the state of Georgia today?', 'Storm risk in the Midwest in the state of Wyoming', 'Caribbean Beach, Florida', 'Gulf Coast of Mexico', 'East Coast of Australia']) expect(regionIn(t), t).toBeNull();
    for (const [t, n] of [['Gulf Coast of Florida', 'Gulf Coast of Florida'], ['the U.S. Midwest', 'Midwest'], ['Pacific Northwest, USA', 'Pacific Northwest'], ['Midwest of the United States', 'Midwest'], ['Northeastern US', 'Northeastern'], ['the Caribbean region', 'Caribbean']]) expect(regionIn(t!)?.name).toBe(n);
    for (const list of Object.values(REGIONS)) for (const c of list) expect(resolve(c, cities).name, c).toContain(c.split(',')[0]);
    expect(resolve('US Midwest', cities)).toMatchObject({ name: 'Chicago, IL, US', note: expect.stringContaining('only for one city') });
  });
  it('does not read a state as a part of another', () => { expect(areaIn('West Virginia')).toBeNull(); expect(areaIn('Eastern Tucker, West Virginia')).toEqual({ name: 'eastern tucker', state: 'WV' }); });
  it('finds an area that is named with its state', async () => {
    const area = (id: string, name: string, state: string) => ({ id: `https://api.weather.gov/zones/forecast/${id}`, properties: { name, state } }), square = { geometry: { type: 'Polygon', coordinates: [[[-116, 43], [-115, 43], [-115, 44], [-116, 44], [-116, 43]]] } };
    web([['api.met.no', met(Array.from({ length: 30 }, (_, h) => hour(h, 10)))], ['zones?type=coastal', { features: [] }], ['zones?type=fire', { features: [area('COZ227', 'Southern El Paso County Including Fort Carson and Colorado Springs', 'CO')] }], ['zones?type=public', { features: [area('MTZ001', 'Boise Mountains', 'MT'), area('IDZ013', 'Boise Mountains', 'ID')] }], ['zones/forecast/COZ227', square], ['zones/forecast/IDZ013', { geometry: { type: 'GeometryCollection', geometries: [{ type: 'Polygon', coordinates: [[[-110, 40], [-109.9, 40], [-109.9, 40.1], [-110, 40.1], [-110, 40]]] }, square.geometry] } }], ['/points/', 404], ['/alerts/', { features: [] }], ['nominatim', []]]);
    expect(String((await storm({ location: 'Southern El Paso County Including Fort Carson and Colorado Springs', window_hours: '24' }, cities, NOW)).location)).toContain('Southern El Paso County');
    for (const location of ['Boise Mountains area of Idaho', 'the Boise Mountains, Idaho', 'Boise Mountains, ID', 'boise mountains, id'])
      expect(await storm({ location, window_hours: '24' }, cities, NOW)).toMatchObject({ location: 'Boise Mountains, US', status: 'no_alert_in_force', answer: expect.stringContaining('(43.5, -115.5)') });
    for (const location of ['Boise Mountains area of Utah', 'Boise area of Idaho Mountains'])
      await expect(storm({ location, window_hours: '24' }, cities, NOW)).rejects.toThrow(/No place/);
  });
  it('leaves out an alert that ends before the window, and does not read an empty body as "no alert"', async () => {
    const steps = met(Array.from({ length: 60 }, (_, h) => hour(h, 10)));
    web([['api.met.no', steps], ['/points/', 404], ['/alerts/', { features: [{ properties: { event: 'Flood Warning', severity: 'Extreme', ends: '2026-12-29T03:00:00Z', expires: '', onset: null } }] }]]);
    expect(await storm({ location: 'Miami, FL', window_hours: 'tomorrow' }, cities, NOW)).toMatchObject({ status: 'no_alert_in_force', risk_level: 'LOW' });
    web([['api.met.no', steps], ['/points/', 404], ['/alerts/', {}]]);
    expect(await storm({ location: 'Miami, FL', window_hours: '24' }, cities, NOW)).toMatchObject({ status: 'alerts_not_read', official_alerts: null });
  });
  it('does not turn "alerts not read" into "no alert"', async () => {
    web([['api.met.no', met(day24)]]);
    const out = await storm({ location: 'Manila', window_hours: '24' }, cities, NOW);
    expect(out).toMatchObject({ status: 'alerts_not_read', official_alerts: null });
    web([['api.met.no', met(day24)], ['/points/', point], ['gridpoints', grid(10)], ['/alerts/', 500]]);
    const down = await storm({ location: 'Miami, FL', window_hours: '24' }, cities, NOW);
    expect(down).toMatchObject({ status: 'alerts_not_read', official_alerts: null, risk_level: 'SEVERE', peak_gust_kmh: 120 });
    expect(down.answer).toContain('did not answer');
  });
  it('puts an official alert above a calm forecast', async () => {
    web([['api.met.no', met(day24)], ['/points/', 404], ['/alerts/', { features: [{ properties: { event: 'Tornado Warning', severity: 'Extreme', ends: null, expires: '', onset: null } }] }]]);
    expect(await storm({ location: 'Miami, FL', window_hours: '24' }, cities, NOW)).toMatchObject({ status: 'alert_in_force', risk_level: 'SEVERE', official_alerts: ['Tornado Warning'] });
  });
  it('reads a date and refuses one that does not exist', () => {
    expect(day('December 5, 2026', '2026-12-29')).toBe('2026-12-05');
    expect(day('5 Dec 2026', '2026-12-29')).toBe('2026-12-05');
    expect(() => day('2026-02-30', '2026-12-29')).toThrow();
  });
  const station = (id: string, lat: number) => ({ id, icaoId: id, faaId: null, site: id, lat, lon: -0.12, state: 'EN', country: 'GB', siteType: ['METAR'] });
  const obs = (n: number, wx: string | null) => ({ data: Array.from({ length: n }, (_, i) => ({ utc_valid: `2026-12-26T${String(i).padStart(2, '0')}:20Z`, wxcodes: wx })) });
  const daily = (max: number) => ({ data: [{ max_tmpf: max, min_tmpf: 41, precip: null, max_gust: 34, tmpf_est: false, name: 'x' }] });
  it('says "a trace" and does not turn it into a measured 0', async () => {
    const miami = { ...station('KMIA', 25.8), lon: -80.29, state: 'FL', country: 'US', faaId: 'MIA' };
    const read = async (precip: number, precip_est = false) => {
      web([['stationinfo', [miami]], ['daily.json', { data: [{ ...daily(50).data[0], precip, precip_est }] }], ['obhistory.json', obs(24, '-SN')]]);
      return recorded({ location: 'Miami, FL', date: '2026-12-26' }, cities, NOW);
    };
    expect((await read(0.0001)).answer).toContain('a trace');
    expect((await read(0)).answer).toContain('Amount: 0 mm');
    expect(await read(0.5)).toMatchObject({ precipitation_mm: 12.7 });
    expect(await read(0.5, true)).toMatchObject({ precipitation_mm: null });
  });
  it('reads the reports of a past day abroad from the aviation weather service', async () => {
    const t0 = Date.parse('2026-12-26T00:20:00Z') / 1000, past = Array.from({ length: 26 }, (_, i) => ({ icaoId: 'AAAA', obsTime: t0 + (i - 1) * 3600, temp: i === 0 ? 30 : i === 13 ? 9 : 4, wxString: i === 5 ? '-RA' : null }));
    web([['stationinfo', [station('AAAA', 51.5)]], ['data/metar', past], ['power.larc', 404], ['mesonet', 403]]);
    // The report at 23:20 of the day before (30 degrees) does not count.
    expect(await recorded({ location: 'London', date: '2026-12-26' }, cities, NOW)).toMatchObject({ status: 'recorded', temp_max_c: 9, temp_min_c: 4, condition: 'rain reported', reports: 24, source: expect.stringContaining('Aviation Weather Center') });
  });
  it('takes the official daily record of the United States first', async () => {
    const at = (id: string, lat: number) => ({ stations: [{ id, name: `${id} AIRPORT` }], location: { coordinates: [-80.29, lat] } }), row = (STATION: string, more: object) => ({ STATION, DATE: '2026-12-26', TMAX: '20.6', TMIN: '10.6', PRCP: '13.7', SNOW: '0.0', PRCP_ATTRIBUTES: ',,W,2400', ...more });
    const read = async (rows: object[], location = 'Miami, FL') => { web([['search/v1', { results: [at('USC00000001', 25.77), at('USW00000002', 25.8), at('USW00000003', 25.9)] }], ['data/v1', rows], ['stationinfo', []], ['power.larc', 404]]); return recorded({ location, date: '2026-12-26' }, cities, NOW); };
    const a = await read([row('USW00000002', { WT03: '    1' }), row('USW00000003', { TMAX: '1.0' })]);
    expect(a).toMatchObject({ status: 'recorded', temp_max_c: 20.6, temp_min_c: 10.6, precipitation_mm: 13.7, precipitation_is: 'measured', condition: 'thunderstorms reported' }); expect(a.answer).toMatch(/high 20\.6°C \(69°F\), low 10\.6°C \(51°F\), 13\.7 mm \(0\.54 in\) of rain/);
    // A value that failed its quality check, or that is missing, sends us to the next station. A trace is not a dry day.
    expect(await read([row('USW00000002', { TMAX_ATTRIBUTES: ',I,W' }), row('USW00000003', { TMAX: '1.0', TMIN: '-2.0', PRCP: '0.0', PRCP_ATTRIBUTES: 'T,,W' })])).toMatchObject({ temp_max_c: 1, condition: 'rain or snow measured', answer: expect.stringContaining('only a trace') });
    expect((await read([row('USW00000002', { PRCP: '' })])).status).toBe('no_station');
    expect((await read([row('USW00000002', {})], 'London')).status).toBe('no_station');
  });
  it('skips a station with only a few reports', async () => {
    web([['stationinfo', [station('AAAA', 51.5), station('BBBB', 51.6)]], ['daily.json?station=AAAA', daily(90)], ['obhistory.json?station=AAAA', obs(4, null)], ['daily.json?station=BBBB', daily(50)], ['obhistory.json?station=BBBB', obs(24, '-RA')]]);
    const a = await recorded({ location: 'London', date: '2026-12-26' }, cities, NOW);
    expect(a).toMatchObject({ status: 'recorded', station: 'BBBB BBBB', temp_max_c: 10, temp_min_c: 5, precipitation_mm: null, condition: 'rain reported' });
    web([['stationinfo', [station('AAAA', 51.5)]], ['daily.json', daily(50)], ['obhistory.json', obs(24, 'SHSN VCSH')]]);
    expect(await recorded({ location: 'London', date: '2026-12-26' }, cities, NOW)).toMatchObject({ condition: 'snow reported', reports_with_rain_or_snow: 24 });
    web([['stationinfo', [station('AAAA', 51.5)]], ['daily.json', { data: [{ ...daily(50).data[0], tmpf_est: true }] }], ['obhistory.json', obs(24, null)]]);
    expect((await recorded({ location: 'London', date: '2026-12-26' }, cities, NOW)).status).toBe('no_station');
  });
  it('gives no record for a day that is not over, and does not say "none" when the archive is down', async () => {
    expect((await recorded({ location: 'London', date: '2026-12-29' }, cities, NOW)).status).toBe('not_over_yet');
    web([['stationinfo', [station('AAAA', 51.5)]], ['daily.json', 404], ['obhistory', 400]]);
    await expect(recorded({ location: 'London', date: '2026-12-26' }, cities, NOW)).rejects.toThrow(/did not answer/);
    web([['stationinfo', []]]);
    expect((await recorded({ location: 'London', date: '2026-12-26' }, cities, NOW)).status).toBe('no_station');
    const nasa = (max: number, mm: number) => ({ properties: { parameter: { T2M_MAX: { 20261226: max }, T2M_MIN: { 20261226: max < 0 ? max : 1 }, PRECTOTCORR: { 20261226: mm } } } });
    web([['stationinfo', []], ['power.larc', nasa(9.04, 3.21)]]);
    expect(await recorded({ location: 'London', date: '2026-12-26' }, cities, NOW)).toMatchObject({ status: 'estimated', temp_max_c: 9, precipitation_mm: 3.2, precipitation_is: 'model estimate', answer: expect.stringContaining('not a measurement') });
    web([['stationinfo', []], ['power.larc', nasa(-999, -999)]]);
    expect((await recorded({ location: 'London', date: '2026-12-26' }, cities, NOW)).status).toBe('no_station');
    web([['stationinfo', []], ['power.larc', nasa(-999, 3.21)]]);
    expect(await recorded({ location: 'London', date: '2026-12-26' }, cities, NOW)).toMatchObject({ status: 'estimated', temp_max_c: null, precipitation_mm: 3.2 });
    web([['stationinfo', []], ['power.larc', 403]]);
    expect((await recorded({ location: 'London', date: '2026-12-26' }, cities, NOW)).answer).toContain('could not be read');
    web([['stationinfo', 403], ['power.larc', nasa(9, 3.21)]]);
    expect((await recorded({ location: 'London', date: '2026-12-26' }, cities, NOW)).status).toBe('estimated');
    web([['stationinfo', [station('AAAA', 51.5)]], ['daily.json', daily(50)], ['obhistory.json', obs(24, '-RA')], ['power.larc', nasa(9, 3.21)]]);
    const mixed = await recorded({ location: 'London', date: '2026-12-26' }, cities, NOW);
    expect(mixed).toMatchObject({ status: 'recorded', temp_max_c: 10, precipitation_mm: 3.2, precipitation_is: 'model estimate' });
    expect(mixed.answer).toContain('model estimate by NASA');
  });
});

const lei = (name: string, more: { lei?: string; status?: string; reg?: string; j?: string; other?: string } = {}) => ({ attributes: { lei: more.lei ?? name, entity: { legalName: { name }, otherNames: more.other ? [{ name: more.other }] : [], transliteratedOtherNames: [], legalAddress: { addressLines: ['Street 1'], city: 'Town', region: null, country: 'DE', postalCode: '1' }, registeredAs: '7', jurisdiction: more.j ?? 'DE', status: more.status ?? 'ACTIVE', creationDate: null, expiration: { date: null, reason: null }, successorEntity: { name: null } }, registration: { status: more.reg ?? 'ISSUED', lastUpdateDate: '2026-12-14T00:00:00Z', nextRenewalDate: '2020-11-13T00:00:00Z', corroborationLevel: 'FULLY_CORROBORATED' } } });
describe('company and vendor', () => {
  it('leaves out the legal form only', () => {
    expect(core('TESLA, INC.')).toBe('tesla');
    expect(core('Siemens Aktiengesellschaft')).toBe(core('Siemens AG'));
    expect(core('BP p.l.c.')).toBe('bp');
    expect(core('Tesla Engineering Inc')).not.toBe('tesla');
  });
  it('says that an active record was not renewed', async () => {
    web([['gleif', { data: [lei('Wirecard AG', { reg: 'LAPSED' }), lei('Wirecard Technologies GmbH')] }]]);
    const a = await registry({ company: 'Wirecard AG', jurisdiction: 'Germany' });
    expect(a).toMatchObject({ status: 'active_but_record_not_renewed', active: true });
    expect(a.answer).toContain('due on 2020-11-13');
  });
  it('does not choose between two companies, and drops duplicate records', async () => {
    web([['gleif', { data: [lei('Acme GmbH', { lei: 'A' }), lei('Acme AG', { lei: 'B' })] }]]);
    expect(await registry({ company: 'Acme', jurisdiction: 'Germany' })).toMatchObject({ status: 'several_companies', legal_name: null, active: null });
    web([['gleif', { data: [lei('Acme AG', { lei: 'A' }), lei('Acme AG', { lei: 'B', reg: 'DUPLICATE' })] }]]);
    expect((await registry({ company: 'Acme AG', jurisdiction: 'Germany' })).status).toBe('active');
  });
  it('takes the company whose legal form was named in another spelling', async () => {
    web([['gleif', { data: [lei('Acme Aktiengesellschaft', { lei: 'A' }), lei('Acme GmbH', { lei: 'B' }), lei('ACME', { lei: 'C', j: 'BE' })] }]]);
    const a = await registry({ company: 'Acme AG', jurisdiction: '' });
    expect(a).toMatchObject({ status: 'active', lei: 'A', legal_name: 'Acme Aktiengesellschaft' });
    expect(a.answer).toContain('2 other companies have almost the same name');
    expect((await registry({ company: 'Acme', jurisdiction: 'Germany' })).status).toBe('several_companies');
  });
  it('does not give a company of another state or country', async () => {
    web([['gleif', { data: [lei('Acme Inc', { j: 'US-DE' })] }]]);
    const a = await registry({ company: 'Acme Inc', jurisdiction: 'Texas' });
    expect(a).toMatchObject({ status: 'not_in_this_register', active: null });
    expect(a.answer).toContain('US-DE');
    expect((await registry({ company: 'Acme Inc', jurisdiction: 'Germany' })).status).toBe('not_in_this_register');
    expect(await registry({ company: 'Acme LLC', jurisdiction: 'Delaware' })).toMatchObject({ status: 'other_legal_form', active: null, lei: null });
    expect((await registry({ company: 'Acme Incorporated', jurisdiction: 'Delaware' })).status).toBe('active');
    web([['gleif', { data: [lei('Other Inc', { j: 'US-DE' })], meta: { pagination: { total: 900 } } }]]);
    expect((await registry({ company: 'Acme', jurisdiction: 'Delaware' })).status).toBe('search_incomplete');
    web([['gleif', { data: [lei('Acme Ltd', { j: 'GB' })] }]]);
    expect((await registry({ company: 'Acme Limited', jurisdiction: 'Scotland' })).answer).toContain('does not show if that is Scotland');
    await expect(registry({ company: 'Acme Inc', jurisdiction: 'x'.repeat(50) })).rejects.toThrow(/only the country/);
  });
  it('follows a well-known name to the legal name, only when one item has exactly that name', async () => {
    const LEI = 'YEH5ZCD6E441RHVHD759';
    const item =  ({ entities: { Q1: { claims: { P1278: [{ rank: 'normal', mainsnak: { datavalue: { value: LEI } } }] } } } });
    const table = (label: string): [string, unknown][] => [[`lei-records/${LEI}`, { data: lei('Bayerische Motoren Werke Aktiengesellschaft', { lei: LEI }) }], ['gleif', { data: [] }], ['wbsearchentities', { search: [{ id: 'Q1', match: { text: label } }] }], ['wbgetentities', item]];
    web(table('BMW AG'));
    const a = await registry({ company: 'BMW AG', jurisdiction: '' });
    expect(a).toMatchObject({ status: 'active', lei: LEI });
    expect(a.answer).toContain('Wikidata links this name');
    expect((await registry({ company: 'BMW AG', jurisdiction: 'France' })).status).toBe('not_in_this_register');
    web([[`lei-records/${LEI}`, { data: lei('Bayerische Motoren Werke Aktiengesellschaft', { lei: LEI, reg: 'ANNULLED' }) }], ...table('BMW AG').slice(1)]);
    expect((await registry({ company: 'BMW AG', jurisdiction: '' })).status).toBe('not_in_this_register');
    web([['gleif', { data: [] }], ['wbsearchentities', { search: ['Q1', 'Q2'].map((id) => ({ id, match: { text: 'BMW AG' } })) }]]);
    expect((await registry({ company: 'BMW AG', jurisdiction: '' })).status).toBe('not_in_this_register');
    web([['gleif', { data: [] }], ['wbsearchentities', 403]]);
    expect((await registry({ company: 'BMW AG', jurisdiction: '' })).answer).toContain('could not look for a better known name');
    web([[`lei-records/${LEI}`, 403], ...table('BMW AG').slice(1)]);
    await expect(registry({ company: 'BMW AG', jurisdiction: '' })).rejects.toThrow();
    web(table('BMW Museum'));
    expect((await registry({ company: 'BMW AG', jurisdiction: '' })).status).toBe('not_in_this_register');
  });
  it('does not say that a company does not exist', async () => {
    web([['gleif', { data: [lei('Other AG')] }]]);
    expect(await registry({ company: 'Acme', jurisdiction: 'Germany' })).toMatchObject({ status: 'not_in_this_register', active: null });
    await expect(registry({ company: 'Acme', jurisdiction: 'Narnia' })).rejects.toThrow(/not a country/);
  });
  const vies = (name: string, isValid = true, userError = isValid ? 'VALID' : 'INVALID') => ({ isValid, userError, name, address: '---', requestDate: '' });
  it('checks whose VAT number it is', async () => {
    web([['vies', vies('GOOGLE IRELAND LIMITED')]]);
    expect((await vendor({ vendor: 'Google Ireland', vat_number: 'IE 6388047V' })).status).toBe('valid_and_name_fits');
    expect(await vendor({ vendor: 'Acme', vat_number: 'IE6388047V' })).toMatchObject({ status: 'valid_but_other_name', valid: true, name_matches: false });
    expect(await vendor({ vendor: 'Google Ireland Logistics', vat_number: 'IE6388047V' })).toMatchObject({ status: 'valid_but_name_differs_in_part', name_matches: false });
    expect((await vendor({ vendor: 'Google Ireland', vat_number: 'Is the VAT number IE6388047V valid?' })).vat_number).toBe('IE6388047V');
    for (const n of ['IE6388047V/99', 'Compare the numbers IE6388047V and DE811569869']) await expect(vendor({ vendor: 'x', vat_number: n })).rejects.toThrow(/one VAT/);
    web([['vies', vies('Acme AG')]]);
    expect(await vendor({ vendor: 'Acme GmbH', vat_number: 'DE811569869' })).toMatchObject({ status: 'valid_but_name_differs_in_part', name_matches: false });
    expect((await vendor({ vendor: 'Acme Aktiengesellschaft', vat_number: 'DE811569869' })).status).toBe('valid_and_name_fits');
    web([['vies', vies('---')]]);
    expect((await vendor({ vendor: 'Acme', vat_number: 'DE811569869' })).status).toBe('valid_owner_not_confirmed');
  });
  it('does not turn a silent register into "invalid"', async () => {
    web([['vies', vies('---', false, 'MS_UNAVAILABLE')]]);
    expect(await vendor({ vendor: 'Acme', vat_number: 'DE811569869' })).toMatchObject({ status: 'register_not_available', valid: null });
    web([['vies', vies('---', false)]]);
    expect(await vendor({ vendor: 'Acme', vat_number: 'DE811569869' })).toMatchObject({ status: 'not_valid', valid: false });
    expect(await vendor({ vendor: 'Acme', vat_number: 'GB123456789' })).toMatchObject({ status: 'not_covered', valid: null });
  });
});

const work = (title: string, more: object = {}) => ({ DOI: `10.1/${title.length}`, title: [title], type: 'journal-article', ...more });
describe('papers', () => {
  it('finds a retraction in the notices or in the title', () => {
    expect(standing(work('A', { 'updated-by': [{ DOI: '10.1/n', type: 'retraction', updated: { 'date-parts': [[2020, 6, 5]] } }, { DOI: '10.1/e', type: 'erratum' }] }))).toEqual({ label: 'retracted', since: '2020-06-05', notice: '10.1/n' });
    expect(standing(work('RETRACTED: B')).label).toBe('retracted');
    expect(standing(work('(Retracted) Trial of X')).label).toBe('retracted');
    expect(standing(work('Retracted articles in oncology')).label).toBeNull();
    expect(standing(work('C', { 'updated-by': [{ DOI: '10.1/e', type: 'erratum' }] })).label).toBeNull();
  });
  const found = (items: object[]) => ({ message: { 'total-results': 999, items } });
  it('takes a DOI out of a sentence', async () => {
    for (const [q, d] of [['See (10.1038/nature14539).', '10.1038/nature14539'], ['10.1016/S0140-6736(20)31180-6', '10.1016/S0140-6736(20)31180-6']]) { const asked = web([['crossref', { message: work('T') }]]); await papers({ query: q }); expect(asked[0]).toBe(`https://api.crossref.org/works/${encodeURIComponent(d)}`); }
  });
  it('answers in time when a source is slow, and says what is missing', async () => {
    let slowEmpty = false;
    const slow = (late: string[]) => vi.stubGlobal('fetch', async (url: string) => {
      if (late.some((k) => url.includes(k))) await new Promise((r) => setTimeout(r, 1500));
      return Response.json(url.includes('datacite') ? { data: slowEmpty ? [] : [arx('Graph networks')] } : found(slowEmpty ? [] : [work('Graph networks for birds')]));
    });
    const timed = async (late: string[], query = 'graph networks') => { slow(late); const t = Date.now(); const a = await papers({ query }, 200, 400).catch((e) => String(e)); expect(Date.now() - t).toBeLessThan(1200); return a as Awaited<ReturnType<typeof papers>>; };
    expect((await timed(['query.title'])).answer).toContain('by title alone, did not finish');
    slowEmpty = true; expect(await timed(['query.title'])).toMatchObject({ status: 'search_incomplete', answer: expect.stringContaining('by title alone did not finish') }); slowEmpty = false;
    expect((await timed(['datacite'])).answer).toContain('arXiv could not be read');
    expect((await timed(['query.bibliographic'])).answer).toContain('only preprints of arXiv');
    expect(await timed(['crossref', 'datacite'])).toContain('no reply in time');
    expect(await timed(['crossref'], '10.1234/x')).toContain('no reply in time');
  });
  it('leaves out pages that are no paper', async () => {
    web([['crossref', found([work('Contents'), work('Guide for Authors'), work('Front Matter'), work('Contents of heavy metals in rice')])], ['datacite', { data: [] }]]);
    expect((await papers({ query: 'contents of heavy metals in rice' })).paper_titles).toEqual(['Contents of heavy metals in rice']);
  });
  it('does not search for the words that say what to print', () => {
    expect(words('Electrochemistry bibliography check, full title, lead authors, year, and journal.')).toEqual(['electrochemistry']);
    expect(words('full name matching')).toEqual(['full', 'name', 'matching']);
    expect(words('lead poisoning in children, ten year follow up')).toEqual(['lead', 'poisoning', 'children', 'ten', 'year', 'follow', 'up']);
  });
  it('marks weak matches and leaves out notices', async () => {
    web([['crossref', found([work('Cooking with garlic')])]]);
    expect((await papers({ query: 'quantum error correction surface codes' })).status).toBe('only_weak_matches');
    web([['crossref', found([work('Retraction: Graph networks for drugs', { 'update-to': [{ DOI: 'x', type: 'retraction' }] }), work('RETRACTED: Graph networks for drugs'), work('Graph networks in drug design')])]]);
    const a = await papers({ query: 'Find papers about graph networks for drug design' });
    expect(a).toMatchObject({ status: 'found_some_flagged', total_matches: 2 });
    expect(a.answer).toContain('RETRACTED');
  });
  const arx = (title: string, id = '10.48550/arxiv.1') => ({ id, attributes: { titles: [{ title }], creators: [{ familyName: 'Vaswani', givenName: 'Ashish' }], publicationYear: 2017 } });
  it('puts the paper whose title was named before its copies', async () => {
    web([['crossref', found([work('Attention Is All You Need', { DOI: '10.1/copy' }), work('Attention in all birds you need')])], ['datacite', { data: [arx('Not All Attention Is All You Need', '10.48550/arxiv.2'), arx('Attention Is All You Need')] }]]);
    const a = await papers({ query: 'Find the paper "Attention Is All You Need"' });
    expect((a.dois as string[])[0]).toBe('10.48550/arxiv.1');
    expect(a.status).toBe('found');
    expect(a.answer).toContain('A preprint is not peer reviewed');
    web([['crossref', found([work('Deep Residual Learning', { DOI: '10.1/real', 'is-referenced-by-count': 9000, issued: { 'date-parts': [[2018]] } })])], ['datacite', { data: [arx('Deep Residual Learning')] }]]);
    expect(((await papers({ query: 'Deep Residual Learning' })).dois as string[])[0]).toBe('10.1/real');
  });
  it('puts the first paper before later records with its title, and asks for the title inside a longer question', async () => {
    const copy = (n: number, more = {}) => work('Attention Is All You Need', { DOI: `10.9/copy${n}`, author: [{ family: 'Vaswani', given: 'Ashish' }], issued: { 'date-parts': [[2025]] }, ...more });
    const asked = web([['crossref', found([copy(1), copy(2), copy(3, { 'updated-by': [{ DOI: '10.9/n', type: 'retraction' }] })])], ['datacite', { data: [arx('Attention Is All You Need')] }]]);
    const a = await papers({ query: 'attention is all you need transformer' });
    expect(decodeURIComponent(asked.find((u) => u.includes('datacite'))!).replace(/\+/g, ' ')).toContain('OR titles.title:"attention is all you need"');
    expect(a.dois).toEqual(['10.48550/arxiv.1', '10.9/copy3']);
    expect(a.answer).toContain('2 more records have the same title and first author under another DOI (10.9/copy1, 10.9/copy2)');
  });
  it('keeps two authors with one family name apart, and does not lose a retraction at the end of the list', async () => {
    const by = (given: string, n: number) => work('Graph Models', { DOI: `10.7/${n}`, author: [{ family: 'Chen', given }] });
    web([['crossref', found([by('Alice', 1), by('Bob', 2), by('Alice J.', 3), ...[4, 5, 6].map((n) => work(`Graph Models part ${n}`, { DOI: `10.7/${n}` })), work('RETRACTED: Graph Models of cells', { DOI: '10.7/bad' })])], ['datacite', { data: [] }]]);
    const a = await papers({ query: 'graph models' });
    expect(a).toMatchObject({ status: 'found_some_flagged', dois: ['10.7/1', '10.7/2', '10.7/4', '10.7/5', '10.7/bad'] });
    expect(a.answer).toContain('1 more record has the same title and first author under another DOI (10.7/3)');
    const asked = web([['crossref', found([])], ['datacite', { data: [] }]]);
    await papers({ query: 'explain "Attention Is All You Need" for beginners' });
    expect(decodeURIComponent(asked.find((u) => u.includes('datacite'))!).replace(/\+/g, ' ')).toContain('OR titles.title:"attention is all you need"');
  });
  it('says so when arXiv is silent, and looks there for a DOI that Crossref lacks', async () => {
    web([['crossref', found([work('Graph networks')])], ['datacite', 500]]);
    expect((await papers({ query: 'graph networks' })).answer).toContain('arXiv could not be read');
    web([['crossref', 404], ['datacite', { data: arx('Attention Is All You Need') }]]);
    const a = await papers({ query: '10.48550/arXiv.1706.03762' });
    expect(a).toMatchObject({ status: 'found', source: 'DataCite' });
    expect(a.answer).toContain('could not check');
    web([['crossref', 404], ['datacite', 404]]);
    expect((await papers({ query: '10.9999/none' })).status).toBe('not_found');
  });
  it('keeps a paper that was named, whatever the other words are', async () => {
    web([['crossref', found([work('Cats fish birds and pigs', { DOI: '10.1/c' }), work('Deep Graph Models', { DOI: '10.1/d' })])]]);
    expect(((await papers({ query: 'Explain "Deep Graph Models" for cats fish birds and pigs' })).dois as string[])).toContain('10.1/d');
    web([['crossref', found([work('Deep Neural Networks', { DOI: '10.1/s', 'is-referenced-by-count': 2000 }), work('Deep Neural Networks for Birds', { DOI: '10.1/l', 'is-referenced-by-count': 3 })])]]);
    expect(((await papers({ query: '"Deep Neural Networks for Birds"' })).dois as string[])[0]).toBe('10.1/l');
  });
  it('uses arXiv alone when Crossref is down, and does not call a failed search "nothing"', async () => {
    web([['crossref', 403], ['datacite', { data: [arx('Graph Models')] }]]);
    const a = await papers({ query: 'graph models' });
    expect(a).toMatchObject({ status: 'found', crossref_loose_matches: null });
    expect(a.answer).toContain('Crossref did not answer');
    web([['crossref', 403], ['datacite', 403]]);
    await expect(papers({ query: 'graph models' })).rejects.toThrow();
    web([['crossref', found([])], ['datacite', 403]]);
    expect((await papers({ query: 'graph models' })).status).toBe('search_incomplete');
  });
  it('flags a withdrawn title and a dataset in DataCite, and a broken reply is not "no such DOI"', async () => {
    web([['crossref', 404], ['datacite', { data: arx('WITHDRAWN: Deep Graph Models') }]]);
    expect(await papers({ query: '10.48550/arXiv.1' })).toMatchObject({ status: 'found_but_flagged', answer: expect.stringContaining('Do not rely') });
    const set = arx('Bird counts', '10.1234/data');
    web([['crossref', 404], ['datacite', { data: { ...set, attributes: { ...set.attributes, types: { resourceTypeGeneral: 'Dataset' } } } }]]);
    expect(await papers({ query: '10.1234/data' })).toMatchObject({ status: 'found_but_not_a_paper' });
    web([['crossref', 404], ['datacite', {}]]);
    await expect(papers({ query: '10.1234/data' })).rejects.toThrow();
  });
  it('keeps the short answer inside 80 characters', async () => {
    web([['crossref', found([work(`Graph networks ${'x'.repeat(200)}`)])]]);
    expect(String((await papers({ query: 'graph networks' })).brief).length).toBeLessThanOrEqual(80);
  });
});

describe('packages', () => {
  const has = (...v: string[]) => ({ versions: v.map((version, i) => ({ versionKey: { version }, isDefault: i === v.length - 1 })) });
  it('reads the usual ways to write a package', () => {
    expect(target('npm:@babel/traverse@7.22.0')).toEqual({ home: 'npm', name: '@babel/traverse', version: '7.22.0' });
    expect(target('django==3.2')).toEqual({ home: 'pypi', name: 'django', version: '3.2' });
    expect(target('org.a:core:2.14.1')).toEqual({ home: 'maven', name: 'org.a:core', version: '2.14.1' });
    expect(target('Is the npm package axios secure?')).toEqual({ home: 'npm', name: 'axios', version: null });
    for (const t of ['0xdAC17F958D2ee523a2206206994597C13D831ec7', 'https://example.com', 'function a(){ return 1 }', 'lodash and axios']) expect(target(t)).toBeNull();
  });
  it('reads addresses, a package called like a language, and refuses ranges', () => {
    expect(target('https://pypi.org/project/Django/3.2/')).toEqual({ home: 'pypi', name: 'Django', version: '3.2' });
    expect(target('https://www.npmjs.com/package/@babel/core/v/7.1.0')).toEqual({ home: 'npm', name: '@babel/core', version: '7.1.0' });
    expect(target('npm typescript')).toEqual({ home: 'npm', name: 'typescript', version: null });
    expect(() => target('django~=3.2')).toThrow(/range/);
    for (const t of ['pkg:npm/lodash@4.17.20 and pkg:npm/axios@1.0.0', 'pkg:npm/%ZZ@1', 'pkg:npm/..@1']) expect(target(t)).toBeNull();
  });
  it('does not take an error of a source as "no flaw" or "no package"', async () => {
    web([['deps.dev', has('1.0.0')], ['osv', { error: 'unavailable' }]]);
    await expect(packages({ target: 'npm lodash 1.0.0' })).rejects.toThrow(/OSV/);
    web([['deps.dev', has('1.0.0')], ['osv', []]]);
    await expect(packages({ target: 'npm lodash 1.0.0' })).rejects.toThrow(/osv/);
    web([['deps.dev', {}]]);
    await expect(packages({ target: 'npm lodash 1.0.0' })).rejects.toThrow(/deps.dev/);
  });
  it('counts one flaw once', () => {
    const m = merge([{ id: 'GHSA-1', aliases: ['CVE-1'], database_specific: { severity: 'HIGH' } }, { id: 'PYSEC-1', aliases: ['CVE-1'] }, { id: 'GHSA-2', aliases: [], withdrawn: 'x' }]);
    expect(m).toHaveLength(1);
    expect(m[0]).toMatchObject({ id: 'CVE-1', severity: 'HIGH' });
  });
  it('does not give 0 flaws for a version that does not exist', async () => {
    const asked = web([['deps.dev', has('1.0.0', '1.1.0')]]);
    expect(await packages({ target: 'npm lodash 9.9.9' })).toMatchObject({ status: 'no_such_version', vulnerability_count: null, verdict: null });
    expect(asked.some((u) => u.includes('osv'))).toBe(true); // a version that is gone can have been harmful
    web([['deps.dev', 404]]);
    expect(await packages({ target: 'npm nopkg 1.0.0' })).toMatchObject({ status: 'no_such_package', vulnerability_count: null });
  });
  it('gives no "Secure" for 0 known flaws, and marks malware', async () => {
    web([['deps.dev', has('1.0.0')], ['osv', {}]]);
    expect(await packages({ target: 'npm lodash 1.0.0' })).toMatchObject({ status: 'no_known_flaw', vulnerability_count: 0, verdict: null });
    web([['deps.dev', has('1.0.0')], ['osv', { vulns: [{ id: 'MAL-2026-1' }] }]]);
    expect(await packages({ target: 'npm lodash 1.0.0' })).toMatchObject({ status: 'malicious', verdict: 'Insecure' });
  });
  it('does not choose between two registries', async () => {
    web([['deps.dev', has('1.0.0')]]);
    expect(await packages({ target: 'requests' })).toMatchObject({ status: 'several_packages', verdict: null });
  });
});

/** A ZIP archive with one file. */
const zip = (text: string) => {
  const d = deflateRawSync(Buffer.from(text)), b = Buffer.alloc(30 + d.length + 46 + 22);
  d.copy(b, 30);
  const c = 30 + d.length, e = c + 46;
  b.writeUInt32LE(0x02014b50, c); b.writeUInt16LE(8, c + 10); b.writeUInt32LE(d.length, c + 20);
  b.writeUInt32LE(0x06054b50, e); b.writeUInt32LE(c, e + 16);
  return new Uint8Array(b);
};
describe('power', () => {
  it('does not take a nearby market', () => {
    expect(zone('TH_NP15_GEN-APND')).toMatchObject({ grid: 'CAISO', id: 'TH_NP15_GEN-APND' });
    expect(zone('SP15')).toMatchObject({ id: 'TH_SP15_GEN-APND' });
    expect(zone('zone J New York')).toMatchObject({ grid: 'NYISO', id: 'N.Y.C.' });
    expect(zone('BE')).toMatchObject({ id: 'BE' });
    for (const t of ['HB_WEST', 'PJM Western Hub', 'What will be the price in zone X', 'ES', 'West Virginia']) expect(zone(t)).toBeNull();
  });
  it('keeps the time zone, and says when it took one', () => {
    expect(start('2026-12-28T12:00:00+01:00', 'UTC')).toEqual({ ms: Date.parse('2026-12-28T11:00:00Z'), assumed: false });
    expect(start('2026-12-28 09:00', 'America/Los_Angeles')).toEqual({ ms: Date.parse('2026-12-28T17:00:00Z'), assumed: true });
    expect(() => start('2026-12-28', 'UTC')).toThrow(/hour/);
    expect(() => start('2026-12-28 6:00 PM', 'Europe/Paris')).toThrow(/24 hours/);
    expect(() => start('2026-12-28 12:00 EST', 'America/Los_Angeles')).toThrow(/zone/);
    expect(() => start('2026-12-28T12:00+25:00', 'UTC')).toThrow(/zone/);
    for (const t of ['2026-03-08 02:30', '2026-11-01 01:30']) expect(() => start(t, 'America/New_York')).toThrow(/clock/);
  });
  const csv = 'INTERVALSTARTTIME_GMT,LMP_TYPE,MW\n2026-12-28T17:00:00-00:00,MCE,9\n2026-12-28T17:00:00-00:00,LMP,45.5\n';
  it('reads the LMP row of the archive', async () => {
    expect(await unzip(zip(csv))).toBe(csv);
    web([['oasis', zip(csv)]]);
    expect(await power({ node_or_zone: 'TH_NP15_GEN-APND', interval_start: '2026-12-28T17:00:00Z' }, new Map(), NOW)).toMatchObject({ status: 'published', lmp_usd_per_mwh: 45.5, currency: 'USD' });
    expect(await power({ node_or_zone: 'TH_NP15_GEN-APND', interval_start: '2026-12-28T18:00:00Z' }, new Map(), NOW)).toMatchObject({ status: 'no_price', lmp_usd_per_mwh: null });
  });
  it('does not turn a missing hour or an empty price into a number', async () => {
    const ny = (rows: string) => web([['nyiso', `"Time Stamp","Name","PTID","LBMP"\n${rows}`]]);
    const ask = () => power({ node_or_zone: 'NYISO N.Y.C.', interval_start: '2026-12-28T06:00:00Z' }, new Map(), NOW);
    ny('12/28/2026 00:00,N.Y.C.,1,10\n12/28/2026 01:00,N.Y.C.,1,11');
    expect((await ask()).lmp_usd_per_mwh).toBe(11);
    ny('12/28/2026 00:00,N.Y.C.,1,10\n12/28/2026 02:00,N.Y.C.,1,80');
    expect(await ask()).toMatchObject({ status: 'source_unavailable', price_per_mwh: null });
    web([['oasis', zip('INTERVALSTARTTIME_GMT,LMP_TYPE,MW\n2026-12-28T17:00:00-00:00,LMP,\n')]]);
    expect(await power({ node_or_zone: 'SP15', interval_start: '2026-12-28T17:00:00Z' }, new Map(), NOW)).toMatchObject({ status: 'source_unavailable', price_per_mwh: null });
  });
  it('gives the zones of Sweden and Norway, by code and by city', async () => {
    const rows = Array.from({ length: 96 }, (_, i) => ({ EUR_per_kWh: i / 1000, time_start: new Date(Date.parse('2026-12-28T00:00:00+01:00') + i * 900_000).toISOString() })), ask = (node_or_zone: string) => power({ node_or_zone, interval_start: '2026-12-28T17:00:00Z' }, new Map(), NOW);
    web([['elprisetjustnu.se/api/v1/prices/2026/12-28_SE3', rows], ['hvakosterstrommen.no/api/v1/prices/2026/12-28_NO5', rows]]);
    const a = await ask('SE3'); expect(a).toMatchObject({ status: 'published', price_per_mwh: 72, currency: 'EUR', interval_minutes: 15, hour_average_per_mwh: 73.5, source: expect.stringContaining('Elpriset just nu.se') }); expect(a.answer).toContain('middle Sweden (Stockholm)');
    expect(await ask('Bergen')).toMatchObject({ status: 'published', node_or_zone: 'NO5' });
    expect(['SE_4', 'Malmö', 'Luleå, Sweden', 'Tromsø', 'NO2', 'se1'].map((x) => zone(x)?.id)).toEqual(['SE4', 'SE4', 'SE1', 'NO4', 'NO2', 'SE1']); expect(zone('Osloer Strasse')).toBeNull(); expect(zone('Bergen, NY')).toBeNull(); expect(zone('Stockholm, Sweden')?.id).toBe('SE3');
  });
  it('takes the price from SMARD when Energy-Charts does not answer, each country from its own series', async () => {
    const day = Date.parse('2026-12-27T23:00:00Z'), week = day;
    web([['energy-charts', 500], ['index_quarterhour', { timestamps: [week + 7 * 86400_000, week, week - 7 * 86400_000] }], [`quarterhour_${week}`, { series: Array.from({ length: 192 }, (_, i) => [day + i * 900_000, i < 100 ? i : null]) }]]);
    expect(await power({ node_or_zone: 'DE-LU', interval_start: '2026-12-28T17:00:00Z' }, new Map(), NOW)).toMatchObject({ status: 'published', price_per_mwh: 72, hour_average_per_mwh: 73.5, interval_minutes: 15, currency: 'EUR' });
    web([['energy-charts', 404], ['index_quarterhour', { timestamps: [week] }], [`quarterhour_${week}`, { series: [[Date.parse('2026-12-28T17:00:00Z'), 5]] }]]);
    expect((await power({ node_or_zone: 'DE-LU', interval_start: '2026-12-28T17:00:00Z' }, new Map(), NOW)).price_per_mwh).toBe(5);
    web([['energy-charts', 500], ['256/DE/index_quarterhour', { timestamps: [week] }], [`256_DE_quarterhour_${week}`, { series: [[Date.parse('2026-12-28T17:00:00Z'), 61]] }]]);
    expect(await power({ node_or_zone: 'NL', interval_start: '2026-12-28T17:00:00Z' }, new Map(), NOW)).toMatchObject({ price_per_mwh: 61, source: expect.stringContaining('SMARD') });
    web([['energy-charts', 500]]);
    expect(await power({ node_or_zone: 'SE4', interval_start: '2026-12-28T17:00:00Z' }, new Map(), NOW)).toMatchObject({ status: 'source_unavailable', price_per_mwh: null });
  });
  it('gives Great Britain its own index, and no price when nothing was traded', async () => {
    const row = (startTime: string, price: number, volume: number, dataProvider = 'APXMIDP') => ({ startTime, dataProvider, price, volume });
    web([['elexon', { data: [row('2026-12-28T17:30:00Z', 90, 100), row('2026-12-28T17:00:00Z', 80, 100), row('2026-12-28T17:00:00Z', 0, 0, 'N2EXMIDP'), row('2026-12-28T18:00:00Z', 0, 0)] }]]);
    const ask = (interval_start: string, node_or_zone = 'GB') => power({ node_or_zone, interval_start }, new Map(), NOW);
    expect(await ask('2026-12-28T17:10:00Z')).toMatchObject({ status: 'published', price_per_mwh: 80, hour_average_per_mwh: 85, interval_minutes: 30, currency: 'GBP', lmp_usd_per_mwh: null, market: 'short-term market index' });
    expect(await ask('2026-12-28T18:00:00Z', 'the UK')).toMatchObject({ status: 'no_price', price_per_mwh: null });
    expect(await ask(new Date(NOW + 3600_000).toISOString(), 'Scotland')).toMatchObject({ status: 'not_published_yet', node_or_zone: 'GB' });
    expect((await ask('2026-12-28T17:00:00Z')).source).toContain('© Elexon Limited');
    expect(zone('London, UK')).toMatchObject({ grid: 'GB' });
    for (const t of ['Northern Ireland', 'Britain and Northern Ireland', 'New Britain, Connecticut', 'Scotland, Connecticut', 'Belfast, UK', 'Wales, Maine', 'New England', 'New South Wales']) expect(zone(t)).toBeNull();
  });
  it('does not put euros in the dollar field, and does not guess the future', async () => {
    const s = Date.parse('2026-12-28T12:00:00Z') / 1000;
    web([['bzn=NL', { license_info: 'CC BY 4.0', unit: 'EUR / MWh', unix_seconds: Array.from({ length: 96 }, (_, i) => s - 13 * 3600 + i * 900), price: Array.from({ length: 96 }, (_, i) => i) }], ['bzn=HU', { license_info: 'private use only', unit: 'EUR / MWh', unix_seconds: [s], price: [1] }]]);
    expect(await power({ node_or_zone: 'NL', interval_start: '2026-12-28T12:00:00Z' }, new Map(), NOW)).toMatchObject({ lmp_usd_per_mwh: null, price_per_mwh: 52, hour_average_per_mwh: 53.5, currency: 'EUR', interval_minutes: 15 });
    web([['bzn=FR', { license_info: 'CC BY 4.0', unit: 'EUR/MWh', unix_seconds: [0, 1, 2, 3].map((i) => s + i * 900), price: [52, null, null, null] }], ['bzn=HU', { license_info: 'private use only', unit: 'EUR / MWh', unix_seconds: [s], price: [1] }]]);
    expect(await power({ node_or_zone: 'FR', interval_start: '2026-12-28T12:30:00Z' }, new Map(), NOW)).toMatchObject({ status: 'no_price', price_per_mwh: null });
    expect((await power({ node_or_zone: 'HU', interval_start: '2026-12-28T12:00:00Z' }, new Map(), NOW)).status).toBe('not_licensed');
    expect((await power({ node_or_zone: 'NL', interval_start: '2027-02-01T12:00:00Z' }, new Map(), NOW)).status).toBe('not_published_yet');
  });
});

describe('rates', () => {
  const table: Table = { SOFR: { pct: 4.22, date: '2026-12-24' }, SOFR30: { pct: 4.09, date: '2026-12-28' }, EFFR: { pct: 4.14, date: '2026-12-24' }, TARGET: { pct: 4.25, low: 4, date: '2026-12-24' }, IUDBEDR: { pct: 4, date: '2026-12-23' } };
  const ask = (rate: string, now = NOW) => rates({ rate }, async () => table, now);
  it('keeps rates with similar names apart', async () => {
    expect((await ask('What is the current SOFR rate?')).rate_pct).toBe(4.22);
    expect((await ask('30-day average SOFR')).rate_pct).toBe(4.09);
    expect(await ask('federal funds target range')).toMatchObject({ rate_pct: 4.25, rate_low_pct: 4 });
    expect((await ask('effective federal funds rate')).rate_pct).toBe(4.14);
    expect((await ask('Bank of England base rate')).rate_pct).toBe(4);
  });
  it('keeps the ECB rate apart from a home loan, and gives the bound that was asked for', async () => {
    const ecb = async () => ({ MRR_FR: { pct: 2.9, date: '2026-12-29' } });
    expect((await rates({ rate: 'ECB main refinancing rate' }, ecb, NOW)).rate_pct).toBe(2.9);
    for (const q of ['federal funds target lower bound', 'lower bound of the federal funds rate']) expect((await ask(q)).rate_pct).toBe(4);
    expect(await ask('SOFR on 2026-12-30')).toMatchObject({ rate_pct: null });
    expect((await ask('SOFR on 2026-12-24')).rate_pct).toBe(4.22);
  });
  it('gives no number for another rate, country or day', async () => {
    for (const r of ['3-month term SOFR', 'SOFR Index', 'Euribor', 'UK prime rate', '30-year fixed mortgage', 'mortgage rate UK', 'Treasury yield', '10-year Japan government bond yield', 'Japan policy rate', 'SOFR on 2026-11-02', 'SOFR last month', 'SOFR in 2022', 'car loan']) expect(await ask(r), r).toMatchObject({ status: 'not_covered', rate_pct: null });
    expect(await ask('3 month USD LIBOR')).toMatchObject({ status: 'ended', rate_pct: null });
  });
  it('does not call an old value current', async () => expect(await ask('SOFR', NOW + 20 * 864e5)).toMatchObject({ status: 'stale', rate_pct: null, last_rate_pct: 4.22 }));
});

describe('settings for the network', () => {
  it('uses the same names in the route, the input and the mapping', () => {
    const index = readFileSync(new URL('../src/index.ts', import.meta.url), 'utf8');
    for (const f of readdirSync(new URL('../yaml/', import.meta.url)).filter((x) => x.endsWith('.yaml'))) {
      const y = readFileSync(new URL(`../yaml/${f}`, import.meta.url), 'utf8');
      const path = /external_path: (\S+)/.exec(y)![1];
      expect(index, f).toContain(`'${path}'`);
      const sent = [...y.slice(y.indexOf('params:'), y.indexOf('semantics:')).matchAll(/- name: (\w+)/g)].map((m) => m[1]).sort();
      const props = [...y.slice(y.indexOf('input_schema:'), y.indexOf('output_schema:')).matchAll(/^    (\w+):$/gm)].map((m) => m[1]).sort();
      expect(props, f).toEqual(sent);
      for (const n of sent) expect(index, `${f} ${n}`).toMatch(new RegExp(`'${n}'`));
    }
  });
});
