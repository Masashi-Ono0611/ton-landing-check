import { atBlock } from './atblock';
import { authentic, codeIn, unproven } from './authentic';
import { InputError, UpstreamError } from './errors';
import { hashprice } from './hashprice';
import { invoice } from './invoice';
import { dns } from './names';
import { lookupTx } from './lookup';
import { route } from './route';
import { signed } from './signed';
import { validator } from './validator';
import { front } from '../../checks/src/front';
import { tidied } from '../../checks/src/tidy';
import { crossing } from './crossing';
import { conflicts, verify } from './verify';
import { findTonAddress } from './chains';
import { parseTonAddress } from './ton';
import { yields } from './yields';
import { balance, gas, liquidity, supply, type Answer } from './services';

/** The network has its own words for a verdict. `finding` keeps the exact reason. A number that is only well formed stays "Inconclusive". */
const inWords = (finding: unknown, real: unknown, no: string) => ({ verdict: real === true ? 'Authentic' : real === false ? no : 'Inconclusive', finding });

/** Names of parameters that the log may hold. */
const KNOWN = new Set(['question', 'account', 'address', 'amount', 'asset', 'block', 'block_height', 'brand', 'chain', 'chains', 'checksum', 'code', 'currency', 'document', 'domain', 'efficiency', 'from', 'memo', 'merchant', 'metric', 'name', 'network', 'order_id', 'pool', 'product', 'project', 'protocol', 'symbol', 'record_type', 'reference', 'signature', 'signer', 'since', 'timestamp', 'to', 'token', 'tx_hash', 'type', 'unit', 'validator', 'validator_index']);

