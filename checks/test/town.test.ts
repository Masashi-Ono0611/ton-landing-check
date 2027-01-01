import { expect, it } from 'vitest';
import { townAndLand } from '../src/place.ts';
import { CRISIS, figuresIn, forceOut, twoPlaces } from '../src/index.ts';

it('reads the town that stands with its country', () => {
  expect(townAndLand('I am preparing to walk around the Suomenlinna sea fortress in Helsinki, Finland. What is the outdoor air temperature there now?')).toBe('Helsinki, Finland');
  expect(townAndLand('How warm is it in central Cape Town, South Africa, at the moment?')).toBe('Cape Town, South Africa');
  for (const x of ['Is it warmer in Paris, France or in Rome, Italy?', 'How warm is it in Paris?', 'Is it warmer in Oslo, Norway than in Rome?', 'I flew from Madrid and am now in Oslo, Norway. How warm is it here?', 'How hot is Paris now? I’m in Rome, Italy, flying to Paris.']) expect(townAndLand(x), x).toBeNull();
});
it('takes the unemployed part of the labour force as the rate', () => {
  const q = "What percentage of the country's total labour force was unemployed in 2013?"; expect(figuresIn(forceOut(q))).toEqual(['unemployment rate']); expect(forceOut(q)).not.toContain('percentage of');
  expect(forceOut('What percentage of the labor force was unemployed for at least 27 weeks in the United States in 2020?')).toContain('percentage of');
  expect(forceOut('What percentage of young people were unemployed?')).toContain('percentage of');
});
it('takes the name of a crisis as a time', () => { expect('Portugal during the eurozone debt crisis'.replace(CRISIS, '')).not.toMatch(/eurozone/); expect('unemployment in the eurozone in 2013'.replace(CRISIS, '')).toMatch(/eurozone/); });
it('compares two towns', () => {
  expect(twoPlaces('How warm is it now in Oslo, Norway, compared with Rome, Italy?')).toEqual(['Oslo, Norway', 'Rome, Italy']); expect(twoPlaces('How warm is it in Oslo right now compared to Rome?')).toEqual(['Oslo', 'Rome']);
  for (const x of ['How warm is it in Oslo compared with yesterday?', 'What is the temperature in Paris compared to New York City last night?']) expect(twoPlaces(x), x).toBeNull();
});
