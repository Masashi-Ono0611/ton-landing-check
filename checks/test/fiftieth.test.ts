import { expect, test } from 'vitest';
import { areaBill, challengeOpen, coolingByKw, jobsWaiting, oneOfTwoPorts, secondJob, spfAligned, twoWeights, waivedFee } from '../src/changes.ts';
import { heart, matter } from '../src/evidence.ts';

const none = (f: (s: string) => unknown, all: string[]) => { for (const x of all) expect(f(x), x).toBeNull(); };
test('cooling that moves by kilowatts', () => {
  const q = "A data centre processing traffic camera footage draws 1,920 kW overall. Its IT racks consume 1,600 kW, cooling consumes 230 kW and all remaining equipment consumes 90 kW. If cooling rises by 48 kW, will the facility still meet a PUE ceiling of 1.22?";
  expect(coolingByKw(q)).toMatchObject({ pue_after: 1.23, within_limit: false }); expect(coolingByKw(q.replace('by 48 kW', 'by 32 kW'))!.answer).toContain('exactly the ceiling'); expect(coolingByKw(q.replace('rises by', 'falls by'))).toMatchObject({ within_limit: true });
  none(coolingByKw, [q.replace('consumes 90 kW', 'consumes 70 kW'), q.replace('48 kW', '48 kW and IT by 100 kW'), q.replace('by 48 kW', 'by 10%')]);
});
test('a deduction that falls away', () => {
  const q = "I paid EUR 400 for an unused passenger ferry cabin. The cancellation clause says, 'Return 85% of the fare, then deduct EUR 25 unless the passenger purchased cancellation protection.' I purchased that protection with a separate non-refundable EUR 15 payment. How much will I receive?";
  expect(waivedFee(q)).toMatchObject({ refund: 340 }); expect(waivedFee(q.replace('I purchased that protection with a separate non-refundable EUR 15 payment.', 'I did not buy that protection.'))).toMatchObject({ refund: 315 });
  none(waivedFee, [q.replace('I purchased that protection with a separate non-refundable EUR 15 payment.', 'I purchased the baggage protection instead.'), q.replace('I purchased that protection with a separate non-refundable EUR 15 payment.', ''), q.replace('non-refundable EUR 15', 'refundable EUR 15'), q.replace('How much', 'But the protection expired. How much')]);
});
test('an area without the part that does not count', () => {
  const q = "A private order for carpet removal pays USD 7 per square metre, excluding areas covered by permanent cabinets. The room measures 120 square metres and cabinets occupy 15 square metres. The contractor billed USD 840 without extras. How much should we dispute?";
  expect(areaBill(q)).toMatchObject({ due: 735, difference: 105 }); expect(areaBill(q.replace('840', '735'))!.answer).toMatch(/^Nothing to dispute/);
  none(areaBill, ['We pay USD 7 per square metre. The room measures 120 square metres excluding cabinets. Cabinets occupy 15 square metres. We were billed USD 840. Is that correct?', q.replace('excluding', 'including'), q.replace('15 square metres', '15 square feet'), q.replace('without extras', 'plus tax')]);
});
test('SPF alone can carry DMARC', () => {
  const q = "Our trusted receiver confirms SPF passes for receipts.example.com and DKIM fails. The visible From address is invoices@receipts.example.com. With the applicable policy 'v=DMARC1; p=reject; aspf=s; adkim=s', does the failed signature prevent this message from passing DMARC?";
  expect(spfAligned(q)).toMatchObject({ dmarc_result: 'pass' }); expect(spfAligned(q.replace('invoices@receipts.example.com', 'invoices@example.com'))).toMatchObject({ dmarc_result: 'fail' }); expect(spfAligned(q.replace('invoices@receipts.example.com', 'invoices@example.com').replace('aspf=s', 'aspf=r'))).toMatchObject({ dmarc_result: 'pass' });
  expect(spfAligned('SPF passes for mail.example.com and DKIM fails. The visible From is alice@example.com. Policy: v=DMARC1; p=reject; rua=mailto:reports@example.com; aspf=s. Does DMARC pass?')).toMatchObject({ dmarc_result: 'fail' });
  none(spfAligned, [q.replace('invoices@receipts.example.com', 'invoices@other.org').replace('aspf=s', 'aspf=r'), q.replace('SPF passes', 'SPF fails')]);
});
test('two jobs, open jobs, an open step and two ports', () => {
  const c = "I am preparing a US household budget with gross annual earnings of $84,000 and a second job providing $500 gross each month. Both incomes count in full. If annual debt payments total $27,000, what percentage of my combined gross income goes toward debt?", p = "Our public GitHub Actions pipeline checks accessibility of electronic books. Three EPUB validation jobs succeeded, two readability tests were skipped, and one metadata check is queued. No job has failed. Is the revision ready to receive a green badge?", l = "An online art course requires liveness of at least 0.87 and facial similarity of at least 0.90 before issuing certificates. A student recorded 0.94 and 0.92 respectively, but mandatory challenge-response verification was cancelled after a connection failure. Can the certificate be issued automatically?", o = "A fictional internal document conversion appliance permits either TCP 8100 or TCP 8101 to be active, but never both simultaneously. Its maintenance record shows 8100/tcp open and 8101/tcp open. Does the recorded configuration satisfy the policy?";
  expect(secondJob(c)).toMatchObject({ debt_to_income_percent: 30 }); none(secondJob, [c.replace('and a second job', 'including a second job'), c.replace('$500 gross', '$500 net'), c.replace('Both incomes count in full', 'The lender counts 50% of it')]);
  expect(jobsWaiting(p)).toMatchObject({ status: 'pending', jobs: 6 }); none(jobsWaiting, [p.replace('one metadata check is queued', 'one metadata check succeeded'), p.replace('No job has failed', 'Others failed')]);
  expect(challengeOpen(l)).toMatchObject({ verified: false }); none(challengeOpen, [l.replace('mandatory', 'optional'), l.replace('was cancelled after a connection failure', 'was completed')]);
  expect(oneOfTwoPorts(o)).toMatchObject({ status: 'violates' }); expect(oneOfTwoPorts(o.replace('8101/tcp open.', '8101/tcp closed.'))).toMatchObject({ status: 'fits' }); none(oneOfTwoPorts, [o.replace('8101/tcp open.', '8101/tcp filtered.'), o.replace('8101/tcp open.', '22/tcp open.'), o.replace('and 8101/tcp open', '')]);
  expect(twoWeights("An electronic toll collection network guarantees 99.925% availability over 40,000 monitored minutes. Its only incidents were a 13-minute blackout and separate degraded periods of 20 and 30 minutes weighted at 25% and 40% respectively. Does it fulfil the guarantee under weighted and full-duration accounting?")).toMatchObject({ allowed_minutes: 30, weighted_minutes: 30, full_minutes: 63 });
});
test('the clause behind "whether" is the subject of a search for papers', () => {
  expect(matter("For a cognitive ageing seminar, could you find systematic reviews and randomized trials examining whether computerized cognitive training improves memory in older adults? Present reviews first and include each abstract’s verbatim conclusion, publication year, citation count and direct source link.")).toBe('computerized cognitive training improves memory in older adults');
  expect(heart('For a marine ecology reading group, which meta-analyses and experimental studies have examined how ocean acidification affects coral calcification?')).toEqual(['ocean', 'acidification']);
  expect(matter('Which trials of vitamin D have tested whether supplementation reduces fractures?')).toContain('vitamin D');
  expect(matter('Research on melatonin: have studies shown whether it improves sleep?')).toContain('melatonin');
});
