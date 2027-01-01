import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { challengeOpen, closedOvernight, eitherShare, jobsWaiting, paymentReturned, severalWeights } from '../src/changes.ts';
import { twoEnds } from '../src/reckon.ts';
import { rates } from '../src/rates.ts';

const none = (f: (s: string) => unknown, all: string[]) => { for (const x of all) expect(f(x), x).toBeNull(); };
test('a share that depends on a resale', () => {
  const q = "I paid EUR 250 for an unused glider flight. The cancellation agreement states, 'Refund 80% of the fare if the reserved seat is resold, or 30% otherwise. Deduct EUR 10 from either refund.' The operator confirmed that my seat was resold. How much should I receive?";
  expect(eitherShare(q)).toMatchObject({ refund: 190 }); expect(eitherShare(q.replace('my seat was resold', 'my seat was not resold'))).toMatchObject({ refund: 65 }); expect(eitherShare(q.replace('The operator confirmed that my seat was resold.', 'My seat stayed empty.'))).toMatchObject({ refund: 65 });
  none(eitherShare, [q.replace('The operator confirmed that my seat was resold.', 'The operator first said my seat was not resold. They later confirmed my seat was resold.'), "I paid EUR 200 for my ticket. Refund 80% of the fare if the seat is resold, or 30% otherwise. Deduct EUR 10 from either refund. I don't know whether my seat was not resold. What is my refund?", q.replace('The operator confirmed that my seat was resold.', 'I do not know whether my seat was resold.'), q.replace('The operator confirmed that my seat was resold.', '')]);
});
test('a night rule beats the day rule', () => {
  const q = "A fictional internal planetarium ticket archive permits encrypted web access on TCP 443 only during opening hours and requires every listener to be closed overnight. Its midnight maintenance record reads 443/tcp open https, 80/tcp closed http. Does this overnight configuration satisfy the applicable policy?";
  expect(closedOvernight(q)).toMatchObject({ status: 'violates', open_ports: ['443/tcp'] }); expect(closedOvernight(q.replace('443/tcp open', '443/tcp closed'))).toMatchObject({ status: 'fits' }); expect(closedOvernight('Policy requires all ports closed overnight. The midnight scan shows 53/udp open|filtered. Are we compliant?')).toMatchObject({ status: 'not_decided' }); none(closedOvernight, ['Policy requires all ports closed overnight. The midnight scan shows 80/tcp closed and TCP port 443 open. Does this comply?', 'Policy requires all ports closed overnight. The midnight scan shows 443/tcp closed. All other ports were untested. Are we compliant?', q.replace('midnight', 'noon').replace('overnight configuration', 'configuration')]);
});
test('a payment that comes back, and weights called severity', () => {
  const c = "My US credit card has a $3,200 limit and a $960 reported balance. A returned payment will restore $320 to that balance, and the issuer will add a $32 fee. What utilization percentage will appear after both adjustments?";
  expect(paymentReturned(c)).toMatchObject({ utilization_pct: 41, utilization_before_pct: 30 }); none(paymentReturned, [c.replace('reported balance', 'credit balance'), c.replace('a $32 fee', 'a $32 fee to my checking account'), c.replace('will add a $32 fee', 'waived the $32 fee')]);
  expect(severalWeights("A cloud fax service commits to 99.97% availability over 60000 eligible minutes. Its only incidents were six minutes completely offline and separate transmission delays lasting 15 minutes at 20% severity and 30 minutes at 30% severity. Does the contract pass under both counting methods?")).toMatchObject({ allowed_minutes: 18, weighted_minutes: 18, full_minutes: 51 });
  expect(challengeOpen("A music academy verifies applicants before granting access to its practice rooms. Minimum liveness is 0.90 and minimum facial similarity is 0.86. The results are 0.95 and 0.91, but the mandatory randomized mouth-opening challenge failed. Should access be granted automatically?")).toMatchObject({ verified: false }); expect(jobsWaiting("Our public GitHub Actions workflow validates satellite imagery metadata. Three coordinate checks succeeded, two resolution checks were skipped, one checksum verification failed and two archive checks are queued. What CI verdict and job totals should our dashboard display?")).toMatchObject({ status: 'failed', jobs: 8 });
});
test('the clock of the capital in the country of the trip', () => {
  const cities = JSON.parse(readFileSync(new URL('../yaml/cities.json', import.meta.url), 'utf8')), q = "A guided camel trek in Jordan reserves my place until 17:45 Amman time on 1 January 2027 and guarantees the advertised price until 17:10 that afternoon. At 13:50 UTC, no ticket has been issued. How much time remains to secure both?", now = Date.parse('2027-01-01T13:30:00Z');
  expect(Object.values(twoEnds(q, cities, now)!.minutes_left as Record<string, number>).sort((a, b) => a - b)).toEqual([20, 55]); expect(twoEnds(q.replace('Amman time', 'Tokyo time'), cities, now)).toBeNull();
});
test('a compounded average is not the daily rate', async () => {
  const old = globalThis.fetch, seen: string[] = []; globalThis.fetch = (async (u: string | URL) => { seen.push(String(u)); return new Response('KEY,TIME_PERIOD,OBS_VALUE\nEST.B.EU000A2QQF24.CR,2026-12-31,2.51377\nEST.B.EU000A2QQF40.CR,2026-12-31,2.35862\n'); }) as typeof fetch;
  try { const r = await rates({ rate: '€STR', question: "Our euro borrowing agreement references the six-month compounded €STR average. Which annualized rate and reference date should we take from the European Central Bank’s latest publication available on 1 January 2027?" }, undefined, Date.parse('2027-01-01T13:00:00Z')); expect(r.answer).toContain('2.35862%'); expect(r.answer).toContain('six months'); expect(seen.some((u) => u.includes('EST/B.'))).toBe(true); } finally { globalThis.fetch = old; }
});
