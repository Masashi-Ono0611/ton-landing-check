import { InputError, UpstreamError } from './errors.ts';

/** Public nodes, the second one for when the first is busy. */
export const CHAINS: Record<string, { id: number; coin: string; names: string[]; urls: string[] }> = {
  ethereum: { id: 1, coin: 'ETH', names: ['ethereum', 'eth', 'mainnet', 'ethereum mainnet'], urls: ['https://ethereum-rpc.publicnode.com', 'https://eth.drpc.org'] },
  base: { id: 8453, coin: 'ETH', names: ['base', 'base mainnet'], urls: ['https://base-rpc.publicnode.com', 'https://base.drpc.org'] },
  arbitrum: { id: 42161, coin: 'ETH', names: ['arbitrum', 'arbitrum one'], urls: ['https://arbitrum-one-rpc.publicnode.com', 'https://arbitrum.drpc.org'] },
  optimism: { id: 10, coin: 'ETH', names: ['optimism', 'op', 'op mainnet'], urls: ['https://optimism-rpc.publicnode.com', 'https://optimism.drpc.org'] },
  polygon: { id: 137, coin: 'POL', names: ['polygon', 'matic', 'polygon pos'], urls: ['https://polygon-bor-rpc.publicnode.com', 'https://polygon.drpc.org'] },
  'bnb chain': { id: 56, coin: 'BNB', names: ['bnb chain', 'bnb', 'bsc', 'binance smart chain', 'bnb smart chain'], urls: ['https://bsc-rpc.publicnode.com', 'https://bsc-dataseed.bnbchain.org'] },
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
export async function node<T = string>(chain: string, method: string, params: unknown[]): Promise<T | null> {
  let last = '';
  for (const url of CHAINS[chain]!.urls) {
    try {
      const res = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }), signal: AbortSignal.timeout(6000) });
      const b = (await res.json()) as { result?: T | null; error?: { code?: number; message?: string } };
      if (b.error) { if (b.error.code === 3 || /revert|invalid opcode|out of gas|bad jump/i.test(b.error.message ?? '')) return null; last = `error ${b.error.code}`; continue; }
      if (res.ok && b.result !== undefined) return b.result;
      last = `HTTP ${res.status}`;
    } catch (e) { last = String(e); }
  }
  throw new UpstreamError(`${chain}: ${last}`);
}
export const addressIn = (word: string | null) => (word && /^0x0{24}[0-9a-f]{40}$/i.test(word) && !/^0x0+$/.test(word) ? `0x${word.slice(26)}`.toLowerCase() : null);

/** The code of many addresses in a few calls: one run of a Worker may make 50 calls to the outside. An address without an answer is an error, and not a wallet. */
export async function codesOf(chain: string, addresses: string[]): Promise<string[]> {
  const parts = Array.from({ length: Math.ceil(addresses.length / 15) }, (_, i) => addresses.slice(i * 15, i * 15 + 15));
  return (await Promise.all(parts.map(async (part) => {
    let last = '';
    for (const url of CHAINS[chain]!.urls) {
      try {
        const res = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(part.map((a, id) => ({ jsonrpc: '2.0', id, method: 'eth_getCode', params: [a, 'latest'] }))), signal: AbortSignal.timeout(8000) });
        const got = await res.json() as { id: number; result?: string }[], by = new Map((Array.isArray(got) ? got : []).map((g) => [g.id, g.result]));
        if (res.ok && part.every((_, i) => /^0x(?:[0-9a-f]{2})*$/i.test(by.get(i) ?? ''))) return part.map((_, i) => by.get(i)!);
        last = `HTTP ${res.status}, not every address has an answer`;
      } catch (e) { last = String(e); }
    }
    throw new UpstreamError(`${chain}: ${last}`);
  }))).flat();
}
