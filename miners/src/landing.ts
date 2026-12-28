import { type CommonMessageInfoInternal, Address, beginCell, Cell, loadTransaction, type Message, type Transaction } from '@ton/core';
import { actionOf } from './actions';
import { InputError } from './errors';
import { MethodError, parseTonAddress, readJetton, withTon, type Jetton, type Ton } from './ton';
import { units } from './num';

const PAGE = 16;
const MAX_PAGES = 12;
const MAX_HOPS = 24;
const MAX_DEPTH = 8;

const OP = { transfer: 0x0f8a7ea5, internalTransfer: 0x178d4519, burn: 0x595f07bc, excesses: 0xd53276db, notification: 0x7362d09c };

const hex = (b: Buffer) => b.toString('hex');
const hashBuf = (n: bigint) => Buffer.from(n.toString(16).padStart(64, '0'), 'hex');

export type Verdict = 'landed' | 'returned' | 'failed' | 'partly_landed' | 'pending' | 'undetermined';

/** What one transaction did with the message it received. */
export type Hop = {
  account: string;
  /** The account that sent the message. null when it came from outside the chain. */
  from: string | null;
  tx_hash: string;
  time: string;
  op: string | null;
  /** The message in plain words, when its format is known. */
  action: string | null;
  value: string;
  fee: string;
  bounce_flag: boolean | null;
  compute: string;
  outcome: 'accepted' | 'returned' | 'failed';
};

/**
 * Read one transaction the way TON does, not the way an EVM receipt works:
 * - a bounce phase of type "ok" means the value was sent back;
 * - a skipped compute phase with no bounce means the value stayed (a transfer to an address with no contract yet);
 * - a failed compute or action phase without a bounce keeps the value but does none of the work.
 */
export function classify(tx: Transaction): Pick<Hop, 'compute' | 'outcome'> {
  const d = tx.description;
  if (d.type !== 'generic') return { compute: d.type, outcome: 'accepted' };
  const c = d.computePhase;
  const compute = c.type === 'skipped' ? `skipped (${c.reason})` : `exit code ${c.exitCode}`;
  if (d.bouncePhase?.type === 'ok') return { compute, outcome: 'returned' };
  if (c.type === 'skipped') return { compute, outcome: 'accepted' };
  if (!c.success || (d.actionPhase && !d.actionPhase.success)) return { compute, outcome: 'failed' };
  return { compute, outcome: 'accepted' };
}

function opOf(m: Message | null | undefined): number | null {
  if (!m) return null;
  const s = m.body.beginParse();
  return s.remainingBits >= 32 ? s.loadUint(32) : null;
}

export type JettonTransfer = { amount: bigint; recipient: Address };

/** TEP-74 transfer#0f8a7ea5 query_id:uint64 amount:Coins destination:MsgAddress ... */
export function readTransfer(m: Message): JettonTransfer | null {
  if (opOf(m) !== OP.transfer) return null;
  try {
    const s = m.body.beginParse().skip(32 + 64);
    return { amount: s.loadCoins(), recipient: s.loadAddress() };
  } catch {
    return null;
  }
}

async function page(ton: Ton, account: Address, lt: bigint, hash: Buffer): Promise<Transaction[]> {
  const r = await ton.client.getAccountTransactions(account, lt.toString(), hash, PAGE);
  if (r.transactions.length === 0) return [];
  return Cell.fromBoc(r.transactions).map((c) => loadTransaction(c.beginParse()));
}

/** The account's last transaction shortly after `time`, so an old message is found without walking everything newer. */
type LastTx = Awaited<ReturnType<Ton['state']>>['lastTx'];

async function stateNear(ton: Ton, account: Address, time: number) {
  const utime = time + 120;
  if (utime > Date.now() / 1000 - 30) return null;
  try {
    const { id } = await ton.client.lookupBlockByUtime({ workchain: -1, shard: ton.block.shard, utime });
    return (await ton.client.getAccountState(account, id)).lastTx;
  } catch {
    return null; // the node keeps no state for that block; walk back from the latest one instead
  }
}

/**
 * Walk an account's history backwards. 'absent' means the history around the message was read and it is not there.
 * null means unknown: when an account is deleted its history chain is cut, so reaching the end proves nothing.
 */
