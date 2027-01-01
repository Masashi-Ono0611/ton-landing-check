import { describe, expect, it } from 'vitest';
import { given_, zones } from '../src/again';
import { daysLate } from '../src/many';
import { carrier, delivery } from '../src/policies';
import { script } from '../src/records';
import { fareTerms } from '../src/terms';
import { partOf } from '../src/weather';

// Faults that a fifth set of unseen questions showed, written here with other subjects.
describe('sums that need a known constant', () => {
  it('knows the months of a year and the distance of a city from UTC', () => {
    expect(given_('I earn $48,000 a year').has(12)).toBe(true);
    expect(zones('until 09:30 Auckland time', Date.UTC(2027, 0, 1))).toEqual([13]); expect(zones('until 09:30 Kathmandu time', Date.UTC(2027, 0, 1))).toEqual([5.75]);
  });
  it('asks if somebody was on time', () => {
    const s = "Was the printer on time? 'The printer shall deliver the brochures within ten calendar days after approving the proof. Each day late reduces the price by $25.' The printer approved the proof on 3 December 2026 and delivered the brochures on 15 December 2026.";
    expect(daysLate(s)).toMatch(/^2 days late\..*that is \$50\./); expect(daysLate(s.replace('$25.', '$25, up to $30.'))).not.toMatch(/that is \$/);
    expect(daysLate(s.replace('reduces the price by $25', 'reduces the $300 price by $25'))).not.toMatch(/that is \$/);
  });
});
describe('published rules', () => {
  it('adds the three sides for Yu-Pack', () => { expect(String(carrier({ carrier: 'Japan Post Yu-Pack', area: 'Nagoya to Kobe, Japan, 4 kg, 40 x 30 x 20 cm' } as never).answer)).toMatch(/three sides add up to 90 cm, and that is size class 100/); });
  it('gives the time of FedEx 2Day and keeps the guarantee apart', () => {
    expect(String(delivery({ carrier: 'FedEx 2Day', route: 'Denver to Boston' }).answer)).toMatch(/by 5 p\.m\..*do not promise one/); expect(String(delivery({ carrier: 'FedEx 2Day A.M.', route: 'Denver to Boston' }).answer)).toMatch(/10:30 a\.m\./);
  });
  it('leaves a part that is not used to the terms', () => { expect(fareTerms('I paid GBP 90 for nine rides and used two. Each unused ride is refundable at GBP 10, less a fee of GBP 5.')).toBeNull(); });
});
it('reads "from 7 am through 11 am"', () => { expect(partOf('from 7 am through 11 am')).toEqual([7, 11]); });
it('knows the infected computer and the gift card', () => { expect(script('Your laptop has been infected. Call us now and buy a $200 Google Play card.')).toBeTruthy(); expect(script('My laptop was infected last year, and I call my sister on Sundays.')).toBeNull(); });
it('reads a warning about gift cards as no demand', () => { expect(script('My computer is infected. IT told me to call the help desk and never pay with gift cards.')).toBeNull(); });
