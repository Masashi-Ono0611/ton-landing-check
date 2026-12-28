import { Address, beginCell, Cell, loadTransaction, type Slice, type Transaction } from '@ton/core';
import { findTonAddress, resolveChain } from './chains';
import { InputError } from './errors';
import { classify, readTransfer, tonLanding } from './landing';
import { units } from './num';
import type { Answer } from './services';
import { MethodError, parseTonAddress, readJetton, withTon, type Ton } from './ton';
import { isKnownToken, tokenBySymbol } from './tokens';
import { conflicts, normalHash, verify } from './verify';

export type Invoice = { to: string; amount: string; token: string; memo: string; from: string; since: string; tx_hash: string; chain: string | null };

const PAGE = 16;
const MAX_PAGES = 10;
/** For a busy shop, also read back to the invoice from these moments after it: most buyers pay at once. */
const WINDOWS = [150, 20 * 60];
/** A node session ends after 12 seconds. Stop reading before that, and say that not everything was read. */
const READ_MS = 6500;
const INTERNAL_TRANSFER = 0x178d4519;
const NOTICE = 0x7362d09c;
const HOUR = 3600;

export type Payment = { hash: string; time: number; from: string; amount: bigint; memo: string | null; /** Coins that the same transaction sent straight back. */ back?: bigint; kept: boolean; /** The money went back, as opposed to a credit that failed. */ returned?: boolean };

const comment = (s: Slice): string | null => {
  try { return s.remainingBits >= 32 && s.loadUint(32) === 0 ? s.loadStringTail() : null; } catch { return null; }
};
/** TEP-74: the last field of a token message is either written in place (0) or in a separate cell (1). */
const either = (s: Slice): string | null => (s.remainingBits ? comment(s.loadBit() ? s.loadRef().beginParse() : s) : null);

/** A coin payment into this account, or null for any other transaction. */
export function coinPayment(tx: Transaction): Payment | null {
  const m = tx.inMessage;
  if (m?.info.type !== 'internal' || m.info.bounced || m.info.value.coins === 0n) return null;
  const { src, value } = m.info;
  const back = tx.outMessages.values().reduce((s, o) => (o.info.type === 'internal' && o.info.dest.equals(src) ? s + o.info.value.coins : s), 0n);
  return { hash: tx.hash().toString('hex'), time: tx.now, from: src.toString(), amount: value.coins, memo: comment(m.body.beginParse()),
    ...(classify(tx).outcome === 'returned' ? { kept: false, returned: true } : { kept: true, back }) };
}

/** A credit to a genuine token wallet. That contract accepts it only from its own token, so a credit here cannot be forged. */
export function tokenPayment(tx: Transaction): Payment | null {
  const m = tx.inMessage;
  if (m?.info.type !== 'internal' || m.info.bounced) return null;
  try {
    const s = m.body.beginParse();
    if (s.loadUint(32) !== INTERNAL_TRANSFER) return null;
    s.skip(64);
    const amount = s.loadCoins(), from = s.loadMaybeAddress();
    s.loadMaybeAddress();
    s.loadCoins();
    const { outcome, compute } = classify(tx);
    return { hash: tx.hash().toString('hex'), time: tx.now, from: from?.toString() ?? 'the token contract', amount, memo: either(s), kept: outcome === 'accepted' && !compute.startsWith('skipped'), returned: outcome === 'returned' };
  } catch { return null; }
}

type Start = { lt: string | bigint; hash: string | bigint | Buffer };
const bytes = (h: Start['hash']) => (Buffer.isBuffer(h) ? h : Buffer.from(BigInt(h).toString(16).padStart(64, '0'), 'hex'));

async function walk(ton: Ton, account: Address, from: Start, stop: (t: Transaction) => boolean, list: Map<string, Transaction>, until: number): Promise<boolean> {
  let lt = BigInt(from.lt), hash = bytes(from.hash);
  for (let p = 0; p < MAX_PAGES && Date.now() < until; p++) {
    const r = await ton.client.getAccountTransactions(account, lt.toString(), hash, PAGE);
    if (!r.transactions.length) return false; // the node pruned older history
    const txs = Cell.fromBoc(r.transactions).map((c) => loadTransaction(c.beginParse()));
    for (const t of txs) {
      if (stop(t)) return true;
      list.set(String(t.lt), t);
    }
    const last = txs.at(-1)!;
    if (last.prevTransactionLt === 0n) return true;
    lt = last.prevTransactionLt; hash = bytes(last.prevTransactionHash);
  }
  return false;
}

