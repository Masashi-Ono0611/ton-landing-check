import { afterEach, describe, expect, it, vi } from 'vitest';
import { bet, claim, deadline, election, event, valueAt } from '../src/event.ts';
import { COINS } from '../src/price.ts';

const now = Date.UTC(2026, 11, 29, 12), T0 = 1_700_000_000, ask = async () => { throw new Error('no model in this test'); };
afterEach(() => { vi.unstubAllGlobals(); });
/** A feed with 5000 rounds, one each 60 s and some with a gap. The price is the number of the round. */
const PHASE = 3n << 64n, times = Array.from({ length: 5000 }, (_, i) => T0 + i * 60 + (i > 3000 ? 7000 : 0) + (i % 7) * 5), hex = (n: bigint) => n.toString(16).padStart(64, '0');
const round = (n: number) => `0x${hex(PHASE | BigInt(n))}${hex(BigInt(n) * 100_000_000n)}${hex(0n)}${hex(BigInt(times[n - 1]!))}${hex(0n)}`; let calls = 0;
const call = (async (_c: unknown, _m: string, [{ data }]: [{ data: string }]) => { calls++; return data === '0xfeaf968c' ? round(5000) : round(Number(BigInt(`0x${data.slice(10)}`) & 0xffffffffffffffffn)); }) as unknown as Parameters<typeof valueAt>[2];

