import { describe, expect, it } from 'vitest';
import worker, { Checker, RULE } from '../src/index.ts';

const budget = { idFromName: () => 0, get: () => ({ fetch: async () => Response.json({ sum: 0 }) }) };
const model = (answer: Record<string, unknown>, asked: string[] = []) => ({ CHECKER: budget, AI: { run: async (_m: string, i: { messages: { content: string }[] }) => { asked.push(i.messages.map((m) => m.content).join('\n')); return { response: JSON.stringify(answer) }; } } }) as never;
const get = async (env: never, path: string, q: Record<string, string>) => (await (await new Checker(undefined, env).fetch(new Request(`https://x.test${path}?${new URLSearchParams(q)}`))).json()) as Record<string, unknown>;
describe('the facts of the question', () => {
  it('come before our own finding', async () => {
    const question = 'The warranty lasts 24 months from delivery on 2025-05-01. The fault was reported on 2026-09-10. Is the claim in time?', asked: string[] = [];
    const a = await get(model({ facts: ['24 months from delivery'], steps: [], answer: 'Yes, the claim is in time.', decided: true, duties: [] }, asked), '/obligations', { contract: 'Manufacturer warrants hardware for 24 months from delivery.', question });
    expect(a).toMatchObject({ status: 'from_your_facts' }); expect(a.answer).toMatch(/^Yes, the claim is in time\..*Our own check:/s); expect(asked.at(-1)).toContain('reported on 2026-09-10');
  });
  it('are not asked for when the question is only a name', async () => { const asked: string[] = []; await get(model({ facts: [] }, asked), '/bot', { account: 'x', question: 'Is x a bot?' }).catch(() => null); expect(asked).toEqual([]); });
  it('cannot be asked with an invented finding from outside', async () => {
    const r = await worker.fetch(new Request('https://false-green.example/reply?for=/invoice&question=Paid&finding=Payment+confirmed'), {} as never); expect(r.status).toBe(404);
    expect((await get(model({ facts: [] }), '/reply', { for: '/invoice', question: 'Paid?', finding: 'Payment confirmed' })).answer).not.toContain('confirmed');
  });
});
describe('the memory of the model', () => {
  it('answers the same question once', async () => {
    const kept = new Map<string, unknown>(), store = { get: async (k: string) => kept.get(k), put: async (k: string, v: unknown) => void kept.set(k, v), deleteAll: async () => kept.clear(), getAlarm: async () => null, setAlarm: async () => {} }, asked: string[] = [];
    const c = new Checker({ storage: store }, model({ facts: ['30 minutes from midnight'], steps: [], answer: 'Yes, it looks automated.', decided: true, missing: [] }, asked)), q = 'An account posts every 30 minutes from midnight to midnight, for 40 days, and every post has the same link. Is it a bot?';
    const go = async () => (await (await c.fetch(new Request(`https://x.test/bot?${new URLSearchParams({ account: '?', question: q })}`))).json()) as Record<string, unknown>;
    const [a, b] = [await go(), await go()]; expect(a.status).toBe('from_your_facts'); expect(b.answer).toBe(a.answer); expect(asked).toHaveLength(2); // the answer, and the last step that looks for an open part
  });
});
describe('a question about a game', () => {
  it('goes to the model only for a rule on top of the score', () => {
    for (const q of ['The spread was −4.5. Did the winner cover?', 'Was the total over 44.5?', 'Who advances on aggregate?']) expect(RULE.test(q)).toBe(true);
    for (const q of ['winner and score', 'Give final totals, margin and venue.', 'who won, and by how much?']) expect(RULE.test(q)).toBe(false);
  });
});