/** Reads an account back in time. `whole` is false when payments since the invoice may exist that were not read. */
async function history(ton: Ton, account: Address, since: number | null, until: number) {
  const { lastTx } = await ton.state(account);
  if (!lastTx) return { list: [], whole: true, window: false, clear: 0 };
  const old = (t: Transaction) => since !== null && t.now < since;
  const time = new Promise<null>((done) => setTimeout(() => done(null), Math.max(0, until - Date.now()))); // one slow page must not cost the answer
  const run = async (from: Start) => {
    const r = { from: String(from.lt), list: new Map<string, Transaction>(), back: false };
    r.back = (await Promise.race([walk(ton, account, from, old, r.list, until), time])) ?? false;
    return r;
  };
  // At the same time, because a busy shop would use up all the time on its newest payments.
  const runs = await Promise.all([run(lastTx), ...WINDOWS.filter((w) => since !== null && since + w < Date.now() / 1000 - 60).reverse().map(async (w) => {
    const then = await Promise.race([time, ton.client.lookupBlockByUtime({ workchain: -1, shard: ton.block.shard, utime: since! + w })
      .then(({ id }) => ton.client.getAccountState(account, id)).then((x) => x.lastTx, () => null)]); // some nodes keep no state for that time
    return then ? run(then) : null;
  })]);
  let whole = runs[0]!.back, last = runs[0]!;
  for (const r of runs.slice(1)) {
    if (whole || !r || !last.list.has(r.from)) break; // a hole between two walks can hide a payment
    whole = r.back; last = r;
  }
  const clear = whole ? 0 : Math.min(...[...last.list.values()].map((t) => t.now), Infinity); // no hole from here to now
  const all = new Map(runs.flatMap((r) => (r ? [...r.list] : [])));
  return { list: [...all.values()].sort((a, b) => (a.lt < b.lt ? 1 : -1)), whole, window: runs.some((r) => r?.back), clear };
}

const tidy = (s: string) => s.normalize('NFKC').replace(/\s+/g, ' ').trim();
/** Only this counts as the same memo. NFKC would make "order-\u2460" and "order-1" equal, and those can be two orders. */
const sameMemo = (a: string | null, b: string) => a !== null && a === b;
const core = (s: string) => tidy(s).toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
/** One wrong, missing or extra character: a typing error, not another order. */
export function slip(a: string, b: string): boolean {
  const [x, y] = [core(a), core(b)];
  if (x === y) return true;
  if (Math.min(x.length, y.length) < 5 || Math.abs(x.length - y.length) > 1) return false;
  let i = 0; while (i < x.length && x[i] === y[i]) i++;
  let k = 0; while (k < Math.min(x.length, y.length) - i && x[x.length - 1 - k] === y[y.length - 1 - k]) k++;
  return Math.max(x.length, y.length) - i - k <= 1;
}

/** Money that the shop sent out itself, as a separate payment. */
export type Outgoing = { to: string; amount: bigint; time: number; hash?: string };

export function outgoing(tx: Transaction, coins: boolean): Outgoing[] {
  if (coins) return tx.outMessages.values().flatMap((m) => (m.info.type === 'internal' && !m.info.bounced ? [{ to: m.info.dest.toString(), amount: m.info.value.coins, time: tx.now, hash: tx.hash().toString('hex') }] : []));
  const t = tx.inMessage && readTransfer(tx.inMessage); // an order to the token wallet of the shop
  return t && classify(tx).outcome === 'accepted' ? [{ to: t.recipient.toString(), amount: t.amount, time: tx.now, hash: tx.hash().toString('hex') }] : [];
}

const kept = (p: Payment) => p.amount - (p.back ?? 0n);
/** Money that the shop sent to the buyer later, up to what the buyer paid, can be a refund of all or of a part. */
const net = (l: Payment[]) => l.reduce((s, x) => s + kept(x), 0n);
/**
 * The most that can be a refund among what the shop sent to its buyers later. The chain does not say which transfer is a refund, so
 * each one counts that is no larger than what this buyer had paid by then. Together they cannot be more than the buyer paid.
 */
