import { BlockNotFoundError } from 'viem';
import { EVM, EVM_ADDRESS, findTonAddress, resolveChain } from './chains';
import { tokenBySymbol } from './tokens';
import { InputError, UpstreamError } from './errors';
import { ABI, evm, readErc20, resolveOwner, type Hex } from './evm';
import { units } from './num';
import type { Answer } from './services';
import { parseTonAddress, withTon } from './ton';

const day = (seconds: number) => new Date(seconds * 1000).toISOString();

/** Public nodes that keep old states. Other public nodes answer only for recent blocks. */
export const archives = (chain: string) => [EVM[chain].archive, ...({ ethereum: ['https://gateway.tenderly.co/public/mainnet'], polygon: ['https://polygon.gateway.tenderly.co'], arbitrum: ['https://arbitrum-one.public.blastapi.io'] }[chain] ?? [])];

async function readAt(chain: string, url: string, address: Hex, blockNumber: bigint) {
  const client = evm(chain, url);
  const head = await client.getBlock({ blockNumber }).catch(async (e) => {
    if (!(e instanceof BlockNotFoundError)) throw e;
    const last = await client.getBlockNumber();
    throw blockNumber > last ? new InputError(`${chain} has no block ${blockNumber} yet. The latest one is ${last}.`) : e;
  });
  const [wei, count, code] = await Promise.all([client.getBalance({ address, blockNumber }), client.getTransactionCount({ address, blockNumber }), client.getCode({ address, blockNumber })]);
  // The state is read by number, because not every node takes a hash. So check that the block was not replaced meanwhile.
  if ((await client.getBlock({ blockNumber })).hash !== head.hash) throw new UpstreamError('the block was replaced while it was read');
  return { wei, count, code, time: Number(head.timestamp), hash: head.hash, host: new URL(url).hostname };
}

/** The names of the native coin of a chain, also in its small units. */
const COIN: Record<string, string[]> = { polygon: ['pol', 'matic', 'wei', 'gwei'], bsc: ['bnb', 'wei', 'gwei'], avalanche: ['avax', 'wei', 'gwei'], ton: ['gram', 'ton', 'toncoin', 'nanoton'] };
/** true for the transaction count, false for the balance. Any other metric is refused, so that no answer is about something else. */
export function isCount(metric: string, chain: string): boolean {
  if (/[^\w\s().:/-]/.test(metric)) throw new InputError('Only the balance of the native coin and the transaction count (nonce) are covered.');
  const words = metric.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim(), coin = COIN[chain] ?? ['eth', 'ether', 'wei', 'gwei'];
  if (/^((account|wallet|address) )?(nonce|count|(tx|txn|transaction)s?( ?count)?( nonce)?|txcount|(number of )?(sent transactions|transactions( sent)?)|nonce transaction count)$/.test(words)) return true;
  const rest = words.replace(/\bnative (coin|token|currency)\b/, 'native').split(' ');
  if (!words || rest.every((w) => ['native', 'balance', 'account', 'wallet', 'in', 'the', 'coin', ...coin].includes(w))) return false;
  throw new InputError('Only the balance of the native coin and the transaction count (nonce) are covered.');
}

/** The total supply of a token at the end of one past block. */
async function supplyAt(chain: string, token: Hex, block: bigint): Promise<Answer> {
  const reads = await Promise.allSettled(archives(chain).map(async (url) => {
    const client = evm(chain, url);
    const head = await client.getBlock({ blockNumber: block }).catch(async (e) => {
      if (!(e instanceof BlockNotFoundError)) throw e;
      const last = await client.getBlockNumber();
      throw block > last ? new InputError(`${chain} has no block ${block} yet. The latest one is ${last}.`) : e;
    });
    const code = await client.getCode({ address: token, blockNumber: block });
    if (!code || code === '0x') throw new InputError(`There was no contract at ${token} on ${chain} in block ${block}, so it had no supply.`);
    const [t, raw] = await Promise.all([readErc20(client, token, block), client.readContract({ address: token, abi: ABI, functionName: 'totalSupply', blockNumber: block })]);
    return { t, raw, time: Number(head.timestamp) };
  }));
  const good = reads.flatMap((r) => (r.status === 'fulfilled' ? [r.value] : []));
  if (!good.length) throw reads.map((r) => (r as PromiseRejectedResult).reason).find((e) => e instanceof InputError) ?? new UpstreamError(`no archive node returned the state of ${chain} in block ${block}`);
  const { t, raw, time } = good[0]!, amount = units(raw, t.decimals);
  if (good.some((r) => r.raw !== raw)) throw new UpstreamError(`two archive nodes gave different values for block ${block}, so neither is passed on`);
  return { address: token, chain, block: Number(block), value: amount, metric: 'total supply', token_symbol: t.symbol, total_supply: Number(amount), total_supply_exact: amount, nodes_agreeing: good.length, source: `${chain} JSON-RPC, ${good.length} archive node${good.length > 1 ? 's' : ''}`, as_of: day(time),
    answer: `At the end of block ${block} on ${chain} (${day(time)}), the total supply of ${t.symbol ?? 'the token'} (${token}) was ${amount}. ${good.length > 1 ? 'Two independent nodes gave the same value. ' : 'Only one node could be asked, so no second one confirms it. '}This is the supply on ${chain} in that block, not now.` };
}

