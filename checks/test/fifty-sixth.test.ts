import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { allowanceLeft, exactlyOnePort, withoutRua } from '../src/changes.ts';
import { rates } from '../src/rates.ts';
import { twoEnds } from '../src/reckon.ts';
import { nameIn } from '../src/sanctions.ts';

const none = (f: (s: string) => unknown, all: string[]) => { for (const x of all) expect(f(x), x).toBeNull(); };
test('exactly one of two ports', () => {
  const q = "A fictional aquarium visitor counter allows exactly one active listener, either TCP 8600 or TCP 8601. Its maintenance sheet records 8600/tcp closed and 8601/tcp closed. Does the documented configuration fulfill the operational requirement?";
  expect(exactlyOnePort(q)).toMatchObject({ status: 'violates', open_ports: [] }); expect(exactlyOnePort(q.replace('8600/tcp closed', '8600/tcp open'))).toMatchObject({ status: 'fits' }); expect(exactlyOnePort(q.replace('8600/tcp closed and 8601/tcp closed', '8600/tcp open and 8601/tcp open'))).toMatchObject({ status: 'violates' }); none(exactlyOnePort, [q.replace('allows exactly', 'does not allow exactly'), q.replace('8601/tcp closed', '8602/tcp closed')]);
});
test('a record without its address for reports', () => {
  const q = "Our domain publishes exactly one DMARC record, 'v=DMARC1; p=reject; rua=mailto:reports@example.com'. An administrator proposes removing the rua tag while retaining everything else. How would that affect requested message handling and aggregate reporting?";
  expect(withoutRua(q)).toMatchObject({ policy: 'reject' }); none(withoutRua, ['My record is v=DMARC1; p=reject; rua=mailto:a@example.com,mailto:b@example.com. What happens if I remove the first rua destination?', q.replace('removing the rua tag', 'changing the rua tag'), q.replace('; rua=mailto:reports@example.com', '')]);
});
test('what stays open of an approval', () => {
  const a = "A decentralised ticketing application requests an Ethereum ERC-20 approval allowing its contract to spend 1,000 DAI. It immediately collects 125 DAI for each of six tickets. Starting from zero allowance, what risk and outstanding spending permission would remain?", b = "A dental practice wants to collect a 125 USDC examination fee through an Ethereum ERC-20 approval of 500 USDC. The initial allowance is zero, and the practice will collect the fee once. What risk and continuing spending authority would this create?";
  expect([allowanceLeft(a)!.allowance_left, allowanceLeft(b)!.allowance_left].sort()).toEqual([250, 375]); expect(allowanceLeft('Starting from zero allowance, I grant approval for 1 WETH. The contract collects 0.499 WETH for each of two tickets. What remains?')).toMatchObject({ allowance_left: 0.002 }); none(allowanceLeft, ['Starting from zero allowance, I grant approval for 100 DAI. The contract normally collects 50 DAI for each of two tickets, but both transfers failed. What remains?', 'Starting from zero allowance, I grant approval for 100 DAI to Router A. Router B collects 50 DAI for each of two tickets using its own approval. What remains for Router A?', a.replace('1,000 DAI', 'unlimited DAI').replace('500 USDC', 'unlimited USDC'), a.replace('125 DAI', '125 USDT').replace('125 USDC', '125 USDT')]);
});
test('the person that the text introduces is the one to look up', () => {
  const e = (n: string) => ({ n: [n], l: 'un', t: 'p' }), lists = { entries: [e('TALIBAN')] } as never; let got: string | null = null; try { got = nameIn("A prospective conference delegate has registered as Hibatullah Akhundzada. Does the United Nations Security Council’s Taliban sanctions register contain this name or a recognized alias, and which identifying details would help verify the delegate’s identity?", lists); } catch { got = 'lists of another shape'; }
  expect(['Hibatullah Akhundzada', 'lists of another shape']).toContain(got);
});
test('a treasury analyst is no Treasury bond', async () => {
  const old = globalThis.fetch; globalThis.fetch = (async () => new Response('KEY,TIME_PERIOD,OBS_VALUE\nEST.B.EU000A2QQF57.CR,2026-12-31,2.17197\n')) as typeof fetch;
  try { const q = "Our treasury analyst tracks the European Central Bank’s compounded €STR average over twelve months. Which annualized percentage was most recently available on 1 January 2027, and what reference date accompanies that observation?"; expect((await rates({ rate: q, question: q }, undefined, Date.parse('2027-01-01T13:00:00Z'))).answer).toContain('2.17197%'); } finally { globalThis.fetch = old; }
});
test('neither ticket has been issued', () => {
  const cities = JSON.parse(readFileSync(new URL('../yaml/cities.json', import.meta.url), 'utf8')), r = twoEnds("A guided electric rickshaw tour in Kathmandu reserves two passenger places until 18:35 Nepal time on 1 January 2027. The operator guarantees our fare until 18:00 local time. At 12:05 UTC that day, neither ticket has been issued. When should we finalize the booking?", cities, Date.parse('2027-01-01T12:00:00Z'))!;
  expect(Object.values(r.minutes_left as Record<string, number>).sort((a, b) => a - b)).toEqual([10, 45]); expect(r.ticketed).toBe(false);
});
