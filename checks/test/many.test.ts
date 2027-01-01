import { describe, expect, it } from 'vitest';
import { signed } from '../src/draft.ts';
import { datesIn, eachOf, isoOf, labelsIn, lastDay, mostFrequent, noText, numbered, sampled, shape } from '../src/many.ts';
import { APPROVED, inDigits, midnight, noIncome, passage, severalTickets, smallParcel } from '../src/told.ts';

describe('lists, counts and days of a request', () => {
  it('reads a numbered list, and no other list', () => {
    expect(numbered("Sort these: 1) 'I was charged twice.' 2) 'It's dark.' 3) 'The button is dead.'")?.map((x) => x.text)).toEqual(['I was charged twice.', "It's dark.", 'The button is dead.']);
    expect(numbered("Is 'good value' a kind thing to say?")).toBeNull();
    expect(numbered("1) 'one' 3) 'three'")).toBeNull();
  });
  it('reads the labels', () => {
    expect(labelsIn('Label each message as exactly one of billing, bug, feature. Return JSON.')).toEqual(['billing', 'bug', 'feature']);
    expect(labelsIn('What kind of message is this?')).toEqual([]);
  });
  it('puts all results in order and gives a failure back', async () => {
    const l = [{ n: '1', text: 'a' }, { n: '2', text: 'b' }];
    expect((await eachOf(l, 'category', async (t) => ({ status: 'classified', category: t === 'a' ? 'x' : 'y', answer: '' }), true)).answer).toMatch(/^\["x","y"\]\. /);
    expect((await eachOf(l, 'category', async (t) => ({ status: t === 'a' ? 'classified' : 'spent', category: t === 'a' ? 'x' : null, answer: 'later' }))).status).toBe('spent');
  });
  it('sees that a text is missing', () => {
    expect(noText("What is the sentiment of the customer's comment?")).toBe(true);
    expect(noText("What is the sentiment of this comment: 'I love it'?")).toBe(false);
    expect(noText('The food was cold and the waiter was rude.')).toBe(false);
  });
  it('counts words', () => {
    const text = 'Solar panels feed the battery. The battery powers the pump. The pump fills the tank, and the tank waters the garden. When the battery is low, the pump stops.';
    expect(mostFrequent(`List the three most frequent content words with counts: '${text}'`, text)?.counts).toEqual({ battery: 3, pump: 3, tank: 2 });
    expect(mostFrequent('Give me keywords', text)).toBeNull();
  });
  it('calculates samples', () => {
    const a = sampled('Memory use of web-1 in GB over ten samples: 12, 13, 14, 13, 12, 15, 30, 14, 13, 14. The limit is 32 GB. Give mean, 95th percentile and peak, and say if it can be downsized to 16 GB.');
    expect([a?.mean, a?.p95, a?.p95_interpolated, a?.peak, a?.limit, a?.fits]).toEqual([15, 30, 23.25, 30, 32, false]);
    expect(sampled('Mean of 1, 2, 3, 4, 5, 6?')).toBeNull();
  });
  it('works out a last day', () => {
    expect(lastDay('The landlord must return the deposit within 30 days after the keys are handed back. If the tenant hands back the keys on 10 March 2027, what is the last day for the deposit?')).toContain('9 April 2027');
    expect(lastDay('Return it within 30 days after delivery and pay within 10 days after the bill. If it came on 10 March 2027, what is the last day?')).toBeNull();
  });
  it('leaves the cases that it cannot read to the others', () => {
    expect(lastDay('Payment is due within 30 days after delivery. If we ordered on 10 March 2027 and delivery is two days later, what is the last day to pay?')).toBeNull();
    expect(lastDay('Payment is due within 30 days after delivery. If we ordered on 10 March 2027, what is the last day to pay?')).toBeNull();
    expect(sampled('Our server has 16 GB of RAM. Peak memory usage in MB: 500, 600, 700, 800, 900. Can we downsize to 4 GB?')).toBeNull();
    expect(severalTickets('I bought three tickets at $100 each with a $20 cancellation fee per ticket. If I cancel only one ticket, how much do I get back?')).toBeNull();
    expect(sampled('Peak memory usage in MB: 100, 200, 300, 400, 500, 1,200. Can we downsize to 500 MB?')).toBeNull();
    expect(lastDay('Pay within 30 days of invoice receipt. Count the receipt date as day one. If invoice receipt was on 10 March 2027, what is the last day to pay?')).toBeNull();
    expect(severalTickets('I bought three tickets at $100 each. The $20 cancellation fee per ticket is waived. If I cancel all tickets, how much is my refund?')).toBeNull();
    expect(smallParcel('Can I send a box weighing 2 kg 500 g measuring 32 x 24 x 10 cm as a Royal Mail small parcel?')).toBeNull();
    expect(sampled('Memory use in GB peaked at 28 yesterday. Today it was 5, 6, 7, 6, 5. What was the peak across both days and can I downsize to 16 GB?')).toBeNull();
    expect(lastDay('Payment is due within 30 days after receipt of the invoice. The invoice was issued on 1 March 2027. What is the payment deadline?')).toBeNull();
    expect(severalTickets('I bought 4 tickets at $100 each across 2 bookings. There is a $20 cancellation fee per booking. If I cancel everything, how much do I get back?')).toBeNull();
    expect(noIncome('My gross monthly income is $5,000 and my rental income is zero. My monthly debt payments are $1,000. What is my DTI?')).toBeNull();
    expect(noIncome('I earn $5000 per month and my spouse has no income. Our monthly debt is $1000. What is our household DTI?')).toBeNull();
    expect(smallParcel('Can I send a 1 kg box measuring 50 cm x 30 cm x 100 mm as a Royal Mail small parcel?')).toBeNull();
  });
  it('reads dates and the wanted form', () => {
    expect(isoOf('3rd of February 2027')).toBe('2027-02-03');
    expect(isoOf('31 February 2027')).toBeNull();
    expect(datesIn('On 5 May 2026 and June 7, 2026.')).toEqual(['5 May 2026', 'June 7, 2026']);
    expect(shape('Summarize in at most 15 words')).toEqual({ words: 15, bullets: null });
    expect(shape('Exactly three bullet points, under 40 words')).toEqual({ words: 39, bullets: 3 });
  });
  it('takes the fifth day and the 5th as one number', () => expect([...signed('the fifth day')]).toEqual([...signed('by the 5th')]));
});

