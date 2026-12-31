import { describe, expect, it } from 'vitest';
import { facility } from '../src/facility.ts';

const ask = (facilityName: string, question: string) => facility({ facility: facilityName, question }, async () => { throw new Error('no record'); }, Date.parse('2026-12-30T00:00:00Z'));
describe('readings of the network check', () => {
  it('adds up the parts', async () => {
    const q = 'total facility power = 1,420 kW, IT equipment power = 1,000 kW, UPS losses = 60 kW, cooling = 310 kW, lighting/misc = 50 kW. Verify PUE and component balance.', a = await ask('Datacenter', q);
    expect(a).toMatchObject({ pue: 1.42, status: 'calculated' }); expect(a.answer).toMatch(/The parts balance: 1000 \(IT\) \+ 60 \(UPS losses\) \+ 310 \(cooling\) \+ 50 \(lighting\/misc\) = 1420 kW/);
    const b = await ask('Datacenter', q.replace('310', '210')); expect(b.status).toBe('out_of_range'); expect(b.answer).toMatch(/do not balance.*100 kW are not explained/);
  });
  it('refuses a mining claim that needs more power than the site has', async () => {
    const a = await ask('Bitcoin mining facility', '1,000 S21 miners (rated ~200 TH/s at ~3,500 W each) report 200 PH/s while drawing only 2.1 MW total site power.');
    expect(a).toMatchObject({ status: 'out_of_range', pue: null }); expect(a.answer).toMatch(/3500 kW.*only 60%.*10\.5 J\/TH.*17\.5 J\/TH.*not plausible.*within that/);
    expect((await ask('Mine', '1,000 S21 miners at 3,500 W each, 200 TH/s, report 200 PH/s at 3.7 MW.')).status).toBe('calculated');
  });
  it('keeps to what stands there', async () => {
    const no = await ask('A', 'UPS load 80%. Generator is not available.'); expect(no.answer).toContain('"not available"'); expect(no.status).toBe('out_of_range');
    expect((await ask('A', 'UPS load 80%. Is the generator ready?')).answer).not.toContain('"ready"');
    expect(await ask('Mine', '100 miners at 3000 W each. Site 350 kW. Humidity 85%.')).toMatchObject({ status: 'out_of_range', problems: ['humidity'] });
    expect((await ask('Mine', 'Cooling 50 kW. 100 miners at 3000 W each. Site 350 kW.')).answer).not.toContain('50 machines');
    expect((await ask('Mine', '100 miners at 3000 W and 100 TH/s each. Site 350 kW. Claimed 10.4 PH/s.')).answer).toContain('slightly over that');
    expect((await ask('A', 'Total site power 1000 kW. IT load 800 kW. Cooling 200 kW including fans 50 kW.')).answer).not.toContain('balance');
  });
  it('reads the generator and the UPS only when a reading stands there', async () => {
    const a = await ask('Pod A', 'IT load 2,634 kW, total facility power 3,890 kW, UPS load 79%, backup generator ready within 12 seconds.'); expect(a.answer).toMatch(/leaves 21% spare\..*generator as "ready"/); expect(a.answer).not.toContain('Not known');
    expect((await ask('Lagos LOS2 backup generator', 'Is the backup generator in ready state?')).answer).toContain('state of the generator');
  });
});

describe('the parts of the load', () => {
  const q = (cool: number) => `Data centre with total power of 1,420 kW, IT load of 1,000 kW, UPS losses of 60 kW, cooling of ${cool} kW, and lighting/misc of 50 kW. Total facility power = 1,420 kW, IT equipment power = 1,000 kW, UPS losses = 60 kW, cooling = ${cool} kW, lighting/misc = 50 kW. Verify PUE and component balance.`;
  const go = (f: string) => ask('Data centre', f);
  it('adds them up once', async () => expect((await go(q(310))).answer).toContain('The parts balance: 1000 (IT) + 60 (UPS losses) + 310 (cooling) + 50 (lighting/misc) = 1420 kW'));
  it('does not take the light for the IT load', async () => { const r = await go('UPS 60 kW, cooling 310 kW, light 50 kW, IT 1,000 kW, total 1,500 kW. Do the parts add up?'); expect(r.pue).toBe(1.5); expect(r.answer).toContain('80 kW are not explained'); for (const [f, pue] of [['Offices 50 kW, IT 1,000 kW, total 1,500 kW.', 1.5], ['Total 600 kW, IT at light load 500 kW', 1.2], ['1200 kW, the total facility draw, with IT at 1000 kW', 1.2]] as const) expect((await go(f)).pue).toBe(pue); });
  it('names the gap', async () => { const r = await go(q(250)); expect(r.status).toBe('out_of_range'); expect(r.answer).toContain('do not balance'); expect(r.answer).toContain('60 kW are not explained'); });
});
