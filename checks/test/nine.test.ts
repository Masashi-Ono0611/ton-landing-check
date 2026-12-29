import { readFileSync, readdirSync } from 'node:fs';
import { deflateRawSync } from 'node:zlib';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { forget } from '../src/price.ts';
import { merge, packages, target } from '../src/packages.ts';
import { papers, standing } from '../src/papers.ts';
import { countryOf, localDay, moment, resolve, type Cities } from '../src/place.ts';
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
  it('marks weak matches and leaves out notices', async () => {
    web([['crossref', found([work('Cooking with garlic')])]]);
    expect((await papers({ query: 'quantum error correction surface codes' })).status).toBe('only_weak_matches');
    web([['crossref', found([work('Retraction: Graph networks for drugs', { 'update-to': [{ DOI: 'x', type: 'retraction' }] }), work('RETRACTED: Graph networks for drugs'), work('Graph networks in drug design')])]]);
    const a = await papers({ query: 'Find papers about graph networks for drug design' });
    expect(a).toMatchObject({ status: 'found_some_flagged', total_matches: 2 });
    expect(a.answer).toContain('RETRACTED');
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
    expect(asked.some((u) => u.includes('osv'))).toBe(false);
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
    await expect(ask()).rejects.toThrow(/missing/);
    web([['oasis', zip('INTERVALSTARTTIME_GMT,LMP_TYPE,MW\n2026-12-28T17:00:00-00:00,LMP,\n')]]);
    await expect(power({ node_or_zone: 'SP15', interval_start: '2026-12-28T17:00:00Z' }, new Map(), NOW)).rejects.toThrow(/empty/);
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
    for (const r of ['3-month term SOFR', 'SOFR Index', 'federal reserve discount rate', 'Euribor', 'US prime rate', '30-year fixed mortgage', 'mortgage rate UK', '10-year treasury yield', 'Japan policy rate', 'SOFR on 2026-11-02', 'SOFR last month', 'SOFR in 2022', 'car loan']) expect(await ask(r), r).toMatchObject({ status: 'not_covered', rate_pct: null });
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
