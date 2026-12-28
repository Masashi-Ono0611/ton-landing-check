import { formatUnits, parseAbiItem, parseEventLogs, toFunctionSelector } from 'viem';
import { officialItem } from './authentic';
import { EVM, findTonAddress, resolveChain } from './chains';
import { InputError, UpstreamError } from './errors';
import { evm, type Hex } from './evm';
import { tonLanding, type Hop } from './landing';
import { units } from './num';
import type { Answer } from './services';
import { parseTonAddress, withTon } from './ton';
import { lookup, normalHash, verify } from './verify';

/** Common calls. A selector is only 4 bytes, so another function can share it: the answer says "looks like". */
const CALLS = new Map(['transfer(address,uint256)', 'transferFrom(address,address,uint256)', 'approve(address,uint256)', 'permit(address,address,uint256,uint256,uint8,bytes32,bytes32)', 'deposit()', 'deposit(uint256,address)', 'withdraw(uint256)', 'withdraw(uint256,address,address)', 'mint(address,uint256)', 'burn(uint256)', 'multicall(bytes[])', 'multicall(uint256,bytes[])', 'execute(bytes,bytes[],uint256)', 'execute(bytes,bytes[])', 'swapExactTokensForTokens(uint256,uint256,address[],address,uint256)', 'swapExactETHForTokens(uint256,address[],address,uint256)', 'swapExactTokensForETH(uint256,uint256,address[],address,uint256)', 'exactInputSingle((address,address,uint24,address,uint256,uint256,uint256,uint160))', 'exactInputSingle((address,address,uint24,address,uint256,uint256,uint160))', 'safeTransferFrom(address,address,uint256)', 'safeTransferFrom(address,address,uint256,bytes)', 'setApprovalForAll(address,bool)', 'supply(address,uint256,address,uint16)', 'borrow(address,uint256,uint256,uint16,address)', 'repay(address,uint256,uint256,address)', 'withdraw(address,uint256,address)', 'claim()', 'stake(uint256)', 'execTransaction(address,uint256,bytes,uint8,uint256,uint256,uint256,address,address,bytes)', 'handleOps((address,uint256,bytes,bytes,uint256,uint256,uint256,uint256,uint256,bytes,bytes)[],address)', 'handleOps((address,uint256,bytes,bytes,bytes32,uint256,bytes32,bytes,bytes)[],address)'].map((f) => [toFunctionSelector(`function ${f}`), f.slice(0, f.indexOf('('))]));
const NFT = [parseAbiItem('event Transfer(address indexed from, address indexed to, uint256 indexed tokenId)')];

