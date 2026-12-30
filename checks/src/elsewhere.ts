import { AGENT } from './get.ts';

/*
 * One place in the network cannot tell "the site is down" from "the site does not like us". So when a site is silent, three other places ask it.
 * Globalping (jsDelivr) runs the places. What it measures is public, so it gets only the name of the host: no path, no query, nothing else of the question.
 */
export type Place = { country: string; code: number | null; ms: number | null };
type Result = { probe?: { country?: string }; result?: { status?: string; statusCode?: number; failureSource?: string; timings?: { total?: number } } };
const API = 'https://api.globalping.io/v1/measurements';
/** Endings that the public name system has. "payroll.lan" is a name of somebody's own network. */
const PUBLIC = /^(?:[a-z]{2}|com|org|net|edu|gov|mil|int|info|biz|name|io|dev|app|cloud|xyz|online|site|store|shop|tech|blog|news|live|media|agency|studio|design|finance|bank|network|systems|software|tools|page|world|today|zone|club|fun|space|website|pro|jobs|travel|museum|art|game|games|video|chat|email|digital|company|group|global|foundation|academy|science|health|money|exchange|capital|ventures|link|wiki|run|sh)$/;
/** A front door such as "example.com" or "www.example.co.uk". The name of an inner host can be private, so it stays here. */
export function frontDoor(site: string): { host: string; http: boolean } | null {
  let u: URL; try { u = new URL(/^https?:\/\//i.test(site) ? site : `https://${site}`); } catch { return null; }
  const parts = u.hostname.toLowerCase().replace(/\.$/, '').split('.'), bare = parts[0] === 'www' ? parts.slice(1) : parts;
  if (u.port || u.username || !PUBLIC.test(parts.at(-1)!) || !(bare.length === 2 || (bare.length === 3 && bare[2]!.length === 2 && /^(?:co|com|org|net|gov|ac|edu|or|ne|go)$/.test(bare[1]!)))) return null;
  return { host: parts.join('.'), http: u.protocol === 'http:' };
}
/** What each place saw. A place whose own network failed says nothing about the site, so it is left out. */
export function placesOf(all: Result[]): Place[] {
  return all.flatMap(({ probe, result: r }): Place[] => {
    const country = String(probe?.country ?? ''); if (!/^[A-Z]{2}$/.test(country) || !r) return [];
    if (r.status === 'finished' && Number.isInteger(r.statusCode) && r.statusCode! >= 100) return [{ country, code: r.statusCode!, ms: Number.isFinite(r.timings?.total) ? r.timings!.total! : null }];
    return r.status === 'failed' && r.failureSource === 'target' ? [{ country, code: null, ms: null }] : [];
  });
}
export async function elsewhere(site: string, end = Date.now() + 9000, get: typeof fetch = (u, i) => fetch(u, i), key = ''): Promise<Place[]> {
  const door = frontDoor(site); if (!door) return [];
  let some: Place[] = []; // what has come in so far: one slow place must not take the others with it
  const left = () => AbortSignal.timeout(Math.max(1, end - Date.now())), headers = { 'content-type': 'application/json', 'user-agent': AGENT, ...(key ? { authorization: `Bearer ${key}` } : {}) }; // without a key the limit is shared with every other user of our address
  try {
    const made = await get(API, { method: 'POST', headers, signal: left(), body: JSON.stringify({ type: 'http', target: door.host, locations: ['EU', 'NA', 'AS'].map((continent) => ({ continent, limit: 1 })), measurementOptions: { protocol: door.http ? 'HTTP' : 'HTTPS', request: { method: 'HEAD', path: '/' } } }) });
    if (!made.ok) console.log(JSON.stringify({ elsewhere: made.status }));
    const id = made.ok ? ((await made.json()) as { id?: unknown }).id : null; if (typeof id !== 'string' || !/^\w{8,40}$/.test(id)) return [];
    // Globalping asks its users to wait 500 ms after each reply.
    while (Date.now() + 600 < end) {
      await new Promise((r) => setTimeout(r, 600));
      const r = await get(`${API}/${id}`, { headers, signal: left() }); if (!r.ok) { console.log(JSON.stringify({ elsewhere_result: r.status })); return some; }
      const v = (await r.json()) as { status?: string; results?: Result[] }; some = placesOf(v.results ?? []); if (v.status !== 'in-progress') return some;
    }
  } catch (e) { console.log(JSON.stringify({ elsewhere: String((e as Error)?.name) })); /* No second view is no result, and the answer then says what we saw alone. */ }
  return some;
}
