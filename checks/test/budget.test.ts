import { expect, it } from 'vitest';
import { DAILY, RESERVE, add, cost, metered } from '../src/budget.ts';
import { asker, Spent } from '../src/reader.ts';

const store = () => { const m = new Map<string, unknown>(); return { get: async (k: string) => m.get(k), put: async (k: string, v: unknown) => void m.set(k, v) }; };
const reply = { choices: [{ message: { content: '{"list":[]}' } }], usage: { prompt_tokens: 1_000_000, completion_tokens: 1_000_000 } };

it('starts no model when the day has used its share, and starts again on the next day', async () => {
  const s = store(); let now = Date.UTC(2026, 11, 30, 23), runs = 0;
  const ask = asker(metered({ run: async () => { runs++; return reply; } }, (n) => add(s, n, now)));
  await ask('r', 'one', 'list'); expect(await add(s, 0, now)).toBe(18182 + 27273);
  await ask('r', 'two', 'list'); await ask('r', 'three', 'list'); expect(await add(s, 0, now)).toBeGreaterThan(DAILY);
  await expect(ask('r', 'four', 'list')).rejects.toBeInstanceOf(Spent); expect(runs).toBe(3);
  now += 2 * 3_600_000; await ask('r', 'five', 'list'); expect(runs).toBe(4);
});
it('starts no model when the counter does not answer', async () => {
  let runs = 0; const ai = metered({ run: async () => { runs++; return reply; } }, async () => { throw new Error('gone'); })!;
  await expect(ai.run('m', {})).rejects.toThrow('gone'); expect(runs).toBe(0);
});
it('books a reply without numbers as an expensive one', () => { expect(cost('@cf/openai/gpt-oss-20b', {})).toBe(RESERVE); expect(cost('other', reply)).toBe(RESERVE); expect(cost('@cf/openai/whisper-large-v3-turbo', { transcription_info: { duration: 3000 } })).toBe(2332); });
it('keeps to the limit when many calls come at once, and gives back what a failed call had set aside', async () => {
  const s = store(); let line: Promise<unknown> = Promise.resolve(), runs = 0;
  const book = (n: number) => { const p = line.then(() => add(s, n)); line = p; return p; };
  const slow = metered({ run: async () => { runs++; await new Promise((r) => setTimeout(r, 5)); return {}; } }, book)!;
  await Promise.allSettled(Array.from({ length: 300 }, () => slow.run('m', {}))); expect(runs).toBe(DAILY / RESERVE); expect(await add(s, 0)).toBe(DAILY);
  const t = store(); await expect(metered({ run: async () => { throw new Error('down'); } }, (n) => add(t, n))!.run('m', {})).rejects.toThrow('down'); expect(await add(t, 0)).toBe(0);
});