export const sentLater = (used: Payment[], out: Outgoing[]) => [...new Set(used.map((p) => p.from))].reduce((all, buyer) => {
  const mine = used.filter((x) => x.from === buyer), most = net(mine);
  // Change in the same transaction is counted already.
  const back = out.filter((o) => o.to === buyer && o.amount > 0n && o.amount <= net(mine.filter((x) => x.time <= o.time)) && !mine.some((x) => x.hash === o.hash)).reduce((s, o) => s + o.amount, 0n);
  return all + (back < most ? back : most);
}, 0n);
/** A part can go back too, in several payments and to several buyers. It matters when the shop then keeps less than the price. */
export const refunded = (used: Payment[], out: Outgoing[], price = 0n) => {
  const back = sentLater(used, out);
  return back > 0n && (price === 0n || net(used) - back < price);
};

export type Judgement = { status: string; paid: boolean | null; /** What the shop still has, without the change it sent straight back. */ got: bigint; sentBack: bigint; /** What the shop sent to the same buyers later and what can be a refund. */ later: bigint; used: Payment[]; near: Payment[]; other: number };

/** Compares the payments with what the invoice asks. `whole` says whether every payment since the invoice was read. `out` is what the shop sent. */
export function judge(all: Payment[], want: { amount: bigint | null; memo: string; from: string | null; /** Only payments after the invoice are in the list. */ recent?: boolean; /** Everything since this time was read, so a later refund would have been seen. */ clear?: number }, whole: boolean, out: Outgoing[] = []): Judgement {
  const memo = tidy(want.memo);
  const mostly = (back: bigint, all: bigint) => back * 100n >= all * 95n; // the rest are fees
  const held = all.filter((p) => p.kept);
  const fits = (p: Payment) => (!memo || sameMemo(p.memo, want.memo)) && (!want.from || p.from === want.from);
  // The shop can send more in the same transaction than it got. Then the sum of all payments shows what it still has.
  const right = held.filter(fits), sumUp = net(right), got = sumUp > 0n ? sumUp : 0n, sentBack = right.reduce((s, p) => s + (p.back ?? 0n), 0n);
  // Buyers forget the memo or mistype it. A payment with a clearly different memo is somebody else's order, so it does not count.
  const near = held.filter((p) => !fits(p) && !mostly(p.back ?? 0n, p.amount) && (memo ? (p.memo === null || !tidy(p.memo) ? want.amount !== null && p.amount === want.amount : slip(p.memo, memo)) : want.amount !== null && p.amount === want.amount));
  const lost = all.filter((p) => !p.kept && fits(p)), back = lost.length;
  const later = sentLater(right, out);
  const base = { got, sentBack, later, used: right, near, other: back };
  if (!right.length) return { ...base, status: near.length ? 'needs_a_look' : back ? (lost.every((p) => p.returned) ? 'returned' : 'not_credited') : whole ? 'not_paid' : 'undetermined', paid: near.length || !whole ? null : false };
  if (sentBack > 0n && mostly(sentBack, got + sentBack) && (want.amount === null || got < want.amount)) return { ...base, status: near.length ? 'needs_a_look' : 'returned', paid: near.length || !whole ? null : false };
  if (want.amount === null) return { ...base, status: 'payment_found', paid: null };
  // A shop can send change back, but then the caller must know that it kept less than the price.
  if (got < want.amount && got + sentBack >= want.amount) return { ...base, status: 'partly_returned', paid: null };
  if (got < want.amount) return { ...base, status: whole ? 'underpaid' : 'undetermined', paid: whole ? false : null };
  // Without a memo or a sender, any payment of this size fits, so it cannot be tied to this order.
  if (!memo && !want.from) return { ...base, status: 'amount_only', paid: null };
  // The same buyer can have bought before. Only the time of the invoice ties a payment without a memo to this order.
  if (!memo && !want.recent) return { ...base, status: 'amount_only', paid: null };
  if (!memo && right.some((p) => p.memo?.trim())) return { ...base, status: 'names_an_order', paid: null }; // maybe another order of the same buyer
  if (refunded(right, out, want.amount)) return { ...base, status: 'maybe_refunded', paid: null };
  if (right.some((p) => p.time <= (want.clear ?? 0))) return { ...base, status: 'arrived', paid: null };
  if (later > 0n) return { ...base, status: got - later > want.amount ? 'overpaid' : 'paid', paid: true }; // what was too much can have gone back
  if (right.length > 1 && right.filter((p) => kept(p) >= want.amount!).length > 1) return { ...base, status: 'paid_more_than_once', paid: true };
  return { ...base, status: got > want.amount ? 'overpaid' : 'paid', paid: true };
}

