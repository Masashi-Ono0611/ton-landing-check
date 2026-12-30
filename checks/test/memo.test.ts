import { expect, it } from 'vitest';
import { hoursFor, keyOf, memo, type Store } from '../src/memo.ts';
const shop = () => { const m = new Map<string, unknown>(), at = { v: null as number | null }; return { m, at, store: { get: async (k) => m.get(k), put: async (k, v) => { m.set(k, v); }, deleteAll: async () => m.clear(), getAlarm: async () => at.v, setAlarm: async (t) => { at.v = t; } } as Store }; };
it('answers the same question once, also when it comes twice at the same time', async () => {
  const { m, at, store } = shop(); let n = 0; const make = async () => { n++; await new Promise((r) => setTimeout(r, 5)); return { status: 'ok', answer: `${n}` }; };
  const two = await Promise.all([memo(store, 'a:1', 24, make, 1), memo(store, 'a:1', 24, make, 1)]); expect(two[0]).toEqual(two[1]); expect(n).toBe(1);
  await memo(store, 'a:1', 24, make, 2); expect(n).toBe(1);
  await memo(store, 'a:1', 24, make, 25 * 3_600_000); expect(n).toBe(2);
  expect(at.v).toBe(1 + 24 * 3_600_000); expect(m.size).toBe(1);
});
const h = (p: string, q: string) => hoursFor(p, new URLSearchParams(q));
it('does not keep "not checked", and nothing for live values', async () => {
  const { m, store } = shop(); let n = 0; const make = async () => { n++; return { status: 'not_checked', answer: '' }; };
  await memo(store, 'a:1', 24, make); await memo(store, 'a:1', 24, make); expect(n).toBe(2); expect(m.size).toBe(0);
  await memo(store, 'a:1', 0, async () => ({ status: 'ok', answer: '' })); expect(m.size).toBe(0);
  expect([h('/price', ''), h('/regression', ''), h('/grammar', ''), h('/review', 'code=https://github%2Ecom/a/b/pull/1')]).toEqual([0, 0, 24, 3]);
});
it('makes one key for the same question and another for another text', async () => {
  const k = (s: string) => keyOf('/translate', new URLSearchParams(s));
  expect(await k('text=a&target_language=b')).toBe(await k('target_language=b&text=a')); expect(await k('text=a')).not.toBe(await k('text=A')); expect(await k('text=secret')).not.toContain('secret');
});
it('gives no page answer of an older version of the code, and does not ask the model again for a new one', async () => {
  const k = (path: string, v: string) => keyOf(path, new URLSearchParams('text=a'), v);
  expect(await k('/attribution', 'v1')).not.toBe(await k('/attribution', 'v2')); expect(await k('/translate', 'v1')).toBe(await k('/translate', 'v2'));
});
it('a broken store does not stop an answer', async () => {
  const bad = { get: async () => { throw new Error('x'); }, put: async () => { throw new Error('x'); } } as unknown as Store;
  expect((await memo(bad, 'a:1', 24, async () => ({ status: 'ok', answer: 'y' }))).answer).toBe('y');
});
it('keeps nothing when it cannot set the alarm that empties the store', async () => {
  const { m, store } = shop(); store.setAlarm = async () => { throw new Error('x'); };
  await memo(store, 'a:1', 24, async () => ({ status: 'ok', answer: 'y' })); expect(m.size).toBe(0);
});