async function find(ton: Ton, account: Address, match: (t: Transaction) => boolean, stop: (t: Transaction) => boolean, near?: number): Promise<Transaction | 'absent' | null> {
  const then = near ? await stateNear(ton, account, near) : null;
  if (then) {
    const tx = await search(ton, account, then, match, stop);
    if (tx && tx !== 'absent') return tx; // otherwise it may have been processed later
  }
  return search(ton, account, (await ton.state(account)).lastTx, match, stop);
}

async function search(ton: Ton, account: Address, lastTx: LastTx, match: (t: Transaction) => boolean, stop: (t: Transaction) => boolean): Promise<Transaction | 'absent' | null> {
  if (!lastTx) return null;
  let lt = BigInt(lastTx.lt);
  let hash = hashBuf(BigInt(lastTx.hash));
  for (let p = 0; p < MAX_PAGES; p++) {
    const txs = await page(ton, account, lt, hash);
    if (txs.length === 0) return null; // the node pruned older history
    for (const t of txs) {
      if (match(t)) return t;
      if (stop(t)) return 'absent';
    }
    const last = txs[txs.length - 1];
    if (last.prevTransactionLt === 0n) return null;
    lt = last.prevTransactionLt;
    hash = hashBuf(last.prevTransactionHash);
  }
  return null;
}

/** One traced transaction and the ones its messages caused. `missing` counts messages with no transaction found. */
export type Node = { tx: Transaction; hop: Hop; children: Node[]; missing: { pending: number; limited: number } };
type Trace = { root: Node; hops: Hop[]; complete: boolean };

function hop(tx: Transaction, account: Address): Hop {
  const info = tx.inMessage?.info;
  const op = opOf(tx.inMessage);
  return {
    account: account.toString(), from: info?.type === 'internal' ? info.src.toString() : null, tx_hash: hex(tx.hash()), time: new Date(tx.now * 1000).toISOString(),
    op: op === null ? null : `0x${op.toString(16).padStart(8, '0')}`,
    action: info?.type === 'internal' ? (info.bounced ? 'a returned message' : actionOf(tx.inMessage!.body)) : null,
    value: info?.type === 'internal' ? units(info.value.coins, 9) : '0',
    fee: units(tx.totalFees.coins, 9),
    bounce_flag: info?.type === 'internal' ? info.bounce : null,
    ...classify(tx),
  };
}

const node = (tx: Transaction, account: Address): Node => ({ tx, hop: hop(tx, account), children: [], missing: { pending: 0, limited: 0 } });

/** Follow every internal message this transaction caused, breadth first. */
async function trace(ton: Ton, start: Transaction, account: Address): Promise<Trace> {
  const root = node(start, account);
  const hops = [root.hop];
  let complete = true;
  let lookups = 0;
  let level = [root];
  for (let depth = 0; level.length; depth++) {
    const next: Node[] = [];
    await Promise.all(level.flatMap((parent) => parent.tx.outMessages.values().map(async (m) => {
      if (m.info.type !== 'internal') return;
      const info = m.info;
      if (depth >= MAX_DEPTH || ++lookups > MAX_HOPS) {
        parent.missing.limited++;
        return;
      }
      const tx = await caused(ton, info);
      if (tx === null) parent.missing.limited++;
      else if (tx === 'absent') parent.missing.pending++;
      else {
        const child = node(tx, info.dest);
        parent.children.push(child);
        hops.push(child.hop);
        next.push(child);
      }
    })));
    if (level.some((n) => n.missing.pending || n.missing.limited)) complete = false;
    level = next;
  }
  return { root, hops, complete };
}

/** The jetton is real only if its own master contract confirms that this wallet belongs to it. */
async function verifiedJetton(ton: Ton, wallet: Address, mustOwn?: Address): Promise<Jetton> {
  let owner: Address;
  let master: Address;
  let expected: Address;
  try {
    const d = await ton.get(wallet, 'get_wallet_data');
    d.skip(1);
    owner = d.readAddress();
    master = d.readAddress();
    expected = (await ton.get(master, 'get_wallet_address', [beginCell().storeAddress(owner).endCell()])).readAddress();
  } catch (e) {
    if (e instanceof MethodError) throw new InputError(`${wallet} is not a working jetton (TON token) wallet.`);
    throw e;
  }
  if (!expected.equals(wallet)) throw new InputError(`${wallet} claims to belong to token ${master}, but that token does not recognise it.`);
  if (mustOwn && !owner.equals(mustOwn)) throw new InputError(`${wallet} belongs to ${owner}, not to ${mustOwn}.`);
  return readJetton(ton, master);
}

