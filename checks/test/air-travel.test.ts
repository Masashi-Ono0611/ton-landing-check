import { named, stations } from '../src/air.ts';
import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { air, category, index, rows } from '../src/air.ts';
import { itinerary, travel, troubles } from '../src/travel.ts';
import { forget } from '../src/price.ts';
import type { Cities } from '../src/place.ts';

const cities = JSON.parse(readFileSync(new URL('../yaml/cities.json', import.meta.url), 'utf8')) as Cities;
const NOW = Date.UTC(2026, 11, 29, 3, 5);
const web = (table: [string, string | object | number][]) => { forget(); vi.stubGlobal('fetch', async (url: string) => {
  const hit = table.find(([k]) => url.includes(k));
  if (!hit) throw new Error(`not expected: ${url}`);
  return typeof hit[1] === 'number' ? new Response('', { status: hit[1] }) : typeof hit[1] === 'string' ? new Response(hit[1]) : Response.json(hit[1]);
}); };

describe('air', () => {
  it('uses the steps of the US index', () => {
    for (const [v, a] of [[0, 0], [9, 50], [9.05, 50], [9.1, 51], [35.4, 100], [35.5, 101], [55.4, 150], [125.4, 200], [225.4, 300], [400, 500]]) expect(index(v, 'PM2.5')).toBe(a);
    expect(index(154, 'PM10')).toBe(100);
    expect([category(50), category(51), category(301)]).toEqual(['Good', 'Moderate', 'Hazardous']);
  });
  const row = (type: string, kind: string, aqi: string, time = '19:00', day = '12/28/26', area = 'Boise|ID|43.6361|-116.2033') => `12/28/26|${day}|${time}|MST|0|${type}|Y|${area}|${kind}|${aqi}|Good|No||Idaho DEQ`;
  const filler = Array.from({ length: 120 }, (_, i) => row('O', 'PM2.5', '10', '19:00', '12/28/26', `Far ${i}|FL|25.0|-80.0`)).join('\n');
  it('takes only observed values, and the worst pollutant leads', async () => {
    expect(rows([row('F', 'PM2.5', '99'), row('Y', 'PM2.5', '98'), row('O', 'PM2.5', ''), row('O', 'OZONE', '31')].join('\r\n'))).toMatchObject([{ kind: 'ozone', aqi: 31, at: Date.UTC(2026, 11, 29, 2) }]);
    web([['airnowtech', `${filler}\n${row('F', 'PM2.5', '160')}\n${row('O', 'OZONE', '31')}\n${row('O', 'PM2.5', '58')}`]]);
    expect(await air({ location: 'Boise, Idaho' }, cities, NOW)).toMatchObject({ status: 'measured', aqi: 58, category: 'Moderate', main_pollutant: 'PM2.5' });
  });
  const sensor = (id: number, p2: number | string, more: object = {}, name = 'SDS011', time = '03:04:00') => ({ timestamp: `2026-12-29 ${time}`, location: { id, latitude: '35', longitude: '139', indoor: 0, ...more }, sensor: { id, sensor_type: { name } }, sensordatavalues: [{ value_type: 'P2', value: String(p2) }, { value_type: 'P1', value: String(p2 === '' ? '' : Number(p2) * 2) }] });
  it('does not use an old value, and does not call missing data clean', async () => {
    web([['airnowtech', `${filler}\n${row('O', 'PM2.5', '58', '9:00')}`], ['sensor.community', []]]);
    const a = await air({ location: 'Boise, Idaho' }, cities, NOW);
    expect(a).toMatchObject({ status: 'no_reading', aqi: null });
    expect(a.answer).toContain('does not mean that the air is clean');
    web([['airnowtech', 500], ['sensor.community', []]]);
    expect((await air({ location: 'Boise, Idaho' }, cities, NOW)).answer).toContain('could not be read');
  });
  it('reads no value as no value, drops old readings and keeps the newest of a sensor', async () => {
    web([['sensor.community', [sensor(1, ''), sensor(2, ' '), sensor(3, '')]]]);
    expect(await air({ location: 'Tokyo' }, cities, NOW)).toMatchObject({ status: 'no_reading', aqi: null });
    web([['sensor.community', [1, 2, 3].flatMap((id) => [sensor(id, 170), sensor(id, 1, {}, 'SDS011', '03:01:00')])]]);
    expect(await air({ location: 'Tokyo' }, cities, NOW)).toMatchObject({ pm25_ug_m3: 170 });
    web([['sensor.community', [1, 2, 3].map((id) => sensor(id, 5, {}, 'SDS011', '01:00:00'))]]);
    expect((await air({ location: 'Tokyo' }, cities, NOW)).status).toBe('no_reading');
    const flat = [1, 2, 3].map((id) => ({ ...sensor(id, 9.09), sensordatavalues: [{ value_type: 'P2', value: '9.09' }, { value_type: 'P1', value: '0' }] }));
    web([['sensor.community', [...flat, { ...sensor(9, 9), timestamp: undefined }]]]);
    expect(await air({ location: 'Tokyo' }, cities, NOW)).toMatchObject({ aqi: 50, category: 'Good', stations: 3 });
    web([['airnowtech', `${filler}\n${row('O', 'PM2.5', '180', '17:00')}\n${row('O', 'PM2.5', '20')}`]]);
    expect(await air({ location: 'Boise, Idaho' }, cities, NOW)).toMatchObject({ aqi: 20, by_pollutant: { 'PM2.5': 20 } });
  });
  it('estimates from at least 3 outdoor sensors that weigh dust', async () => {
    web([['sensor.community', [sensor(1, 10), sensor(1, 10), sensor(2, 500, { indoor: 1 }), sensor(3, 90000, {}, 'PPD42NS'), sensor(4, 20)]]]);
    expect(await air({ location: 'Tokyo' }, cities, NOW)).toMatchObject({ status: 'few_sensors', stations: 2 }); // a weak estimate, and it says so
    web([['sensor.community', [sensor(1, 10), sensor(4, 20), sensor(5, 30)]]]);
    expect(await air({ location: 'Tokyo' }, cities, NOW)).toMatchObject({ status: 'estimated', pm25_ug_m3: 20, pm10_ug_m3: 40, stations: 3, main_pollutant: 'PM2.5', aqi: 71 });
  });
});

