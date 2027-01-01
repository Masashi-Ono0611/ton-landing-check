import { expect, test } from 'vitest';
import { challengeOpen, conditionalPort } from '../src/changes.ts';
import { table } from '../src/game.ts';
import { savedQuote } from '../src/stated-facts.ts';

const jazz = { name: 'Utah Jazz', page: 'Utah Jazz', league: 'NBA' } as never, bulls = { name: 'Chicago Bulls', page: 'Chicago Bulls', league: 'NBA' } as never;
const own = '\n{{NBA game log start}}\n|- align="center" bgcolor="#ffcccc"\n| 6\n| June 14\n| [[1997–98 Chicago Bulls season|Chicago]]\n| {{NBA game br|date=19980614|home=UTA|pf=86|pa=87}}\n| [[Karl Malone]] (31)\n| 2–4\n|-\n|}';
const away = '\n{{NBA game log start}}\n|- align="center" bgcolor="#ccffcc"\n| 6\n| June 14\n| @ [[1997–98 Utah Jazz season|Utah]]\n| {{NBA game br|date=19980614|home=UTA|pf=87|pa=86}}\n| [[Michael Jordan]] (45)\n| 4–2\n|-\n|}';
const series = '\n{|\n|-\n| Game 6 || June 14 || Utah || 86-87 || \'\'\'Chicago\'\'\'\n|-\n|}';
test('a game of the past is not turned round', () => {
  for (const [text, team] of [[own, jazz], [away, bulls]] as const) expect(table(text, team, 1997)).toMatchObject([{ day: '1998-06-14', hs: 86, as: 87 }]);
  expect(table(series, bulls, 1997)).toEqual([]);
});
test('a picture that is projected', () => { expect(challengeOpen("A self-service bicycle repair workshop requires liveness of at least 0.90 and facial similarity of at least 0.92. The technician scored 0.96 and 0.95 respectively. Image quality passed, but mandatory spoof screening detected a projected facial image. Should the workshop authorize unattended entry?")).toMatchObject({ verified: false }); });
test('a port that is allowed when something is enabled', () => { const q = "A fictional indoor butterfly conservatory requires its climate recorder to accept readings on UDP 6900 and allows TCP 6901 only when remote reporting is enabled. Remote reporting is enabled. The maintenance record shows 6900/udp open and 6901/tcp closed. Does this comply?"; expect(conditionalPort(q)).toMatchObject({ status: 'fits', condition_met: true }); expect(conditionalPort(q.replace('Remote reporting is enabled.', 'Remote reporting is disabled.').replace('6901/tcp closed', '6901/tcp open'))).toMatchObject({ status: 'violates', condition_met: false }); });
test('a price that a display received', () => { expect(savedQuote("Our streaming market display received a Chainlink reference of $32.75 for Snap Inc. (SNAP) at 20:57 UTC on 31 December 2026. At 16:42 UTC on 1 January 2027, what age and trading status belong beside that price?")).toMatchObject({ age_hours: 19.75 }); });
test('enabled is not running, and a pattern is no picture', () => {
  for (const x of ['The server requires TCP 443 and may open TCP 8443 only while backup is running. Backup is enabled but not running. 443/tcp is open. 8443/tcp is open. Does it comply?', 'The server requires TCP 443 and may open TCP 8443 only when recording is enabled. No recording is enabled. 443/tcp is open. 8443/tcp is open. Does it comply?']) expect(conditionalPort(x)?.status ?? 'violates', x).toBe('violates');
  expect(challengeOpen('Verification requires liveness of at least 0.87 and similarity of at least 0.90. Recorded 0.94 and 0.92 respectively. The mandatory liveness check detected a projected infrared dot pattern. This is expected from our depth camera. Can we proceed?')).toBeNull();
});
