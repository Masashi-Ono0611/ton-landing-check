import { InputError, UpstreamError } from './errors.ts';

/** Public nodes, the second one for when the first is busy. */
export const CHAINS: Record<string, { id: number; coin: string; names: string[]; urls: string[] }> = {
  ethereum: { id: 1, coin: 'ETH', names: ['ethereum', 'eth', 'mainnet', 'ethereum mainnet'], urls: ['https://ethereum-rpc.publicnode.com', 'https://eth.drpc.org'] },
  base: { id: 8453, coin: 'ETH', names: ['base', 'base mainnet'], urls: ['https://base-rpc.publicnode.com', 'https://base.drpc.org', 'https://mainnet.base.org'] },
  arbitrum: { id: 42161, coin: 'ETH', names: ['arbitrum', 'arbitrum one'], urls: ['https://arbitrum-one-rpc.publicnode.com', 'https://arbitrum.drpc.org'] },
  optimism: { id: 10, coin: 'ETH', names: ['optimism', 'op', 'op mainnet'], urls: ['https://optimism-rpc.publicnode.com', 'https://optimism.drpc.org'] },
  polygon: { id: 137, coin: 'POL', names: ['polygon', 'matic', 'polygon pos'], urls: ['https://polygon-bor-rpc.publicnode.com', 'https://polygon.drpc.org'] },
  'bnb chain': { id: 56, coin: 'BNB', names: ['bnb chain', 'bnb', 'bsc', 'binance smart chain', 'bnb smart chain'], urls: ['https://bsc-dataseed.bnbchain.org', 'https://bsc-rpc.publicnode.com'] },
};
export function chainOf(text: string): string {
  const t = text.toLowerCase().replace(/[^a-z ]+/g, ' ').trim();
  if (!t) return 'ethereum';
  // "base mainnet please" names Base: the word "mainnet" alone counts only when nothing else is said.
  const hit = Object.entries(CHAINS).find(([, c]) => c.names.includes(t)) ?? Object.entries(CHAINS).find(([, c]) => c.names.some((n) => n.length > 2 && n !== 'mainnet' && ` ${t} `.includes(` ${n} `)));
  if (!hit) throw new InputError(`This chain is not covered. Use one of: ${Object.keys(CHAINS).join(', ')}.`);
  return hit[0];
}
/** Asks a node. A revert of the contract is an answer (null), a node that fails is not. */
/** The most that we read from a node. The logs of a busy token can be larger than the memory of the worker. */
export const LARGEST = 8_000_000;
export class TooLarge extends UpstreamError {}
async function read(res: Response): Promise<string> {
  if (!res.body) return '';
  const from = res.body.getReader(), decode = new TextDecoder(); let out = '', size = 0;
  for (;;) {
    const { done, value } = await from.read(); if (done) return out + decode.decode();
    if ((size += value.byteLength) > LARGEST) { await from.cancel().catch(() => {}); throw new TooLarge('the reply of the node is too large'); }
    out += decode.decode(value, { stream: true });
  }
}
/** A node that did not answer in time is asked last for a minute, and then only for a short time. Without this each of many calls waits for the same dead node. */
const slow = new Map<string, number>();
export const nodesOf = (chain: string, now = Date.now()) => { const urls = CHAINS[chain]!.urls, late = (u: string) => (slow.get(u) ?? 0) > now; return [...urls.filter((u) => !late(u)).map((url) => ({ url, wait: 6000 })), ...urls.filter(late).map((url) => ({ url, wait: 4000 }))]; };
export const asleep = (url: string, now = Date.now()) => { if ((slow.get(url) ?? 0) <= now) slow.set(url, now + 60_000); }, awake = (url: string) => slow.delete(url);
export async function node<T = string>(chain: string, method: string, params: unknown[]): Promise<T | null> {
  let last = '', none = false;
  for (const { url, wait } of nodesOf(chain)) {
    let ok = false;
    try {
      const res = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }), signal: AbortSignal.timeout(wait) });
      // A large page of an error says nothing about the question, so the next node is asked.
      ok = res.ok; if (ok) awake(url); const b = JSON.parse(await read(res)) as { result?: T | null; error?: { code?: number; message?: string } };
      if (b.error) { if (b.error.code === 3 || /revert|invalid opcode|out of gas|bad jump/i.test(b.error.message ?? '')) return null; last = `error ${b.error.code}`; continue; }
      // Some public nodes forget old transactions. "None" from one of them is no proof, so the next node is asked too.
      if (res.ok && b.result === null && method === 'eth_getTransactionByHash' && !none) { none = true; continue; }
      if (res.ok && b.result !== undefined) return b.result;
      last = `HTTP ${res.status}`;
    } catch (e) { last = String(e); if (e instanceof TooLarge && ok) throw e; if ((e as Error).name === 'TimeoutError') asleep(url); }
  }
  throw new UpstreamError(`${chain}: ${last}`);
}
export const addressIn = (word: string | null) => (word && /^0x0{24}[0-9a-f]{40}$/i.test(word) && !/^0x0+$/.test(word) ? `0x${word.slice(26)}`.toLowerCase() : null);

