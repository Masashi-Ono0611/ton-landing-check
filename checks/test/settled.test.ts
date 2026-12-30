import { describe, expect, it } from 'vitest';
import { bet, claim } from '../src/event.ts';
import { series } from '../src/game.ts';
import { bankDecision, bankIn, chainEvent, extremes, rounds, type Level } from '../src/settled.ts';

const now = Date.parse('2026-12-30T02:00:00Z'), chain = (t: string) => chainEvent(t, now)?.yes ?? null;
const steps = (list: Level[]) => async (_: string, from: string, to: string) => list.filter((r) => r.day >= from && r.day <= to);
const days = (from: string, to: string, at: (d: string) => number): Level[] => { const out: Level[] = []; for (let t = Date.parse(from); t <= Date.parse(to); t += 86_400_000) { const d = new Date(t).toISOString().slice(0, 10); if (![0, 6].includes(new Date(t).getUTCDay())) out.push({ day: d, pct: at(d) }); } return out; };

describe('events with a fixed record', () => {
  it('compares the day of an upgrade with the time in the question', () => {
    expect(chain('Will Ethereum activate the Dencun upgrade (EIP-4844) before April 1, 2024?')).toBe(true);
    expect(chain("Did Ethereum's Pectra upgrade go live on mainnet by April 30, 2025?")).toBe(false);
    expect(chain('Did the Bitcoin halving happen before May 1, 2024?')).toBe(true);
    expect(chain('Did the Pectra upgrade not go live by April 30, 2025?')).toBe(true);
  });
  it('takes the halving that is named, and the day itself for "on or before"', () => {
    expect(chain('Did the third Bitcoin halving happen in 2024?')).toBe(false); expect(chain('Did Dencun activate on or before March 13, 2024?')).toBe(true); expect(chain('Did Dencun activate before March 13, 2024?')).toBe(false); expect(chain('Will the next Bitcoin halving happen in 2028?')).toBeNull();
  });
  it('leaves prices, test networks and unknown upgrades alone', () => {
    for (const t of ['Did ETH trade above $4,000 after the Dencun upgrade?', 'Did Pectra go live on Sepolia by March 5, 2025?', 'Will the Glamsterdam upgrade go live by June 2026?']) expect(chain(t)).toBeNull();
  });
  it('reads a decision of the Fed from the target range', async () => {
    const read = steps(days('2025-08-25', '2025-10-10', (d) => (d < '2025-09-18' ? 4.5 : 4.25))), ask = async (t: string) => (await bankDecision(bankIn(t, now)!, now, read as never))?.yes;
    expect(await ask('Did the Fed cut rates in September 2025?')).toBe(true); expect(await ask('Did the Fed cut rates by 25 bps in September 2025?')).toBe(true);
    expect(await ask('Did the Fed cut rates by 50 bps in September 2025?')).toBe(false); expect(await ask('Did the Fed keep rates unchanged in September 2025?')).toBe(false);
    expect(await ask('Did the Fed cut rates by more than 25 bps in September 2025?')).toBe(false); expect(await ask('Did the Fed cut rates by 25 bps or more in September 2025?')).toBe(true); expect(bankIn('Did the Fed cut rates by less than 50 bps in September 2025?', now)).toBeNull();
    expect(await ask('Did the Fed cut rates on September 17, 2025?')).toBe(true);
  });
  it('counts a decision of the ECB in its own month', async () => {
    const read = steps(days('2025-01-01', '2025-03-05', (d) => (d < '2025-02-05' ? 3 : 2.75))), ask = async (t: string) => (await bankDecision(bankIn(t, now)!, now, read as never))?.yes;
    expect(await ask('Did the ECB cut rates in January 2025?')).toBe(true); expect(await ask('Did the ECB cut rates in February 2025?')).toBe(false);
  });
  it('does not take another rate question for a decision', () => { for (const t of ['What was the fed rate in September 2025?', 'Did mortgage rates fall after the Fed cut in September 2025?', 'How many times did the Fed cut rates in 2025?']) expect(bankIn(t, now)).toBeNull(); });
});
describe('prices over a period', () => {
  it('finds the period', () => {
    const s = (d: string) => Date.parse(`${d}T00:00:00Z`) / 1000;
    expect(bet('Will Bitcoin reach $100,000 by December 31, 2024?', now)).toMatchObject({ touch: true, until: s('2025-01-01') - 1, from: null });
    expect(bet('Did ETH hit $10,000 in 2025?', now)).toMatchObject({ touch: true, from: s('2025-01-01'), until: s('2026-01-01') - 1 });
    expect(bet('Did BTC hit $100k before January 1, 2025?', now)).toMatchObject({ until: s('2025-01-01') - 1 });
    expect(bet('Did BTC hit $100k on June 1, 2025?', now)).toMatchObject({ touch: true, same: true, from: s('2025-06-01'), until: s('2025-06-02') - 1 });
    expect(bet('Was BTC ever above $100k in 2025?', now)?.same).toBeUndefined();
    expect(bet('Did BTC close above $90,000 on 2026-12-25?', now)).toMatchObject({ touch: false });
  });
  it('reads rounds of one call and skips a broken one', async () => {
    const w = (n: bigint | number) => BigInt(n).toString(16).padStart(64, '0'), good = (v: number, at: number) => w(1) + w(64) + w(160) + w(1) + w(BigInt(v) * 100_000_000n) + w(at) + w(at) + w(1), bad = w(0) + w(64) + w(0), body = [good(50, 1000), bad, good(70, 3000)];
    let off = 96; const at = body.map((b) => { const o = off; off += b.length / 2; return w(o); }), all = await rounds({ chain: 'BNB Chain', address: '0x264990fbd0A4796A3E3d8E37C4d5F87a3aCa5Ebf', beat: 1, move: 1 }, 5n, 7n, 3, async () => `0x${w(32)}${w(3)}${at.join('')}${body.join('')}`);
    expect(all).toEqual([{ value: 50, at: 1000, round: '5' }, { value: 70, at: 3000, round: '7' }]);
    expect(extremes(all, 60, true)).toMatchObject({ hit: { value: 70 }, far: { value: 70 }, count: 2 }); expect(extremes(all, 40, false)).toMatchObject({ hit: null, far: { value: 50 } });
    expect(extremes(all, 70, true, false)?.hit).toBeNull(); expect(extremes(all, 70, true, true)?.hit?.value).toBe(70);
  });
});
describe('who won', () => {
  it('reads the question after the title of a market', () => {
    const sides = ['Oilers', 'Panthers']; expect(claim('Oilers vs. Panthers: Did the Panthers win game 7 on June 24, 2024? (NHL)', sides, 'Panthers')).toBe(true); expect(claim('Oilers vs. Panthers: Did the Oilers win?', sides, 'Panthers')).toBe(false);
  });
  it('reads a series of games', () => {
    expect(series('\n| champion = [[2023–24 Boston Celtics season|Boston Celtics]]\n| champion_games = 4\n| runnerup = [[Dallas Mavericks]]\n| runnerup_games = 1\n')).toEqual({ won: 'Boston Celtics', lost: 'Dallas Mavericks', games: [4, 1] });
    expect(series("\n| team1 = [[Florida Panthers]]\n| team2 = [[Edmonton Oilers]]\n| team1_tot = 4\n| team2_tot = 2\n")?.games).toEqual([4, 2]);
    expect(series('\n| team1 = [[A]]\n| team2 = [[B]]\n| team1_tot = 2\n| team2_tot = 1\n')).toBeNull();
  });
});
