import { afterEach, expect, it, vi } from 'vitest';
import { credit } from '../src/credit.ts';
import { fraud, ticket } from '../src/records.ts';
import { search } from '../src/search.ts';
import { voice } from '../src/voice.ts';
afterEach(() => vi.unstubAllGlobals());
const spoken = (question: string) => String((voice as (q: { question: string; text: string }) => { answer: string })({ question, text: question }).answer);
it('answers if a score can exist, and not with the limits of a loan', () => {
  const a = credit({ question: 'Can a FICO Score 8 be 870?' }); expect(a.answer).toMatch(/^870 is NOT possible/); expect(a.answer).not.toContain('Fannie Mae, underwritten');
  expect(credit({ question: 'Can a VantageScore 3.0 reach 850?' }).answer).toMatch(/^850 is possible/);
  for (const q of ['Why did my credit score go up 40 points?', 'My score went up 120 points in a year, why?']) expect(credit({ question: q }).answer, q).not.toContain('NOT possible');
});
it('reads a code digit by digit, and a count as a number', () => {
  expect(spoken('Say: "Your code is 4071. It ends at 6:30 pm."')).toContain('code is four zero seven one.'); expect(spoken('Say: "Your code is 4071, valid for ten minutes."')).toContain('four zero seven one,'); expect(spoken('Say: "Press extension 204 now."')).toContain('extension two zero four');
  expect(spoken('Say: "We code 4000 lines a week."')).toContain('four thousand');
});
it('takes the first part of a quote that the model joined from two places', async () => {
  const text = 'Customer: I was charged twice. Agent: I see one payment and one hold. Customer: It is still there after 9 days.';
  const a = await ticket({ ticket: text }, async () => ({ problems: [{ problem: 'charged twice', words: 'I was charged twice. It is still there after 9 days.', fix: '', fix_words: '', agent_says_done: false, customer_confirms: 'no', customer_words: 'It is still there after 9 days' }], steps: [], policy: 'unknown', policy_words: '', mood: 'unhappy', only_a_question: false }));
  expect(a).toMatchObject({ status: 'not_resolved', resolved: false });
  expect(await ticket({ ticket: text }, async () => ({ problems: [{ problem: 'x', words: 'My lamp is broken. It smells.' }] }))).toMatchObject({ status: 'no_ticket' });
});
it('names an overpayment', async () => {
  const text = 'A buyer sent me a cheque for more than the price and wants the difference back by wire.';
  const a = await fraud({ subject: text }, async () => ({ subject: 'cheque', signals: [{ kind: 'overpayment', words: 'more than the price and wants the difference back', why: 'x' }], against: [], facts: true })); expect(a).toMatchObject({ verdict: 'likely_fraud' }); expect(a.answer).toContain('more money than the price');
});
it('starts with the version when the table has it', async () => {
  vi.stubGlobal('fetch', async (u: string | URL | Request) => { const s = u instanceof Request ? u.url : String(u); return Response.json(s.endsWith('/products') ? { result: [{ name: 'nodejs', label: 'Node.js', aliases: [] }] } : { result: { releases: [{ name: '24', isLts: true, isEol: false, eolFrom: '2028-04-30', latest: { name: '24.9.0', date: '2026-12-01' } }] } }); });
  expect((await search({ query: 'What is the newest long-term release of Node.js?' }, Date.parse('2026-12-31T00:00:00Z'), async () => [])).answer).toMatch(/^The newest (?:long-term )?release is Node\.js 24\.9\.0/);
});
