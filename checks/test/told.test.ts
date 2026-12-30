import { describe, expect, it } from 'vitest';
import { basket } from '../src/basket.ts';
import { yesOrNo } from '../src/game.ts';
import { ports } from '../src/ports.ts';
import { stated } from '../src/vessel.ts';

describe('facts that stand in the question', () => {
  it('adds a shop order up again', () => {
    expect(basket('A shop order lists 3 mugs at $12.50 each, a 10% discount, and 8% tax on the discounted price. The card was charged $36.45.')).toMatchObject({ check: 'match', computed_total: 36.45 });
    expect(basket('Invoice: 2 chairs at EUR 80, shipping EUR 15, total EUR 185.')).toMatchObject({ check: 'mismatch', computed_total: 175 });
    expect(basket('Order: 1x Bag ($300) + 1x Stand ($50), total $350.00. Ledger: duplicate charge, two charges of $350.00 each.')).toMatchObject({ check: 'mismatch', answer: expect.stringContaining('same charge twice') });
    expect(basket('invoice shows [1x$120 + ship $15 = $135.00], payment log shows [auth $145.00 pending]')?.discrepancies).toHaveLength(2); expect(basket('Did the shop get my money?')).toBeNull();
    const c = (t: string) => basket(t)?.check; expect(c('1 x Bag @ $100; 100% discount; total $100')).toBe('mismatch'); expect(c('1 x Bag @ $100; paid $100, shipping $10')).toBe('mismatch'); expect(c('1 x Bag @ $100; paid €100')).toBe('mismatch'); expect(c('1 x Bag @ $100; authorized $100; capture scheduled tomorrow')).toBe('mismatch'); expect(c('1 x Bag @ $100; settled $100; settled $100')).toBe('mismatch'); expect(c('1 x Bag @ $100; paid $60; paid $40')).toBe('match');
    expect(c('1 x bag at $100; Two payments: paid $40; paid $60.')).toBe('match'); expect(c('1 x bag at $100; I have not paid $100 yet.')).toBe('mismatch'); expect(c('1 x bag at $100; Paid $100. Shipping pending.')).toBe('match'); expect(c('1 x bag at $100; Charged $100 and charged $100.')).toBe('mismatch'); expect(c('1 x bag at $100; Paid $100. Was I charged twice?')).toBe('match');
  });
  it('reads the report of a ship and tells its age and the way left', () => {
    const own = { status: 'out_of_range', answer: '' }, a = stated('AIS 2026-11-24 09:17 UTC position 3.84,43.579, speed 9.8 kn, heading 334 degrees, declared destination Lagos (6.52,3.37); query time 2026-11-24 09:29 UTC.', own)!;
    expect(a).toMatchObject({ destination: 'Lagos', speed_knots: 9.8, latitude: 3.84, age_seconds: 720 }); expect(a.answer).toContain('2409 nautical miles');
    expect(stated('She reports 45 knots with a limit of 24 knots. Is the report right?', own)?.answer).toMatch(/^No, the report is not plausible/); expect(stated('Maximum speed 12 knots; SOG 18 knots. Is it within the limit?', own)?.answer).toMatch(/^No/); expect(stated('Where is the Finnmaid now?', own)).toBeNull();
  });
  it('answers the words of the question first', async () => {
    expect((await ports({ question: 'Name the biggest risk of this scan: 22/tcp open ssh 2375/tcp open docker' })).answer).toMatch(/^The biggest risk is Docker API/);
    const g = { status: 'final', winner: 'Holstein Kiel', home_team: 'Union Berlin', away_team: 'Holstein Kiel', home_score: 0, away_score: 1, answer: 'x' }, say = (q: string, a: object = g) => yesOrNo(a as typeof g, q).answer;
    expect(say('Did Holstein Kiel win when 1. FC Union Berlin hosted them?')).toBe('Yes: x'); expect(say('Did Union Berlin beat Kiel?')).toBe('No: x'); expect(say('Did Union Berlin lose to Kiel?')).toBe('Yes: x'); expect(say('Who won?')).toBe('x'); expect(say('Did Holstein Kiel win by two goals?')).toBe('x'); expect(say('Did Union Berlin and Holstein Kiel draw?')).toBe('No: x'); expect(say('Did Union Berlin lose?', { ...g, winner: null })).toBe('No: x');
  });
});
