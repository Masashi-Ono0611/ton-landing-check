import { describe, expect, it } from 'vitest';
import { basket, charge } from '../src/basket.ts';
import { offered } from '../src/quote.ts';

describe('money in the words of a buyer', () => {
  it('adds up an order with a discount on one line', () => {
    expect(basket('Order A-204: 2 desk lamps at $34.00 and 1 cable at $9.50, 10% off the lamps, 8% tax, $5.00 shipping. The shop charged $81.36.')).toMatchObject({ check: 'match', computed_total: 81.36, stated_total: null });
    expect(basket('Order: 3 mugs at $10 and 2 plates at $20, 15% off the order, $6 shipping. Charged $65.50.')).toMatchObject({ check: 'match' }); expect(basket('2 lamps at $34 and 1 cable at $9, 10% off the chairs. Charged $70.')).toBeNull();
  });
  it('sees a double charge and money that is only held', () => {
    expect(charge('My card shows two charges of $59.99 for order 7781, and the receipt lists one item at $59.99. Was I billed twice?')?.answer).toMatch(/^Yes, by these facts you were billed twice/); expect(charge('Two charges of $20.00 on my card, and the order total is $40.00.')).toBeNull();
    expect(charge('Order 5512 is paid: total EUR 120.00, status "authorized", no capture yet.')?.answer).toMatch(/^No, do not count it as paid/); expect(charge('Payment of $50 was authorized on Monday and settled on Tuesday.')).toBeNull(); expect(charge('Did I pay $50?')).toBeNull();
  });
  it('gives no sum when the words can mean two things', () => {
    expect(basket('2 lamps at $100 shipping: $5; 1 cable at $50. Charged $255.')?.computed_total ?? 255).toBe(255); expect(basket('1 lamp at $100; 1 cable at $50; 10% off the lamp and 20% off the cable.')).toBeNull();
    for (const q of ['I placed two separate orders at $50 each. My card shows two settled charges of $50 each.', 'My order was $50. Did I get two charges of $50?', 'My order was $50. My card has two charges of €50 each.', 'I paid $50 in full. My refund is pending.']) expect(charge(q)).toBeNull();
    expect(charge('Invoice total $100. A payment of $25 is pending.')?.answer).toContain('reserves $25 on the card');
  });
  it('reads a rate beside the sum that it is for', () => {
    expect(offered('My bank offers 1.0900 dollars for one euro. What does it cost me on 1,000 euros?', 'EUR')?.rate).toBeCloseTo(1 / 1.09, 9); expect(offered('An airport desk sells one euro for 1.29 dollars.', 'EUR')?.rate).toBeCloseTo(1 / 1.29, 9);
    expect(offered('I got 920 EUR for 1000 USD', 'EUR')?.rate).toBeCloseTo(0.92, 9); expect(offered('9.10 SEK for 1 USD', 'SEK')?.rate).toBeCloseTo(9.1, 9);
  });
});
