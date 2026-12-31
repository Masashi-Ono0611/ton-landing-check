import { describe, expect, it } from 'vitest';
import { finished, type Round } from '../src/elector';
import { constantProduct, encodePath, filled, impact, parseAmount, parts, rawAmount, route, short } from '../src/route';
import { describeName, encodeName, hostOf, parseName, parseTypes, readRecords, type Item } from '../src/names';
import { effectiveness } from '../src/validator';
import { smallUsd, usablePrice } from '../src/services';
import { annual, compounded, pickGrowth, yields } from '../src/yields';

describe('gas in dollars', () => {
  const round = (value: bigint, at: number) => [1n, value, 0n, BigInt(at), 1n] as const;
  it('uses a price only while it is fresh', () => {
    expect(usablePrice(round(250_000_000_000n, 1000), 60, 1_100_000)).toBe(2500);
    expect(usablePrice(round(250_000_000_000n, 1000), 60, 1_361_000)).toBeNull();
    expect(usablePrice(round(0n, 1000), 60, 1_100_000)).toBeNull();
    expect(usablePrice(round(1n, 2000), 60, 1_100_000)).toBeNull();
  });
  it('writes small amounts in full', () => {
    expect(smallUsd(0.000000324)).toBe('$0.000000324');
    expect(smallUsd(1.5)).toBe('$1.5');
  });
});

describe('routes', () => {
  it('shortens amounts without changing them much', () => {
    expect(short('4106.923163926057499995')).toBe('4,106.923');
    expect(short('1000000')).toBe('1,000,000');
    expect(short('0.000512822033573')).toBe('0.000512822');
    expect(short('0')).toBe('0');
    expect(short('12.50')).toBe('12.5');
  });
  it('refuses sizes that no token can have', () => {
    expect(() => parseAmount(`1${' '.repeat(100)}!`)).toThrow('too long');
    expect(() => rawAmount('9'.repeat(40), 6)).toThrow('larger');
    expect(parseAmount('10 USD₮0')).toEqual({ size: '10', unit: 'USD₮0' });
  });
  it('encodes a two-pool path', () => {
    const [a, b, c] = ['a', 'b', 'c'].map((x) => `0x${x.repeat(40)}`);
    expect(encodePath([a, b, c], [500, 3000])).toBe(`0x${'a'.repeat(40)}0001f4${'b'.repeat(40)}000bb8${'c'.repeat(40)}`);
  });
  it('quotes a constant-product pool and splits a size without losing a unit', () => {
    expect(constantProduct(1000n, 1_000_000n, 2_000_000n, 30n)).toBe(1992n);
    expect(constantProduct(1000n, 1_000_000n, 1_000_000n, 0n)).toBe(999n);
    for (const [x, y] of parts(1003n)) expect(x + y).toBe(1003n);
  });
  it('measures price impact against a small trade', () => {
    expect(impact(10n, 20n, 1000n, 1900n)).toBeCloseTo(0.05);
    expect(impact(10n, 0n, 1000n, 1900n)).toBe(null);
  });
  it('reads a size and refuses anything unclear', () => {
    expect(parseAmount('250,000 USDC')).toEqual({ size: '250000', unit: 'USDC' });
    expect(parseAmount('0.5').size).toBe('0.5');
    expect(['800k', '1m', '1.5M USDC', '2 million', '1.2345k'].map((x) => parseAmount(x).size)).toEqual(['800000', '1000000', '1500000', '2000000', '1234.5']);
    expect(parseAmount('10 MATIC')).toEqual({ size: '10', unit: 'MATIC' });
    for (const t of ['1,23,4', '0', '-3', '1e5', 'all', '1.2.3']) expect(() => parseAmount(t)).toThrow(/trade size/);
    expect(rawAmount('1.50', 1)).toBe(15n);
    expect(() => rawAmount('0.0000019', 6)).toThrow(/decimals/);
  });
  it('refuses a size in another unit than the token to sell', async () => {
    await expect(route({ from: 'ETH', to: 'USDC', amount: '100 USDC', chain: 'ethereum' })).rejects.toThrow(/size is in USDC/);
  });
  it('drops a quote when a pool ran out of liquidity', () => {
    expect(filled([79228162514264337593543950336n])).toBe(true);
    expect(filled([79228162514264337593543950336n, 4295128740n])).toBe(false);
    expect(filled([1461446703485210103287273052203988822378723970341n])).toBe(false);
  });
});

it('compares attestation rewards with the ideal', () => {
  const r = (n: number) => ({ head: n, target: n, source: n });
  expect(effectiveness([r(9)], [r(10)])).toBeCloseTo(0.9);
  expect(effectiveness([r(-5)], [r(10)])).toBe(0);
  expect(effectiveness([], [])).toBe(null);
});

it('uses the latest TON round that is over', () => {
  const round = (start: number) => ({ start, end: start + 10 }) as Round;
  expect(finished([round(20), round(10), round(0)], 25)?.start).toBe(10);
  expect(finished([round(20)], 25)).toBe(null);
});

