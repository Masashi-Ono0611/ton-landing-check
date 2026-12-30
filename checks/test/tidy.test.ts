import { describe, expect, it } from 'vitest';
import { sanctions, type Lists } from '../src/sanctions.ts';
import { tidy } from '../src/tidy.ts';
import { money } from '../src/credit.ts';

const Q = 'Did GitHub Actions meet its 99.9% uptime SLA in November 2026?';
describe('a question in the wrong field', () => {
  it('moves the question out of the optional fields', () => {
    const t = tidy('/sla', new URLSearchParams({ service: 'GitHub Actions', period: 'November 2026', downtime: Q, failed_requests: Q, measured_uptime: Q }));
    expect(Object.fromEntries(t)).toEqual({ service: 'GitHub Actions', period: 'November 2026', question: Q });
  });
  it('knows a sentence without a question mark by its twin', () => {
    const s = 'Screen the supplier Toyota against the sanctions lists.';
    expect(Object.fromEntries(tidy('/sanctions', new URLSearchParams({ name: 'Toyota', list: s, question: s })))).toEqual({ name: 'Toyota', question: s });
  });
  it('keeps real values and required fields', () => {
    const own = { service: 'our API', downtime: '12 min, 7 min, 1 h 5 min', target: '99.95' }; expect(Object.fromEntries(tidy('/sla', new URLSearchParams(own)))).toEqual(own);
    expect(tidy('/contract', new URLSearchParams({ contract: Q, chain: Q })).get('contract')).toBe(Q);
    expect(tidy('/constructor', new URLSearchParams({ a: Q })).get('a')).toBe(Q);
  });
});
describe('the list in a question about sanctions', () => {
  const L: Lists = { read: '2026-12-28', dates: { SDN: '2026-12-20', 'OFAC-other': '2026-12-20', UN: '2026-12-20', UK: '2026-12-20', EU: '2026-12-20' }, entries: [] }, on = (name: string, question: string, list = '') => (sanctions({ name, list, question }, L, Date.parse('2026-12-30')).lists_searched as string[]).length;
  it('reads only the names of lists', () => {
    expect(on('Toyota', 'Screen the supplier Toyota against the sanctions lists.')).toBe(5);
    expect(on('Garantex', 'Tell us if Garantex is on the OFAC SDN list')).toBe(1);
    expect(on('Swiss Air', 'Tell us, is Swiss Air sanctioned?')).toBe(5);
    expect(on('X Corp', 'Is X Corp on the Swiss SECO list?')).toBe(0);
    expect(on('X Corp', '')).toBe(5);
    expect(on('Acme', 'Is Acme on the HM Treasury list?')).toBe(1);
    expect(on('Acme', 'Is Acme on the EU or uk list?')).toBe(2);
  });
});
it('takes loans and rent as one sum of debt', () => { expect(money('Monthly income $6,200, loans and rent $2,480.')).toMatchObject({ debt: 2480, income: 6200, housing: null }); expect(money('Total debt $3000. Loans and rent $2000. Rent $1200.')).toMatchObject({ debt: 3000, housing: 1200 }); });
