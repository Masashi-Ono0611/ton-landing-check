import { expect, it } from 'vitest';
import { spfExists } from '../src/changes.ts';
import { inHours } from '../src/facility.ts';
import { partOutage } from '../src/figures.ts';
import { seasonOf } from '../src/game.ts';
import { twoLimits } from '../src/limits.ts';
import { toldEvents } from '../src/parcel.ts';

it('does not take the limits for the scores', () => {
  const q = 'A bicycle race organizer checks competitors using minimum liveness and face-match scores of 0.92 and 0.89 respectively. A competitor scored 0.91 and 0.94, with excellent capture quality and clear spoof screening. Does the competitor satisfy both requirements?';
  expect(twoLimits(q)).toMatchObject({ verdict: 'fail', liveness_score: 0.91 }); expect(twoLimits(q.replace('0.91 and 0.94', '0.93 and 0.94'))).toMatchObject({ verdict: 'pass' });
});
it('counts a disconnection beside two weighted disruptions', () => {
  expect(partOutage('A remote orchestra rehearsal platform guarantees 99.94% availability over exactly 50,000 eligible minutes. Its only incidents were a 12-minute disconnection and two separate audio disruptions lasting 20 and 40 minutes, each weighted at 30%. Does the choice of accounting method affect compliance?')).toMatchObject({ weighted_minutes: 30, full_minutes: 72 });
});
it('knows a destroyed parcel, and the seasons that ended late', () => {
  expect(toldEvents('It was accepted on 22 December, arrived at the destination depot on 29 December and was marked destroyed by customs on 31 December.')!.last).toMatch(/^destroyed or taken away/); expect(toldEvents('The parcel is in transit. The shipping label was destroyed.')!.last).not.toMatch(/destroyed/);
  expect(seasonOf('NBA', Date.UTC(2020, 9, 11))).toBe(2019); expect(seasonOf('NHL', Date.UTC(2020, 8, 28))).toBe(2019); expect(seasonOf('NBA', Date.UTC(2020, 11, 25))).toBe(2020); expect(seasonOf('NBA', Date.UTC(2021, 9, 25))).toBe(2021); expect(seasonOf('MLB', Date.UTC(2020, 9, 11))).toBe(2020);
});
it('turns minutes and words into hours only beside energy and power', () => {
  expect(inHours('1,350 kWh over 90 minutes, IT 750 kW')).toBe('1,350 kWh over 1.5 hours, IT 750 kW'); expect(inHours('7200 kWh over twelve hours, IT 480 kW')).toBe('7200 kWh over 12 hours, IT 480 kW'); expect(inHours('IT 480 kW for 90 minutes')).toBe('IT 480 kW for 90 minutes');
});
it('walks a record with exists', () => {
  const q = "Our receiving gateway evaluates the sole SPF record 'v=spf1 exists:check.example.org -all'. The DNS query for check.example.org returns an A record containing 192.0.2.200. What SPF result applies to a sender at 198.51.100.25?";
  expect(spfExists(q)).toMatchObject({ spf_result: 'pass', dns_lookups: 1 }); expect(spfExists(q.replace('returns an A record containing 192.0.2.200', 'returns no A record'))).toMatchObject({ spf_result: 'fail' }); expect(spfExists(q.replace('returns an A record', 'times out. Another returns an A record'))).toMatchObject({ spf_result: 'temperror' });
  expect(spfExists(q.replace('exists:check.example.org', '-exists:check.example.org'))!.answer).not.toContain('in the world passes'); expect(spfExists(q.replace('returns an A record containing 192.0.2.200', 'returns no answer because of a timeout'))).toBeNull();
  for (const x of [q.replace('exists:check', 'include:x.org exists:check'), q.replace('query for check.example.org', 'query for other.example.org')]) expect(spfExists(x), x).toBeNull();
});
it('takes a forged feed as an attack, and a town with its own standard time as local time', async () => {
  expect(twoLimits('A jewellery auction house requires bidder liveness of at least 0.92 and facial similarity of at least 0.88. The bidder scored 0.97 and 0.93 respectively. Capture quality passed, but the provider detected a forged camera feed. Can bidding privileges be activated automatically?')).toMatchObject({ verdict: 'fail', status: 'attack_reported' });
  const { twoEnds } = await import('../src/reckon.ts'), { readFileSync } = await import('node:fs'), cities = JSON.parse(readFileSync(new URL('../yaml/cities.json', import.meta.url), 'utf8'));
  expect(Object.values(twoEnds('A guided electric scooter tour in Seoul reserves my scooter until 19:35 Korea Standard Time on 1 January 2027 and guarantees the rental price until 19:05 that evening. It is 09:40 UTC and no ticket exists. When must I act to keep both?', cities, Date.parse('2027-01-01T11:00:00Z'))!.minutes_left as Record<string, number>).sort((a, b) => a - b)).toEqual([25, 55]);
});
it('reads wrong spoken digits and a parcel that is held back', () => {
  expect(twoLimits('A self-service tool hire counter requires liveness of at least 0.91, facial similarity of at least 0.89 and a successful randomized spoken-number challenge. Scores were 0.96 and 0.94, image quality passed, but the spoken digits were incorrect. Should equipment be released automatically?')?.verdict ?? 'review').not.toBe('pass');
  expect(toldEvents("It was accepted on 22 December 2026, reached the delivery office on 28 December and was marked temporarily withheld because the recipient's name did not match the mailbox on 31 December.")!.last).toMatch(/^held back/);
});
it('keeps a call on hold and another code apart from the parcel and the challenge', () => {
  expect(toldEvents('My parcel was delivered. Customer service put me on hold. Has it arrived?')!.last).toBe('delivered'); expect(toldEvents('My parcel was put on hold because of bad weather, then delivered. Did it arrive?')!.last).toBe('delivered');
  expect(twoLimits('Liveness and similarity: liveness of at least 0.85, similarity of at least 0.90 and a successful blink challenge. Scores were 0.92 and 0.95. The blink challenge passed. The typed code was wrong during an earlier login. Approve?')?.verdict ?? 'none').not.toBe('fail');
});
it('leaves the quarantine of the receiver out of the parcel', () => { expect(toldEvents('Tracking says delivered. I am in quarantine. Was my parcel delivered?')!.last).toBe('delivered'); expect(toldEvents('It was exported on 28 December and marked awaiting agricultural quarantine clearance on 31 December.')!.last).toMatch(/^waiting for quarantine/); });
it('reads a parcel that is detained for a review', () => { expect(toldEvents('It reached the destination airport on 29 December and was detained for a prohibited contents review on 31 December.')!.last).toMatch(/^held on the way/); });
