import { expect, it } from 'vitest';
import { addressOf, spfSix } from '../src/changes.ts';

it('walks a record with IPv6', () => {
  const q = "Our sole SPF record reads 'v=spf1 ip4:192.0.2.90 ip6:2001:db8:45::1 -all'. How would a receiver evaluate senders at 192.0.2.90, 2001:db8:45::1 and 2001:db8:45::2, and how many lookup-counting terms would each evaluation encounter?";
  expect(spfSix(q)!.results).toEqual([{ ip: '192.0.2.90', spf_result: 'pass', matched: 'ip4:192.0.2.90' }, { ip: '2001:db8:45::1', spf_result: 'pass', matched: 'ip6:2001:db8:45::1' }, { ip: '2001:db8:45::2', spf_result: 'fail', matched: '-all' }]);
  expect((spfSix(q.replace('45::1 -all', '45::/48 ~all'))!.results as { spf_result: string }[]).map((x) => x.spf_result)).toEqual(['pass', 'pass', 'pass']);
  for (const x of [q.replace(' -all', ' include:example.net -all'), q.replace('45::2', '45::2::1'), q.replace('ip4:192.0.2.90 ip6', 'ip4:192.0.2.900 ip6'), 'Our SPF record is v=spf1 ip4:192.0.2.90 -all. What happens at 192.0.2.91?']) expect(spfSix(x), x).toBeNull();
});
it('reads an address', () => {
  expect(addressOf('::1')!.n).toBe(1n); expect(addressOf('2001:db8::')!.n).toBe(0x20010db8n << 96n); expect(addressOf('1:2:3:4:5:6:7:8')!.bits).toBe(128);
  for (const x of ['1:2:3', '1::2::3', '1:2:3:4:5:6:7:8:9', '12345::', ':1:2:3:4:5:6:7', '1.2.3.256', '1:2:3:4:5:6:7:8::']) expect(addressOf(x), x).toBeNull();
});