export type Transfer = { from: string | null; to: string; amount: string; asset: string; asset_address: string | null; verdict: Verdict; reason: string; /** Set only when the sender's own account was seen to get money back. */ returned?: string; /** Sent back to the sender, but its arrival was not seen. */ returning?: string };

export type Landing = { verdict: Verdict; transfers: Transfer[]; hops: Hop[]; trace_complete: boolean; block: number; note?: string };

type Start = { tx: Transaction; account: Address; sender: boolean };

/** The first search that finds something. An error counts only when no other search has an answer. */
async function firstOf(searches: (Promise<Start | null> | null)[]): Promise<Start | null> {
  const running = searches.filter((p) => p !== null);
  let failed: unknown = null;
  const found = await Promise.any(running.map((p) => p.then((x) => x ?? Promise.reject(null), (e) => { failed = e; throw e; }))).catch(() => null);
  if (!found && failed) throw failed;
  return found;
}

/** Finds the transaction that this message started. */
const caused = (ton: Ton, info: CommonMessageInfoInternal) => find(ton, info.dest,
  (t) => t.inMessage?.info.type === 'internal' && t.inMessage.info.createdLt === info.createdLt && t.inMessage.info.src.equals(info.src),
  (t) => t.lt < info.createdLt, info.createdAt);

const FOLLOW = 60, FOLLOW_MS = 6500, KEEP_MS = 3500;
/** Looks for the transaction among what the payments of this account caused, newest first. Gives up in time to still give an answer. */
async function downstream(ton: Ton, sent: Transaction[], hash: string, to: Address | null): Promise<Start | null> {
  const until = Math.min(Date.now() + FOLLOW_MS, ton.until - KEEP_MS);
  type Step = { m: Message; depth: number };
  // Coins arrive in one step. A token needs three: the sender's token wallet, the receiver's token wallet, the notice to the receiver.
  const queue: Step[] = [];
  for (const t of sent) {
    if (queue.length >= FOLLOW || Date.now() > until) break;
    for (const m of t.outMessages.values()) {
      if (queue.length >= FOLLOW) break;
      if (m.info.type !== 'internal' || m.info.bounced) continue;
      const j = readTransfer(m);
      if (!to || m.info.dest.equals(to) || j?.recipient.equals(to)) queue.push({ m, depth: j ? 3 : 1 });
    }
  }
  let found: Start | null = null, hit = () => {}, left = FOLLOW;
  const seen = new Promise<void>((r) => { hit = r; });
  const work = Promise.all([0, 1, 2, 3, 4, 5].map(async () => {
    for (let s = queue.shift(); s && !found && left-- > 0 && Date.now() < until; s = queue.shift()) {
      if (s.m.info.type !== 'internal') continue;
      const account = s.m.info.dest;
      const tx = await caused(ton, s.m.info).catch(() => null); // one payment that cannot be read must not stop the search
      if (!tx || tx === 'absent') continue;
      if (hex(tx.hash()) === hash) { found = { tx, account, sender: false }; hit(); }
      else if (s.depth > 1 && left > 0) queue.unshift(...tx.outMessages.values().filter((m) => m.info.type === 'internal').slice(0, left).map((m) => ({ m, depth: s.depth - 1 })));
    }
  }));
  await Promise.race([work, seen, new Promise((r) => setTimeout(r, Math.max(0, until - Date.now())))]);
  return found;
}

