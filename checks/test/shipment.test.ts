import { afterEach, describe, expect, it, vi } from 'vitest';
import { forgetNews } from '../src/news.ts';
import { baseOf, canals, dayIn, lane, modeOf, repeats, shipment } from '../src/shipment.ts';
import type { Cities } from '../src/place.ts';

const now = Date.UTC(2026, 11, 30, 0), none: Cities = { zones: [], rows: [] };
afterEach(() => { vi.unstubAllGlobals(); forgetNews(); });
describe('/shipment', () => {
  it('finds the two ends of a lane', () => {
    expect(lane('Container from Shanghai to Rotterdam arriving next week')).toEqual(['Shanghai', 'Rotterdam']);
    expect(lane('Truckload Dallas -> Denver tomorrow')).toEqual(['Dallas', 'Denver']);
    expect(lane('LTL freight from Atlanta, GA to Boston, MA with snow')).toEqual(['Atlanta, GA', 'Boston, MA']);
    expect(lane('PO 4471: 3 pallets, supplier in Ningbo, delivery to Hamburg by Jan 15')).toEqual(['Ningbo', 'Hamburg']);
    expect(lane('Will the vessel be delayed at the Port of Los Angeles given congestion?')).toEqual(['Los Angeles']);
    expect(lane('truck from Paris via Lyon to Rome')).toEqual(['Paris', 'Rome']);
    expect(lane('Is my shipment late? It ships in January')).toEqual([]);
  });
  it('knows the kind of transport, and takes the share of the named carrier', () => {
    expect([modeOf('container to Oslo'), modeOf('UPS package'), modeOf('air freight'), modeOf('LTL to Reno'), modeOf('goods'), modeOf('Ship a UPS parcel')]).toEqual(['ocean', 'parcel', 'air', 'road', 'unknown', 'parcel']);
    expect(baseOf('ocean', 'container').late).toBe(0.52); expect(baseOf('ocean', 'with Maersk').late).toBe(0.39); expect(baseOf('ocean', 'Maersk or MSC').late).toBe(0.52);
  });
  it('names a canal only for a lane that uses it', () => {
    const p = { sh: { lat: 31, lon: 121 }, rot: { lat: 52, lon: 4 }, la: { lat: 34, lon: -118 }, ny: { lat: 41, lon: -74 }, callao: { lat: -12, lon: -77 } };
    expect(canals([p.sh, p.rot])).toEqual(['Suez', 'Red Sea']); expect(canals([p.sh, p.la])).toEqual([]); expect(canals([p.sh, p.ny])).toEqual(['Panama Canal']); expect(canals([p.callao, p.rot])).toEqual(['Panama Canal']); expect(canals([p.rot, p.ny])).toEqual([]);
  });
  it('reads the day', () => {
    expect(dayIn('leaves January 20, 2027', now)).toBe(Date.UTC(2027, 0, 20)); expect(dayIn('by Jan 15', now)).toBe(Date.UTC(2027, 0, 15)); expect(dayIn('on 3 February', now)).toBe(Date.UTC(2027, 1, 3)); expect(dayIn('next week', now)).toBeNull();
    expect(dayIn('March 1, 2027 due 2027-04-01', now)).toBe(Date.UTC(2027, 2, 1)); expect(dayIn('truck 2027-02-30', now)).toBeNull();
  });
  it('counts only news of a disruption', async () => {
    const page = (x: string) => ({ query: { pages: [{ title: 'Portal:Current events/2026 December 29', revisions: [{ slots: { main: { content: `'''Business'''\n*${x} [https://a.example/1 (AP)]` } } }] }] } });
    const city: Cities = { zones: ['Europe/Paris'], rows: [['Paris', 48.85, 2.35, 'FR', '', 2100, 0]] };
    const ask = async (x: string) => { forgetNews(); vi.stubGlobal('fetch', async (u: string) => String(u).includes('wikipedia') ? Response.json(page(x)) : new Response('', { status: 404 })); return (await shipment({ shipment: 'truck to Paris' }, city, now)).factors as string[]; };
    expect((await ask('An airport of Paris opens a new terminal for travellers.')).join()).not.toMatch(/news about/); expect((await ask('A strike closes the airport of Paris for two full days.')).join()).toMatch(/news about Paris/);
  });
  it('shows the start and each step, and does not count what the text denies', async () => {
    vi.stubGlobal('fetch', async () => new Response('', { status: 404 }));
    const a = await shipment({ shipment: 'container held at customs' }, none, now); expect(a.risk_level).toBe('severe'); expect(a.estimate_basis).toMatch(/48\.2%/); expect(a.answer).toMatch(/^Severe risk of delay: about \d\d%\. Main factors: /); expect(a.answer).toMatch(/we did not check them/);
    const b = await shipment({ shipment: 'container, no congestion reported' }, none, now); expect((b.factors as string[]).some((f) => f.startsWith('congestion:'))).toBe(false); expect(b.delay_probability as number).toBeLessThan(0.52);
    const e = await shipment({ shipment: 'Baltic ferry / short-sea berth Rotterdam (NLRTM) to Helsinki (FIHEL) under calm winds (12 km/h) and open port congestion status' }, none, now); expect(e.risk_level).toBe('low'); expect(e.lane).toEqual(['Rotterdam', 'Helsinki']);
    expect((await shipment({ shipment: 'ferry, no available berths' }, none, now)).delay_probability).toBe(0.2); expect((await shipment({ shipment: 'Ro-Ro shipment' }, none, now)).delay_probability).toBe(0.2); expect(lane('truck from Atlantic City to Boston')).toEqual(['Atlantic City', 'Boston']);
    const g = await shipment({ shipment: 'furniture shipment from overseas' }, none, now); expect(g.risk_level).toBe('moderate'); expect((g.factors as string[]).join()).toMatch(/ISPM 15/); expect(g.answer).toMatch(/customs holds/);
    const h = await shipment({ shipment: 'truck in a storm, no flooding' }, none, now); expect(h.answer).toMatch(/Main factors: storm, which/); expect(h.answer).not.toMatch(/flood/);
    expect((await shipment({ shipment: 'UPS parcel from Seattle to a local shop in Boston' }, none, now)).mode).toBe('parcel'); expect((await shipment({ shipment: 'UPS parcel from london to paris for a local shop' }, none, now)).mode).toBe('parcel');
    const r = await shipment({ shipment: 'Reefer container of avocados (Callao, Peru → Antwerp); sea conditions normal, Antwerp uncongested.' }, none, now); expect(r.lane).toEqual(['Callao, Peru', 'Antwerp']); expect(r.delay_probability as number).toBeLessThan(0.3); expect(r.answer).not.toMatch(/queues at the port|bad weather/); expect((await shipment({ shipment: 'container, port is not uncongested' }, none, now)).delay_probability).toBe(0.52); expect((await shipment({ shipment: 'Container shipped by normal sea freight' }, none, now)).delay_probability).toBe(0.52); expect((await shipment({ shipment: 'Container: origin not congested, destination congested' }, none, now)).delay_probability as number).toBeGreaterThan(0.52);
    expect((await shipment({ shipment: 'Container: origin congestion low, destination congested' }, none, now)).delay_probability as number).toBeGreaterThan(0.52); expect((await shipment({ shipment: 'Container: warehouse uncongested' }, none, now)).delay_probability).toBe(0.52);
    expect(repeats('Delay risk is 20%, and 52% of shipments require inspection.', 0.52)).toBe(false); expect(repeats('The delay risk is about 52%.', 0.52)).toBe(true); expect(repeats('A delay is likely.', 0.52)).toBe(false);
    const d = await shipment({ shipment: 'truck, customs backlog' }, none, now); expect((d.factors as string[]).filter((f) => /customs problem|congestion/.test(f))).toHaveLength(1);
    const c = await shipment({ shipment: 'goods, ready on 2027-02-10' }, none, now); expect((c.factors as string[]).join()).not.toMatch(/New Year/);
    await expect(shipment({ shipment: ' ?' }, none, now)).rejects.toThrow(/Give "shipment"/);
  });
});
