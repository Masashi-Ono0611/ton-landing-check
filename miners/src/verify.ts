import { formatUnits, isAddressEqual, parseEventLogs, erc20Abi, TransactionNotFoundError, TransactionReceiptNotFoundError, zeroAddress } from 'viem';
import { EVM, EVM_ADDRESS, findTonAddress, resolveChain } from './chains';
import { archives } from './atblock';
import { InputError } from './errors';
import { evm, nodeOf, readErc20, type Hex } from './evm';
import { tonLanding, type Transfer, type Verdict } from './landing';
import { parseTonAddress } from './ton';
import { isKnownToken, tokenBySymbol } from './tokens';
import type { Answer } from './services';

export type Claim = { tx_hash: string; chain: string | null; from: string; to: string; amount: string; token: string };

/** TON hashes are shown as hex or base64; accept both. */
export function normalHash(text: string): string {
  const t = text.trim();
  const h = /(?<![0-9a-fA-F])(?:0x)?([0-9a-fA-F]{64})(?![0-9a-fA-F])/.exec(t);
  if (h) return h[1].toLowerCase();
  const b = /(?<![\w+/-])([\w+/-]{43}=)/.exec(t);
  if (b) return Buffer.from(b[1].replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('hex');
  const call = /(?<![0-9a-fA-F])0xa9059cbb(0{24}[0-9a-fA-F]{40})([0-9a-fA-F]{64})(?![0-9a-fA-F])/i.exec(t);
  if (call) throw new InputError(`This is no transaction hash. It is the call data of an ERC-20 "transfer" of ${BigInt(`0x${call[2]}`)} base units to 0x${call[1]!.slice(24)}. Call data says what somebody asks for, and not that it happened. Send the hash of the transaction, 64 hex characters.`);
  if (/^0xa9059cbb[0-9a-f]*$/i.test(t)) throw new InputError('This is no transaction hash. It begins with a9059cbb, the selector of the ERC-20 function "transfer", so it looks like a piece of call data. Send the hash of the transaction, 64 hex characters.');
  throw new InputError('Send "tx_hash" as 64 hex characters or as base64.');
}

/** "654.38" for a payment of 654.383: the claim is the exact amount, cut or rounded to the decimals that it shows. */
export function rounded(exact: string, said: string): boolean {
  const [w, f = ''] = said.split('.'), [x, y = ''] = exact.split('.'); if (!/^\d+$/.test(w!) || !/^\d+$/.test(f) || !/^\d+$/.test(x!) || !/^\d+$/.test(y) || y.length <= f.length || BigInt(w!) === 0n && /^0*$/.test(f)) return false;
  const cut = BigInt(x! + y.slice(0, f.length)), want = BigInt(w! + f); return want === cut || (y[f.length]! >= '5' && want === cut + 1n);
}
/** True when a unit written in the amount ("10 USDT") names another asset than the token field. */
export function conflicts(chain: string, unit: string, token: string): boolean {
  const t = token.trim();
  if (!t) return false;
  const address = findTonAddress(t) ?? EVM_ADDRESS.exec(t)?.[0];
  if (address) {
    const known = tokenBySymbol(chain, unit);
    return known != null && (chain === 'ton' ? !parseTonAddress(known).equals(parseTonAddress(address)) : known.toLowerCase() !== address.toLowerCase());
  }
  const coin = (s: string) => (chain === 'ton' && ['TON', 'TONCOIN'].includes(plain(s)) ? 'GRAM' : plain(s));
  return coin(unit) !== coin(t);
}

const MAX_TOKENS = 20;
/** The small units of a coin: the name, if it is TON, and the decimals. */
const SMALL: [RegExp, boolean, number][] = [[/^wei$/i, false, 18], [/^gwei$/i, false, 9], [/^nano(?:tons?|grams?)?$/i, true, 9]];

type Claimed = { from?: string; to?: string; amount?: string; token?: string; /** The unit written in the amount, when the token is given by its address. */ unit?: string };
type Same = (a: string, b: string) => boolean;
/** The transaction itself, apart from the transfers it caused. EVM only. */
export type Tx = { from: string; to: string | null; value: string; symbol: string; ok: boolean };

/**
 * True when the claim describes the transaction and not a transfer inside it. The "to" of a token payment
 * is the token contract, and an approval moves nothing: both are correct claims about a transaction.
 * A claimed amount or token has to be the native value, so a wrong payment claim cannot pass here.
 */
export function describesTx(claim: Claimed, tx: Tx, same: Same): boolean {
  return (!claim.from || same(claim.from, tx.from))
    && (!claim.to || (tx.to !== null && same(claim.to, tx.to)))
    && (!claim.amount || canonical(claim.amount) === canonical(tx.value))
    && (!claim.token || claim.token.trim().toUpperCase() === tx.symbol)
    && (!claim.unit || claim.unit.toUpperCase() === tx.symbol);
}

/** Compare what was claimed with the transfers found on chain. Returns the best match and what differs. */
export function compare(claim: Claimed, transfers: Transfer[], same: Same, chain: string) {
  const wrong = (t: Transfer) => {
    const w: string[] = [];
    if (claim.to && !same(claim.to, t.to)) w.push(`recipient is ${t.to}, not ${claim.to}`);
    if (claim.from && !(t.from && same(claim.from, t.from))) w.push(`sender is ${t.from ?? 'not stated'}, not ${claim.from}`);
    if (claim.amount && canonical(claim.amount) !== canonical(t.amount)) w.push(`amount is ${t.amount}, not ${claim.amount}${rounded(t.amount, claim.amount) ? `, which is the same amount cut or rounded to ${claim.amount.split('.')[1]!.length} decimal${claim.amount.split('.')[1]!.length === 1 ? '' : 's'}` : ''}`);
    if (claim.token && !sameAsset(claim.token, t, same, chain)) w.push(`asset is ${t.asset}${t.asset_address ? ` (${t.asset_address})` : ''}, not ${claim.token}`);
    if (claim.unit && conflicts(chain, claim.unit, t.asset)) w.push(`asset is ${t.asset}, not ${claim.unit}`);
    return w;
  };
  const ranked = transfers.map((t) => ({ t, w: wrong(t) })).sort((a, b) => a.w.length - b.w.length);
  const best = ranked[0];
  if (!best) return null;
  // Two transfers can fit the claim equally well but end differently. Then the claim has no single answer.
  const verdicts = new Set<Verdict>(ranked.filter((r) => r.w.length === best.w.length).map((r) => r.t.verdict));
  return { ...best, mixed: best.w.length > 0 || verdicts.size < 2 ? null : verdicts.has('landed') ? ('partly_landed' as const) : ('undetermined' as const) };
}

/** Decimal strings are compared as text: a JavaScript number cannot hold 18 decimals. */
const canonical = (s: string) => {
  const [whole, part = ''] = s.split('.');
  return `${whole.replace(/^0+(?=\d)/, '')}.${part.replace(/0+$/, '')}`;
};

const plain = (s: string) => s.replace(/₮/g, 'T').toUpperCase();

/** Anyone can create a token called USDT, so a well-known symbol must match the well-known address. */
function sameAsset(token: string, t: Transfer, same: Same, chain: string): boolean {
  if (findTonAddress(token) || EVM_ADDRESS.test(token)) return t.asset_address !== null && same(token, t.asset_address);
  const want = plain(token.trim());
  const native = chain === 'ton' ? ['TON', 'TONCOIN', 'GRAM'] : [EVM[chain as keyof typeof EVM].symbol];
  if (!t.asset_address || native.includes(want)) return !t.asset_address && native.includes(want);
  const known = tokenBySymbol(chain, want);
  return known ? same(known, t.asset_address) : want === plain(t.asset);
}

/**
 * Receipts from before October 2017 carry no status. Back then every failure used up all the gas,
 * so gas left over means success. A payment to an account without code always succeeds. Null means it cannot be told.
 */
export function succeeded(receipt: { status: string | null; gasUsed: bigint }, tx: { gas: bigint }, plain: boolean): boolean | null {
  if (receipt.status) return receipt.status === 'success';
  if (receipt.gasUsed < tx.gas || plain) return true;
  return null;
}

export type Found = Awaited<ReturnType<typeof lookup>>;

export async function lookup(client: ReturnType<typeof evm>, hash: Hex) {
  const missing = (e: unknown) => {
    if (e instanceof TransactionNotFoundError || e instanceof TransactionReceiptNotFoundError) return null;
    throw e;
  };
  const [tx, receipt] = await Promise.all([client.getTransaction({ hash }).catch(missing), client.getTransactionReceipt({ hash }).catch(missing)]);
  return { tx, receipt };
}

type Old = Found & { via: string };
/** Looks for an old transaction where old ones are kept. A free node is often busy, so a chain can have a second one. */
export async function older(chain: string, hash: Hex): Promise<Old | null> {
  const { archive, spare } = EVM[chain];
  let best = null as Old | null;
  for (const url of spare ? [archive, spare] : [archive]) {
    const found = await lookup(evm(chain, url, true), hash).catch(() => null);
    // One node can have the transaction and the other its receipt. `via` names the one with the receipt.
    if (found) best = { tx: best?.tx ?? found.tx, receipt: found.receipt, via: best && !found.receipt ? best.via : url === archive ? 'dRPC' : new URL(url).host };
    if (best?.receipt) break;
  }
  return best;
}

/** `read` is a transaction the caller already has, so the nodes are not asked twice. */
export async function verify(q: Claim, read?: Found & { source: string }): Promise<Answer> {
  if (!q.tx_hash.trim()) throw new InputError('Missing "tx_hash".');
  const hash = normalHash(q.tx_hash);
  const chain = resolveChain(q.chain, `${q.from} ${q.to}`);
  const [, figure, unit] = /^([\d.,]+)\s*([A-Za-z₮]{2,10})$/.exec(q.amount.trim()) ?? [null, q.amount.trim(), '']; // "12.5 USDC"
  const amount = /^\d{1,3}(,\d{3})+(\.\d+)?$/.test(figure) ? figure.replace(/,/g, '') : /^(?:\d{1,3}(?:\.\d{3})+|\d+),\d{1,2}$/.test(figure) ? figure.replace(/\./g, '').replace(',', '.') : figure; // "500,00" has a decimal comma, and "0,125" can be read in two ways
  if (amount && !/^\d+(\.\d+)?$/.test(amount)) throw new InputError(`"${q.amount}" is not a number.`);
  if (unit && !SMALL.some(([re]) => re.test(unit)) && conflicts(chain, unit, q.token)) throw new InputError(`"amount" says ${unit} but "token" says ${q.token.trim()}.`);
  const claim = { from: q.from.trim(), to: q.to.trim(), amount, token: q.token.trim() || unit, unit: q.token.trim() ? unit : '' }, small = SMALL.find(([re, ton]) => re.test(unit) && ton === (chain === 'ton'));
  // "31337 wei" is a true amount of ETH, written in its smallest unit.
  if (small && q.token.trim() && conflicts(chain, chain === 'ton' ? 'TON' : EVM[chain]!.symbol, q.token)) throw new InputError(`"amount" says ${unit}, the smallest unit of the coin of this chain, but "token" says ${q.token.trim()}.`);
  if (small && /^\d+(?:\.\d+)?$/.test(amount)) { const [w, f = ''] = amount.split('.'), all = `${w}${f}`.padStart(small[2] + f.length + 1, '0'), cut = all.length - small[2] - f.length; claim.amount = `${all.slice(0, cut)}.${all.slice(cut)}`.replace(/\.?0+$/, ''); claim.unit = ''; claim.token = q.token.trim() || (chain === 'ton' ? 'TON' : EVM[chain]!.symbol); }

  if (chain === 'ton') {
    const meta = { tx_hash: hash, chain, source: 'TON liteserver (direct node read)', as_of: new Date().toISOString() };
    if (!findTonAddress(q.from) && !findTonAddress(q.to)) {
      return report(claim, [], 'undetermined', () => false, { ...meta, note: 'On TON a transaction is stored under its account. Send the sender or recipient address with the hash.' });
    }
    const found = await tonLanding({ hash, from: findTonAddress(q.from), to: findTonAddress(q.to) });
    const same: Same = (a, b) => {
      const x = findTonAddress(a);
      return x !== null && parseTonAddress(x).equals(parseTonAddress(b));
    };
    return report(claim, found.transfers, found.verdict, same, { ...meta, trace: found.hops, trace_complete: found.trace_complete, block: found.block, ...(found.note ? { note: found.note } : {}) });
  }

  const client = evm(chain);
  const id = `0x${hash}` as Hex;
  let source = read?.source ?? `${chain} JSON-RPC via ${nodeOf(chain)}`;
  let refused: unknown = null; // some nodes answer 403 for old data
  let found: Found = read ?? await lookup(client, id).catch((e) => {
    refused = e;
    return { tx: null, receipt: null };
  });
  // PublicNode drops receipts after a few weeks but still returns the transaction, so a missing receipt is not "pending".
  if (!read && !found.receipt && !(found.tx && found.tx.blockNumber === null)) {
    const old = await older(chain, id);
    if (old?.receipt) {
      found = { tx: old.tx ?? found.tx, receipt: old.receipt };
      source = `${chain} JSON-RPC via ${old.via}`;
    } else if (old?.tx && !found.tx) {
      found = old;
      source = `${chain} JSON-RPC via ${old.via}`;
    } else if (refused && !old) throw refused; // neither node answered
  }
  const { tx, receipt } = found;
  if (!tx || !receipt) {
    const mined = tx?.blockNumber ?? null;
    const note = !tx ? `The nodes asked have no transaction ${id} on ${chain}.`
      : mined === null ? 'It is waiting to be included in a block.'
        : `It is in block ${mined}, but the nodes asked no longer keep its receipt, so its result is unknown.`;
    return report(claim, [], tx && mined === null ? 'pending' : 'undetermined', () => false, { tx_hash: id, chain, note, source, as_of: new Date().toISOString() });
  }
  // The code is read at the latest block: public nodes drop old state.
  const plain = !receipt.status && tx.to !== null && tx.input === '0x' && !(await client.getCode({ address: tx.to }));
  const ok = succeeded(receipt, tx, plain);
  if (ok === null) {
    return report(claim, [], 'undetermined', () => false, { tx_hash: id, chain, note: `It is in block ${receipt.blockNumber}, from before Ethereum recorded success or failure, and it used all of its gas, so its result is unknown.`, source, as_of: new Date().toISOString() });
  }
  const verdict: Verdict = ok ? 'landed' : 'failed';
  const reason = verdict === 'landed' ? 'The transaction succeeded, and on this chain that settles every transfer in it.' : 'The transaction reverted, so nothing moved.';
  const transfers: Transfer[] = [];
  if (tx.value > 0n && tx.to) transfers.push({ from: tx.from, to: tx.to, amount: formatUnits(tx.value, 18), asset: EVM[chain].symbol, asset_address: null, verdict,
    reason: ok && receipt.gasUsed > 21000n ? 'The transaction succeeded. Coins that a contract sends on or refunds inside the same transaction are not traced.' : reason });
  const logs = parseEventLogs({ abi: erc20Abi, eventName: 'Transfer', logs: receipt.logs }).filter((l) => l.args.to !== zeroAddress); // a burn pays nobody
  // Decimals do not change, and public nodes drop old state, so read them at the latest block.
  const latest = await client.getBlockNumber();
  // Tokens sent to the claimed recipient come first, so the limit cannot hide the payment in question.
  const relevant = EVM_ADDRESS.exec(claim.to)?.[0].toLowerCase();
  const wanted = (EVM_ADDRESS.exec(claim.token)?.[0] ?? tokenBySymbol(chain, claim.token))?.toLowerCase();
  const rank = (l: (typeof logs)[number]) => (l.address.toLowerCase() === wanted ? 2 : 0) + (l.args.to.toLowerCase() === relevant ? 1 : 0);
  const addresses = [...new Set([...logs].sort((a, b) => rank(b) - rank(a)).map((l) => l.address))];
  const cut = addresses.length > MAX_TOKENS;
  const tokens = new Map(await Promise.all(addresses.slice(0, MAX_TOKENS).map(async (a) =>
    [a, await readErc20(client, a, latest).catch((e) => {
      if (e instanceof InputError) return null; // an NFT or a contract that is not a token
      throw e; // never report "no transfer" because a read failed
    })] as const)));
  for (const l of logs) {
    const t = tokens.get(l.address);
    if (t) transfers.push({ from: l.args.from, to: l.args.to, amount: formatUnits(l.args.value, t.decimals), asset: t.symbol ?? 'unknown', asset_address: l.address, verdict, reason });
  }
  // Rollups charge an extra fee for posting data to Ethereum. It is a separate receipt field that viem leaves as hex.
  const l1Fee = BigInt((receipt as { l1Fee?: string | bigint | null }).l1Fee ?? 0);
  const blobFee = (receipt.blobGasUsed ?? 0n) * (receipt.blobGasPrice ?? 0n);
  const fee = formatUnits(receipt.gasUsed * receipt.effectiveGasPrice + l1Fee + blobFee, 18);
  const confirmations = Math.max(1, Number(latest - receipt.blockNumber) + 1); // nodes behind one URL can be a block apart
  const state = ok ? 'succeeded' : 'reverted';
  const symbol = EVM[chain].symbol;
  const value = formatUnits(tx.value, 18);
  const block = await client.getBlock({ blockNumber: receipt.blockNumber }).catch(() => oldBlock(chain, receipt.blockNumber)); // only adds the time and the burned part
  const time = block ? new Date(Number(block.timestamp) * 1000).toISOString() : null;
  // Other chains here send the base fee to a treasury or burn by other rules, so only Ethereum's burn is stated.
  const burned = chain === 'ethereum' && block?.baseFeePerGas ? formatUnits(receipt.gasUsed * block.baseFeePerGas + blobFee, 18) : null;
  const facts = `Transaction ${id} on ${chain} ${ok ? 'succeeded and is confirmed' : 'failed: it was reverted, so nothing moved'}. It is in block ${receipt.blockNumber}${time ? ` (${time})` : ''} with ${confirmations} confirmations. Sender ${tx.from}, recipient ${tx.to ?? (ok ? 'none (it created a contract)' : 'none (it tried to create a contract)')}, native value ${value} ${symbol}. The network fee was ${fee} ${symbol} (gas used ${receipt.gasUsed} at ${formatUnits(receipt.effectiveGasPrice, 9)} gwei)${burned ? `, of which ${burned} ${symbol} was burned` : ''}.`;
  const same = (a: string, b: string) => {
    const x = EVM_ADDRESS.exec(a)?.[0];
    return x !== undefined && isAddressEqual(x as Hex, b as Hex);
  };
  return report(claim, transfers, verdict, same, { tx_hash: id, chain, facts, cut, tx: { from: tx.from, to: tx.to, value, symbol, ok }, signer: tx.from, tx_status: state, confirmations, time, fee_native: fee, fee_burned: burned, gas_used: Number(receipt.gasUsed), ...(cut ? { note: `Only ${MAX_TOKENS} of ${addresses.length} tokens in this transaction were read.` } : {}), block: Number(receipt.blockNumber), source, as_of: new Date().toISOString() });
}

/** PublicNode drops old blocks too. The archive nodes still have them, so an old payment keeps its date. */
async function oldBlock(chain: string, n: bigint): Promise<{ timestamp: bigint; baseFeePerGas: bigint | null } | null> {
  for (const url of archives(chain)) try {
    const res = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, signal: AbortSignal.timeout(4000), body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'eth_getBlockByNumber', params: [`0x${n.toString(16)}`, false] }) });
    const r = (await res.json() as { result?: { number?: string; timestamp?: string; baseFeePerGas?: string } }).result;
    if (r?.timestamp && r.number && BigInt(r.number) === n) return { timestamp: BigInt(r.timestamp), baseFeePerGas: r.baseFeePerGas ? BigInt(r.baseFeePerGas) : null };
  } catch { /* the next node */ }
  return null; // the answer then has no date
}

