import { expect, it } from 'vitest';
import { measure, thatDay } from '../src/draft.ts';

it('"today" in a notice for another day becomes "then"', () => {
  const o = 'Write a notice for a pool that opens late on Thursday.';
  expect(thatDay('The pool opens late on Thursday. Please enjoy the evening hours today.', o)).toBe('The pool opens late on Thursday. Please enjoy the evening hours then.');
  for (const t of ['The pool opens late on Thursday today. Come then.', 'Call us today. The pool opens late on Thursday.', 'The pool opens late on Thursday.\nWe wrote this today for you.']) expect(thatDay(t, o)).toBe(t);
  expect(thatDay('We open late on Thursday. Call us today.', `${o} Ask people to call today.`)).toContain('today');
});
it('does not take "2 p.m. Sunday" for the end of a sentence', () => {
  const n = (t: string) => measure(t, [{ what: 'sentences', min: 2, max: 2, words: '' }])[0]!.found;
  expect(n('Our café opens at 2 p.m. Sunday. Come in then.')).toBe('2'); expect(n('We open at 2 p.m. Come in then.')).toBe('2'); expect(n('We open at 2 p.m. March 4. Come in.')).toBe('2');
});
it('a day can also begin a sentence', () => { expect(measure('The office closes at 5 p.m. Friday is a holiday.', [{ what: 'sentences', min: 1, max: 1, words: '' }])[0]!.found).toBe('2'); });
