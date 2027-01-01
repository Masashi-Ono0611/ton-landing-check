import { expect, test } from 'vitest';
import { unread, withoutMean } from '../src/given.ts';

test('a mean that is left out is no gap in the answer', () => {
  const q = "Our hosted reservation platform averaged 40 simultaneous bookings but reached 176 against a limit of 200. Peak availability checks reached 2,970 of 3,000 per minute, and property listings reached 720 of 900. Which constraint should we address before the holiday rush?", a = { status: 'ranked', answer: "First: availability checks, at 99% of the limit. In order: 1. availability checks: 2,970 of 3,000 = 99%, 30 left; 2. simultaneous bookings: 176 of 200 = 88%, 24 left; 3. property listings: 720 of 900 = 80%, 180 left. None is over its limit. A share says how near the limit is and not how fast it comes nearer: look at the growth and at how long a higher limit takes to get. A peak comes from samples, so a shorter peak between two samples can be higher." } as never; expect(unread(q, a).missing.length).toBeGreaterThan(0); expect(unread(withoutMean(q), a).missing).toEqual([]);
  expect(withoutMean('We averaged 90 calls against a limit of 100. Which is nearest?')).toContain('90'); expect(withoutMean('We averaged 90 calls. What is the mean per hour?')).toContain('90');
});
