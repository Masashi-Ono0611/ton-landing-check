import { expect, it } from 'vitest';
import { companyIn } from '../src/asked.ts';
import { against, twoPlaces } from '../src/index.ts';
import { pair, sides } from '../src/pairs.ts';
import { allowance, dmarcSaid, ibanSaid, rateSaid, ratio, scoreOver } from '../src/premise.ts';
import { numbersIn } from '../src/uptime.ts';

const a = { status: 'ok', answer: 'x' };
it('adds up the outages of two days', () => {
  const f = (x: number, y: number) => numbersIn(`We promise 99.9% in a 30-day month and were down ${x} minutes on Monday and ${y} minutes on Tuesday. Did we keep the promise?`, '');
  expect(f(20, 15)).toMatchObject({ downtime_minutes: 35, compliant: true });
  expect(f(25, 20)).toMatchObject({ downtime_minutes: 45, compliant: false });
  expect(numbersIn('We promise 99.9% in a 30-day month and were down 20 minutes on Monday, 15 minutes on Tuesday and 1 hour on Friday.', '')).toMatchObject({ downtime_minutes: 95 });
});
it('does not cut a name at its "and" or "or"', () => {
  expect(companyIn('What is the LEI of Marks and Spencer Group plc?').name).toBe('Marks and Spencer Group plc');
  expect(companyIn('What is the LEI of BMW AG and where is it based?').name).toBe('BMW AG');
  expect(twoPlaces('What is the temperature in Truth or Consequences, New Mexico right now?')).toBeNull();
  expect(twoPlaces('Is Oslo colder than Helsinki right now?')).toEqual(['Oslo', 'Helsinki']);
  expect(pair('/registry', 'What is the LEI of Marks and Spencer Group plc?')).toBeNull();
  expect(pair('/registry', 'LEI for BMW AG; also for Volkswagen AG.')?.map((h) => h.value)).toEqual(['BMW AG', 'Volkswagen AG']);
  expect(sides('Team X has a 99.95% target and was down 30 minutes. Team Y has a 99% target and was down 6 hours. Who failed?')?.names).toEqual(['Team X', 'Team Y']);
});
it('counts one coin in another, and does so only when asked', () => {
  const r = (s: string) => { const x = ratio(s); return x && [x.amount, x.from.name, x.to.name]; };
  expect(r('How much bitcoin is one ether worth right now?')).toEqual([1, 'ETH', 'BTC']);
  expect(r('What is the price of 2 BTC in ETH?')).toEqual([2, 'BTC', 'ETH']);
  expect(r('How many ETH do I get for 2 BTC?')).toEqual([2, 'BTC', 'ETH']);
  for (const s of ['What are bitcoin and ether worth?', 'What is the price of BTC?', 'Which is higher, BTC or ETH?', 'What was BTC in ETH last year?', 'How much ETH is $100 worth of BTC?']) expect(r(s)).toBeNull();
});
it('begins with the false statement of the question', () => {
  expect(allowance('Our SLA of 99.9% allows two hours of downtime in a 30-day month, right?')?.answer).toMatch(/^No: 99.9% allows 43.2 minutes/);
  expect(allowance('Does 99.9% allow 43 minutes of downtime in a 30-day month?')?.answer).toMatch(/^Yes/);
  expect(allowance('99.5% allows 3.6 hours of downtime in 30 days, right?')?.answer).toMatch(/^Yes/);
  expect(allowance('99.9% allows 43 minutes and we were down for an hour. Did we keep it?')).toBeNull();
  expect(against('Bitcoin is above 100,000 dollars right now, isn\'t it?', a, 49000).answer).toMatch(/^No: 49,000 is below/);
  expect(dmarcSaid('Why does a.com publish a DMARC policy of none?', { ...a, domain: 'a.com', dmarc_policy: 'reject' }).answer).toMatch(/^No: the DMARC policy of a.com is "reject"/);
  expect(dmarcSaid('Does a.com publish a DMARC policy of reject?', { ...a, domain: 'a.com', dmarc_policy: 'reject' }).answer).toBe('x');
  const iban = { ...a, type: 'IBAN', issuing_country: 'GB' };
  expect(ibanSaid('This IBAN is a German account, right?', iban).answer).toMatch(/^No: .*United Kingdom, and not for Germany/);
  expect(ibanSaid('This IBAN is a British account, right?', iban).answer).toMatch(/^Yes/);
  expect(ibanSaid('Is this IBAN valid?', iban).answer).toBe('x');
  const fx = { ...a, rate: 1.05, from_currency: 'EUR', to_currency: 'USD' };
  expect(rateSaid('Since one euro is worth about two US dollars, how many dollars are 100 euros?', fx).answer).toMatch(/^The rate in the question is wrong: 1 EUR is 1.05 USD/);
  expect(rateSaid('If one euro is 1.06 dollars, how many dollars are 100 euros?', fx).answer).toBe('x');
  expect(scoreOver('Is 900 a good FICO Score 8?', a).answer).toMatch(/^No: 900 is not a possible/);
  expect(scoreOver('Is 720 a good FICO score?', a).answer).toBe('x');
  expect(allowance('Does a 99.9% SLA allow 44 minutes of downtime in a 30-day month?')?.answer).toMatch(/^No/);
  expect(against('Is Bitcoin not above $100,000?', a, 110000).answer).toBe('x');
  expect(ibanSaid('Can I transfer money from this IBAN to a German bank account?', iban).answer).toBe('x');
  expect(rateSaid('If one euro is worth two US dollars, how many dollars would 100 euros buy?', { ...fx, amount: 100 }).answer).toMatch(/^By the rate in the question .* 100 EUR is 200 USD/);
});
