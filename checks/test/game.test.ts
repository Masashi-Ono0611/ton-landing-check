import { afterEach, describe, expect, it, vi } from 'vitest';
import { ofCup } from '../src/matches.ts';
import { boxes, final, game, isTeam, seasonOf, table, teamsIn } from '../src/game.ts';

const now = Date.UTC(2026, 11, 29, 12), names = (s: string) => teamsIn(s).map((t) => t.name), team = (s: string) => teamsIn(s)[0]!;
afterEach(() => { vi.unstubAllGlobals(); });
const nba = (rows: string) => `== Game log ==\n=== Preseason ===\n{{NBA game log start|x|preseason=yes}}\n|- {{Game-won}}\n| 1\n| October 5\n| [[2026–27 Boston Celtics season|Boston]]\n| {{NBA game|id=1|pf=99|pa=90}}\n| a\n=== Regular season ===\n{{NBA game log start|x}}\n${rows}\n|- \n| 40\n| January 9\n| [[2026–27 Boston Celtics season|Boston]]\n| \n| –\n{{NBA game log end}}\n`;
const LAL = nba('|- {{Game-lost}}\n| 9\n| December 3\n| @ [[2026–27 Boston Celtics season|Boston]]\n| {{NBA game|id=2|pf=101|pa=110|ot=1}}\n| b'), bos = (pf: number) => nba(`|- {{Game-won}}\n| 9\n| December 3\n| [[2026–27 Los Angeles Lakers season|L.A. Lakers]]\n| {{NBA game|id=2|pf=${pf}|pa=101|ot=1}}\n| b`);
const pages = (p: Record<string, string>) => vi.stubGlobal('fetch', async (u: string) => Response.json({ query: { pages: Object.entries(p).filter(([t]) => (new URL(String(u)).searchParams.get('titles') ?? '').split('|').includes(t)).map(([title, content]) => ({ title, revisions: [{ slots: { main: { content } } }] })) } }));

