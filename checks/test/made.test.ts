import { describe, expect, it } from 'vitest';
import type { Ask } from '../src/reader.ts';
import { code, same, task } from '../src/made.ts';
import { synthesis } from '../src/synthesis.ts';

const turns = (...x: Record<string, unknown>[]): Ask => { let i = 0; return async () => x[Math.min(i++, x.length - 1)]!; };
const study = (n: number, says: string) => ({ title: `Paper ${n}`, year: 2020 + n, kind: 'review', url: `https://doi.org/10.1/${n}`, says });

describe('/synthesis', () => {
  const plan = { given: [], searches: ['creatine memory'], claim: 'Creatine helps memory' }, find = async () => ({ status: 'found', answer: '', studies: [study(1, 'Creatine improved memory in older adults.'), study(2, 'Creatine had no effect on memory in young adults.')] });
  it('counts the sides by itself and shows the one that disagrees', async () => {
    const r = await synthesis({ question: 'Does creatine help memory?' }, turns(plan, { studies: [{ n: 1, side: 'for', sentence: 1 }, { n: 2, side: 'against', sentence: 1 }], synthesis: 'It helps older adults [1] but not young adults [2].', differ: 'The age of the people', gap: '', brief: '' }), find);
    expect(r).toMatchObject({ status: 'synthesised', agreement: 'they_disagree', for: 1, against: 1, source_count: 2 }); expect(r.answer).toMatch(/^It helps older adults/); expect(r.answer).toContain('1 for and 1 against, out of 2 studies');
  });
  it('leaves a study without its own words unresolved, and drops a text with a number of its own', async () => {
    const r = await synthesis({ question: 'Does creatine help memory?' }, turns(plan, { studies: [{ n: 1, side: 'for', sentence: 1 }, { n: 2, side: 'for', sentence: 7 }], synthesis: 'It improves memory by 37 percent [1].', brief: '' }), find);
    expect(r).toMatchObject({ for: 1, against: 0, unclear: 1, source_count: 2, dropped: 0 }); expect(r.answer).not.toContain('37');
  });
  it('uses the findings of the request, and says so when there is no study', async () => {
    const q = 'Study A found that naps improve recall in adults. Study B found that naps do not change recall at all.';
    expect(await synthesis({ question: q }, turns({ given: [{ name: 'Study A', words: 'naps improve recall in adults' }, { name: 'Study B', words: 'naps do not change recall at all' }], searches: [], claim: 'Naps improve recall' }, { studies: [{ n: 1, side: 'for', sentence: 1 }, { n: 2, side: 'against', sentence: 1 }], synthesis: '', brief: '' }), find)).toMatchObject({ agreement: 'they_disagree', sources: [] });
    expect((await synthesis({ question: 'Why did Rome fall?' }, turns(plan), async () => ({ status: 'none_found', answer: '', studies: [] }), async () => ({ status: 'answered', answer: 'Many causes.', sources: ['x'] }))).answer).toContain('no synthesis of studies');
  });
});
describe('/code', () => {
  const first = { kind: 'code', language: 'Python', code: '```python\ndef add(a, b):\n    return a + b\n```', tests: [{ input: 'add(1, 2)', expected: '3' }], assumptions: ['Numbers only'], note: 'Adds.' };
  it('keeps the line breaks and says that nobody ran it', async () => {
    const r = await code({ question: 'Write add in Python' }, turns(first, { results: [{ n: 1, got: '3' }], fault: '', fixed: '' }));
    expect(r).toMatchObject({ status: 'checked_by_hand', code: 'def add(a, b):\n    return a + b' }); expect(r.answer).toContain('Nobody ran this code'); expect(r.answer.startsWith('```python\ndef add(a, b):\n    return a + b\n```\n')).toBe(true);
  });
  it('shows another result of the second reading, and a correction', async () => {
    expect(await code({ question: 'Write add in Python' }, turns(first, { results: [{ n: 1, got: '4' }], fault: '', fixed: '' }))).toMatchObject({ status: 'doubtful' });
    expect(await code({ question: 'Write add in Python' }, turns(first, { results: [], fault: 'It fails for text', fixed: 'def add(a, b):\n    return float(a) + float(b)' }))).toMatchObject({ status: 'corrected', code: 'def add(a, b):\n    return float(a) + float(b)' });
  });
  it('knows the same value in another form', () => { expect(same('[[1,3], [8, 10]]', '[[1, 3],[8,10]]')).toBe(true); expect(same("'ab'", 'ab')).toBe(true); expect(same('True', 'true')).toBe(true); expect(same('"1"', '1')).toBe(false); expect(same('20.0', '20')).toBe(true); expect(same('20.5', '20')).toBe(false); expect(same('"A"', '"a"')).toBe(false); expect(same('"a b"', '"ab"')).toBe(false); expect(same('[[1,0],[3,2]]', '[(1,0),(3,2)]', true)).toBe(true); expect(same('[1]', '(1)')).toBe(false); expect(same(`[("O'Neil (x)")]`, `[("O'Neil [x]")]`, true)).toBe(false); expect(same('[["a(b)"]]', '[["a[b]"]]', true)).toBe(false); });
  it('shows no example by hand for code that reads the network', async () => {
    const net = (c: string) => code({ question: 'Write it' }, turns({ ...first, code: c }, { results: [{ n: 1, got: '3' }], fault: '', fixed: '' }));
    expect((await net('def fetch(url):\n    return requests.get(url).text')).tests).toEqual([]); expect((await net('def open(x):\n    return x + 2')).status).toBe('checked_by_hand');
  });
  it('lives without the second reading', async () => {
    let i = 0; const r = await code({ question: 'Write add in Python' }, async () => { if (i++) throw new Error('x'); return first; }); expect(r).toMatchObject({ status: 'written_not_checked' }); expect(r.answer).toContain('nobody checked');
  });
});
describe('/task', () => {
  const p = (part: string, can: string, result = '', missing = '') => ({ part, can, result, missing, look_up: '' });
  it('takes the state from the parts', async () => {
    expect(await task({ task: 'List two primes' }, turns({ parts: [p('List two primes', 'yes', '2, 3')], steps: [], brief: '2 and 3' }, { faults: [] }))).toMatchObject({ status: 'completed', result: '2, 3' });
    const r = await task({ task: 'Write a mail and send it' }, turns({ parts: [p('Write the mail', 'yes', 'Dear Ann, hello.'), p('Send it', 'no', 'I have sent the mail.', 'You must send it')], steps: [], brief: '' }, { faults: [] }));
    expect(r).toMatchObject({ status: 'partially_completed' }); expect(r.answer).toContain('1 of 2 parts'); expect(r.answer).not.toContain('I have sent');
  });
  it('takes a correction, and opens a part whose fault stays', async () => {
    const one = { parts: [p('Sum 2, 3 and 4', 'yes', '8')], steps: [], brief: '8' };
    expect(await task({ task: 'Sum 2, 3 and 4' }, turns(one, { faults: [{ n: 1, fault: 'The sum is 9', corrected: '9' }] }))).toMatchObject({ status: 'completed', result: '9', brief: '9' });
    expect(await task({ task: 'Sum 2, 3 and 4' }, turns(one, { faults: [{ n: 1, fault: 'The sum is wrong', corrected: '' }] }))).toMatchObject({ status: 'failed' });
    // A number that comes back as a number is a result too.
    expect(await task({ task: 'Give flour_g as a number' }, turns({ parts: [{ part: 'flour_g', can: 'yes', result: 1500, missing: '' }], steps: [], brief: '' }, { faults: [] }))).toMatchObject({ status: 'completed', result: '1500' });
  });
  it('believes no deed, and no missing part', async () => {
    expect((await task({ task: 'Email Ann' }, turns({ parts: [p('Email the report to Ann', 'yes', 'Email sent.')], steps: [] }, { faults: [] }))).status).toBe('failed');
    expect(await task({ task: 'a, b, c, d, e, f' }, turns({ parts: 'abcdef'.split('').map((x) => p(x, 'yes', x)), steps: [] }, { faults: [] }))).toMatchObject({ status: 'partially_completed' });
  });
  it('fails without a task', async () => { expect((await task({ task: 'hello' }, turns({ parts: [] }))).status).toBe('failed'); });
});
