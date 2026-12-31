import { expect, it } from 'vitest';
import { filled } from '../src/filled';
import { emptySaid, rateSaid } from '../src/limit';

const A = `0x${'a'.repeat(40)}`, B = `0x${'b'.repeat(40)}`, H = `0x${'1'.repeat(64)}`;
const got = (question: string) => { const q = filled('/verify', new URLSearchParams({ question })); return [q.get('from'), q.get('to')]; };
it('reads the passive and the short forms', () => {
  expect(got(`In transaction ${H}, was ETH received by ${B} from ${A}?`)).toEqual([A, B]);
  expect(got(`Did ${B} pay ${A} in transaction ${H}?`)).toEqual([B, A]);
  expect(got(`Was ${B} paid by ${A} in transaction ${H}?`)).toEqual([A, B]);
  expect(got(`Did ${A} transfer 5 USDC to ${B} in ${H}?`)).toEqual([A, B]);
});
it('does not make a sender of an address that only stands for comparison', () => {
  expect(got(`Did ${A} receive 1 ETH instead of ${B} in transaction ${H}?`)).toEqual([null, null]);
  expect(got(`Did ${A} send ETH to ${B} in transaction ${H}, or not?`)).toEqual([A, B]);
});
it('answers a claim of nothing, and a claimed rate', () => {
  expect(emptySaid('0x1 holds no ETH at all, right?', { balance: 5, answer: 'x' }).answer).toBe('No, it is not empty. x');
  expect(emptySaid('0x1 holds no ETH at all, right?', { balance: 0, answer: 'x' }).answer).toMatch(/^Yes, it holds no /);
  expect(emptySaid('How much ETH does 0x1 hold?', { balance: 5, answer: 'x' }).answer).toBe('x');
  expect(emptySaid('Is this wallet empty?', { balance: 0, token_symbol: 'ETH', answer: 'x' }).answer).toMatch(/^It holds no ETH. We did not look for other tokens/);
  const r = (s: string) => rateSaid(s, 'apy', 'rate now', { apy: 3.62, answer: 'x' }).answer;
  expect(r("Aave pays 25% on USDC, doesn't it?")).toMatch(/^No: the rate now is not 25% but 3.62%/);
  expect(r("Aave pays 3.6% on USDC, doesn't it?")).toMatch(/^Yes/);
  expect(r('Does Aave pay exactly 3.5% on USDC?')).toMatch(/^No/);
  expect(r('What does Aave pay on USDC?')).toBe('x');
});
