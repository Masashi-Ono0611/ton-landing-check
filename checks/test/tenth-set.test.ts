import { expect, it } from 'vitest';
import { after, settle } from '../src/asks.ts';
import { hourSaid } from '../src/asked.ts';
import { said } from '../src/facility.ts';
import { noticeDue, raised, twoLimits } from '../src/limits.ts';
import { inUtc } from '../src/lock.ts';
import { spot } from '../src/packages.ts';
import { allowedIn } from '../src/ports.ts';
import { returnTerms } from '../src/terms.ts';

/** Faults that the tenth set of new questions showed. */
it('compares two scores with their own limits', () => {
  const q = (x: string) => twoLimits(`The gate wants liveness of 0.90 or above and face similarity ${x}. A visitor scored 0.94 and 0.85 respectively.`)!;
  expect(q('strictly greater than 0.85')).toMatchObject({ verdict: 'fail', answer: expect.stringContaining('equal to the limit') }); expect(q('of at least 0.85').verdict).toBe('pass'); expect(q('over 0.80').verdict).toBe('pass');
  expect(twoLimits('The gate wants liveness of 0.90 or above and similarity over 0.80. A visitor scored 0.94 and 0.85 respectively. A replay was detected.')).toBeNull();
  expect(twoLimits('The gate wants liveness of 0.90 or above. A visitor scored 0.94 and 0.85.')).toBeNull();
  expect(twoLimits('Liveness > 0.90 and similarity >= 0.85. The visitor scored 0.90 and 0.95 respectively. Pass?')!.verdict).toBe('fail'); expect(twoLimits('Liveness >= 0.90 and similarity >= 0.95. The visitor scored 0.90 and 0.95 respectively. Pass?')!.verdict).toBe('pass');
  expect(twoLimits('Our rule requires liveness of at least 0.90 or similarity of at least 0.85. The visitor scored 0.94 and 0.80 respectively. Pass?')).toBeNull();
});
it('adds the increase to the allowance that stands', () => {
  expect(raised('An app wants to increase an existing allowance by 75 USDC. The spender already has permission to spend 125 USDC.')!.allowance).toBe(200);
  expect(raised('An app wants to increase an existing allowance by 75 USDC. The spender already has permission to spend 125 DAI.')).toBeNull();
  expect(raised('I currently hold 500 USDC. If I increase the allowance by 75 USDC, how much can the spender take?')).toBeNull();
  expect(raised('An app wants to increase the allowance to 75 USDC. The spender already has 125 USDC.')).toBeNull();
});
it('counts the days of a notice before the end', () => {
  const q = (d: string) => noticeDue(`'The broker shall send the notice at least 20 calendar days before policy expiry. Late notice obliges the broker to waive the fee.' The policy expired on 31 December 2026 and the broker sent notice on ${d} December 2026.`)!;
  expect(q('14')).toMatchObject({ ok: false, say: expect.stringMatching(/2026-12-11.*17 days before the end, so 3 days late.*waive the fee/) }); expect(q('11').ok).toBe(true); expect(q('11').say).not.toMatch(/waive/);
  expect(noticeDue('Notice must be received at least 20 calendar days before expiry. The policy expires on January 31, 2027. I mailed it on January 10, 2027.')).toBeNull();
  expect(noticeDue('Send it at least 20 business days before policy expiry. It expired on 31 December 2026 and we sent it on 14 December 2026.')).toBeNull();
  expect(after('/obligations', "'Notice at least 20 days before expiry.' It expired on 31 December 2026 and we sent it on 14 December 2026.", { status: 'read', answer: 'x' } as never)).toMatchObject({ notice_in_time: false });
});
it('counts to the day on which the shop has the parcel, when the terms say so', () => {
  const t = 'refunds within 14 calendar days after delivery. Returns must reach the shop by the deadline. My atlas arrived on 17 December 2026. I mailed it on 30 December, but it reached the shop on';
  expect(returnTerms(`A shop gives ${t} 1 January 2027. Am I eligible?`, Date.UTC(2027, 0, 1))!.returnable).toBe(false); expect(returnTerms(`A shop gives ${t} 31 December 2026. Am I eligible?`, Date.UTC(2027, 0, 1))!.returnable).toBe(true);
});
it('reads the hour of a place that is named once', () => {
  expect(inUtc('An operator in Nairobi has held my seat until 16:40 local time on 1 January 2027 and the price until 17:15 that day.')).toBe('An operator in Nairobi has held my seat until 13:40 UTC on 1 Jan 2027 and the price until 14:15 UTC on 1 Jan 2027.');
  expect(inUtc('From Nairobi to London in Europe, until 16:40 local time on 1 January 2027.')).toContain('16:40 local time');
  expect(hourSaid('the price for Christmas Day 2026 from 11:00 to noon Pacific Standard Time')).toBe('2026-12-25T11:00-08:00');
});
it('reads the package, the loads and the policy', () => {
  expect(spot('A sheet names the npm package semver at version 7.5.4.')).toBe('npm:semver@7.5.4');
  expect(said('A mine draws 2.4 MW at its incoming meter. Mining hardware consumes 1,950 kW, ventilation consumes 320 kW and losses account for 130 kW.')).toMatchObject({ total: 2400, it: 1950, cooling: [320, 130] });
  expect(allowedIn('The unit permits SIP over TCP 5060 and encrypted SIP over TCP 5061. Does anything require removal?')!.fits({ port: 5061, proto: 'tcp' } as never)).toBe(true);
  expect(settle('/liveness', 'Is a score of 0.9 good?')).toBeNull();
});
it('shows the sum behind length plus girth', () => {
  expect(after('/carrier', 'Does USPS take a box of 60 by 24 by 16 inches?', { answer: 'Its length plus girth is 140 in (356 cm).' } as never).answer).toBe('Its length plus girth is 60 + 2 x (24 + 16) = 140 in (356 cm).');
  expect(after('/carrier', 'Does USPS take a box of 60 by 24 by 15 inches?', { answer: 'Its length plus girth is 140 in (356 cm).' } as never).answer).toBe('Its length plus girth is 140 in (356 cm).');
});
