import { encodePacked, keccak256, parseAbi, parseEventLogs, type PublicClient, type TransactionReceipt } from 'viem';
import { EVM, findTonAddress } from './chains';
import { InputError, UpstreamError } from './errors';
import { ABI, evm, isRevert, type Hex } from './evm';
import { plainLabel } from './num';
import { TOKENS } from './tokens';
import type { Answer } from './services';
import { lookup, older } from './verify';
import { readJson } from './web';

/**
 * "Sent" and "arrived" are two facts on two chains. A bridge transfer that succeeded on the first chain can still wait,
 * so this reads the message in the first transaction and then asks the contract on the second chain if it was used.
 */
const NAMES: [string, RegExp][] = [
  ['arbitrum', /\b(arbitrum(?! nova)( one)?|arb)\b/i], ['optimism', /\b(optimism|op mainnet|op)\b/i], ['polygon', /\b(polygon(?! zkevm)( pos)?|matic)\b/i], ['bsc', /\b(bsc|bnb( smart)? chain|bnb|binance smart chain)\b/i],
  ['avalanche', /\b(avalanche( c-chain)?|avax)\b/i], ['base', /\bbase\b(?! fee)/i], ['ethereum', /\b(ethereum|eth mainnet|mainnet|l1)\b/i], ['ton', /\b(ton|the open network)\b/i],
];
/** The chains that a text names, in the order of the text. "OP Mainnet" is one chain, not two. */
export function chainsIn(text: string): string[] {
  let rest = text;
  const at: [number, string][] = [];
  for (const [chain, re] of NAMES) rest = rest.replace(new RegExp(re.source, 'gi'), (m, ...a) => { at.push([a.find((x) => typeof x === 'number') as number, chain]); return ' '.repeat(m.length); });
  return [...new Set(at.sort((a, b) => a[0] - b[0]).map(([, c]) => c))];
}
/** Only words that give a direction make a route: "Base, Ethereum" can be any order. */
export function routeIn(text: string): [string, string] | null {
  const cut = /^(.*?)(?:\bto\b|->|→|=>|\binto\b)(.*)$/is.exec(text);
  const a = cut ? chainsIn(cut[1]!).at(-1) : undefined, b = cut ? chainsIn(cut[2]!)[0] : undefined;
  return a && b && a !== b ? [a, b] : null;
}
const TEST_NETWORK = /\b(testnet|sepolia|goerli|holesky|hoodi|amoy|fuji)\b/i;

const ENDPOINT = '0x1a44076050125825900e736c501f859c50fE728c' as const; // LayerZero v2, the same on every chain here
const EID: Record<number, string> = { 30101: 'ethereum', 30102: 'bsc', 30106: 'avalanche', 30109: 'polygon', 30110: 'arbitrum', 30111: 'optimism', 30184: 'base', 30343: 'ton' };
const CCTP2 = '0x81D40F21F12A8F0E3252Bccb954D722d4c464B64' as const;
const CCTP1: Record<string, Hex> = { ethereum: '0x0a992d191DEeC32aFe36203Ad87D7d289a738F81', avalanche: '0x8186359aF5F57FbB40c6b14A588d2A59C0C29880', optimism: '0x4D41f22c5a0e5c74090899E5a8Fb597a8842b3e8', arbitrum: '0xC30362313FBBA5cf9163F0bb16a0e01f01A896ca', base: '0xAD09780d193884d503182aD4588450C416D6F9D4', polygon: '0xF3be9355363857F3e001be68856A2f96b4C39Ba9' };
const BRIDGE1 = parseAbi(['event MessageReceived(address indexed caller, uint32 sourceDomain, uint64 indexed nonce, bytes32 sender, bytes messageBody)']);
const DOMAIN = ['ethereum', 'avalanche', 'optimism', 'arbitrum', null, null, 'base', 'polygon'];
const BRIDGE = parseAbi([
  'event PacketSent(bytes encodedPayload, bytes options, address sendLibrary)',
  'event PacketDelivered((uint32 srcEid, bytes32 sender, uint64 nonce) origin, address receiver)',
  'event MessageSent(bytes message)',
  'event MessageReceived(address indexed caller, uint32 sourceDomain, bytes32 indexed nonce, bytes32 sender, uint32 indexed finalityThresholdExecuted, bytes messageBody)',
  'function inboundPayloadHash(address receiver, uint32 srcEid, bytes32 sender, uint64 nonce) view returns (bytes32)',
  'function lazyInboundNonce(address receiver, uint32 srcEid, bytes32 sender) view returns (uint64)',
  'function usedNonces(bytes32) view returns (uint256)',
]);

