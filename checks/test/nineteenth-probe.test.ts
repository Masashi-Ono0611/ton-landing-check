import { expect, it, vi } from 'vitest';
import { cameIn, ledger, order, read } from '../src/books.ts';
import { twoSums } from '../src/index.ts';
import { liveness } from '../src/liveness.ts';
import { lock } from '../src/lock.ts';
import { returnTerms } from '../src/terms.ts';
import { wanted } from '../src/vessel.ts';

const NOW = Date.UTC(2026, 11, 31, 21), ask = (order_: string) => { vi.stubGlobal('fetch', async () => { throw new Error('no network'); }); return order({ po_number: '', vendor: '', order: order_, invoice: '', received: '', limit: '' } as never); };
it('sets every item that came against the order', async () => {
  const a = await ask('We ordered 10 chairs at 40 each and 5 tables at 120 each. The delivery note shows 10 chairs and 4 tables. The invoice is for 1,000. Is it right?'); expect(a.verified).toBe(false); expect(a.answer).toContain('the order has 5 and the receipt has 4'); expect(a.answer).toContain('worth 880.00, 120.00 less than the invoice');
  const b = await ask('We ordered 2 tonnes at 300 per tonne and 1,800 kg arrived. The invoice is 600. How much should we pay?'); expect(b.verified).toBe(false); expect(b.answer).toContain('worth 540.00');
  expect(await ask('Ordered 100 pens at 1.00 each. 60 arrived on Monday and 40 on Tuesday. The invoice is 100.00. All good?')).toMatchObject({ status: 'verified' });
});
it('never says verified when what arrived could not be read', async () => {
  expect(await ask('We ordered 20 lamps at 15 each, the invoice is 300 and only part of the 20 was delivered. Pay it?')).toMatchObject({ status: 'receipt_unclear', verified: false });
  expect(await ask('We ordered 12 monitors at 180.00 each. The invoice, received on 3 January 2027, is for 2,160.00. Is it right?')).toMatchObject({ status: 'verified' });
  expect(cameIn('10 chairs arrived and 2 of them are broken.', read('10 chairs at 40 each').lines)).toBeNull();
});
it('tells dollars from euros that are written as words', async () => {
  const two = twoSums('The invoice total is 1,000.00 US dollars and the ledger shows 1,000.00 euros. Do they match?')!; expect(two).toMatchObject({ invoice: '1,000.00 USD', ledger: '1,000.00 EUR' });
  expect(await ledger({ ...two, tolerance: '' })).toMatchObject({ reconciled: false });
});
it('does not pass a session with another check that failed', () => {
  const go = (tail: string) => liveness({ question: `Liveness 0.95 and face match 0.95 with thresholds of 0.90, ${tail}. Accept?` }, NOW).verdict;
  expect(go('but capture_integrity came back failed')).toBe('fail'); expect(go('but the geolocation check was flagged')).toBe('review'); expect(go('and no check failed')).toBe('pass');
});
it('finds the name of a ship in a yes or no question', () => {
  expect(wanted('Is the Ever Given a container ship?').name).toBe('Ever Given'); expect(wanted('Is the Queen Mary 2 registered in Bermuda?').name).toBe('Queen Mary 2');
});
it('answers two days and two times', () => {
  expect(returnTerms('The policy is 14 days and I bought on 20 December 2026. Can I return on 2 January 2027, and what about 4 January 2027?', NOW)!.answer).toContain('On 2027-01-04: no, 15 days');
  expect(lock({ question: 'The hold was confirmed at 12:00 UTC on 31 December 2026 for 8 hours. Is it valid at 19:00 UTC, and would it be valid at 21:00 UTC?' }, NOW).answer).toMatch(/^At 19:00 UTC: yes.*At 21:00 UTC: no/);
});
it('does not count other goods, later goods or a total as goods that came', async () => {
  vi.stubGlobal('fetch', async () => { throw new Error('no network'); });
  const go = (o: string, i: string, r: string) => order({ po_number: '', vendor: '', order: o, invoice: i, received: r, limit: '' } as never), rice = '10 kg rice at $5';
  expect((await go(rice, rice, '10 kg rice arrived')).verified).toBe(true);
  for (const r of ['10 kg flour arrived', '8 kg arrived. 2 kg will be delivered tomorrow.', '5 kg arrived (5 kg total)']) expect((await go(rice, rice, r)).verified).toBe(false);
  expect((await go('10 chairs at $10; 5 tables at $50', '', '8 chairs delivered; 5 lamps delivered')).answer).not.toContain('what came is worth');
  expect((await go('10 chairs at $10', '10 chairs at $10; total $60', '8 chairs')).answer).toContain('USD 20.00 more than the invoice');
});
