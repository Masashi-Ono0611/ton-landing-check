import { readJson } from './web';
import { gasUnits, smallUsd } from './services';
import type { Answer } from './services';

/** More chains for the gas price only. Each one has a free public node; the number of the chain is checked, so a wrong node never answers. */
const MORE: Record<string, { name: string; host: string; id: number; coin: string; /** Another node than the usual public one. */ rpc?: string }> = {
  fantom: { name: 'Fantom Opera', host: 'rpcapi.fantom.network', id: 250, coin: 'FTM', rpc: 'https://rpcapi.fantom.network' },
  gnosis: { name: 'Gnosis Chain', host: 'gnosis', id: 100, coin: 'xDAI' }, linea: { name: 'Linea', host: 'linea', id: 59144, coin: 'ETH' }, scroll: { name: 'Scroll', host: 'scroll', id: 534352, coin: 'ETH' },
  mantle: { name: 'Mantle', host: 'mantle', id: 5000, coin: 'MNT' }, celo: { name: 'Celo', host: 'celo', id: 42220, coin: 'CELO' }, sonic: { name: 'Sonic', host: 'sonic', id: 146, coin: 'S' },
  berachain: { name: 'Berachain', host: 'berachain', id: 80094, coin: 'BERA' }, cronos: { name: 'Cronos', host: 'cronos-evm', id: 25, coin: 'CRO' }, unichain: { name: 'Unichain', host: 'unichain', id: 130, coin: 'ETH' },
};
/** An exact amount of wei in coins: 1234n with 9 places is "0.000001234". */
export const coinsOf = (wei: bigint, places: number): string => { const s = wei.toString().padStart(places + 1, '0'), cut = s.slice(-places).replace(/0+$/, ''); return `${s.slice(0, -places)}${cut ? `.${cut}` : ''}`; };
export const gasMore = async (chain: string, asked: string): Promise<Answer | null> => {
  const c = Object.hasOwn(MORE, chain.toLowerCase()) ? MORE[chain.toLowerCase()]! : null; if (!c || /\bblock\s+#?\d|\byesterday\b|\blast (?:week|month|year)\b|\b20\d\d-\d\d-\d\d\b/i.test(asked)) return null;
  const call = (method: string, params: unknown[]) => ({ jsonrpc: '2.0', id: method, method, params }), got = await readJson<Record<string, any> | null>(c.rpc ?? `https://${c.host}-rpc.publicnode.com`, 10_000, (b) => (Array.isArray(b) ? Object.fromEntries(b.map((x) => [x.id, x.result])) : null), { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify([call('eth_chainId', []), call('eth_gasPrice', []), call('eth_getBlockByNumber', ['latest', false])]) }).catch(() => null);
  const block = got?.eth_getBlockByNumber; if (!got || Number(got.eth_chainId) !== c.id || !/^0x[0-9a-f]+$/i.test(got.eth_gasPrice ?? '') || !block?.number) return { status: 'not_checked', chain: c.name, source: 'none', as_of: new Date().toISOString(), answer: `Not checked: the public node of ${c.name} gave no usable answer now. A figure of another chain would be wrong.` };
  const price = BigInt(got.eth_gasPrice), units = gasUnits(asked), rollup = ['linea', 'scroll', 'mantle', 'unichain'].includes(chain.toLowerCase()), cost = coinsOf(price * (units ?? 21_000n), 18), at = new Date(Number(block.timestamp) * 1000).toISOString();
  const usd = c.coin === 'xDAI' ? ` xDAI follows the US dollar, so that is about ${smallUsd(Number(cost))} when it holds its value.` : '';
  return { status: 'read', gas_price_gwei: Number(coinsOf(price, 9)), unit: 'gwei', chain: c.name, ...(units === null ? {} : { gas_units: Number(units) }), transaction_cost_native: cost, block: Number(block.number), source: `${c.name} JSON-RPC (${c.rpc ? c.host : 'publicnode.com'})`, as_of: at,
    answer: `The current gas price on ${c.name} is ${coinsOf(price, 9)} gwei. ${units === null ? 'A plain transfer of 21,000 gas' : `A transaction that uses ${Number(units).toLocaleString('en-US')} gas`} costs about ${cost} ${c.coin} now${rollup ? ', without the share for posting its data to Ethereum' : ''}.${usd} The latest block is ${Number(block.number)} (${at}). The price can change with each block.` };
};
