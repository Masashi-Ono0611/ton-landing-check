import { describe, expect, it } from 'vitest';
import { again, given_, repeated, value } from '../src/again.ts';
import { judge } from '../src/claims.ts';
import { SECOND, unread } from '../src/given.ts';
import { asks } from '../src/landing.ts';
import { delivery } from '../src/policies.ts';
import { twins } from '../src/twins.ts';

const credit = 'I have two US credit cards with limits of $3,000 and $7,000. The smaller card carries a $900 balance and the larger one has a zero balance. What happens to my overall utilization if I close the unused card?';
const say = (r: object) => async () => ({ facts: ['limits of $3,000 and $7,000'], decided: true, ...r }) as Record<string, unknown>;
const old = { status: 'numbers_checked', as_of: 'n', source: 's', answer: 'The cards are used to 30% of the limit.' };
describe('the second reading of a question', () => {
  it('sees the numbers that an answer leaves out', () => {
    expect(unread(credit, old)).toEqual({ missing: [3000, 7000, 900], of: 3 });
    expect(unread(credit, { ...old, answer: '900 of 3,000 + 7,000' }).missing).toEqual([]);
    expect(unread('Two separate 15-minute outages on 3 May 2026, ticket W72', old)).toEqual({ missing: [15], of: 1 });
  });
  it('repeats the sums and stops at a wrong one', () => {
    const k = given_(credit);
    expect(repeated('3000 + 7000 = 10000\n900 / 10000 = 9%', k)?.has(9)).toBe(true); expect(repeated('3000 + 7000 = 11000', k)).toBeNull(); expect(repeated('900 / 10000 = 12%', k)).toBeNull();
    expect(repeated('900 / 10000 = 0.09%', k)).toBeNull(); expect(repeated('60000 + 40000 = 100500', k)).toBeNull(); expect(repeated('10 boxes * 12 items = 100 items', k)).toBeNull(); expect(repeated('0.5% of 10080 = 50.4', given_('0.5% of 7 days'))?.has(50.4)).toBe(true); expect(repeated('40 / 3 = 13.33', k)).not.toBeNull();
    expect(repeated('1 / 2000000000 = 0', k)).toBeNull(); expect(value('3 of 20')).toBeNull(); expect(value('10 million / 2 thousand')).toBeNull(); expect(value('0.5% of 10080')?.v).toBeCloseTo(50.4);
    expect(repeated('5 * 20 = 1', given_('5 items at $20'))).toBeNull(); expect(repeated('99.8% >= 99.9%'.replace('>=', '≥'), k)).toBeNull(); expect(repeated('99.8% < 99.9%', k)).not.toBeNull(); expect(repeated('700 + 125 = 825 > 920', k)).toBeNull();
    expect(repeated('100 * (40320 - 40) / 40320 = 99.9008% uptime', given_('28-day period, 40 minutes'))?.has(99.9008)).toBe(true);
  });
  it('takes an answer only when each number has an origin', async () => {
    const good = { steps: ['3000 + 7000 = 10000', '900 / 10000 = 9%', '900 / 3000 = 30%'], answer: 'It rises from 9% to 30%.' }, run = (r: object) => again(old, credit, SECOND['/credit']!, say(r));
    expect((await run(good))?.answer).toMatch(/^It rises from 9% to 30%\./);
    expect(await run({ ...good, answer: 'It rises from 9% to 30%, which costs about 45 points.' })).toBeNull();
    expect(await run({ ...good, decided: false })).toBeNull(); expect(await run({ ...good, steps: ['900 / 10000 = 19%'] })).toBeNull();
  });
});

describe('small readings that went wrong on unseen questions', () => {
  it('reads a pair where one text is what the notice actually says', () => {
    const t = twins("Our newsletter reproduces a library notice as 'Students must return borrowed laptops immediately after examinations.' The notice actually says 'Students should return all borrowed laptops within three days after examinations.'");
    expect(t?.original).toMatch(/^Students should/);
  });
  it('names a command that downloads and runs a script', () => {
    const url = new URL('https://example.org/');
    expect(asks('<pre>/bin/bash -c &quot;$(<span>curl</span> -fsSL https://raw.example.com/install.sh)&quot;</pre>', url)).toMatchObject({ trap: [], seen: [expect.stringMatching(/^a command for the terminal that downloads a script from raw\.example\.com/)] });
    expect(asks('<p>We use curl to test, and bash for scripts.</p>', url).seen).toEqual([]);
  });
  it('reads "minus 8" as a temperature below zero', () => {
    const seen = { max: -1, min: -13, mm: 0, estimate: true, wet: false, snow: false, storm: false, fog: false };
    expect(judge('We expected a minimum temperature of minus 8°C. Was it colder?', seen, 'NO')?.say).toMatch(/-8°C/);
    expect(judge('The forecast low was 13°C, plus or minus 2 degrees. Right?', { ...seen, min: 12 }, 'NO')?.say ?? '').not.toMatch(/-2/);
  });
  it('gives the published days of FedEx Ground and no promise', () => {
    const a = delivery({ carrier: 'FedEx Ground', route: 'the contiguous United States', question: 'How many business days, and is it a firm commitment?' });
    expect(a).toMatchObject({ status: 'published', transit_days_min: 1, transit_days_max: 5, is_estimate: true });
    expect(delivery({ carrier: 'FedEx Ground', route: 'Ohio to Hawaii' })).toMatchObject({ transit_days_max: 7 }); expect(delivery({ carrier: 'FedEx Ground', route: 'Seattle to Maui' })).toMatchObject({ transit_days_min: 3 }); expect(delivery({ carrier: 'FedEx Ground', route: 'Miami to Puerto Rico' }).status).not.toBe('published'); expect(delivery({ carrier: 'FedEx Express', route: 'Ohio to Texas' }).status).not.toBe('published');
  });
});