export type Packet = { nonce: bigint; from: number; sender: Hex; to: number; receiver: Hex; guid: Hex };
const cut = (hex: string, from: number, size: number) => `0x${hex.slice(2 + from * 2, 2 + (from + size) * 2)}` as Hex;
/** version 1, nonce 8, source 4, sender 32, destination 4, receiver 32, guid 32, then the message. */
export function packet(payload: Hex): Packet | null {
  if (payload.length < 2 + 113 * 2 || cut(payload, 0, 1) !== '0x01') return null;
  return { nonce: BigInt(cut(payload, 1, 8)), from: Number(cut(payload, 9, 4)), sender: cut(payload, 13, 32), to: Number(cut(payload, 45, 4)), receiver: cut(payload, 49, 32), guid: cut(payload, 81, 32) };
}
/** version 4, source 4, destination 4, then the nonce: 8 bytes in version 0 and 32 bytes, still empty, in version 1. */
export function circle(message: Hex): { version: number; from: number; to: number; nonce: bigint } | null {
  if (message.length < 2 + 20 * 2) return null;
  const version = Number(cut(message, 0, 4));
  return version > 1 ? null : { version, from: Number(cut(message, 4, 4)), to: Number(cut(message, 8, 4)), nonce: BigInt(cut(message, 12, 8)) };
}

type Leg = { bridge: string; to: string; state: 'arrived' | 'waiting' | 'ready' | 'counted' | 'not_read'; id: string; text: string };
const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/** The transaction that used the packet, found near the time of the first one. `null` when it is not in that window or no node reads so far back. */
async function delivery(p: Packet, to: string, receiver: Hex, sentAt: number): Promise<Hex | null> {
  for (const url of [undefined, EVM[to]!.archive]) {
    try {
      const client = evm(to, url), now = await client.getBlock();
      const time = async (n: bigint) => Number((await client.getBlock({ blockNumber: n })).timestamp);
      // Blocks come at an even pace, so two steps of a straight line land close to the wanted second.
      let hi = now.number, hiAt = Number(now.timestamp), lo = hi - 5000n, loAt = await time(lo), pace = (hiAt - loAt) / 5000;
      const back = (sec: number) => BigInt(Math.max(0, Math.round(sec / pace)));
      for (let i = 0; i < 2 && hiAt - sentAt > 600; i++) { hi = hi - back(hiAt - sentAt); hiAt = await time(hi); }
      const start = hi - back(hiAt - sentAt + 60), end = start + back(1500);
      const logs = await client.getLogs({ address: ENDPOINT, event: BRIDGE[1], fromBlock: start, toBlock: end > now.number ? now.number : end });
      const hit = logs.find(({ args: a }) => a.origin!.srcEid === p.from && a.origin!.nonce === p.nonce && same(a.origin!.sender, p.sender) && same(a.receiver!, receiver));
      return hit?.transactionHash ?? null;
    } catch { /* the next node */ }
  }
  return null;
}

async function arrival(p: Packet, sentAt: number): Promise<Leg> {
  const to = EID[p.to] ?? `network ${p.to}`, base = { bridge: 'LayerZero v2', to, id: p.guid };
  if (!EVM[to]) return { ...base, state: 'not_read', text: `The LayerZero message ${p.nonce} to ${to} was sent. This service cannot read the arrival on ${to}` };
  const client = evm(to), receiver = `0x${p.receiver.slice(-40)}` as Hex, at = { address: ENDPOINT, abi: BRIDGE } as const;
  // Ask the counter last: a delivery between the two reads then shows as "arrived" and never as "waiting" with a used counter.
  const held = await client.readContract({ ...at, functionName: 'inboundPayloadHash', args: [receiver, p.from, p.sender, p.nonce] });
  const done = await client.readContract({ ...at, functionName: 'lazyInboundNonce', args: [receiver, p.from, p.sender] });
  if (/^0xf{64}$/i.test(held)) return { ...base, state: 'ready', text: `The receiving contract on ${to} has blocked LayerZero message ${p.nonce}, so it has not arrived` };
  if (!/^0x0*$/.test(held)) return { ...base, state: 'ready', text: `The LayerZero message ${p.nonce} is confirmed on ${to}, but nobody has executed it there yet, so it has not arrived` };
  if (done >= p.nonce) {
    const used = await delivery(p, to, receiver, sentAt);
    if (used) return { ...base, state: 'arrived', text: `LayerZero message ${p.nonce} was used on ${to} in the transaction ${used}` };
  }
  if (done >= p.nonce) return { ...base, state: 'counted', text: `The LayerZero contract on ${to} counts message ${p.nonce} as done, so it very likely arrived. A receiving contract can also skip a message, and the transaction that used this one was not found here` };
  return { ...base, state: 'waiting', text: `The LayerZero message ${p.nonce} has not reached ${to} yet` };
}