const page = (body: string) => `<AIRPORT_STATUS_INFORMATION><Update_Time>Tue Dec 29 03:04:10 2026 GMT</Update_Time>${body}</AIRPORT_STATUS_INFORMATION>`;
const BODY = '<Ground_Delay_List><Ground_Delay><ARPT>EWR</ARPT><Reason>wind</Reason><Avg>1 hour and 55 minutes</Avg><Max>8 hours and 43 minutes</Max></Ground_Delay></Ground_Delay_List><Arrival_Departure_Delay_List><Delay><ARPT>BOS</ARPT><Reason>WX:Wind</Reason><Arrival_Departure Type="Departure"><Min>16 minutes</Min><Max>30 minutes</Max><Trend>Increasing</Trend></Arrival_Departure></Delay></Arrival_Departure_Delay_List><Airport_Closure_List><Airport><ARPT>LAX</ARPT><Reason>!LAX 05/277 LAX AD AP CLSD TO NON SKED TRANSIENT GA ACFT EXC 24HR PPR 2605271826-2705281600</Reason><Start>May 27 at 18:26 UTC.</Start><Reopen>May 28 at 16:00 UTC.</Reopen></Airport><Airport><ARPT>TEB</ARPT><Reason>!TEB 12/001 TEB AD AP CLSD 2612290000-2612291200</Reason><Start>x</Start><Reopen>Dec 29 at 12:00 UTC.</Reopen></Airport><Airport><ARPT>MIA</ARPT><Reason>!MIA 12/001 MIA AD AP CLSD 2612300000-2612301200</Reason><Start>x</Start><Reopen>y</Reopen></Airport></Airport_Closure_List><Ground_Stop_List><Program><ARPT>SFO</ARPT><Reason>low ceilings</Reason><End_Time>11:00 pm EST</End_Time></Program></Ground_Stop_List>';
describe('itinerary', () => {
  const known = new Set('ATL BOS BWI DEN EWR JFK LAX LGA MIA ORD SAN SFO DAL DFW STL'.split(' '));
  it.each([
    ['JFK to LAX', 'JFK', 'LAX', ''], ['jfk to lax', 'JFK', 'LAX', ''], ['JFK-LAX', 'JFK', 'LAX', ''], ['KJFK to KLAX', 'JFK', 'LAX', ''],
    ['Atlanta via Newark to Miami', 'ATL EWR', 'EWR MIA', ''], ['atl to jfk via ewr', 'ATL EWR', 'JFK EWR', ''], ['JFK to ATL to LAX', 'JFK ATL', 'ATL LAX', ''],
    ['Atlanta to New York LaGuardia', 'ATL', 'LGA', ''], ['New York (JFK) to San Francisco', 'JFK', 'SFO', ''], ["Chicago O'Hare to St. Louis", 'ORD', 'STL', ''],
    ['Flights to Boston from Newark', 'EWR', 'BOS', ''], ['Is my flight from Boston to Miami delayed?', 'BOS', 'MIA', ''], ['Flights to Newark', '', 'EWR', ''],
    ['Any delays to or from SFO?', 'SFO', 'SFO', ''], ["Any delays at New York's JFK airport?", '', '', ''], ['Any delays on flights out of SFO?', 'SFO', '', ''],
    ['Any delays on flights to Miami or Boston?', '', 'MIA BOS', ''], ['Flights from JFK and Newark to Miami', 'JFK EWR', 'MIA', ''], ['JFK-ATL-BOS', 'JFK ATL', 'ATL BOS', ''], ['Flights in and out of Denver', 'DEN', 'DEN', ''],
    ['JFK to smithtown', 'JFK', '', 'smithtown'], ['JFK to LHR', 'JFK', '', 'LHR'], ['jfk to lhr', 'JFK', '', 'lhr'], ['Paris to JFK', '', 'JFK', 'Paris'], ['JFK to São Paulo', 'JFK', '', 'São Paulo'],
    ['When is LAX expected to be open?', '', '', ''], ['Is there an FAA ground stop at ATL?', '', '', ''], ['Boston Logan International Airport to Dallas/Fort Worth', 'BOS', 'DFW', ''],
  ])('%s', (text, from, to, lost) => {
    const r = itinerary(text, known);
    expect([r.start.join(' '), r.end.join(' '), r.lost.join(' ')]).toEqual([from, to, lost]);
  });
});

