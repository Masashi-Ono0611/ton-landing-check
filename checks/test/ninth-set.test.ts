import { expect, it } from 'vitest';
import { after, moved, upsSize, weighted } from '../src/asks.ts';
import { companyIn } from '../src/asked.ts';
import { overlap } from '../src/records.ts';
import { returnTerms } from '../src/terms.ts';
import { material } from '../src/words.ts';

/** Faults that the ninth set of new questions showed. */
it('compares a box with the limits of UPS', () => {
  expect(upsSize('Can UPS Ground take a carton of 90 × 20 × 18 inches?')!.answer).toMatch(/^No, .*= 166 inches and the limit is 165, so it is 1 too much/);
  expect(upsSize('Can UPS Ground take a carton of 89 x 20 x 18 inches?')).toBeNull();
  expect(upsSize('Can FedEx or UPS take a carton of 90 x 20 x 18 inches?')).toBeNull();
});
it('counts an outage with a weight and in full', () => {
  const a = weighted('We promise 99.9% over a 14-day period. There was one complete outage of 18 minutes and a 12-minute disruption counted at 25% severity.')!;
  expect([a.status, a.allowed_minutes, a.weighted_minutes, a.full_minutes]).toEqual(['missed', 20.16, 21, 30]);
  expect(weighted('We promise 99.9% over a 14-day period. There was one complete outage of 16 minutes and a 12-minute disruption counted at 25% severity.')!.status).toBe('depends_on_the_rule');
  expect(weighted('We promise 99.9% over 14 days and had one outage of 18 minutes.')).toBeNull();
  expect(weighted('Did we meet 99.9% availability over 30 days with a complete outage of 1 hour 5 minutes and 12 minutes at 25% severity?')).toBeNull();
});
it('moves a balance between two cards', () => {
  const s = 'My cards show balances of $1,800 and $200 against limits of $3,000 and $5,000. If I transfer $800 from the first card to the second';
  const a = moved(`${s} without fees, what changes?`)!; expect([a.card_1_after, a.card_2_after, a.combined]).toEqual(['33.3%', '20%', '25%']);
  expect(moved(`${s} with a 3% fee, what changes?`)).toBeNull();
  expect(moved('My cards have balances of $800 and $200 and limits of $1000 and $1000. If I transfer $200 of credit limit from the first card to the second, what is my utilization?')).toBeNull();
});
it('reads a company name with a dash and the label of a passage', () => {
  expect(companyIn('A vendor entry for A.P. Møller - Mærsk A/S, the Danish shipping group based in Copenhagen').name).toBe('A.P. Møller - Mærsk A/S');
  expect(material('Can you index this diary, counted from 0? Diary: Jo Lin mapped Fiji. Lin rested.', {}).body).toBe('Jo Lin mapped Fiji. Lin rested.');
});
it('gives the size limit of UPS where the page has none', () => {
  expect(after('/carrier', 'UPS?', { status: 'served', source: 's', as_of: 'x', answer: 'UPS Ground. The parcel is 279 cm, and the page gives no size limit that we can compare it with.' }).answer).toContain('165 in');
});
it('misses a part only when a part was kept', () => {
  const t = (x: string) => returnTerms(`Returns are allowed within 30 days and must be complete. I bought the $100 kit 5 days ago. ${x} Can I return it?`)!.returnable;
  expect(t('I kept a copy of the receipt. All parts are present.')).toBe(true); expect(t('I kept one part.')).toBe(false); expect(t('I lost one photo frame.')).toBe(false);
});
it('wants the name of the author outside of the copied words', async () => {
  const s = 'Iris Nolan arrived at the railway station shortly before the final train departed.', none = async () => ({ paraphrases: [], credit: '' }) as never;
  expect((await overlap({ text: s, source: s, author: 'Iris Nolan' }, none)).credit).toBeNull();
  expect((await overlap({ text: `${s} So writes Iris Nolan.`, source: s, author: 'Iris Nolan' }, none)).credit).toBe('Iris Nolan');
});
