import { expect, it } from 'vitest';
import { settle } from '../src/asks.ts';
import { unreadMoney } from '../src/money-names.ts';

it('does not take the currency of another country', () => {
  expect(settle('/quote', 'A broker in Taipei will give me 34,000 Taiwan dollars for €1,000. How does that compare?')!.answer).toMatch(/Taiwan dollar \(TWD\)[\s\S]*34 TWD for 1 EUR \(34,000 \/ 1,000\)/);
  for (const [t, c] of [['290,000 Pakistani rupees for 1,000 euros', 'PKR'], ['50,000 Egyptian pounds for €1,000', 'EGP'], ['Convert 500 Jamaican dollars to euros', 'JMD'], ['What is 900 TWD in USD?', 'TWD'], ['Convert 5,000 South Sudanese pounds to USD', 'SSP'], ['How much is 100,000 Central African CFA francs in euros?', 'XAF']] as const) expect(unreadMoney(t, () => false), t).toMatchObject({ currency: c, rate: null });
  for (const t of ['Is 22,000 Taiwan dollars for C$1,000 a good deal?', 'I want to exchange 34,000 Taiwan dollars and the bank charges a €10 fee. Is that reasonable?']) expect(unreadMoney(t, () => false)!.answer, t).not.toMatch(/The offer itself/);
  for (const t of ['8,200 Hong Kong dollars for €1,000', '500 US dollars in euros', '90,000 Indian rupees for €1,000', '1,000 British pounds in yen', 'I am mad about 500 euros', 'A cup costs 5 dollars', 'The cop fined me 50 euros']) expect(unreadMoney(t, () => false), t).toBeNull();
  expect(unreadMoney('19,000 Colombian pesos for €5', (c) => c === 'COP')).toBeNull();
});
