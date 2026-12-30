import { afterEach, describe, expect, it, vi } from 'vitest';
import { asleep, awake, codesOf, CHAINS, node, nodesOf } from '../src/chain.ts';
import { given, story, WANTS } from '../src/given.ts';
import { described } from '../src/txrisk.ts';

const TICKETS = 'The help desk got 400 tickets in January 2026. First replies came late on 7, and another 13 were closed without any reply. Late and unanswered tickets both miss the one-hour promise. The SLA asks for 98%. What was the on-time rate?';
describe('facts of the question', () => {
  it('counts the rate of a service level from the cases in the question', async () => {
    expect(story(TICKETS)).toBe(true);
    const base = { status: 'not_covered', answer: 'We could not read a public record.' };
    const says = (o: object) => (async () => o) as never;
    const a = await given(base, TICKETS, WANTS.sla, says({ facts: ['400 tickets', 'late on 7', '13 were closed without any reply', 'The SLA asks for 98%'], steps: ['400 - 7 - 13 = 380', '380 / 400 * 100 = 95'], answer: 'The on-time rate was 95%, so the SLA of 98% was missed.', decided: true, measured_pct: 95, compliant: false }));
    expect(a).toMatchObject({ status: 'from_your_facts', measured_pct: 95, compliant: false });
    const b = await given(base, TICKETS, WANTS.sla, says({ facts: ['400 tickets'], steps: ['400 - 7 - 13 = 380', '380 / 400 = 95%'], answer: 'The rate was 95%, below 98%.', decided: true })); expect(b.status).toBe('from_your_facts');
    for (const steps of [['400 - 20 = 380', '380 / 400 * 100 = 95'], ['400 - 20 = 380 on‑time tickets', '380 / 400 * 100 = 95%']]) expect((await given(base, TICKETS, WANTS.sla, says({ facts: ['400 tickets'], steps, answer: 'No, the on-time rate was 95%, below the 98% target.', decided: true }))).status, steps[0]).toBe('from_your_facts');
    expect(await given(base, TICKETS, WANTS.sla, says({ facts: ['400 tickets'], steps: ['400 - 25 = 375', '375 / 400 * 100 = 93.75'], answer: 'The rate was 93.75%.', decided: true }))).toBe(base);
    let n = 0; const good = { facts: ['400 tickets'], steps: ['400 - 7 - 13 = 380', '380 / 400 * 100 = 95'], answer: 'The rate was 95%, 3 points below 98%.', decided: true };
    expect((await given(base, TICKETS, WANTS.sla, (async () => (n++ ? good : { ...good, answer: 'The rate was 96.8%.' })) as never)).status).toBe('from_your_facts'); expect(n).toBe(2);
    const shop = 'I bought 3 tickets at 20 dollars each within the month, and the rules say no refund. What did I pay in total?'; expect(await given(base, shop, WANTS.sla, says({ facts: ['3 tickets at 20 dollars each'], steps: ['3 * 20 = 60'], answer: 'You paid 80 dollars.', decided: true }))).toBe(base);
    expect(await given(base, TICKETS, WANTS.sla, says({ facts: ['400 tickets'], steps: [], answer: 'The rate was 96.8%.', decided: true }))).toBe(base);
  });
  it('sees a second payment for the same invoice, and no word that only sounds like it', () => {
    const twice = (t: string) => described(t).some((s) => s.why.includes('two times'));
    for (const t of ['vendor invoice 4471 for $18,420.00 was paid at 09:10 and an identical payment for the same invoice is queued at 10:02', 'Customer was charged twice for one order', 'Invoice 88 already paid on Monday, a new wire for it is scheduled today', 'possible duplicate invoice from Acme', 'These two transactions are identical']) expect(twice(t), t).toBe(true);
    for (const t of ['Payment of $40 to a known shop, no duplicate payment', 'No duplicate payments were found', 'I sent payment to the supplier', 'Monthly rent, $900, same device', 'Payment for two identical chairs, $80']) expect(twice(t), t).toBe(false);
  });
});
describe('nodes that sleep', () => {
  it('asks the second provider for three addresses at a time', async () => {
    const sizes: number[] = []; vi.stubGlobal('fetch', async (u: string, o: { body: string }) => { const l = JSON.parse(o.body) as { id: number }[]; if (!u.includes('drpc')) return new Response('{}', { status: 429 }); sizes.push(l.length); return new Response(JSON.stringify(l.map((x) => ({ id: x.id, result: `0x0${x.id % 10}` })))); });
    expect(await codesOf('base', Array.from({ length: 7 }, (_, i) => `0x${i}`))).toEqual(['0x00', '0x01', '0x02', '0x03', '0x04', '0x05', '0x06']); expect(sizes).toEqual([3, 3, 1]);
  });
  afterEach(() => { vi.unstubAllGlobals(); ['base', 'arbitrum'].forEach((c) => CHAINS[c]!.urls.forEach(awake)); });
  it('asks a node without an answer last, for one minute', async () => {
    const [a, b] = CHAINS.arbitrum!.urls as [string, string], asked: string[] = [];
    vi.stubGlobal('fetch', async (u: string) => { asked.push(u); if (u === a) throw new DOMException('late', 'TimeoutError'); return new Response('{"result":"0x1"}'); });
    expect(await node('arbitrum', 'eth_blockNumber', [])).toBe('0x1'); expect(await node('arbitrum', 'eth_blockNumber', [])).toBe('0x1');
    expect(asked).toEqual([a, b, b]);
    awake(a); asleep(a, 0); expect(nodesOf('arbitrum', 59_000).map((x) => x.url)).toEqual([b, a]); expect(nodesOf('arbitrum', 60_001).map((x) => x.url)).toEqual([a, b]);
  });
});
