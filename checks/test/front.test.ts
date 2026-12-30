import { describe, expect, it } from 'vitest';
import { front } from '../src/front.ts';

describe('front', () => {
  it('puts the answer first, and in the text field of the intent', () => {
    expect(JSON.stringify(front({ status: 'a', answer: 'Yes.' }))).toBe('{"answer":"Yes.","status":"a"}');
    expect(front({ rules: ['fee $90'], answer: 'A credit.' }, '/fare')).toEqual({ answer: 'A credit.', rules: ['A credit.', 'fee $90'] });
    expect(front({ answer: 'High.' }, '/shipment')).toEqual({ answer: 'High.', summary: 'High.' }); expect(front({ error: 'x' })).toEqual({ error: 'x' }); expect(front(null)).toBeNull();
  });
});
