import { afterEach, describe, expect, it, vi } from 'vitest';
import { FIAT, fx, readEcb, said, type Ecb } from '../src/fx.ts';
import { fromCopy, loader, macro, readSeries, said as heard, type Series, INDICATORS } from '../src/macro.ts';
import { coin, COINS, price, readFeed, type Feed } from '../src/price.ts';

const now = Date.parse('2026-12-29T10:00:00Z'); // a Tuesday
const old = (seconds: number) => now / 1000 - seconds;

const STATS = ['highest', 'lowest', 'high', 'low', 'most', 'least', 'average', 'mean', 'median', 'maximum', 'peak', 'record', 'change in', 'difference between', 'total', 'previous', 'expected', 'recent'];

describe('price', () => {
  const ask = (symbol: string, at = old(30), value = 50000) => price({ symbol }, async () => ({ value, at }), now);
  it('gives the price with its age', async () => {
    const a = await ask('BTC');
    expect(a).toMatchObject({ status: 'ok', price_usd: 50000, age_seconds: 30 });
    expect(a.answer).toMatch(/^1 BTC is \$50,000\.00\. .*less than a minute ago.*not one that you can trade at/);
  });
  it('gives no price when the feed is late or its time is wrong', async () => {
    for (const at of [old(400), 0, old(-3600)]) expect(await ask('BTC', at)).toMatchObject({ status: 'stale', price_usd: null, last_price_usd: 50000 });
    expect((await ask('TON', old(80000))).status).toBe('ok');
  });
  it('finds the one coin in a code, a name or a question', () => {
    for (const c of ['BTC', 'ETH', 'SOL', 'BNB', 'XRP']) for (const t of [c, c.toLowerCase(), `${c}/USD`, `What is the current price of ${c} in US dollars?`]) expect(coin(t), t).toBe(c);
    for (const [t, s] of [['$ETH', 'ETH'], ['BTCUSD', 'BTC'], ['Bitcoin (BTC)', 'BTC'], ['What is the price of Bitcoin Cash?', 'BCH'], ['how much is one ether worth right now', 'ETH'], ["what's the btc price today", 'BTC'], ['Give me the latest SOL price in USD', 'SOL'], ['How much does 1 bitcoin cost?', 'BTC'], ['current market price of XRP, please', 'XRP'], ['What is BTC trading at?', 'BTC'], ['price of BTC-USD', 'BTC'],
      ['ton', 'TON'], ['GRAM', 'TON'], ['Toncoin', 'TON'], ['What is the price of Gram?', 'TON'], ['link', 'LINK']] as const) expect(coin(t), t).toBe(s);
  });
  it('does not take a look-alike for the coin', async () => {
    for (const t of ['WBTC', 'stETH', 'BTC.b', 'BTC-PERP', 'BTC/USDT', 'FOO', '0x2260FAC5E5542a773Aa44fBCfeDf7C193bc2C599']) expect(await ask(t), t).toMatchObject({ status: 'not_covered', price_usd: null });
    for (const t of ['price of baby doge coin', 'wrapped bitcoin', 'staked ETH', 'Bitcoin SV', 'Tether Gold', 'price of BONK on Solana', 'the gas price of Ethereum', 'market cap of BTC', 'all-time high of BTC', 'a ton of steel', 'the coin near me', 'BTC 0x2260FAC5E5542a773Aa44fBCfeDf7C193bc2C599']) expect(() => coin(t), t).toThrow();
  });
  it('reads Ethereum Classic as a coin of its own, and a code that is also a word only in capitals', () => { expect(coin('Ethereum Classic')).toBe('ETC'); expect(coin('price of Filecoin')).toBe('FIL'); expect(coin('XMR')).toBe('XMR'); expect(coin('What is the price of SAND?')).toBe('SAND'); for (const t of ['price of sand', 'the price of a cake', 'what is the price of the dash']) expect(() => coin(t), t).toThrow(); });
  it('refuses a quantity', () => { for (const t of ['how much are 2 BTC worth?', '0.1 BTC', '1.1 BTC', '1k BTC', '1 million BTC', 'price of $5 of BTC']) expect(() => coin(t), t).toThrow(); });
  it('refuses another money and the other way round', () => { for (const t of ['price of bitcoin in Canadian dollars', 'BTC price in euros', 'price of BTC in ETH', 'What is the price in BTC?', 'how much BTC is a dollar', 'BTC and ETH', 'BTC / USDT']) expect(() => coin(t), t).toThrow(); });
  it('refuses another day, also beside today', () => { for (const t of ["compare bitcoin's price in 2020 with today", 'price of BTC yesterday', 'price of BTC on 1 January 2025', 'What will BTC cost', 'BTC change today']) expect(() => coin(t), t).toThrow(); });
  it('refuses the other way round behind quotes', () => { for (const t of ['What is the US dollar worth in "BTC"?', 'What is a dollar worth in (BTC)?', 'US dollar in BTC']) expect(() => coin(t), t).toThrow(); });
  it('refuses a coin priced in itself', () => { for (const t of ['What is ETH per ETH?', 'price of ETH in ETH', 'ETH for ETH']) expect(() => coin(t), t).toThrow(); });
  it('reads "how many dollars"', () => { for (const t of ['How many US dollars is one Bitcoin worth?', 'how many dollars per BTC', 'How much USD is 1 BTC?', 'I would like to know the price of BTC', 'What is 1 BTC in USD?', 'price in US dollars of BTC', 'USD price of BTC']) expect(coin(t), t).toBe('BTC'); expect(() => coin('How many BTC is one dollar?')).toThrow(); });
  it('reads a code with a question mark', () => { for (const t of ['BTC?', '"BTC"', 'BTC/USD?', ' bitcoin. ']) expect(coin(t), t).toBe('BTC'); });
  it('refuses a sentence that does not ask for a price', () => { for (const t of ['What is BTC?', 'I want BTC', 'tell me of Bitcoin']) expect(() => coin(t), t).toThrow(); });
  it('refuses statistics and comparisons', () => { for (const w of STATS) expect(() => coin(`What is the ${w} price of BTC?`), w).toThrow(); });
  it('does not promise an update that it does not demand', async () => {
    const a = await ask('BTC', old(350));
    expect(a.status).toBe('ok');
    expect(a.answer).toContain('or else every 60 seconds. Up to 5 minutes of delay is accepted here.');
    expect(a.answer).not.toContain('at the latest');
  });
  describe('reading a feed', () => {
    afterEach(() => { vi.unstubAllGlobals(); });
    const hex = (n: number) => n.toString(16).padStart(64, '0'), round = [1, 5e12, 1, 1_800_000_000, 1].map(hex).join('');
    const node = (result: () => string) => { const f = vi.fn(async () => Response.json({ result: result() })); vi.stubGlobal('fetch', f); return f; };
    it('takes all five numbers or none', async () => {
      node(() => `0x${round.slice(0, 4 * 64)}`);
      await expect(readFeed()(COINS.BTC!)).rejects.toThrow('five numbers');
    });
    it('shares one read and does not keep a failure', async () => {
      let ok = false;
      const f = node(() => (ok ? `0x${round}` : '0x')), read = readFeed();
      expect((await Promise.allSettled([read(COINS.ETH!), read(COINS.ETH!)])).map((x) => x.status)).toEqual(['rejected', 'rejected']);
      expect(f).toHaveBeenCalledTimes(1);
      ok = true;
      expect(await Promise.all([read(COINS.ETH!), read(COINS.ETH!), read(COINS.ETH!)])).toEqual(Array(3).fill({ value: 50000, at: 1_800_000_000 }));
      expect(f).toHaveBeenCalledTimes(2);
    });
  });
});

