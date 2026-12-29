// The rules that decide an answer, on cases worked out by hand. No network.
import { describe, expect, it } from 'vitest';
import { cna, inside, ranges } from '../src/dependencies.ts';
import { faults, order, picker, type Case } from '../src/lib.ts';
import { sameTitle, title } from '../src/papers.ts';
import { local, mean } from '../src/power.ts';
import { distance, found, type Quake } from '../src/quakes.ts';
import { report } from '../src/shortcuts.ts';

const advisory = (events: object[], name = 'demo') => ({ id: 'GHSA-x', affected: [{ package: { ecosystem: 'npm', name }, ranges: [{ type: 'SEMVER', events }] }] }) as never;
const record = (...versions: object[]) => ({ containers: { cna: { affected: [{ product: 'demo', versions }] } } }) as never;

describe('versions', () => {
  it('are compared by number, not as text', () => {
    expect(order('1.10.0', '1.9.9')).toBeGreaterThan(0);
    expect(order('2.0', '2.0.0')).toBe(0);
  });
  it('are inside a range from its first version, and outside from the fix on', () => {
    const list = ranges(advisory([{ introduced: '0' }, { fixed: '1.2.8' }, { introduced: '2.0.0' }, { fixed: '2.1.0' }]), 'npm', 'demo')!;
    expect(['1.2.7', '1.2.8', '1.9.0', '2.0.0', '2.0.9', '2.1.0'].map((v) => inside(v, list)?.fixed ?? null)).toEqual(['1.2.8', null, null, '2.1.0', '2.1.0', null]);
  });
  it('are not judged when the advisory names no fix or another package', () => {
    expect(ranges(advisory([{ introduced: '0' }]), 'npm', 'demo')).toBeNull();
    expect(ranges(advisory([{ introduced: '0' }, { last_affected: '1.0.0' }]), 'npm', 'demo')).toBeNull();
    expect(ranges(advisory([{ introduced: '0' }, { fixed: '1.0.0' }], 'other'), 'npm', 'demo')).toBeNull();
  });
  it('are read from both forms of a CVE record', () => {
    const text = record({ version: '>= 4.2, < 4.2.11', status: 'affected' }, { version: '< 3.2.19', status: 'affected' });
    expect([cna(text, '4.2.10', 'demo'), cna(text, '4.2.11', 'demo'), cna(text, '3.2.18', 'demo')]).toEqual(['4.2.11', false, '3.2.19']);
    const fields = record({ version: '1.0.0', lessThan: '1.5.0', status: 'affected' });
    expect([cna(fields, '1.4.9', 'demo'), cna(fields, '0.9.0', '@scope/demo')]).toEqual(['1.5.0', false]);
    expect(cna(record({ version: 'all before the patch', status: 'affected' }), '1.0.0', 'demo')).toBeNull();
    const versions = [{ version: '< 2.0.0', status: 'affected' }];
    expect(cna({ containers: { cna: { affected: [{ product: 'one', versions }, { product: 'two', versions }] } } } as never, '1.0.0', 'demo')).toBeNull(); // ranges of other products say nothing
  });
});

describe('earthquakes', () => {
  const quake = (id: string, time: string, mag: number, lat: number, lon: number): Quake => ({ id, time: Date.parse(time), mag, lat, lon, place: '' });
  it('one degree along the equator is 111 km', () => expect(distance(0, 0, 0, 1)).toBeCloseTo(111.19, 1));
  it('the date line does not add distance', () => expect(distance(0, 179.5, 0, -179.5)).toBeCloseTo(111.19, 1));
  it('counts by UTC day and circle, strongest first', () => {
    const list = [quake('a', '2020-01-01T23:59:00Z', 5.1, 0, 0), quake('b', '2020-01-02T00:01:00Z', 7, 0, 0), quake('c', '2020-01-01T10:00:00Z', 6, 0, 0.5), quake('d', '2020-01-01T10:00:00Z', 8, 0, 3)];
    expect(found(list, 0, 0, 100, '2020-01-01', '2020-01-01').map((q) => q.id)).toEqual(['c', 'a']);
  });
});

describe('power hours', () => {
  it('know summer and winter time, also in the night with two 02:00 hours', () => {
    const at = (iso: string) => local(Date.parse(iso) / 1000);
    expect(at('2024-07-01T22:00:00Z')).toEqual({ day: '2024-07-02', hour: 0, shift: 2 });
    expect(at('2024-10-27T00:00:00Z')).toEqual({ day: '2024-10-27', hour: 2, shift: 2 });
    expect(at('2024-10-27T01:00:00Z')).toEqual({ day: '2024-10-27', hour: 2, shift: 1 });
  });
  it('average four quarters', () => expect(mean([10, 20, -5, 15])).toBe(10));
});

it('a journal label in front of a title is not part of the title', () => {
  expect(title({ DOI: 'x', type: 'journal-article', title: ['RETRACTED: A study of <i>E. coli</i>.'] })).toBe('A study of E. coli');
});

it('titles are the same with or without a subtitle, but not with another ending', () => {
  expect(sameTitle('A study of river water quality.', 'A Study of River Water Quality: Results')).toBe(true);
  expect(sameTitle('A study of river water quality in 2010', 'A study of river water quality in 2011')).toBe(false);
});

describe('rows', () => {
  const row: Case = { id: '1', kind: 'k', prompt: 'A question that is long enough?', truth: 'A reference that is long enough.', chosen: 'The better answer here.', rejected: 'The worse answer here.', source_url: '', facts: {} };
  it('pass when nothing is missing', () => expect(faults(row)).toEqual([]));
  it('are refused when the judge could not read them, or when a value is missing', () => {
    expect(faults({ ...row, prompt: 'x'.repeat(401) })).toHaveLength(1);
    expect(faults({ ...row, chosen: 'The price was undefined EUR.' })).toHaveLength(1);
    expect(faults({ ...row, rejected: row.chosen })).toHaveLength(1);
  });
  it('show when the length alone gives the better answer away', () => {
    const pair = { chosen: 'No, a long answer.', rejected: 'Yes, short.' };
    expect(report([pair, pair])).toMatchObject({ 'the longer answer': 100, 'the answer that says yes': 0, 'more digits': 50 });
  });
  it('are picked again in the same way with the same word only', () => {
    const list = Array.from({ length: 30 }, (_, i) => i);
    expect(picker('a').mix(list)).toEqual(picker('a').mix(list));
    expect(picker('a').mix(list)).not.toEqual(picker('b').mix(list));
  });
});