function report(claim: Required<Claimed>, transfers: Transfer[], whole: Verdict, same: Same, { facts, cut, tx, ...meta }: { facts?: string; cut?: boolean; tx?: Tx; chain: string; note?: string; signer?: string; [k: string]: unknown }): Answer {
  const claimed = Object.values(claim).some(Boolean);
  const best = compare(claim, transfers, same, meta.chain);
  const warn = (t: Transfer) => t.asset_address && !isKnownToken(meta.chain, t.asset_address)
    ? ' This token is not on the known-token list, so the result relies on what its own contract reports.' : '';
  if (tx && facts && (!claimed || best?.w.length !== 0) && describesTx(claim, tx, same)) return describe(tx, facts, transfers, claimed, warn, meta);
  const mismatches = claimed && best ? best.w : [];
  const outcome = best ? (claimed ? (best.mixed ?? best.t.verdict) : whole) : whole === 'landed' ? 'no_transfer' : whole;
  // With some tokens unread, "no match" is not proof of a mismatch.
  const status = mismatches.length ? (cut ? 'undetermined' : 'mismatch') : outcome;
  const verified = status === 'landed';
  const unknown = best ? warn(best.t) : '';
  // Tokens that went to a wrong place, or a fake notice, are "failed" too, but the money may be gone. Only a plain revert or refusal is safe.
  const lost = status === 'failed' && best?.t.verdict === 'failed' && !/nothing moved|no tokens moved/.test(best.t.reason);
  // The advice is about all the transfers in the transaction, unless the question named one of them.
  const about = claimed && best ? [best.t] : transfers, home = about.length > 0 && about.every((t) => t.returned && !t.returning), away = about.some((t) => t.returning || (t.verdict === 'returned' && !t.returned));
  const again = payAgain(lost ? 'undetermined' : (status === 'returned' && !home) || (status === 'failed' && away) ? 'pending' : status);
  const line = best
    ? `${best.t.amount} ${best.t.asset} to ${best.t.to}: ${outcome}. ${best.t.reason}${unknown}${meta.note ? ` ${meta.note}` : ''}`
    : `No transfer was found in this transaction. Status: ${status}.${meta.note ? ` ${meta.note}` : ''}`;
  return { verified, status, mismatches, ...again, ...(best ? { ...(best.t.returned ? { returned_amount: best.t.returned } : {}), ...(best.t.returning ? { returning_amount: best.t.returning } : {}), from: best.t.from, to: best.t.to, amount: best.t.amount, token: best.t.asset, token_address: best.t.asset_address, token_known: !unknown } : {}), transfers: transfers.slice(0, 20), ...meta,
    answer: `${verified ? 'Verified' : 'Not verified'}. ${line}${mismatches.length ? ` The claim does not match: ${mismatches.join('; ')}.` : ''}${facts ? ` ${facts}` : ''} ${again.next}` };
}

