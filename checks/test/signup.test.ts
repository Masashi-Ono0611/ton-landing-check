import { describe, expect, it } from 'vitest';
import { signs, signup } from '../src/signup.ts';
const bad = async (d: string) => d === 'mailinator.com', rep = (verdict: string, more = {}) => async () => ({ status: verdict === 'not listed' ? 'not_listed' : 'listed', verdict, listed_on: ['IPsum'], lists_read: 7, answer: '', ...more }), mx = async () => ({ status: 0, count: 1, plain: ['10 mx.a.com.'] });
describe('/signup', () => {
  it('takes the domain of an address and not the name in front of it', async () => {
    const asked: string[] = []; await signup({ subject: 'New account: email maria.keller@mailinator.com, card BIN 424242' }, async (d) => { asked.push(d); return d === 'mailinator.com'; }, rep('not listed'), mx); expect(new Set(asked)).toEqual(new Set(['mailinator.com']));
    for (const t of ['Six accounts opened today from one device', 'eleven accounts from the same IP', 'device shared by three accounts', '5 sign-ups in 10 minutes', '12 accounts per device']) expect(signs(t).map((x) => x.sign), t).toContain('many accounts or attempts from one source');
    for (const t of ['two accounts on different devices, one in London', 'one account from one device']) expect(signs(t).map((x) => x.sign), t).not.toContain('many accounts or attempts from one source');
  });
  it('adds up what it looked up and what the text says, each thing once', async () => {
    const a = await signup({ subject: 'Signup: IP 185.220.101.1 (Tor), headless browser fingerprint, disposable email x@mailinator.com' }, bad, rep('anonymous', { tor_exit: true }), mx);
    expect(a.signals).toHaveLength(3); expect(a).toMatchObject({ status: 'graded', risk_level: 'critical' }); expect(a.risk_score).toBeCloseTo(0.84, 1);
  });
  it('does not count what is denied', () => {
    expect(signs('No VPN, not a headless browser. VPN: false. proxy=no, tor: none')).toEqual([]);
    expect(signs('Not from the EU. VPN used, 14 accounts from the same device').map((s) => s.sign)).toEqual(['a hidden origin', 'many accounts or attempts from one source']);
  });
  it('gives a calm account a low grade and no facts no grade', async () => {
    expect(await signup({ subject: 'Customer for 6 years, KYC passed, usual device, IP 8.8.8.8, mail a@example.com' }, bad, rep('not listed'), mx)).toMatchObject({ risk_level: 'low', signals: [] });
    expect(await signup({ subject: 'Is this user a fraud?' }, bad, rep('not listed'), mx)).toMatchObject({ status: 'not_enough', risk_score: null });
  });
  it('says what it could not look up', async () => {
    const a = await signup({ subject: 'IP 45.83.x.x, headless browser, disposable email domain' }, bad, rep('not listed'), mx); expect(a.answer).toContain('45.83.x.x is not a complete address'); expect(a.risk_level).toBe('high');
    expect((await signup({ subject: 'IP 8.8.4.4' }, bad, async () => { throw new Error('x'); }, mx)).status).toBe('not_enough');
  });
  it('knows a mail domain that cannot get mail', async () => { expect((await signup({ subject: 'mail a@nowhere.example' }, bad, rep('not listed'), async () => ({ status: 3, count: 0, plain: [] }))).signals).toHaveLength(1); });
  it('reads a bare mail domain', async () => { expect((await signup({ subject: 'user a, mail domain mailinator.com' }, bad, rep('not listed'), mx)).signals).toEqual(['a throwaway mail address (+0.45, looked up): mailinator.com is on the public list of disposable domains']); });
  it('takes an unread source for unknown and not for a good or a bad sign', async () => {
    const dead = async () => ({ status: 2, count: 0, plain: [] }), broken = async () => { throw new Error('x'); };
    expect(await signup({ subject: 'a@example.org' }, bad, rep('not listed'), dead)).toMatchObject({ signals: [] }); expect((await signup({ subject: 'a@example.org' }, broken, rep('not listed'), dead)).status).toBe('not_enough');
    expect((await signup({ subject: 'IP 10.0.0.1' }, bad, async () => ({ status: 'not_public', answer: '' }), mx)).status).toBe('not_enough');
  });
  it('finds a short IPv6 address and does not take one account for many', async () => {
    expect((await signup({ subject: 'from 2606:4700::1111 at 12:30:45' }, bad, rep('malicious'), mx)).signals).toHaveLength(1); expect(signs('1 account on this device')).toEqual([]); expect(signs('12 accounts on this device')).toHaveLength(1);
  });
  it('knows card trials, borrowed identities and value that is gone at once', () => {
    const say = (s: string) => signs(s).map((x) => x.sign);
    expect(say('9 rapid checkout attempts with sequential card numbers on an anonymous prepaid card')).toEqual(['trial of card numbers', 'value that cannot be called back']);
    expect(say('uses the tax number of a dead person with an invented name')).toEqual(['a stolen or reused identity']); expect(say('fingerprint linked to dozens of accounts')).toEqual(['many accounts or attempts from one source']);
    expect(say('The customer buys a book and pays by card. No gift card, no data breach.')).toEqual([]); for (const calm of ['lives in the same country', 'Account takeover protection enabled', 'System generated account number', '0 failed payment attempts', 'Password was not pasted', 'Newly opened restaurant']) expect(say(calm), calm).toEqual([]);
    expect(say('newly minted phone, password pasted, 6 failed payment attempts')).toHaveLength(3);
  });
});