async function onEvm(hash: string, chain: string | null): Promise<Answer> {
  const id = `0x${hash}` as Hex;
  const order = [...new Set([chain ?? 'ethereum', ...Object.keys(EVM)])];
  // The main node drops old transactions on some chains, so ask the archive node before saying that there is none.
  type Near = Awaited<ReturnType<typeof lookup>> | null;
  // The transaction and its receipt travel in one request, because this search asks many nodes.
  const main = (c: string): Promise<Near> => lookup(evm(c, undefined, true), id).catch(() => null);
  const settled = (n: Near) => Boolean(n?.tx && (n.receipt || n.tx.blockNumber === null));
  const seen = async (c: string, known?: Near) => {
    const near = known === undefined ? await main(c) : known;
    const via = (node: string) => `${c} JSON-RPC via ${node}`;
    if (near?.tx && settled(near)) return { c, ...near, source: via('PublicNode'), recentOnly: false };
    const old = await lookup(evm(c, EVM[c].archive, true), id).catch(() => null);
    if (!near && !old) throw new UpstreamError(`no node of ${c} answered`);
    return { c, tx: old?.tx ?? near?.tx ?? null, receipt: old?.receipt ?? near?.receipt ?? null, source: via(old?.tx ? 'dRPC' : 'PublicNode'), recentOnly: !old };
  };
  const first = await seen(order[0]).catch(() => null);
  // Ask the main node of every other chain first. Asking all archive nodes as well can use up the 50 requests of one question.
  const others = order.slice(1);
  const near = first?.tx ? [] : await Promise.all(others.map(main));
  const found = near.findIndex(settled);
  const rest = first?.tx ? [] : await Promise.allSettled(found >= 0 ? [seen(others[found], near[found])] : others.map((c, i) => seen(c, near[i])));
  const hit = first?.tx ? first : rest.flatMap((r) => (r.status === 'fulfilled' && r.value.tx ? [r.value] : []))[0];
  if (!hit) {
    if (!first) throw new UpstreamError(`no node of ${order[0]} answered`);
    const silent = order.slice(1).filter((_, i) => rest[i].status === 'rejected');
    const recent = [first, ...rest.map((r) => (r.status === 'fulfilled' ? r.value : null))].flatMap((r) => (r?.recentOnly ? [r.c] : []));
    const sure = chain ? !first.recentOnly : !silent.length && !recent.length;
    return { verified: false, status: sure ? 'not_found' : 'undetermined', tx_hash: id, chain, not_read: silent, source: 'JSON-RPC via PublicNode and dRPC', as_of: new Date().toISOString(),
      answer: `No transaction ${id} was found on ${order.filter((c) => !silent.includes(c)).join(', ')}.${silent.length ? ` ${silent.join(' and ')} could not be read.` : ''}${recent.length ? ` On ${recent.join(' and ')} the archive node did not answer, so an old transaction there cannot be ruled out.` : ''} The hash may be wrong, or the transaction was dropped before it reached a block, or it is on another chain.` };
  }
  const at = hit.c;
  const base = await verify({ tx_hash: id, chain: at, from: '', to: '', amount: '', token: '' }, hit);
  const { tx, receipt } = hit;
  const call = tx!.to && tx!.input.length >= 10 ? tx!.input.slice(0, 10) : null;
  const name = call ? CALLS.get(call as Hex) ?? null : null;
  const nfts = receipt ? parseEventLogs({ abi: NFT, logs: receipt.logs, strict: true }) : [];
  const parts = [
    chain && at !== chain ? first ? `The transaction is not on ${chain}. It was found on ${at}.` : `The transaction was found on ${at}. The nodes of ${chain} did not answer.` : '',
    String(base.answer),
    receipt?.contractAddress ? `It created the contract ${receipt.contractAddress}.` : '',
    call ? (name ? `The call looks like ${name} (selector ${call}).` : `It called the function with selector ${call}.`) : '',
    `Nonce ${tx!.nonce}${receipt ? `, position ${receipt.transactionIndex} in the block, ${receipt.logs.length} event${receipt.logs.length === 1 ? '' : 's'} logged` : ''}.`,
    nfts.length ? `NFT transfers in the logs: ${nfts.slice(0, 5).map((l) => `number ${l.args.tokenId} of ${l.address} from ${l.args.from} to ${l.args.to}`).join('; ')}${nfts.length > 5 ? `; and ${nfts.length - 5} more` : ''}.` : '',
  ];
  return { ...base, chain: at, block_number: receipt ? Number(receipt.blockNumber) : null, tx_from: tx!.from, tx_to: tx!.to, value_native: formatUnits(tx!.value, 18), value_eth: EVM[at].symbol === 'ETH' ? formatUnits(tx!.value, 18) : null, method: name, method_selector: call, nonce: tx!.nonce, position: receipt?.transactionIndex ?? null, contract_created: receipt?.contractAddress ?? null, events: receipt?.logs.length ?? null, answer: parts.filter(Boolean).join(' ') };
}

/** One line for each step of a TON transaction. `items` names the official NFTs among its accounts. */
export function story(hops: Hop[], items: Map<string, string>): string[] {
  return hops.flatMap((h) => {
    const item = items.get(h.account);
    if (h.action === null && h.op === null) return [];
    const what = item && h.action === 'a plain payment' && hops.some((r) => r.from === h.account && r.action === 'the refund of an outbid offer') ? 'a bid' : h.action ?? `a message of type ${h.op}`;
    const end = h.outcome === 'returned' ? ', which was rejected and sent back' : h.outcome === 'failed' ? ', but the contract failed on it' : '';
    const money = h.value === '0' ? '' : /^(a plain payment|a payment|a bid|the refund|the money|the return)/.test(what) ? ` of ${h.value} GRAM` : ` (${h.value} GRAM attached)`;
    return [`${item ?? h.account} got ${what}${money}${end}`];
  });
}

const SHOWN = 8;

