import { air } from './air.ts';
import { ledger, order } from './books.ts';
import { cert } from './cert.ts';
import { contract } from './contract.ts';
import { ip } from './ip.ts';
import { scan } from './scan.ts';
import { txrisk } from './txrisk.ts';
import { travel } from './travel.ts';
import { cve, triage } from './cve.ts';
import { InputError, type Answer } from './errors.ts';
import { fx, sources } from './fx.ts';
import { health } from './health.ts';
import { loader, macro, type Copy } from './macro.ts';
import yearly from './macro-data.json' with { type: 'json' };
import { mail } from './mail.ts';
import { packages } from './packages.ts';
import { github, patch } from './patch.ts';
import { sla } from './sla.ts';
import { fromNumbers } from './uptime.ts';
import { papers } from './papers.ts';
import { binOf, listed, payment } from './payment.ts';
import type { Cities } from './place.ts';
import { power } from './power.ts';
import { price, readFeed, type Open } from './price.ts';
import { rates, reader } from './rates.ts';
import { registry, vendor } from './registry.ts';
import { reserves } from './reserves.ts';
import { sanctions, type Lists } from './sanctions.ts';
import { forecast, recorded, storm, temperature } from './weather.ts';
import { asker, extract, grammar, review } from './reader.ts';

const json = (body: unknown, status = 200) => Response.json(body, { status, headers: { 'cache-control': 'no-store' } });
/** Names of parameters that the log may hold. */
const KNOWN = new Set(['chain', 'code', 'content', 'fields', 'text', 'contract', 'host', 'invoice', 'ip', 'ledger', 'limit', 'order', 'po_number', 'received', 'tolerance', 'transaction', 'amount', 'asset', 'company', 'country', 'cve', 'cves', 'date', 'domain', 'downtime', 'failed_requests', 'maintenance', 'measured_uptime', 'total_requests', 'expect', 'from_currency', 'indicator', 'institution', 'interval_start', 'jurisdiction', 'list', 'location', 'message', 'name', 'node_or_zone', 'number', 'patch', 'period', 'query', 'rate', 'record_type', 'route_or_flight', 'service', 'symbol', 'target', 'to_currency', 'url', 'vat_number', 'vendor', 'version', 'window_hours', 'year']);
const PATHS = ['/health', '/mail', '/sanctions', '/payment', '/reserves', '/cve', '/triage', '/price', '/fx', '/macro', '/forecast', '/storm', '/recorded', '/air', '/travel', '/registry', '/vendor', '/papers', '/packages', '/power', '/rates', '/patch', '/sla', '/cert', '/scan', '/ip', '/contract', '/tx-risk', '/order', '/ledger', '/temperature', '/grammar', '/extract', '/review'];
const CHECKERS = 4;

