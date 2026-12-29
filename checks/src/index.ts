import { cve, triage } from './cve.ts';
import { InputError, type Answer } from './errors.ts';
import { fx, sources } from './fx.ts';
import { health } from './health.ts';
import { loader, macro, type Copy } from './macro.ts';
import yearly from './macro-data.json' with { type: 'json' };
import { mail } from './mail.ts';
import { payment } from './payment.ts';
import { price, readFeed, type Open } from './price.ts';
import { reserves } from './reserves.ts';
import { sanctions, type Lists } from './sanctions.ts';

const json = (body: unknown, status = 200) => Response.json(body, { status, headers: { 'cache-control': 'no-store' } });
const PATHS = ['/health', '/mail', '/sanctions', '/payment', '/reserves', '/cve', '/triage', '/price', '/fx', '/macro'];
const CHECKERS = 4;

type Env = {
  CHECKER: { idFromName(name: string): unknown; get(id: unknown): { fetch(req: Request): Promise<Response> } };
  ASSETS: { fetch(url: string): Promise<Response> };
};

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const { pathname } = new URL(req.url);
    if (req.method !== 'GET') return json({ error: 'Use GET.' }, 405);
    if (pathname === '/') return json({ service: 'false-green', about: 'Checks what is behind a green light.', routes: PATHS });
    if (!PATHS.includes(pathname)) return json({ error: 'Not found.' }, 404);
    try {
      return await env.CHECKER.get(env.CHECKER.idFromName(`checker-${Math.floor(Math.random() * CHECKERS)}`)).fetch(req);
    } catch (e) {
      console.error(pathname, String(e));
      return json({ error: 'The check stopped before it had an answer. Try again.' }, 502);
    }
  },
};

export class Checker {
  private lists: Lists | null = null;
  private open: Open = new Map();
  private env: Env;
  constructor(_state: unknown, env: Env) { this.env = env; }

  async fetch(req: Request): Promise<Response> {
    const { pathname, searchParams: q } = new URL(req.url);
    const get = (k: string) => (q.get(k) ?? '').trim();
    try {
      let a: Answer;
      if (pathname === '/health') a = await health({ url: get('url'), expect: get('expect') });
      else if (pathname === '/mail') a = await mail({ domain: get('domain'), message: q.get('message') ?? '', record_type: get('record_type') });
      else if (pathname === '/payment') a = payment({ number: get('number'), institution: get('institution') });
      else if (pathname === '/reserves') a = await reserves({ asset: get('asset') });
      else if (pathname === '/cve') a = await cve({ cve: get('cve'), version: get('version') });
      else if (pathname === '/triage') a = await triage({ cves: get('cves') });
      else if (pathname === '/price') a = await price({ symbol: get('symbol') }, readFeed(this.open));
      else if (pathname === '/fx') a = await fx({ from_currency: get('from_currency'), to_currency: get('to_currency'), amount: get('amount') }, sources(this.open));
      else if (pathname === '/macro') a = await macro({ indicator: get('indicator'), country: get('country'), year: get('year') }, loader(this.open, yearly as unknown as Copy));
      else if (pathname !== '/sanctions') throw new Error('no such check in this version'); // two versions can run side by side during a deploy
      else a = sanctions({ name: get('name'), list: get('list') }, await this.load(), Date.now());
      return json(a);
    } catch (e) {
      if (e instanceof InputError) return json({ error: e.message }, 400);
      console.error(pathname, String(e)); // never the query: it can hold a name or a card number
      return json({ error: 'A source did not give a usable answer. Try again.' }, 502);
    }
  }

  private async load(): Promise<Lists> {
    if (this.lists) return this.lists;
    const res = await this.env.ASSETS.fetch('https://assets.local/lists.json');
    if (!res.ok) throw new Error(`lists.json: HTTP ${res.status}`);
    return (this.lists = (await res.json()) as Lists);
  }
}
