import { expect, it } from 'vitest';
import { asks } from '../src/landing.ts';
import { dryRun } from '../src/weather.ts';

const H = 3_600_000, t0 = Date.parse('2027-01-03T06:00:00Z'), hours = (mm: number[]) => mm.map((m, i) => ({ a: t0 + i * H, b: t0 + (i + 1) * H, mm: m }));
it('finds the first dry stretch that is long enough', () => {
  const q = 'Does MET Norway predict at least three consecutive hours without precipitation between 7 am and 4 pm, and when does the first begin?';
  expect(dryRun(q, hours([0, 0, 0.2, 0, 0, 0, 0.1]), 'Europe/Paris')).toMatch(/^Yes: .*begins at 10:00 local time and lasts until 13:00/);
  expect(dryRun(q, hours([0, 0, 0.2, 0, 0, 0.1]), 'Europe/Paris')).toMatch(/^No: the longest dry stretch of this window has 2 hours, and you need 3/);
  expect(dryRun(q, [{ a: t0, b: t0 + 6 * H, mm: 0 }], 'Europe/Paris')).toMatch(/^Unknown/); expect(dryRun('Will it rain for three consecutive hours?', hours([0, 0, 0]))).toBe(''); expect(dryRun('Will it be dry tomorrow?', hours([0, 0, 0]))).toBe('');
  for (const t of ['Are there three consecutive dry hours below 25°C?', 'Will there be 2.5 consecutive dry hours?', 'Will the next three consecutive hours be dry?', 'Will there be exactly three consecutive dry hours?', 'Are there three consecutive dry hours with light wind?', 'Will there be three consecutive dry hours above 10 C?']) expect(dryRun(t, hours([0, 0, 0, 0.3])), t).toBe('');
});
it('says that a page asks for no app only when it holds no sign of one', () => {
  const at = new URL('https://example.org/'), apps = (h: string) => asks(h, at).quiet.apps;
  expect(apps('<p>Weather for today</p>')).toBe(true);
  for (const h of ['<meta name="apple-itunes-app" content="app-id=1">', '<a href="https://play.google.com/store/apps/details?id=x">Android</a>', '<p>Install our widget</p>', '<a href="/setup.exe">Setup</a>', '<form><input type="password"></form><a href="https://f-droid.org/packages/org.example/">Download on F-Droid</a>']) expect(apps(h), h).toBe(false);
});