describe('/game', () => {
  it('finds the teams of a question', () => {
    expect(names('Lakers vs Celtics')).toEqual(['Los Angeles Lakers', 'Boston Celtics']); expect(names('Rangers vs Bruins')).toEqual(['New York Rangers', 'Boston Bruins']); expect(names('Rangers vs Dodgers')).toEqual(['Texas Rangers', 'Los Angeles Dodgers']);
    expect(names('Lakers at Boston')).toEqual(['Los Angeles Lakers', 'Boston Celtics']); expect(names('Man City v Spurs, Premier League')).toEqual(['Manchester City', 'Tottenham Hotspur']); expect(names('AC Milan vs Inter')).toEqual(['AC Milan', 'Inter Milan']); expect(names('Los Angeles Lakers')).toEqual(['Los Angeles Lakers']); expect(names('Los Angeles Lakers at Los Angeles Clippers')).toEqual(['Los Angeles Lakers', 'Los Angeles Clippers']); expect(names('Who won the chess game?')).toEqual([]);
    expect(isTeam('NY Islanders', team('Islanders'))).toBe(true); expect(isTeam('New Jersey', team('Islanders'))).toBe(false); expect(seasonOf('NFL', Date.UTC(2027, 0, 5))).toBe(2026); expect(seasonOf('NBA', now)).toBe(2026);
  });
  it('reads the tables of the four leagues', () => {
    expect(table(LAL, team('Lakers'), 2026)).toMatchObject([{ day: '2026-12-03', home: 'Boston Celtics', away: 'Los Angeles Lakers', hs: 110, as: 101, extra: 'OT' }]);
    const h = '\n{| x\n|- {{Game-lost}}\n| 35 || December 19 || Boston || 2–5 || [[2026–27 New Jersey Devils season|New Jersey]] || OT || DiPietro || 16,514 || 19–15–1\n|}'; expect(table(h, team('Bruins'), 2026)).toMatchObject([{ day: '2026-12-19', away: 'Boston', home: 'New Jersey Devils', as: 2, hs: 5, extra: 'OT' }]);
    const m = '\n|-style="background:#ffbbbb;"\n| 12 || April 8 || @ [[2026 Toronto Blue Jays season|Blue Jays]] ||  L  3–4 || x || y || — || 37,766 || 9–3\n|}'; expect(table(m, team('Dodgers'), 2026)).toMatchObject([{ day: '2026-04-08', home: 'Toronto Blue Jays', hs: 4, as: 3 }]);
    const f = "\n|- {{Game-lost}}\n! [[#Week 14|14]]\n| December 13\n| 1:25{{nbsp}}p.m.\n| at '''[[2026 San Francisco 49ers season|San Francisco 49ers]]'''\n| '''L''' 12–27\n| 7–6\n|}"; expect(table(f, team('Rams'), 2026)).toMatchObject([{ day: '2026-12-13', home: 'San Francisco 49ers', hs: 27, as: 12 }]);
  });
  it('does not take the record of a season for a score, and reads "Atlanta"', () => {
    const row = (score: string) => `\n{{NBA game log start|x}}\n|-\n| 5\n| December 10\n| [[2026–27 Atlanta Hawks season|Atlanta]]\n| ${score}\n| \n| 42–20\n{{NBA game log end}}`;
    expect(table(row(''), team('Lakers'), 2026)).toEqual([]); expect(table(row('{{NBA game|id=1|pf=110|pa=105}}'), team('Lakers'), 2026)).toMatchObject([{ home: 'Los Angeles Lakers', away: 'Atlanta Hawks', hs: 110, as: 105 }]);
  });
  it('compares penalties, and two games on one day', async () => {
    const box = (d: string, s: string, p = '') => `{{Football box\n| date = ${d}\n| team1 = Arsenal\n| score = ${s}\n| penaltyscore = ${p}\n| team2 = Chelsea\n}}\n`, A = '2026–27 Arsenal F.C. season', C = '2026–27 Chelsea F.C. season', q = { game: 'Arsenal vs Chelsea' };
    pages({ [A]: box('1 December 2026', '1–1', '5–4'), [C]: box('1 December 2026', '1–1', '4–5') }); expect(await game(q, now)).toMatchObject({ status: 'pages_differ', winner: null });
    pages({ [A]: box('1 December 2026', '1–1', '5–4'), [C]: box('1 December 2026', '1–1', '5–4') }); expect(await game(q, now)).toMatchObject({ status: 'final', winner: 'Arsenal' });
    pages({ [A]: box('1 December 2026', '1–0') + box('1 December 2026', '2–3'), [C]: box('1 December 2026', '2–3') + box('1 December 2026', '1–0') }); expect(await game(q, now)).toMatchObject({ status: 'final', answer: expect.stringContaining('Other games') });
    pages({ [A]: box('28 December 2026', '1–0') + box('29 December 2026', '2–3'), [C]: '' }); expect(await game({ game: 'Arsenal vs Chelsea yesterday' }, now)).toMatchObject({ date: '2026-12-28' });
    expect(final('F', '\n| team1 = A\n| team2 = B\n| team1score = 1\n| team2score = 1\n| penaltyscore = 5–4\n| date = 1 May 2026\n')).toMatchObject({ extra: 'penalties 5–4' });
  });
  it('takes the first name as the home team when no day is named', async () => {
    const box = (day: string, h: string, a: string, x: string) => `\n{{football box\n|date=${day}\n|team1=[[${h}]]\n|team2=[[${a}]]\n|score=${x}\n}}`, H = 'Hamburger SV', K = '1. FC Köln', page = box('7 February 2016', H, K, '1–1') + box('9 April 2016', K, H, '2–0'), now = Date.parse('2016-05-20T00:00:00Z');
    pages({ '2015–16 Hamburger SV season': page, '2015–16 1. FC Köln season': page });
    expect(await game({ game: 'Hamburger SV v 1. FC Köln' }, now)).toMatchObject({ status: 'final', date: '2016-02-07', home_score: 1 });
    expect((await game({ game: 'latest result Hamburger SV v 1. FC Köln' }, now)).date).toBe('2016-04-09');
  });
  it('reads football boxes and finals', () => {
    expect(boxes('{{Football box collapsible\n| date = 31 August 2026\n| team1 = [[Aston Villa F.C.|Aston Villa]]\n| score = 0–1\n| team2 = Arsenal\n}}\n{{Football box\n| date = 9 January 2027\n| team1 = Arsenal\n| score = \n| team2 = Leeds\n}}')).toEqual([{ day: '2026-08-31', home: 'Aston Villa', away: 'Arsenal', hs: 0, as: 1, extra: null }]);
    expect(final('X', '{{Infobox NFL game\n| visitor = [[a|Seattle Seahawks]]\n| home = [[b|New England Patriots]]\n| visitor_qtr1 = 3\n| visitor_qtr2 = 6\n| visitor_qtr3 = 3\n| visitor_qtr4 = 17\n| home_qtr1 = 0\n| home_qtr2 = 0\n| home_qtr3 = 0\n| home_qtr4 = 13\n| date = February 8, 2026\n}}')).toMatchObject({ away: 'Seattle Seahawks', as: 29, hs: 13 });
  });
  it('compares both pages, and gives no score when they differ', async () => {
    const L = '2026–27 Los Angeles Lakers season', B = '2026–27 Boston Celtics season';
    pages({ [L]: LAL, [B]: bos(110) }); expect(await game({ game: 'Lakers vs Celtics December 3 2026' }, now)).toMatchObject({ status: 'final', winner: 'Boston Celtics', home_score: 110, away_score: 101, answer: expect.stringContaining('pages of both teams') });
    pages({ [L]: LAL, [B]: bos(112) }); expect(await game({ game: 'Lakers vs Celtics December 3 2026' }, now)).toMatchObject({ status: 'scores_differ', winner: 'Boston Celtics', home_score: null, away_score: null });
    pages({ [L]: LAL, [B]: bos(99) }); expect(await game({ game: 'Lakers vs Celtics December 3 2026' }, now)).toMatchObject({ status: 'pages_differ', winner: null, home_score: null });
  });
  it('names a football game that is one or two days off, and says so', async () => {
    const page = '\n{{football box\n|date=7 February 2016\n|team1=[[Hamburger SV]]\n|team2=[[1. FC Köln]]\n|score=1–1\n}}', both = { '2015–16 Hamburger SV season': page, '2015–16 1. FC Köln season': page };
    pages(both); expect(await game({ game: 'Hamburger SV v 1. FC Köln on February 5, 2016' }, now)).toMatchObject({ status: 'other_day', winner: null, home_score: 1, away_score: 1, date: '2016-02-07', answer: expect.stringContaining('two days after the date in the question') });
    const by = (h: string, a: string, x: string) => `\n{{football box\n|date=7 February 2016\n|team1=[[${h}]]\n|team2=[[${a}]]\n|score=${x}\n}}`, H = 'Hamburger SV', K = '1. FC Köln', ask = (a: string, b: string, day: string) => { pages({ '2015–16 Hamburger SV season': a, '2015–16 1. FC Köln season': b }); return game({ game: `Hamburger SV v 1. FC Köln on February ${day}, 2016` }, now); };
    expect(await ask(by(H, K, '2–1'), by(K, H, '2–1'), '5')).toMatchObject({ status: 'no_game_then', winner: null });
    expect((await ask(by(H, K, '2–1'), by(K, H, '1–2'), '7')).answer).toContain('Both give 2-1, but they do not agree on the home team');
    pages(both); const far = await game({ game: 'Hamburger SV v 1. FC Köln on February 1, 2016' }, now); expect(far).toMatchObject({ status: 'no_game_then', winner: null, home_score: null }); expect(far.answer).toContain('drew 1-1 on 2016-02-07');
  });
  it('gives no score for a game that is not there', async () => {
    pages({ '2026–27 Los Angeles Lakers season': LAL }); expect(await game({ game: 'Lakers vs Celtics December 9 2026' }, now)).toMatchObject({ status: 'no_game_then', winner: null }); expect(await game({ game: 'Lakers vs Zorbia' }, now)).toMatchObject({ status: 'not_found' }); expect(await game({ game: 'the chess game' }, now)).toMatchObject({ status: 'not_known', winner: null });
  });
});
describe('a pair that only the table of the league holds', () => {
  it('gives the score and says that the day is not known', async () => {
    pages({ '2026–27 Super League Greece': '|name_ARIS= [[Aris Thessaloniki F.C.|Aris]]\n|name_AST = [[Asteras Tripolis F.C.|Asteras Tripolis]]\n|match_ARIS_AST=2–1\n' });
    const r = await game({ game: 'Aris Saloniki against Asteras Tripolis' }, Date.parse('2026-12-30T00:00:00Z')); expect(r).toMatchObject({ status: 'final', home_team: 'Aris', home_score: 2, away_score: 1, winner: 'Aris', date: null }); expect(r.answer).toContain('holds no day');
    pages({ '2026–27 Super League Greece': '|name_ARIS= [[Aris]]\n|name_AST = [[Asteras Tripolis]]\n|match_AST_ARIS=0–1\n' });
    expect((await game({ game: 'Aris hosted Asteras Tripolis' }, Date.parse('2026-12-30T00:00:00Z'))).status).toBe('not_found'); expect((await game({ game: 'latest Aris v Asteras Tripolis' }, Date.parse('2026-12-30T00:00:00Z'))).status).toBe('not_found');
  });
});
describe('the league and the side that the question names', () => {
  it('are read from the question', () => { const m = (cup: string) => ({ cup }) as never; expect(ofCup([m('Primera División de España 2023/24'), m('UEFA Champions League')], 'La Liga 2024')).toHaveLength(1); expect(ofCup([m('Primera División de España 2023/24')], 'La Liga 2: A v B')).toHaveLength(1); });
  const rows = ['2025-02-23\tKöln\tFortuna Düsseldorf\t1\t1\t\tDeutsche 2. Bundesliga 2024/25\t\t', '2020-05-24\tKöln\tFortuna Düsseldorf\t2\t2\t\tDeutsche Bundesliga 2019/20\t\t', '2019-11-03\tFortuna Düsseldorf\tKöln\t2\t0\t\tDeutsche Bundesliga 2019/20\t\t'].join('\n'), files = async (n: string) => (/c-/.test(n) ? rows : null), ask = (q: string) => game({ game: q }, now, files);
  it('choose the game', async () => {
    pages({});
    expect(await ask('Who won the Bundesliga (Germany) match Fortuna Düsseldorf v 1. FC Köln, and by what score (home goals first)?')).toMatchObject({ home_team: 'Fortuna Düsseldorf', home_score: 2, away_score: 0, date: '2019-11-03' });
    expect(await ask('Bundesliga: Fortuna Düsseldorf v 1. FC Köln')).toMatchObject({ date: '2020-05-24' }); expect(await ask('2. Bundesliga: Fortuna Düsseldorf v 1. FC Köln')).toMatchObject({ date: '2025-02-23' }); expect(await ask('Fortuna Düsseldorf v 1. FC Köln')).toMatchObject({ date: '2025-02-23' });
  });
});