const ROUTES: Record<string, (q: URLSearchParams) => Promise<Answer>> = {
  '/invoice': async (q) => {
    const order_id = q.get('order_id')?.trim() ?? '', merchant = q.get('merchant') ?? '', memo = q.get('memo')?.trim() ? q.get('memo')! : order_id;
    const address = (s: string) => { const t = findTonAddress(s); return t ? parseTonAddress(t).toRawString() : /0x[0-9a-f]{40}(?![0-9a-f])/i.exec(s)?.[0].toLowerCase(); };
    const [shop, named] = [address(q.get('to') ?? ''), address(merchant)];
    if (shop && named && shop !== named) throw new InputError('"to" and "merchant" are two different addresses.');
    if (q.get('token') && conflicts('ton', q.get('currency') ?? '', q.get('token')!)) throw new InputError('"token" and "currency" are not the same.');
    const a = await invoice({ to: q.get('to')?.trim() || merchant, amount: q.get('amount') ?? '', token: q.get('token') || (q.get('currency') ?? ''), memo, from: q.get('from') ?? '', since: q.get('since') ?? '', tx_hash: q.get('tx_hash') ?? '', chain: q.get('chain') });
    // "verified" says what this check did: true only when the payment was seen. "paid" keeps "no" and "not known" apart.
    // The payment was compared with the memo. If the order has another number, nothing ties the two together.
    if (a.paid === true && order_id && order_id !== memo) Object.assign(a, { paid: null, status: 'payment_found', answer: `Not clear for this order: ${a.received} ${a.token} arrived with the memo that you sent, but the order number is a different text. If this memo belongs to the order, the order is paid.` });
    return { ...a, order_id: order_id || null, verified: a.paid === true, amount: a.received ?? null, currency: a.token ?? null };
  },
  '/signed': async (q) => { const a = await signed({ document: q.get('document') ?? '', signature: q.get('signature') ?? '', signer: q.get('signer') ?? '', domain: (q.get('domain') ?? '').trim(), timestamp: (q.get('timestamp') ?? '').trim(), checksum: q.get('checksum') ?? '' }); return { ...a, authentic: a.genuine ?? null, ...inWords(a.status, a.genuine, 'Likely forged'), ...(String(a.status).startsWith('genuine_') ? { verdict: 'Likely authentic' } : {}), evidence: a.answer }; },
  '/balance': (q) => balance({ address: q.get('address') ?? '', chain: q.get('chain'), token: q.get('token') ?? '' }),
  '/at-block': (q) => atBlock({ address: q.get('address') ?? '', block: q.get('block') ?? '', chain: q.get('chain'), metric: q.get('metric') ?? '' }),
  '/hashprice': async (q) => { const a = await hashprice({ network: q.get('network') ?? '', unit: q.get('unit') ?? '', efficiency: q.get('efficiency') ?? '', block_height: q.get('block_height') ?? '' }); return { ...a, block_height: a.block ?? null }; },
  '/supply': (q) => supply({ token: q.get('token') ?? '', chain: q.get('chain') }),
  '/liquidity': (q) => liquidity({ pool: q.get('pool') ?? '', chain: q.get('chain') }),
  '/verify': (q) => verify({ tx_hash: q.get('tx_hash') ?? '', chain: q.get('chain'), from: q.get('from') ?? '', to: q.get('to') ?? '', amount: q.get('amount') ?? '', token: q.get('token') ?? '' }),
  '/gas': (q) => gas({ chain: q.get('chain') ?? '', block: q.get('block') ?? '' }),
  '/yield': async (q) => { const r = await yields({ protocol: q.get('protocol') || q.get('project') || '', asset: q.get('asset') || q.get('symbol') || '', chain: q.get('chain') }), apy = (r as { apy_percent?: unknown }).apy_percent; return typeof apy === 'number' ? { ...r, supply_apy: Math.round(apy * 1e6) / 1e4 } : r; },
  '/validator': (q) => validator({ validator: q.get('validator_index') ?? q.get('validator') ?? '', chain: q.get('chain') }),
  '/dns': async (q) => {
    const a = await dns({ name: q.get('name') ?? '', type: q.get('record_type') ?? q.get('type') ?? '' });
    return { ...a, has_record: a.exists === null ? null : a.network === 'dns' ? (a.records as unknown[]).length > 0 : a.exists };
  },
  '/authentic': async (q) => { const product = q.get('product')?.trim() ?? '', code = q.get('code')?.trim() || codeIn(product); const a = !code && product ? unproven(product) : await authentic({ code, brand: [q.get('brand'), product].filter(Boolean).join(' ') }); return { ...a, ...inWords(a.verdict, a.authentic, 'Likely counterfeit'), ...(a.verdict === 'invalid_number' ? { verdict: 'Invalid number, item not proven' } : {}), evidence: a.answer }; },
  '/tx': (q) => lookupTx({ tx_hash: q.get('tx_hash') ?? '', chain: q.get('chain'), account: q.get('account') ?? '' }),
  '/crossing': (q) => crossing({ reference: q.get('reference') ?? '', chains: q.get('chains') ?? '' }),
  '/route': (q) => route({ from: q.get('from') ?? '', to: q.get('to') ?? '', amount: q.get('amount') ?? '', chain: q.get('chain'), question: q.get('question') }),
};

const json = (body: unknown, status = 200) => Response.json(front(body), { status, headers: { 'cache-control': 'no-store' } });

/**
 * Reading TON takes 1 to 2 seconds of CPU for a token transfer: the ADNL stream is decrypted and every cell is hashed.
 * That is over the per-request limit of a plain Worker on the free plan, so the reads run in a Durable Object.
 * It stores nothing. Requests are spread over a few objects because each object is single-threaded.
 */
const READERS = 16;

/** For these, the question itself often brings the numbers: quotes, rates, an order and its payment. */
const FACTS = new Set(['/invoice', '/route', '/yield', '/crossing']);

type Env = { CHECKS?: { fetch(url: string): Promise<Response> }; READER: { idFromName(name: string): unknown; get(id: unknown): { fetch(req: Request): Promise<Response> } } };