/** The logs of many transactions, a few in one call. A receipt that a node does not give is left out, and the caller counts what came. */
export async function receiptsOf<L>(chain: string, txs: string[]): Promise<{ tx: string; logs: L[] }[]> {
  const url = nodesOf(chain).find((n) => !/drpc\.org/.test(n.url)); if (!url) return [];
  const parts = Array.from({ length: Math.ceil(txs.length / 8) }, (_, i) => txs.slice(i * 8, i * 8 + 8));
  return (await Promise.all(parts.map(async (part) => {
    try {
      const res = await fetch(url.url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(part.map((t, id) => ({ jsonrpc: '2.0', id, method: 'eth_getTransactionReceipt', params: [t] }))), signal: AbortSignal.timeout(url.wait + 2000) });
      const got = JSON.parse(await read(res)) as { id: number; result?: { transactionHash?: string; logs?: L[] } | null }[]; if (!Array.isArray(got)) return [];
      return got.flatMap((g) => (g.result && Array.isArray(g.result.logs) && g.result.transactionHash === part[g.id] ? [{ tx: part[g.id]!, logs: g.result.logs }] : []));
    } catch { return []; }
  }))).flat();
}

/** The code of many addresses in a few calls: one run of a Worker may make 50 calls to the outside. An address without an answer is an error, and not a wallet. */
export async function codesOf(chain: string, addresses: string[]): Promise<string[]> {
  const parts = Array.from({ length: Math.ceil(addresses.length / 15) }, (_, i) => addresses.slice(i * 15, i * 15 + 15));
  return (await Promise.all(parts.map(async (part) => {
    let last = '';
    for (const { url, wait } of nodesOf(chain)) {
      try {
        // This provider refuses more than three questions in one call.
        const size = /drpc\.org/.test(url) ? 3 : 15, by = new Map<number, string | undefined>(), asked = part.map((a, id) => ({ jsonrpc: '2.0', id, method: 'eth_getCode', params: [a, 'latest'] }));
        const states = await Promise.all(Array.from({ length: Math.ceil(asked.length / size) }, async (_, i) => {
          const res = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(asked.slice(i * size, i * size + size)), signal: AbortSignal.timeout(wait + 2000) });
          const got = await res.json() as { id: number; result?: string }[]; for (const g of Array.isArray(got) ? got : []) by.set(g.id, g.result); return res.status;
        }));
        if (part.every((_, i) => /^0x(?:[0-9a-f]{2})*$/i.test(by.get(i) ?? ''))) return part.map((_, i) => by.get(i)!);
        last = `HTTP ${[...new Set(states)].join(' and ')}, not every address has an answer`;
      } catch (e) { last = String(e); if ((e as Error).name === 'TimeoutError') asleep(url); }
    }
    throw new UpstreamError(`${chain}: ${last}`);
  }))).flat();
}