async function usdc(m: NonNullable<ReturnType<typeof circle>>, hash: Hex, index: number): Promise<Leg> {
  const to = DOMAIN[m.to] ?? `network ${m.to}`, base = { bridge: `CCTP v${m.version + 1}`, to };
  const contract = m.version === 1 ? CCTP2 : CCTP1[to];
  if (!EVM[to] || !contract) return { ...base, id: String(m.nonce), state: 'not_read', text: `Circle's CCTP message to ${to} was sent. This service cannot read the arrival on ${to}` };
  let key = keccak256(encodePacked(['uint32', 'uint64'], [m.from, m.nonce]));
  if (m.version === 1) { // Circle gives the number of a version 2 message when it signs it, so the chain alone does not know it
    const signed = await readJson<string[]>(`https://iris-api.circle.com/v2/messages/${m.from}?transactionHash=${hash}`, 15_000, (b) => (Array.isArray(b?.messages) ? b.messages : []).map((x: any) => (x?.status === 'complete' ? String(x.eventNonce ?? '') : ''))).catch((e) => { if (e instanceof InputError) return [] as string[]; throw e; });
    const got = signed[index] ?? '';
    if (!/^0x[0-9a-f]{64}$/i.test(got)) return { ...base, id: hash, state: 'waiting', text: `Circle has not signed the CCTP message to ${to} yet, so it cannot have arrived` };
    key = got as Hex;
  }
  const used = await evm(to).readContract({ address: contract, abi: BRIDGE, functionName: 'usedNonces', args: [key] });
  return { ...base, id: key, state: used > 0n ? 'arrived' : 'waiting', text: used > 0n ? `Circle's CCTP message was used on ${to}, the step that makes the USDC of a transfer there` : `Circle's CCTP message has not been used on ${to}, so USDC that it carries has left the first chain and has not arrived` };
}

const meta = () => ({ source: 'contracts on both chains, read from public nodes', as_of: new Date().toISOString() });
const out = (status: string, consistent: boolean | null, address: string, chains: string[], answer: string, more: object = {}): Answer => ({ status, consistent, address, chains, ...more, ...meta(), summary: answer, answer });

async function find(hash: string, chains: string[]) {
  const ask = async (c: string) => {
    const near = await lookup(evm(c, undefined, true), `0x${hash}` as Hex).catch(() => null);
    if (near?.tx && near.receipt) return { c, receipt: near.receipt as TransactionReceipt };
    const old = await older(c, `0x${hash}` as Hex);
    if (!near && !old) throw new UpstreamError(`no node of ${c} answered`);
    const receipt = (old?.receipt ?? near?.receipt ?? null) as TransactionReceipt | null;
    return receipt ? { c, receipt } : old?.tx || near?.tx ? { c, receipt: null } : null;
  };
  const named = chains.filter((c) => EVM[c]);
  const all = await Promise.allSettled((named.length ? named : Object.keys(EVM)).map(ask));
  const hit = all.flatMap((r) => (r.status === 'fulfilled' && r.value ? [r.value] : []))[0];
  if (!hit && all.some((r) => r.status === 'rejected')) throw new UpstreamError('not every chain answered');
  return hit ?? null;
}

