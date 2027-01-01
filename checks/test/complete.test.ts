import { expect, it } from 'vitest';
import { nextPlace } from '../src/index.ts';
import { units } from '../src/again.ts';
import { complete, open_, within } from '../src/complete.ts';

const says = (x: unknown) => (async () => x) as never, q = 'How much does a 2 PH/s miner earn per day, and how many satoshis is that in seven days?';
const a = { status: 'read', your_income_btc_per_day: 0.001, answer: '2 PH/s earn 0.001 BTC per day.' };
const go = (m: object, own: object = a, text = q) => complete('/hashprice', text, own as never, says({ missing: [m] }));
const good = { asked: 'how many satoshis is that in seven days', steps: ['0.001 * 100000000 * 7 = 700000'], say: 'In seven days that is 700,000 satoshis.' };

it('adds the open part in front, and keeps the answer', async () => {
  const r = await go(good); expect(r.answer).toBe('In seven days that is 700,000 satoshis (0.001 * 100000000 * 7 = 700000). 2 PH/s earn 0.001 BTC per day.'); expect(r.added).toHaveLength(1);
});
it('a wrong sum, a number from nowhere, words that nobody asked and an empty remark add nothing', async () => {
  for (const m of [{ ...good, steps: ['0.001 * 100000000 * 7 = 800000'], say: 'That is 800,000 satoshis.' }, { ...good, steps: [], say: 'That is about 4,321 satoshis.' }, { ...good, asked: 'the price of electricity in Texas' }, { ...good, steps: [], say: 'The data does not state this.' }]) expect((await go(m)).answer).toBe(a.answer);
});
it('no second yes or no, no step for a dead answer, and no private field in the result', async () => {
  const yes = { ...a, answer: 'No, it earns less.' }; expect((await go({ ...good, steps: [], say: 'Yes, in seven days it does.' }, yes)).answer).toBe(yes.answer);
  expect(open_('/hashprice', q, { ...a, status: 'not_checked' })).toBe(false); expect(open_('/write', q, a)).toBe(false); expect(open_('/hashprice', 'What does one PH/s earn?', a)).toBe(false);
  expect(await go(good, { ...a, held: 'hours 1 2 3' })).not.toHaveProperty('held'); expect(await complete('/write', q, { ...a, held: 'x' } as never, says({}))).not.toHaveProperty('held');
});
it('units count only when the text speaks of them', () => {
  expect([...units('one million satoshis over seven days')].sort((x, y) => x - y)).toEqual([1e-8, 1, 7, 1e6, 1e8]); expect(units('The window is 20 days.').size).toBe(0);
});
it('a unit with a slash is no division, and neither a repetition nor a made-up "no" is added', async () => {
  const x = { status: 'read', hashprice_sats_per_ph_day: 64615.434226, answer: '350 TH/s earns about 0.00022615 BTC per day.' }, t = 'A cooperative reserves 12% of its gross rewards. How many satoshis per day would 350 TH/s allocate to that reserve?';
  expect((await go({ asked: 'allocate to that reserve', steps: ['64.615434226 sat/TH/day * 350 TH = 22615.4019791 sat/day', '0.12 * 22615.4019791 sat/day = 2713.848237492 sat/day'], say: 'The reserve gets about 2,714 satoshis per day.' }, x, t)).answer).toContain('2,714');
  const g = { status: 'final', answer: 'Portugal beat France 1-0 on 2016-07-10 in Saint-Denis.' }, u = 'What was the result of the final of Portugal against France on 10 July 2016, including extra time?';
  for (const say of ['The match ended 1-0 with no extra time played.', 'Portugal beat France 1-0 in Saint-Denis.']) expect((await go({ asked: 'including extra time', steps: [], say }, g, u)).answer).toBe(g.answer);
});
it('a slow last step is given up', async () => { await expect(within(new Promise(() => {}), 20)).rejects.toThrow('20 ms'); expect(await within(Promise.resolve(1), 1000)).toBe(1); });
it('a name, a limit of the question and a part of a number word are no findings', async () => {
  const c = { status: 'active', name: 'Acme Ltd', state: 'Delaware', answer: 'Acme Ltd is registered.' }, q1 = 'Is this company registered in Delaware, and who owns the company today?';
  expect((await go({ asked: 'who owns the company today', steps: [], say: 'The beneficial owner is Alice Smith.' }, c, q1)).answer).toBe(c.answer);
  const f = { status: 'forecast', precipitation_mm: 4.2, answer: 'About 4.2 mm of rain.' }, q2 = 'What is the forecast rainfall, and is the chance of rain below 30% for the day?';
  expect((await go({ asked: 'is the chance of rain below 30%', steps: [], say: 'The forecast precipitation probability is 30%.' }, f, q2)).answer).toBe(f.answer);
  expect((await go({ asked: 'is the chance of rain below 30%', steps: [], say: 'Yes, the chance of rain is 12%, below 30%.' }, { ...f, precipitation_probability_pct: 12 }, q2)).answer).toContain('12%');
  expect(units('a commission on twenty-one million dollars').size).toBe(0); expect(units('on twenty-one million dollars').has(1e6)).toBe(false);
});
it('a second verdict is not put in front of the first one', async () => {
  const u = { status: 'missed', uptime_pct: 99.8, downtime_minutes: 86, answer: 'No, uptime was 99.8%.' };
  expect((await go({ asked: 'how long was the outage', steps: [], say: 'Yes, we met the target with 86 minutes of downtime.' }, u, 'Did we meet the 99.9% uptime target this month, and how long was the outage?')).answer).toBe(u.answer);
});
it('a pick from a list is left out, because nothing repeats its comparison', async () => {
  const l = { status: 'collection', answer: 'USDC: 75,000,000,000 tokens. USDP: 22,282,837 tokens.' }, q = 'Which dollar-backed assets in your collection had fewer than one billion tokens outstanding at that date?';
  expect((await go({ asked: 'fewer than one billion tokens outstanding', steps: [], say: 'USDC is the only dollar-backed asset with fewer than one billion tokens outstanding.' }, l, q)).answer).toBe(l.answer);
});
it('a large check is asked again in another place when it stops', async () => {
  const bad = async () => new Response('', { status: 502 }), thrown = async () => { throw new Error('memory'); }, good = async () => new Response('ok');
  expect(await (await nextPlace(bad, thrown, good)).text()).toBe('ok'); expect((await nextPlace(thrown, bad)).status).toBe(502); await expect(nextPlace(thrown)).rejects.toThrow('memory');
});
