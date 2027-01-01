import { expect, test } from 'vitest';
import { actionNeeded, bothMove, breakage, cappedEach, challengeOpen, evenOut, freightFree, severalWeights } from '../src/changes.ts';
import { countriesIn } from '../src/index.ts';
import { tempChange } from '../src/weather.ts';

const none = (f: (s: string) => unknown, all: string[]) => { for (const x of all) expect(f(x), x).toBeNull(); };
test('cooling and IT move together', () => {
  const q = "A data centre hosting an online recipe archive draws 2,500 kW overall, including 2,000 kW for IT, 350 kW for cooling and 150 kW for other infrastructure. If cooling falls by 60 kW while IT demand increases by 200 kW, what will the new PUE be?";
  expect(bothMove(q)).toMatchObject({ pue: 1.25, pue_after: 1.2 }); none(bothMove, [q.replace('150 kW', '100 kW'), q.replace('by 200 kW', 'by 10%')]);
});
test('two delays with a weight each', () => {
  const q = "A remote piano competition scoring portal guarantees 99.9% availability over 15,000 eligible minutes. Its only incidents were nine minutes completely offline and separate scoring delays of eight minutes weighted at 25% and ten minutes weighted at 40%. Does it meet the guarantee under both methods?";
  expect(severalWeights(q)).toMatchObject({ weighted_minutes: 15, full_minutes: 27, status: 'depends_on_the_rule' }); none(severalWeights, [q.replace('Its only', 'Without planned maintenance, its only'), q.replace(' and ten minutes weighted at 40%', '')]);
});
test('a delivery charge without tax on one invoice', () => {
  const q = "A blacksmith issued invoices BS61 for £850 and BS62 for £650 before VAT. Both attract 20% VAT, but only BS61 carries a £100 tax-free delivery charge. Our ledger shows BS61 at £1,100 and BS62 at £800. Can both postings be accepted?";
  expect(freightFree(q)).toMatchObject({ reconciled: false }); expect(freightFree(q.replace('£1,100', '£1,120').replace('£800', '£780'))).toMatchObject({ reconciled: true }); none(freightFree, [q.replace('tax-free delivery', 'delivery'), q.replace('only BS61', 'only BS99')]);
});
test('an allowance for breakage, and a deduction with a cap', () => {
  const o = "A private order for swimming pool tiles allows USD 2.50 per tile plus a 5% allowance for breakage calculated on the 800 tiles installed. The supplier billed 880 tiles at the agreed rate without additional charges. How much of the invoice should we contest?", f = "I paid USD 320 for an unused guided rafting trip. The cancellation terms say, 'Refund 75% of the fare and deduct USD 6 for each rental helmet reserved, up to a maximum helmet deduction of USD 20.' We reserved five helmets. What refund is due?";
  expect(breakage(o)).toMatchObject({ due: 2100, difference: 100 }); expect(breakage(o.replace('880', '840'))).toMatchObject({ difference: 0 }); none(breakage, [o.replace('880 tiles', '880 boxes'), o.replace('at the agreed rate', 'at USD 3')]);
  expect(cappedEach(f)).toMatchObject({ refund: 220 }); expect(cappedEach(f.replace('five helmets', 'two helmets'))).toMatchObject({ refund: 228 }); none(cappedEach, [f.replace('five helmets', 'some helmets'), f.replace('What refund', 'But the seller waived the helmets. What refund')]);
});
test('a payment that makes two cards equal', () => {
  const q = "My US credit cards have limits of $2,000 and $6,000, with balances of $800 and $1,600 respectively. If I distribute a $600 payment between them to equalize their utilization percentages, how much should I pay toward each card?";
  expect(evenOut(q)).toMatchObject({ pay_first: 350, pay_second: 250, utilization_pct: 22.5 }); expect(evenOut(q.replace('$600', '$100'))).toMatchObject({ status: 'not_possible' }); none(evenOut, [q.replace('$600', '$9,000'), q.replace('balances of', 'minimum payments and balances of')]);
});
test('a job that needs an action, and a required step that went wrong', () => {
  const p = "Our public GitHub Actions workflow validates digital embroidery machine firmware. Eight jobs succeeded, two were skipped, one concluded with an action_required status and none are running. Is the revision ready for a passing CI badge, and how should the outcomes be classified?", l = "A wildlife sanctuary issues volunteer credentials only when liveness reaches 0.92 and facial similarity reaches 0.88. The applicant scored 0.95 and 0.91 respectively. Image quality passed, but the mandatory randomized head-shake challenge produced an incorrect response. Should credentials be issued automatically?";
  expect(actionNeeded(p)).toMatchObject({ jobs: 11, passed: false }); none(actionNeeded, [p.replace('one concluded', 'one failed and one concluded')]);
  expect(challengeOpen(l)).toMatchObject({ verified: false }); none(challengeOpen, [l.replace('mandatory', 'optional'), l.replace('produced an incorrect response', 'produced a correct response')]);
});
test('Hong Kong SAR, China is one place', () => {
  expect(countriesIn('What growth did Hong Kong SAR, China record in 1998?')).toEqual(['Hong Kong']); expect(countriesIn('Compare Japan and China in 1998.')).toEqual(['Japan', 'China']);
});
test('a temperature increase of at least 4 degrees is a difference', () => {
  const q = "An outdoor puppet photography workshop in Budapest, Hungary, needs a temperature increase of at least 4°C between 8 am and 2 pm local time on 2 January 2027. Does the MET Norway forecast predict that much warming?", go = (a: number, b: number, s = q) => tempChange(s, [{ at: 0, t: a }, { at: 6, t: b }], 0, 6, 'HU', null);
  expect(go(5.4, 8.1)).toMatch(/^No: the air temperature rises by 2.7°C/); expect(go(4, 8)).toMatch(/^Yes/); expect(go(8, 3)).toMatch(/^No/); expect(go(8, 3, q.replace('increase', 'drop'))).toMatch(/^Yes/);
});
