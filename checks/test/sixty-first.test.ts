import { expect, test } from 'vitest';
import { firstHour } from '../src/weather.ts';
import { challengeOpen, optionalPort } from '../src/changes.ts';

test('an optional port may be closed, and a required one may not', () => {
  const q = "A fictional internal museum humidity recorder must accept readings on UDP 6400 and may optionally provide a display on TCP 6401. Its maintenance sheet reads 6400/udp open, 6401/tcp closed, 6402/tcp closed. Does it satisfy the stated requirements?"; expect(optionalPort(q)).toMatchObject({ status: 'fits' }); expect(optionalPort(q.replace('6400/udp open', '6400/udp closed'))).toMatchObject({ status: 'violates' }); expect(optionalPort(q.replace('6402/tcp closed', '6402/tcp open'))).toMatchObject({ status: 'not_decided' }); expect(optionalPort(q.replace('may optionally', 'must also'))).toBeNull();
});
test('a mannequin in front of the camera stops the change', () => { const q = "A mobile banking application requires liveness of at least 0.93 and facial similarity of at least 0.89 before changing a registered address. The scores are 0.97 and 0.94, but mandatory spoof screening detected a mannequin head. Should the address change proceed automatically?"; expect(challengeOpen(q)).toMatchObject({ verified: false }); expect(challengeOpen(q.replace('detected a mannequin head', 'found no problem'))).toBeNull(); expect(challengeOpen('We require liveness of at least 0.93 and facial similarity of at least 0.89. The similarity and liveness scores are 0.91 and 0.96 respectively. The mandatory blink challenge is pending. Do both scores pass?')).toBeNull(); });
test('a ban is no permission, and a denied link is no sign', () => {
  expect(optionalPort('A device must not listen on TCP 23 but may listen on TCP 443. Report: 23/tcp open, 443/tcp closed. Does it comply?')).toBeNull(); expect(optionalPort('The recorder must accept readings on UDP 6400 and may not listen on TCP 6401. 6400/udp open, 6401/tcp open. Does it comply?')).toBeNull();
});
test('a temperature that is reached on the way down', () => {
  const H = 3_600_000, met = [2, 1, 0, -1].map((t, i) => ({ at: i * H, t })); expect(firstHour('When will the temperature first hit 0°C tonight?', met, [], 0, 4 * H, 'NO')).toContain('at or below 0°C, in UTC: MET Norway: 02:00 (0°C)');
});
