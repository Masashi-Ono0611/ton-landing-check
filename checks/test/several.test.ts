import { describe, expect, it } from 'vitest';
import type { Answer } from '../src/errors.ts';
import { onTime } from '../src/ontime.ts';
import { held, inWindow, listed, places, reaches, several, urgent } from '../src/several.ts';

const NOW = Date.UTC(2027, 0, 1), who = (p: string, q: string) => several(p, q)?.each.map((x) => x.name) ?? null;
describe('three or more things in one request', () => {
  it('finds all of them', () => {
    expect(who('/price', 'What are BTC, ETH and SOL worth now?')).toEqual(['BTC', 'ETH', 'SOL']); expect(who('/stock', 'We hold 20 shares of Microsoft and 15 shares of Tesla. What is the total?')).toEqual(['MSFT', 'TSLA']);
    expect(who('/temperature', 'What is the temperature now in Oslo, Madrid and Cairo?')).toEqual(['Oslo', 'Madrid', 'Cairo']); expect(who('/air', 'Compare the air quality in New York and Los Angeles.')).toEqual(['New York', 'Los Angeles']);
    expect(who('/mail', 'Which of paypal.com, example.com and gov.uk reject spoofed mail?')).toEqual(['paypal.com', 'example.com', 'gov.uk']); expect(who('/macro', 'Give the 2023 population of Kenya, Ghana and Uganda.')).toEqual(['Kenya', 'Ghana', 'Uganda']);
    expect(who('/packages', 'We have npm express 4.17.1, npm minimist 1.2.5 and npm ws 7.4.5.')).toEqual(['express 4.17.1', 'minimist 1.2.5', 'ws 7.4.5']); expect(who('/rates', 'What are the policy rates of the Fed and the ECB?')).toHaveLength(2);
    expect(who('/patch', 'Does the newest commit of nodejs/node pass CI, and does the one of denoland/deno?')).toEqual(['nodejs/node', 'denoland/deno']); expect(who('/vendor', 'Check the VAT numbers IE6388047V and DE811569869.')).toHaveLength(2);
  });
  it('leaves one thing alone', () => {
    expect(places('What is the temperature in Portland, Oregon and is it raining?')).toEqual([]); expect(places('Compare the air in Paris, Texas and Paris, France.')).toEqual([]); expect(who('/air', 'How is the air in Kyoto, Japan?')).toBeNull(); expect(who('/air', 'What is the air like in Trinidad and Tobago?')).toBeNull();
    expect(who('/price', 'What is BTC worth in ETH?')).toBeNull(); expect(who('/patch', 'Is pull request nodejs/node#1 safe and/or passed?')).toBeNull(); expect(who('/packages', 'Is npm express 4.17.1 safe with Node 18.0.0 and 20.1.0?')).toBeNull();
    expect(who('/stock', 'What are AAPL, MSFT, TSLA and ZZZZ worth?')).toBeNull(); expect(who('/temperature', 'What was the temperature in Oslo, Madrid and Cairo yesterday?')).toBeNull();
  });
  it('adds up what somebody holds and never hides a coin that it cannot read', () => {
    const l = several('/price', 'What is a portfolio of 0.5 BTC, 4 ETH and 30 SOL worth?')!, price = (n: number): Answer => ({ status: 'ok', price_usd: n, answer: 'x' });
    expect(listed(l, [price(50_000), price(2_000), price(100)])).toMatchObject({ total_usd: 36_000 }); expect(listed(l, [price(50_000), price(2_000), { status: 'stale', price_usd: null, answer: 'x' }]).answer).toMatch(/No figure for SOL/); expect(listed(l, [price(50_000), price(2_000), { status: 'stale', price_usd: null, answer: 'x' }]).total_usd).toBeUndefined();
    const u = several('/price', 'We hold 1 BTC, 2 ETH, 3 SOL and 4 TURBO. What is it worth?')!, a = listed(u, [price(1), price(1), price(1)]); expect(a.answer).toContain('no source for it: TURBO'); expect(a.total_usd).toBeUndefined();
    expect(listed(several('/price', 'We hold 2 BTC, 10 XMR and 100 FIL. What is it worth?')!, [price(10), price(5), price(1)])).toMatchObject({ total_usd: 170 });
    expect(held('1 BTC and 2 BTC and 3 ETH', ['BTC', 'ETH'], (w) => (/^(?:BTC|ETH)/.exec(w)?.[0] ?? null))).toBeNull();
  });
  it('keeps an unknown result away from the good ones', () => {
    const l = several('/vendor', 'Check the VAT numbers IE6388047V, DE811569869 and FR40303265045.')!; expect(listed(l, [{ status: 'a', valid: true, answer: 'x' }, { status: 'b', valid: null, answer: 'x' }, { status: 'c', valid: false, answer: 'x' }]).answer).toMatch(/^Not valid: FR40303265045\. Valid in the register: IE6388047V\. No clear result: DE811569869\./);
  });
  it('counts a window for a return and a plan for a ship', () => {
    expect(inWindow('Bought on 1 February 2026, unopened. Can we return it on 5 January 2027?', 365, NOW)).toMatchObject({ ok: true, until: '2027-02-01' }); expect(inWindow('Bought on 1 February 2026. Can we return it on 2 February 2027?', 365, NOW)).toMatchObject({ ok: false }); expect(inWindow('The sale of 1 February 2026 was good.', 365, NOW)).toBeNull();
    expect(reaches('A container leaves Shanghai on 5 January 2027 and needs 32 days to Hamburg. Our store opens on 10 February and customs takes 3 days.', NOW)).toMatchObject({ spare_days: 1, expected: '2027-02-09' }); expect(reaches('It leaves on 5 January 2027 and needs 40 days. The deadline is 10 February 2027.', NOW)).toMatchObject({ status: 'too_late_by_the_plan', days_late: 4 });
    expect(reaches('It leaves on 5 January 2027 and needs 10 business days. The deadline is 10 February 2027.', NOW)).toBeNull();
  });
  it('says if a deadline is safe', () => {
    const t = { min: 1, max: 2, kind: 'business' as const, saturday: false, from: 'the published time' }; expect(onTime('Sent Monday 4 January 2027. When does it arrive, and is a deadline of 8 January safe?', t, null, NOW)!.answer).toMatch(/^Yes by the published time, with 2 calendar days to spare/); expect(onTime('Sent Monday 4 January 2027. Is a deadline of 5 January safe?', t, null, NOW)!.answer).toMatch(/^No, that is not safe/);
  });
  it('puts a machine that cannot be reached last', () => {
    const a = urgent({ status: 'ranked', first: 'CVE-2019-0708', order: ['CVE-2019-0708', 'CVE-2020-1472'], answer: 'Fix CVE-2019-0708 first.' }, 'CVE-2020-1472 on a domain controller, CVE-2019-0708 on an isolated lab PC.'); expect(a.first).toBe('CVE-2020-1472'); expect(a.answer).toContain('By the public lists alone: Fix CVE-2019-0708 first.');
  });
});
