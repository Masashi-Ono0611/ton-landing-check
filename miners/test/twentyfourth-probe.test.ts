import { expect, it } from 'vitest';
import { filled } from '../src/filled';
import { unread } from '../src/yields';

it('reads two kinds of records from two places of a question', () => {
  const go = (question: string) => filled('/dns', new URLSearchParams({ question })).get('record_type');
  expect(go('List the MX records of mozilla.org with their priorities and its NS records.')).toBe('MX,NS'); expect(go('What are the MX records of mozilla.org?')).toBe('MX');
});
it('names a market that is not read', () => {
  expect(unread('Compare Aave V3, Compound V3 and SparkLend.', ['Aave V3', 'Compound V3'])).toContain('We do not read SparkLend'); expect(unread('Compare Aave V3 and Compound V3.', ['Aave V3'])).toBe('');
});
