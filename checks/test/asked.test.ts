import { expect, it } from 'vitest';
import { changedPlace, companyIn, cveIn, hourIn, monthIn, siteIn, withoutDate, withoutTopic } from '../src/asked.ts';

it('finds the one address in a question', () => {
  for (const [a, b] of [['Is api.github.com up?', 'api.github.com'], ['When does the certificate of github.com expire?', 'github.com'], ['Is http://example.com/a?b=1 safe?', 'http://example.com/a?b=1'], ['is hxxp://bad[.]example[.]com/x safe', 'hxxp://bad[.]example[.]com/x'], ['Does gmail.com have DMARC?', 'gmail.com'], ['compare a.com and b.com', 'compare a.com and b.com'], ['Compare https://example.com/A and https://example.com/a', 'Compare https://example.com/A and https://example.com/a'], ['is my site up?', 'is my site up?'], ['example.com', 'example.com']]) expect(siteIn(a!)).toBe(b);
});
it('knows the famous names of bugs', () => {
  expect(cveIn('Log4Shell')).toBe('CVE-2021-44228'); expect(cveIn('How bad is Dirty Pipe?')).toBe('CVE-2022-0847'); expect(cveIn('CVE-2020-1 log4shell')).toBe('CVE-2021-44228'); expect(cveIn('Citrix Bleed 2')).toBe('Citrix Bleed 2'); expect(cveIn('CVE-2021-45046 (log4shell)')).toBe('CVE-2021-45046 (log4shell)'); expect(cveIn('a bug')).toBe('a bug');
});
it('finds the company in a question', () => {
  expect(companyIn('Is Siemens AG an active company in Germany?')).toEqual({ name: 'Siemens AG', where: 'Germany' }); expect(companyIn('What does Stripe do?').name).toBe('Stripe'); expect(companyIn('How many employees does Stripe have?').name).toBe('Stripe'); expect(companyIn('Who is the CEO of Acme Corp?').name).toBe('Acme Corp'); expect(companyIn('Is Acme Real Estate LLC registered in Germany?')).toEqual({ name: 'Acme Real Estate LLC', where: 'Germany' }); expect(companyIn('Is Acme a real company?').name).toBe('Acme'); expect(companyIn('Active Network LLC').name).toBe('Active Network LLC');
});
it('takes the other words away from a place', () => {
  expect(changedPlace('How has Lake Mead changed since 2020?')).toBe('Lake Mead'); expect(changedPlace('Lake Mead')).toBe('Lake Mead');
  expect(withoutTopic('Oklahoma City tornado warning')).toBe('Oklahoma City'); expect(withoutTopic('Los Angeles PM2.5')).toBe('Los Angeles'); expect(withoutTopic('Miami yesterday')).toBe('Miami yesterday');
  expect(withoutDate('Miami yesterday')).toBe('Miami'); expect(withoutDate('Lisbon on Dec 27')).toBe('Lisbon'); expect(withoutDate('What was the weather in Rome on 12/20/2026?')).toBe('What was the weather in Rome'); expect(withoutDate('48.85, 2.35')).toBe('48.85, 2.35');
  expect(monthIn('What was US inflation in November 2026?')).toEqual({ month: 'November 2026', rest: 'What was US inflation?' }); expect(monthIn('inflation 2024')).toBeNull();
});
it('reads the hour that a question about a price means', () => {
  const now = Date.parse('2026-12-30T03:20:00Z'), h = (t: string) => hourIn(t, 'Europe/Berlin', now);
  expect(h('Germany')).toEqual({ text: '2026-12-30T03:00Z', taken: true }); expect(h('Germany tomorrow')).toEqual({ text: '2026-12-31 04:00', taken: true }); expect(h('tomorrow at 6 pm')).toEqual({ text: '2026-12-31 18:00', taken: false });
  expect(h('Germany yesterday').text).toBe('Germany yesterday'); expect(h('2026-12-28T17:00:00Z').taken).toBe(false); for (const x of ['today 18:00Z', 'today 18:00+02:00', 'tomorrow at noon', '6 pm EST']) expect(h(x)).toEqual({ text: x, taken: false }); expect(hourIn('tomorrow 6 pm', 'America/New_York', Date.parse('2026-11-01T04:30:00Z')).text).toBe('2026-11-02 18:00'); expect(h('Dec 28 5pm').text).toBe('Dec 28 5pm');
});