async function transfer(hash: string, chains: string[], route: [string, string] | null): Promise<Answer> {
  const id = `0x${hash}`, hit = await find(hash, chains);
  // The hash of a block looks like the hash of a transaction.
  const made = hit ? null : (await Promise.all(chains.filter((c) => EVM[c]).slice(0, 3).map(async (c) => { const b = await evm(c).getBlock({ blockHash: id as Hex }).catch(() => null); return b && { c, b }; }))).find((x) => x);
  if (made) return out('undetermined', null, id, chains, `Not a transfer: ${id} is the hash of a block, ${made.c} block ${made.b.number}, made at ${new Date(Number(made.b.timestamp) * 1000).toISOString()} with ${made.b.transactions.length} transactions. A block proves no arrival on another chain. Send the hash of the transaction itself.`);
  if (!hit) return out('not_found', null, id, chains, `No transaction ${id} was found on ${chains.filter((c) => EVM[c]).join(' or ') || 'any of the seven EVM chains read here'}. Without the first transaction nothing can be said about an arrival. The hash can be from another chain, or it can be the number that a bridge site gives to a transfer.`);
  const { c: from, receipt } = hit, sentAt = async () => { const read = (u?: string) => evm(from, u).getBlock({ blockNumber: receipt!.blockNumber }); return Number((await read().catch(() => read(EVM[from]!.archive))).timestamp); };
  if (!receipt) return out('pending', false, id, chains, `The transaction ${id} is not in a block on ${from} yet, so nothing has left ${from}.`);
  if (receipt.status !== 'success') return out('failed_on_source', false, id, [from, ...chains.filter((c) => c !== from)], `The transaction ${id} failed on ${from}. Nothing was sent to another chain.`);
  const logs = receipt.logs;
  const landed = parseEventLogs({ abi: BRIDGE, eventName: 'PacketDelivered', logs }).filter((l) => same(l.address, ENDPOINT));
  const packets = parseEventLogs({ abi: BRIDGE, eventName: 'PacketSent', logs }).filter((l) => same(l.address, ENDPOINT)).flatMap((l) => { const p = packet(l.args.encodedPayload); return p ? [p] : []; });
  const circles = parseEventLogs({ abi: BRIDGE, eventName: 'MessageSent', logs }).filter((l) => same(l.address, CCTP2) || same(l.address, CCTP1[from] ?? '')).flatMap((l) => { const m = circle(l.args.message); return m && same(l.address, m.version === 1 ? CCTP2 : CCTP1[from]!) ? [m] : []; });
  const arrivedFrom = (s: string, what: string) => (route && (route[1] !== from || (s !== 'another chain' && route[0] !== s))
    ? out('other_route', false, id, [s, from], `No: this transaction is an arrival on ${from} from ${s}, not a transfer from ${route[0]} to ${route[1]}. The transaction ${id} ${what}.`)
    : route && s === 'another chain' ? out('undetermined', null, id, [from], `The transaction ${id} on ${from} ${what}, a chain that this service cannot name. So the start on ${route[0]} is not confirmed.`)
    : out('arrived', true, id, [s, from], `This is the arrival itself: the transaction ${id} on ${from} ${what}.`));
  if (!packets.length && !circles.length) {
    if (landed.length) { const s = EID[landed[0]!.args.origin.srcEid] ?? 'another chain'; return arrivedFrom(s, `delivered LayerZero message ${landed[0]!.args.origin.nonce} from ${s}`); }
    const made = parseEventLogs({ abi: BRIDGE, eventName: 'MessageReceived', logs }).filter((l) => same(l.address, CCTP2))[0] ?? parseEventLogs({ abi: BRIDGE1, eventName: 'MessageReceived', logs }).filter((l) => same(l.address, CCTP1[from] ?? ''))[0];
    if (made) { const s = DOMAIN[made.args.sourceDomain] ?? 'another chain'; return arrivedFrom(s, `used a Circle CCTP message from ${s}`); }
    return out('no_message_found', null, id, [from, ...chains.filter((c) => c !== from)], `The transaction ${id} succeeded on ${from}, but that is only the first half. It holds no LayerZero v2 or Circle CCTP message, the two bridges that can be followed here, so its arrival on another chain is not confirmed. Look at the receiving address on the other chain.`);
  }
  if (packets.length + circles.length > 4) throw new InputError('This transaction sends more than four messages. Ask about one transfer at a time.');
  const sent = packets.length ? await sentAt() : 0;
  const legs = await Promise.all([...packets.map((p) => arrival(p, sent)), ...circles.map((m, i) => usdc(m, id as Hex, circles.slice(0, i).filter((x) => x.version === m.version).length))]);
  const to = [...new Set(legs.map((l) => l.to))], asked = chains.filter((c) => c !== from), wrong = route ? route[0] !== from || !to.includes(route[1]) : asked.length > 0 && !to.some((c) => asked.includes(c));
  const all = legs.every((l) => l.state === 'arrived'), late = legs.some((l) => l.state === 'waiting' || l.state === 'ready');
  const status = wrong ? 'other_destination' : late ? 'sent_not_arrived' : all ? 'arrived' : 'sent_not_checked';
  return out(status, wrong || late ? false : all ? true : null, id, [from, ...to], `${wrong ? `No: this transfer goes from ${from} to ${to.join(' and ')}, not ${route ? `from ${route[0]} to ${route[1]}` : `to ${asked.join(' or ')}`}. ` : late ? `Not yet: sent from ${from}, but not arrived. ` : all ? `Yes: sent from ${from} and arrived. ` : `Sent from ${from}, arrival not confirmed. `}${legs.map((l) => l.text).join('. ')}. The first transaction ${id} succeeded in block ${receipt.blockNumber}.${all && !wrong ? ' This shows that the message was used on the other chain. A receiving contract can still hold the coins or forward them, so check the final address for a large amount.' : ''}`, { messages: legs.map(({ text: _, ...l }) => l) });
}

/** "Is Ethereum block N final?" */
async function settled(block: bigint, chains: string[], text: string): Promise<Answer> {
  const c = chains.find((x) => EVM[x]) ?? (/\b(?:eth|ethereum|mainnet)\b/i.test(text) ? 'ethereum' : null);
  if (!c) return out('undetermined', null, `block ${block}`, chains, `Not checked: the question names no chain that we read, so we cannot say if its block ${block} is final. We read Ethereum, Base, Arbitrum, Optimism, Polygon, BNB Chain and Avalanche.`);
  const client = evm(c);
  const [last, final, b] = await Promise.all([client.getBlock({ blockTag: 'latest' }), client.getBlock({ blockTag: 'finalized' }), client.getBlock({ blockNumber: block }).catch(() => client === null ? null : evm(c, EVM[c]!.archive).getBlock({ blockNumber: block }).catch(() => null))]);
  if (!last.number || !final.number) throw new UpstreamError(`${c} head not read`);
  if (block > last.number) return out('not_found', false, `block ${block}`, [c], `No: ${c} has no block ${block} yet. The latest block is ${last.number}, and the last final one is ${final.number}.`);
  if (!b) throw new UpstreamError(`${c} block ${block} not read`);
  const ok = block <= final.number, time = b ? ` It was made at ${new Date(Number(b.timestamp) * 1000).toISOString()} and has the hash ${b.hash}.` : '';
  return out(ok ? 'final' : 'not_final', ok, `block ${block}`, [c], ok ? `Yes: ${c} block ${block} is final. The last final block is ${final.number}, ${final.number - block} after it.${time}` : `Not yet: ${c} block ${block} exists, but the last final block is ${final.number}, ${block - final.number} before it.${time} It can still be replaced in rare cases.`);
}

