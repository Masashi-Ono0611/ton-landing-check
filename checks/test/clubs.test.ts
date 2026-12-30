import { describe, expect, it } from 'vitest';
import { teamsIn } from '../src/game.ts';

const names = (t: string) => teamsIn(t).map((x) => x.name);
describe('clubs of the network questions', () => {
  it('knows clubs of the second leagues and the full names', () => {
    expect(names('what was the result of Oxford United FC against Sheffield Wednesday FC?')).toEqual(['Oxford United', 'Sheffield Wednesday']);
    expect(names('Olympique Lyonnais visited AS Monaco FC.')).toEqual(['Lyon', 'Monaco']);
    expect(names('1. FC Heidenheim hosted Holstein Kiel')).toEqual(['Heidenheim', 'Holstein Kiel']);
  });
  it('reads "Wolves" by the other team', () => {
    expect(names('Wolves vs Burnley')).toEqual(['Wolverhampton Wanderers', 'Burnley']);
    expect(names('Wolves vs Lakers')).toEqual(['Minnesota Timberwolves', 'Los Angeles Lakers']);
  });
  it('takes no city for a club', () => { expect(names('In Birmingham, did Aston Villa beat Arsenal?')).toEqual(['Aston Villa', 'Arsenal']); });
  it('takes no plain word for a club', () => { expect(names('A nice lens for reading angers nobody')).toEqual([]); });
});
