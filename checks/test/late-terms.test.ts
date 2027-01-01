import { expect, it } from 'vitest';
import { dmarcAlign, wholeHousing } from '../src/changes.ts';
import { stale } from '../src/stale.ts';
import { returnTerms } from '../src/terms.ts';

it('counts taxes and insurance as housing', () => {
  const q = 'My US mortgage worksheet lists a monthly principal and interest payment of $1,250, property taxes of $300, homeowners insurance of $100 and other monthly debt payments of $450. With gross monthly earnings of $7,000, what is my total debt-to-income ratio?';
  expect(wholeHousing(q)).toMatchObject({ dti_pct: 30, housing_pct: 23.57 }); for (const x of [q.replace('property taxes of $300', 'annual property taxes of $3,600'), q.replace('gross monthly', 'net monthly'), q.replace('a monthly principal', 'a biweekly principal'), q.replace('taxes of $300', 'taxes of $300 per annum'), q.replace('With gross', 'I also pay $90 for a phone. With gross')]) expect(wholeHousing(x), x).toBeNull();
});
it('gives store credit after the days for money', () => {
  const q = 'Copperfield Bathrooms permits returns of unused showerheads within 21 calendar days after delivery, excluding delivery day. Customers receive a full refund during the first 14 days and store credit afterward. My unused $96 showerhead arrived on 15 December 2026. What can I claim on 1 January 2027?', now = Date.parse('2027-01-01T10:00:00Z');
  expect(returnTerms(q, now)!.answer).toMatch(/^Store credit of \$96, and no money: 17 days/); expect(returnTerms(q.replace('15 December', '20 December'), now)!.answer).toContain('Refund: $96.00');
});
it('aligns the signing domain with the sender', () => {
  const q = "SPF fails and DKIM passes with d=dispatch.example.com. The visible From address is orders@example.com. With the policy 'v=DMARC1; p=quarantine; adkim=s', does the successful signature satisfy DMARC?";
  expect(dmarcAlign(q)).toMatchObject({ dmarc_result: 'fail' }); expect(dmarcAlign(q.replace('; adkim=s', ''))).toMatchObject({ dmarc_result: 'pass' }); expect(dmarcAlign(q.replace('d=dispatch.example.com', 'd=example.com'))).toMatchObject({ dmarc_result: 'pass' });
  for (const x of [q.replace('SPF fails', 'SPF passes'), q.replace('d=dispatch.example.com', 'd=other.org').replace('; adkim=s', ''), q.replace('p=quarantine', 'p=quarantine; sp=none'), "SPF fails. DKIM passes with d=mail.example.com. From domain: example.com. Policy 'v=DMARC1; p=reject; rua=mailto:reports@mail.example.com; adkim=s'. Does DMARC pass?", 'SPF fails. DKIM passes with d=vendor.com. From domain: example.com. Reply-To: help@vendor.com. Policy: v=DMARC1; p=reject; adkim=s. Does DMARC pass?']) expect(dmarcAlign(x), x).toBeNull();
});
it('knows that two dates can lie in two years', () => { expect(stale('Our cached price is from 23:50 UTC on 31 December 2026 and our clock says 00:20 UTC on 1 January 2027. Can we show it?')).toMatchObject({ age_minutes: 30 }); });
