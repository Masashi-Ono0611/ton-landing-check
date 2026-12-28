import { authentic } from './authentic';
import { InputError } from './errors';
import { dns } from './names';
import { lookupTx } from './lookup';
import { route } from './route';
import { validator } from './validator';
import { verify } from './verify';
import { yields } from './yields';
import { balance, gas, liquidity, supply, type Answer } from './services';

const ROUTES: Record<string, (q: URLSearchParams) => Promise<Answer>> = {
  '/balance': (q) => balance({ address: q.get('address') ?? '', chain: q.get('chain'), token: q.get('token') ?? '' }),
  '/supply': (q) => supply({ token: q.get('token') ?? '', chain: q.get('chain') }),
  '/liquidity': (q) => liquidity({ pool: q.get('pool') ?? '', chain: q.get('chain') }),
  '/verify': (q) => verify({ tx_hash: q.get('tx_hash') ?? '', chain: q.get('chain'), from: q.get('from') ?? '', to: q.get('to') ?? '', amount: q.get('amount') ?? '', token: q.get('token') ?? '' }),
  '/gas': (q) => gas({ chain: q.get('chain') ?? '', block: q.get('block') ?? '' }),
  '/yield': (q) => yields({ protocol: q.get('protocol') ?? '', asset: q.get('asset') ?? '', chain: q.get('chain') }),
  '/validator': (q) => validator({ validator: q.get('validator') ?? '', chain: q.get('chain') }),
  '/dns': (q) => dns({ name: q.get('name') ?? '', type: q.get('type') ?? '' }),
  '/authentic': (q) => authentic({ code: q.get('code') ?? '', brand: q.get('brand') ?? '' }),
  '/tx': (q) => lookupTx({ tx_hash: q.get('tx_hash') ?? '', chain: q.get('chain'), account: q.get('account') ?? '' }),
  '/route': (q) => route({ from: q.get('from') ?? '', to: q.get('to') ?? '', amount: q.get('amount') ?? '', chain: q.get('chain') }),
};

const json = (body: unknown, status = 200) => Response.json(body, { status, headers: { 'cache-control': 'no-store' } });

/**
 * Reading TON takes 1 to 2 seconds of CPU for a token transfer: the ADNL stream is decrypted and every cell is hashed.
 * That is over the per-request limit of a plain Worker on the free plan, so the reads run in a Durable Object.
 * It stores nothing. Requests are spread over a few objects because each object is single-threaded.
 */
const READERS = 16;

type Env = { READER: { idFromName(name: string): unknown; get(id: unknown): { fetch(req: Request): Promise<Response> } } };

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const { pathname } = new URL(req.url);
    if (req.method !== 'GET') return json({ error: 'Use GET.' }, 405);
    if (pathname === '/') return json({ service: 'ton-direct-miners', routes: Object.keys(ROUTES) });
    if (!ROUTES[pathname]) return json({ error: 'Not found.' }, 404);
    try {
      return await env.READER.get(env.READER.idFromName(`reader-${Math.floor(Math.random() * READERS)}`)).fetch(req);
    } catch (e) {
      console.error(pathname, e);
      return json({ error: 'The reader stopped before it had an answer. Try again.' }, 502);
    }
  },
};

export class Reader {
  async fetch(req: Request): Promise<Response> {
    const url = new URL(req.url);
    const answer = ROUTES[url.pathname];
    try {
      return json(await answer(url.searchParams));
    } catch (e) {
      if (e instanceof InputError) return json({ error: e.message }, 400);
      console.error(url.pathname, e);
      return json({ error: 'The chain node did not give a usable answer. Try again.' }, 502);
    }
  }
}
