import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';

/** One question before it is written as a pool row. `facts` stays private and is what the second source is compared with. */
export type Case = {
  id: string; // what makes this case its own: the same id is never used twice
  kind: string; // which mistake the wrong answer makes
  prompt: string;
  truth: string;
  chosen: string;
  rejected: string;
  source_url: string;
  facts: Record<string, unknown>;
};
export type Verdict = { agrees: boolean | null; note: string }; // null: the second source does not hold this case
export type Field = {
  intent: string;
  make(want: number, pick: Pick): Promise<Case[]>;
  second(c: Case): Promise<Verdict>;
};

const CACHE = process.env.EVAL_CACHE ?? '';
const busy: Record<string, number> = {};
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

// Hosts with a published limit, or that stopped answering when we asked too fast: one request at a time, with a pause in milliseconds.
const SLOW: Record<string, number> = { 'api.crossref.org': 1100, 'api.awattar.de': 1000, 'eutils.ncbi.nlm.nih.gov': 350 };

/** Reads a public record. At most four requests per host at a time. A 404 is an answer (null), any other failure is an error. */
export async function get<T>(url: string, init: { post?: unknown; text?: boolean; fresh?: boolean } = {}): Promise<T | null> {
  const file = CACHE && `${CACHE}/${createHash('sha256').update(url + JSON.stringify(init.post ?? '')).digest('hex')}`;
  if (file && !init.fresh && existsSync(file)) return JSON.parse(readFileSync(file, 'utf8'));
  const host = new URL(url).host;
  while ((busy[host] ?? 0) >= (SLOW[host] ? 1 : 4)) await wait(50);
  busy[host] = (busy[host] ?? 0) + 1;
  try {
    for (let attempt = 1; ; attempt++) {
      let status = 0;
      let pause = 3000 * attempt;
      try {
        const res = await fetch(url, {
          headers: { 'user-agent': 'eval-material-check/1.0', ...(init.post ? { 'content-type': 'application/json' } : {}) },
          method: init.post ? 'POST' : 'GET', body: init.post ? JSON.stringify(init.post) : undefined, signal: AbortSignal.timeout(30_000),
        });
        status = res.status;
        if (status === 429) pause = Math.min(300, Number(res.headers.get('retry-after')) || 10) * 1000 + 1000;
        if (status === 404) return null;
        if (res.ok) {
          const value = init.text ? await res.text() : await res.json();
          if (file) { mkdirSync(CACHE, { recursive: true }); writeFileSync(file, JSON.stringify(value)); }
          return value as T;
        }
      } catch (e) {
        if (attempt === 4) throw e;
      }
      if (attempt === 4 || (status >= 400 && status < 500 && status !== 429)) throw new Error(`${status} ${url}`);
      await wait(pause);
    }
  } finally {
    if (SLOW[host]) await wait(SLOW[host]);
    busy[host]--;
  }
}

export type Pick = { below(n: number): number; one<T>(list: T[]): T; mix<T>(list: T[]): T[] };
/** Choices that can be repeated with the same secret word. The word is not in the repository: with it, anybody could rebuild the hidden questions. */
export function picker(secret: string): Pick {
  let n = 0;
  const below = (max: number) => createHash('sha256').update(`${secret}:${n++}`).digest().readUIntBE(0, 6) % max;
  return {
    below,
    one: (list) => list[below(list.length)],
    mix: (list) => {
      const out = [...list];
      for (let i = out.length - 1; i > 0; i--) { const j = below(i + 1); [out[i], out[j]] = [out[j], out[i]]; }
      return out;
    },
  };
}

/** Names the source in one of the two answers, by chance. Without it the shorter or the longer answer would almost always be the better one. */
export const tagged = (pick: Pick, good: string, bad: string, tail: string): [string, string] => (pick.below(2) ? [`${good} ${tail}`, bad] : [good, `${bad} ${tail}`]);

export async function each<A, B>(list: A[], run: (a: A) => Promise<B>, width = 8): Promise<B[]> {
  const out: B[] = new Array(list.length);
  let at = 0;
  await Promise.all(Array.from({ length: width }, async () => { while (at < list.length) { const i = at++; out[i] = await run(list[i]); } }));
  return out;
}

const MONTHS = 'January February March April May June July August September October November December'.split(' ');
export const longDay = (iso: string) => { const [y, m, d] = iso.split('-').map(Number); return `${d} ${MONTHS[m - 1]} ${y}`; };

/** Compares plain dotted versions by number, so 1.10 is after 1.9. */
export function order(a: string, b: string): number {
  const [x, y] = [a, b].map((v) => v.split('.').map(Number));
  for (let i = 0; i < Math.max(x.length, y.length); i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) - (y[i] ?? 0);
  return 0;
}
export const plainVersion = (v: string) => /^\d+(\.\d+){1,3}$/.test(v);

/** What the pool refuses, plus what makes a row useless: a question that is too long to be read. */
export function faults(c: Case): string[] {
  const out: string[] = [];
  if (c.prompt.length > 400) out.push(`question has ${c.prompt.length} characters, the judge reads 400`);
  if (c.truth.length > 700) out.push('reference is over 700 characters');
  for (const k of ['prompt', 'truth', 'chosen', 'rejected'] as const) {
    if (c[k].length < 16) out.push(`${k} is too short`);
    if (/undefined|NaN|\[object/.test(c[k])) out.push(`${k} has a hole`);
    if (/[\u0000-\u001f\u007f]/.test(c[k])) out.push(`${k} has a control character`);
  }
  if (c.chosen === c.rejected || c.truth === c.rejected) out.push('the wrong answer is the right one');
  return out;
}