function raw(text: string, decimals: number): bigint | null {
  if (!text) return null;
  const t = /^\d{1,3}(,\d{3})+(\.\d+)?$/.test(text) ? text.replace(/,/g, '') : text;
  const m = /^(\d{1,24})(?:\.(\d+))?$/.exec(t);
  if (!m) throw new InputError(`"${text.slice(0, 40)}" is not a number.`);
  const part = (m[2] ?? '').replace(/0+$/, '');
  if (part.length > decimals) throw new InputError(`This token has only ${decimals} decimals.`);
  return BigInt(m[1] + part.padEnd(decimals, '0'));
}

function start(text: string): number | null {
  const t = text.trim();
  if (!t) return null;
  const n = /^\d{9,10}$/.test(t) ? Number(t) : Date.parse(/^\d{4}-\d\d-\d\d$/.test(t) ? `${t}T00:00:00Z` : t) / 1000;
  if (!Number.isFinite(n) || n > Date.now() / 1000 + HOUR) throw new InputError('"since" must be a date in the past, such as 2026-12-28 or 2026-12-28T10:00:00Z.');
  return Math.floor(n);
}

export async function invoice(q: Invoice): Promise<Answer> {
  const as_of = new Date().toISOString();
  const chain = resolveChain(q.chain, `${q.to} ${q.from}`);
  if (!findTonAddress(q.to)) {
    // "TX-A" is the number of a shop or a bank, not a transaction on a blockchain.
    if (/^(0x)?[0-9a-f]{64}$|^[\w+/-]{43}=?$/i.test(q.tx_hash.trim()) && (chain !== 'ton' || findTonAddress(q.from))) return byHash(q, await verify({ tx_hash: q.tx_hash, chain: q.chain, from: q.from, to: q.to, amount: q.amount, token: q.token }), start(q.since));
    return { status: 'undetermined', paid: null, source: 'none', as_of,
      answer: 'The purchase itself is not confirmed, and not denied: this service reads payments on public blockchains, so it cannot see the records of a shop or a card company. An order number or a receipt picture is only a claim. For a payment on TON, send the address of the shop, the amount and the memo. For an Ethereum-type chain, send the transaction hash. For a card order, only the shop or its payment provider can confirm the items, the total and the authorization.' };
  }
  const to = parseTonAddress(findTonAddress(q.to)!), from = findTonAddress(q.from) ? parseTonAddress(findTonAddress(q.from)!) : null;
  if (q.from.trim() && !from) throw new InputError('"from" is not a TON address.');
  const [, figure, unit] = /^([\d.,]+)\s*([A-Za-z₮]{2,10})$/.exec(q.amount.trim()) ?? [null, q.amount.trim(), ''];
  if (unit && conflicts('ton', unit, q.token)) throw new InputError(`"amount" says ${unit} but "token" says ${q.token.trim().slice(0, 60)}.`);
  const name = (q.token.trim() || unit || 'GRAM').replace(/₮/g, 'T').toUpperCase();
  const master = findTonAddress(q.token) ?? tokenBySymbol('ton', name);
  const coins = !findTonAddress(q.token) && ['TON', 'TONCOIN', 'GRAM'].includes(name);
  if (!coins && !master) throw new InputError(`"${q.token.slice(0, 40) || unit}" is not a token with a known address on TON. Anybody can create a token with any name, so send the address of the token.`);
  const since = start(q.since), hash = q.tx_hash.trim() ? normalHash(q.tx_hash) : null;

  let sent: string[] = [];
  const answer: Answer = await withTon(async (ton) => {
    const began = Date.now();
    let decimals = 9, asset = 'GRAM', forged = 0, place = to;
    if (!coins) {
      const jetton = await readJetton(ton, parseTonAddress(master!));
      decimals = jetton.decimals; asset = jetton.symbol ?? 'unknown';
      place = (await ton.get(jetton.master, 'get_wallet_address', [beginCell().storeAddress(to).endCell()])).readAddress();
    }
    const amount = raw(figure, decimals);
    const [main, book, own] = await Promise.all([history(ton, place, since, began + READ_MS), coins ? null : history(ton, to, since, began + READ_MS),
      from && q.memo.trim() && !hash ? history(ton, from, since, began + READ_MS).catch(() => null) : null]);
    let payments = main.list.map(coins ? coinPayment : tokenPayment).filter((p): p is Payment => p !== null);
    const odd = new Map<string, number>(); // deposit notices with this memo that came from another contract than the shop's own token wallet
    if (book && q.memo.trim()) for (const t of book.list) {
      const m = t.inMessage;
      if (m?.info.type !== 'internal' || m.info.src.equals(place)) continue;
      const s = m.body.beginParse();
      if (s.remainingBits < 32 || s.loadUint(32) !== NOTICE) continue;
      try { s.skip(64); s.loadCoins(); s.loadMaybeAddress(); const c = either(s); if (sameMemo(c, q.memo)) odd.set(m.info.src.toString(), (odd.get(m.info.src.toString()) ?? 0) + 1); } catch { /* not readable, so it fools nobody */ }
    }
    let otherToken = 0, checked = 0;
    await Promise.all([...odd].slice(0, 4).map(async ([src, n]) => {
      try {
        const d = await ton.get(parseTonAddress(src), 'get_wallet_data');
        d.skip(1);
        const owner = d.readAddress(), its = d.readAddress();
        const real = owner.equals(to) && (await ton.get(its, 'get_wallet_address', [beginCell().storeAddress(to).endCell()])).readAddress().toString() === src;
        if (real) otherToken += n; else forged += n;
        checked += n;
      } catch (e) {
        if (e instanceof MethodError && (await ton.isActive(parseTonAddress(src)))) { forged += n; checked += n; } // it is no token wallet at all
      }
    }));
    const unchecked = [...odd.values()].reduce((a, b) => a + b, 0) - checked;
    if (hash) payments = payments.filter((p) => p.hash === hash);
    const j = judge(payments, { amount, memo: q.memo, from: from?.toString() ?? null, recent: since !== null, clear: main.clear }, main.whole && !hash, main.list.flatMap((t) => outgoing(t, coins)));
    // A shop can be too busy to read, but its buyer is not: look for the payment where it left.
    if (j.status === 'undetermined' && own) {
      const right = (c: string | null) => sameMemo(c, q.memo);
      // One transaction can pay several orders. Then the trace cannot tell which transfer has this memo, so it is not used.
      sent = own.list.filter((t) => {
        const toShop = t.outMessages.values().filter((m) => m.info.type === 'internal' && (coins ? m.info.dest.equals(to) : readTransfer(m)?.recipient.equals(to)));
        return toShop.length === 1 && right(coins ? comment(toShop[0].body.beginParse()) : transferMemo(toShop[0].body));
      }).map((t) => t.hash().toString('hex'));
    }
    const show = (n: bigint) => `${units(n, decimals)} ${asset}`;
    const asked = `${amount === null ? asset : show(amount)}${q.memo.trim() ? ' with this memo' : ''}`;
    const no = j.paid === null ? 'Not clear' : 'Not paid', more = j.paid === null ? ' Not every payment could be read, so another one may exist.' : '';
    const last = j.used[0], time = (t: number) => `${new Date(t * 1000).toISOString().slice(0, 19).replace('T', ' ')} UTC`;
    const span = since !== null ? `since ${time(since)}` : main.whole ? 'in the whole history of the account' : 'in the newest payments';
    const text: Record<string, string> = {
      paid: `Paid: ${show(j.got)} arrived${q.memo.trim() ? ' with the right memo' : ' from this sender'}${j.later ? '' : ', and no refund to this sender was found'}${main.whole || j.later ? '' : ' in the payments that were read. Not all of them were read'}.`,
      maybe_refunded: `${show(j.got)} arrived for this invoice, but the shop later sent ${show(j.later)} to the same buyer. That can be a refund of all or of a part. Ask the shop before you call it paid.`,
      overpaid: `Paid, and more than asked: ${show(j.got)} arrived for an invoice of ${show(amount ?? 0n)}.`,
      paid_more_than_once: `Paid more than once: ${j.used.length} payments fit this invoice, ${show(j.got)} together. The buyer may be owed a refund.`,
      underpaid: `Not fully paid: ${show(j.got)} of ${show(amount ?? 0n)} arrived.`,
      payment_found: `A payment that fits arrived: ${show(j.got)}. Send "amount" to know if it is enough.`,
      arrived: `${show(j.got)} arrived for this invoice, but the shop has had more payments since then than can be read at once. A later refund cannot be ruled out.`,
      names_an_order: `${show(j.got)} arrived from this sender, but the payment carries a memo. It can be for another order. Send "memo", the order id, to compare.`,
      amount_only: `A payment of this size arrived, but nothing ties it to this order. Send the memo, or the address of the buyer together with "since", the time of the invoice.`,
      returned: `${no}: a payment for this invoice came in and went back to the sender.${more}`,
      not_credited: `${no}: a payment for this invoice was sent, but the account of the shop did not process it. Look at that transaction before you ask the buyer to pay again.${more}`,
      partly_returned: `${show(j.got + j.sentBack)} arrived for this invoice, but ${show(j.sentBack)} went straight back to the sender, so the shop kept less than the price. A person should look.`,
      needs_a_look: `No payment fits exactly, but ${j.near.length} came close (${hint(j.near, q.memo)}). A person should look before you say no.`,
      not_paid: `Not paid: no payment of ${asked} arrived ${span}.`,
      undetermined: j.got > 0n && amount !== null ? `Not clear: ${show(j.got)} of ${show(amount)} was found so far, but not every payment ${span} could be read.` : hash ? 'Not found: this transaction is not among the payments that were read at the address of the shop. Send "since" to read from a given time, or the hash from the side of the receiver.' : `Not clear: no payment that covers ${asked} was found ${span}, but this account has more payments than can be read at once. ${from ? 'Send "tx_hash", the hash of the payment.' : `Send "from", the wallet of the buyer${since === null ? ', or "since", the time of the invoice' : ''}.`}`,
    };
    const warn = !coins && !isKnownToken('ton', master!) ? ` This token is not on the known-token list. Check that ${parseTonAddress(master!)} is the token you want.` : '';
    return {
      status: j.status, paid: j.paid, received: units(j.got, decimals), asked: amount === null ? null : units(amount, decimals), token: asset, token_address: coins ? null : parseTonAddress(master!).toString(), to: to.toString(),
      payments: j.used.slice(0, 10).map((p) => ({ tx_hash: p.hash, time: new Date(p.time * 1000).toISOString(), from: p.from, amount: units(p.amount, decimals) })),
      close_calls: j.near.slice(0, 5).map((p) => ({ tx_hash: p.hash, time: new Date(p.time * 1000).toISOString(), amount: units(p.amount, decimals), memo: p.memo === null ? 'none' : 'different' })),
      change_returned: j.sentBack ? units(j.sentBack, decimals) : null, sent_later: j.later ? units(j.later, decimals) : null, forged_notices: coins || (unchecked && !forged) ? null : forged, unchecked_notices: coins ? null : unchecked, history_complete: main.whole, first_minutes_complete: since === null ? null : main.whole || main.window, payments_read: payments.length, chain: 'ton', block: ton.block.seqno, source: 'TON liteserver (direct node read)', as_of,
      answer: `${text[j.status]}${j.sentBack && j.status !== 'partly_returned' ? ` The shop sent ${show(j.sentBack)} straight back as change. That is not counted.` : ''}${j.later && j.paid ? ` The shop later sent ${show(j.later)} to the same buyer. Even if all of it was a refund, the shop still has the price.` : ''}${last ? ` Newest: transaction ${last.hash} at ${time(last.time)}, from ${last.from}.` : ''}${forged ? ` Careful: ${forged} forged deposit notice${forged > 1 ? 's' : ''} with this memo reached the shop. The money in them does not exist, because they did not come from a real token wallet of the shop.` : ''}${otherToken ? ' A deposit notice with this memo also came from the wallet of another token. The payment behind it was not checked, so do not count it.' : ''}${unchecked ? ` ${unchecked} more deposit notice${unchecked > 1 ? 's' : ''} with this memo could not be checked.` : ''}${warn}${j.paid ? ' This shows the payment only. It says nothing about the goods.' : ''}`,
    };
  });
  if (hash && answer.status === 'undetermined') { // the hash can be from the side of the buyer, or older than what was read
    const v = await verify({ tx_hash: hash, chain: 'ton', from: from?.toString() ?? '', to: to.toString(), amount: figure, token: coins ? 'GRAM' : master! });
    if (v.status !== 'undetermined') return byHash(q, v, since);
  }
  // With several payments the sum counts, and the list of the buyer may not be complete, so only a single one is judged.
  if (sent.length === 1) {
    const [id] = sent, l = await tonLanding({ hash: id, from: from!.toString(), to: null });
    const t = l.transfers.find((x) => parseTonAddress(x.to).equals(to) && (coins ? x.asset_address === null : x.asset_address !== null && parseTonAddress(x.asset_address).equals(parseTonAddress(master!))));
    if (t) {
      const got = raw(t.amount, 30)!, need = raw(figure, 30), landed = t.verdict === 'landed';
      const enough = landed && need !== null && got >= need && !t.returned && !t.returning && l.trace_complete;
      const status = !landed ? t.verdict : enough ? 'arrived' : 'payment_found';
      return { ...answer, status, paid: null, received: landed ? t.amount : '0', payments: [{ tx_hash: id, from: from!.toString(), amount: t.amount }], block: l.block,
        answer: `${enough ? 'The payment arrived, but a later refund cannot be ruled out' : 'Not clear'}: this buyer sent ${t.amount} ${t.asset} with this memo, and the result is "${t.verdict}". ${t.reason} The shop is too busy to read, so the payment was followed from the side of the buyer: transaction ${id}. ${landed && !l.trace_complete ? 'Not every later message could be followed, so the coins may have gone back. ' : ''}A second payment or a later refund would not be seen here.` };
    }
  }
  return answer;
}

