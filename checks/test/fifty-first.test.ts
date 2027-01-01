import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { afterRetention, challengeOpen, feeOfRefund, jobsWaiting, oneWeight, openAllowance, perBatch, portSpan, redirectEmpty } from '../src/changes.ts';
import { aim, matter } from '../src/evidence.ts';
import { twoEnds } from '../src/reckon.ts';

const none = (f: (s: string) => unknown, all: string[]) => { for (const x of all) expect(f(x), x).toBeNull(); };
test('one outage and one slowdown with a weight', () => {
  const q = "An online language dictionary guarantees 99.94% availability across 25,000 eligible minutes. Its only incidents were a six-minute blackout and a separate thirty-minute search slowdown weighted at 30%. Does the service meet its promise under weighted accounting and when every affected minute counts?";
  expect(oneWeight(q)).toMatchObject({ allowed_minutes: 15, weighted_minutes: 15, full_minutes: 36, status: 'depends_on_the_rule' }); expect(oneWeight(q.replace('25,000', '90,000'))).toMatchObject({ compliant: true });
  none(oneWeight, ['Our SLA guarantees 99.94% across 25,000 eligible minutes. A 30-minute search slowdown weighted at 30% included a 10-minute complete outage. Did we meet it?', q.replace('Its only', 'Planned maintenance aside, its only'), q.replace('weighted at 30%', 'that nobody noticed')]);
});
test('a fee per shipment and a price per bag', () => {
  const q = "A private order for aquarium fish transport permits USD 85 per shipment plus USD 4 per oxygen bag. Three shipments used 12, 18 and 15 bags respectively. The supplier invoiced USD 475 without tax or other charges. How much should we dispute?";
  expect(perBatch(q)).toMatchObject({ due: 435, difference: 40 }); expect(perBatch(q.replace('475', '435'))!.answer).toMatch(/^Nothing to dispute/);
  none(perBatch, [q.replace('12, 18 and 15', '12 and 18'), q.replace('without tax', 'with the first 5 bags free, without tax')]);
});
test('a charge on the refund and a charge on the fare', () => {
  const q = "I paid EUR 180 for an unused tandem skydiving flight. The cancellation clause says, 'Refund 80% of the fare, then deduct a processing charge equal to 10% of that calculated refund.' How much money should return to my card?";
  expect(feeOfRefund(q)).toMatchObject({ refund: 129.6 }); expect(feeOfRefund(q.replace('that calculated refund', 'the fare'))).toMatchObject({ refund: 126 }); none(feeOfRefund, [q.replace('How much', 'The seller waived the processing charge. How much'), q.replace('calculated refund.', 'calculated refund, at least EUR 20.')]);
});
test('a redirect to a domain without a record', () => {
  const q = "Our mail administrator published the sole SPF record 'v=spf1 ip4:192.0.2.51 redirect=example.net'. The DNS query for example.net succeeds but returns no SPF record. What result should a receiver obtain for a connection from 192.0.2.52, and how many lookup-counting terms are evaluated?";
  expect(redirectEmpty(q)).toMatchObject({ spf_result: 'permerror', lookups: 1 }); none(redirectEmpty, [q.replace("redirect=example.net'", "redirect=example.net -all'"), q.replace('from 192.0.2.52', 'from 192.0.2.51'), q.replace('returns no SPF record', 'times out'), q.replace('ip4:192.0.2.51', 'ip4:192.0.2.0/24')]);
});
test('a span of ports', () => {
  const q = "A fictional internal railway timetable server permits incoming connections on TCP 8200 through 8203 inclusive. Its compliance export reads 8200/tcp open, 8202/tcp open, 8204/tcp open and 8205/tcp closed. Which entries require administrative correction?";
  expect(portSpan(q)).toMatchObject({ not_allowed: ['8204/tcp'], allowed_open: ['8200/tcp', '8202/tcp'] }); expect(portSpan(q.replace('8204/tcp open', '8203/tcp open'))).toMatchObject({ status: 'fits' }); expect(portSpan('Our policy allows only TCP ports 8200 through 8203. The report says 8200/tcp open and 8204/tcp filtered. Are we compliant?')).toMatchObject({ status: 'not_decided' }); none(portSpan, [q.replace('inclusive', 'except 8202'), q.replace('8204/tcp', '8204/udp')]);
});
test('an approval that nobody takes back, and two invoices with a retention', () => {
  const q = "An online auction house requires an Ethereum ERC-20 approval for exactly 2,500 USDC as a bidding guarantee. My existing allowance is zero. The auction ends without a purchase, and nobody revokes the approval. What risk remains?", l = "A carpet installer submitted invoices CP81 for £3,200 and CP82 for £1,800 before tax. Both require 7.5% retention and 20% VAT on the remaining amount. Our ledger lists payable balances of £3,540 and £2,010 respectively. Which differences require investigation?";
  expect(openAllowance(q)).toMatchObject({ risk: 'medium', allowance: '2,500 USDC' }); none(openAllowance, ['I had zero allowance. I rejected the ERC-20 approval for exactly 2,500 USDC. Nobody revoked anything. What risk remains?', q.replace('nobody revokes the approval', 'I revoked the approval'), q.replace('exactly 2,500 USDC', 'unlimited USDC')]);
  expect(afterRetention(l)).toMatchObject({ reconciled: false }); expect(afterRetention(l)!.answer).toContain('check of the totals alone would hide it'); expect(afterRetention(l.replace('£3,540 and £2,010', '£3,552 and £1,998'))).toMatchObject({ reconciled: true }); none(afterRetention, [l.replace('on the remaining amount', 'on the full amount')]);
});
test('a required check that found something, and jobs of which some failed', () => {
  const q = "A self-service ski equipment collection counter requires liveness of at least 0.90 and facial similarity of at least 0.87. The customer scored 0.95 and 0.92, but the mandatory camera integrity check detected a substituted video source. Should equipment be released automatically?", p = "Our public GitHub Actions workflow checks digital genealogy records. Four family relationship checks succeeded, two historical date checks failed, three optional surname checks were skipped and one archive export check is still running. What overall validation result should our genealogy project display, and how many jobs fall into each outcome category?";
  expect(challengeOpen(q)!.answer).toContain('a substituted video source'); none(challengeOpen, [q.replace('detected a substituted video source', 'found no problem'), q.replace('source. Should', 'source, later cleared as a false alarm. Should')]);
  expect(jobsWaiting(p)).toMatchObject({ status: 'failed', jobs: 10 });
});
test('the time of a country, and the two ends of a wait', () => {
  const cities = JSON.parse(readFileSync(new URL('../yaml/cities.json', import.meta.url), 'utf8')), r = twoEnds("A guided underground mine tour in Johannesburg reserves my passenger place until 16:50 South African Standard Time on 1 January 2027 and guarantees the admission price until 16:15 that afternoon. It is currently 13:55 UTC, payment remains outstanding and no ticket has been issued. How long can I wait without losing either guarantee?", cities, Date.parse('2027-01-01T13:30:00Z'))!;
  expect(Object.values(r.minutes_left as Record<string, number>).sort((a, b) => a - b)).toEqual([20, 55]);
});
test('the result that is asked about belongs to the subject', () => {
  const q = "For a public health research project, which systematic reviews and randomized trials have evaluated whether cash transfers improve school attendance among children in low-income countries? Please quote each abstract’s conclusion and include publication years, citation counts and source links.";
  expect(matter(q)).toBe('cash transfers improve school attendance among children'); expect(aim(q)).toEqual(['school', 'attendance']);
  expect(aim('I am researching whether exercise programmes reduce fatigue among adults receiving cancer treatment.')).toEqual(['fatigue']); expect(aim('Does creatine help memory?')).toEqual([]);
});
