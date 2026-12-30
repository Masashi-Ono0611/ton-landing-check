import { describe, expect, it } from 'vitest';
import { boxes, more } from '../src/game.ts';

const g = (hs: number, as: number, extra: string | null) => ({ day: '2026-01-21', home: 'Vancouver Canucks', away: 'Washington Capitals', hs, as, extra });
describe('more about a game', () => {
  it('gives the hockey points, and one for a loss in overtime', () => {
    expect(more('how many points did each team earn, and was it settled in overtime?', g(4, 3, null), 'NHL')).toMatch(/ended in regulation.*Vancouver Canucks 2, Washington Capitals 0/);
    expect(more('points?', g(3, 4, 'OT'), 'NHL')).toMatch(/Washington Capitals 2, Vancouver Canucks 1 \(a loss in overtime/);
    expect(more('points and how decided', g(3, 4, 'SO'), 'NHL')).toMatch(/in a shootout\..*1 \(a loss in a shootout/);
  });
  it('does not take "final score" for a final', () => expect(more('Final score, and the points each side took?', g(3, 4, 'OT'), 'NHL')).toMatch(/Points in the standings/));
  it('gives the margin, and says when the venue is not known', () => { const x = more('Give totals, margin and venue.', g(5, 1, null), 'NHL'); expect(x).toContain('The margin was 4 goals.'); expect(x).toContain('The venue is not on the pages'); expect(more('By how much?', g(3, 2, null), 'MLB')).toContain('1 run.'); });
  it('says nothing that nobody asked', () => { expect(more('Who won?', g(4, 3, null), 'NHL')).toBe(''); expect(more('points', g(1, 1, null), 'soccer')).toMatch(/1 for each team/); });
  it('gives no table points for a cup or a play-off, and claims nothing about innings', () => {
    expect(more('points in the FA Cup final', g(1, 1, 'penalties 5–4'), 'soccer')).toBe(''); expect(more('points in the Stanley Cup', { ...g(3, 4, 'OT'), day: '2025-06-04' }, 'NHL')).toBe(''); expect(more('points', { ...g(3, 4, 'OT'), day: '2025-04-17' }, 'NHL')).toContain('1 (a loss');
    expect(more('Did it go to extra innings?', g(5, 2, null), 'MLB')).toBe(''); expect(more('Did it go to extra innings?', g(5, 2, '11 innings'), 'MLB')).toContain('in extra innings');
  });
  it('reads the ground', () => { const x = boxes('\n{{football box\n|date=6 November 2021\n|team1=[[Bordeaux]]\n|team2=[[PSG]]\n|score=2–3\n|stadium=[[Matmut Atlantique]]\n}}')[0]!; expect(x.place).toBe('Matmut Atlantique'); expect(more('score and ground', x, 'soccer')).toBe('It was played at Matmut Atlantique. '); });
});
