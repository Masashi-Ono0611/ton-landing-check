import { createHmac } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { buoyRows, given, hmac, sensor } from '../src/sensor.ts';
import { forget } from '../src/price.ts';
import { due, imoOk, vessel, wanted } from '../src/vessel.ts';

afterEach(() => { vi.unstubAllGlobals(); forget(); });
const now = Date.UTC(2026, 11, 29, 16, 0), web = (f: (u: string) => unknown) => vi.stubGlobal('fetch', async (u: string) => { const r = f(String(u)); return typeof r === 'string' ? new Response(r) : Response.json(r); });

describe('/vessel', () => {
  it('reads numbers and names in a question', () => {
    expect(wanted('What is the current AIS position, speed and draft of MMSI 636019825?')).toEqual({ mmsi: '636019825', imo: null, name: null });
    expect(wanted('Reading the Suape AIS archive, At 2025-05-09 00:44:48 UTC, what is the speed of MMSI 710006947?')).toEqual({ mmsi: '710006947', imo: null, name: null });
    expect(wanted('Where is the vessel MSC Anna heading?')).toMatchObject({ name: 'MSC Anna' }); expect(wanted('MSC Anna (IMO 9777204)')).toMatchObject({ imo: '9777204', name: 'MSC Anna' });
    expect(imoOk('9811000')).toBe(true); expect(imoOk('1234568')).toBe(false); expect(due(2 << 16 | 31 << 11 | 12 << 6, now)).toBeNull(); expect(due(842496, now)).toBe(Date.UTC(2026, 11, 27, 12, 0));
  });
  const ships = [...Array(25).keys()].map((i) => ({ mmsi: 230000000 + i, imo: 0, name: `NORA ${i}`, draught: 0, eta: 0, shipType: 70, destination: '' })), at = (min: number) => ({ features: [{ geometry: { coordinates: [23.5, 59.6] }, properties: { sog: 12, cog: 90, heading: 511, navStat: 1, timestampExternal: now - min * 60_000 } }] });
  it('says how old the report is, and when the status does not fit the speed', async () => {
    web((u) => (u.endsWith('/vessels') ? ships : at(2))); expect(await vessel({ vessel: "Nora 3" }, new Map(), now)).toMatchObject({ status: 'live', speed_knots: 12, latitude: 59.6, heading_deg: null, warnings: [expect.stringContaining('moves at 12 knots')] });
    const old = await vessel({ vessel: 'MMSI 230000003', question: 'Where was it on 2025-05-09?' }, new Map(), now); expect(old).toMatchObject({ status: 'no_archive', vessel: 'NORA 3', speed_knots: null }); expect(old.answer).toContain('at 2025-05-09');
    web((u) => (u.endsWith('/vessels') ? ships : at(600))); const a = await vessel({ vessel: 'MMSI 230000003' }, new Map(), now); expect(a.status).toBe('old_report'); expect(a.answer).toContain('too old to say where she is now');
  });
  it('gives no position for a ship that the feed does not hear', async () => {
    web((u) => (u.endsWith('/vessels') ? ships : u.includes('wikidata') ? { query: { search: [] } } : { features: [] })); expect(await vessel({ vessel: 'MMSI 636019825' }, new Map(), now)).toMatchObject({ status: 'out_of_range', latitude: null, flag: 'Liberia' });
    expect(await vessel({ vessel: 'IMO 1234568' }, new Map(), now)).toMatchObject({ status: 'wrong_number' });
    forget(); web(() => ships.map((s) => ({ ...s, imo: 9811000 }))); expect(await vessel({ vessel: 'MMSI 230000003 IMO 9777204' }, new Map(), now)).toMatchObject({ status: 'numbers_do_not_fit', latitude: null }); await expect(vessel({ vessel: '??' }, new Map(), now)).rejects.toThrow('Give');
  });
});
describe('/sensor', () => {
  it('reads the numbers of a private device', async () => {
    expect(given('Device 44 last reading 81.5 C, calibration range -20 to 80, last message 14 minutes ago, reports every 5 minutes')).toEqual({ value: 81.5, low: -20, high: 80, age: 840, every: 300 });
    expect(given('reported 15 minutes ago, range 0-5').value).toBeNull(); expect(given('level 2 m, range 1-3 m')).toMatchObject({ value: 2, low: 1, high: 3 });
    expect(given('humidity: 41 %, spec 40 ± 5, silent for 3 hours')).toMatchObject({ value: 41, low: 35, high: 45, age: 10_800 });
    expect(await sensor({ sensor: 'pump, reading 81.5, range -20 to 80', metric: 'temperature' }, now)).toMatchObject({ status: 'problem_found', in_range: false, live: null });
    expect(await sensor({ sensor: 'Is device 44 on this MQTT topic still reporting?', metric: 'temperature' }, now)).toMatchObject({ status: 'not_reachable', value: null });
  });
  it('checks an HMAC', async () => {
    const load = '{"t":21.4}', mac = createHmac('sha256', 'k1').update(load).digest('hex'); expect(await hmac(`payload ${load} key: k1 hmac ${mac}`)).toBe(true); expect(await hmac(`payload {"t":99} key: k1 hmac ${mac}`)).toBe(false); expect(await hmac('payload {"t":1}')).toBeNull();
  });
  it('calls a gauge with an old value "stopped"', async () => {
    const gauge = (iso: string) => ({ value: { timeSeries: [{ sourceInfo: { siteName: 'RIVER' }, variable: { variableCode: [{ value: '00010' }], variableName: 'Temperature, water, &#176;C', unit: { unitCode: 'deg C' }, noDataValue: -999999 }, values: [{ value: [{ value: '24.3', dateTime: '2019-10-01T12:15:00Z', qualifiers: ['A'] }] }, { value: iso ? [{ value: '6.2', dateTime: iso, qualifiers: ['P'] }] : [] }] }] } });
    web(() => gauge('')); expect(await sensor({ sensor: 'USGS 01646500', metric: 'water temperature' }, now)).toMatchObject({ status: 'stopped', live: false, value: 24.3 });
    web(() => gauge('2026-12-29T15:00:00Z')); expect(await sensor({ sensor: 'USGS 01646500.', metric: 'water temperature' }, now)).toMatchObject({ status: 'live', value: 6.2, metric: 'Temperature' });
  });
  it('takes the last row of a buoy that has the value', () => expect(buoyRows('#YY MM DD hh mm WVHT\n#yr mo dy hr mn m\n2026 12 29 16 00 MM\n2026 12 29 15 50 4.5', 'WVHT')).toEqual({ value: 4.5, at: Date.UTC(2026, 11, 29, 15, 50) }));
});
