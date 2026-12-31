import { describe, expect, it } from 'vitest';
import { after, settle } from '../src/asks.ts';
import { byNickname } from '../src/papers.ts';
const now = Date.UTC(2027, 0, 1, 12);
describe('faults of the thirty-first probe', () => {
  it('puts a limit on the whole amount, and not on one coin', () => {
    const a = { status: 'ok', symbol: 'ETH', price_usd: 1594.76, amount: 0.35, value_usd: 558.17, answer: '0.35 ETH are worth 558.17 USD.' };
    expect(after('/price', 'how many dollars is 0.35 ETH right now, is it more than 1000?', a).answer).toMatch(/^No, it is not above your limit of \$1,000: \$558\.17/); expect(after('/price', 'is 0.35 ETH more than 500 dollars?', a).limit_reached).toBe(true);
  });
  it('reads the amount itself when the finding has none', () => { const r = after('/price', '0.01 BTC in USD, below 600?', { status: 'ok', symbol: 'BTC', price_usd: 49331, answer: '1 BTC is $49,331.00.' }); expect(r.answer).toMatch(/^Yes, it is below your limit of \$600: \$493\.31 for 0\.01 BTC/); });
  it('knows no price and no headline of a later day', () => {
    expect(settle('/price', 'What will bitcoin be worth on 1 June 2027, and will it be above 150,000 dollars?', now)?.status).toBe('cannot_know'); expect(settle('/price', 'What is bitcoin worth now?', now)).toBeNull();
    expect(settle('/headlines', "Show me tomorrow's headlines about the oil price.", now)?.status).toBe('cannot_know'); expect(settle('/headlines', 'Headlines about the oil price of today', now)).toBeNull();
  });
  it('says that a degree has no unit', () => {
    const a = { status: 'measured', temperature_c: 7.2, answer: 'It is 7.2°C.' }; expect(after('/temperature', 'Is it over 40 degrees in Portland right now?', a).answer).toMatch(/yes for 40°F, and no for 40°C/); expect(after('/temperature', 'Is it below 0 in Oslo?', a).answer).toMatch(/^No, it is not below 0/);
    expect(after('/temperature', 'Is it above 20°C in Sydney?', { ...a, temperature_c: 21 }).answer).not.toMatch(/ 2 degrees|unit/);
  });
  it('gives no yes or no without a target, and knows the length of a parcel', () => {
    expect(after('/sla', 'We were down for 3 hours last month. Did we breach our SLA?', { status: 'computed_without_target', compliant: null, sla_target_pct: null, uptime_pct: 99.597, answer: 'The uptime is 99.597%.' }).answer).toMatch(/^We cannot say yes or no/);
    expect(settle('/carrier', 'Will UPS take a package that is 112 inches long?', now)?.serviceable).toBe(false); expect(settle('/carrier', 'Will UPS take a package that is 250 cm long?', now)?.serviceable).toBe(true); expect(settle('/carrier', 'Will DHL take a package that is 112 inches long?', now)).toBeNull();
  });
  it('knows a paper by the name that people use, and leaves a topic alone', () => {
    expect(byNickname('Who wrote the AlphaFold 2 paper?')).toBe('10.1038/s41586-021-03819-2'); expect(byNickname('arXiv 1706.03762')).toBe('10.48550/arXiv.1706.03762'); expect(byNickname('Who wrote the paper that introduced the vision transformer?')).toMatch(/2010\.11929/);
    for (const q of ['Recent papers about BERT for legal text', 'a review paper about transformers', 'Did the transformer in the substation fail?', '10.1145/3065386']) expect(byNickname(q)).toBeNull();
  });
});
