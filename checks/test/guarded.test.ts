import { expect, it } from 'vitest';
import { cappedPart, pueAfter, twoWeights } from '../src/changes.ts';
import { guardedCall } from '../src/guarded.ts';
import { returnTerms } from '../src/terms.ts';
import { described } from '../src/txrisk.ts';

it('tells who can call a short function and what it takes', () => {
  const f = (body: string, head = 'external', params = 'uint256 level', state = 'address public technician; uint256 public brightness;') => `Who can do it? \`${state} function dim(${params}) ${head} { ${body} }\``;
  const a = guardedCall(f('require(msg.sender == technician); require(level <= 100); brightness = level;'))!;
  expect(a).toContain('Only the address that is stored in technician can call dim'); expect(a).toContain('from 0 to 100, both included'); expect(a).toContain('replaces brightness with level');
  expect(guardedCall(f('require(msg.sender == technician, "no"); require(level > 4 && level < 31); brightness += level;'))).toContain('from 5 to 30, both included');
  expect(guardedCall('`uint256 balance; function spend(uint256 amount) external { balance -= amount; }`')).toMatch(/reverts if amount is larger than balance/); expect(guardedCall('`uint256 balance; function spend(uint256 amount) external { balance -= amount; }`')).not.toContain('no limit');
  expect(guardedCall(f('brightness = level;'))).toMatch(/^Anyone can call dim.*level has no limit here/);
  expect(guardedCall('Can that be reversed through the supplied Solidity function? `address public judge; bool public done; function finish() external { require(msg.sender == judge); done = true; }`')).toContain('no way to set it back to false');
  for (const x of [f('require(msg.sender == technician || open); brightness = level;'), f('require(msg.sender == technician); brightness = level;', 'external onlyOwner'), f('require(msg.sender == technician); brightness = level; payable(msg.sender).transfer(1);'), f('if (level > 3) brightness = level;'), f('require(msg.sender == boss); brightness = level;'), `${f('brightness = level;')} function other() external { brightness = 0; }`, f('require(level >= 9 && level <= 3); brightness = level;')]) expect(guardedCall(x), x).toBeNull();
});
it('uses each weight for its own incident', () => {
  const q = 'A remote court transcription service guarantees 99.9% availability over 18,000 eligible minutes. It recorded a seven-minute total interruption and separate degraded sessions lasting 12 and 20 minutes, weighted at 25% and 40% respectively. Does each counting method satisfy the guarantee?';
  expect(twoWeights(q)).toMatchObject({ weighted_minutes: 18, full_minutes: 39, status: 'depends_on_the_rule' }); expect(twoWeights(q.replace('12 and 20 minutes', '12, 20 and 30 minutes'))).toBeNull();
});
it('moves the PUE with the IT load', () => {
  const q = 'A hospital imaging server facility draws 960 kW overall, with 800 kW supplying IT equipment. Cooling consumes 110 kW and other infrastructure consumes 50 kW. If IT demand rises by 20% while overhead stays fixed, what happens to PUE?';
  expect(pueAfter(q)).toMatchObject({ pue: 1.2, pue_after: 1.1667 }); expect(pueAfter(q.replace('stays fixed', 'rises too'))).toBeNull();
});
it('pays a part only up to its allowance', () => {
  const q = 'A private order for pool maintenance permits USD 36 per visit and a monthly chemical allowance of USD 85. Six visits occurred and chemicals cost USD 112. The invoice requests USD 328. What amount is supported if chemical reimbursement cannot exceed the allowance?';
  expect(cappedPart(q)).toMatchObject({ expected_total: 301, difference: 27 }); expect(cappedPart(q.replace('cost USD 112', 'cost USD 60'))).toMatchObject({ expected_total: 276 }); expect(cappedPart(q.replace('cannot exceed', 'can exceed'))).toBeNull(); expect(cappedPart(q.replace('Six visits occurred', 'Six visits occurred across January and February'))).toBeNull();
});
it('waives a label cost by the price', () => {
  const q = 'Silverbrook luggage accessories refunds unused passport holders within 19 calendar days after delivery, excluding delivery day. A prepaid return label costs $11, waived for orders originally worth at least $150. My unused $165 passport holder arrived on 13 December 2026. How much can I reclaim on 1 January 2027?', now = Date.parse('2027-01-01T10:00:00Z');
  expect(returnTerms(q, now)!.answer).toContain('Refund: $165.00'); expect(returnTerms(q.replace('$165', '$140'), now)!.answer).toContain('$129.00');
});
it('sees a payment that is arranged to stay out of a report', () => {
  const high = (x: string) => described(x).reduce((n, s) => n + s.weight, 0); expect(high('The salesperson says this arrangement will prevent the transaction from appearing in mandatory compliance reports.')).toBeGreaterThanOrEqual(50);
  expect(high('Our payment processor keeps customer phone numbers out of monthly reports. Is this transaction suspicious?')).toBe(0);
  expect(high('We keep a copy of the invoice for the compliance team.')).toBe(0);
});
it('reads a label cost as no price of the goods', () => {
  expect(returnTerms('The shop refunds unused hats within 30 calendar days after delivery. A return label costs $7. My unused $50 hat arrived on 13 December 2026. How much can I get back on 1 January 2027?', Date.parse('2027-01-01T10:00:00Z'))!.answer).toContain('$43.00');
});
