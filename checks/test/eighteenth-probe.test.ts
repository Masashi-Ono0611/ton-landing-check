import { expect, it, vi } from 'vitest';
import { arrived } from '../src/arrived.ts';
import { order } from '../src/books.ts';
import { lock } from '../src/lock.ts';
import { returnTerms } from '../src/terms.ts';
import { txrisk } from '../src/txrisk.ts';
import { numbersIn } from '../src/uptime.ts';

const NOW = Date.UTC(2026, 11, 31, 21), blank = { po_number: '', vendor: '', invoice: '', received: '', limit: '' };
it('sets what came against the order when the invoice has only a total', async () => {
  vi.stubGlobal('fetch', async () => { throw new Error('no network'); });
  const ask = (n: number) => order({ ...blank, order: `We ordered 10 boxes at 5.00 each and the invoice is 50.00, but the delivery note says ${n} boxes were received. Is everything in order?` } as never);
  const bad = await ask(12); expect(bad).toMatchObject({ status: 'discrepancy', verified: false }); expect(bad.answer).toContain('the order has 10 and the receipt has 12');
  expect(await ask(10)).toMatchObject({ status: 'verified' });
  vi.unstubAllGlobals();
});
it('reads hours with a decimal comma', () => {
  const a = numbersIn('Our target is 99.9% in a 30-day month and we were down 2,5 hours. Did we meet the target?', ''); expect(a).toMatchObject({ compliant: false }); expect(a!.answer).toContain('150 minutes');
});
it('warns when a token is sent to the contract of a token', async () => {
  const lists = { entries: [], dates: { SDN: '2026-12-18' } } as never, go = (transaction: string) => txrisk({ transaction, chain: '' }, lists, NOW), USDC = '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48';
  expect(await go(`Is it safe to send my USDC to the USDC token contract ${USDC} itself?`)).toMatchObject({ risk_level: 'HIGH' });
  expect(await go(`Send 100 USDC to 0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045. The token is ${USDC}`)).toMatchObject({ risk_level: 'LOW' });
  expect(await go('Do not send USDC to the token contract. I sent 100 USDC to my own wallet.')).toMatchObject({ risk_level: 'LOW' });
});
it('sees a delivery after today', () => {
  expect(arrived('Today is 31 December 2026. The parcel was promised for 28 December 2026 and the tracking page says it was delivered on 3 January 2027. How late was it?')).toMatchObject({ status: 'dates_do_not_fit', days_late: null });
  expect(arrived('Today is 31 December 2026. The parcel was promised for 28 December 2026 and was delivered on 30 December 2026. How late was it?')).toMatchObject({ days_late: 2 });
});
it('answers the second day and the second length', () => {
  const r = returnTerms('The policy is 30 days and I bought on 1 December 2026. Can I return on 28 December 2026, and could I still return on 2 January 2027?', NOW)!; expect(r.returnable).toBe(true); expect(r.answer).toContain('On 2027-01-02: no, 32 days');
  expect(lock({ question: 'The hold was confirmed at 09:00 CET on 31 December 2026 for 6 hours. Has it run out by 21:00 UTC that day, and would it still run if it had been for 24 hours?' }, NOW)).toMatchObject({ status: 'expired', expires_at: '2026-12-31T14:00:00.000Z', supposed_expires_at: '2027-01-01T08:00:00.000Z' });
});
it('leaves a wait apart from another length of the hold', () => {
  const a = lock({ question: 'My hold for 24 hours started at 10:00 UTC on 1 January 2027. Would it still be valid if I waited 2 hours?' }, Date.UTC(2027, 0, 1, 12)); expect(a.supposed_expires_at).toBeUndefined();
});
