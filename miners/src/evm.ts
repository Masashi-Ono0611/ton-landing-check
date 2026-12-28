import { createPublicClient, fallback, getAddress, http, isAddress, parseAbi, type Chain, type PublicClient } from 'viem';
import { normalize } from 'viem/ens';
import { mainnet } from 'viem/chains';
import { EVM } from './chains';
import { InputError } from './errors';
import { plainLabel } from './num';
import { tokenBySymbol } from './tokens';

export type Hex = `0x${string}`;

export const ABI = parseAbi([
  'function balanceOf(address) view returns (uint256)',
  'function totalSupply() view returns (uint256)',
  'function decimals() view returns (uint8)',
  'function symbol() view returns (string)',
  'function token0() view returns (address)',
  'function token1() view returns (address)',
  'function fee() view returns (uint24)',
  'function stable() view returns (bool)',
  'function getReserves() view returns (uint112, uint112, uint32)',
  'function slot0() view returns (uint160 sqrtPriceX96, int24 tick)',
  'function getPool(address, address, uint24) view returns (address)',
]);

/** The same address on every chain. */
export const MULTICALL = '0xcA11bde05977b3631167028862bE2a173976CA11' as const;

let clients = 0;
/** Milliseconds to collect calls before they are sent. The Worker plan allows 50 outgoing requests for one question. */
const GATHER = 12;

/** Nodes that answered "too many requests", with the time until which reads go straight to the second node.
 * The key holds the name of the client, so one question does not decide for another.
 * Without this, a busy node costs up to three requests for each read, and the question runs out of its 50. */
const busy = new Map<string, number>();
const REST = 5000;
const skipBusy = (url: string): typeof fetch => async (input, init) => {
  if ((busy.get(url) ?? 0) > Date.now()) return new Response('The node is resting', { status: 429 });
  const res = await fetch(input, init);
  if (res.status === 429) {
    if (busy.size > 500) for (const [k, until] of busy) if (until <= Date.now()) busy.delete(k);
    busy.set(url, Date.now() + REST);
  }
  return res;
};

/** `batch` sends calls made together as one HTTP request, for work that needs dozens of them. Clients with the same name share it.
 * `merge` puts contract reads made together into calls to Multicall3 of at most that many bytes, because PublicNode limits the number of calls. */
export function evm(chain: string, rpc?: string, batch: boolean | string = false, merge = 0): PublicClient {
  const c = EVM[chain];
  if (!c) throw new InputError(`Unsupported chain "${chain}".`);
  // Named clients do one job together. They need the second node as well.
  const shared = merge > 0 || typeof batch === 'string';
  // `mainnet` only supplies the ENS contract addresses; other chains need no chain object for reads.
  // viem merges batched calls of all clients with the same URL, and a Worker request must not wait on another one's fetch.
  const name = batch ? `#${batch === true ? ++clients : batch}` : '';
  const main = (retryCount: number) => http(`${rpc ?? c.rpc}${name}`, { timeout: 8000, retryCount, retryDelay: rpc ? 500 : 150, batch: batch ? { wait: GATHER } : false, ...(shared ? { fetchFn: skipBusy(`${rpc ?? c.rpc}${name}`) } : {}) });
  return createPublicClient({
    chain: chain === 'ethereum' ? mainnet : merge ? ({ contracts: { multicall3: { address: MULTICALL } } } as unknown as Chain) : undefined,
    batch: merge ? { multicall: { batchSize: merge, wait: GATHER } } : undefined,
    // The free plan of the second node takes at most three calls in one request.
    // These reads are few and large, so a second node can take them over when the first one answers "too many requests".
    transport: shared ? fallback([main(0), http(`${c.archive}${name}`, { timeout: 8000, retryCount: 1, batch: batch ? { wait: GATHER, batchSize: 3 } : false })], { retryCount: 0 }) : main(2),
  }) as PublicClient;
}

export async function resolveOwner(chain: string, text: string): Promise<Hex> {
  const t = text.trim();
  if (isAddress(t, { strict: false })) return getAddress(t);
  if (/^[^\s.]+(\.[^\s.]+)*\.eth$/i.test(t)) {
    const found = await evm('ethereum').getEnsAddress({ name: normalize(t) });
    if (!found) throw new InputError(`ENS name ${t} does not resolve to an address.`);
    return found;
  }
  throw new InputError(`"${t}" is not an address or ENS name on ${chain}.`);
}

export function resolveToken(chain: string, text: string): Hex {
  const t = text.trim();
  if (isAddress(t, { strict: false })) return getAddress(t);
  const known = tokenBySymbol(chain, t);
  if (known) return known as Hex;
  throw new InputError(`Unknown token "${t}" on ${chain}. Send the contract address.`);
}

export type Erc20 = { address: Hex; decimals: number; symbol: string | null };

export async function readErc20(client: PublicClient, address: Hex, blockNumber: bigint): Promise<Erc20> {
  const [decimals, symbol] = await Promise.allSettled([
    client.readContract({ address, abi: ABI, functionName: 'decimals', blockNumber }),
    client.readContract({ address, abi: ABI, functionName: 'symbol', blockNumber }),
  ]);
  if (decimals.status === 'rejected') {
    const code = await client.getCode({ address, blockNumber });
    if (!code || code === '0x') throw new InputError(`${address} is not a contract on this chain.`);
    if (isRevert(decimals.reason)) throw new InputError(`${address} is not an ERC-20 token.`);
    throw decimals.reason;
  }
  return { address, decimals: decimals.value, symbol: symbol.status === 'fulfilled' ? plainLabel(symbol.value) : null };
}

/** True when the contract itself rejected the call, false for transport failures. */
export function isRevert(e: unknown): boolean {
  return e instanceof Error && /reverted|returned no data|out of bounds|Position .* is out/i.test(e.message);
}
