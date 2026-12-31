import { describe, expect, it } from 'vitest';
import { filled } from '../src/index.ts';
import { airportName } from '../src/place.ts';
import { triage } from '../src/cve.ts';

const says = (fields: unknown) => async () => ({ fields });
const run = async (path: string, q: Record<string, string>, fields: unknown) => Object.fromEntries(await filled(path, new URLSearchParams(q), says(fields)));

describe('a question that comes without its fields', () => {
  it('copies the fields out of the question', async () => {
    expect(await run('/news', { question: 'Latest news about bitcoin mining in Texas' }, [{ name: 'query', value: 'bitcoin mining in Texas' }])).toMatchObject({ query: 'bitcoin mining in Texas' });
    expect(await run('/recorded', { question: 'How warm was it in Berlin on 25 December 2026?' }, [{ name: 'location', value: 'Berlin' }, { name: 'date', value: '2026-12-25' }])).toMatchObject({ location: 'Berlin', date: '2026-12-25' });
  });
  it('takes no value that the question does not hold', async () => {
    const question = 'Is this company real?';
    expect(await run('/registry', { question }, [{ name: 'company', value: 'Tesco PLC' }, { name: 'other', value: 'real' }])).toEqual({ question });
    expect(await run('/recorded', { question: 'How warm was it in Berlin yesterday?' }, [{ name: 'date', value: '2024-01-01' }])).not.toHaveProperty('date');
    expect(await run('/news', { question }, 'nothing')).toEqual({ question });
  });
  it('takes only a day that the question names, and keeps the amount', async () => {
    const day = async (question: string, value: string) => (await run('/recorded', { question }, [{ name: 'date', value }])).date;
    expect([await day('How warm was July 2025?', '2025-01-01'), await day('Rain in Oslo on 07/04/2025?', '2025-07-04'), await day('Rain on 4 July 2025?', '2025-07-04'), await day('Rain on 4 July 2025?', '2025-07-05')]).toEqual([undefined, '2025-07-04', '2025-07-04', undefined]);
    expect(await run('/fx', { question: 'Convert 100 USD to EUR' }, [{ name: 'from_currency', value: 'USD' }, { name: 'to_currency', value: 'EUR' }, { name: 'amount', value: '100' }])).toMatchObject({ amount: '100' });
    expect(await run('/forecast', { question: 'Will it rain in Paris?', window_hours: '12' }, [{ name: 'location', value: 'Paris' }])).toMatchObject({ location: 'Paris', window_hours: '12' });
  });
  it('stays away when a field came, and when the model is out', async () => {
    const never = async () => { throw new Error('not asked'); };
    for (const q of <Record<string, string>[]>[{ question: 'News about Texas?', query: 'Texas' }, { question: 'News about Texas?' }]) expect(Object.fromEntries(await filled('/news', new URLSearchParams(q), never))).toEqual(q);
  });
});
it('writes the short name of a weather station in full', () => {
  expect(['FARGO HECTOR INTL AP', 'Karachi Jinnah International Airport OPKC', 'Seattle-Tacoma', 'London Heathrow (EGLL)', 'BOISE AIR TERMINAL'].map(airportName)).toEqual(['FARGO HECTOR International Airport', 'Karachi Jinnah International Airport', 'Seattle-Tacoma airport', 'London Heathrow (EGLL) airport', 'BOISE AIR TERMINAL airport']);
});
it('ranks flaws without a number by the scores that came', async () => {
  const a = await triage({ cves: 'authorization bypass (CVSS 7.1), deserialization CVE (CVSS 9.8)' });
  expect(a).toMatchObject({ status: 'ranked_by_given_scores', first: 'deserialization CVE', order: ['deserialization CVE', 'authorization bypass'] }); expect(a.answer).toMatch(/^Fix the deserialization CVE first\./);
  expect((await triage({ cves: 'flaw A: CVSS v3.1: 9.8, flaw B: CVSS 4.0' })).order).toEqual(['flaw A', 'flaw B']);
  expect((await triage({ cves: 'flaw A (CVSS 7.5), flaw B (CVSS 3.1 base score 9.8)' })).order).toEqual(['flaw B', 'flaw A']);
  expect((await triage({ cves: 'flaw A (CVSS 8.8), flaw B (CVSS 8.8)' })).answer).toContain('no first one');
  await expect(triage({ cves: 'CVE-2024-XXXX, CVE-2024-YYYY' })).rejects.toThrow('Send the CVE numbers');
});
