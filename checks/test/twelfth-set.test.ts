import { expect, it } from 'vitest';
import { weighted } from '../src/asks.ts';
import { inUtc } from '../src/lock.ts';
import { allowedIn } from '../src/ports.ts';
import { toRead } from '../src/voice.ts';
import { wash } from '../src/wash.ts';
import { answer } from '../src/wiki.ts';

/** Faults that the twelfth set of new questions showed. */
it('reads the full name of a time zone', () => {
  expect(inUtc('held until 08:40 Hawaii Standard Time on 1 January 2027. The price is guaranteed until 09:15 that morning.')).toBe('held until 08:40 HST on 1 January 2027. The price is guaranteed until 09:15 HST on 1 January 2027.');
  expect(inUtc('until 08:40 Pacific Daylight Time on 1 July 2027')).toContain('08:40 PDT'); expect(inUtc('until 08:40 Sydney, Eastern Standard Time on 1 July 2027')).not.toContain('EST');
});
it('counts more than one degraded period', () => {
  const a = weighted('A service promises 99.85% availability over exactly 40 days. It recorded 50 minutes of complete failure and two separate degraded periods lasting 45 minutes each, weighted at 30%. With no exclusions or overlaps, is there a breach?');
  expect(weighted('Did we meet 99% over 1 day with two outages of 10 minutes each and degraded service for 10 minutes weighted at 20%?')).toMatchObject({ weighted_minutes: 22, full_minutes: 30, status: 'missed' });
  expect(a).toMatchObject({ allowed_minutes: 86.4, weighted_minutes: 77, full_minutes: 140, status: 'depends_on_the_rule' });
});
it('takes the approved ports out of the list of problems', () => {
  const r = allowedIn('Our gateway is approved for TCP 3389 and UDP 3389. The report reads 3389/tcp open, 5900/tcp open. What must be closed?')!;
  expect(r.list).toEqual(['3389/tcp', '3389/udp']); expect(r.fits({ port: 5900, proto: 'tcp' } as never)).toBe(false); expect(r.fits({ port: 3389, proto: 'tcp' } as never)).toBe(true);
  expect(allowedIn('The gateway is not approved for TCP 3389. 3389/tcp open')?.list ?? []).not.toContain('3389/tcp');
});
it('speaks only the quoted announcement', () => {
  expect(toRead("Can you create an English SSML announcement for this result? 'Lane 4 finished the 100 m freestyle in 52.36 sec.' Include checks.").text).toBe('Lane 4 finished the 100 m freestyle in 52.36 sec.');
});
it('keeps a sentence whole that only quotes a name', () => {
  expect(toRead('Generate SSML for: The train to "New York" leaves at noon.').text).toContain('leaves at noon');
});
it('takes the chain from its name and not from the pair', async () => {
  const seen: string[] = [], ask = (async (c: string) => { seen.push(c); return '0x'; }) as never;
  await wash({ subject: `The PancakeSwap ETH/WBNB market on BNB Smart Chain at 0x${'1'.repeat(40)}` }, ask); expect(new Set(seen)).toEqual(new Set(['bnb chain']));
});
it('does not print an answer that corrects itself', async () => {
  let n = 0; const ask = (async () => (n++ ? { answers: [{ steps: '84 / 11 = 7.64, rounded up 8', check: '', answer: '8 minibuses' }] } : { basis: 'logic', answer: 'Five minibuses', brief: '5', steps: '84/11 = 7.6. 5 buses? Wait, 8.', searches: [] })) as never;
  const a = await answer({ question: 'A school has 84 students. Each minibus carries 11 students. How many minibuses?' }, ask, (async () => []) as never); expect(a.answer).toMatch(/^8 minibuses/); expect(a.answer).not.toMatch(/Five|Wait/);
});