async function onTon(hash: string, account: string): Promise<Answer> {
  const found = await tonLanding({ hash, from: account, to: null });
  const base = { tx_hash: hash, chain: 'ton', block: found.block, source: 'TON liteserver (direct node read)', as_of: new Date().toISOString() };
  const [root] = found.hops;
  if (!root) return { ...base, status: 'not_found', answer: `Transaction ${hash} was not found. ${found.note}` };
  const about = [...new Set(found.hops.slice(1).concat(root).map((h) => h.account))].slice(0, 10);
  const items = new Map((await withTon((ton) => Promise.all(about.map(async (a) => [a, await officialItem(ton, parseTonAddress(a))] as const)))).flatMap(([a, n]) => (n ? [[a, n] as const] : [])));
  const inner = root.bounce_flag !== null; // false when a message from outside the chain started it
  const closed = !inner && items.has(root.account) && found.hops.some((h) => h.from === root.account && h.action === 'the money of a finished auction');
  const steps = story(inner ? found.hops : found.hops.slice(1), items);
  const status = root.outcome === 'accepted' ? 'succeeded' : root.outcome;
  const later = found.hops.slice(1).filter((h) => h.outcome !== 'accepted').length;
  const fees = units(found.hops.reduce((sum, h) => sum + nano(h.fee), 0n), 9);
  const paid = found.transfers.filter((t) => t.asset_address || t.verdict !== 'landed').slice(0, 5).map((t) => `${t.amount} ${t.asset} to ${t.to}: ${t.verdict}`);
  // A TON transaction sits in a block of one shard. That number is not read here, so none is given.
  return { ...base, status, tx_status: status, block_number: null, tx_from: root.from, tx_to: root.account, value_native: root.value, value_eth: null, time: root.time, account: root.account, fee_native: root.fee, total_fees_native: found.trace_complete ? fees : null, names: Object.fromEntries(items), transfers: found.transfers, trace: found.hops, trace_complete: found.trace_complete,
    answer: `Transaction ${hash} on TON ${status === 'succeeded' ? 'succeeded' : status === 'returned' ? 'was rejected, and its coins went back' : 'failed'} on account ${items.get(root.account) ? `${items.get(root.account)} (${root.account})` : root.account} at ${root.time}.${closed ? ` It closed the auction of ${items.get(root.account)}.` : ''}`
      + (steps.length ? ` ${inner ? 'What happened' : 'It sent messages that caused these steps'}: ${steps.slice(0, SHOWN).map((x, i) => `${i + 1}) ${x}`).join('; ')}${steps.length > SHOWN ? `; and ${steps.length - SHOWN} more` : ''}.` : (found.trace_complete && found.hops.length === 1 ? ' It sent no messages to other accounts.' : ' Its later messages have no known format.'))
      + (paid.length ? ` Transfers: ${paid.join('; ')}.` : '')
      + ` The fee was ${root.fee} GRAM${found.hops.length > 1 ? `, or ${found.trace_complete ? '' : 'at least '}${fees} GRAM with the ${found.hops.length - 1} later transaction${found.hops.length > 2 ? 's' : ''}` : ''}.`
      + (later ? ` ${later} of the later steps did not succeed. On TON the first transaction can succeed while a later one fails, so a green mark in an explorer is not enough.` : '')
      + (found.trace_complete ? '' : ' Not every later message could be followed.') };
}

const nano = (t: string) => {
  const [a, b = ''] = t.split('.');
  return BigInt(a + b.padEnd(9, '0'));
};

export async function lookupTx(q: { tx_hash: string; chain: string | null; account: string }): Promise<Answer> {
  if (!q.tx_hash.trim()) throw new InputError('Missing "tx_hash".');
  const hash = normalHash(q.tx_hash);
  const text = `${q.account} ${q.tx_hash}`;
  const account = findTonAddress(text);
  const chain = q.chain?.trim() ? resolveChain(q.chain, text) : account || /ton(viewer|scan)|=\s*$/i.test(q.tx_hash) ? 'ton' : null;
  if (chain !== 'ton') return onEvm(hash, chain);
  if (!account) throw new InputError('On TON a transaction is stored under its account, and a node cannot search by hash alone. Send "account" too: the sender, the recipient or any other account in the transaction.');
  return onTon(hash, account);
}
