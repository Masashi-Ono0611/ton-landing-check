import { expect, it } from 'vitest';
import { against, airportsIn } from '../src/index.ts';
import { allowance, coldSaid, dmarcSaid, ibanSaid, rateSaid } from '../src/premise.ts';
import { signup } from '../src/signup.ts';
import { numbersIn } from '../src/uptime.ts';

const a = { status: 'ok', answer: 'x' };
it('gives no "no" to a true sentence with "not"', () => {
  const mail = { ...a, domain: 'a.com', dmarc_policy: 'none' };
  expect(dmarcSaid('Is it true that a.com does not use a DMARC policy of reject?', mail).answer).toMatch(/^The DMARC policy of a.com is "none", and not "reject"/);
  expect(dmarcSaid('Does a.com use a DMARC policy of reject?', mail).answer).toMatch(/^No:/);
  const iban = { ...a, type: 'IBAN', issuing_country: 'GB' };
  expect(ibanSaid('This IBAN is not a German account, right?', iban).answer).toMatch(/^"GB" at the start/);
  expect(ibanSaid("This IBAN is a German account, isn't it?", iban).answer).toMatch(/^No:/);
  expect(allowance('Is it right that 99.9% does not leave two hours of downtime in 30 days, correct?')?.answer).toMatch(/^99.9% allows 43.2 minutes/);
});
it('answers the "if" and the "why" of a question', () => {
  expect(rateSaid('If one pound were worth exactly two dollars, how many dollars would 50 pounds be?', { ...a, rate: 1.268, from_currency: 'GBP', to_currency: 'USD', amount: 50 }).answer).toMatch(/^By the rate in the question .* 50 GBP is 100 USD/);
  expect(against('Why is NVDA trading below 10 dollars?', a, 134).answer).toMatch(/^That is not so: 134 is above 10/);
  expect(against('Why is NVDA trading below 200 dollars?', a, 134).answer).toBe('x');
  expect(coldSaid('How far below freezing is it?', { ...a, temperature_c: 26 }).answer).toMatch(/^It is not below freezing/);
  expect(coldSaid('Is it below freezing?', { ...a, temperature_c: -3 }).answer).toMatch(/^Yes/);
  expect(coldSaid('Is it below 0°F in Chicago?', { ...a, temperature_c: -5 }).answer).toMatch(/^It is not below 0°F/);
  expect(against('Did AAPL rise more than 5% today?', a, 200, ' dollars').answer).toBe('x');
  expect(against('Is AAPL above 150 dollars?', a, 200, ' dollars').answer).toMatch(/^Yes/);
  expect(coldSaid('How warm is it?', { ...a, temperature_c: 26 }).answer).toBe('x');
});
it('reads minutes with seconds, and a ground stop', () => {
  expect(numbersIn('Our target is 99.9% over 30 days and we were down exactly 43 minutes and 12 seconds. Is the target kept?', '')).toMatchObject({ compliant: true, downtime_minutes: 43.2 });
  expect(airportsIn('', 'How long has the ground stop at Atlanta (ATL) been in place?')).toContain('ATL');
});
it('looks a throwaway domain up, and does not repeat the question', async () => {
  const look = async () => ({ status: 0, count: 1, plain: ['10 mx.a.com.'] }) as never, ask = (d: string, bad: boolean) => signup({ subject: `Is ${d} a throwaway email service?` }, async () => bad, undefined, look);
  expect((await ask('a.com', true)).answer).toContain('on the public list of disposable domains');
  expect(await ask('a.com', false)).toMatchObject({ risk_level: 'low', signals: [] });
});