describe('fx', () => {
  const E: Ecb = { day: '2026-12-28', rates: { EUR: 1, USD: 1.25, GBP: 0.8, JPY: 200, NOK: 10, CAD: 1.6 } };
  const of: Record<string, number> = { EUR: 1.25, GBP: 1.5625, JPY: 0.00625, CAD: 0.78125 };
  const feed = (at = old(3600), more: Record<string, number> = {}) => async (f: Feed) => ({ value: { ...of, ...more }[Object.keys(FIAT).find((k) => FIAT[k] === f)!]!, at });
  const ask = (from_currency: string, to_currency: string, amount = '', src: Partial<Parameters<typeof fx>[1] & object> = {}, at = now) => fx({ from_currency, to_currency, amount }, { feed: feed(), ecb: async () => E, ...src }, at);
  it('converts and compares with the ECB', async () => {
    const a = await ask('USD', 'EUR', '100');
    expect(a).toMatchObject({ status: 'ok', converted_amount: 80, ecb_amount: 80, ecb_date: '2026-12-28', difference_percent: 0 });
    expect(a.answer).toMatch(/^100 USD is 80 EUR at the middle rate\./);
    expect(await ask('CAD', 'JPY')).toMatchObject({ amount: 1, converted_amount: 125 });
    expect((await ask('USD', 'EUR', '0')).converted_amount).toBe(0);
  });
  it('uses the daily rate when a side has no feed or the feed is late', async () => {
    expect(await ask('USD', 'NOK', '100')).toMatchObject({ status: 'daily_rate', converted_amount: 800, rate_at: '2026-12-28' });
    const late = await ask('USD', 'EUR', '100', { feed: feed(old(90000)) });
    expect(late.status).toBe('daily_rate');
    expect(late.answer).toContain('live feed was late');
    expect(await ask('USD', 'EUR', '100', { ecb: async () => { throw new Error(); } })).toMatchObject({ status: 'ok', ecb_amount: null, converted_amount: 80 });
  });
  it('says when the sources differ, are old or are gone', async () => {
    expect(await ask('USD', 'EUR', '100', { feed: feed(old(60), { EUR: 1.3 }) })).toMatchObject({ status: 'sources_differ', converted_amount: null, rate: null, ecb_amount: 80, feed_amount: 76.9230769230769 });
    const gone = async () => { throw new Error(); };
    expect(await ask('USD', 'NOK', '1', { ecb: async () => ({ ...E, day: '2026-12-10' }) })).toMatchObject({ status: 'stale', converted_amount: null });
    await expect(ask('USD', 'EUR', '1', { feed: gone, ecb: gone })).rejects.toThrow('no source');
    expect((await ask('USD', 'EUR', '1', { feed: feed(Date.parse('2026-12-27T09:00:00Z') / 1000) }, Date.parse('2026-12-27T10:00:00Z'))).status).toBe('ok');
    expect((await ask('USD', 'EUR', '1', { feed: feed(Date.parse('2026-12-27T09:00:00Z') / 1000), ecb: async () => ({ ...E, day: '2026-12-25' }) }, Date.parse('2026-12-27T10:00:00Z'))).answer).toMatch(/at 2026-12-27 09:00 UTC\..*closed for the weekend\./);
    expect((await ask('USD', 'EUR', '1', { feed: feed(Date.parse('2026-12-25T23:00:00Z') / 1000) }, Date.parse('2026-12-26T00:15:00Z'))).answer).not.toMatch(/last price|before they closed/);
  });
  it('reads a whole question in any field', async () => {
    for (const [c, n] of [['EUR', 80], ['GBP', 64], ['JPY', 16000]] as const) {
      const q = `How much is 100 US dollars in ${c} right now?`;
      for (const [f, t, a] of [[q, q, q], [q, c, ''], ['USD', q, '100'], ['$', c, q], ['100 US dollars', c, '100'], ['US Dollar (USD)', c, '100 USD']] as const) expect(await ask(f, t, a), f + t + a).toMatchObject({ from_currency: 'USD', to_currency: c, amount: 100, converted_amount: n });
    }
  });
  it('reads other ordinary ways to ask', () => {
    const usd = { from: 'USD', to: 'EUR', amount: 100 };
    for (const t of ['convert 100 USD to EUR', '100 dollars in euros', "What's $100 in euros?", 'How many euros is 100 dollars?', 'how many euros do I get for 100 US dollars', '100 USD -> EUR', 'I have 100 USD, how much is that in EUR?', 'what is 100 US Dollars (USD) worth in Euro (EUR) today?', 'Please convert $100 USD into euros']) expect(said('amount', t), t).toEqual(usd);
    expect(said('from_currency', 'What is the exchange rate from USD to EUR?')).toEqual({ ...usd, amount: null });
    expect(said('from_currency', 'How many yen is 5 British pounds?')).toEqual({ from: 'GBP', to: 'JPY', amount: 5 });
  });
  it('refuses fields that do not agree', async () => {
    const q = 'How much is 100 US dollars in EUR right now?';
    for (const [f, t, a] of [['USD', 'USD', 'convert 50 EUR to JPY'], ['EUR', q, '100'], [q, 'EUR', '50'], ['USD', 'EUR', '100 GBP'], ['USD', '100 EUR', '']] as const) await expect(ask(f, t, a), f + t + a).rejects.toThrow();
  });
  it('refuses two directions in one field', async () => {
    for (const t of ['100 USD to EUR or EUR to USD', '100 USD to EUR, EUR to USD', 'USD EUR', 'How much USD in EUR']) await expect(ask(t, 'EUR'), t).rejects.toThrow();
  });
  it('refuses a name with several meanings or an unknown word', async () => {
    for (const t of ['peso', 'krone', 'Taiwan dollars', 'Egyptian pound', '¥', 'USD or EUR', '100 USD in RUB', 'US dollars in Russian rubles', 'USD EUR GBP', 'EUR yesterday', 'USD in EUR in 2020']) await expect(ask(t, 'JPY'), t).rejects.toThrow();
    expect(await ask('dollars', 'US$', '7')).toMatchObject({ status: 'same_currency', converted_amount: 7 });
  });
  it('does not repeat an unknown code', async () => {
    const a = await ask('Eve', 'USD');
    expect(a).toMatchObject({ status: 'not_covered', converted_amount: null });
    expect(JSON.stringify(a)).not.toMatch(/eve\b/i);
  });
  it('reads amounts one way only', async () => {
    for (const [t, n] of [['100', 100], ['1,234.56', 1234.56], ['1.000,50', 1000.5], ['5 million', 5e6], ['2.5k', 2500], ['1e3', 1000]] as const) expect(said('amount', t).amount, t).toBe(n);
    for (const a of ['1,5', '.5', '1 000', '100-200', '5%', 'a hundred', 'abc', '1e16', 'NaN', 'Infinity']) await expect(ask('USD', 'EUR', a), a).rejects.toThrow();
  });
  it('refuses every form of a minus', async () => { for (const a of ['-5', '\u221250', '\u201350', '- $5', 'minus 5', '(50)']) await expect(ask('USD', 'USD', a), a).rejects.toThrow(); });
  it('refuses a minus before a currency', async () => {
    for (const a of ['-USD 100', '- USD 100', '-$100', 'USD - 100', 'amount -USD 100']) await expect(ask('USD', 'USD', a), a).rejects.toThrow();
    expect(said('from_currency', 'USD - US dollar').from).toBe('USD');
  });
  it('names the step of each feed', async () => {
    const a = await fx({ from_currency: 'MXN', to_currency: 'EUR', amount: '1' }, { feed: async () => ({ value: 1, at: old(60) }), ecb: async () => { throw new Error(); } }, now);
    expect(a.answer).toContain('(MXN 0.1%, EUR 0.1%)');
  });
  it('refuses more digits than it can give back', async () => {
    for (const a of ['999999999999999.99', '0.1234567890123456']) await expect(ask('USD', 'USD', a), a).rejects.toThrow('15 digits');
    expect((await ask('USD', 'USD', '1000000000000000')).converted_amount).toBe(1e15);
  });
  it('reads names of three letters', async () => {
    expect(await ask('yen', 'USD', '1000')).toMatchObject({ from_currency: 'JPY', converted_amount: 6.25 });
    expect((await ask('rmb', 'CNY')).status).toBe('same_currency');
  });
  it('reads an amount in words', () => { expect(said('amount', 'one hundred dollars')).toMatchObject({ amount: 100, from: 'USD' }); expect(said('amount', 'one million').amount).toBe(1e6); });
  it('refuses statistics and comparisons', () => { for (const w of STATS) expect(() => said('amount', `What is the ${w} rate from USD to EUR?`), w).toThrow(); });
  it('does not take millionths for millions', async () => { await expect(ask('USD', 'USD', '2 millionths')).rejects.toThrow(); });
  it('does not take any number for the amount', async () => { await expect(ask('USD', 'USD', 'my phone number is 2025550147')).rejects.toThrow(); });
  it('keeps every unit of a large amount', async () => {
    expect((await ask('EUR', 'USD', '100000000000001', { feed: feed(old(60), { EUR: 2 }), ecb: async () => ({ ...E, rates: { ...E.rates, USD: 2 } }) })).converted_amount).toBe(200000000000002);
    expect((await ask('EUR', 'USD', '999999999999999', { feed: feed(old(60), { EUR: 2 }), ecb: async () => ({ ...E, rates: { ...E.rates, USD: 2 } }) })).converted_amount).toBe(1999999999999998);
  });
  it('refuses a short ECB file', () => { expect(() => readEcb("<Cube time='2026-12-28'><Cube currency='USD' rate='1.1'/>")).toThrow('not complete'); });
});

