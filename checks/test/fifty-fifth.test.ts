import { expect, test } from 'vitest';
import { mustListen } from '../src/changes.ts';
import { inRange } from '../src/ip.ts';
import { newsTopic } from '../src/news.ts';

test('a required port that is closed, and another protocol in its place', () => {
  const q = "A fictional indoor climbing center requires its scoreboard to accept results on UDP 4600 and prohibits all other listeners. The maintenance sheet shows 4600/udp closed, 4600/tcp open and 4601/udp closed. What discrepancies should the administrator record?";
  expect(mustListen(q)).toMatchObject({ missing: ['4600/udp'], not_allowed: ['4600/tcp'] }); expect(mustListen(q.replace('4600/udp closed, 4600/tcp open', '4600/udp open, 4600/tcp closed'))).toMatchObject({ status: 'fits' }); expect(mustListen(q.replace('4600/udp closed, 4600/tcp open', '4600/udp open|filtered, 4600/tcp closed'))).toMatchObject({ status: 'not_decided' });
  expect(mustListen('Policy requires HTTPS on TCP 443 and prohibits all other listeners. 443/tcp open, 22/tcp filtered. Are we compliant?')!.answer).toMatch(/^Not decided/);
  for (const x of ['Our policy requires DNS on TCP 53 and UDP 53 and prohibits all other listeners. 53/tcp open, 53/udp open. Any violations?', 'Policy requires HTTPS on TCP 443 and prohibits all other listeners. We checked just 443/tcp open. Does the server comply?', q.replace('4600/udp closed, ', ''), q.replace('prohibits all other listeners', 'allows other listeners')]) expect(mustListen(x), x).toBeNull();
});
test('an address in a range', () => {
  expect(inRange('66.249.66.1', '66.249.66.0/27')).toBe(true); expect(inRange('66.249.66.40', '66.249.66.0/27')).toBe(false); expect(inRange('2001:4860:4801:10::5', '2001:4860:4801:10::/64')).toBe(true); expect(inRange('8.8.8.8', '2001:4860:4801:10::/64')).toBe(false); expect(inRange('8.8.8.8', 'x')).toBe(false);
});
test('the topic of a long question for headlines', () => {
  expect(newsTopic("For a global environmental briefing dated 1 January 2027, which major developments involving international climate agreements or national greenhouse gas reduction commitments appeared in Wikipedia's current-events portal since 30 December 2026? Please include dated headlines and links to the reporting outlets.")).toBe('international climate agreements or national greenhouse gas reduction commitments'); expect(newsTopic('Which aircraft accidents involving Boeing were reported in January?')).toContain('accidents');
});