/** A claim such as "the state root of Arbitrum block N is X". */
async function header(block: bigint, claims: Hex[], text: string, chains: string[]): Promise<Answer> {
  const named = chains.filter((c) => EVM[c]);
  if (!named.length) throw new InputError('Name the chain of the block.');
  // Only the chain itself decides. Another chain can have a block of the same number, so every named chain is read.
  const seen = await Promise.all(named.slice(0, 3).map(async (c) => {
    const read = (u?: string) => evm(c, u).getBlock({ blockNumber: block });
    const b = await read().catch(() => read(EVM[c]!.archive)).catch((e) => { if (/could not be found|not found/i.test(String(e))) return null; throw new UpstreamError(`${c} block not read`); });
    return { c, b };
  }));
  const FIELD = { 'block hash': 'hash', 'state root': 'stateRoot', 'receipts root': 'receiptsRoot', 'transactions root': 'transactionsRoot', 'parent hash': 'parentHash' } as const;
  type Field = keyof typeof FIELD;
  const said: Field | null = /state[- ]?root/i.test(text) ? 'state root' : /receipts?[- ]?(trie )?root/i.test(text) ? 'receipts root' : /transactions?[- ]?(trie )?root/i.test(text) ? 'transactions root' : /parent[- ]?hash/i.test(text) ? 'parent hash' : /\b(block|header)\b[^.]{0,40}\bhash|hash[^.]{0,40}\b(block|header)\b/i.test(text) ? 'block hash' : null;
  const live = seen.filter((s) => s.b);
  if (!live.length) return out('not_found', null, `block ${block}`, named, `No block ${block} was found on ${named.join(' or ')}, so the value cannot be compared.`);
  const fields = said ? [said] : (Object.keys(FIELD) as Field[]);
  const hits = claims.flatMap((claim) => live.flatMap(({ c, b }) => fields.filter((f) => same(String(b![FIELD[f]] ?? ''), claim)).map((f) => ({ c, f, claim }))));
  const truth = live.map(({ c, b }) => `${c} block ${block} has ${said ? `the ${said} ${b![FIELD[said]]}` : `the hash ${b!.hash} and the state root ${b!.stateRoot}`}`).join('; ');
  // "Do both chains have this hash?" needs every chain. Without such a word the value belongs to one of them.
  const both = named.length > 1 && /\b(both|same|each|every|identical|equal)\b/i.test(text);
  const ok = claims.every((x) => (both ? named.every((c) => hits.some((h) => h.claim === x && h.c === c)) : hits.some((h) => h.claim === x)));
  const apart = live.filter(({ c }) => !hits.some((h) => h.c === c)).map(({ c }) => c);
  return out(ok ? 'match' : 'mismatch', ok, `block ${block}`, named, ok ? `Yes, it matches: ${hits.map((h) => `${h.claim} is the ${h.f} of ${h.c} block ${block}`).join('; ')}.${apart.length ? ` It is not the value of ${apart.join(' or ')} block ${block}: every chain has its own blocks.` : ''} This compares the value with what a public node of that chain says. It does not check a proof.` : `No, it does not match: ${truth}. ${claims.length > 1 ? 'At least one of the values that were sent is another one' : `The value that was sent is ${claims[0]}`}. Refuse it.`);
}