describe('macro', () => {
  const S: Series = { updated: '2026-12-16', values: [{ year: 2025, value: 2.451 }, { year: 2020, value: 2.809 }, { year: 1991, value: 2.1 }] };
  const ask = (indicator: string, country: string, year = '') => macro({ indicator, country, year }, async () => S, now);
  it('names the year of the latest figure', async () => {
    const a = await ask('unemployment rate', 'Japan');
    expect(a).toMatchObject({ status: 'ok', rate_pct: 2.451, year: 2025, country_code: 'JPN' });
    expect(a.answer).toMatch(/^Unemployment rate, Japan: 2\.451% in 2025\. That is the latest year.*estimate from a model/);
  });
  it('never puts another year in the place of a missing one', async () => {
    expect(await ask('unemployment rate', 'Germany', '1950')).toMatchObject({ status: 'no_value', rate_pct: null, nearest_year: 1991, year: 1950 });
    expect(await ask('unemployment rate', 'Germany', '2030')).toMatchObject({ status: 'no_value', rate_pct: null, nearest_year: 2025 });
  });
  it('reads a whole question in any field', async () => {
    const q = 'What was the unemployment rate in the United States in 2020, according to the World Bank?';
    for (const [i, c, y] of [[q, q, q], [q, '', ''], ['unemployment rate', q, ''], [q, 'USA', '2020']] as const) expect(await ask(i, c, y)).toMatchObject({ country_code: 'USA', year: 2020, rate_pct: 2.809 });
    for (const [t, c, y] of [['What was the unemployment rate in Japan in 2020?', 'JPN', 2020], ['What is the latest unemployment rate in Germany?', 'DEU', 2025], ['Unemployment rate (% of total labour force) for France in 2020', 'FRA', 2020], ['Unemployment, total (% of total labor force) (modeled ILO estimate) Japan 2020', 'JPN', 2020],
      ["what's the jobless rate in the uk right now", 'GBR', 2025], ['Tell me the inflation rate of South Korea for 2020', 'KOR', 2020], ['how high was inflation in Turkey in 2020?', 'TUR', 2020], ['GDP growth (annual %) China', 'CHN', 2025], ['Can you give us the unemployment rate for the US last year', 'USA', 2025], ['real GDP growth rate of Brazil, 2020', 'BRA', 2020]] as const) expect(await ask(t, ''), t).toMatchObject({ status: 'ok', country_code: c, year: y });
    expect((await ask('inflation', 'World')).is_group).toBe(true);
  });
  it('refuses fields that do not agree', async () => {
    for (const [i, c, y] of [['unemployment rate in Japan', 'Canada', '2020'], ['unemployment rate', 'Canada', 'Japan 2020'], ['unemployment rate in Japan in 2020', 'Japan', '2021'], ['inflation', 'unemployment rate in Japan', ''], ['latest unemployment rate', 'Japan', '2020']] as const) await expect(ask(i, c, y), i + c + y).rejects.toThrow();
  });
  it('knows the usual names of countries', () => {
    const places = (t: string) => heard('country', t, 2026).places;
    for (const [t, c] of [['UK', 'GBR'], ['the US', 'USA'], ['South Korea', 'KOR'], ['Türkiye', 'TUR'], ['Turkey', 'TUR'], ['Czech Republic', 'CZE'], ["Cote d'Ivoire", 'CIV'], ['Korea, Rep.', 'KOR'], ['Guinea', 'GIN'], ['Papua New Guinea', 'PNG'], ['Niger', 'NER'], ['Dominican Republic', 'DOM'], ['Trinidad and Tobago', 'TTO'], ['jp', 'JPN'], ['Euro area', 'EMU'], ['U.S.', 'USA'], ['unemployment in DR Congo', 'COD']] as const) expect(places(t), t).toEqual([c]);
  });
  it('does not take a part for the country', () => {
    for (const t of ['what was inflation in tokyo, Japan?', 'New Mexico', 'Mexico City', 'Northern Ireland', 'South America', 'california usa', 'unemployment rate in Bavaria, Germany', 'Taiwan', 'Atlantis']) expect(() => heard('country', t, 2026), t).toThrow();
  });
  it('refuses index levels, months and parts of the total', async () => {
    for (const [i, c, y] of [['CPI index level', 'Japan', '2020'], ['CPI', 'Japan', '2020'], ['inflation in May', 'Japan', '2020'], ['unemployment rate', 'What was it in Japan in March 2020?', ''], ['youth unemployment rate', 'Japan', ''], ['core inflation', 'Japan', ''], ['GDP per capita growth', 'Japan', ''], ['real GDP', 'Japan', ''], ['GDP %', 'Japan', '2023'], ['government debt', 'Japan', '']] as const) await expect(ask(i, c, y), i).rejects.toThrow();
    for (const c of ['Korea', 'Congo', 'France and Spain', '']) await expect(ask('unemployment rate', c), c).rejects.toThrow();
  });
  it('reads the amounts in dollars and the population, with their unit', async () => {
    expect(INDICATORS.map((i) => i.id)).toContain('NY.GDP.MKTP.CD');
    for (const [text, id] of [['nominal GDP', 'NY.GDP.MKTP.CD'], ['GDP (current US$)', 'NY.GDP.MKTP.CD'], ['GDP per capita', 'NY.GDP.PCAP.CD'], ['GDP growth', 'NY.GDP.MKTP.KD.ZG'], ['GDP rate', 'NY.GDP.MKTP.KD.ZG'], ['total population', 'SP.POP.TOTL'], ['current account balance (% of GDP)', 'BN.CAB.XOKA.GD.ZS'], ['central government debt to GDP', 'GC.DOD.TOTL.GD.ZS']] as const) expect(heard('indicator', text, 2026).ids, text).toEqual([id]);
  });
  it('keeps US as a country after "show"', async () => {
    await expect(ask('Show US inflation in 2020', 'Japan')).rejects.toThrow('More than one country');
    expect(await ask('Show us inflation in 2020', 'Japan')).toMatchObject({ country_code: 'JPN', year: 2020 });
  });
  it('refuses statistics, comparisons and questions for a year', async () => {
    for (const t of ['In what year did Japan have the most inflation?', 'In what year did Japan have inflation?', 'high inflation', ...STATS.map((w) => `${w} inflation rate`)]) await expect(ask(t, 'Japan'), t).rejects.toThrow();
    expect((await ask('most recent inflation rate', 'Japan')).year).toBe(2025);
    expect((await ask('inflation for the year 2020', 'Japan')).year).toBe(2020);
  });
  it('does not take an island or a region for the country', async () => { for (const c of ['Trinidad', 'Bosnia', 'Holland']) await expect(ask('inflation', c), c).rejects.toThrow(); });
  it('reads country codes and adjectives in a question', () => {
    for (const [t, c] of [['What was inflation in the USA in 2023?', 'USA'], ['inflation in DEU', 'DEU'], ['DE unemployment rate', 'DEU'], ['Japanese unemployment rate', 'JPN'], ['the South Korean inflation rate', 'KOR'], ['American Samoa', 'ASM']] as const) expect(heard('indicator', t, 2026).places, t).toEqual([c]);
    expect(heard('indicator', 'What is it in Japan?', 2026).places).toEqual(['JPN']);
  });
  it('does not answer a very old year with the newest one', async () => {
    expect(await ask('inflation in Japan in 1790', 'Japan')).toMatchObject({ status: 'no_value', rate_pct: null, year: 1790 });
    for (const y of ['2019-2020', '1790s', '20200', '2020-05', '5']) await expect(ask('inflation', 'Japan', y), y).rejects.toThrow();
  });
  it('refuses a series of something else', () => {
    const row = (id: string) => [{ lastupdated: '2026-12-16', total: 2 }, [{ indicator: { id }, countryiso3code: 'JPN', date: '2025', value: 2 }, { indicator: { id }, countryiso3code: 'JPN', date: '2026', value: null }]];
    expect(readSeries(row('A'), 'A', 'JPN').values).toEqual([{ year: 2025, value: 2 }]);
    expect(() => readSeries(row('B'), 'A', 'JPN')).toThrow();
    expect(() => readSeries([{ message: [] }], 'A', 'JPN')).toThrow();
  });
});

