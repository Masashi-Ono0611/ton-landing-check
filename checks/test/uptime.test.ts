import { describe, expect, it } from 'vitest';
import { fromNumbers, lengthOf, minutes, type Numbers } from '../src/uptime.ts';

const ask = (q: Partial<Numbers>) => fromNumbers({ service: 'Telemetry Ingest', period: '30-day month', downtime: '', maintenance: '', failed_requests: '', total_requests: '', measured_uptime: '', target: '', ...q });
describe('an SLA from the numbers in the question', () => {
  it('reads the length of a period', () => {
    const d = (t: string) => lengthOf(t).minutes / 1440;
    expect([d('31 days'), d('February 2026'), d('February 2028'), d('30-day month'), d('week of 08 March 2027'), d('Q1 2026'), d('720 hours'), d('2026-11-01 to 2026-11-30'), d('2028'), d('')]).toEqual([31, 28, 29, 30, 7, 90, 30, 30, 366, 30]);
    expect(lengthOf('').assumed).toBe(true); expect(lengthOf('November 2026').assumed).toBe(false);
  });
  it('adds up times', () => {
    expect(minutes('12 min, 7 min and 1 h 5 min', 'x')).toBe(84); expect(minutes('43.2', 'x')).toBe(43.2); expect(minutes('1,440 minutes', 'x')).toBe(1440); expect(minutes('01:30', 'x')).toBe(90); expect(minutes('1h30m', 'x')).toBe(90); expect(minutes('1h 5min 30s', 'x')).toBe(65.5); expect(minutes('0', 'x')).toBe(0); expect(minutes('', 'x')).toBeNull();
    for (const t of ['a while', '5 incidents', '-3', '10 parsecs', '99.9%']) expect(() => minutes(t, 'x'), t).toThrow(/minutes/);
  });
  it('compares without rounding', () => {
    expect(ask({ downtime: '43.2', target: '99.9' })).toMatchObject({ status: 'met', compliant: true, uptime_pct: 99.9 });
    const near = ask({ downtime: '43.3 minutes', target: '99.9%' })!;
    expect(near).toMatchObject({ status: 'missed', compliant: false }); expect(near.uptime_pct).toBeLessThan(99.9); expect(near.answer).toContain('rounds');
    expect(ask({ failed_requests: '51', total_requests: '100,000', target: '99.95' })).toMatchObject({ compliant: false, uptime_pct: 99.949 });
    expect(ask({ failed_requests: '50', total_requests: '100000', target: '99.95' })).toMatchObject({ compliant: true });
    expect(ask({ measured_uptime: '99.93', target: '99.95' })).toMatchObject({ compliant: false });
    expect(ask({ failed_requests: '1', total_requests: '200000000000', target: '100' })).toMatchObject({ compliant: false }); expect(ask({ failed_requests: '100000', total_requests: '100000000', target: '99.9' })!.answer).toContain('allows 100,000');
    expect(ask({ period: '30 days, 99.9%', downtime: '44' })).toMatchObject({ compliant: false, sla_target_pct: 99.9 });
    for (const [period, downtime] of [['2026-11-01', '2'], ['last hour', '1']]) expect(ask({ period, downtime, target: '99.9' }), period).toMatchObject({ compliant: false });
    expect(ask({ downtime: '20' })).toMatchObject({ status: 'computed_without_target', compliant: null });
    expect(ask({ downtime: '0', target: '100' })).toMatchObject({ compliant: true, uptime_pct: 100 });
  });
  it('says when maintenance decides, and refuses numbers that cannot be', () => {
    expect(ask({ downtime: '43.1', maintenance: '10 hours', target: '99.9' })).toMatchObject({ status: 'depends', compliant: null });
    expect(ask({ downtime: '10', maintenance: '10 hours', target: '99.9' })).toMatchObject({ compliant: true });
    expect(() => ask({ downtime: '40 days' })).toThrow(/longer/); expect(() => ask({ failed_requests: '5' })).toThrow(/total/); expect(() => ask({ downtime: '5', target: '120' })).toThrow(/percentage/);
    expect(ask({ target: '99.9' })).toBeNull();
  });
});