describe('words of a question that stand for a figure', () => {
  it('reads days and midnight', () => {
    expect(inDigits('a seven-day festival')).toBe('a 7-day festival');
    expect(midnight('until midnight in Paris tonight')).toBe('until 00:00 Paris time the following day');
    expect(APPROVED.exec('approved for SMB on TCP 445 and nothing else')?.[1]).toBe('TCP 445');
  });
  it('takes a fee for the booking once', () => {
    expect(severalTickets("I cancel. I bought three unused tickets at CHF 45 each. Refund all unused tickets less a single CHF 18 fee per booking.")?.amount_back).toBe(117);
    expect(severalTickets('I cancel two tickets at $50 each with a $10 fee per ticket.')?.amount_back).toBe(80);
    expect(severalTickets('I cancel two tickets at $50 each with a $10 fee per ticket and $5 tax.')).toBeNull();
  });
  it('knows the small parcel', () => {
    expect(smallParcel('Royal Mail small parcel, 900 grams, 32 x 24 x 10 cm')?.serviceable).toBe(true);
    expect(smallParcel('Royal Mail small parcel, 2.4 kg, 32 x 24 x 10 cm')?.serviceable).toBe(false);
    expect(smallParcel('Royal Mail small parcel, 1 kg')?.serviceable).toBeNull();
  });
  it('divides by no zero income', () => { expect(noIncome('What is my DTI with $500 of debts and an income of zero?')?.status).toBe('not_defined'); expect(noIncome('What is my debt-to-income ratio if I pay $500 a month in debts and my income is zero?')?.status).toBe('not_defined'); expect(noIncome('What is my DTI with $500 of debts and an income of $5,000?')).toBeNull(); });
  it('finds the passage of a request', () => {
    expect(passage("Does this forum comment break a rule? 'You people are all idiots and should leave now.' Name the words.")).toBe('You people are all idiots and should leave now.');
    expect(passage('The shop was nice and the staff was kind.')).toBeNull();
  });
});
