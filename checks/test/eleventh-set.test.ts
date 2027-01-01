import { expect, it } from 'vitest';
import { after } from '../src/asks.ts';
import { dmarcOf, freeUnits } from '../src/limits.ts';
import { rates } from '../src/rates.ts';
import { overlap } from '../src/records.ts';
import { rewrite } from '../src/draft.ts';
import { summarize } from '../src/wiki.ts';

/** Faults that the eleventh set of new questions showed. */
it('judges DMARC from the results in the question', () => {
  const q = (a: string, b: string, k = 's') => dmarcOf(`Our gateway verified a message from editor@example.com. The signature for ${a} passed, while the signature for ${b} failed. SPF failed too. Under 'v=DMARC1; p=reject; adkim=${k}', does the message pass DMARC?`);
  expect(q('example.com', 'example.net')).toMatchObject({ dmarc_result: 'pass' }); expect(q('example.net', 'example.com')).toMatchObject({ dmarc_result: 'fail' });
  expect(q('mail.example.com', 'example.net')).toMatchObject({ dmarc_result: 'fail' }); expect(q('mail.example.com', 'example.net', 'r')).toMatchObject({ dmarc_result: 'pass' });
  expect(dmarcOf('From: editor@news.hp.com. The DKIM signature for mail.hp.com passed. SPF failed. adkim=r. Does it pass DMARC?')).toMatchObject({ dmarc_result: 'pass' });
  expect(dmarcOf('From: editor@news.co.uk. The DKIM signature for other.co.uk passed. SPF failed. Does it pass DMARC?')).toMatchObject({ dmarc_result: 'fail' });
  expect(dmarcOf('A message from a@example.com: the signature for example.net failed and SPF passed. Does it pass DMARC?')).toBeNull();
});
it('takes free units off the invoice', () => {
  const q = (n: number, x: string) => freeUnits(`An order covers 90 seedlings at EUR 6 each, with one free seedling for every nine purchased. It was invoiced EUR ${n}. All free units are ${x} the delivery. What is justified?`);
  expect(q(540, 'included in')).toMatchObject({ supported_total: 486, difference: 54, status: 'mismatch' }); expect(q(486, 'included in')).toMatchObject({ status: 'verified' });
  expect(q(540, 'in addition to')).toBeNull();
  const shirts = (x: string, n: number) => freeUnits(`10 shirts at $20 each, buy nine get one free, free shirts included in the total. ${x} Invoiced $${n}. Is that right?`);
  expect(shirts('', 180)).toMatchObject({ status: 'verified' });
  for (const x of ['No tax, shipping $15.', 'Also 5 hats at $10 each.', 'Maximum one free shirt per customer.']) expect(shirts(x, 195)).toBeNull();
});
it('does not cap a use over the limit', () => {
  expect(after('/credit', 'My $2,760 balance is on a $2,500 credit line. Should the app cap it at 100%?', { answer: 'The cards are used to 110.4% of the limit.' } as never).answer).toMatch(/^Show 110\.4% and do not cap it/);
});
it('finds the target rate of the Bank of Canada', async () => {
  const read = (async () => ({ V39079: { pct: 2.75, date: '2026-12-30' } })) as never, q = (question: string) => rates({ rate: question, question }, read, Date.parse('2027-01-01T00:00:00Z'));
  expect((await q("Canadian dollar credit agreement linked to the Bank of Canada's target for the overnight rate. What was in effect?")).rate_pct).toBe(2.75);
  expect((await q('What is the average mortgage rate next to the Bank of Canada target for the overnight rate?')).rate_pct).toBeNull();
});
it('sees that the words are given to another person', async () => {
  const s = 'The lighthouse keeper measured winter by the dwindling jars of marmalade.', none = async () => ({ paraphrases: [], credit: '' }) as never, q = (who: string) => overlap({ source: s, text: `As ${who} writes, “${s}”`, author: 'Maya Stone' }, none);
  expect(await q('Peter Lane')).toMatchObject({ attribution_right: false, answer: expect.stringMatching(/^The attribution is wrong.*Maya Stone.*Peter Lane/) }); expect((await q('Maya Stone')).answer).not.toMatch(/wrong/);
});
it('tries again when the same text came back', async () => {
  let n = 0; const ask = async () => (n++ ? { first: 'Arrive at 14:15', last: 'for the treatment', text: 'Llegue a las 14:15.' } : { first: 'Arrive at 14:15', last: 'for the treatment', text: 'Arrive at 14:15 for the treatment' }) as never;
  const a = await rewrite({ prompt: "Write this in Spanish: 'Arrive at 14:15 for the treatment'", target: '' }, ask); expect(a.text).toBe('Llegue a las 14:15.'); expect(n).toBe(2);
});
it('does not name a fact as left out that stands in the summary', async () => {
  const t = "Write one sentence and quote one omitted fact. 'The food bank needs 18 volunteers on 12 March. The warehouse has lockers. Lunch will be provided.'", p = [{ says: 'It needs 18 volunteers', words: 'The food bank needs 18 volunteers on 12 March' }], left_out = { says: 'The warehouse has lockers', words: 'The warehouse has lockers' };
  let n = 0; const a = await summarize({ text: t }, (async () => ({ summary: n++ ? 'The food bank needs 18 volunteers on 12 March.' : 'The food bank needs 18 volunteers on 12 March, and lockers are available.', points: p, left_out })) as never);
  expect(a.summary).not.toMatch(/lockers/); expect(a.left_out).toMatch(/lockers/);
});