export async function tonLanding(q: { hash: string; from: string | null; to: string | null }): Promise<Landing> {
  const sides = [q.from && { address: q.from, sender: true }, q.to && { address: q.to, sender: false }].filter((x) => !!x);
  if (sides.length === 0) throw new InputError('On TON a transaction is stored under its account. Send the sender or recipient address with the hash.');
  return withTon(async (ton) => {
    const seen: Transaction[] = [];
    const at = async (address: string, sender: boolean): Promise<Start | null> => {
      const account = parseTonAddress(address);
      const tx = await find(ton, account, (t) => { if (sender) seen.push(t); return hex(t.hash()) === q.hash; }, () => false);
      return tx && tx !== 'absent' ? { tx, account, sender } : null;
    };
    let start = q.from ? await at(q.from, true) : null;
    // The hash can be from the side of the receiver, and a shop or an exchange has too many payments to look through.
    // Its buyer has few, so follow those as well, and take what is found first.
    if (!start) start = await firstOf([q.to ? at(q.to, false) : null, q.from ? downstream(ton, seen, q.hash, q.to ? parseTonAddress(q.to) : null) : null]);
    if (!start) {
      return { verdict: 'undetermined', transfers: [], hops: [], trace_complete: false, block: ton.block.seqno,
        note: `The hash was not found in the reachable history of ${sides.map((x) => x.address).join(' or ')}. It may be wrong, older than the search limit, or from before the account was deleted.` };
    }
    const { tx, account, sender } = start;
    const { root, hops, complete } = await trace(ton, tx, account);
    const incoming = tx.inMessage;
    const transfers: Transfer[] = [];
    const sends = tx.outMessages.values().some((m) => m.info.type === 'internal' && !m.info.bounced);
    if (incoming?.info.type === 'internal' && !incoming.info.bounced && !(sender && sends)) {
      transfers.push(...await received(ton, incoming, root, account));
    } else {
      for (const m of tx.outMessages.values()) {
        if (m.info.type !== 'internal' || m.info.bounced) continue;
        const { createdLt, dest } = m.info;
        const child = root.children.find((c) => c.tx.inMessage?.info.type === 'internal' && c.tx.inMessage.info.createdLt === createdLt);
        const j = readTransfer(m);
        if (!j) {
          transfers.push({ from: account.toString(), to: dest.toString(), amount: units(m.info.value.coins, 9), asset: 'GRAM', asset_address: null, ...nativeVerdict(child, root) });
          continue;
        }
        const base = { from: account.toString(), to: j.recipient.toString() };
        if (!child) {
          transfers.push({ ...base, amount: j.amount.toString(), asset: 'unread token (raw units)', asset_address: null, ...unseen(root, "Processing by the sender's token wallet") });
          continue;
        }
        const jetton = await verifiedJetton(ton, dest).catch((e) => {
          if (e instanceof InputError) return null;
          throw e;
        });
        if (!jetton) { // the message only looks like a token transfer; the coins in it are still a payment
          transfers.push({ from: account.toString(), to: dest.toString(), amount: units(m.info.value.coins, 9), asset: 'GRAM', asset_address: null, ...nativeVerdict(child, root) });
          continue;
        }
        const expected = (await ton.get(jetton.master, 'get_wallet_address', [beginCell().storeAddress(j.recipient).endCell()])).readAddress();
        const { credited, back, ...judged } = jettonVerdict(child, root, expected.toString());
        transfers.push({ ...base, amount: units(credited ?? j.amount, jetton.decimals), asset: jetton.symbol ?? 'unknown', asset_address: jetton.master.toString(), ...judged, ...(back ? { returned: units(back, jetton.decimals) } : {}) });
      }
    }
    return { verdict: overall(transfers.map((x) => x.verdict), root.hop), transfers, hops, trace_complete: complete, block: ton.block.seqno };
  });
}

/** The hash is from the recipient's side: a coin transfer, or a token deposit notice that must be checked for forgery. */
async function received(ton: Ton, m: Message, at: Node, account: Address): Promise<Transfer[]> {
  if (m.info.type !== 'internal') throw new InputError('Not a transfer.');
  const { src, value } = m.info;
  const to = account.toString();
  const coins: Transfer = { from: src.toString(), to, amount: units(value.coins, 9), asset: 'GRAM', asset_address: null, ...nativeVerdict(at, at, src.toString()) };
  if (opOf(m) !== OP.notification) return [coins];
  // A message shaped like a deposit notice proves nothing by itself, but the coins in it are real.
  const fake = (from: string | null, amount: string, reason: string): Transfer[] =>
    [{ from, to, amount, asset: 'unverified', asset_address: null, verdict: 'failed', reason }, coins];
  let amount: bigint;
  let from: string | null;
  try {
    const s = m.body.beginParse().skip(32 + 64);
    amount = s.loadCoins();
    from = s.loadMaybeAddress()?.toString() ?? null;
  } catch {
    return fake(src.toString(), '0', 'The message looks like a token deposit notice but cannot be read.');
  }
  try {
    const jetton = await verifiedJetton(ton, src, account);
    return [{ from, to, amount: units(amount, jetton.decimals), asset: jetton.symbol ?? 'unknown', asset_address: jetton.master.toString(),
      verdict: 'landed', reason: "The deposit notice came from this account's genuine token wallet, which was credited first." }];
  } catch (e) {
    if (!(e instanceof InputError)) throw e;
    if (!(await ton.isActive(src))) { // a genuine token wallet can be deleted later, so this is not proof of a forgery
      return [{ from, to, amount: amount.toString(), asset: 'unread token (raw units)', asset_address: null, verdict: 'undetermined',
        reason: 'The contract that sent this deposit notice no longer exists, so it cannot be checked.' }, coins];
    }
    return fake(from, amount.toString(), `Forged deposit notice: anyone can send this message, and the sender is not this account's token wallet. ${e.message}`);
  }
}