/** A header value without its block number. A block hash finds its block, a root alone does not. */
async function byHash(value: Hex, text: string, chains: string[]): Promise<Answer> {
  const named = chains.filter((c) => EVM[c]);
  const asked = await Promise.allSettled((named.length ? named.slice(0, 3) : ['ethereum']).map(async (c) => {
    const read = (u?: string) => evm(c, u).getBlock({ blockHash: value });
    const b = await read().catch(() => read(EVM[c]!.archive)).catch((e) => { if (/could not be found|not found/i.test(String(e))) return null; throw new UpstreamError(`${c} block not read`); });
    return b && { c, b };
  }));
  const both = named.length > 1 && /\b(both|same|each|every|identical|equal)\b/i.test(text), root = /\broots?\b/i.test(text) && !/\b(block|header) ?hash\b/i.test(text);
  const hit = asked.flatMap((r) => (r.status === 'fulfilled' && r.value ? [r.value] : []))[0];
  if (!hit && asked.some((r) => r.status === 'rejected')) throw new UpstreamError('not every chain answered');
  if (hit && root) return out('mismatch', false, value, named, `No: ${value} is a block hash, not a root. It is the hash of ${hit.c} block ${hit.b.number}, whose state root is ${hit.b.stateRoot} and whose receipts root is ${hit.b.receiptsRoot}.`);
  if (hit && both) return out('mismatch', false, value, named, `No, not on every chain: ${value} is the hash of ${hit.c} block ${hit.b.number}. Every chain has its own blocks, so two chains do not share a block hash.`);
  if (hit) return out('match', true, value, named, `Yes: ${value} is the hash of a real block, ${hit.c} block ${hit.b.number}. Its state root is ${hit.b.stateRoot} and its receipts root is ${hit.b.receiptsRoot}. This compares the value with what a public node of ${hit.c} says. A copy of it on another chain has to hold exactly this value.`);
  return out('undetermined', null, value, named, `Not confirmed: no block with the hash ${value} was found on ${named.join(' or ') || 'ethereum'}. ${/root/i.test(text) ? 'A state root or receipts root does not lead to its block, so send the block number with it. ' : ''}A public node can also drop a block that was replaced. Do not accept the value until the block number and the chain are known.`);
}

type Spot = { chain: string; contract: boolean; code: string | null; symbol: string | null; name: string | null; decimals: number | null };
async function spot(chain: string, address: Hex): Promise<Spot> {
  const client: PublicClient = evm(chain);
  const code = await client.getCode({ address });
  if (!code || code === '0x' || code.startsWith('0xef0100')) return { chain, contract: false, code: null, symbol: null, name: null, decimals: null };
  const read = <T>(p: Promise<T>) => p.catch((e) => { if (isRevert(e)) return null; throw e; });
  const NAME = parseAbi(['function name() view returns (string)']);
  const [symbol, name, decimals] = await Promise.all([read(client.readContract({ address, abi: ABI, functionName: 'symbol' })), read(client.readContract({ address, abi: NAME, functionName: 'name' })), read(client.readContract({ address, abi: ABI, functionName: 'decimals' }))]);
  return { chain, contract: true, code: keccak256(code), symbol: symbol === null ? null : plainLabel(symbol), name: name === null ? null : plainLabel(name), decimals };
}
const words = (s: Spot) => (!s.contract ? `no contract on ${s.chain}` : `${s.symbol ? `the token ${s.name ?? s.symbol} (${s.symbol}${s.decimals === null ? '' : `, ${s.decimals} decimals`})` : 'a contract that is not a token'} on ${s.chain}`);

async function addresses(list: Hex[], chains: string[]): Promise<Answer> {
  const named = chains.filter((c) => EVM[c]);
  if (list.length > 1) {
    if (list.length > 3) throw new InputError('Send three addresses at most.');
    if (named.length > 3) throw new InputError('Name three chains at most.');
    const rows = await Promise.all(list.map(async (a) => ({ a, at: (await Promise.all((named.length ? named : ['ethereum']).map((c) => spot(c, a)))).filter((s) => s.contract) })));
    return out('compared', null, list.join(', '), named, `${rows.map((r) => `${r.a} is ${r.at.map(words).join(' and ') || `no contract on ${named.join(' or ') || 'ethereum'}`}`).join('. ')}. These are different contracts. Two tokens with the same or a similar name are not the same coin: one can be the issuer's own and the other a bridged copy that only its bridge redeems. Compare each address with the list that the issuer publishes.`);
  }
  if (named.length === 1) { const s = await spot(named[0]!, list[0]!); return out(s.contract ? 'contract_found' : 'no_contract', s.contract, list[0]!, named, s.contract ? `Yes: ${list[0]} is ${words(s)}. Its code can differ from the one at the same address on another chain, so name a second chain to compare.` : `No: ${list[0]} has no contract on ${named[0]}. It can be a normal wallet there, or the contract is on another chain only. Coins sent to it on this chain can be lost.`); }
  if (named.length < 2) throw new InputError('Name two chains to compare an address on them.');
  const at = await Promise.all(named.map((c) => spot(c, list[0]!)));
  const live = at.filter((s) => s.contract);
  if (!live.length) return out('no_contract', null, list[0]!, named, `${list[0]} has no contract on ${named.join(' or ')}. It can be a normal wallet: the same key gives the same address on every one of these chains, but each chain keeps its own balance.`);
  if (live.length < at.length) return out('missing_on_a_chain', false, list[0]!, named, `Not the same on every chain: ${at.map(words).join('; ')}. Coins sent to this address on a chain where the contract does not exist can be lost.`);
  const sameCode = new Set(live.map((s) => s.code)).size === 1, sameToken = new Set(live.map((s) => `${s.symbol} ${s.decimals}`)).size === 1;
  const plain = live.every((s) => !s.symbol); // two programs without a name can be the same source with other settings built in
  return out(sameCode && sameToken ? 'same_contract' : plain ? 'other_code' : sameToken ? 'same_token_other_code' : 'different', sameCode && sameToken ? true : sameToken ? null : false, list[0]!, named, `${sameCode && sameToken ? 'The same code runs' : plain ? 'The code is not the same, which can also come from settings that are built into it, for contracts' : sameToken ? 'The token names agree, but the code is not the same,' : 'Different contracts are'} at ${list[0]}: ${live.map(words).join('; ')}. A name in a contract is written by its maker, and the same address does not make the coins on two chains one and the same.`);
}

