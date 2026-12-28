import { plainLabel } from './num';
import { Address, beginCell, Cell, Dictionary, parseTuple, serializeTuple, TupleReader, type TupleItem } from '@ton/core';
import { LiteClient, LiteSingleEngine } from 'ton-lite-client';
import servers from './liteservers.json';
import { InputError, UpstreamError } from './errors';

const CONNECT_MS = 4000;
const CALL_MS = 12000;
/** No new node is tried after this, so a caller waits half a minute at most. */
const RETRY_MS = 14000;

/** A get method that ran and failed, as opposed to a node we could not reach. */
export class MethodError extends Error {}

function deadline<T>(work: Promise<T>, ms: number, what: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout>;
  const limit = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new UpstreamError(`${what} timed out`)), ms);
  });
  return Promise.race([work, limit]).finally(() => clearTimeout(timer));
}

export type Block = Awaited<ReturnType<LiteClient['getMasterchainInfo']>>['last'];

/** One liteserver session, with every read pinned to a single masterchain block. */
export class Ton {
  constructor(readonly client: LiteClient, readonly block: Block, readonly server: string, /** When this session is cut off. */ readonly until = Date.now() + CALL_MS) {}

  async state(address: Address) {
    return this.client.getAccountState(address, this.block);
  }

  /** Calls runMethod directly: the library's contract provider re-reads the latest block on every call. */
  async get(address: Address, method: string, args: Cell[] = []): Promise<TupleReader> {
    return this.call(address, method, args.map((cell) => ({ type: 'slice' as const, cell })));
  }

  async call(address: Address, method: string, args: TupleItem[]): Promise<TupleReader> {
    const params = args.length ? serializeTuple(args).toBoc({ idx: false, crc32: false }) : Buffer.alloc(0);
    const { exitCode, result } = await this.client.runMethod(address, method, params, this.block);
    if (exitCode !== 0 && exitCode !== 1) throw new MethodError(`${method}: exit code ${exitCode}`);
    if (!result) throw new UpstreamError(`${method} returned no result`);
    return new TupleReader(parseTuple(Cell.fromBoc(Buffer.from(result, 'base64'))[0]));
  }

  async isActive(address: Address): Promise<boolean> {
    return (await this.state(address)).state?.storage.state.type === 'active';
  }
}

/** Run `work` against a public liteserver, moving to the next one when a node fails. */
export async function withTon<T>(work: (ton: Ton) => Promise<T>): Promise<T> {
  const order = [...servers].sort(() => Math.random() - 0.5).slice(0, 4);
  let last: unknown;
  const began = Date.now();
  for (const s of order) {
    if (Date.now() - began > RETRY_MS) break;
    const engine = new LiteSingleEngine({ host: `tcp://${s.host}:${s.port}`, publicKey: Buffer.from(s.key, 'base64') });
    engine.on('error', () => {});
    try {
      await deadline(new Promise<void>((resolve) => engine.once('ready', () => resolve())), CONNECT_MS, 'liteserver connect');
      const client = new LiteClient({ engine });
      const until = Date.now() + CALL_MS;
      return await deadline((async () => {
        const { last: block } = await client.getMasterchainInfo();
        return work(new Ton(client, block, s.host, until));
      })(), CALL_MS, 'liteserver call');
    } catch (e) {
      if (e instanceof InputError) throw e;
      last = e;
    } finally {
      engine.close();
    }
  }
  throw new UpstreamError(`TON nodes failed: ${last instanceof Error ? last.message : String(last)}`);
}

export function parseTonAddress(text: string): Address {
  try {
    return Address.parse(text);
  } catch {
    throw new InputError(`"${text}" is not a valid TON address (checksum or format is wrong).`);
  }
}

// TEP-64 on-chain metadata keys are sha256 of the field name.
const KEY = {
  uri: '70e5d7b6a29b392f85076fe15ca2f2053c56c2338728c4e33c9e8ddb1ee827cc',
  symbol: 'b76a7ca153c24671658335bbd08946350ffc621fa1c516e7123095d4ffd5c581',
  decimals: 'ee80fd2f1e03480e2282363596ee752d7bb27f50776b95086a0279189675923e',
};

