import { expect, test } from 'vitest';
import { challengeOpen, limitsCut } from '../src/changes.ts';
import { unheld } from '../src/policies.ts';
import { returnTerms } from '../src/terms.ts';
import { firstHour } from '../src/weather.ts';

test('a temperature is reached from above or from below', () => {
  const H = 3_600_000, met = (x: number[]) => x.map((t, i) => ({ at: i * H, t })), ask = (q: string, x: number[]) => firstHour(q, met(x), [], 0, x.length * H, 'DE');
  expect(ask('When will the temperature first reach 0°C?', [2, 1, 0, -1])).toContain('02:00 (0°C)'); expect(ask('When will the temperature first reach 0°C?', [2, 1, 0, -1])).toContain('at or below 0°C'); expect(ask('When will the temperature first reach 0°C?', [-2, -1, 1])).toContain('at or above 0°C'); expect(ask('When will it first reach 0°C as it cools?', [-2, -1, 1])).toBe(''); expect(ask('When will it first reach 0°C as it warms up?', [2, 1, 0])).toBe('');
});
test('a face on a phone is no person', () => { expect(challengeOpen("A self-service uniform collection cabinet requires liveness of at least 0.90 and facial similarity of at least 0.88. The applicant scored 0.95 and 0.93 respectively, but mandatory capture screening detected a face displayed on a mobile phone. Should the cabinet unlock?")).toMatchObject({ verified: false }); });
test('limits that grow by a sum', () => { const q = "My US credit card has a $5,000 limit and a reported balance of $1,500. A second card has a $7,000 limit and a $900 balance. If both issuers increase their limits by $1,000 without changing balances, what will my combined utilization become?"; expect(limitsCut(q)).toMatchObject({ utilization_pct: 17.14, limit: 14000 }); expect(limitsCut(q.replace('by $1,000', 'by $1,000 in total'))).toBeNull(); });
test('an international service is not the one at home', () => { const mine = [{ carrier: 'USPS', service: 'First-Class Mail' }]; expect(unheld('using USPS First-Class Mail International.', mine)).toMatchObject({ service: 'First-Class Mail International' }); expect(unheld('using USPS First-Class Mail.', mine)).toBeNull(); });
test('a fee that can be waived gives two sums', () => { const a = returnTerms("Bracken Hill Outdoors refunds unused sleeping bags within 18 calendar days after delivery, excluding delivery day. Returns incur a $12 collection fee, waived if the customer originally chose store pickup. I collected my unused $145 sleeping bag on 14 December 2026. What refund qualifies on 1 January 2027?", Date.parse('2027-01-02T00:00:00Z')); expect(a!.answer).toContain('Refund: $145.00 if the fee is waived, and $133.00 if it is not'); });
test('a fee that is not waived, and other rules beside it', () => {
  const n = Date.parse('2027-01-02T00:00:00Z'), ask = (x: string) => String(returnTerms(x, n)?.answer ?? '');
  expect(ask('I bought a $100 item 5 days ago. I opened it. Returns within 30 days with a $12 return fee, waived for members, but opened items are non-returnable. Can I return it?')).not.toMatch(/^Approve/);
  expect(ask('I bought a $100 item 5 days ago. Returns within 30 days with a $12 return fee, not waived for members. Can I return it?')).not.toContain('is waived for members');
  expect(ask('I bought a $100 item 5 days ago. Returns within 30 days. A $5 handling fee always applies. A $12 return fee is waived for members. What is my refund?')).not.toContain('$100.00 if the fee is waived');
  expect(limitsCut('A $3,000 limit and a balance of $900. A $7,000 limit and a balance of $1,400. What is my utilization if both banks cut their limits by $1k each?')).toBeNull();
  expect(firstHour('When will it first hit 0°C or higher?', [2, 1, 0].map((t, i) => ({ at: i * 3_600_000, t })), [], 0, 3 * 3_600_000, 'DE')).toBe('');
});
