import { expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { find, nameIn, otherWays, type Lists } from '../src/sanctions.ts';
import { twoEnds, zoneIn } from '../src/reckon.ts';
import { twoLimits } from '../src/limits.ts';
import { toldEvents } from '../src/parcel.ts';
import { spfSix } from '../src/changes.ts';

const lists = JSON.parse(readFileSync(new URL('../yaml/lists.json', import.meta.url), 'utf8')) as Lists, cities = JSON.parse(readFileSync(new URL('../yaml/cities.json', import.meta.url), 'utf8'));
it('finds a given name in one word or in two', () => {
  for (const n of ['Abdul Malik al-Houthi', 'Abd al-Malik al-Houthi', 'Abdulmalik al-Houthi']) { const on = find(n, lists).filter((h) => h.level !== 'partial').map((h) => h.entry.l); for (const l of ['SDN', 'UN', 'UK', 'EU']) expect(on, `${n} ${l}`).toContain(l); }
  expect(otherWays('Abdul Karim')).toEqual(['AbdulKarim']); expect(otherWays('John Smith')).toEqual([]); expect(find('Abdul Xyzzyq', lists).filter((h) => h.level !== 'partial')).toEqual([]);
});
it('takes the clock of the country that stands behind the town', () => {
  const now = Date.parse('2027-01-01T10:00:00Z'); expect(zoneIn('Queenstown, New Zealand', cities, now)).toBe('Pacific/Auckland'); expect(zoneIn('Queenstown, South Africa', cities, now)).toBe('Africa/Johannesburg'); expect(zoneIn('Nowhereville, Australia', cities, now)).toBeNull();
  const a = twoEnds('A guided rafting expedition in Queenstown, New Zealand, guarantees my passenger spot until 08:40 local time on 2 January 2027 and my fare until 09:15 that morning. At 19:10 UTC on 1 January, no ticket has been issued. How long does each protection last?', cities, now)!;
  expect(a.answer).toContain('Pacific/Auckland'); expect(Object.values(a.minutes_left as Record<string, number>)).toEqual([30, 65]);
});
it('holds a person after a failed mandatory challenge', () => {
  const q = 'A professional licensing board requires liveness of at least 0.90 and face similarity of at least 0.88. An applicant scored 0.96 and 0.95, but the provider reported a failed mandatory lip movement challenge. Image quality passed. Can automatic licensing proceed?';
  expect(twoLimits(q)).toMatchObject({ verdict: 'fail' }); expect(twoLimits(q.replace('reported a failed', 'reported no failed'))?.verdict).not.toBe('fail');
  for (const x of ['Liveness of 0.90 or above and similarity strictly greater than 0.85. A visitor scored 0.94 and 0.95 respectively. Session log: skipped required blink challenge, then disconnected. Approve?', 'Liveness of 0.90 or above and similarity strictly greater than 0.85. A visitor scored 0.94 and 0.95 respectively. A failed mandatory blink challenge would block approval, but the applicant passed it. Approve?']) expect(twoLimits(x), x).toBeNull();
});
it('reads a parcel that customs sent back', () => { expect(toldEvents('It was accepted on 23 December, exported on 26 December and marked returned by destination customs on 31 December.')!.last).toMatch(/^sent back by customs/); expect(toldEvents('The parcel was rejected by customs and is being held for paperwork.')!.last).not.toMatch(/sent back/); });
it('leaves a record that it cannot read whole', () => {
  for (const x of ['Does [IPv6:2001:db8::2] sending to 2001:db8::1 pass "v=spf1 ip6:2001:db8::1 -all"?', 'Does ::ffff:c000:201 pass "v=spf1 ip4:192.0.2.1 -all"?', 'Does 2001:db8::1 pass "v=spf1 ip6:2001:db8::1 -all, mx"?', 'Does 2001:db8::1 pass "v=spf1 ip6:2001:db8::/064 -all"?', 'SPF record `v=spf1 ip6:2001:db8::/32 -all`. Sender IP 192.0.2.1, receiving server 2001:db8::2. Does the sender pass?']) expect(spfSix(x), x).toBeNull();
});
it('reads a name that looks like the start of a question, holds a place, or has no capital', () => {
  for (const [q, n] of [['A new customer gave the name Can Yilmaz. Is that name on the US OFAC SDN list, and what would tell them apart?', 'Can Yilmaz'], ['Our supplier is ruska mornarica. Could you check whether the EU consolidated list names them?', 'ruska mornarica'], ['Could you check whether the EU consolidated list names Al-Qaida in Syria, and under which programme?', 'Al-Qaida in Syria']] as const) expect(nameIn(q, lists), q).toBe(n);
  expect(nameIn('Can Boeing be paid, or is it on the OFAC list?', lists)).toBe('Boeing'); expect(nameIn('Our supplier is well known here. Is Everest Foods on the EU list?', lists)).toBe('Everest Foods');
});
it('calls a failed challenge a failed challenge, and no attack', () => {
  const q = 'A climbing centre requires liveness of at least 0.93 and facial similarity of at least 0.89 for unattended entry. The visitor scored 0.97 and 0.94, but the mandatory eye-tracking challenge failed. Capture quality passed. Should the gate open automatically?';
  expect(twoLimits('Liveness of 0.90 or above and similarity strictly greater than 0.85. A visitor scored 0.94 and 0.95 respectively. The mandatory blink challenge failed. Can we approve if the applicant later passed it on retry?')).toBeNull();
  expect(twoLimits(q)!.answer).toMatch(/^No, not automatically: the eye-tracking challenge is mandatory and failed\. Good scores/);
});
it('reads the last event of a parcel that waits for a flight', () => { expect(toldEvents('My parcel was accepted on 27 December 2026, exported on 29 December and marked awaiting space on a connecting flight on 31 December.')!.last).toMatch(/^waiting for transport/); expect(toldEvents('It was accepted on 3 December. The tracking data was exported on 5 December.')!.last).toBe('picked up');
  for (const x of ['UPS says delivered. Tracking details exported on 12 May. Where is my parcel?', 'UPS says delivered. I am waiting for a flight home. Was my parcel delivered?']) expect(toldEvents(x)!.last, x).toBe('delivered'); });