describe('/event', () => {
  it('finds the round of a moment in an oracle, with few reads', async () => {
    for (const n of [1, 2, 777, 3000, 3001, 3002, 4998, 4999]) { calls = 0; expect(await valueAt(COINS.BTC!, times[n - 1]!, call)).toMatchObject({ value: n }); expect(await valueAt(COINS.BTC!, times[n]! - 1, call)).toMatchObject({ value: n }); expect(calls).toBeLessThan(80); }
    expect(await valueAt(COINS.BTC!, T0 - 1, call)).toBeNull(); expect(await valueAt(COINS.BTC!, times[4999]! + 9, call)).toMatchObject({ value: 5000 });
  });
  it('settles a move up or down as a yes or a no', async () => {
    const serve = (price: (n: number) => bigint) => vi.stubGlobal('fetch', async (_u: string, i: { body: string }) => { const { id, params } = JSON.parse(i.body), d = params[0].data as string, n = d === '0xfeaf968c' ? 5000 : Number(BigInt(`0x${d.slice(10)}`) & 0xffffffffffffffffn); return Response.json({ jsonrpc: '2.0', id, result: `0x${hex(PHASE | BigInt(n))}${hex(price(n))}${hex(0n)}${hex(BigInt(times[n - 1] ?? 0))}${hex(0n)}` }); }), move = (q: string) => event({ event: `${q} - November 16, 2023, 1PM-2PM UTC` }, ask, now);
    serve((n) => 10_000_000_000n - BigInt(n) * 1_000_000n);
    expect(await move('Bitcoin Up or Down')).toMatchObject({ outcome: 'no', resolved_yes: false, winner: 'Down', status: 'resolved' }); expect(await move('Did Down win? Bitcoin Up or Down')).toMatchObject({ outcome: 'yes', resolved_yes: true, winner: 'Down' }); expect(await move('Did Down lose? Bitcoin Up or Down')).toMatchObject({ outcome: 'no', winner: 'Down' }); expect(await move('Did Up lose? Bitcoin Up or Down')).toMatchObject({ outcome: 'yes' });
    serve((n) => 10_000_000_000n + BigInt(n) * 1_000_000n); expect(await move('Bitcoin Up or Down')).toMatchObject({ outcome: 'yes', resolved_yes: true, winner: 'Up' });
    serve((n) => 10_000_000_000n + BigInt(n)); expect(await move('Bitcoin Up or Down')).toMatchObject({ outcome: 'unresolved', resolved_yes: null, winner: null });
  });
  it('knows that the last day of a question has not come', () => {
    const at = (t: string) => deadline(t, now);
    expect(at('Will SpaceX land humans on Mars before 2030?')).toBe('2029-12-31'); expect(at('Will it launch by June 2027?')).toBe('2027-06-30'); expect(at('Did it happen by the end of 2026?')).toBe('2026-12-31'); expect(at('Will it rain on 5 January 2027?')).toBe('2027-01-05'); expect(at('Will it ship before January 1, 2027?')).toBe('2026-12-31'); expect(at('Will it launch before the end of 2027?')).toBe('2027-12-31'); expect(at('Will it ship by Sept. 3, 2027?')).toBe('2027-09-03');
    for (const t of ['Did Argentina win the 2022 FIFA World Cup?', 'Did it launch before 2025?', 'Did it happen on 28 December 2026?', 'Who won the 2025-26 title?', 'Did it reach 2030 points?', 'Did it announce its marketing 2030 strategy?', 'Will it launch on February 30, 2027?']) expect(at(t)).toBeNull();
  });
  it('reads a question about a price', () => {
    expect(bet('Did BTC close above $90,000 on 2026-12-25?', now)).toEqual({ coin: 'BTC', up: true, equal: false, level: 90_000, at: Date.UTC(2026, 11, 25, 23, 59, 59) / 1000, touch: false, from: null, past: true, not: false });
    expect(bet('Was BTC above $100k today at 12:00 UTC?', now - 3 * 3_600_000)).toMatchObject({ at: Date.UTC(2026, 11, 29, 12) / 1000 }); expect(bet('Was BTC above $100k on 2026-12-25 at 3:00 PM UTC?', now)).toMatchObject({ at: Date.UTC(2026, 11, 25, 15) / 1000 }); expect(bet('BTC above $100k on 2026-12-25 at 12 am?', now)).toMatchObject({ at: Date.UTC(2026, 11, 25) / 1000 });
    expect(bet('Did BTC not close above $1 on 2026-12-25?', now)).toMatchObject({ not: true });
    expect(bet('Will ether be at or below 3.5k at 12:30 UTC on December 20, 2026?', now)).toMatchObject({ coin: 'ETH', up: false, equal: true, level: 3500, at: Date.UTC(2026, 11, 20, 12, 30) / 1000 });
    expect(bet('Did bitcoin hit $150k this month?', now)).toMatchObject({ touch: true, at: null }); expect(bet('Did BTC close above $1 on 2027-01-05?', now)).toMatchObject({ at: Date.UTC(2027, 0, 5, 23, 59, 59) / 1000 }); expect(bet('Did the Rams win over 10 games?', now)).toBeNull();
  });
  it('uses the price of today only for a period that holds today', async () => {
    const feed = `0x${hex(PHASE | 5n)}${hex(110_000n * 100_000_000n)}${hex(0n)}${hex(BigInt(now / 1000 - 30))}${hex(0n)}`; vi.stubGlobal('fetch', async () => Response.json({ jsonrpc: '2.0', id: 1, result: feed }));
    expect(await event({ event: 'Did BTC exceed $100k during January 2024?' }, ask, now)).toMatchObject({ outcome: 'unresolved', resolved_yes: null }); expect(await event({ event: 'Did BTC hit $100k this month?' }, ask, now)).toMatchObject({ outcome: 'yes' }); expect(await event({ event: 'Did BTC hit $150k this month?' }, ask, now)).toMatchObject({ outcome: 'unresolved' });
    expect(await event({ event: 'Was BTC not above $100k?' }, ask, now)).toMatchObject({ outcome: 'no', resolved_yes: false });
  });
  it('says not yet for a day to come', async () => { expect(await event({ event: 'Did BTC close above $1 on 2027-01-05?' }, ask, now)).toMatchObject({ outcome: 'unresolved', resolved_yes: null, status: 'not_yet' }); });
  it('turns a winner into YES or NO', () => {
    const s = ['Zohran Mamdani', 'Andrew Cuomo']; expect(claim('Did Mamdani beat Cuomo?', s, s[0]!)).toBe(true); expect(claim('Did Andrew Cuomo win?', s, s[0]!)).toBe(false); expect(claim('Did Cuomo lose?', s, s[0]!)).toBe(true); expect(claim('Who won, Cuomo or Mamdani?', s, s[0]!)).toBeNull(); expect(claim('Did Mamdani win by more than 5 points?', s, s[0]!)).toBeNull();
  });
  it('reads the table of an election', () => {
    const e = election("{{Infobox election\n| election_date = November 4, 2025\n| nominee1 = '''[[Zohran Mamdani]]'''\n| party1 = [[Democratic Party (United States)|Democratic]]\n| popular_vote1 = '''1,114,184'''\n| percentage1 = '''50.78%'''\n| nominee2 = [[Andrew Cuomo]]\n| party2 = Independent\n| percentage2 = 41.32%\n| after_election = [[Zohran Mamdani]]\n}}\n"); expect(e).toMatchObject({ day: '2025-11-04', best: { name: 'Zohran Mamdani', score: 50.78 } });
    expect(election('{{Infobox election\n| election_date = 1 May 2026\n| party1 = A\n| seats1 = 10\n| party2 = B\n| seats2 = 10\n}}\n')).toMatchObject({ best: null }); expect(election('{{Infobox election\n| election_date = 1 May 2026\n| nominee1 = Alice Smith\n| popular_vote1 = 40\n| nominee2 = Bob Smith\n| popular_vote2 = 60\n| after_election = Bob Smith\n}}\n')).toMatchObject({ best: { name: 'Bob Smith' } }); expect(election('{{Infobox election\n| election_date = 1 May 2026\n| nominee1 = A B\n| percentage1 = 50.0%\n| popular_vote1 = 50,001\n| nominee2 = C D\n| percentage2 = 50.0%\n| popular_vote2 = 49,999\n}}\n')).toMatchObject({ best: { name: 'A B' } }); expect(election('no table')).toBeNull();
  });
  it('does not take the race of one state for the whole vote', async () => {
    const page = (title: string, a: string, b: string) => ({ title, revisions: [{ slots: { main: { content: `{{Infobox election\n| election_date = November 3, 2026\n| nominee1 = ${a}\n| percentage1 = 60%\n| nominee2 = ${b}\n| percentage2 = 40%\n}}\n` } } }] });
    vi.stubGlobal('fetch', async (u: string) => Response.json({ query: { pages: new URL(String(u)).searchParams.get('titles') ? [page('2026 United States Senate elections', 'Ann Blue', 'Bob Red')] : [page('2026 United States Senate election in Maine', 'Carl Green', 'Dan Gray')] } }));
    expect(await event({ event: 'Who won the 2026 US Senate election?' }, ask, now)).toMatchObject({ outcome: 'settled', winner: 'Ann Blue', resolved_at: '2026-11-03' }); expect(await event({ event: 'Did Dan Gray win the 2026 US Senate election?' }, ask, now)).toMatchObject({ winner: expect.any(String) });
  });
});
describe('/event with a draw', () => {
  it('is neither a win nor a loss', async () => {
    vi.stubGlobal('fetch', async (u: string) => Response.json({ query: { pages: (new URL(String(u)).searchParams.get('titles') ?? '').split('|').map((title) => ({ title, revisions: [{ slots: { main: { content: '{{Football box\n| date = 1 December 2026\n| team1 = Arsenal\n| score = 1–1\n| team2 = Chelsea\n}}\n' } } }] })) } }));
    expect(await event({ event: 'Did Arsenal lose against Chelsea?' }, ask, now)).toMatchObject({ outcome: 'no', resolved_yes: false, winner: null }); expect(await event({ event: 'Did Arsenal beat Chelsea?' }, ask, now)).toMatchObject({ outcome: 'no' }); expect(await event({ event: 'Who won, Arsenal or Chelsea?' }, ask, now)).toMatchObject({ outcome: 'tie', resolved_yes: null });
  });
});