describe('travel', () => {
  const ask = (route_or_flight: string) => { web([['nasstatus', page(BODY)]]); return travel({ route_or_flight }, NOW); };
  it('tells a real closure from one that is only for some aircraft, and drops one that has not begun', () => {
    expect(troubles(BODY, NOW).map((x) => `${x.airport} ${x.kind}`)).toEqual(['SFO ground stop', 'EWR ground delay', 'BOS departure delay', 'LAX limited closure', 'TEB closure']);
  });
  it('answers for an airport, a route and a city', async () => {
    expect(await ask('EWR')).toMatchObject({ disrupted: true, status: 'delayed', delay_minutes: 115, reason: 'wind' });
    expect(await ask('Is there an FAA ground stop at San Francisco?')).toMatchObject({ disrupted: true, status: 'ground_stop' });
    const lax = await ask('LAX');
    expect(lax).toMatchObject({ disrupted: false, status: 'no_delay_listed', limited_closures: 1 });
    expect(lax.answer).toContain('do not name airline flights');
    const out = await ask('JFK to BOS');
    expect(out).toMatchObject({ airports: ['JFK', 'BOS'], disrupted: false });
    expect(out.answer).toContain('for the other direction: BOS has departure delays');
    expect(out.answer).not.toContain('lists no ground stop');
    expect(await ask('BOS to JFK')).toMatchObject({ disrupted: true, delay_minutes: 30 });
    expect(await ask('JFK-EWR')).toMatchObject({ disrupted: true, delay_minutes: 115 });
    expect(await ask('JFK to Newark')).toMatchObject({ airports: ['JFK', 'EWR'], disrupted: true });
    expect(await ask('Is there a delay to Boston?')).toMatchObject({ airports: ['BOS'], disrupted: false });
    expect(await ask('Is there a delay in Boston?')).toMatchObject({ airports: ['BOS'], disrupted: true });
    expect(await ask('JFK to boston')).toMatchObject({ airports: ['JFK', 'BOS'], disrupted: false });
    expect(await ask('JFK to San Francisco')).toMatchObject({ airports: ['JFK', 'SFO'], status: 'ground_stop' });
    expect(await ask('Flights to Newark')).toMatchObject({ airports: ['EWR'], disrupted: true });
    expect(await ask('Atlanta to JFK via Newark')).toMatchObject({ airports: ['ATL', 'JFK', 'EWR'], disrupted: true });
    expect(await ask('JFK to ATL to LAX')).toMatchObject({ airports: ['JFK', 'ATL', 'LAX'], disrupted: false });
    expect(await ask('Boston Logan International Airport to Miami')).toMatchObject({ airports: ['BOS', 'MIA'], disrupted: true });
    expect(await ask('When is LAX expected to be open?')).toMatchObject({ airports: ['LAX'], disrupted: false });
    expect((await ask('ewr')).status).toBe('delayed');
    expect((await ask('New York JFK to Atlanta')).airports).toEqual(['JFK', 'ATL']);
    expect((await ask("Any delays at New York's JFK airport?")).airports).toEqual(['JFK']);
    expect((await ask('New York')).airports).toEqual(['EWR', 'JFK', 'LGA']);
  });
  it('does not free the airlines when a closure lets only some flights in', () => {
    const one = (reason: string) => troubles(`<Airport><ARPT>LAX</ARPT><Reason>${reason}</Reason><Reopen>x</Reopen></Airport>`, NOW)[0];
    expect(one('!LAX 1 LAX AD AP CLSD EXC MEDEVAC 2612290000-2612291200')).toMatchObject({ kind: 'closure', text: expect.stringContaining('except for MEDEVAC') });
    expect(one('!LAX 1 LAX AD AP CLSD TO ACFT WINGSPAN MORE THAN 214FT 2612290000-2612291200')).toMatchObject({ kind: 'limited closure', free: false });
    expect(one('!LAX 1 LAX AD AP CLSD TO GA AND AIR CARRIER ACFT 2612290000-2612291200')).toMatchObject({ free: false });
    expect(one('!LAX 1 LAX AD AP CLSD TO NON SKED TRANSIENT GA ACFT EXC 24HR PPR 2612290000-2612291200')).toMatchObject({ free: true, text: expect.stringContaining('except 24HR PPR') });
    expect(one('!LAX 1 LAX AD AP CLSD 2612300000-2612301200EST')).toBeUndefined();
  });
  it('does not say "no delay" for a route that it can read only in part', async () => {
    expect(await ask('JFK to LHR')).toMatchObject({ airports: ['JFK'], disrupted: null, status: 'partly_covered' });
    expect(await ask('jfk to lhr')).toMatchObject({ disrupted: null, status: 'partly_covered' });
    expect(await ask('JFK to Paris')).toMatchObject({ disrupted: null, status: 'partly_covered' });
    expect(await ask('LHR to EWR')).toMatchObject({ disrupted: true, status: 'delayed' });
  });
  it('does not say "no delay" for a flight or an airport that it cannot see', async () => {
    expect(await ask('DL404')).toMatchObject({ disrupted: null, status: 'not_covered', flight: 'DL404' });
    expect(await ask('London Heathrow')).toMatchObject({ disrupted: null, status: 'not_covered' });
    expect((await ask('DL404 from ATL')).answer).toContain('cannot see the single flight DL404');
    web([['nasstatus', page('<Ground_Stop_List><Program><ARPT>SFO').replace('</AIRPORT_STATUS_INFORMATION>', '')]]);
    await expect(travel({ route_or_flight: 'SFO' }, NOW)).rejects.toThrow('no list');
    web([['nasstatus', '<html>busy</html>']]);
    await expect(travel({ route_or_flight: 'ATL' }, NOW)).rejects.toThrow('no list');
  });
});

