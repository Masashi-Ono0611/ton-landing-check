import { expect, it } from 'vitest';
import { allowance } from '../src/asks';
import { pairOf } from '../src/fx';
import { inUtc } from '../src/lock';
import { barredBy } from '../src/terms';
import { shopTerms } from '../src/rules';
import { wavSeconds } from '../src/senses';
import { speakable } from '../src/voice';
import { entities } from '../src/words';
import { mentions, summarize } from '../src/wiki';

// Faults that a sixth set of unseen questions showed, written here with other subjects.
it('reads a policy that shuts out the thing of the asker', () => {
  const s = 'The shop takes back unused mugs within 20 days. Personalised mugs are ineligible even if unused. My personalised mug came on 20 December 2026. Can I return it?';
  expect(barredBy(s)).toMatch(/^Personalised mugs are ineligible/); expect(barredBy(s.replace('My personalised mug', 'My plain mug'))).toBeNull();
  expect(barredBy(s.replace('even if unused', 'unless they are faulty'))).toBeNull(); expect(barredBy(s.replace('My personalised mug', 'My mug, not personalised,'))).toBeNull();
});
it('reads złoty, and the day of today is no amount', () => {
  expect(pairOf('What is 740 Polish złoty in euros on 1 January 2027?', Date.UTC(2027, 0, 1, 9))).toEqual({ from_currency: 'PLN', to_currency: 'EUR', amount: '740' });
  expect(pairOf('What was 740 Polish zloty in euros on 3 May 2024?', Date.UTC(2027, 0, 1, 9))).toBeNull();
});
it('takes "Swiss local time" as the time of Zurich', () => { expect(inUtc('held until 14:30 Swiss local time on 5 January 2027')).toContain('14:30 Zurich time'); expect(inUtc('held until 14:30 local time on 5 January 2027')).toContain('14:30 local time'); });
it('names as left out only what the summary does not have', async () => {
  const text = 'Write one sentence and quote something that you leave out: The library closes at 17:00 on Friday 8 January. Returned books go in the box by the east door. Late fees stay the same.';
  const ask = async () => ({ summary: 'The library closes at 17:00 on Friday 8 January.', points: [{ says: 'It closes at 17:00 on Friday.', words: 'The library closes at 17:00 on Friday 8 January' }], left_out: { says: 'The library closes at 17:00.', words: 'The library closes at 17:00' }, only_request: false });
  const a = await summarize({ text }, ask as never); expect(a.status).toBe('summarized'); expect(a.left_out).not.toMatch(/closes/); expect(a.left_out).toMatch(/books|fees/);
});
it('refuses goods that the policy shuts out, also inside the window', () => {
  const s = 'Maple Shop accepts returns of unused mugs within 20 days of delivery. Personalised mugs are ineligible. My personalised mug was delivered on 20 December 2026. Can I return it on 1 January 2027?';
  expect(shopTerms(s)).toMatchObject({ status: 'outside_terms', returnable: false }); expect(shopTerms(s.replace('My personalised', 'My plain'))?.returnable).not.toBe(false);
});
it('says a measure before a thing in the singular', () => {
  const say = (t: string) => speakable(t).map((p) => (typeof p === 'string' ? p : p.say)).join('');
  expect(say('Join us for a 30 min talk on 101.2 MHz.')).toBe('Join us for a thirty minute talk on one hundred one point two megahertz.'); expect(say('It takes 30 min to cook.')).toContain('thirty minutes to cook');
});
it('links a surname alone to the full name, and not when two people have it', async () => {
  const ask = (names: string[]) => (async () => ({ entities: names.map((words) => ({ words, type: 'person', same_as: '' })) })) as never;
  const one = await entities({ text: 'Mara Lindqvist met Omar Said. Lindqvist left early.' }, ask(['Mara Lindqvist', 'Omar Said']));
  expect(one.entities).toContainEqual(expect.objectContaining({ text: 'Lindqvist', start: 30, same_as: 'Mara Lindqvist' }));
  const two = await entities({ text: 'Mara Lindqvist met Per Lindqvist. Lindqvist left early.' }, ask(['Mara Lindqvist', 'Per Lindqvist'])); expect(two.count).toBe(2);
});
it('quotes how the pages use a word that they do not define', () => {
  const page = { title: 'docs/a', url: 'https://example.org/a', text: 'A relay passes each request on to a miner of its choice.\nNothing else here.' };
  expect(mentions('How do the docs define the term relay?', [page])).toMatchObject({ status: 'mentioned', quotes: ['A relay passes each request on to a miner of its choice.'] }); expect(mentions('How do the docs define the term bridge?', [page])).toMatchObject({ status: 'not_in_pages', brief: null }); expect(mentions('How do I build a bridge?', [page])).toBeNull();
});
it('does not take a part of a word, or another benefit, for an exclusion', () => {
  expect(barredBy('Returns within 30 days. Sale items are excluded. I bought a wholesale package at full price. Can I return it?')).toBeNull();
  expect(barredBy('Returns within 30 days. Painted bowls are not eligible for free return shipping. I got my painted bowl last week. Can I return it?')).toBeNull();
  expect(barredBy('Returns within 30 days. Painted bowls are not eligible for return. I got my painted bowl last week. Can I return it?')).toMatch(/^Painted bowls/);
  expect(barredBy('Returns within 30 days. Earrings are excluded from the return policy. I bought earrings 5 days ago. Can I return them?')).toMatch(/^Earrings/);
  expect(barredBy('Returns within 30 days. Software downloads are excluded. I downloaded software 5 days ago. Can I return it?')).toMatch(/^Software downloads/);
});
it('reads the whole length of a WAV file from its header', () => {
  const b = new Uint8Array(60), d = new DataView(b.buffer), put = (i: number, t: string) => [...t].forEach((c, k) => { b[i + k] = c.charCodeAt(0); });
  put(0, 'RIFF'); put(8, 'WAVE'); put(12, 'fmt '); d.setUint32(16, 16, true); d.setUint32(28, 88_200, true); put(36, 'data'); d.setUint32(40, 882_000, true);
  expect(wavSeconds(b)).toBe(10); put(8, 'AVI '); expect(wavSeconds(b)).toBeNull();
});
it('works out what stays open after a payment under a larger approval', () => {
  expect(allowance('A game wants me to approve 5,000 DAI, and I only pay 20 DAI. Is that risky?')).toMatchObject({ risk_level: 'high', allowance_left: 4980 });
  expect(allowance('A game wants me to approve 20 DAI, and I pay 20 DAI. Is that risky?')).toBeNull(); expect(allowance('A game wants an unlimited approval and I pay 20 DAI. Is that risky?')).toBeNull();
  expect(allowance('I send 5,000 DAI to a friend and get 20 DAI back. Is that risky?')).toBeNull();
});
