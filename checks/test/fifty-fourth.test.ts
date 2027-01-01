import { expect, test } from 'vitest';
import { fullVat, payToReach } from '../src/changes.ts';
import { aim, matter } from '../src/evidence.ts';
import { papers } from '../src/papers.ts';

test('the full amount carries the tax, and the retention does not', () => {
  const q = "A piano removal firm submitted invoices RM41 for £1500 and RM42 for £2500 before tax. We retain 4% of each amount, but VAT of 20% applies to the full original amounts. Our ledger shows £1740 and £2880 payable respectively. Which balances agree?";
  expect(fullVat(q)).toMatchObject({ reconciled: false }); expect(fullVat(q)!.answer).toMatch(/^Only RM41 agrees: RM42 is £20 too low/); expect(fullVat(q.replace('£2880', '£2900'))).toMatchObject({ reconciled: true });
  for (const x of [q.replace('of each amount', 'of each VAT-inclusive total'), q.replace('We retain', 'We do not retain'), q.replace('applies to the full original amounts', 'applies to the rest'), q.replace('We retain 4% of each amount, but ', '')]) expect(fullVat(x), x).toBeNull();
});
test('whole dollars round the payment up', () => {
  const q = "My US credit card reports a $1,750 balance on a $5,000 line. I want utilization strictly below 20%, and payments must be in whole dollars. What is the smallest payment that meets my goal if nothing else changes?";
  expect(payToReach(q)).toMatchObject({ minimum_payment: 751 }); expect(payToReach(q.replace('whole dollars', 'dollars and cents'))).toMatchObject({ minimum_payment: 750.01 }); expect(payToReach(q.replace('payments must be in whole dollars', 'I can pay cents or whole dollars'))).not.toMatchObject({ minimum_payment: 751 });
});
test('everyday words become the words of papers, and a count is no subject', () => {
  const q = "I am preparing a dental research bibliography on whether xylitol chewing gum reduces the incidence of acute middle ear infections in children. Which systematic reviews and randomized trials address this question? Please include verbatim abstract conclusions, publication years, citation counts and source links.";
  expect(matter(q)).toContain('otitis media'); expect(aim(q)).toEqual(['otitis', 'media']);
});
test('markup in a title does not hide the first paper', async () => {
  const item = (DOI: string, title: string, year: number, cited: number, type: string) => ({ DOI, title: [title], issued: { 'date-parts': [[year]] }, 'is-referenced-by-count': cited, type, author: [{ family: 'Nash', given: 'John F.' }], 'container-title': ['X'] });
  const items = [item('10.4337/1', 'Equilibrium Points in N-Person Games', 1996, 2, 'book-chapter'), item('10.1073/pnas.36.1.48', 'Equilibrium points in\n <i>n</i>\n -person games', 1950, 5701, 'journal-article')], old = globalThis.fetch;
  globalThis.fetch = (async (u: string | URL) => new Response(JSON.stringify(String(u).includes('crossref') ? { message: { 'total-results': 2, items } } : { data: [] }))) as typeof fetch;
  try { const r = await papers({ query: "I'm preparing a bibliography on the origins of modern game theory. Could you retrieve John Nash’s article “Equilibrium Points in N-Person Games” and identify its journal, publication year, volume, page range, DOI and any indexed retraction warning?" }); expect((r.dois as string[])[0]).toBe('10.1073/pnas.36.1.48'); } finally { globalThis.fetch = old; }
});
