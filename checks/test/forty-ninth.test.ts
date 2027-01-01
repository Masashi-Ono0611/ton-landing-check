import { expect, test } from 'vitest';
import { ledger } from '../src/books.ts';
import { bureaus, noDebts, owedOnCards } from '../src/changes.ts';
import { contract } from '../src/contract.ts';

test('a tolerance behind a figure counts', async () => {
  const go = (l: string, i = 'INV-9 total 1,000.00') => ledger({ invoice: i, ledger: l, tolerance: '' });
  expect(await go('INV-9 total 995.00, tolerance 1%')).toMatchObject({ reconciled: true });
  expect(await go('INV-9 total 980.00, tolerance 1%')).toMatchObject({ reconciled: false });
  expect(await go('INV-9 total 995.00, no tolerance 1%')).toMatchObject({ reconciled: false });
  expect(await go('INV-9 total 995.00, old tolerance 1%, current tolerance 0%')).toMatchObject({ reconciled: false });
  expect(await go('INV-9 total 995.00')).toMatchObject({ reconciled: false });
});
test('two cards together against a limit', () => {
  const q = 'With 108 owed on a 800 dollar card and 2210 on a 10000 dollar card, is it over 20%, and by how many points?';
  expect(owedOnCards(q)).toMatchObject({ utilization_pct: 21.46, points: 1.46 }); expect(owedOnCards(q)!.answer).toMatch(/^Yes, it is 1\.46 percentage points over 20%/);
  expect(owedOnCards(q.replace('20%', '30%'))!.answer).toMatch(/^No, it is 8\.54 percentage points under 30%/);
  expect(owedOnCards('With $200 owed on a $1,000 card and $300 on a $1,500 card, is it over 20%?')!.answer).toMatch(/^No, it is exactly 20%/);
  for (const x of ['With $900 owed on a $1000 card and $100 on a $9000 card, is either card over 30% utilization?', 'I have $200 on a $1,000 card and $500 on a $2,000 card in available credit. What is my utilization?', q.replace('is it', 'if I pay 100 first, is it'), 'I have 108 owed on a 800 dollar card. Is it over 20%?', q.replace('and by', 'with an income of 4000, and by')]) expect(owedOnCards(x), x).toBeNull();
});
test('the three agencies, and a ratio without figures', () => {
  expect(bureaus('Which three nationwide consumer credit reporting agencies operate AnnualCreditReport.com under US federal law?')!.answer).toContain('Equifax, Experian and TransUnion');
  for (const x of ['What are the three major business credit bureaus in the US?', 'Which three credit bureaus operate in the UK?', 'Which of the three major credit bureaus did not report my loan?', 'Which three national credit bureaus score dispute letters best?']) expect(bureaus(x), x).toBeNull();
  expect(noDebts('What is the debt-to-income ratio, and is it under 43%?')).toMatchObject({ status: 'figures_missing' });
  for (const x of ['What is the debt-to-income ratio for $2,000 of debt and $5,000 of income?', 'What is the DTI limit of Fannie Mae?']) expect(noDebts(x), x).toBeNull();
});
test('a loop that pays a list is found under any name', async () => {
  const of = (b: string) => contract({ contract: `function distribute() external { for (uint i=0;i<depositors.length;i++){ ${b} } }`, chain: '' });
  expect(await of('pay(depositors[i]);')).toMatchObject({ verdict: 'needs changes' }); expect(await of('sendNotification(depositors[i]);')).not.toMatchObject({ verdict: 'needs changes' }); expect(await of('count[depositors[i]] += 1;')).not.toMatchObject({ verdict: 'needs changes' });
});