/** Puts the answer that follows from the facts of the question before our own finding. Without such an answer, our finding stays as it is. */
export async function reply(req: Request, res: Response, checks: NonNullable<Env['CHECKS']>): Promise<Response> {
  const { pathname, searchParams } = new URL(req.url), question = searchParams.get('question')?.trim(); if (!question || question.length > 9000 || res.status >= 500) return res;
  const own = await res.clone().json() as Record<string, unknown>, finding = String(own.answer ?? own.error ?? '').slice(0, 900);
  try {
    const r = await checks.fetch(`https://checks.local/reply?${new URLSearchParams({ for: pathname, question, status: String(own.status ?? 'not_checked'), finding })}`), a = await r.json() as Record<string, unknown>;
    if (!r.ok || !['from_your_facts', 'facts_not_enough'].includes(String(a.status))) return res;
    const looked = res.ok && !['not_checked', 'source_not_available'].includes(String(own.status));
    // The question alone was not enough, but we read the pools: that finding is the answer.
    if (looked && a.status === 'facts_not_enough') return res;
    return json({ ...own, error: undefined, ...a, ...(looked && { answer: `${a.answer} Our own check: ${own.answer}`, source: `${a.source}. Also: ${own.source ?? 'public nodes'}` }) });
  } catch (e) { console.error('reply', String(e)); return res; }
}

/** This route answers with one JSON string: the finding in words, ready to read or to quote. With format=json it gives every field. */
export async function asText(req: Request, res: Response): Promise<Response> {
  const { pathname, searchParams } = new URL(req.url);
  if (!res.ok || pathname !== '/route' || searchParams.get('format')?.trim().toLowerCase() === 'json') return res;
  const { answer } = await res.clone().json() as { answer?: unknown };
  return typeof answer === 'string' && answer.trim() ? Response.json(answer, { headers: { 'cache-control': 'no-store' } }) : res;
}

export default {
  async fetch(raw: Request, env: Env): Promise<Response> {
    const { pathname } = new URL(raw.url), req = tidied(raw);
    if (req.method !== 'GET') return json({ error: 'Use GET.' }, 405);
    if (pathname === '/') return json({ service: 'ton-direct-miners', routes: Object.keys(ROUTES) });
    if (!ROUTES[pathname]) return json({ error: 'Not found.' }, 404);
    try {
      const res = await env.READER.get(env.READER.idFromName(`reader-${Math.floor(Math.random() * READERS)}`)).fetch(req);
      return await asText(req, FACTS.has(pathname) && env.CHECKS ? await reply(req, res, env.CHECKS) : res);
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
      if (e instanceof InputError) {
        // Only the shape of each value: a for letters, 0 for digits, and the length. The message can repeat a value, so it stays out.
        console.log(JSON.stringify({ refused: new URL(req.url).pathname, shape: Object.fromEntries([...new URL(req.url).searchParams].map(([k, v]) => [KNOWN.has(k) ? k : 'other', `${v.replace(/\p{L}+/gu, 'a').replace(/\d+/g, '0').replace(/[^a0 .,:;/?#=_-]/g, '~').slice(0, 700)} (${v.length})`])) }));
        // A caller that sent a value gets a result that says what is missing. Only an empty call is a wrong call.
        if ([...new URL(req.url).searchParams].some(([k, v]) => v.trim() && KNOWN.has(k))) return json({ status: 'not_checked', checked: false, as_of: new Date().toISOString(), source: 'none', needs: e.message, answer: `Not checked, so this is neither a yes nor a no: we cannot work with this value. ${e.message}` });
        return json({ error: e.message }, 400);
      }
      console.error(url.pathname, e);
      if (e instanceof UpstreamError) return json({ status: 'source_not_available', checked: false, as_of: new Date().toISOString(), source: 'none', answer: 'Not checked: a source that this check needs did not give a usable answer in time. This is no result, neither good nor bad. Ask again in a minute.' });
      return json({ error: 'The chain node did not give a usable answer. Try again.' }, 502);
    }
  }
}
