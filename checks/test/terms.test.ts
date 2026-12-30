import { describe, expect, it } from 'vitest';
import { returns } from '../src/policies.ts';
import { fareTerms, returnTerms, shareTerms } from '../src/terms.ts';

const NOW = Date.UTC(2026, 11, 30, 4), back = (q: string) => returnTerms(q, NOW)!, fare = (q: string) => fareTerms(q, NOW)!;
describe('the terms in a question', () => {
  it('reads plain terms, a day without a year, and "percent"', () => {
    expect(back('Zenith Shoes. Terms: 30 days from delivery, unworn, 15% restocking fee. Delivered 2 December 2026, price 120 dollars, sent back 28 December. What do I get back?')).toMatchObject({ status: 'inside_terms', refund_amount: 102 });
    expect(back('30-day returns. Delivered December 20, 2026, sent back Jan 25. Price $50.')).toMatchObject({ returnable: false });
    expect(back('Window is 60 days from purchase. Bought 45 days ago, 200 dollars, 10 percent fee.')).toMatchObject({ refund_amount: 180 });
    expect(returnTerms('Delivered 30 days ago. Can I return it?', NOW)).toBeNull(); expect(returnTerms('Payment terms: 30 days. Delivered 5 days ago. Can I return it?', NOW)).toBeNull();
    expect(back('14-day returns. Delivered 1 December 2026. A size 10 may fit. Sent back 10 December 2026.')).toMatchObject({ returnable: true });
    expect(back('30-day returns. Delivered 5 days ago. Price $100. 100 percent restocking fee.')).toMatchObject({ refund_amount: 0 });
  });
  it('works out a return by the rule that the question gives', () => {
    expect(back('Two items ($100 + $60) shipped 14 days ago; buyer keeps $100 item, returns unopened $60 item. Policy: 30-day return, 10% restocking fee only on opened boxes, $8 return label deducted.')).toMatchObject({ status: 'inside_terms', returnable: true, refund_amount: 52 });
    expect(back('Tent bought 40 days ago, opened. Terms: 45-day member return, free. Approve or deny?').answer).toMatch(/^Approve/);
    expect(back('Bought 25 days ago for $80. The shop accepts returns within 20 days.')).toMatchObject({ returnable: false, refund_amount: null });
    expect(back('Opened headphones, $100, bought 5 days ago. 30-day return policy, opened items are not accepted.')).toMatchObject({ returnable: false });
    expect(back('Opened headphones, $100, bought 5 days ago. 30-day return policy, 15% restocking fee on opened items.')).toMatchObject({ returnable: true, refund_amount: 85 });
    expect(back('30-day return policy. Can I bring it back?')).toMatchObject({ returnable: null, status: 'policy' });
  });
  it('knows the law for a web shop in the EU and for a fault', () => {
    const a = back('I bought a jumper from an EU website, delivered 5 days ago. Price EUR 35. What refund do I get, and do I pay return postage (the site told me I would)?'); expect(a).toMatchObject({ status: 'by_law', returnable: true }); expect(a.answer).toContain('you pay the return postage');
    expect(back('Item delivered 90 days ago and is faulty. Is it returnable?').status).toBe('fault_law'); expect(returnTerms('Is it returnable?', NOW)).toBeNull(); expect(returns({ retailer: 'GOG. Bought 12 days ago, 11 h played.' }, NOW)).toMatchObject({ return_window_days: 30, returnable: true });
  });
  it('works out a fare', () => {
    expect(fare('Maya cancels a $520 non-refundable fare. Terms: cancellation yields travel credit minus a $90 fee, no cash refund.')).toMatchObject({ amount_back: 430, refundable: false });
    expect(fare('"Changes permitted with $200 fee plus fare difference; residual value forfeited if new fare is lower." A passenger paid $600 and switches to a $450 flight.')).toMatchObject({ amount_due: 200 });
    expect(fare('Change, fare EUR 127. Rule: change fee EUR 40 plus fare difference; new fare EUR 150.')).toMatchObject({ amount_due: 63 });
    expect(fare('A non-refundable Economy ticket is canceled by the airline itself. Must it refund?')).toMatchObject({ status: 'by_law', refundable: true });
    expect(fare('PeakAir Basic tickets are non-refundable after 24 hours. I booked 30 hours ago.')).toMatchObject({ refundable: false }); expect(fareTerms('What is the cancellation fee of fare CK4?', NOW)).toBeNull();
  });
  it('does not fall for a second number, a negation or a prohibition', () => {
    expect(back('14-day returns from delivery. Ordered 30 days ago, delivered 3 days ago.')).toMatchObject({ returnable: true }); expect(back('30-day returns. I bought it 5 days ago. This item is not final sale.')).toMatchObject({ returnable: true });
    expect(back('30-day returns. Unopened items only. I opened it but it is unused. Bought 5 days ago.')).toMatchObject({ returnable: false }); expect(back('30-day return policy. Returning the $100 item with an $8 return label deducted. Bought 5 days ago.')).toMatchObject({ refund_amount: 92 });
    expect(back('30-day returns. I bought it 5 days ago. Returning the $1,200 camera.')).toMatchObject({ refund_amount: 1200 }); expect(back('30-day returns, final sale. Bought 5 days ago.')).toMatchObject({ returnable: false });
    expect(fareTerms('No refunds within 24 hours of departure. I booked 3 hours ago and fly in 6 hours. Can I cancel?', NOW)).toBeNull(); expect(fare('I paid $300. Change fee $50. Cancellation fee $100. What is my refund if I cancel?')).toMatchObject({ amount_back: 200 });
    expect(fare('I paid $300 by credit card. $50 cancellation fee. Refund to original payment method.')).toMatchObject({ amount_back: 250, refundable: true }); expect(shareTerms('0 of the last 40 were late.')?.p).toBe(0); expect(shareTerms('Ocean freight: 6 of the last 40 were late. +15 percentage points for congestion.')?.p).toBe(0.3);
  });
  it('adds up a share and its steps', () => {
    expect(shareTerms('6 of the last 40 arrivals on the lane were late. Then apply, in percentage points: customs backlog +15, two spare days in the plan -10, port congestion at arrival +20.')?.p).toBe(0.4);
    expect(shareTerms('Container from Lagos to Felixstowe, arriving 2027-01-16.')).toBeNull();
  });
});