/** "Is USDC the same contract on Ethereum and Polygon?" names a token and no address. */
export function sameToken(text: string): Answer | null {
  const chains = chainsIn(text), names = [...new Set(Object.values(TOKENS).flatMap((t) => Object.keys(t)))], hit = names.filter((n) => new RegExp(`(?<![\\w.])${n}(?![\\w.]\\w|\\w)`, 'i').test(text) && n !== 'ETH' && n !== 'NOT'), token = hit.length === 1 ? hit[0]! : null;
  if (!token || chains.length !== 2 || !/\b(?:same|identical|differ\w*|equal)\b/i.test(text)) return null;
  const at = chains.map((c) => TOKENS[c]?.[token] ?? null); if (at.some((x) => !x)) return null;
  const same = at[0]!.toLowerCase() === at[1]!.toLowerCase(); return { status: same ? 'same_address' : 'other_address', same_contract: same ? null : false, token, addresses: Object.fromEntries(chains.map((c, i) => [c, at[i]])), source: 'our list of token contracts, taken from the issuers', as_of: new Date().toISOString(), answer: `${same ? `The address is the same on both chains, but each chain holds its own contract` : `${/\b(?:differ\w*)\b/i.test(text) && !/\b(?:same|identical|equal)\b/i.test(text) ? 'Yes' : 'No'}, they are two contracts`}: ${token} is ${at[0]} on ${chains[0]} and ${at[1]} on ${chains[1]}. A balance on one chain does not exist on the other, so move it with a bridge or an exchange, and never send to an address that you know only from the other chain.` };
}
type Claim = { c: string; n: bigint; hash: Hex | null };
/** "arbitrum #534861897=0xa3...; base #72596862=0xd4...", or two bare block numbers with a route of two chains. Null when the text has anything else. */
export function blockClaims(reference: string, chains: string): Claim[] | null {
  const parts = reference.split(/[;,\n]+(?!\d{3}(?!\d))/).map((x) => x.trim()).filter(Boolean); if (!parts.length || parts.length > 4) return null;
  const named = parts.map((x) => { const m = /^(.*?)(?:\bblock)?\s*#\s*(\d{1,12})\s*[=:]\s*(0x[0-9a-f]{64})$/i.exec(x), on = m ? chainsIn(m[1]!) : []; return m && on.length === 1 && EVM[on[0]!] ? { c: on[0]!, n: BigInt(m[2]!), hash: m[3]!.toLowerCase() as Hex } : null; });
  if (named.every((x) => x)) return named as Claim[];
  const way = routeIn(chains); return way && way.every((c) => EVM[c]) && parts.length === 2 && parts.every((x) => /^#?\d{5,12}$/.test(x)) ? parts.map((x, i) => ({ c: way[i]!, n: BigInt(x.replace('#', '')), hash: null })) : null;
}
/** Blocks of several chains, each read on its own chain. */
async function blocksOn(claims: Claim[], text: string): Promise<Answer> {
  const seen = await Promise.all(claims.map(async (k) => {
    const read = (u?: string) => evm(k.c, u).getBlock({ blockNumber: k.n });
    return { ...k, b: await read().catch(() => read(EVM[k.c]!.archive)).catch((e) => { if (/could not be found|not found/i.test(String(e))) return null; throw new UpstreamError(`${k.c} block not read`); }) };
  }));
  const names = (k: typeof seen[0]) => (!k.b ? 'no such block' : !k.hash ? 'exists' : k.b.hash === k.hash ? 'block hash' : k.b.stateRoot === k.hash ? 'state root' : k.b.receiptsRoot === k.hash ? 'receipts root' : k.b.transactionsRoot === k.hash ? 'transactions root' : k.b.parentHash === k.hash ? 'parent hash' : k.b.withdrawalsRoot === k.hash ? 'withdrawals root' : 'no match');
  const want = /\bstate[- ]?root/i.test(text) ? 'state root' : /\breceipts?[- ]?root/i.test(text) ? 'receipts root' : /\btransactions?[- ]?root/i.test(text) ? 'transactions root' : /\bwithdrawals?[- ]?root/i.test(text) ? 'withdrawals root' : /\bparent[- ]?hash/i.test(text) ? 'parent hash' : /\bblock[- ]?hash/i.test(text) ? 'block hash' : null;
  const rows = seen.map((k) => ({ k, is: names(k) })), bad = rows.filter((r) => /^no /.test(r.is)), roots = want === 'state root' && new Set(claims.map((k) => k.c)).size > 1 && seen.every((k) => k.b) && new Set(seen.map((k) => k.b!.stateRoot)).size === seen.length, told = claims.every((k) => k.hash);
  const each = rows.map(({ k, is }) => (!k.b ? `${k.c} has no block ${k.n} that a public node can read` : `${k.c} block ${k.n} was made at ${new Date(Number(k.b.timestamp) * 1000).toISOString()}, with the hash ${k.b.hash} and the state root ${k.b.stateRoot}${!k.hash ? '' : is === 'no match' ? `, so ${k.hash} is none of its hashes or roots` : `, and your value is its ${is}`}`)).join('. ');
  const other = want && told ? rows.filter((r) => !/^no /.test(r.is) && r.is !== want) : [], ok = bad.length || other.length ? false : told && !roots ? true : null, first = roots ? `No, the two state roots do not match, and they never should: each chain keeps its own accounts, so each has its own root. ${told ? (bad.length ? 'Not every value that you list fits its block either. ' : `Each value that you list does belong to its block${rows.every((r) => r.is === 'block hash') ? ', but as the block hash and not as the state root' : ''}. `) : ''}` : told ? (bad.length ? `No: ${bad.length} of ${rows.length} values ${bad.length === 1 ? 'does' : 'do'} not fit. ` : other.length ? `No: ${other.length === 1 && rows.length === 1 ? 'the value belongs' : `${other.length} of ${rows.length} values belong`} to the block, but not as its ${want}. ` : `Yes: ${rows.length === 1 ? 'the value fits' : `each of the ${rows.length} values fits`} its block. `) : `${bad.length ? 'Not comparable: not every block was found. ' : ''}We read the two numbers as block numbers, in the order of the chains. `;
  return out(roots ? 'mismatch' : ok === true ? 'match' : ok === false ? 'mismatch' : 'undetermined', roots ? false : ok, claims.map((k) => `${k.c} ${k.n}`).join(', '), [...new Set(claims.map((k) => k.c))], `${first}${each}. A block on one chain proves no transfer to the other: for that, send the hash of the first transaction.`);
}
export async function crossing(q: { reference: string; chains: string; question?: string }): Promise<Answer> {
  if (!q.reference.trim() && q.question) { const a = sameToken(q.question); if (a) return a; }
  const text = `${q.reference} ${q.chains}`.trim();
  if (!q.reference.trim()) throw new InputError('Give "reference": a transaction hash, or an address to compare on two chains.');
  if (text.length > 4000) throw new InputError('"reference" is too long.');
  if (TEST_NETWORK.test(text)) throw new InputError('Test networks are not read here.');
  const claims = blockClaims(q.reference, q.chains); if (claims) return blocksOn(claims, `${text} ${q.question ?? ''}`);
  const listed = chainsIn(q.chains), chains = listed.length ? [...new Set([...listed, ...chainsIn(q.reference)])] : chainsIn(q.reference);
  const hashes = [...new Set((text.match(/(?<![0-9a-zA-Z])(?:0x)?[0-9a-fA-F]{64}(?![0-9a-zA-Z])/g) ?? []).map((h) => h.replace(/^0x/, '').toLowerCase()))];
  const block = /\bblock(?:\s+(?:number|height|no\.?))?\s*#?\s*(\d{1,3}(?:,\d{3})+|\d{1,12})\b/i.exec(text)?.[1]?.replace(/,/g, '');
  if (hashes.length && block) return header(BigInt(block), hashes.slice(0, 3).map((h) => `0x${h}` as Hex), text, chains);
  if (hashes.length && /\b(header|block ?hash|state[- ]?root|receipts?[- ]?(trie )?root)\b/i.test(text) && !/\b(tx|transaction hash)\b/i.test(text)) return byHash(`0x${hashes[0]}` as Hex, text, chains);
  if (!hashes.length && block && /\bfinal(?:i[sz]ed|ity)?\b/i.test(text) && !/0x[0-9a-f]{40}/i.test(text)) return settled(BigInt(block), chains, text);
  if (hashes.length) return transfer(hashes[0]!, chains, routeIn(q.chains) ?? routeIn(q.reference));
  const list = [...new Set((text.match(/0x[0-9a-fA-F]{40}(?![0-9a-fA-F])/g) ?? []).map((a) => a.toLowerCase()))] as Hex[];
  if (list.length) return addresses(list, chains);
  if (findTonAddress(text)) return out('undetermined', null, findTonAddress(text)!, chains, 'A TON address exists only on TON, so there is no state on another chain to compare. To see if a payment arrived on TON, use TON Landing Check with the transaction.');
  return out('undetermined', null, q.reference.trim().slice(0, 120), chains, 'Not checked: there is no transaction hash and no address here. Nobody can say that a transfer arrived without one. Send the hash of the first transaction and the two chains. A bridge site that shows "success" often means the first chain only.');
}
