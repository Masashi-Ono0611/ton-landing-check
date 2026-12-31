import { afterEach, describe, expect, it, vi } from 'vitest';
import { indicator, indicatorIn } from '../src/indicator.ts';
import { offered, quote } from '../src/quote.ts';

const now = Date.UTC(2026, 11, 30, 2), src = (eur = 1.0626) => ({ feed: async (f: { address: string }) => ({ value: f.address.startsWith('0xA14') ? eur : f.address.startsWith('0xa34') ? 0.6936 : 0.0949, at: now / 1000 - 600 }), ecb: async () => ({ day: '2026-12-29', rates: { EUR: 1, USD: 1.0662, SEK: 11.238, CAD: 1.5336 } }) }) as never;
const ask = (question: string, more = {}) => quote({ question, ...more }, src(), now);
afterEach(() => { vi.unstubAllGlobals(); });

describe('/quote', () => {
  it('gives units of the currency for one dollar', async () => {
    expect(await ask('What is the current USD/SEK mid-market exchange rate?')).toMatchObject({ status: 'rate_only', currency: 'SEK', rate: expect.closeTo(10.537, 2), quoted_rate: null });
    expect(await ask('What is the current USD/EUR mid-market exchange rate?')).toMatchObject({ currency: 'EUR', rate: expect.closeTo(0.9411, 3), ecb_rate: expect.closeTo(0.9379, 3) });
  });
  it('compares an offer, whichever way round it is written', async () => {
    expect(await ask('My bank gave me 10.2 SEK for 1 USD. Is that fair?')).toMatchObject({ status: 'margin', quoted_rate: 10.2, difference_percent: expect.closeTo(-3.2, 1) });
    expect(await ask('They offer 0.70 USD per CAD')).toMatchObject({ status: 'fair', quoted_rate: expect.closeTo(1.4286, 3) });
    expect(await ask('I got 780 euros for 1,000 dollars at the airport')).toMatchObject({ status: 'far_off', quoted_rate: 0.78 });
    expect(await ask('They give 1.0626 EUR for 1 USD')).toMatchObject({ status: 'far_off', quoted_rate: 1.0626 }); expect(await ask('0.50 EUR for 1 USD, is that ok?')).toMatchObject({ status: 'far_off', quoted_rate: 0.5 }); expect(await ask('1882 EUR for 2000 USD')).toMatchObject({ status: 'fair', quoted_rate: 0.941 });
    expect(await ask('Card charged me EUR/USD at 1.05')).toMatchObject({ status: 'fair' }); expect(await ask('My bank gave me 9.10 SEK a dollar')).toMatchObject({ quoted_rate: 9.1 });
    expect(await ask('Is this fair?', { currency: 'EUR', quoted_rate: '0.93' })).toMatchObject({ status: 'fair', quoted_rate: 0.93 });
  });
  it('takes no date, no percent and no other number for an offer', async () => {
    for (const q of ['USD to EUR on 2026-12-30?', 'EUR rate with a 3% fee', 'How many euros for 250 dollars?']) expect((await ask(q)).quoted_rate).toBeNull();
    expect(offered('0,85 EUR per USD', 'EUR')).toBeNull(); expect((await ask('How many EUR for 1 USD?')).status).toBe('rate_only');
  });
  it('says so when the pair is not clear', async () => { expect(await ask('EUR or SEK?')).toMatchObject({ status: 'not_checked', rate: null }); expect(await ask('the rate?')).toMatchObject({ status: 'not_checked' }); await expect(ask('')).rejects.toThrow('Give "question"'); });
  it('gives no rate when the two sources are far apart', async () => { expect(await quote({ question: 'USD/EUR' }, src(1.2), now)).toMatchObject({ status: 'sources_differ', rate: null }); });
});
describe('/indicator', () => {
  it('finds the one indicator and its kind', () => {
    expect(indicatorIn('Is 8.8.8.8 reported as malicious?')).toEqual({ kind: 'ip', value: '8.8.8.8' }); expect(indicatorIn('is malware[.]wicar[.]org bad?')).toEqual({ kind: 'link', value: 'malware.wicar.org' });
    expect(indicatorIn('hxxp://10.0.0.1/a.exe')).toMatchObject({ kind: 'link' }); expect(indicatorIn('https://example.org/44d88612fea8a8f36de82e1278abb02f')).toMatchObject({ kind: 'link' }); expect(indicatorIn('44d88612fea8a8f36de82e1278abb02f')).toMatchObject({ kind: 'hash' }); expect(indicatorIn('2606:4700:4700::1111')).toMatchObject({ kind: 'ip' });
    for (const t of ['8.8.8.8 or 1.1.1.1?', 'is it bad?', 'version 1.2.3', '']) expect(indicatorIn(t)).toBeNull();
  });
  it('takes the indicator from the question when its field holds none', async () => { expect(await indicator({ indicator: 'the file', question: 'Is 44d88612fea8a8f36de82e1278abb02f malware?' })).toMatchObject({ kind: 'file hash', malicious: true }); await expect(indicator({ indicator: 'x' })).rejects.toThrow('Give one indicator'); });
  it('does not call an unknown file clean', async () => { expect(await indicator({ indicator: 'a'.repeat(64) }, new Map(), async () => null)).toMatchObject({ malicious: null, verdict: 'unknown', listed_on: [] }); });
});
it('takes an equation as the offer, and the middle rate that the question gives', async () => {
  expect(offered('A bank quotes 1 USD = 0.90 EUR. I exchange 1,000 USD.', 'EUR')).toEqual({ rate: 0.9, sure: true }); expect(offered('1 EUR = 1.05 USD', 'EUR')!.rate).toBeCloseTo(0.95238, 4);
  const a = await ask('A bank quotes 1 USD = 10.2 SEK while the mid-market rate is 10.4. What do I lose?'); expect(a).toMatchObject({ quoted_rate: 10.2, difference_percent: -1.92, rate: expect.closeTo(10.537, 2) }); expect(a.answer).toContain('We used the middle rate of your question, 10.4 SEK for 1 USD. Now: 1 USD is 10.5');
});
it('keeps the way round of a middle rate, and does not take it for the offer', async () => {
  expect(await ask('Mid-market rate was 11 SEK per USD. Bank offers 1 USD = 11 SEK.')).toMatchObject({ quoted_rate: 11, difference_percent: 0 });
  expect(await ask('The mid was 1 USD = 6.5 SEK. My bank offers 6.175 SEK per USD.')).toMatchObject({ difference_percent: -5 });
  expect(await ask('The mid-market rate yesterday was 1 USD = 10 SEK. My bank offered 9.5 SEK.')).toMatchObject({ quoted_rate: 9.5, difference_percent: -5 });
  expect(await ask('Mid-market: 1 USD = 10 SEK. Bank offers 9.5 SEK per USD.')).toMatchObject({ quoted_rate: 9.5, difference_percent: -5 });
});
it('says what is lost on the sum of the question', async () => {
  expect((await ask('A bank quotes 1 USD = 9 SEK while mid market is 10. I exchange 1,000 USD. What do I lose?')).answer).toMatch(/^For 1,000 USD you get 9,000 SEK, and the middle rate gives 10,000 SEK: 1,000 SEK less\. /);
  expect((await ask('Mid market is 10 SEK per USD. I sell 500 SEK at 1 USD = 12.5 SEK.')).answer).toMatch(/^For 500 SEK you get 40 USD, and the middle rate gives 50 USD: 10 USD less\. /);
  expect((await ask('Exchange 100,50 SEK to USD', { quoted_rate: '10.2' })).answer).not.toContain('For 10,050');
});
it('gives the loss on "for 2,000 USD", and the price that was paid', async () => {
  expect((await ask('My bank offers 1 USD = 9 SEK for 2,000 USD while mid market is 10. How much do I lose?')).answer).toMatch(/^For 2,000 USD you get 18,000 SEK, and the middle rate gives 20,000 SEK: 2,000 SEK less\./);
  expect((await ask('A card charged me 11 USD for 100 SEK. The mid-market rate was 10 SEK per USD.')).answer).toMatch(/^You pay 11 USD for 100 SEK, and the middle rate asks 10 USD: 1 USD more\./);
});
describe('a middle rate that is not true', () => {
  it('uses the real rate and says so', async () => {
    const a = await ask('The mid rate is 2 dollars per euro and a desk offers me 1.05 dollars per euro. How good is the offer?');
    expect(a.answer).toMatch(/^The middle rate in your question, 2 USD for 1 EUR, is not the rate now: it is 1\.0626 USD for 1 EUR/); expect(a.answer).toContain('1.2% under the middle rate');
    expect((await ask('Assume the mid rate is 1.50 dollars per euro and my bank offers 1.47 dollars per euro. What percentage do I lose?')).answer).toContain('2.0% under');
  });
});
