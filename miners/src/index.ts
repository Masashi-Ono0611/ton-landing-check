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
import { crossing } from './crossing';
import { conflicts, verify } from './verify';
import { findTonAddress } from './chains';
import { parseTonAddress } from './ton';
import { yields } from './yields';
import { balance, gas, liquidity, supply, type Answer } from './services';

/** The network has its own words for a verdict. `finding` keeps the exact reason. A number that is only well formed stays "Inconclusive". */
const inWords = (finding: unknown, real: unknown, no: string) => ({ verdict: real === true ? 'Authentic' : real === false ? no : 'Inconclusive', finding });

/** Names of parameters that the log may hold. */
const KNOWN = new Set(['account', 'address', 'amount', 'asset', 'block', 'block_height', 'brand', 'chain', 'chains', 'checksum', 'code', 'currency', 'document', 'domain', 'efficiency', 'from', 'memo', 'merchant', 'metric', 'name', 'network', 'order_id', 'pool', 'product', 'protocol', 'record_type', 'reference', 'signature', 'signer', 'since', 'timestamp', 'to', 'token', 'tx_hash', 'type', 'unit', 'validator', 'validator_index']);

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
  '/yield': (q) => yields({ protocol: q.get('protocol') ?? '', asset: q.get('asset') ?? '', chain: q.get('chain') }),
  '/validator': (q) => validator({ validator: q.get('validator_index') ?? q.get('validator') ?? '', chain: q.get('chain') }),
  '/dns': async (q) => {
    const a = await dns({ name: q.get('name') ?? '', type: q.get('record_type') ?? q.get('type') ?? '' });
    return { ...a, has_record: a.exists === null ? null : a.network === 'dns' ? (a.records as unknown[]).length > 0 : a.exists };
  },
  '/authentic': async (q) => { const product = q.get('product')?.trim() ?? '', code = q.get('code')?.trim() || codeIn(product); const a = !code && product ? unproven(product) : await authentic({ code, brand: [q.get('brand'), product].filter(Boolean).join(' ') }); return { ...a, ...inWords(a.verdict, a.authentic, 'Likely counterfeit'), ...(a.verdict === 'invalid_number' ? { verdict: 'Invalid number, item not proven' } : {}), evidence: a.answer }; },
  '/tx': (q) => lookupTx({ tx_hash: q.get('tx_hash') ?? '', chain: q.get('chain'), account: q.get('account') ?? '' }),
  '/crossing': (q) => crossing({ reference: q.get('reference') ?? '', chains: q.get('chains') ?? '' }),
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
