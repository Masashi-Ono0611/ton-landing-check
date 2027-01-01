import { expect, it } from 'vitest';
import { after, settle } from '../src/asks.ts';
import { quotas } from '../src/quotas.ts';

it('every pair of a use and its limit is ranked', () => {
  const a = quotas('Our indexing platform peaked at 490 tracked contracts out of 500, 84 million monthly event records out of 100 million and 135 active subscriptions out of 150. Which quota should we negotiate first, and how much room remains in each?')!;
  expect(a.resources).toMatchObject([{ rank: 1, name: 'tracked contracts', left: 10, used_pct: 98 }, { rank: 2, name: 'active subscriptions', left: 15, used_pct: 90 }, { rank: 3, name: 'monthly event records', left: 16e6, used_pct: 84 }]);
  const b = quotas('Our managed data warehouse averaged 15 concurrent queries but peaked at 96 of 100 permitted. Peak temporary storage reached 720 GB of 800 GB, while scheduled jobs reached 54 of 60. How should we rank these constraints?')!;
  expect(b.resources).toMatchObject([{ rank: 1, name: 'concurrent queries' }, { rank: 2, name: 'temporary storage', left: 80 }, { rank: 2, name: 'scheduled jobs', left: 6 }]); expect(b.answer).toMatch(/have the same share/);
  const c = quotas('Our cloud notification platform peaked at 38,000 push notifications per minute against a ceiling of 40,000, 995 registered applications out of 1,000 and 14 million device subscriptions out of 20 million. Which allowance should we renegotiate first?')!;
  expect(c.resources).toMatchObject([{ name: 'registered applications', used_pct: 99.5 }, { name: 'push notifications per minute', used_pct: 95 }, { name: 'device subscriptions', used_pct: 70 }]);
  const d = quotas('Our cloud gaming platform recorded maximum usage of 396 simultaneous player sessions against 400 allowed, 720 Mbps of a 900 Mbps streaming allowance and 84 active game instances out of 120. Which capacity increase should come first?')!;
  expect(d.resources).toMatchObject([{ name: 'simultaneous player sessions' }, { name: 'streaming', used: 720, unit: 'Mbps' }, { name: 'active game instances' }]);
});
it('a number that it cannot place leaves the question to others', () => {
  for (const q of ['CPU peaks at 90 of 100 cores and disk at 40 of 50 TB, which is first after we add 20 cores?', 'We use 14 of 20 million records and 5 of 10 seats. Which first?', 'We use 500 GB of 2 TB and 5 of 10 seats. Which comes first?', 'We use 90 of 100 seats. Which first?', 'Two of our 3 servers use 90 of 100 connections and 5 of 10 disks. Which first?', 'We have 10 requests remaining out of 100 and 80 credits remaining out of 100. Which quota is closest to its end?', 'Queries use 90 of 100 and seats 5 of 10, and the load grows weekly. Which first?']) expect(quotas(q), q).toBeNull();
});
it('two separate ties stay separate', () => {
  const a = quotas('Rank 90 requests out of 100, 90 connections out of 100, 50 jobs out of 100 and 50 subscriptions out of 100.')!;
  expect(a.answer).toMatch(/requests and connections have the same share \(90%\)\. jobs and subscriptions have the same share \(50%\)\./);
});
it('a balance or a deadline is no limit of an approval', () => {
  const base = { status: 'graded', source: 'x', as_of: 'x', answer: 'Risk MEDIUM.' }, ask = (s: string) => after('/tx-risk', s, base).answer;
  expect(ask('I hold 500 USDC. What can a token approval for an unspecified amount let the spender take?')).not.toMatch(/up to 500/);
  expect(ask('A kiosk asks me to authorize an ERC-20 approve call granting its contract 80 USDC for a deposit. What risk?')).toMatch(/take up to 80 USDC/);
  const max = '115792089237316195423570985008687907853269984665640564039457584007913129639935';
  expect(settle('/tx-risk', `My ERC-20 permit approves 10 USDC with deadline ${max}. What is the risk?`)?.allowance).not.toBe('unlimited');
  expect(settle('/tx-risk', `A page presents an ERC-20 approve with an allowance of ${max} raw units. How risky?`)).toMatchObject({ risk_level: 'high', allowance: 'unlimited' });
});