/** The native balance and the transaction count of one address at one past block. */
export async function atBlock(q: { address: string; block: string; chain: string | null; metric: string }): Promise<Answer> {
  if (!q.address.trim()) throw new InputError('Missing "address".');
  const raw = q.block.trim().replace(/^block\s*/i, ''), named = /^0x[0-9a-f]{1,10}$/i.test(raw) ? String(BigInt(raw)) : raw;
  if (!/^#?(\d{1,12}|\d{1,3}(,\d{3}){1,3})$/.test(named)) throw new InputError(named ? 'That is not a block number. Send the number, for example 19000000. We do not turn a date into a block.' : 'Missing "block": send its number, because we do not turn a date into a block. For the balance now, ask for a current balance instead.');
  const block = BigInt(named.replace(/[,#]/g, ''));
  if (/\bsupply\b/i.test(q.metric)) {
    const at = resolveChain(q.chain, q.address), token = at === 'ton' ? null : (EVM_ADDRESS.exec(q.address)?.[0] ?? tokenBySymbol(at, q.address.trim()));
    if (!token) throw new InputError('The past supply is read for ERC-20 tokens only. Send the contract address and its chain.');
    return supplyAt(at, token as Hex, block);
  }
  const chain = resolveChain(q.chain, q.address), wantsCount = isCount(q.metric, chain);

  if (chain === 'ton') {
    const text = findTonAddress(q.address);
    if (!text) throw new InputError('Send a TON address (EQ…, UQ… or 0:…).');
    if (wantsCount) throw new InputError('A TON account has no transaction count of this kind. Ask for the balance.');
    const owner = parseTonAddress(text);
    return withTon(async (ton) => {
      if (block > BigInt(ton.block.seqno)) throw new InputError(`TON has no masterchain block ${block} yet. The latest one is ${ton.block.seqno}.`);
      const then = await ton.client.lookupBlockByID({ workchain: -1, shard: ton.block.shard, seqno: Number(block) });
      const { balance: b } = await ton.client.getAccountState(owner, then.id);
      const amount = units(BigInt(b.coins), 9);
      return { address: owner.toString(), chain, block: Number(block), value: amount, balance: Number(amount), balance_exact: amount, balance_gwei: Number(b.coins), // both are a billionth of the coin
         token_symbol: 'GRAM', transaction_count: null, account_type: null, source: 'TON liteserver (direct node read)', as_of: null, // the time of the block is not read
        answer: `At masterchain block ${block} on TON, ${owner.toString()} held ${amount} GRAM (formerly Toncoin, TON). This is the state in that block, not the balance now.` };
    });
  }

  const owner = await resolveOwner(chain, EVM_ADDRESS.exec(q.address)?.[0] ?? q.address), { symbol } = EVM[chain];
  const reads = await Promise.allSettled(archives(chain).map((url) => readAt(chain, url, owner, block)));
  const good = reads.flatMap((r) => (r.status === 'fulfilled' ? [r.value] : []));
  if (!good.length) throw reads.map((r) => (r as PromiseRejectedResult).reason).find((e) => e instanceof InputError) ?? new UpstreamError(`no archive node returned the state of ${chain} in block ${block}`);
  const { wei, count, code, time, hash } = good[0];
  if (good.some((r) => r.wei !== wei || r.count !== count || r.hash !== hash || (r.code ?? '0x') !== (code ?? '0x'))) throw new UpstreamError(`two archive nodes gave different values for block ${block}, so neither is passed on`);
  // A wallet that uses EIP-7702 has code that points to a contract, but it still sends its own transactions.
  const contract = !!code && code !== '0x' && !code.toLowerCase().startsWith('0xef0100');
  const amount = units(wei, 18), at = day(time);
  const held = `held ${amount} ${symbol}`, counted = `had a transaction count (nonce) of ${count}`;
  const meaning = contract ? `The address was a contract in that block. ${chain === 'ethereum' && Number(block) < 2_675_000 ? 'In that time the nonce of a contract started at 0; since block 2675000 it starts at 1. It' : 'Its nonce starts at 1 and'} goes up when it creates a contract, so it does not count the transactions that people sent to it.` : 'The nonce goes up when the address sends a transaction, not when it receives one.';
  return { address: owner, chain, block: Number(block), value: wantsCount ? String(count) : amount, balance: Number(amount), balance_exact: amount, balance_wei: String(wei), balance_gwei: Number(units(wei, 9)), token_symbol: symbol, transaction_count: count, account_type: contract ? 'contract' : code && code !== '0x' ? 'wallet' : 'no_code', nodes_agreeing: good.length, source: `${chain} JSON-RPC, ${good.length} archive node${good.length > 1 ? 's' : ''} (${good.map((r) => r.host).join(', ')})`, as_of: at,
    answer: `At the end of block ${block} on ${chain} (${at}), ${owner} ${wantsCount ? `${counted} and ${held}` : `${held} and ${counted}`}. ${meaning} ${good.length > 1 ? 'Two independent nodes gave the same values. ' : 'Only one node could be asked, so no second one confirms it. '}This is the state in that block, not now. Tokens such as USDC are not included.` };
}
