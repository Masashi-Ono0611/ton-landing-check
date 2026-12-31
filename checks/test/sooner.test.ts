import { expect, it } from 'vitest';
import { sooner } from '../src/pairs.ts';

it('says which certificate ends first', () => {
  const n: [string, string] = ['a.com', 'b.com'], at = (valid_to: string | null, dates_from = 'the server') => ({ status: 'valid', answer: '', valid_to, dates_from }), x = at('2027-03-27T00:00:00Z'), y = at('2027-02-01T00:00:00Z');
  expect(sooner('Which certificate expires first, a.com or b.com?', n, x, y)).toBe('The certificate of b.com expires first, on 2027-02-01; that of a.com runs until 2027-03-27. ');
  expect(sooner('Are the certificates of a.com and b.com valid?', n, x, y)).toBe('');
  expect(sooner('Which certificate expires first, a.com or b.com?', n, at(null), y)).toMatch(/^We cannot say .* a\.com sends now/);
  expect(sooner('Which certificate expires first, a.com or b.com?', n, x, at('2027-02-01T00:00:00Z', 'certificate transparency logs'))).toMatch(/^We cannot say .* b\.com sends now/);
});
