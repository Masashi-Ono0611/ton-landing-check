import { expect, it } from 'vitest';
import { personIn, sayer, speechIn } from '../src/attribution.ts';
import { said } from '../src/facility.ts';
import { FINALS } from '../src/game.ts';
import { spot } from '../src/packages.ts';
import { landfall, stormAsked } from '../src/storm.ts';
import { numbersIn } from '../src/uptime.ts';

it('reads a version that stands before the name', () => {
  expect(spot('Does version 1.26.5 of urllib3 on PyPI have known vulnerabilities?')).toBe('pypi:urllib3@1.26.5');
  expect(spot('Is version 4.17.20 of the npm package lodash safe?')).toBe('npm:lodash@4.17.20');
});
it('reads a time that is written in words', () => {
  const down = (s: string) => numbersIn(`A service with a 99.99% target for the year 2025 was down for ${s} in total. Did it meet the target?`, '')?.downtime_minutes;
  expect([down('one hour'), down('half an hour'), down('twenty-five minutes'), down('an hour and a half'), down('two and a half hours')]).toEqual([60, 30, 25, 90, 150]);
  expect(down('a hundred and five minutes')).not.toBe(5);
});
it('reads which part of the energy went to the IT equipment', () => {
  expect(said('A data centre used 5.2 GWh last year in total, of which 4.0 GWh went to the IT equipment. What is its PUE?')).toMatchObject({ total: 5_200_000, it: 4_000_000 });
});
it('knows the finals of the national teams', () => {
  const cup = (s: string) => FINALS.find(([r]) => r.test(s))?.[1];
  expect(cup('What was the result of the final of the 2016 European football championship?')).toBe('UEFA Euro');
  expect(cup('Who won the Euro 2020 final?')).toBe('UEFA Euro');
  expect(cup("Who won the women's Euro 2022 final?")).toBeUndefined();
  expect(cup('Who won the 2023 rugby European Championship final?')).toBeUndefined();
  expect(cup('Who won the 2024 European Championship darts final?')).toBeUndefined();
  expect(cup('Who won the 2024 European Championship final?')).toBeUndefined();
  expect(cup('Who won the Copa America final in 2021?')).toBe('Copa América');
});
it('tells the speaker from the writer', () => {
  expect(speechIn("The Apology is Plato's version of the speech given by Socrates as he defended himself in 399 BC.")).toEqual({ speaker: 'Socrates', writer: 'Plato' });
  expect(personIn('John Fitzgerald Kennedy (29 May 1917 – 22 November 1963), often called JFK, Jack, or the shortening John F. Kennedy, was the 35th President of the United States.')).toBe(true);
  expect(personIn('Stanley Kubrick (26 July 1928 – 7 March 1999) was an American film director.')).toBe(true);
  expect(personIn('World War II (1 September 1939 – 2 September 1945) was a global war.')).toBe(false);
  expect(personIn('Hamlet (1996) is a film by Kenneth Branagh.')).toBe(false);
  expect(sayer({ page: 'Question', note: 'William Shakespeare in: David L. Stice The Nousenoumena Questions' })).toBe('William Shakespeare');
  expect(sayer({ page: 'Temptation', note: "Oscar Wilde , Lady Windermere's Fan (1892), Act I" })).toBe('Oscar Wilde');
  expect(speechIn('Hamlet is a play by William Shakespeare.')).toBeNull();
});
it('settles a landfall by the sentence of the page, and gives no NO', () => {
  const page = 'Hurricane Katrina was a cyclone in late August 2005. It struck southeast Florida as a hurricane on August 25. It then weakened by its landfalls on August 29 near Buras-Triumph, Louisiana, and near the Mississippi border.';
  const ask = (s: string) => landfall(page, stormAsked(s)!)?.yes;
  expect(ask('Did Hurricane Katrina make landfall in Louisiana on 29 August 2005?')).toBe(true);
  expect(ask('Did Hurricane Katrina make landfall in Louisiana on August 25, 2005?')).toBe(false);
  expect(ask('Did Hurricane Katrina make landfall in Texas on 29 August 2005?')).toBeUndefined();
  expect(ask('Did Hurricane Katrina make landfall in Louisiana on 29 August 2015?')).toBeUndefined();
  const ian = (s: string) => landfall(s, stormAsked('Did Hurricane Ian make landfall in Cuba on September 28, 2022?')!);
  expect(ian('Hurricane Ian was a cyclone in 2022. After crossing Cuba, Ian made landfall in Florida on September 28.')).toBeNull();
  expect(ian('Hurricane Ian was a cyclone in 2022. Ian made landfall in Florida on September 28 after crossing Cuba.')).toBeNull();
  expect(stormAsked('Did Hurricane Katrina not make landfall in Louisiana on 29 August 2005?')).toBeNull();
});
