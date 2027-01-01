import { expect, test } from 'vitest';
import { raised } from '../src/credit.ts';
import { toldEvents } from '../src/parcel.ts';
import { dueReading, savedQuote } from '../src/stated-facts.ts';
import { wordSum } from '../src/word-sums.ts';

const Q: Record<string, string> = {"/tx-risk": "A veterinary equipment leasing company requests an Ethereum ERC-20 allowance of 2,400 DAI. It collects five monthly instalments of 350 DAI before terminating the agreement without revoking the allowance. What spending risk remains?", "/returns": "Silver Fern Kitchen accepts unused cutlery within 21 calendar days after delivery, starting the following day. Returns must contain complete sets of 6 pieces. I received 18 pieces costing $5 each on 11 December 2026 and used 5. What is the largest refund I can claim on 1 January 2027?", "/order": "A private order for shoe repairs covers 28 pairs at USD 18 each, plus USD 6 per pair requiring new laces. Only nine pairs needed laces. The cobbler invoiced USD 612 without tax or other charges. What reduction should we request?", "/credit": "My US credit card has a $4,000 limit and a reported balance of $1,600. I receive a $200 statement credit every month for three months, with no purchases, payments, interest or fees. What utilization will remain?", "/liveness": "A diving school verifies instructors before renewing teaching credentials. Liveness must exceed 0.95 and facial matching must reach 0.90. The instructor scored 0.95 and 0.93 respectively. Capture quality and spoof screening passed. Does the record qualify for automatic renewal?", "/lock": "A guided camel-free vineyard harvesting excursion in Budapest reserves my place until 16:45 Central European Time on 1 January 2027 and guarantees the participation fee until 16:10 that afternoon. At 14:50 UTC, no ticket has been issued. When do both protections expire?"};
test('sums that the question describes', () => {
  expect(wordSum('/tx-risk', Q['/tx-risk']!)).toMatchObject({ allowance_left: 650, spent: 1750 });
  expect(wordSum('/returns', Q['/returns']!)).toMatchObject({ refund: 60, last_day: '2027-01-01' });
  expect(wordSum('/order', Q['/order']!)).toMatchObject({ expected_total: 558, reduction: 54 });
  expect(wordSum('/credit', Q['/credit']!)).toMatchObject({ utilization_percent: 25, balance: 1000 });
  expect(wordSum('/liveness', Q['/liveness']!)).toMatchObject({ verified: false, liveness_met: false, face_match_met: true });
  expect(wordSum('/lock', Q['/lock']!)).toMatchObject({ price_until: '2027-01-01T15:10:00.000Z', hold_until: '2027-01-01T15:45:00.000Z' });
});
test('one more number, or a condition, and no sum is given', () => {
  for (const [p, x] of Object.entries(Q)) for (const y of [' There is also a fee of 7.', ' What if it changes?', ' It does not apply, unless agreed.']) expect(wordSum(p, x + y), p + y).toBeNull();
  for (const [p, x] of Object.entries(Q)) for (const o of Object.keys(Q)) if (o !== p) expect(wordSum(o, x), o).toBeNull();
});
test('raises that end, debts that end', () => {
  for (const x of ['I earn $3,200 gross monthly, with a temporary raise of $400 per month starting in July and ending in September. Monthly debt payments are $1,020. What is my DTI averaged over the entire year?', 'I earn $3,000 gross monthly, with a raise of $1,000 per month starting in July. Monthly debt payments are $1,200 through June, then paid off. What is my DTI averaged over the entire year?', 'My gross monthly income is $3.2k, with a raise of $400 per month starting in July. Monthly debt payments are $1,020. What is my DTI averaged over the entire year?', 'I now earn $3,600 gross monthly, including a raise of $400 per month starting in July. With monthly debt payments of $1,020, what is my DTI using average income for the full year?', 'I earn $2,000 gross monthly, with a raise of $2,000 per month starting in July. Monthly debt payments are $1,000. What is the arithmetic average of my monthly DTI percentages over the entire year?']) expect(raised(x), x).toBeNull();
});
test('a target, a withdrawn value, a depot', () => {
  expect(savedQuote('My target is $200. AAPL was timestamped at $180 at 15:00 UTC on 4 January 2027. At 16:00 UTC on 4 January 2027, what caption should I use?')).toBeNull();
  expect(dueReading('BTC prices update every five minutes. At 14:02 UTC on 4 January 2027, the latest reading is from 13:59 UTC, but the provider has withdrawn it as erroneous. What should the dashboard display?')).toBeNull();
  expect(toldEvents("My express postal item EE123456785GB was accepted on 28 December 2026. On 31 December the carrier suspended delivery because of an unexpected road closure and returned the item to the local depot. Does the check digit match, and where does the shipment stand?")?.last).toContain('back at the depot');
});
test('the order of the words, failures, a part of the time', () => {
  for (const [p, x] of [['/liveness', 'Liveness must exceed 0.90 and face match must exceed 0.70. Face match and liveness scored 0.95 and 0.75 respectively. Does this qualify?'], ['/tx-risk', 'I granted an allowance of 500 USDC. The merchant made an attempt to collect, and collected three withdrawals of 100 USDC but all failed. I cancelled without revoking the allowance. How much remains?'], ['/credit', 'I have a $2,000 credit limit and a balance of $1,000. I get a $100 statement credit each month for five months. With no new purchases, what is my utilization after the first month?'], ['/returns', 'Unused mugs can be returned within 30 days after delivery in complete sets of three mugs. Original sets cannot be mixed. I received six mugs at $10 each on 1 January 2027 and used two, one from each set. What refund can I get on 10 January 2027?']] as const) expect(wordSum(p, x), x).toBeNull();
  expect(raised('My gross monthly income is $4,000 after a raise of $400 per month starting in July. Monthly debt payments are $1,000. What is my DTI averaged over the entire year?')).toBeNull();
});
