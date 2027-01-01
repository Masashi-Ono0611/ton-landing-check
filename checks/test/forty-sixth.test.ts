import { expect, it } from 'vitest';
import { thenFreight, withBonus } from '../src/changes.ts';
import { twoLimits } from '../src/limits.ts';
import { returnTerms } from '../src/terms.ts';

it('takes the discount before the freight', () => {
  const q = 'A private order for bicycle helmets specifies 48 helmets at USD 25 each, with a 12% discount applied before a fixed USD 36 freight charge. The supplier invoiced USD 1,104 without tax. How much should we authorize?';
  expect(thenFreight(q)).toMatchObject({ expected_total: 1092, difference: 12 }); for (const x of [q.replace('applied before', 'applied after'), q.replace('freight charge', 'freight charge for each helmet'), q.replace('USD 36', 'EUR 36'), q.replace('48 helmets', 'if paid early, 48 helmets'), '48 helmets at USD 25 each, with a 12% discount applied before the promotion expired. We ordered after it expired. A fixed USD 36 freight charge. Invoiced USD 1,236. Is that correct?']) expect(thenFreight(x), x).toBeNull();
});
it('averages a bonus', () => {
  const q = 'My US employer guarantees a gross monthly salary of $5,400 and a quarterly bonus of $1,800 that my lender accepts in full. With recurring monthly debt payments of $2,100, what debt-to-income ratio results after averaging the bonus across each quarter?';
  expect(withBonus(q)).toMatchObject({ dti_pct: 35, dti_without_bonus_pct: 38.89 }); expect(withBonus(q.replace('accepts in full', 'rejects'))).toBeNull();
  for (const x of ["My lender accepts my gross monthly salary of $5,400 but doesn't count my quarterly bonus of $1,800. Monthly debt payments of $2,100. What's my DTI?", 'My gross monthly income is $6,000 including a quarterly bonus of $1,800 that my lender accepts in full. Monthly debt payments of $2,100. What is my DTI?', q.replace('$5,400', '$0'), 'My gross monthly salary is $5,400 and I get a quarterly bonus of $1,800 that my lender counts only a quarter of. Monthly debt payments of $2,100. What is my DTI?']) expect(withBonus(x), x).toBeNull();
});
it('waives a fee only when the text says that the seal holds', () => {
  const q = 'Silver Pine Bookbinding refunds unused binding presses within 20 calendar days after delivery, starting the following day. A $32 inspection fee is waived if the original security seal remains intact. My unused $215 press arrived on 12 December 2026 with its seal intact and still has it. What refund qualifies on 1 January 2027?', now = Date.parse('2027-01-01T10:00:00Z');
  expect(returnTerms(q, now)!.answer).toContain('Refund: $215.00'); expect(returnTerms(q.replace('with its seal intact and still has it', 'with a broken seal'), now)?.answer ?? '').not.toContain('$215.00.'); expect(returnTerms(q.replace('with its seal intact and still has it', 'with its seal intact but I later cut the seal'), now)?.answer ?? '').not.toContain('Refund: $215.00');
});
it('reads "its minimum scores are"', () => { expect(twoLimits('A pet insurance portal verifies policyholders before changing beneficiary details. Its minimum scores are 0.91 for liveness and 0.86 for facial matching. The provider returned 0.89 and 0.84 respectively, with good capture quality and clear spoof screening. Can the change proceed automatically?')).toMatchObject({ verdict: 'fail', liveness_score: 0.89, face_match: 0.84 }); });
it('holds a person whose separate but required screening was skipped', () => { expect(twoLimits('Liveness of at least 0.90 and similarity of at least 0.85 are required. A visitor scored 0.94 and 0.91 respectively. A separate required screening was skipped. Can we issue keys automatically?')?.verdict ?? 'review').not.toBe('pass'); });