type Env = {
  CHECKER: { idFromName(name: string): unknown; get(id: unknown): { fetch(req: Request): Promise<Response> } };
  ASSETS: { fetch(url: string): Promise<Response> };
  /** A GitHub key without any permission: it raises the call limit for public data. */
  GITHUB_READ_KEY?: string;
  /** The language models of Cloudflare, on the free daily allowance. */
  AI?: { run(model: string, input: unknown): Promise<unknown> };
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
  private files = new Map<string, unknown>();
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
      else if (pathname === '/payment') {
        const number = get('number'), bin = binOf(number), res = bin ? await this.env.ASSETS.fetch(`https://assets.local/bins/${bin.slice(0, 3)}.txt`) : null;
        a = payment({ number, institution: get('institution') }, bin && res?.ok ? listed(await res.text(), bin) : null); a = { ...a, valid: a.valid_format }; }
      else if (pathname === '/reserves') a = await reserves({ asset: get('asset') });
      else if (pathname === '/cve') a = await cve({ cve: get('cve'), version: get('version') });
      else if (pathname === '/triage') a = await triage({ cves: get('cves') });
      else if (pathname === '/price') a = await price({ symbol: get('symbol') }, readFeed(this.open));
      else if (pathname === '/fx') a = await fx({ from_currency: get('from_currency'), to_currency: get('to_currency'), amount: get('amount') }, sources(this.open));
      else if (pathname === '/macro') a = await macro({ indicator: get('indicator'), country: get('country'), year: get('year') }, loader(this.open, yearly as unknown as Copy));
      else if (pathname === '/forecast') a = await forecast({ location: get('location'), window_hours: get('window_hours') }, await this.load<Cities>('cities.json'), Date.now(), this.open);
      else if (pathname === '/storm') a = await storm({ location: get('location'), window_hours: get('window_hours') }, await this.load<Cities>('cities.json'), Date.now(), this.open);
      else if (pathname === '/recorded') a = await recorded({ location: get('location'), date: get('date') }, await this.load<Cities>('cities.json'), Date.now(), this.open);
      else if (pathname === '/air') a = await air({ location: get('location') }, await this.load<Cities>('cities.json'), Date.now(), this.open);
      else if (pathname === '/travel') a = await travel({ route_or_flight: get('route_or_flight') }, Date.now(), this.open);
      else if (pathname === '/registry') a = await registry({ company: get('company'), jurisdiction: get('jurisdiction') });
      else if (pathname === '/vendor') a = await vendor({ vendor: get('vendor'), vat_number: get('vat_number') });
      else if (pathname === '/papers') a = await papers({ query: get('query') });
      else if (pathname === '/packages') a = await packages({ target: get('target') });
      else if (pathname === '/power') a = await power({ node_or_zone: get('node_or_zone'), interval_start: get('interval_start') }, this.open);
      else if (pathname === '/sla') a = fromNumbers({ service: get('service'), period: get('period'), downtime: get('downtime'), maintenance: get('maintenance'), failed_requests: get('failed_requests'), total_requests: get('total_requests'), measured_uptime: get('measured_uptime'), target: get('target') })
        ?? await sla({ service: get('service'), period: [get('period'), get('target') && `${get('target').replace(/%?\s*$/, '')}%`].filter(Boolean).join(', ') }, this.open);
      else if (pathname === '/patch') a = await patch({ patch: get('patch') }, github(this.env.GITHUB_READ_KEY));
      else if (pathname === '/cert') a = await cert({ host: get('host') }, undefined, this.open);
      else if (pathname === '/scan') a = await scan({ url: get('url') }, this.open);
      else if (pathname === '/ip') a = await ip({ ip: get('ip') }, this.open);
      else if (pathname === '/contract') a = await contract({ contract: get('contract'), chain: get('chain') });
      else if (pathname === '/tx-risk') a = await txrisk({ transaction: get('transaction'), chain: get('chain') }, await this.load<Lists>('lists.json'));
      else if (pathname === '/order') a = await order({ po_number: get('po_number'), vendor: get('vendor'), order: get('order'), invoice: get('invoice'), received: get('received'), limit: get('limit') });
      else if (pathname === '/ledger') a = await ledger({ invoice: get('invoice'), ledger: get('ledger'), tolerance: get('tolerance') });
      else if (pathname === '/temperature') a = await temperature({ location: get('location') }, await this.load<Cities>('cities.json'), Date.now(), this.open);
      else if (pathname === '/grammar') a = await grammar({ text: q.get('text') ?? '' }, asker(this.env.AI));
      else if (pathname === '/extract') a = await extract({ content: q.get('content') ?? '', fields: get('fields') }, asker(this.env.AI));
      else if (pathname === '/review') a = await review({ code: q.get('code') ?? '' }, asker(this.env.AI));
      else if (pathname === '/rates') a = await rates({ rate: get('rate') }, reader(this.open));
      else if (pathname !== '/sanctions') throw new Error('no such check in this version'); // two versions can run side by side during a deploy
      else a = sanctions({ name: get('name'), list: get('list') }, await this.load<Lists>('lists.json'), Date.now());
      return json(a);
    } catch (e) {
      if (e instanceof InputError) {
        // Only the shape of each value: a for letters, 0 for digits, and the length. The message can repeat a value, so it stays out.
        console.log(JSON.stringify({ refused: new URL(req.url).pathname, shape: Object.fromEntries([...new URL(req.url).searchParams].map(([k, v]) => [/^[a-z_]{1,24}$/.test(k) ? k : 'other', `${v.replace(/\p{L}+/gu, 'a').replace(/\d+/g, '0').replace(/[^a0 .,:;/?#=_-]/g, '~').slice(0, 60)} (${v.length})`])) }));
        return json({ error: e.message }, 400);
      }
      console.error(pathname, String(e)); // never the query: it can hold a name or a card number
      return json({ error: 'A source did not give a usable answer. Try again.' }, 502);
    }
  }

  private async load<T>(name: string): Promise<T> {
    const have = this.files.get(name);
    if (have) return have as T;
    const res = await this.env.ASSETS.fetch(`https://assets.local/${name}`);
    if (!res.ok) throw new Error(`${name}: HTTP ${res.status}`);
    const value = (await res.json()) as T;
    this.files.set(name, value);
    return value;
  }
}
