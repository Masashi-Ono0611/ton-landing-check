import { describe, expect, it } from 'vitest';
import { liveness } from '../src/liveness.ts';
import { lock, stamps } from '../src/lock.ts';

const now = Date.UTC(2026, 11, 30, 3, 30), at = (question: string) => lock({ question }, now), is = (question: string) => liveness({ question }, now);
describe('/lock', () => {
  it('counts the end of a hold in one time zone', () => {
    expect(new Date(stamps('December 28, 2026 at 6 PM PST', now)[0]!.at).toISOString()).toBe('2026-12-29T02:00:00.000Z');
    expect(at('A 24-hour hold was placed on 2026-12-29 at 14:00 UTC at $420, and it is now $465. JFK-LHR.')).toMatchObject({ status: 'held', locked: true, price: 420, route: 'JFK-LHR', expires_at: '2026-12-30T14:00:00.000Z' });
    expect(at('A 24-hour hold on SFO to NRT was made on December 28, 2026 at 6 PM PST for $812.')).toMatchObject({ status: 'expired', locked: false }); expect(at('Held for 72 hours, created 80 hours ago.')).toMatchObject({ status: 'expired' });
    expect(at('The hold expires December 30. Is AMS-BCN still locked?')).toMatchObject({ status: 'unclear_end', locked: null });
  });
  it('does not take the word for the fact', () => {
    expect(at('E-ticket not issued. Payment declined. No hold.')).toMatchObject({ locked: false }); expect(at('Ticket issued. Price dropped.')).toMatchObject({ locked: true });
    expect(at('Fare held until 2026-12-30T12:00:59Z. Now 2026-12-30T12:00:10Z.')).toMatchObject({ status: 'unclear_end', locked: null }); expect(at('Fare held from 2026-12-31T09:00Z until 2026-12-31T12:00Z. Now 2026-12-30T12:00Z.')).toMatchObject({ status: 'not_started', locked: false });
  });
  it('tells a ticket from a seat, and knows nothing from a code alone', () => {
    expect(at('Paris to Milan, e-ticket number 0572301234567 issued.')).toMatchObject({ status: 'ticketed', locked: true }); expect(at('PNR ABC123 shows status HK1, not ticketed.')).toMatchObject({ status: 'seat_only', locked: false }); expect(at('My seat is waitlisted.')).toMatchObject({ locked: false });
    for (const q of ['Booking reference X7K2QP: is the fare locked?', 'Has the reservation K9TT4L been cancelled?', 'I saw a $199 fare from Boston to Miami. Is it locked in?', 'Is the Tokyo to Osaka fare locked for January 5?']) expect(at(q)).toMatchObject({ status: 'not_known', locked: null }); expect(() => at(' ')).toThrow();
  });
});
describe('/lock, wider questions', () => {
  it('says what a status code means', () => { const a = at('A flight itinerary shows status `WL (Waitlisted)` vs `HK (Holding Confirmed)`. Does `WL` mean the passenger has a locked confirmed seat?'); expect(a).toMatchObject({ status: 'not_locked', locked: false }); expect(a.answer).toMatch(/^No: WL .*HK \(holding confirmed\)/s); });
  it('counts the time of a transfer', () => {
    expect(at('Verify Italian intermodal transfer lock: Long-haul arrival into Rome Fiumicino (FCO) at 08:30, train from Roma Termini at 09:50 (80 min total, non-refundable Super Economy fare, non-EU passport with checked bags)')).toMatchObject({ status: 'not_enough_time', locked: false, minutes_between: 80 });
    expect(at('Check overnight airport transit lock: arriving at T3 (low-cost terminal) at 23:15 and departing 06:00 next morning on separate tickets.')).toMatchObject({ status: 'overnight', locked: false, minutes_between: 405 });
  });
  it('reads hours with am and pm, hours with minutes, and one ticket', () => {
    expect(at('Connection on one ticket from 12:50 PM to 1:10 PM.')).toMatchObject({ minutes_between: 20, status: 'not_enough_time' }); expect(at('Connection on one ticket, 1 hour 30 minutes.')).toMatchObject({ minutes_between: 90, status: 'covered', locked: true });
    const a = at('Flight to train connection at FCO on one ticket, 180 minutes.'); expect(a).toMatchObject({ locked: true }); expect(a.answer).not.toContain('separate contracts'); expect(at('What does BA mean by HK?').answer).toContain('HK (holding confirmed)');
    // A hold that "lasts" some hours from a given start has an end. The length of a flight is not the length of a hold.
    expect(lock({ question: 'My hold was made on 30 December 2026 at 18:00 UTC and lasts 72 hours. Until when is it valid?' }, Date.UTC(2026, 11, 31, 4))).toMatchObject({ status: 'held', locked: true, expires_at: '2027-01-02T18:00:00.000Z' });
    expect(lock({ question: 'The hold was placed on 28 December 2026 at 09:00 UTC and lasts 48 hours. Is it valid?' }, Date.UTC(2026, 11, 31, 4))).toMatchObject({ status: 'expired', locked: false, expires_at: '2026-12-30T09:00:00.000Z' });
    expect(at('My hold was made 4 hours ago and lasts 24 hours, but the tour lasts 2 hours.')).toMatchObject({ status: 'held' }); expect(at('My hold was made 4 hours ago and does not last 24 hours.').status).not.toBe('held');
    expect(at('My fare lock lasts 24 hours. Is it valid?')).toMatchObject({ status: 'not_known', expires_at: null }); expect(String(at('I hold a seat on a flight that lasts 3 hours. Is the fare locked?').answer)).not.toMatch(/3 hours/);
    expect(lock({ question: 'Fare held until 10:00 JST.' }, Date.UTC(2026, 11, 30, 16))).toMatchObject({ status: 'held', expires_at: '2026-12-31T01:00:00.000Z' });
  });
  it('takes an hour without a day as the day of the question', () => { expect(at('Status: HELD, place reserved at $389 until 18:00 GMT.')).toMatchObject({ status: 'held', locked: true, expires_at: '2026-12-30T18:00:00.000Z' }); expect(at('EZG6CQ. Valid or lapsed?')).toMatchObject({ status: 'not_known', route: 'EZG6CQ' }); });
});
describe('/liveness', () => {
  it('explains, and takes no question for a session', () => {
    for (const [q, word] of [["Why does relying solely on a predictable 'blink once' prompt fail?", 'random challenge'], ['In KYC identity verification, what is the distinction between 1:1 facial verification (face matching) and 1:N facial identification (deduplication)?', 'gallery'], ['Explain why `biometric liveness pass` does not prove `account holder authorization` (e.g., coercion).', 'coerced'], ['A supplied retention policy stores raw selfie videos indefinitely without encryption. What flaw must be flagged?', 'Articles 5']] as const) { const a = is(q); expect(a).toMatchObject({ status: 'explained', live: null }); expect(a.answer).toContain(word); }
    expect(is('Selfie shows screen-bezel glare, moiré pixel-grid interference, and zero parallax depth shift.')).toMatchObject({ live: false, verdict: 'fail' }); expect(is('Liveness 0.99, face match 0.99, no parallax errors.')).toMatchObject({ verdict: 'pass' }); expect(is('How large is the file in this record? id_14/126.MOV, size 20515116 bytes, container QuickTime MOV.').answer).toContain('20,515,116 bytes');
  });
  it('judges each number against its own limit', () => {
    expect(is('Liveness score 0.97 (threshold 0.90), face match 0.62 (threshold 0.80).')).toMatchObject({ live: true, face_match: false, verdict: 'fail' }); expect(is('Liveness: 92/100, face match: 88/100, threshold 85 for both.')).toMatchObject({ live: true, liveness_score: 0.92, face_match: true, verdict: 'pass' });
    expect(is('Spoof score 0.03, threshold 0.5. Face match 0.95, threshold 0.8. No moire, no mask detected.')).toMatchObject({ live: true, verdict: 'pass', signs: [] });
  });
  it('reads a limit on the scale of its score, and a spoof score beside the liveness score', () => {
    expect(is('Liveness did not pass. Face match passed.')).toMatchObject({ live: false, verdict: 'fail' }); expect(is('Deepfake probability 1% (threshold 10%). Face match passed.')).toMatchObject({ live: true, verdict: 'pass', signs: [] });
    expect(is('Liveness 7/10 (threshold 8/10). Face match passed.')).toMatchObject({ live: false, verdict: 'fail' }); expect(is('Liveness 99% (threshold 90%). Face match passed. Spoof probability 98% (threshold 5%).')).toMatchObject({ live: false, verdict: 'fail' });
  });
  it('lets one sign of an attack weigh more than a high score, and never takes silence for a pass', () => {
    expect(is('Liveness score 0.98 and face match 96%, but the device used a virtual camera.')).toMatchObject({ live: false, verdict: 'fail' }); expect(is('Face match 99%. No liveness check was run.')).toMatchObject({ live: null, verdict: 'review' });
    expect(is('Did liveness session LV-20491 pass?')).toMatchObject({ status: 'not_known', live: null }); expect(is('Can a deepfake pass a liveness check?')).toMatchObject({ status: 'explained', live: null }); expect(is('Liveness passed, face match passed, but the passport expired.')).toMatchObject({ verdict: 'fail' });
  });
  it('keeps to the words that it was given', () => {
    const a = (question: string) => String(liveness({ question }).answer);
    expect(a('No replay detected. Screen glare detected.')).not.toMatch(/"replay"/i); expect(a('Camera injection detected.')).not.toContain('presentation attack'); expect(a('Liveness passed. Face match failed. No blink.')).toMatch(/face match: failed/); expect(a('What is the BIPA retention deadline?')).toContain('3 years'); expect(a('What is the difference between active liveness and face matching?')).toMatch(/Active liveness.*face match/s);
    expect(String(lock({ question: 'Overnight transfer 23:15 to 06:00 on separate tickets, carry-on only, already checked in online.' }).answer)).not.toContain('collect the bags'); expect(String(lock({ question: 'What does WL vs KL mean?' }).answer)).toContain('HK or KL');
  });
});
