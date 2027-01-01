import { describe, expect, it } from 'vitest';
import { after, creditedItems } from '../src/asks.ts';
import { scope } from '../src/compare.ts';
import { flacSeconds } from '../src/senses.ts';
import { plan } from '../src/claims.ts';

/** Faults that the seventh set of new questions showed. */
describe('seventh set', () => {
  it('takes the credit for every item that came back', () => {
    const q = 'An order covers 14 outfits at GBP 22 each. Two outfits were returned unused and qualify for a full credit under the agreement. The invoice deducts GBP 22 from GBP 308. With no other charges, what amount is payable?';
    expect(creditedItems(q)).toMatchObject({ status: 'credit_wrong', payable: 264, credit_due: 44, difference: 22 });
    expect(creditedItems(q.replace('deducts GBP 22', 'deducts GBP 44'))).toMatchObject({ status: 'worked_out', payable: 264, difference: 0 });
    // Nothing is calculated when a rule or a sum is there that we do not read.
    expect(creditedItems(q.replace('With no other charges', 'With 20% VAT'))).toBeNull();
    expect(creditedItems(q.replace('full credit', 'partial credit'))).toBeNull();
    expect(creditedItems(q.replace('With no other charges', 'With GBP 15 for a hat box'))).toBeNull();
    expect(creditedItems(q.replace('Two outfits were', 'Two outfits were returned late and three outfits were'))).toBeNull();
    expect(creditedItems('1,200 shirts at $10 each, two were returned for a full credit. What is payable?')).toMatchObject({ payable: 11980 });
    expect(creditedItems('10 laptops at $900 each. Two were not returned for a full credit. What is payable?')).toBeNull();
    expect(creditedItems('10 chairs at USD 100 each, two returned for a full credit. The invoice deducts EUR 200. Is that right?')).toBeNull();
  });
  it('says that "some" does not guarantee "all"', () => {
    expect(scope('All employees received a bonus.', 'Some employees received a bonus.')).toContain('"some" does not guarantee "all"');
    expect(scope('The cat sleeps.', 'The dog sleeps.')).toBe('');
  });
  it('reads the length of a FLAC file', () => {
    const b = new Uint8Array(42); b.set([0x66, 0x4c, 0x61, 0x43, 0x80, 0, 0, 34]); // 16000 Hz, 24000 samples
    b[18] = 16000 >> 12; b[19] = (16000 >> 4) & 255; b[20] = (16000 & 15) << 4; b[24] = 24000 >> 8; b[25] = 24000 & 255;
    expect(flacSeconds(b)).toBe(1.5);
    expect(flacSeconds(new Uint8Array(42))).toBeNull();
  });
  it('answers the question about freezing in its own direction', () => {
    const day = { min: -1.5, max: -1.5, mm: 0, chance: 4, wind: 3, sky: 'cloudy' } as unknown as Parameters<typeof plan>[1];
    expect(plan('Will the temperature rise above freezing?', day, 'NO')).toMatch(/^No, it does not get above freezing/);
    expect(plan('Will the temperature rise above freezing?', { ...day, max: 4 }, 'NO')).toMatch(/^Yes, it gets above freezing/);
    expect(plan('Will it freeze?', day, 'NO')).toMatch(/^Yes, it freezes/);
    expect(plan('Will it stay above freezing?', { ...day, min: -4, max: 6 }, 'NO')).toMatch(/^No, it does not stay above freezing/);
  });
  it('does not take a dispatch for a delivery', () => {
    const a = { status: 'number_valid', source: 's', as_of: '2027-01-01T00:00:00Z', answer: 'The number is well formed.' };
    const q = 'The carrier notes show acceptance on 22 December, customs clearance on 28 December and dispatch for local delivery on 31 December. Can I conclude that delivery occurred?';
    expect(after('/parcel', q, a).answer).toMatch(/^No, your notes do not show a delivery: the last step that they name is "dispatch for local delivery"/);
    expect(after('/parcel', 'The notes say accepted on 22 December and marked delivered on 31 December. Was it delivered?', a).answer).toBe(a.answer);
    expect(after('/parcel', 'Tracking went from out for delivery to delivered at 3 pm. Was it delivered?', a).answer).toBe(a.answer);
  });
});
