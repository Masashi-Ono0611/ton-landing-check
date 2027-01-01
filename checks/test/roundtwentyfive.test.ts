import { expect, it } from 'vitest';
import { toldEvents } from '../src/parcel.ts';
import { given, WANTS } from '../src/given.ts';
import { fraud } from '../src/records.ts';
import { signup } from '../src/signup.ts';
import { savedQuote, spfWalk } from '../src/stated-facts.ts';
import { numbersIn } from '../src/uptime.ts';
import { tempChange } from '../src/weather.ts';
import { material } from '../src/words.ts';

it('SPF records in the question are walked, and a real lookup is never guessed', () => {
  const q = (a: string, ip: string) => `Our domain publishes '${a}'. The policy at example.net is 'v=spf1 include:example.org -all', and example.org publishes 'v=spf1 ip4:192.0.2.0/25 -all'. What SPF result and lookup count apply to ${ip}?`;
  expect(spfWalk(q('v=spf1 include:example.net -all', '192.0.2.117'))).toMatchObject({ spf_result: 'pass', dns_lookups: 2 });
  expect(spfWalk(q('v=spf1 include:example.net ~all', '192.0.2.200'))).toMatchObject({ spf_result: 'softfail', dns_lookups: 2 });
  expect(spfWalk(q('v=spf1 redirect=example.net', '192.0.2.200'))).toMatchObject({ spf_result: 'fail' });
  for (const a of ['v=spf1 mx include:example.net -all', 'v=spf1 include:other.example -all', 'v=spf1 a -all']) expect(spfWalk(q(a, '192.0.2.117'))).toBeNull();
});
it('the age of a saved price follows the clock of New York', () => {
  const r = savedQuote('We saved $480 at 16:00 New York time on 31 December 2026. At noon New York time on 1 January 2027, how old is it?')!;
  expect(r).toMatchObject({ age_hours: 20, market_open: false }); expect(r.answer).toContain('20 hours old');
  // The clocks go forward on 14 March 2027, so one hour is missing.
  expect(savedQuote('Saved at 16:00 New York time on 13 March 2027. At 16:00 New York time on 14 March 2027, how old is it?')).toMatchObject({ age_hours: 23 });
  expect(savedQuote('Saved at midnight New York time on 14 March 2027. How old is it at 4:00 New York time on 14 March 2027?')).toMatchObject({ age_hours: 3 });
  expect(savedQuote('Saved at 16:00 New York time on 31 December 2026. How old is it?')).toBeNull();
});
it('maintenance inside the outage comes off the outage too, if the contract says so', () => {
  const q = 'A portal promises 99.95% availability over 24 consecutive days. Its only interruption lasted 18 minutes, including four minutes of scheduled maintenance excluded from both eligible time and downtime. Did it comply?';
  const r = numbersIn(q, '')!; expect(r.compliant).toBe(true); expect(r.answer).toContain('18 - 4 = 14');
});
it('a postponed delivery is the latest event, and not the pickup', () => {
  expect(toldEvents('It was accepted on 23 December, reached the destination depot on 29 December and was marked delivery postponed until 4 January.')).toMatchObject({ done: false, last: expect.stringContaining('put off') });
  expect(toldEvents('Tracking says delivery was rescheduled from Friday to Wednesday.')).toMatchObject({ last: expect.stringContaining('another time') });
});
it('positions count from the start of the text after its label', () => {
  const t = 'Could you list the people in this report with zero-based spans? Text: Ben Hall swam in Nice. Hall qualified.';
  expect(material(t, {}).from).toBe(t.indexOf('Ben'));
});
it('the change of the temperature is between the two ends', () => {
  const at = (h: number) => Date.UTC(2027, 0, 2, h), met = [[7, 2], [8, -1], [11, 5]].map(([h, t]) => ({ at: at(h!), t: t! }));
  expect(tempChange('How much will the temperature change between 7 am and 11 am?', met, at(7), at(11), 'NO', 'UTC')).toContain('rises by 3°C: 2°C at 07:00 and 5°C at 11:00');
  expect(tempChange('How much rain falls between 7 am and 11 am, and what is the temperature?', met, at(7), at(11), 'NO', 'UTC')).toBe('');
});
const says = (x: unknown) => (async () => x) as never;
it('a wish to skip the check is a sign, and the rule not to skip it is none', async () => {
  const ask = (subject: string) => fraud({ subject }, says({ signals: [{ kind: 'changed_bank_details', words: 'changed bank details' }] }));
  expect((await ask('The supplier changed bank details. Please skip the usual verification.')).answer).toContain('skip the usual check');
  expect((await ask('The supplier changed bank details. Why not skip approval today?')).answer).toContain('skip the usual check');
  for (const t of ['Do not skip verification.', 'Never bypass approval.', 'Read why not to skip verification.', "Don't ignore the process."]) expect((await ask(`The supplier changed bank details. ${t}`)).answer).not.toContain('skip the usual check');
});
it('only a confirmed mail shows access to the mailbox', async () => {
  const on = async (subject: string) => (await signup({ subject }, async () => true)).answer;
  expect(await on('The applicant used a disposable email at mailinator.com and verified the email address.')).toContain('could open this mailbox');
  expect(await on('The applicant used a disposable email at mailinator.com. The phone number was verified.')).not.toContain('could open this mailbox');
});
it('a sum that is wrong is not shown, also if each number stands in the question', async () => {
  const base = { status: 'x', answer: 'Base.' }, q = 'We handled 770 tickets in March and 720 tickets in April, and 25 staff worked on them in both months. How many more in March?', facts = ['770 tickets in March', '720 tickets in April'];
  const bad = await given(base, q, WANTS.sla, says({ facts, steps: ['770 - 720 = 25'], answer: 'March had 25 more.', decided: true })); expect(bad.answer).not.toContain('25 more');
  const good = await given(base, q, WANTS.sla, says({ facts, steps: ['770 - 720 = 50'], answer: 'March had 50 more.', decided: true })); expect(good.answer).toContain('50 more');
});
