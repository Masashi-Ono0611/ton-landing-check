import { afterEach, expect, it, vi } from 'vitest';
import { LARGEST, node, TooLarge } from '../src/chain.ts';
import { asker, first } from '../src/reader.ts';
import { wash } from '../src/wash.ts';
import { returns } from '../src/policies.ts';
import { topics } from '../src/evidence.ts';
import { holder, role, search } from '../src/search.ts';
import { keys, pick } from '../src/news.ts';

afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });
const says = (...replies: (string | Error)[]) => { const used: string[] = []; return { used, ai: { run: async (m: string) => { const r = replies[used.push(m) - 1]!; if (r instanceof Error) throw r; return { response: r }; } } }; };

it('takes the first whole object of a reply', () => {
  expect(first('Here: {"a":["}{ \\" "]} {"b":1}')).toBe('{"a":["}{ \\" "]}');
  expect(first('{"a":[1]}\nI hope {this} helps')).toBe('{"a":[1]}');
  expect(first('{"a":[1')).toBe(''); expect(first('no object')).toBe('');
});
it('asks no second model when only a remark follows the object', async () => {
  const { ai, used } = says('{"a":[1]}\n{"note":"done"}'); expect(await asker(ai)('r', 't', 'a')).toEqual({ a: [1] }); expect(used).toHaveLength(1);
});
it('asks a third model after two broken replies', async () => {
  const { ai, used } = says('{"a" [', '{"b":[]}', '{"a":[3]}'); expect(await asker(ai)('r', 't', 'a')).toEqual({ a: [3] }); expect(new Set(used).size).toBe(3);
});
it('stops after three', async () => { const { ai, used } = says('x', 'x', 'x'); await expect(asker(ai)('r', 't', 'a', 'strong')).rejects.toThrow(/language model/); expect(used).toHaveLength(3); });
it('asks no third model when the first two were slow', async () => {
  let now = 0; vi.spyOn(Date, 'now').mockImplementation(() => now); const used: string[] = [];
  await expect(asker({ run: async (m) => { used.push(m); now += 15_000; return { response: 'x' }; } })('r', 't', 'a')).rejects.toThrow(); expect(used).toHaveLength(2); vi.restoreAllMocks();
});
it('stops to read a reply of a node that is too large, and asks no other node', async () => {
  let calls = 0, read = 0; vi.stubGlobal('fetch', async () => { calls++; return new Response(new ReadableStream({ pull(c) { read += 1_000_000; c.enqueue(new Uint8Array(1_000_000).fill(32)); } })); });
  await expect(node('ethereum', 'eth_getLogs', [])).rejects.toBeInstanceOf(TooLarge); expect(calls).toBe(1); expect(read).toBeLessThan(LARGEST + 3_000_000);
});
it('reads a normal reply', async () => { vi.stubGlobal('fetch', async () => new Response('{"result":"0xé1"}')); expect(await node('ethereum', 'x', [])).toBe('0xé1'); });
it('looks at fewer blocks when a token is too busy', async () => {
  const asked: number[] = [], token = `0x${'a'.repeat(40)}`;
  const r = await wash({ subject: `${token} on ethereum` }, (async (_c: string, m: string, p: unknown[]) => {
    if (m === 'eth_getCode') return `0x${'60'.repeat(80)}`; if (m === 'eth_blockNumber') return '0x100000'; if (m !== 'eth_getLogs') return null;
    const f = p[0] as { fromBlock: string; toBlock: string }, n = Number(f.toBlock) - Number(f.fromBlock); asked.push(n); if (n > 15) throw new TooLarge('x'); return [];
  }) as never);
  expect(asked).toEqual([4000, 800, 90, 15]); expect(r.status).toBe('not_enough_data'); expect(r.answer).toContain('15 blocks');
});
it('asks the next node after a large page of an error', async () => {
  let calls = 0; vi.stubGlobal('fetch', async () => (calls++ ? new Response('{"result":"0x1"}') : new Response('x'.repeat(LARGEST + 1), { status: 502 })));
  expect(await node('ethereum', 'x', [])).toBe('0x1'); expect(calls).toBe(2);
});
it('says no to worn shoes inside the window, and yes to unworn ones', () => {
  const now = Date.parse('2026-12-30T00:00:00Z');
  expect(returns({ retailer: 'Ordered running shoes from Zappos, wore them on one 5 km run, and want to send them back 45 days after receiving them.' }, now)).toMatchObject({ status: 'condition_not_met', returnable: false });
  for (const t of ['Zappos shoes, never worn, 45 days after delivery', 'Zappos shoes, unworn, 45 days after delivery', 'I used my card at Zappos 45 days ago', 'My credit card was used at Zappos 45 days ago', "Zappos shoes from 45 days ago, I haven't worn or washed them"]) expect(returns({ retailer: t }, now)).toMatchObject({ status: 'inside_window', returnable: true });
  expect(returns({ retailer: 'Zappos shoes that I wore, bought 80 days ago' }, now)).toMatchObject({ status: 'outside_window' });
  expect(returns({ retailer: 'IKEA Australia shelf, I used it once, 5 days ago' }, now)).toMatchObject({ status: 'inside_window' });
  expect(returns({ retailer: 'GOG game, played, bought 12 days ago and used it daily' }, now)).toMatchObject({ returnable: true });
});
it('looks for the subject of a trial and not for the word trial', () => {
  expect(topics('What do randomized trials show about whether invitation to a single screening colonoscopy reduces colorectal cancer incidence and related death?')).toEqual(['screening', 'colonoscopy', 'colorectal', 'cancer', 'incidence', 'death']);
});
it('finds who or what holds a role', async () => {
  expect(role('What is the capital of Canada?')).toEqual({ what: 'capital', of: 'Canada' }); expect(role('Who is the prime minister of the United Kingdom?')).toEqual({ what: 'prime minister', of: 'United Kingdom' }); expect(role('What is the meaning of life?')).toBeNull(); expect(role('capital of Canada')).toBeNull();
  expect(holder({ what: 'president', of: 'France' }, 'Nicolas Sarkozy', 'Nicolas Sarkozy is a former president of France.')).toBeNull(); expect(holder({ what: 'president', of: 'France' }, 'Emmanuel Macron', 'Emmanuel Macron is a politician who has been President of France since 2017.')).toContain('since 2017');
  const pages = [{ title: 'Canada', url: 'c', text: 'Canada is a country. The capital of Canada is Ottawa and it has capital markets.' }, { title: 'Ottawa', url: 'o', text: 'Ottawa is the capital city of Canada. It is in Ontario.' }, { title: 'Toronto', url: 't', text: 'Toronto is not the capital of Canada, but it is large.' }];
  expect(holder({ what: 'capital', of: 'Canada' }, 'Ottawa', pages[1]!.text)).toBe('Ottawa is the capital city of Canada.');
  const r = await search({ query: 'What is the capital of Canada?' }, Date.now(), async (s) => { expect(s[0]).toBe('capital of Canada'); return pages; }); expect(String(r.answer)).toMatch(/^Ottawa\. The page says/);
});
it('finds robots under robotics and autonomy', () => {
  const i = (text: string) => ({ day: '2026-12-30', category: 'Article', story: '', text, url: 'u', paper: 'p' }); expect(pick([i('A humanoid robot runs a marathon'), i('China announces reforms in the autonomous region')], keys('newest robotics and autonomy headlines')).map((x) => x.text)).toEqual(['A humanoid robot runs a marathon']);
});