/** What an agent asks next: may it send the money again? Only a known end of the first payment allows a yes. */
export function payAgain(status: string): { pay_again: 'no' | 'yes' | 'wait' | 'ask_a_person'; next: string } {
  if (status === 'landed') return { pay_again: 'no', next: 'Do not pay again. It would be a second payment.' };
  if (status === 'returned') return { pay_again: 'yes', next: 'The money is back at the sender, so a new payment is not a second one. First find out why it was refused.' };
  if (status === 'failed') return { pay_again: 'yes', next: 'Nothing reached the recipient, so a new payment is not a second one. First find out why it failed.' };
  if (status === 'succeeded') return { pay_again: 'ask_a_person', next: 'This transaction does not show a payment, so it does not answer if the recipient was paid. Look for the payment itself before you pay.' };
  if (status === 'pending') return { pay_again: 'wait', next: 'Do not pay again yet. It can still arrive.' };
  return { pay_again: 'ask_a_person', next: 'Do not pay again on this answer. The end of the first payment is not known, or it is not the payment you described.' };
}

const LISTED = 5;

/** The answer to "did this transaction go through?": the receipt first, then what it moved. */
function describe(tx: Tx, facts: string, transfers: Transfer[], claimed: boolean, warn: (t: Transfer) => string, meta: { note?: string; [k: string]: unknown }): Answer {
  const tokens = transfers.filter((t) => t.asset_address);
  const one = transfers.length === 1 && !claimed ? transfers[0] : null; // a transfer that does not fit the claim must not be reported as its result
  const list = tokens.slice(0, LISTED).map((t) => `${t.amount} ${t.asset}${warn(t) ? ` (unlisted token ${t.asset_address})` : ''} from ${t.from} to ${t.to}`).join('; ');
  const moved = !tx.ok ? ''
    : tokens.length ? ` Token transfers in it: ${list}${tokens.length > LISTED ? `; and ${tokens.length - LISTED} more` : ''}.`
      : transfers.length ? '' : ' It sent no native coins and recorded no ERC-20 transfer, so it is not proof of a payment. An approval, for example, looks like this. Coins moved inside a contract are not traced.';
  const unknown = one ? warn(one) : '';
  // The claim fits the transaction, but none of the transfers in it. That is not a landed payment.
  const calledOnly = tx.ok && claimed && transfers.length > 0;
  const called = calledOnly ? ` The claim describes the call to ${tx.to}, not one of these transfers.` : '';
  const status = !tx.ok ? 'failed' : transfers.length && !calledOnly ? 'landed' : 'succeeded';
  return { verified: status === 'landed', status, ...payAgain(calledOnly ? 'undetermined' : status), mismatches: [],
    ...(one ? { from: one.from, to: one.to, amount: one.amount, token: one.asset, token_address: one.asset_address, token_known: !unknown } : { from: tx.from, to: tx.to, amount: tx.value, token: tx.symbol, token_address: null }),
    transfers: transfers.slice(0, 20), ...meta, answer: `${facts}${moved}${called}${unknown}${meta.note ? ` ${meta.note}` : ''}` };
}