/** Turns the check of one transaction into an answer about an invoice. What was not compared leaves "paid" open. */
export function byHash(q: Pick<Invoice, 'memo' | 'amount' | 'to'>, v: Answer, since: number | null): Answer {
  const at = v.time ?? (v.trace as { time?: string }[] | undefined)?.[0]?.time, when = typeof at === 'string' ? Date.parse(at) / 1000 : null;
  const early = since !== null && when !== null && when < since;
  const open = [!q.to.trim() ? 'No address of the shop was given, so it is not known if the money went to the right place.' : '', v.trace_complete === false ? 'Not every later message could be followed, so the money may have gone back.' : '', q.memo.trim() ? 'The memo was not compared, so make sure that this payment is for this order.' : '', since !== null && when === null ? 'The time of the payment is not known.' : '', !q.amount.trim() ? 'No amount was given to compare.' : '', v.returned_amount || v.returning_amount ? 'Part of the money went back.' : ''].filter(Boolean);
  const landed = v.status === 'landed';
  // One bad attempt does not make an invoice unpaid: the buyer can have paid again.
  const no = early || ['returned', 'failed', 'mismatch'].includes(String(v.status));
  // A later refund is a transaction of its own, so one hash never shows that the shop still has the money.
  return { ...v, paid: null, received: landed && !early ? v.amount ?? null : null, asked: q.amount.trim() || null, status: early ? 'before_the_invoice' : landed ? 'payment_found' : v.status,
    answer: `${early ? 'This transaction is older than the invoice, so it does not pay it. ' : no ? 'This transaction does not pay the invoice. ' : ''}${v.answer}${no ? ' Only this transaction was checked. Another payment for the invoice may exist.' : ''}${landed && !early && open.length ? ` ${open.join(' ')}` : ''}${landed && !early ? ' A refund that the shop sent later as a separate payment was not looked for, so "paid" stays open.' : ''}` };
}

/** The comment inside a token transfer order (TEP-74). */
function transferMemo(body: Cell): string | null {
  try {
    const s = body.beginParse().skip(32 + 64);
    s.loadCoins(); s.loadAddress(); s.loadMaybeAddress(); s.loadMaybeRef(); s.loadCoins();
    return either(s);
  } catch { return null; }
}

const hint = (near: Payment[], memo: string) => (!memo.trim() ? 'the right sum from another sender'
  : near.some((p) => p.memo !== null && slip(p.memo, memo)) ? 'the memo differs by a typing error, or the sender is another one' : 'the right sum, but without a memo');
