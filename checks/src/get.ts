import { UpstreamError } from './errors.ts';

export const AGENT = 'false-green-checks/1.0 (+https://github.com/Masashi-Ono0611/ton-landing-check)';

/** Reads a public source, with a second try when it is busy. `null` means that the source answered 404. */
export async function grab(url: string, init: RequestInit = {}, seconds = 12, turns = 2, pause = 400): Promise<Response | null> {
  let last = '', wait = pause;
  for (let turn = 0; turn < turns; turn++) {
    if (turn) await new Promise((r) => setTimeout(r, wait));
    try {
      const res = await fetch(url, { ...init, headers: { 'user-agent': AGENT, accept: '*/*', ...init.headers }, signal: AbortSignal.timeout(seconds * 1000) });
      if (res.ok) return res;
      if (res.status === 404) return null;
      last = `HTTP ${res.status}`;
      // A busy source can say how long to wait.
      const ask = Number(res.headers.get('retry-after'));
      wait = ask > 0 && ask <= 40 ? ask * 1000 + 500 : pause;
      if (res.status < 500 && res.status !== 429) break;
    } catch (e) { last = String(e); }
  }
  throw new UpstreamError(`${new URL(url).host}: ${last}`);
}
export async function grabJson<T>(url: string, init: RequestInit = {}, seconds = 12, turns = 2, pause = 400, many = false): Promise<T | null> {
  const res = await grab(url, init, seconds, turns, pause);
  if (!res) return null;
  const value = await res.json().catch(() => null);
  if (value === null || typeof value !== 'object' || Array.isArray(value) !== many) throw new UpstreamError(`${new URL(url).host}: not JSON`);
  return value as T;
}
/** Wikidata and Wikipedia. When they are busy, they answer with HTTP 200 and an "error". That is not the same as "nothing found". */
export async function grabWiki<T>(url: string, seconds = 8, pause = 900): Promise<T | null> {
  for (let turn = 0; ; turn++) {
    const r = await grabJson<T & { error?: unknown }>(url, {}, seconds); if (!r?.error) return r;
    if (turn) throw new UpstreamError(`${new URL(url).host}: an error in place of an answer`); await new Promise((go) => setTimeout(go, pause));
  }
}
/** Stops waiting at a time on the clock. The caller must answer before the network gives up on it. */
export async function until<T>(end: number, what: string, work: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, no) => { timer = setTimeout(() => no(new UpstreamError(`${what}: no reply in time`)), Math.max(0, end - Date.now())); });
  try { return await Promise.race([work, late]); } finally { clearTimeout(timer); }
}
export const plain = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').replace(/[ßẞ]/g, 'ss').replace(/[æÆ]/g, 'ae').replace(/[øØ]/g, 'o').replace(/[łŁ]/g, 'l').replace(/[đĐ]/g, 'd').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
export const round = (n: number, d = 1) => Number(n.toFixed(d));
export const list = (a: string[], word = 'and') => a.length < 2 ? a.join('') : `${a.slice(0, -1).join(', ')} ${word} ${a.at(-1)}`;
