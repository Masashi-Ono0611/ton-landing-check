import { Address, Dictionary, type Cell, type Slice, type TupleItem } from '@ton/core';
import { UpstreamError } from './errors';
import type { Ton } from './ton';

const ELECTOR = Address.parse('Ef8zMzMzMzMzMzMzMzMzMzMzMzMzMzMzMzMzMzMzMzMzM0vF');

export type Member = { wallet: string; weight: bigint; stake: bigint; banned: boolean };
export type Round = { start: number; end: number; stake: bigint; rewards: bigint; members: Map<bigint, Member>; complaints: { pubkey: bigint; passed: boolean }[] };

const reader = <T>(parse: (s: Slice) => T) => ({ serialize() { throw new Error('read only'); }, parse });
const int = (i: TupleItem) => {
  if (i.type !== 'int') throw new UpstreamError('the elector returned an unexpected shape');
  return i.value;
};

/** Rounds whose stakes the elector still holds, newest first. That is the current round and one or two before it. */
export async function readRounds(ton: Ton): Promise<Round[]> {
  const stack = await ton.call(ELECTOR, 'past_elections', []);
  const rounds: { start: number; stake: bigint; rewards: bigint; frozen: Cell; complaints: Cell | null }[] = [];
  let list = stack.pop();
  while (list.type === 'tuple') {
    const [head, tail] = list.items;
    if (head?.type !== 'tuple' || head.items.length < 8 || head.items[4].type !== 'cell') throw new UpstreamError('the elector returned an unexpected shape');
    const i = head.items;
    rounds.push({ start: Number(int(i[0])), frozen: (i[4] as { cell: Cell }).cell, stake: int(i[5]), rewards: int(i[6]), complaints: i[7].type === 'cell' ? i[7].cell : null });
    list = tail;
  }
  rounds.sort((a, b) => b.start - a.start);
  if (!rounds.length) throw new UpstreamError('the elector holds no round');
  // At some hours the elector has given back every older stake, so only the running round is left. Its length then comes from the network config.
  let length = rounds.length > 1 ? rounds[0]!.start - rounds[1]!.start : 0;
  if (!length) { const { config } = await ton.client.getConfig(ton.block), cell = config.get(15); if (!cell) throw new UpstreamError('TON config parameter 15 is missing'); length = cell.beginParse().loadUint(32); }
  return rounds.map((r, i) => ({ start: r.start, end: i ? rounds[i - 1].start : r.start + length, stake: r.stake, rewards: r.rewards,
    members: new Map([...Dictionary.loadDirect(Dictionary.Keys.BigUint(256), reader((s): Member => ({ wallet: new Address(-1, s.loadBuffer(32)).toString(), weight: s.loadUintBig(64), stake: s.loadCoins(), banned: s.loadBit() })), r.frozen)]),
    complaints: r.complaints === null ? [] : [...Dictionary.loadDirect(Dictionary.Keys.BigUint(256), reader((s) => {
      s.skip(8);
      const about = s.loadRef().beginParse();
      about.skip(8);
      s.loadMaybeRef(); // who voted
      s.skip(256);
      return { pubkey: about.loadUintBig(256), passed: s.loadIntBig(64) < 0n }; // weight still missing
    }), r.complaints).values()] }));
}

/** The latest round that is over, so its rewards no longer grow. */
export const finished = (rounds: Round[], now: number) => rounds.find((r) => r.end <= now) ?? null;

/** ADNL address (the validator's address in the node network) to public key, for the previous, current and next round. */
export async function adnlKeys(ton: Ton): Promise<Map<bigint, bigint>> {
  const { config } = await ton.client.getConfig(ton.block);
  return new Map([32, 34, 36].flatMap((id) => {
    const cell = config.get(id);
    if (!cell) return [];
    const s = cell.beginParse();
    if (s.loadUint(8) !== 0x12) return []; // validators_ext
    s.skip(32 + 32 + 16 + 16 + 64);
    return s.loadDict(Dictionary.Keys.Uint(16), reader((v): [bigint, bigint] | null => {
      if (v.loadUint(8) !== 0x73) return null; // an entry without an ADNL address
      v.skip(32);
      const key = v.loadUintBig(256);
      v.skip(64);
      return [v.loadUintBig(256), key];
    })).values().filter((x) => x !== null);
  }));
}