type Judged = { verdict: Verdict; reason: string; returned?: string; returning?: string };

function unseen(parent: Node, what: string): Judged {
  return parent.missing.limited
    ? { verdict: 'undetermined', reason: `${what} was not found within the search limit.` }
    : { verdict: 'pending', reason: `${what} has not happened yet.` };
}

/** Share of the coins that must come back to count as a refund. Fees take a little on each hop. */
const REFUND_PERCENT = 95n;

const coinsOf = (n: Node): bigint => (n.tx.inMessage?.info.type === 'internal' ? n.tx.inMessage.info.value.coins : 0n);

export function nativeVerdict(child: Node | undefined, parent: Node, sender = parent.hop.account): Judged {
  if (!child) return unseen(parent, 'Processing by the recipient');
  const paid = coinsOf(child);
  const home = (n: Node) => n !== child && n.hop.account === sender && n.hop.outcome !== 'returned'; // a wallet that fails after the credit keeps the coins
  if (child.hop.outcome === 'returned') {
    const came = child.children.find(home);
    const away = child.tx.outMessages.values().reduce((s, { info: m }) => (m.type === 'internal' && m.dest.toString() === sender ? s + m.value.coins : s), 0n);
    return came ? { verdict: 'returned', reason: `The recipient did not accept the message and the coins bounced back to the sender, less fees: ${units(coinsOf(came), 9)} of ${units(paid, 9)} GRAM.`, returned: units(coinsOf(came), 9) }
      : { verdict: 'returned', reason: 'The recipient did not accept the message, so the coins are on their way back to the sender. Their arrival was not seen yet.', ...(away > 0n ? { returning: units(away, 9) } : {}) };
  }
  if (child.hop.outcome === 'failed') return { verdict: 'landed', reason: 'The coins were credited and not returned, but the recipient contract then failed, so any action the payment was meant to trigger did not happen.' };
  const enough = (c: bigint) => c * 100n >= paid * REFUND_PERCENT;
  // Stop where the coins reach the sender: what the sender does with them later is another payment.
  const until = (n: Node): Node[] => (home(n) ? [n] : [n, ...n.children.flatMap(until)]);
  const nodes = until(child);
  const got = nodes.filter(home).reduce((sum, n) => sum + coinsOf(n), 0n);
  // A refund can be on its way when its delivery is past the trace limit; the message itself is already on chain.
  const coming = nodes.filter((n) => !home(n) && (n.missing.limited > 0 || n.missing.pending > 0)).flatMap((n) => n.tx.outMessages.values().flatMap(({ info: m }) => (m.type === 'internal' && !m.bounced && m.dest.toString() === sender
    && !n.children.some((c) => c.tx.inMessage?.info.type === 'internal' && c.tx.inMessage.info.createdLt === m.createdLt) ? [m.value.coins] : []))).reduce((a, b) => a + b, 0n);
  const back = got + coming, share = `${units(back, 9)} of ${units(paid, 9)} GRAM`;
  const seen = { ...(got > 0n ? { returned: units(got, 9) } : {}), ...(coming > 0n ? { returning: units(coming, 9) } : {}) };
  // A prize or a swap in the same currency. It is not the money of this payment that came back.
  if (back > paid) return { verdict: 'landed', reason: `The recipient account accepted the coins. Later in the same trace more than was paid went to the sender, ${share}. That looks like a payout, but a refund can be a part of it.`, ...seen };
  if (paid > 0n && enough(back)) return { verdict: 'returned', reason: `The recipient contract accepted the coins and then sent them back to the sender, less fees: ${share}.${coming ? ' Not all of it was seen to arrive yet.' : ''}`, ...seen };
  // A small sum is usually money for fees that was not used, but the caller must see it.
  if (back > 0n) return { verdict: 'landed', reason: `The recipient account accepted the coins, and ${share} went back to the sender.${followed(child) ? '' : ` ${UNFOLLOWED}`}`, ...seen };
  return { verdict: 'landed', reason: `The recipient account accepted the message, so the coins were credited${followed(child) ? ' and nothing was returned.' : `. ${UNFOLLOWED}`}` };
}

