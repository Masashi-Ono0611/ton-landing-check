import { expect, it } from 'vitest';
import { smallNumber } from '../src/hash.ts';
import { twoLimits } from '../src/limits.ts';
import { bothWords } from '../src/news.ts';
import { described } from '../src/txrisk.ts';

it('knows a file that holds one small number', async () => { expect(await smallNumber('ad57366865126e55649ecb23ae1d48887544976efea46a48eb5d85a6eeb4d306', 'SHA-256')).toBe('100'); expect(await smallNumber('0'.repeat(64), 'SHA-256')).toBeNull(); });
it('sees a payment that is split to escape surveillance', () => { expect(described("It wants to send twenty transfers of 0.1 ETH to new wallets, expressly to escape its exchange's transaction surveillance.").reduce((n, s) => n + s.weight, 0)).toBeGreaterThanOrEqual(50); expect(described('I paid $200 for curtains to avoid surveillance by my neighbor.').reduce((n, s) => n + s.weight, 0)).toBe(0); });
it('reads an abandoned challenge, and two words that are mandatory', () => {
  expect(twoLimits('A serviced office requires liveness of at least 0.90, facial similarity of at least 0.87 and a successful randomized head-tilt challenge before issuing visitor badges. Scores were 0.96 and 0.93, image quality passed, but the challenge was abandoned. Can the badge be issued automatically?')).toMatchObject({ verdict: 'fail', liveness_score: 0.96 });
  expect(twoLimits('We require liveness of at least 0.90 and similarity of at least 0.85 and a successful blink challenge. She scored 0.94 and 0.95 respectively. The challenge was interrupted briefly but resumed and passed. Does she qualify?')?.verdict ?? 'review').not.toBe('fail');
  expect(bothWords('Could you search recent news using both mandatory keywords “diamonds” and “Botswana” and return the headline?')).toMatch(/diamonds.*Botswana/i);
});
