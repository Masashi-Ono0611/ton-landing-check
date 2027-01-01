import { expect, test } from 'vitest';
import { companyIn, firmIn } from '../src/asked.ts';
import { perUnits } from '../src/changes.ts';
import { pay } from '../src/credit.ts';
import { unheld } from '../src/policies.ts';
import { rates } from '../src/rates.ts';
import { savedQuote } from '../src/stated-facts.ts';

const read = async () => ({ DFR: { pct: 2.75, date: '2027-01-01' }, IUDBEDR: { pct: 4, date: '2026-12-30' } }) as never, now = Date.parse('2027-01-02T00:00:00Z');
test('a central bank that we do not read', async () => { for (const q of ["My business in Budapest also operates in the eurozone. For our funding comparison on 1 January 2027, what overnight deposit rate does Magyar Nemzeti Bank apply, and when did that particular rate take effect?", 'What monetary policy rate did Banco Central del Uruguay have in force?', 'What Base Rate did the Hong Kong Monetary Authority have in force?', "What was the People's Bank of China's reverse repo rate?"]) { const a = await rates({ rate: q, question: q }, read, now); expect(a.status, q).toBe('not_covered'); expect(a.rate_pct, q).toBeNull(); } });
test('pay for a part of the year', () => { expect(pay("My US employer pays me $4,200 gross monthly for nine months of the year and nothing during the other three months. With monthly debt payments of $945 throughout the year, what is my debt-to-income ratio using average monthly earnings?", 'gross')).toBeNull(); expect(pay('I earn $5,000 gross monthly.', 'gross')).toBe(5000); });
test('American Express Company', () => { expect(firmIn("Our commercial property database needs a corporate entry for American Express Company, the financial services group headquartered in New York City. Which registered name, headquarters, LEI, employee count and annual revenue can Wikidata and the global LEI register establish?")).toBe('American Express Company'); });
test('how to label a price', () => { expect(savedQuote("Our semiconductor research desk is preparing a holiday valuation for shares of Advanced Micro Devices competitor NVIDIA's networking supplier Broadcom competitor Marvell Technology (MRVL). A Chainlink reference was published at 20:45 UTC on 31 December 2026. How should it be labelled at 16:15 UTC on 1 January 2027?")).toMatchObject({ age_hours: 19.5 }); });
test('Priority Worldwide is not Priority', () => { const m = [{ carrier: 'Canada Post', service: 'Priority' }]; expect(unheld('using Canada Post Priority Worldwide.', m)).toMatchObject({ service: 'Priority Worldwide' }); expect(unheld('using Canada Post Priority.', m)).toBeNull(); });
test('the other way round', async () => {
  const a = await rates({ rate: 'US federal funds rate', question: 'What is the current US federal funds rate? I saw it mentioned in a Bank of Japan report.' }, (async () => ({ EFFR: { pct: 3.9, date: '2026-12-30' } })) as never, now); expect(a.rate_pct).toBe(3.9);
  expect(pay('I earn $6,000 gross monthly. I pay $400 monthly for 36 months on my car loan. What is my DTI?', 'gross')).toBe(6000);
  expect(companyIn('Which GLEIF entry matches Siemens AG headquartered in Germany, and what legal identifier does it contain?')).toMatchObject({ name: 'Siemens AG', where: 'Germany' });
  expect(perUnits('USD 5 per shoe plus USD 30 per box. We shipped fourteen pairs of shoes across three boxes and were invoiced USD 230. Is that right?')).toBeNull();
});