function creditAmount(n: Node): bigint | null {
  if (opOf(n.tx.inMessage) !== OP.internalTransfer) return null;
  try {
    return n.tx.inMessage!.body.beginParse().skip(32 + 64).loadCoins();
  } catch {
    return null;
  }
}

const walk = (n: Node): Node[] => [n, ...n.children.flatMap(walk)];

const followed = (n: Node) => walk(n).every((x) => !x.missing.pending && !x.missing.limited);
const UNFOLLOWED = 'Not every later message could be followed, so a later return cannot be ruled out.';

/**
 * `wallet` is the transaction on the sender's token wallet; its child is the credit to the recipient's token wallet.
 * `expected` is the wallet address the token itself gives for the recipient.
 */
export function jettonVerdict(wallet: Node | undefined, parent: Node, expected: string): Judged & { credited?: bigint; /** What is back at the sender. */ back?: bigint } {
  if (!wallet) return unseen(parent, "Processing by the sender's token wallet");
  if (wallet.hop.outcome !== 'accepted') return { verdict: 'failed', reason: "The sender's token wallet rejected the transfer, so no tokens moved." };
  const credits = wallet.children.filter((c) => creditAmount(c) !== null);
  const credit = credits.find((c) => c.hop.account === expected) ?? credits[0];
  if (!credit && followed(wallet)) return { verdict: 'undetermined', reason: "The sender's token wallet accepted the request but sent no credit message that we recognise." };
  if (!credit) return unseen(wallet, "The credit to the recipient's token wallet");
  const credited = creditAmount(credit)!;
  if (credit.hop.account !== expected && (wallet.missing.limited || wallet.missing.pending)) return unseen(wallet, "The credit to the recipient's token wallet");
  if (credit.hop.account !== expected) return { verdict: 'failed', reason: `The tokens went to ${credit.hop.account}, which is not the recipient's token wallet.`, credited };
  if (credit.hop.outcome === 'returned') {
    const bounce = credit.children.find((n) => n.hop.account === wallet.hop.account), home = bounce?.hop.outcome === 'accepted' && !bounce.hop.compute.startsWith('skipped');
    return { verdict: 'returned', reason: `The recipient's token wallet rejected the credit, so the tokens ${home ? 'went back to the sender' : bounce ? "were sent back, but the sender's token wallet failed to process them. Look at that transaction" : 'are on their way back to the sender. Their arrival was not seen yet'}.`, credited, ...(home ? { back: credited } : {}) };
  }
  if (credit.hop.outcome === 'failed' || credit.hop.compute.startsWith('skipped')) {
    return { verdict: 'failed', reason: "The recipient's token wallet did not process the credit, so the tokens did not arrive.", credited };
  }
  // Credits to the token wallet of the sender. Stop there: what the sender does with them later is another payment.
  const home = (n: Node) => n !== credit && n.hop.account === wallet.hop.account && n.hop.outcome === 'accepted' && !n.hop.compute.startsWith('skipped') && creditAmount(n) !== null;
  const until = (n: Node): Node[] => (home(n) ? [n] : [n, ...n.children.flatMap(until)]);
  const back = until(credit).filter(home).reduce((s, n) => s + creditAmount(n)!, 0n);
  const rest = followed(credit) ? '' : ` ${UNFOLLOWED}`;
  if (back > 0n && back === credited) return { verdict: 'returned', reason: 'The recipient contract received the tokens and then sent the full amount back to the sender.', credited, back };
  if (back > 0n) return { verdict: 'landed', reason: back < credited ? `The recipient's token wallet was credited, and a part of the tokens then went back to the sender.${rest}` : `The recipient's token wallet was credited. Later in the same trace the sender got more of this token than was paid. That looks like a payout, but a refund can be a part of it.${rest}`, credited, back };
  return { verdict: 'landed', reason: `The recipient's token wallet was credited.${followed(credit) ? '' : ` ${UNFOLLOWED}`}`, credited };
}

export function overall(v: Verdict[], first: Pick<Hop, 'outcome'>): Verdict {
  if (v.length === 0) return first.outcome === 'accepted' ? 'undetermined' : 'failed';
  const kinds = new Set(v);
  if (kinds.size === 1) return v[0];
  if (kinds.has('pending')) return 'pending';
  if (kinds.has('undetermined')) return 'undetermined';
  return kinds.has('landed') ? 'partly_landed' : 'failed';
}
