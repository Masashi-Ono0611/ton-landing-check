import { describe, expect, it } from 'vitest';
import { facility, hoursOf, published, said, type Lulea } from '../src/facility.ts';

const now = Date.UTC(2026, 11, 30), L = (v: (number | null)[]) => ({ first: 0, v });
const data: Lulea = { start: '2023-01-11T00:00:00', servers: { c01srv01: { power: L([200, 220]), cpu1_power: L([80, 90]), cpu2_power: L([70, 75]), cpu1_temp: L([60, 62]), cpu2_temp: L([55, 57]) } }, site: { tank: L([44, 45]), full: L([12, 13, 99]), it: L([10, 11, null]) } };
const ask = (facility_: string, question = '') => facility({ facility: facility_, question }, async () => data, now);

describe('/facility', () => {
  it('reads who a number belongs to', () => {
    expect(said('Total facility power is 1,200 kW and IT load is 1 MW')).toMatchObject({ total: 1200, it: 1000 });
    expect(said('It draws 1000 kW in total with 800 kW of IT load')).toMatchObject({ total: 1000, it: 800 });
    expect(said('IT equipment 500 kW, cooling 120 kW, UPS losses 30 kW')).toMatchObject({ it: 500, cooling: [120, 30], total: null });
    expect(said('reported PUE of 1.25, rack inlet 27.5 °C, 45% RH')).toMatchObject({ pue: 1.25, humidity: 45, temps: [{ c: 27.5, what: 'inlet' }] });
    expect(said('inlet 80 F and exhaust 100 F').temps).toEqual([{ c: 26.7, what: 'inlet', as: '80°F' }, { c: 37.8, what: 'outlet', as: '100°F' }]);
  });
  it('works out the PUE and finds a claim that does not fit', async () => {
    expect(await ask('hall 2', 'Hall 2 has a total facility power of 1300 kW and an IT load of 1000 kW. Is the PUE 1.2?')).toMatchObject({ status: 'out_of_range', pue: 1.3, power_kw: 1300, problems: ['pue'] });
    expect(await ask('hall 2', 'IT equipment 500 kW, cooling 120 kW, UPS losses 30 kW: PUE?')).toMatchObject({ status: 'calculated', pue: 1.3, power_kw: 650 });
    expect(await ask('x', 'total facility 400 kW, IT load 500 kW')).toMatchObject({ status: 'out_of_range', pue: null });
    expect((await ask('rack', 'rack inlet is 34 C')).answer).toContain('outside the allowed range');
  });
  it('gives published values, and says that they are not live', async () => {
    expect(published('Google Hamina')).toMatchObject({ pue: 1.09 }); expect(published('Azure in Asia')).toMatchObject({ pue: 1.28 }); expect(published('Equinix FR5')).toBeNull();
    const a = await ask('Google data center in Mesa, Arizona', 'What is the current PUE and rack inlet temperature?'); expect(a).toMatchObject({ status: 'published', pue: 1.28 }); expect(a.answer).toContain('not a live reading');
    expect(await ask('AWS', 'Is the PUE of AWS 1.2?')).toMatchObject({ pue: 1.14, matches: false });
  });
  it('reads the hour, the day and the month of the open record', async () => {
    const s = Date.UTC(2023, 0, 11); expect(hoursOf('2023-01-12 at 14:00', s)).toMatchObject({ from: 38, to: 39 }); expect(hoursOf('January 12, 2023 2 pm', s)).toMatchObject({ from: 38 }); expect(hoursOf('March 2023', s)).toMatchObject({ from: 49 * 24, to: 80 * 24 }); expect(hoursOf('now', s)).toBeNull();
    expect(await ask('Luleå c01srv01', 'What was the power on 2023-01-11 01:00?')).toMatchObject({ status: 'measured', power_kw: 0.22, temperature_c: 62 });
    expect(await ask('WEDISTRICT Luleå', 'PUE?')).toMatchObject({ status: 'measured', pue: 1.19, hours: 2 }); // the hour with one meter does not count
    expect(await ask('Luleå c01srv01', '2024-05-01')).toMatchObject({ status: 'no_reading' }); expect((await ask('Luleå c99srv09')).answer).toContain('no server');
  });
  it('makes nothing up for a private site', async () => {
    const a = await ask('hall 2', 'What is the current PUE and rack inlet temperature in hall 2, and is the backup generator in ready state?'); expect(a).toMatchObject({ status: 'no_reading', pue: null, temperature_c: null }); expect(a.answer).toContain('generator');
  });
  it('does not hide a bad reading', async () => {
    expect(await ask('rack', 'Inlet A 22 C, inlet B 41 C')).toMatchObject({ status: 'out_of_range', temperature_c: 41 });
    expect(await ask('x', 'Total 120 kWh, IT 100 kW')).toMatchObject({ pue: null, power_kw: null }); expect((await ask('x', 'Total 100 kW, IT 0 kW, PUE 1.2')).answer).toContain('no PUE');
    expect(await ask('x', 'Total 9999 kW, IT 10000 kW')).toMatchObject({ status: 'out_of_range', pue: null }); expect(await ask('x', 'Calculate PUE for total 1.5 MW and IT 1.2 MW')).toMatchObject({ status: 'calculated', pue: 1.25 });
    expect(await ask('Luleå', '2023-01-11 02:00')).toMatchObject({ status: 'no_reading', pue: null });
    expect(await ask('AWS', 'Was PUE 1.15 in 2024?')).toMatchObject({ pue: 1.15, matches: true }); expect(await ask('AWS', 'Was PUE 1.2 in 2021?')).toMatchObject({ matches: null });
  });
});
