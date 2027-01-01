import { expect, it } from 'vitest';
import { asks, without } from '../src/landing.ts';
import { settle } from '../src/asks.ts';
import { debtChange, extraHours, includeTimeout, perInvoice } from '../src/changes.ts';
import { refundClause } from '../src/clauses.ts';

it('adds and takes off monthly payments', () => {
  const q = 'My US monthly debt payments are $1,920 on gross income of $6,000. A proposed loan would add $420 per month, but refinancing another loan would simultaneously reduce its monthly payment by $180. What would my revised debt-to-income ratio be?';
  expect(settle('/credit', q)).toMatchObject({ dti_pct: 36, dti_before_pct: 32, monthly_debt: 2160 }); expect(debtChange(q)!.answer).toMatch(/^The new debt to income ratio is 36%, up from 32%/);
  for (const x of ['My gross monthly income is $5,000 and monthly debt payments are $1,500. A raise adds $500 per month to my income. What is my new DTI?', 'Gross monthly income is $6,000 and monthly debt payments are $1,800. Loan A adds $300 per month or loan B adds $600 per month. What is my DTI under each option?', q.replace('gross income', 'net income'), q.replace('by $180', 'by $180 after a $50 fee'), q.replace('add $420 per month', 'not add $420 per month'), q.replace('$1,920', '€1,920')]) expect(debtChange(x), x).toBeNull();
});
it('gives a temporary error for an include that times out', () => {
  const q = "A domain has exactly one SPF record, 'v=spf1 ip4:192.0.2.61 include:example.net -all'. For a connection from 192.0.2.62, the DNS request for the included policy times out. Should the receiver return SPF fail or a temporary error?";
  expect(settle('/mail', q)!.answer).toMatch(/^A temporary error \(temperror\), and not fail\. 192\.0\.2\.62 does not match ip4:192\.0\.2\.61,/);
  expect(settle('/mail', 'A domain has one SPF record, v=spf1 ip4:192.0.2.61 include:example.net -all. For a connection from 192.0.2.62 the DNS request for the include times out. Fail or temporary error?')!.answer).toMatch(/^A temporary error/);
  expect(includeTimeout(q.replace('192.0.2.62', '192.0.2.61'))).toBeNull(); expect(includeTimeout(q.replace('times out', 'returns NXDOMAIN'))).toBeNull(); expect(includeTimeout('For sender 192.0.2.10, SPF is v=spf1 include:example.net -all. The include returns fail, but the DMARC lookup times out. What is the SPF result?')).toBeNull(); expect(includeTimeout(q.replace('ip4:192.0.2.61', 'mx'))).toBeNull();
});
it('counts a callout with more hours', () => {
  const q = 'A private snow removal order charges USD 180 per callout, including two hours of work, plus USD 70 for each additional hour. One callout lasted five hours. The contractor billed USD 530 without extras or tax. What amount should accounting accept?';
  expect(settle('/order', q)).toMatchObject({ supported_amount: 390, discrepancy: 140 }); expect(extraHours(q)!.answer).toMatch(/^Accept USD 390\./);
  expect(extraHours(q.replace('five hours', 'two hours'))).toMatchObject({ supported_amount: 180 });
  for (const x of [q.replace('lasted five hours', 'lasted five hours, including one hour of unpaid lunch'), q.replace('without extras or tax', 'plus 10% tax'), q.replace('One callout', 'Three callouts'), q.replace('lasted five hours', 'lasted five hours, one of them at night')]) expect(extraHours(x), x).toBeNull();
});
it('holds each invoice against the ledger', () => {
  const q = 'A pest control company sent invoices PC71 for £350, PC72 for £525 and PC73 for £425. Our ledger shows £365, £500 and £435 respectively. With a £12 inclusive tolerance per invoice, which discrepancies prevent approval?';
  expect(settle('/ledger', q)!.answer).toMatch(/^PC71 and PC72 prevent approval\. PC71: £350 on the invoice and £365 in the ledger, £15 too high/);
  expect(perInvoice(q.replace('£12', '£25'))).toMatchObject({ reconciled: true }); expect(perInvoice('Invoices A1 for $100 and A2 for $200. Our ledger shows $110 and $190 respectively. We have a $10 tolerance per invoice, exclusive of the boundary. Can I approve?')?.reconciled ?? false).toBe(false); for (const x of [q.replace('£435', '€435'), q.replace('£500 and £435', '£500'), q.replace('Our ledger', 'A £20 credit note applies. Our ledger')]) expect(perInvoice(x), x).toBeNull();
});
it('takes off a charge for each day that counts', () => {
  const q = "I paid EUR 168 for a seven-day metro pass and activated it three days ago. The refund terms say, 'Deduct EUR 28 for each activated day, including today, then refund the remaining balance.' Exactly three days count under this rule. How much will I receive?";
  expect(refundClause(q)?.amount_back).toBe(84); expect(refundClause(q.replace('Exactly three days count under this rule. ', ''))).toBeNull();
});
it('stays fast on long text', () => { for (const f of [debtChange, extraHours, perInvoice, includeTimeout]) for (const x of ['DTI $1,000 adds $5 '.repeat(200), 'USD 5 per callout '.repeat(200), 'AB1 for £5, '.repeat(200) + 'respectively', 'v=spf1 ' + 'ip4:1.2.3.4 '.repeat(200) + 'times out']) { const t = performance.now(); f(x); expect(performance.now() - t).toBeLessThan(300); } });
it('reads a broken page in one pass', () => {
  const S = ['<script', '<style'], end = (o: string) => `</${o.slice(1)}>`;
  expect(without('a<script>x</script>b<STYLE>y</STYLE>c<scripted>d', S, end)).toBe('a b c<scripted>d'); expect(without('a<!-- x -->b<!-- y', ['<!--'], () => '-->')).toBe('a b<!-- y'); expect(without('<script>1</script><script>2', S, end)).toBe(' <script>2');
  for (const x of ['<a ', '<!-- ', '<script ', '<form ', '<input ', '<title ']) { const t = performance.now(); asks(x.repeat(Math.floor(400_000 / x.length)), new URL('https://a.org/')); expect(performance.now() - t, x).toBeLessThan(1500); }
});
