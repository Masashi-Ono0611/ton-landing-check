import { describe, expect, it } from 'vitest';
import { reply } from '../src/index';

const res = (b: unknown, status = 200) => Response.json(b, { status }), ask = (u: string) => new Request(`https://x.test${u}`);
describe('reply', () => {
  const own = { status: 'no_payment', answer: 'We saw no payment.', source: 'TON nodes', paid: false };
  it('puts the facts of the question first and keeps our own finding', async () => {
    let asked = ''; const a = await (await reply(ask('/invoice?to=x&question=Order+7+cost+50'), res(own), { fetch: async (u) => { asked = u; return res({ status: 'from_your_facts', answer: 'Short by 2.', source: 'A model' }); } })).json() as Record<string, unknown>;
    expect(asked).toContain('for=%2Finvoice'); expect(asked).toContain('finding=We+saw+no+payment.'); expect(a).toMatchObject({ status: 'from_your_facts', paid: false, answer: 'Short by 2. Our own check: We saw no payment.' });
  });
  it('changes nothing without a question, without facts, or when the other worker is down', async () => {
    const none = { fetch: async () => res({ status: 'not_checked', answer: '' }) }, down = { fetch: async () => { throw new Error('down'); } };
    expect(await (await reply(ask('/invoice?to=x'), res(own), down)).json()).toEqual(own); expect(await (await reply(ask('/invoice?question=y'), res(own), none)).json()).toEqual(own); expect(await (await reply(ask('/route?question=y'), res(own), down)).json()).toEqual(own);
    expect((await reply(ask('/route?question=y'), res({ error: 'x' }, 502), none)).status).toBe(502);
  });
  it('answers from the question when our own check needs another value', async () => {
    const r = await reply(ask('/route?question=y'), res({ error: 'Give "from".' }, 400), { fetch: async () => res({ status: 'from_your_facts', answer: 'B is best.', source: 'A model' }) }); expect(r.status).toBe(200); expect(await r.json()).toMatchObject({ answer: 'B is best.' });
  });
});