describe('yields read from contracts', () => {
  it('turns growth into a yearly rate', () => {
    expect(annual(1001n, 1000n, 7 * 86400)).toBeCloseTo((1.001 ** (365 / 7) - 1) * 100);
    expect(compounded(0.0001, 86400)).toBeCloseTo((1.0001 ** 365 - 1) * 100);
  });
  it('matches a staking token by protocol and asset, and never by part of a symbol', () => {
    expect(pickGrowth('Lido', 'ETH').map((g) => g.symbol)).toEqual(['stETH']);
    expect(pickGrowth('Lido', 'USDC')).toEqual([]);
    expect(pickGrowth('', 'USD').every((g) => g.coin === 'USD')).toBe(true);
    expect(pickGrowth('', 'USDC')).toEqual([]);
    expect(pickGrowth('Nothing', '')).toEqual([]);
    expect(pickGrowth('', 'ezETH', 'base').map((g) => g.symbol)).toEqual(['ezETH']);
    expect(pickGrowth('', 'wstETH', 'base').map((g) => g.symbol)).toEqual(['stETH']);
    expect(pickGrowth('', 'ETH', 'base')).toEqual([]);
    expect(pickGrowth('', 'ETH').some((g) => g.minor)).toBe(false);
    expect(pickGrowth('rocket-pool', '').map((g) => g.symbol)).toEqual(['rETH']);
  });
  it('refuses what it cannot read', async () => {
    await expect(yields({ protocol: '', asset: '', chain: null })).rejects.toThrow(/Send "protocol"/);
    await expect(yields({ protocol: 'EVAA', asset: '', chain: 'ton' })).rejects.toThrow(/not supported on TON/);
  });
});

describe('names', () => {
  it('reads the ways people write Telegram and TON names', () => {
    for (const s of ['@news', 'https://t.me/News', 'news.t.me', 'fragment.com/username/news', 'https://news.t.me/']) expect(parseName(s)).toMatchObject({ kind: 'username', label: 'news' });
    for (const s of ['+888 0123 4567', '88801234567', 'https://fragment.com/number/88801234567']) expect(parseName(s)).toMatchObject({ kind: 'number', label: '88801234567' });
    expect(parseName('Foundation.TON')).toMatchObject({ kind: 'ton', label: 'foundation' });
    for (const s of ['t.me', 'example.com', 'ton.org', '+1 888 555 0100', '888', 'foundation.ton.org', '0x02', '']) expect(parseName(s)).toBe(null);
  });
  it('refuses names that TON DNS and the internet cannot have', () => {
    expect(() => encodeName(`${'a'.repeat(126)}.ton`)).toThrow('too long');
    expect(() => hostOf('999.1.2.3')).toThrow('not an IP address');
  });
  it('encodes a name from the top level down', () => expect(encodeName('a.alice.ton').toString()).toBe('ton\0alice\0a\0'));
  it('reads an empty set of records', () => expect(readRecords(null)).toEqual({ wallet: null, site: null, storage: null, other: 0 }));
  const item = (p: Partial<Item>): Item => ({ address: 'EQitem', minted: true, touched: true, owner: 'EQowner', auction: null, filled: null, records: readRecords(null), resolved: true, ...p });
  const ton = parseName('alice.ton')!;
  it('tells an owned, expired, contested and missing name apart', () => {
    expect(describeName(ton, item({ filled: 1000 }), 2000).status).toBe('owned');
    expect(describeName(ton, item({ filled: 1000 }), 1000 + 31_622_400).status).toBe('expired');
    const a = { bidder: 'EQwinner', bid: 5n * 10n ** 9n, minimum: null, ends: 3000 };
    expect(describeName(ton, item({ owner: null, auction: a, filled: 1 }), 2000)).toMatchObject({ status: 'in auction', owner: null });
    expect(describeName(ton, item({ owner: null, auction: a, filled: 1 }), 3000).owner).toBe('EQwinner');
    expect(describeName(parseName('@durov')!, item({ minted: false, owner: null }), 1).text).toMatch(/never set up.*may still be in use inside Telegram/);
  });
  it('understands record types and hosts', () => {
    expect(parseTypes('', 'a.com').length).toBe(6);
    expect(parseTypes('MX and TXT records', 'a.com').map((t) => t.type)).toEqual(['MX', 'TXT']);
    expect(parseTypes('dmarc', 'a.com')[0].name).toBe('_dmarc.a.com');
    expect(() => parseTypes('FOO', 'a.com')).toThrow(/not a supported/);
    expect(hostOf('https://Example.com:443/x')).toBe('example.com');
    expect(hostOf('8.8.4.4')).toBe('4.4.8.8.in-addr.arpa');
    expect(hostOf('bücher.de')).toBe('xn--bcher-kva.de');
    for (const s of ['localhost', 'a b', '']) expect(() => hostOf(s)).toThrow(/not a domain/);
  });
});
