import { expect, it } from 'vitest';
import { arrived } from '../src/arrived.ts';
import { deathAsked, life } from '../src/died.ts';
import { FINALS } from '../src/game.ts';
import { vendor } from '../src/registry.ts';

it('counts the days of a parcel that has arrived', () => {
  expect(arrived('The promised delivery date of my order was 20 December 2026 and it was delivered on 23 December 2026. How many days late was it?')).toMatchObject({ status: 'arrived_late', days_late: 3, answer: expect.stringMatching(/^It came 3 days late: .* it is 3;/) });
  expect(arrived('It was delivered on December 18, 2026. The due date was December 21, 2026. Was it late?')).toMatchObject({ status: 'arrived_early', days_late: -3 });
  expect(arrived('Due 2026-12-20, it arrived 2026-12-20. Was it on time?')).toMatchObject({ days_late: 0 });
  for (const q of ['It was promised for 20 December 2026 and has not arrived by 23 December 2026. How late will it be?', 'Container from Shanghai, due 20 January 2027. Will it be late?', 'Ordered on 1 December 2026, delivered on 5 December 2026. Was it late?', 'My parcel was due on 2026-12-20 and arrived at the sorting center on 2026-12-23. Is it late?', 'My parcel was promised for 2026-12-20 and was delivered on 2026-12-23 according to tracking, but I never received it. How late was it?', 'Due 30 February 2026, it arrived 3 March 2026. How late was it?']) expect(arrived(q)).toBeNull();
});
it('reads the days of a life, and a question about a death', () => {
  expect(life('Elizabeth II (Elizabeth Alexandra Mary Windsor; 21 April 1926 – 8 September 2022) was Queen of the United Kingdom from 1952.')).toEqual({ born: '1926-04-21', died: '2022-09-08' });
  expect(life('Kobe Bean Bryant ( KOH-bee; August 23, 1978 – January 26, 2020) was an American basketball player.')).toEqual({ born: '1978-08-23', died: '2020-01-26' });
  for (const s of ['Charles III (Charles Philip Arthur George; born 14 November 1948) is King.', 'Elizabeth II reigned (6 February 1952 – 8 September 2022', '']) expect(life(s)).toBeNull();
  expect(deathAsked('Did Queen Elizabeth II die on 8 September 2022?')).toEqual({ name: 'Queen Elizabeth II', day: '2022-09-08' });
  expect(deathAsked('Did Kobe Bryant die on January 26, 2020?')).toEqual({ name: 'Kobe Bryant', day: '2020-01-26' });
  for (const q of ['Did Bitcoin die on 8 September 2022?', 'Did John Lennon die in Paris?', 'Did Queen Elizabeth II die on 32 September 2022?', 'Did Queen Elizabeth II die on 31 September 2022?', 'Did Queen Elizabeth II visit Kenya on 6 February 1952?', 'Did many people die on 8 September 2022?']) expect(deathAsked(q)).toBeNull();
});
it('says what is wrong with a VAT number that is too short', async () => {
  expect(await vendor({ vendor: '', vat_number: 'FR12345' })).toMatchObject({ status: 'malformed', valid: false, answer: expect.stringMatching(/^No: FR12345 .*2 characters and 9 digits.*5 characters/) });
  expect(await vendor({ vendor: '', vat_number: 'DE12345678' })).toMatchObject({ status: 'malformed' });
});
it('takes only a football World Cup for the one of FIFA', () => {
  const cup = (q: string) => FINALS.find(([r]) => r.test(q))?.[1];
  for (const q of ['What was the score of the 2018 FIFA World Cup final, and who played?', 'Who won the 2022 World Cup final?', 'Who won the final of the World Cup in 2014?']) expect(cup(q)).toBe('FIFA World Cup');
  for (const q of ['Who won the 2022 Volleyball World Cup final?', "Who won the 2023 Women's World Cup final?", 'Who won the 2019 Rugby World Cup final?', 'Who won the 2025 Lacrosse World Cup final?']) expect(cup(q)).toBeUndefined();
});
