import { expect, test } from 'vitest';
import { allowanceLeft } from '../src/changes.ts';
import { find, sanctions } from '../src/sanctions.ts';
import { instalmentRefund } from '../src/sums.ts';

const now = Date.parse('2027-01-02T00:00:00Z');
test('an approve call sets the allowance', () => { const q = "A decentralized publishing platform asks me to authorize its Ethereum contract through an ERC-20 approve call for 600 DAI. It will deduct a single publishing fee of 40 DAI from that allowance. What continuing financial exposure would I have?"; expect(allowanceLeft(q)).toMatchObject({ allowance_left: 560, risk_level: 'medium' }); expect(allowanceLeft(q.replace('40 DAI', '600 DAI'))).toMatchObject({ allowance_left: 0 }); expect(allowanceLeft(q.replace('600 DAI', 'unlimited DAI'))).toBeNull(); });
test('only the instalments that were paid', () => { const q = "Meadow Crest Music refunds unused flutes within 28 calendar days after delivery, excluding delivery day. Customers who paid in instalments receive only payments already collected, and future instalments are cancelled. My unused $360 flute arrived on 8 December 2026. I have paid two of six equal instalments. What happens if I return it on 1 January 2027?"; expect(instalmentRefund(q, now)).toMatchObject({ refund_amount: 120, not_collected: 240, returnable: true }); expect(instalmentRefund(q.replace('1 January 2027', '12 January 2027'), now)).toMatchObject({ returnable: false }); });
test('a word that stands twice, and two common words', () => {
  const lists = { read: '2027-01-01T00:00:00Z', dates: { UN: '2027-01-01', SDN: '2027-01-01' }, entries: [{ l: 'UN', i: 'TAi.053', t: 'p', g: 'Taliban', n: ['ABDUL RAZAQ AKHUND LALA AKHUND'] }, ...Array.from({ length: 30 }, (_, i) => ({ l: 'SDN', i: `a${i}`, t: 'p', g: 'X', n: [`HLAING, ${String.fromCharCode(65 + (i % 26))}orun${i}`] })), ...Array.from({ length: 30 }, (_, i) => ({ l: 'SDN', i: `b${i}`, t: 'p', g: 'X', n: [`Zaw${String.fromCharCode(65 + (i % 26))}ta, Khin`] })), { l: 'SDN', i: 'k', t: 'p', g: 'X', n: ['HLAING, Khin'] }] } as never;
  expect(find('Abdul Razaq Akhnd Lala Akhund', lists)[0]).toMatchObject({ level: 'close' }); const a = sanctions({ name: 'Khin Dyilo Hlaing', list: 'OFAC SDN' }, lists, now); expect(a.status).toBe('no_match'); expect(a.answer).toContain('A shorter name is there');
});
test('what the instalments and the call do not say', () => {
  const B = 'Returns are accepted within 28 days after delivery. Customers paying in instalments receive only payments already collected. ', E = ' I have paid two of six equal instalments. I return it on 1 January 2027. How much do I get?';
  for (const x of [`${B}My $360 flute arrived on 8 December 2026. I played it every day.${E}`, `${B}My flute arrived on 8 December 2026. Each instalment is $60.${E}`, `${B}Future instalments remain payable under the financing agreement. My $360 flute arrived on 8 December 2026.${E}`]) expect(instalmentRefund(x, now), x).toBeNull();
  const all = instalmentRefund(`${B}My $360 flute arrived on 8 December 2026.${E.replace('two of six', 'six of six')}`, now); expect(all).toMatchObject({ refund_amount: 360 }); expect(all!.answer).not.toContain('not get the full price');
  expect(allowanceLeft('I signed an ERC-20 approve transaction for 600 DAI but it is still pending. The app will deduct a single publishing fee of 40 DAI. What is my current allowance?')).toBeNull();
});
