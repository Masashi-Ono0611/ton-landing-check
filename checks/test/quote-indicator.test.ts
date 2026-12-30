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
