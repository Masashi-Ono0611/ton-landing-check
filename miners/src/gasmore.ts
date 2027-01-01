import { readJson } from './web';
import { gasUnits, smallUsd } from './services';
import type { Answer } from './services';

/** More chains for the gas price only. Each one has a free public node; the number of the chain is checked, so a wrong node never answers. */
const MORE: Record<string, { name: string; host: string; id: number; coin: string; /** Another node than the usual public one. */ rpc?: string }> = {
  fantom: { name: 'Fantom Opera', host: 'rpcapi.fantom.network', id: 250, coin: 'FTM', rpc: 'https://rpcapi.fantom.network' },
  sepolia: { name: 'Ethereum Sepolia (a test network)', host: 'ethereum-sepolia', id: 11155111, coin: 'test ETH' }, hoodi: { name: 'Ethereum Hoodi (a test network)', host: 'ethereum-hoodi', id: 560048, coin: 'test ETH' }, 'arbitrum sepolia': { name: 'Arbitrum Sepolia (a test network)', host: 'arbitrum-sepolia', id: 421614, coin: 'test ETH' }, 'optimism sepolia': { name: 'OP Sepolia (a test network)', host: 'optimism-sepolia', id: 11155420, coin: 'test ETH' }, 'base sepolia': { name: 'Base Sepolia (a test network)', host: 'base-sepolia', id: 84532, coin: 'test ETH' },
  'polygon zkevm': { name: 'Polygon zkEVM', host: 'zkevm-rpc.com', id: 1101, coin: 'ETH', rpc: 'https://zkevm-rpc.com' },
  gnosis: { name: 'Gnosis Chain', host: 'gnosis', id: 100, coin: 'xDAI' }, linea: { name: 'Linea', host: 'linea', id: 59144, coin: 'ETH' }, scroll: { name: 'Scroll', host: 'scroll', id: 534352, coin: 'ETH' },
  mantle: { name: 'Mantle', host: 'mantle', id: 5000, coin: 'MNT' }, celo: { name: 'Celo', host: 'celo', id: 42220, coin: 'CELO' }, sonic: { name: 'Sonic', host: 'sonic', id: 146, coin: 'S' },
  berachain: { name: 'Berachain', host: 'berachain', id: 80094, coin: 'BERA' }, cronos: { name: 'Cronos', host: 'cronos-evm', id: 25, coin: 'CRO' }, unichain: { name: 'Unichain', host: 'unichain', id: 130, coin: 'ETH' },
};
/** An exact amount of wei in coins: 1234n with 9 places is "0.000001234". */
export const coinsOf = (wei: bigint, places: number): string => { const s = wei.toString().padStart(places + 1, '0'), cut = s.slice(-places).replace(/0+$/, ''); return `${s.slice(0, -places)}${cut ? `.${cut}` : ''}`; };
/** "Ethereum's Sepolia test network", "Base Sepolia": a test network has its own price, and the one of the main network would be wrong. '' is a test network that we do not read, null is none. */
export const testNet = (s: string): string | null => {
  if (!/\b(?:sepolia|hoodi|holesky|amoy|fuji|testnet)\b/i.test(s) || /\b(?:compare|compared|versus|vs\.?|mainnet|cheaper|(?:lower|higher|more|less|rather)(?: expensive)? than (?:on )?\p{L})/iu.test(s)) return null;
  s = s.replace(/\b(?:not|instead of)\s+(?:on\s+)?(?:\p{L}+\s+)?(?:sepolia|hoodi|holesky|amoy|fuji)\b/giu, ' ').replace(/(\p{L})['’]s\b/gu, '$1');
  const on = /\b(base|arbitrum|optimism|op)[\s-]+sepolia\b/i.exec(s)?.[1]?.toLowerCase(); if (on) return `${on === 'op' ? 'optimism' : on} sepolia`;
  const net = /\b(sepolia|hoodi)\b/i.exec(s)?.[1]?.toLowerCase(); if (!net) return '';
  const before = /(\p{L}[\p{L}\d]*)(?:['’]s)?[\s-]+(?:sepolia|hoodi)\b/iu.exec(s)?.[1];
  return before && !/^(?:ethereum|eth|ether|the|on|in|of|for|at|to|from|using|and|is|a|current|public|does|are|testnet|network|what|whats|how|show|get|give|me|current|check)$/i.test(before) ? '' : net;
};
export const NO_TEST_NET = { status: 'chain_not_covered', checked: false, source: 'none', answer: 'Not checked: we do not read this test network, and the price of its main network would be a wrong answer. Of the test networks we read Ethereum Sepolia, Ethereum Hoodi, Base Sepolia, Arbitrum Sepolia and OP Sepolia.' };
/** The verdict on an amount in the coin of this chain. Another coin needs its price, so nothing is said about it. */
export function enough(asked: string, coin: string, cost: number, rollup: boolean): string {
  const has = /(?<![\w.])(\d+(?:\.\d+)?)\s*(ETH|ether|xDAI|MNT|CELO|BERA|CRO|FTM|S)\b[^.?!]{0,40}\b(?:cover|enough|sufficient|suffice|pay)\b|\b(?:cover|enough|sufficient|suffice|pay)\b[^.?!]{0,60}?(?<![\w.])(\d+(?:\.\d+)?)\s*(ETH|ether|xDAI|MNT|CELO|BERA|CRO|FTM|S)\b/i.exec(asked), said = has?.[1] ?? has?.[3], unit = (has?.[2] ?? has?.[4] ?? '').replace(/^ether$/i, 'ETH'), purse = Number(said ?? 0);
  // "Send 1 ETH with 0.00001 ETH left for fees": which of the two pays the gas is not for us to guess.
  if ((asked.match(/(?<![\w.])\d+(?:\.\d+)?\s*(?:ETH|ether|xDAI|MNT|CELO|BERA|CRO|FTM|S)\b/gi) ?? []).length !== 1) return '';
  if (!(purse > 0) || !(cost > 0) || unit.toLowerCase() !== coin.toLowerCase()) return '';
  if (purse < cost) return `No, ${said} ${coin} does not cover the gas now: the cost is about ${Number((cost / purse).toPrecision(3))} times as much. `;
  return `${rollup ? 'For the execution alone, yes:' : 'Yes,'} ${said} ${coin} covers the gas now, about ${Number((purse / cost).toPrecision(3))} times over.${rollup ? ' Posting the data of the transaction to Ethereum can cost more on top, and we do not read that part, so keep a reserve for it.' : ''} `;
}
export const gasMore = async (chain: string, asked: string): Promise<Answer | null> => {
  const c = Object.hasOwn(MORE, chain.toLowerCase()) ? MORE[chain.toLowerCase()]! : null; if (!c || /\bblock\s+#?\d|\byesterday\b|\blast (?:week|month|year)\b|\b20\d\d-\d\d-\d\d\b/i.test(asked)) return null;
  const call = (method: string, params: unknown[]) => ({ jsonrpc: '2.0', id: method, method, params }), got = await readJson<Record<string, any> | null>(c.rpc ?? `https://${c.host}-rpc.publicnode.com`, 10_000, (b) => (Array.isArray(b) ? Object.fromEntries(b.map((x) => [x.id, x.result])) : null), { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify([call('eth_chainId', []), call('eth_gasPrice', []), call('eth_getBlockByNumber', ['latest', false])]) }).catch(() => null);
  const block = got?.eth_getBlockByNumber; if (!got || Number(got.eth_chainId) !== c.id || !/^0x[0-9a-f]+$/i.test(got.eth_gasPrice ?? '') || !block?.number) return { status: 'not_checked', chain: c.name, source: 'none', as_of: new Date().toISOString(), answer: `Not checked: the public node of ${c.name} gave no usable answer now. A figure of another chain would be wrong.` };
  // The node of a network that was switched off still tells a price, and no block uses it.
  const idle = Math.floor((Date.now() / 1000 - Number(block.timestamp)) / 86_400); if (idle >= 2 && c.id !== 1101) return { status: 'not_checked', chain: c.name, source: `${c.name} JSON-RPC`, as_of: new Date().toISOString(), answer: `Not checked: the newest block that the public node of ${c.name} knows is ${idle} days old, so its price is not the current one. The node can be behind the network. Try again later.` };
  if (idle >= 2) return { status: 'network_stopped', chain: c.name, source: `${c.name} JSON-RPC (${c.host})`, latest_block: Number(block.number), as_of: new Date(Number(block.timestamp) * 1000).toISOString(), answer: `${c.name} seems to be switched off: the newest block at its official node is ${Number(block.number)} of ${new Date(Number(block.timestamp) * 1000).toISOString().slice(0, 10)}, ${idle} days ago. So there is no current gas price, and we would not expect a transaction sent now to be confirmed. Its node still returns ${coinsOf(BigInt(got.eth_gasPrice), 9)} gwei, but that is an old setting and no market price. While the network ran, the fee for posting data to Ethereum was a part of its cost.` };
  const price = BigInt(got.eth_gasPrice), units = gasUnits(asked), rollup = ['linea', 'scroll', 'mantle', 'unichain'].includes(chain.toLowerCase()), cost = coinsOf(price * (units ?? 21_000n), 18), at = new Date(Number(block.timestamp) * 1000).toISOString();
  const usd = c.coin === 'xDAI' ? ` xDAI follows the US dollar, so that is about ${smallUsd(Number(cost))} when it holds its value.` : '';
  // "Would 0.0001 ETH cover it?"
  const first = units === null ? '' : enough(asked, c.coin, Number(cost), rollup);
  return { status: 'read', gas_price_gwei: Number(coinsOf(price, 9)), unit: 'gwei', chain: c.name, ...(units === null ? {} : { gas_units: Number(units) }), transaction_cost_native: cost, block: Number(block.number), source: `${c.name} JSON-RPC (${c.rpc ? c.host : 'publicnode.com'})`, as_of: at,
    answer: `${first}The current gas price on ${c.name} is ${coinsOf(price, 9)} gwei. ${units === null ? 'A plain transfer of 21,000 gas' : `A transaction that uses ${Number(units).toLocaleString('en-US')} gas`} costs about ${cost} ${c.coin} now${rollup ? ', without the share for posting its data to Ethereum' : ''}.${usd} The latest block is ${Number(block.number)} (${at}). The price can change with each block.` };
};
