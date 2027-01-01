import { expect, test } from 'vitest';
import { raised } from '../src/credit.ts';

const Q = "My US employer pays me $3,200 gross monthly. I receive a guaranteed raise of $400 per month starting in July. With monthly debt payments of $1,020 throughout the year, what debt-to-income ratio results from averaging the entire year’s earnings?";
test('a raise in the middle of the year, averaged', () => {
  expect(raised(Q)).toMatchObject({ debt_to_income_percent: 30, average_monthly_income: 3400 });
  expect(raised(Q.replace('July', 'January'))).toMatchObject({ average_monthly_income: 3600 });
  for (const x of [Q.replace('averaging', 'counting'), Q + ' I also get a bonus.', Q + ' My rent is $900.', Q.replace('gross', 'net'), Q.replace('per month starting', 'per week starting')]) expect(raised(x), x).toBeNull();
});
