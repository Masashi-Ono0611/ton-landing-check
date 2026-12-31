import type { Answer } from './errors.ts';

/*
 * The language models have an allowance for the day. The same question often comes twice or more, so its answer is kept for some hours.
 * Kept is the answer under a hash of the question. An answer can quote the text, so the whole store is emptied by an alarm at most a day later. "as_of" stays the time of the first answer.
 */
export type Store = { get(key: string): Promise<unknown>; put(key: string, value: unknown): Promise<void>; deleteAll(): Promise<void>; getAlarm(): Promise<number | null>; setAlarm(at: number): Promise<void> };
type Kept = { until: number; answer: Answer };
const HOUR = 3_600_000;
/** Change this with a change of the checks that use a model, so that no answer of the old code is given. The checks of pages follow the deployed version by themselves. */
const EDITION = '2027-01-01-101';
/** Answers that depend on the text alone, and answers from pages that can change. */
const TEXT = new Set(['/grammar', '/extract', '/review', '/entities', '/keywords', '/moderate', '/translate', '/classify', '/sentiment', '/rate', '/fulfilled', '/similar', '/obligations', '/ticket', '/fraud', '/ai-text', '/overlap', '/summary', '/usage', '/embed', '/code', '/task', '/write', '/rewrite']);
const PAGES = new Set(['/attribution', '/original', '/factcheck', '/answer', '/telegraph', '/speech', '/caption', '/synthesis', '/picture']);
export const hoursFor = (path: string, query: URLSearchParams) => (TEXT.has(path) && !/github\.com/i.test([...query.values()].join(' ')) ? 24 : PAGES.has(path) || TEXT.has(path) ? 3 : 0);
export async function keyOf(path: string, query: URLSearchParams, version = ''): Promise<string> {
  const text = JSON.stringify([PAGES.has(path) && version ? version : EDITION, path, ...[...query].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))]), h = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));
  return `a:${[...h].map((x) => x.toString(16).padStart(2, '0')).join('')}`;
}
const running = new Map<string, Promise<Answer>>();
export async function memo(store: Store | undefined, key: string, hours: number, make: () => Promise<Answer>, now = Date.now()): Promise<Answer> {
  if (!hours || !store) return make();
  const have = (await store.get(key).catch(() => undefined)) as Kept | undefined; if (have && have.until > now) return have.answer;
  const same = running.get(key); if (same) return same;
  const work = make(); running.set(key, work);
  try {
    const answer = await work;
    // "Not checked" is about this minute and not about the question.
    // The alarm comes first: without it nothing is kept.
    if (answer.status !== 'not_checked') try { if ((await store.getAlarm()) === null) await store.setAlarm(now + 24 * HOUR); await store.put(key, { until: now + hours * HOUR, answer } satisfies Kept); } catch (e) { console.error('memo', String(e)); }
    return answer;
  } finally { running.delete(key); }
}
