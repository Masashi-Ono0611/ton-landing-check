import { describe, expect, it } from 'vitest';
import { delivered, invented, task } from '../src/made.ts';
import { pool, pooled } from '../src/pool.ts';
import { closer } from '../src/senses.ts';

const Q = 'Three trials of a drug report risk ratios 0.82 (0.70 to 0.96), 0.91 (0.78 to 1.06) and 1.10 (0.90 to 1.34). What do they say together?';
const turns = (...r: object[]) => { let i = 0; return async () => r[i++] as Record<string, unknown>; };
describe('trials taken together', () => {
  // The same numbers come out of a second program, written in Python.
  it('calculates both ways', () => { const p = pooled(Q)!; expect(p.fixed.map((x) => Number(x.toFixed(3)))).toEqual([0.915, 0.831, 1.008]); expect(p.random.map((x) => Number(x.toFixed(3)))).toEqual([0.927, 0.793, 1.084]); expect(Math.round(p.i2)).toBe(61); });
  it('says which trial is clear alone', () => { const a = pool(Q)!; expect(a.answer).toContain('1 of 3 is clear, with an interval that leaves out 1: 0.82 (0.70 to 0.96)'); expect(a.answer).toContain('do not settle'); });
  it('reads differences with a sign and "95% CI"', () => expect(pooled('Mean differences: -1.2 (95% CI -2.0 to -0.4) and -0.8 (95% CI -1.5, -0.1).')).toMatchObject({ n: 2, ratio: false }));
  it('gives nothing for one trial, for an interval that is impossible or for other numbers', () => { expect(pooled('Risk ratio 0.8 (0.7 to 0.9)')).toBeNull(); expect(pooled('Risk ratios 0.8 (0.9 to 0.95) and 0.9 (0.8 to 1)')).toBeNull(); expect(pooled('Risk ratio 0.8 (0.7 to 0.9) and OR 0.9 (0.8 to 1.0)')).toBeNull(); expect(pooled('HRs with 80% CI: 0.8 (0.7 to 0.9), 0.9 (0.8 to 1.0)')).toBeNull(); expect(pool('HR 0.80 (0.70 to 0.91) or HR 0.90 (0.80 to 1.01)')!.answer).toContain('hazard ratio'); expect(pooled('Scores 5 (3 to 7) and 6 (4 to 8)')).toBeNull(); });
});
describe('a task that somebody else did', () => {
  it('takes the task and the result apart', () => {
    expect(delivered("Task: translate three sentences. Report: 'I translated the first two sentences.' Is the task done?")).toEqual({ task: 'translate three sentences', result: "'I translated the first two sentences.'" });
    expect(delivered('Task: a list of five suppliers. Result: Acme 555-0101, Dyn, Eon 555-0105. Complete?')?.result).toBe('Acme 555-0101, Dyn, Eon 555-0105.'); expect(delivered('Write a report: the sales of May in three lines')).toBeNull();
  });
  it('fills no gap', async () => {
    const r = await task({ task: 'Task: a list of two suppliers with a phone number for each. Result: Acme 555-0101, Dyn. Complete?' }, turns({ parts: [{ asked: 'number for Acme', state: 'met', words: 'Acme 555-0101', note: '' }, { asked: 'number for Dyn', state: 'absent', words: '', note: 'no number' }], reason: 'Dyn has no number.' }));
    expect(r).toMatchObject({ status: 'partially_completed' }); expect(r.answer).toMatch(/^No, the task is not complete/);
  });
  it('finds a made-up number, address or link', () => {
    expect(invented('Acme 555-0101, Dyn 555-0104', 'Give a phone number for each: Acme 555-0101, Dyn')).toEqual(['555-0104']); expect(invented('Write to a@b.io', 'Write a letter')).toEqual(['a@b.io']);
    expect(invented('Between 500-1000 units', 'Plan the stock')).toEqual([]); expect(invented('a@b.io', 'Invent an address')).toEqual([]); expect(invented('a@b.io', 'Do not invent an address')).toEqual(['a@b.io']);
  });
});
describe('which text is closer', () => { it('takes the first quoted text as the measure', () => { expect(closer("Which is closer to 'the bank raised its rates': 'the lender increased interest' or 'the river bank was steep'?")).toEqual(['the bank raised its rates', 'the lender increased interest', 'the river bank was steep']); expect(closer('Is "A x" or "B x" closer to "C x"?')).toEqual(['C x', 'A x', 'B x']); expect(closer("Embed 'a' 'b' 'c'")).toBeNull(); }); });