describe('macro: a slow World Bank', () => {
  const copy = { 'SL.UEM.TOTL.ZS': { updated: '2026-12-16', places: { JPN: [[2025, 2.451], [2020, 2.809]] as [number, number][], AND: [] } } };
  it('answers from the dated copy and says so', async () => {
    const real = globalThis.fetch;
    globalThis.fetch = async () => { throw new Error('slow'); };
    try {
      const a = await macro({ indicator: 'unemployment rate', country: 'Japan', year: '2020' }, loader(new Map(), copy));
      expect(a).toMatchObject({ status: 'ok', rate_pct: 2.809, read: 'our copy of the World Bank data' });
      expect(a.answer).toContain('our copy of its data of 2026-12-16');
      expect(await macro({ indicator: 'unemployment rate', country: 'Andorra', year: '' }, loader(new Map(), copy))).toMatchObject({ status: 'no_value', rate_pct: null });
    } finally { globalThis.fetch = real; }
  });
  it('knows an income group by its two letters', () => {
    const row = (id: string) => [{ lastupdated: '2026-12-16', total: 1 }, [{ indicator: { id: 'A' }, country: { id }, countryiso3code: '', date: '2025', value: 4 }]];
    expect(readSeries(row('XD'), 'A', 'HIC').values).toEqual([{ year: 2025, value: 4 }]);
    expect(() => readSeries(row('XM'), 'A', 'HIC')).toThrow();
  });
  it('fails when the copy lacks the place', () => { expect(() => fromCopy(copy, 'FRA', 'SL.UEM.TOTL.ZS')).toThrow(); });
});

describe('third review', () => {
  it('does not turn a negative, a coin or a word into an answer', () => {
    expect(() => said('amount', '(USD 100)')).toThrow();
    expect(() => said('from_currency', 'USDS')).toThrow();
    expect(said('from_currency', '100 US dollars')).toMatchObject({ from: 'USD', amount: 100 });
    expect(said('amount', '1.001k').amount).toBe(1001);
    expect(heard('indicator', 'What IS the inflation rate in 2024?', 2026).places).toEqual([]);
    expect(heard('indicator', 'What was inflation in the US in 2023?', 2026).places).toEqual(['USA']);
    expect(() => heard('country', 'Latin America', 2026)).toThrow();
  });
  it('does not accept a part of a series', () => {
    expect(() => readSeries([{ lastupdated: '2026-12-16', total: 2 }, [{ indicator: { id: 'A' }, countryiso3code: 'JPN', date: '2025', value: 2 }]], 'A', 'JPN')).toThrow();
  });
});
