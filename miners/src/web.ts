import { InputError, UpstreamError } from './errors';

const cache = new Map<string, { at: number; value: unknown }>();

/**
 * Fetch JSON and keep only what `pick` returns for `ttl` milliseconds. 400 and 404 mean the server does not know the item.
 * Only finished values are kept, because a Worker request cannot wait for a fetch that another request started.
 */
export const readJson = <T>(url: string, ttl: number, pick: (body: any) => T, init?: RequestInit) => read(url, ttl, async (res) => pick(await res.json()), init);

export async function read<T>(url: string, ttl: number, pick: (res: Response) => Promise<T>, init?: RequestInit): Promise<T> {
  const key = `${url} ${init?.body ?? ''}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < ttl) return hit.value as T;
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), 12_000); // cleared below, because a pending timer keeps the Worker running after the answer
  try {
    const res = await fetch(url, { ...init, signal: stop.signal, headers: { accept: 'application/json', 'user-agent': 'ton-direct-miners', ...init?.headers } });
    if (res.status === 404 || res.status === 400) throw new InputError(`${new URL(url).hostname} has no entry for this item.`);
    if (!res.ok) throw new UpstreamError(`${new URL(url).hostname} returned HTTP ${res.status}`);
    const value = await pick(res);
    if (cache.size > 200) cache.clear();
    cache.set(key, { at: Date.now(), value });
    return value;
  } finally {
    clearTimeout(timer);
  }
}

export const usd = (n: number) => `$${n.toLocaleString('en-US', { maximumFractionDigits: n < 1000 ? 2 : 0 })}`;
export const count = (n: number) => n.toLocaleString('en-US');
