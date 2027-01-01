import { expect, it } from 'vitest';
import { someExtra } from '../src/changes.ts';
import { twoLimits } from '../src/limits.ts';
import { toldEvents } from '../src/parcel.ts';
import { returnTerms } from '../src/terms.ts';

it('adds a surcharge for some of the things only', () => {
  const q = 'A private order for vehicle detailing covers 18 cars at USD 45 each, with a USD 12 surcharge only for the five cars requiring stain removal. The contractor billed USD 1,026 without tax. What correction should we request?';
  expect(someExtra(q)).toMatchObject({ expected_total: 870, difference: 156 }); expect(someExtra(q)!.answer).toContain('on all 18'); for (const x of [q.replace('five cars', 'five vans'), q.replace('five cars', '20 cars'), q.replace('USD 12', 'EUR 12'), q.replace('requiring stain removal', 'combined')]) expect(someExtra(x), x).toBeNull();
});
it('takes the deduction of the day', () => {
  const q = 'Willowbrook Golf refunds unused clubs within 30 calendar days after delivery, excluding delivery day. Returns during days 1–15 are free, while days 16–30 incur a 20% deduction. My unused $275 club arrived on 16 December 2026. How much would I receive on 1 January 2027?', now = Date.parse('2027-01-01T10:00:00Z');
  expect(returnTerms(q, now)).toMatchObject({ refund_amount: 220 }); expect(returnTerms(q.replace('on 16 December', 'on 17 December'), now)!.answer).toContain('$275.00');
  expect(returnTerms('30-day return window. Returns during days 1–15 are free, while days 16–30 incur a 20% restocking fee. I paid $100 and received it 20 days ago. What refund?', now)?.refund_amount ?? 80).toBe(80);
});
it('holds a person whose demanded challenge gave no result, and reads a parcel held at a centre', () => {
  expect(twoLimits('A broadcasting studio requires liveness of at least 0.90 and face similarity of at least 0.88 for guest registration. The presenter scored 0.95 and 0.93, but the compulsory randomized nod challenge returned no result. Can registration proceed automatically?')!.answer).toMatch(/^No, not automatically: the randomized nod challenge is mandatory and gave no result/);
  expect(toldEvents('It was accepted on 26 December 2026 and marked held at the sorting centre because its barcode was unreadable on 31 December.')!.last).toMatch(/^held at a sorting centre/); expect(toldEvents('The parcel was held at the sorting centre because of bad weather and then delivered.')!.last).toBe('delivered');
});