describe('a station of AirNow', () => {
  const H = '"AQSID","SiteName","Status","EPARegion","Latitude","Longitude","Elevation","GMTOffset","CountryCode","StateName","ValidDate","ValidTime","DataSource","ReportingArea_PipeDelimited","OZONE_AQI","PM10_AQI","PM25_AQI","NO2_AQI","PM25","PM25_Unit","OZONE","OZONE_Unit"';
  const row = (name: string, state: string, by: string, pm = '31') => `"1","${name}","Active","R5","41.06","-81.46","0","-5","US","${state}","12/29/2026","17:00","${by}","Akron","","9","${pm}","","6.2","UG/M3","",""`;
  const all = stations([H, row('East HS', 'OH', 'Ohio EPA-DAPC'), row('Miami East HS', 'OH', 'Ohio EPA-DAPC'), row('East HS', 'WI', 'Wisconsin DNR', '')].join('\n'));
  it('reads each line', () => { expect(all).toHaveLength(3); expect(all[0]).toMatchObject({ name: 'East HS', aqi: { PM10: 9, 'PM2.5': 31 }, raw: ['PM2.5 6.2 µg/m³'], at: Date.UTC(2026, 11, 29, 17) }); expect(all[2]!.aqi).toEqual({ PM10: 9 }); });
  it('finds the station by its name, and by its agency or state', () => { expect(named('East HS station (Ohio EPA-DAPC)', all).map((s) => s.state)).toEqual(['OH']); expect(named('East HS, WI', all).map((s) => s.state)).toEqual(['WI']); expect(named('East HS station', all)).toHaveLength(2); expect(named('Miami East HS, IO', all)).toEqual([]); expect(named('East HS (Texas)', all)).toEqual([]); expect(named('West HS station', all)).toEqual([]); });
});

it('reads smaller US airports, and no airport in a common word', () => {
  const known = new Set(['ASE', 'FAR', 'PBI', 'JFK']);
  expect(itinerary('ASE', known).ports).toEqual(['ASE']);
  expect(itinerary('JFK to Aspen', known).ports).toEqual(['JFK', 'ASE']);
  expect(itinerary('HOW FAR is the delay at JFK', known).ports).toEqual(['JFK']);
  expect(itinerary('JFK to FAR', known).ports).toEqual(['JFK', 'FAR']);
  expect(itinerary('Delays at FAR?', known).ports).toEqual(['FAR']);
  expect(itinerary('JFK to abe', new Set(['JFK', 'ABE'])).ports).toEqual(['JFK', 'ABE']);
  expect(itinerary('JFK to LAX on DAY 2', new Set(['JFK', 'LAX', 'DAY'])).ports).toEqual(['JFK', 'LAX']);
});
