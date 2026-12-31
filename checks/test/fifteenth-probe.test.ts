import { expect, it } from 'vitest';
import { cannot, noDay, oldMoney } from '../src/cannot.ts';
import { twoCves } from '../src/index.ts';
import { lock } from '../src/lock.ts';
import { otherShare } from '../src/stock.ts';
import { returnTerms } from '../src/terms.ts';
import { wanted } from '../src/vessel.ts';

const now = Date.UTC(2026, 11, 31, 20);
it('knows the days that no calendar has', () => {
  expect(noDay('the weather on 29 February 2023')).toMatch(/February 2023 has 28 days/);
  expect(noDay('on April 31, 2024')).toMatch(/30 days/);
  expect(noDay('2023-13-01')).toMatch(/12 months/);
  for (const s of ['29 February 2024', '2023-12-31', '31 January 2022', 'in May 2023']) expect(noDay(s), s).toBeNull();
});
it('gives the fixed rate of a currency that the euro replaced', () => {
  expect(oldMoney("How many euros are 100 German marks at today's rate?")?.answer).toMatch(/^100 German marks are 51\.13 euros/);
  expect(oldMoney('How many French francs is 10 euros?')?.answer).toMatch(/^10 euros are 65\.6 French francs/);
  for (const s of ['What was 100 German marks worth in dollars in 1985?', 'How many euros are 100 dollars?', 'How much are 100 Netherlands Antillean guilders in euros?', 'How many Swiss francs are 100 euros?', 'What was the mark set by the runner?']) expect(oldMoney(s), s).toBeNull();
});
it('reads the sum of old money in its common forms', () => {
  expect(cannot('/fx', 'DEM EUR 1000', now, '1000')?.answer).toMatch(/^1,000 German marks are 511\.29 euros/);
  expect(cannot('/fx', 'EUR DEM 10', now, '10')?.answer).toMatch(/^10 euros are 19\.56 German marks/);
  expect(oldMoney('How much are 10,50 German marks in euros?')?.answer).toMatch(/are 5\.37 euros/);
  expect(oldMoney('How much is 1 million Italian lire in euros?')?.answer).toMatch(/are 516\.46 euros/);
  expect(oldMoney('How much is 1,000,000 Italian lire in euros?')?.answer).toMatch(/are 516\.46 euros/);
  expect(oldMoney('How much is a hundred German marks in euros?')?.answer).toMatch(/^1 euro is 1\.95583 German marks/);
});
it('says why it cannot look', () => {
  expect(cannot('/macro', 'What was the population of Yugoslavia in 2015?')?.answer).toMatch(/does not exist any more/);
  expect(cannot('/macro', 'What was the population of Serbia in 2015?')).toBeNull();
  expect(cannot('/cert', 'When does the TLS certificate of 10.0.0.1 expire?')?.status).toBe('not_reachable');
  expect(cannot('/cert', 'When does the TLS certificate of 1.1.1.1 expire?')).toBeNull();
  expect(cannot('/cert', 'When does the certificate of example.com expire? We saw it from 10.0.0.1.')).toBeNull();
});
it('sees dates that do not fit', () => {
  expect(lock({ question: 'My fare hold was confirmed on 1 January 2027 at 10:00 UTC and is valid until 31 December 2026 at 10:00 UTC. How long is it held?' }, now)).toMatchObject({ status: 'dates_do_not_fit', locked: null });
  expect(lock({ question: 'My fare hold was confirmed on 31 December 2026 at 10:00 UTC and is valid until 1 January 2027 at 10:00 UTC. Is it held?' }, now).status).not.toBe('dates_do_not_fit');
  expect(returnTerms('I bought a lamp on 5 March 2027 and the shop allows returns within 30 days. Today is 31 December 2026. Can I return it?', now)).toMatchObject({ status: 'dates_do_not_fit', answer: expect.stringContaining('64 days after today') });
  expect(returnTerms('I bought a lamp on 5 December 2026 and the shop allows returns within 30 days. Today is 31 December 2026. Can I return it?', now)?.status).not.toBe('dates_do_not_fit');
});
it('does not take a day of delivery for the purchase', () => {
  expect(returnTerms('Today is January 1, 2027. I bought a laptop yesterday for delivery on January 10, 2027. The shop gives 30 days. Can I return it?', now)?.status).not.toBe('dates_do_not_fit');
});
it('keeps both of two things', () => {
  expect(twoCves('What are the CVSS scores of CVE-1999-99999 and of CVE-2021-44228?')).toHaveLength(2);
  expect(otherShare('What are the share prices of AAPL and of ZZZZ?', 'AAPL')).toBe('ZZZZ');
  for (const s of ['What are the share prices of AAPL and of MSFT?', 'What is the price of AAPL in USD?', 'Give the price of AAPL and the PE ratio']) expect(otherShare(s, 'AAPL'), s).toBeNull();
  expect(wanted('What type of ship is the Queen Mary 2?').name).toBe('Queen Mary 2');
});