function snake(cell: Cell): string {
  let slice = cell.beginParse();
  if (slice.remainingBits >= 8 && slice.preloadUint(8) === 0) slice.skip(8);
  const parts: Buffer[] = [];
  for (;;) {
    parts.push(slice.loadBuffer(slice.remainingBits >> 3));
    if (slice.remainingRefs === 0) break;
    slice = slice.loadRef().beginParse();
  }
  return Buffer.concat(parts).toString('utf8');
}

async function offchain(uri: string): Promise<{ symbol?: string; decimals?: string | number }> {
  const url = uri.startsWith('ipfs://') ? `https://ipfs.io/ipfs/${uri.slice(7)}` : uri;
  if (!url.startsWith('https://')) throw new UpstreamError('jetton metadata is not on https');
  const res = await fetch(url, { signal: AbortSignal.timeout(5000) });
  if (!res.ok) throw new UpstreamError(`jetton metadata returned HTTP ${res.status}`);
  // Anyone can point a token at any server, so stop reading at the limit.
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of res.body as unknown as AsyncIterable<Uint8Array>) {
    size += chunk.length;
    if (size > 65536) throw new UpstreamError('jetton metadata is too large');
    chunks.push(chunk);
  }
  return JSON.parse(new TextDecoder().decode(Buffer.concat(chunks)));
}

export type Jetton = { master: Address; supply: bigint; decimals: number; symbol: string | null };

export async function readJetton(ton: Ton, master: Address): Promise<Jetton> {
  if (!(await ton.isActive(master))) throw new InputError(`${master.toString()} is not an active contract on TON.`);
  let stack: TupleReader;
  try {
    stack = await ton.get(master, 'get_jetton_data');
  } catch (e) {
    if (e instanceof MethodError) throw new InputError(`${master.toString()} is not a jetton (TON token) master contract.`);
    throw e;
  }
  const supply = stack.readBigNumber();
  stack.readBoolean();
  stack.readAddressOpt();
  const content = stack.readCell();

  let symbol: string | undefined;
  let decimals: string | number | undefined;
  let uri: string | undefined;
  const head = content.beginParse();
  if (head.loadUint(8) === 0) {
    const dict = head.loadDict(Dictionary.Keys.Buffer(32), Dictionary.Values.Cell());
    const field = (k: string) => {
      const cell = dict.get(Buffer.from(k, 'hex'));
      return cell ? snake(cell) : undefined;
    };
    symbol = field(KEY.symbol);
    decimals = field(KEY.decimals);
    uri = field(KEY.uri);
  } else {
    uri = snake(head.asCell());
  }
  if (uri && (decimals === undefined || symbol === undefined)) {
    try {
      const meta = await offchain(uri);
      symbol ??= meta.symbol;
      decimals ??= meta.decimals;
    } catch (e) {
      // A missing symbol is cosmetic. Unknown decimals would make every number wrong.
      if (decimals === undefined) throw e;
    }
  }
  const n = decimals === undefined ? 9 : /^\d{1,3}$/.test(String(decimals)) ? Number(decimals) : NaN; // TEP-64: 9 when absent
  if (!(n <= 255)) throw new UpstreamError('jetton metadata has invalid decimals');
  return { master, supply, decimals: n, symbol: symbol == null ? null : plainLabel(String(symbol)) };
}

export async function jettonBalance(ton: Ton, master: Address, owner: Address): Promise<bigint> {
  const wallet = (await ton.get(master, 'get_wallet_address', [beginCell().storeAddress(owner).endCell()])).readAddress();
  const type = (await ton.state(wallet)).state?.storage.state.type;
  if (type === 'frozen') throw new InputError(`The token wallet ${wallet} is frozen, so its balance cannot be read.`);
  if (type !== 'active') return 0n; // no wallet contract yet means nothing was ever received
  return (await ton.get(wallet, 'get_wallet_data')).readBigNumber();
}
