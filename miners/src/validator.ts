import { findChain, findTonAddress } from './chains';
import { InputError } from './errors';
import { adnlKeys, finished, readRounds } from './elector';
import { count, readJson } from './web';
import { parseTonAddress, withTon } from './ton';
import type { Answer } from './services';

const BEACON = 'https://ethereum-beacon-api.publicnode.com';
const EPOCHS = 2; // the free node drops the states needed for older ones

type Reward = { head: number; target: number; source: number };

/** Rewards earned against the most a validator of the same balance could earn. Penalties make it negative, shown as 0. */
export function effectiveness(earned: Reward[], ideal: Reward[]): number | null {
  const sum = (r: Reward[]) => r.reduce((s, x) => s + x.head + x.target + x.source, 0);
  return sum(ideal) > 0 ? Math.max(0, sum(earned) / sum(ideal)) : null;
}

const gwei = (s: string) => Number(s) / 1e9;
const STATUS: Record<string, string> = { active_ongoing: 'is active', active_exiting: 'is active and leaving', active_slashed: 'is active but being removed', withdrawal_done: 'has exited and withdrawn all its ETH', withdrawal_possible: 'has exited and can withdraw', exited_unslashed: 'has exited', exited_slashed: 'has exited', pending_initialized: 'is waiting for its deposit to be processed', pending_queued: 'is waiting to be activated' };
const FAR = '18446744073709551615';

/** The first byte of the withdrawal credentials says where the ETH goes. */
export function credentials(c: unknown): string {
  if (typeof c !== 'string' || !/^0x[0-9a-f]{64}$/i.test(c)) return '';
  const kind = c.slice(0, 4), to = `0x${c.slice(-40)}`;
  return kind === '0x00' ? ' Its withdrawal credentials are of type 0x00, a BLS key, so nothing is paid out until they change to an address.' : kind === '0x01' ? ` Its withdrawal credentials are of type 0x01, the Ethereum address ${to}.` : kind === '0x02' ? ` Its withdrawal credentials are of type 0x02, a compounding validator that pays out to ${to}.` : ` Its withdrawal credentials begin with ${kind}.`;
}

async function ethereum(id: string): Promise<Answer> {
  const v = await readJson(`${BEACON}/eth/v1/beacon/states/head/validators/${id}`, 30_000, (b) => b.data).catch((e) => {
    if (e instanceof InputError) return null;
    throw e;
  });
  // "There is none" is an answer, not a failure of the question.
  if (!v) return { chain: 'ethereum', validator: id, status: 'not_found', active: false, slashed: null, effective_balance: null, source: 'Ethereum beacon node (PublicNode)', as_of: new Date().toISOString(), answer: `Ethereum has no validator ${id} now, so it has no balance, no duties and no slashing record. A large number can be a slot or an epoch instead of a validator index.` };
  const now = new Date();
  const [epoch, settled] = await Promise.all([
    readJson(`${BEACON}/eth/v1/beacon/states/head/finality_checkpoints`, 30_000, (b) => Number(b.data.finalized.epoch)),
    // The ideal reward depends on the effective balance at the time of the epoch, not on the newest one.
    readJson(`${BEACON}/eth/v1/beacon/states/finalized/validators/${id}`, 30_000, (b) => b.data.validator.effective_balance as string).catch(() => null),
  ]);
  const active = v.status.startsWith('active');
  const nums = (r: any): Reward => ({ head: Number(r.head), target: Number(r.target), source: Number(r.source) });
  const seen = !active ? [] : (await Promise.allSettled(Array.from({ length: EPOCHS }, (_, i) => epoch - i).map((e) => readJson(`${BEACON}/eth/v1/beacon/rewards/attestations/${e}`, 600_000, ({ data }) => {
    const got = data.total_rewards.find((r: any) => r.validator_index === v.index);
    return got ? { epoch: e, got: nums(got), ideal: new Map<string, Reward>(data.ideal_rewards.map((r: any) => [r.effective_balance, nums(r)])) } : null;
  }, { method: 'POST', body: JSON.stringify([v.index]), headers: { 'content-type': 'application/json' } })))).flatMap((r) => {
    // If the effective balance is changing, the ideal reward of an earlier epoch is not known. Give no rate then.
    const best = r.status === 'fulfilled' && r.value && settled === v.validator.effective_balance ? r.value.ideal.get(v.validator.effective_balance) : null;
    return best && r.status === 'fulfilled' ? [{ epoch: r.value!.epoch, got: r.value!.got, best }] : [];
  });
  const rate = effectiveness(seen.map((s) => s.got), seen.map((s) => s.best));
  const attested = seen.filter((s) => s.got.source > 0).length;
  const start = v.validator.activation_epoch === FAR ? null : Number(v.validator.activation_epoch);
  const begun = start === null ? 'it has no activation epoch yet' : v.status.startsWith('pending') ? `it is due to be activated in epoch ${start}` : `it was activated in epoch ${start}`;
  const slashed = v.validator.slashed as boolean;
  const exit = v.validator.exit_epoch === FAR ? null : Number(v.validator.exit_epoch);
  return { chain: 'ethereum', validator: v.index, pubkey: v.validator.pubkey, status: v.status, active, slashed, balance_eth: gwei(v.balance), effective_balance: Number(v.validator.effective_balance), effective_balance_eth: gwei(v.validator.effective_balance), activation_epoch: start, exit_epoch: exit,
    attestation_effectiveness_percent: rate === null ? null : Math.round(rate * 10000) / 100, epochs_checked: seen.length, epochs_with_timely_vote: attested, source: 'Ethereum beacon node (PublicNode)', as_of: now.toISOString(),
    answer: `Ethereum validator ${v.index} ${STATUS[v.status] ?? `has status ${v.status}`} and has ${slashed ? 'been slashed' : 'never been slashed'}. Its effective balance is ${v.validator.effective_balance} gwei (${gwei(v.validator.effective_balance)} ETH), its full balance is ${v.balance} gwei (${gwei(v.balance)} ETH), and ${begun}.${credentials(v.validator.withdrawal_credentials)}${/^(?:withdrawal_|exited_)/.test(v.status) ? ' A validator that has left earns no attestation rewards, so there is no recent sample to compare with the ideal.' : ''}`
      + (rate !== null ? ` In the last ${seen.length} settled epoch(s) the node still keeps (${seen.at(-1)!.epoch} to ${seen[0].epoch}, about ${Math.round(seen.length * 6.4)} minutes) it earned the reward for a timely vote in ${attested} of ${seen.length} and got ${(rate * 100).toFixed(2)}% of the ideal attestation reward. This is a short recent sample, not a 30-day figure: free public nodes delete older states.`
        : active ? ' Its recent attestation rewards could not be read, so no rate is given.' : exit !== null ? ` It left the active set at epoch ${exit}, so it has no current attestation rate.` : ' It is not active yet, so it has no attestation rate.') };
}

async function ton(id: string): Promise<Answer> {
  const text = findTonAddress(id);
  const key = /^(0x)?[0-9a-fA-F]{64}$/.test(id) ? BigInt(`0x${id.replace(/^0x/, '')}`) : null;
  if (!text && key === null) throw new InputError(`"${id.slice(0, 40)}" is no validator that we can look up. For Ethereum, send the number of the validator or its public key (0x and 96 signs). For TON, send the wallet address it stakes from, its public key or its ADNL address.`);
  const wallet = text ? parseTonAddress(text).toString() : null;
  return withTon(async (node) => {
    const now = Date.now() / 1000;
    const rounds = (await readRounds(node)).filter((r) => r.start <= now);
    const held = (pub: bigint | null) => rounds.flatMap((round) => [...round.members].filter(([k, m]) => (wallet ? m.wallet === wallet : k === pub)).map(([k, m]) => ({ round, key: k, m })));
    let hits = held(key);
    if (!hits.length && key !== null) {
      const pub = (await adnlKeys(node)).get(key);
      const wallets = new Set(pub === undefined ? [] : held(pub).map((h) => h.m.wallet));
      // A validator can use a new key in every round, so follow the wallet it stakes from.
      hits = rounds.flatMap((round) => [...round.members].filter(([, m]) => wallets.has(m.wallet)).map(([k, m]) => ({ round, key: k, m })));
    }
    if (!hits.length) throw new InputError(`${id} did not validate in the last ${rounds.length} TON rounds, which are the ones the elector contract still holds.`);
    const last = hits[0];
    const current = last.round.end > now;
    const complaints = hits.flatMap((h) => h.round.complaints.filter((c) => c.pubkey === h.key));
    const fined = complaints.filter((c) => c.passed).length;
    const stake = Number(last.m.stake) / 1e9;
    const share = Number(last.m.weight) / Number([...last.round.members.values()].reduce((sum, m) => sum + m.weight, 0n));
    const over = finished(rounds, now);
    const reward = over && over.stake > 0n ? Number(over.rewards) / Number(over.stake) : null;
    const when = (t: number) => new Date(t * 1000).toISOString();
    const rate = reward === null || !over ? '' : ` In the last finished round, validators together earned ${(reward * 100).toFixed(4)}% of their stake in ${((over.end - over.start) / 3600).toFixed(1)} hours. The contract does not record one validator's share of blocks, so no uptime figure is given.`;
    return { chain: 'ton', validator: last.m.wallet, public_key: last.key.toString(16).padStart(64, '0'), status: current ? 'validating' : 'not in the current round', active: current, slashed: fined > 0 || hits.some((h) => h.m.banned) ? true : null, stake_gram: stake, weight_percent: Math.round(share * 1e6) / 1e4, rounds_checked: rounds.length, rounds_present: new Set(hits.map((h) => h.round.start)).size, complaints: complaints.length, fines: fined, network_round_reward_percent: reward === null ? null : reward * 100, round_start: when(last.round.start), round_end: when(last.round.end), block: node.block.seqno, source: 'TON elector contract, read from a liteserver', as_of: new Date().toISOString(),
      answer: `TON validator ${last.m.wallet} is ${current ? 'validating in the current round' : `not in the current round; it last validated in the round that began ${when(last.round.start)}`}. Its stake ${current ? 'is' : 'was'} ${count(Math.round(stake))} GRAM, ${(share * 100).toFixed(3)}% of the voting weight.`
        + (complaints.length ? ` ${complaints.length} complaint(s) about missed work are on record for it, and ${fined} passed the vote and led to a fine.` : ` No complaint about missed work is on record for it in the last ${rounds.length} rounds, the only ones the elector contract still holds.`)
        + rate + ' On TON, poor work is punished by a fine that other validators vote on. Sitting out every second round is normal, because a stake stays locked after its round.' };
  });
}

export async function validator(q: { validator: string; chain: string | null }): Promise<Answer> {
  const asked = q.validator.trim().replace(/^(validator\s*)?(index\s*)?#?/i, '').trim();
  // A public key without 0x, or one validator inside a sentence.
  const keys = asked.match(/(?<![0-9a-fA-F])(?:0[xX])?[0-9a-fA-F]{96}(?![0-9a-fA-F])/g) ?? [], said = [...asked.matchAll(/\bvalidator\s+(?:index\s+|number\s+|no\.?\s*)?#?(\d{1,8})\b/gi)].map((m) => m[1]!);
  const id = keys.length === 1 && !/\d{4,}|[,;&]|\band\b/i.test(asked.replace(keys[0]!, '')) ? `0x${keys[0]!.slice(-96)}` : !keys.length && said.length === 1 && !/[,;&]|\band\b|\bton\b/i.test(asked) ? said[0]! : asked;
  if (!id) throw new InputError('Missing "validator".');
  const named = q.chain?.trim() ? findChain(q.chain) : null;
  if (q.chain?.trim() && named !== 'ton' && named !== 'ethereum') throw new InputError(`Validators on "${q.chain}" are not supported. Supported: ton, ethereum.`);
  const index = /^\d{1,3}(,\d{3})+$/.test(id) ? id.replace(/,/g, '') : id;
  const isIndex = /^\d{1,8}$/.test(index);
  const isKey = /^0x[0-9a-fA-F]{96}$/.test(id);
  // "Compare validators 11700573 and 13108204" arrives as a list.
  const plain = (x: string) => (/^#?\d{1,3}(,\d{3})+$/.test(x) ? x.replace(/,/g, '') : x);
  const items = id.split(/;|\band\b|&|,?\s+,?/i).map(plain);
  if (items.some((x) => /^#?\d{1,3}(,\d{3})+,/.test(x))) throw new InputError('Separate the validators with a comma and a space.');
  const list = [...new Set(items.flatMap((x) => x.split(',')).filter(Boolean).map((x) => x.replace(/^#/, '').toLowerCase()))];
  if (named !== 'ton' && !isIndex && list.length > 1 && list.every((x) => /^(\d{1,8}|0x[0-9a-f]{96})$/.test(x))) {
    if (list.length > 3) throw new InputError('Send three validators at most.');
    const all = await Promise.all(list.map((x) => ethereum(x)));
    // One value for several validators would belong to only one of them, so the single fields stay empty.
    return { chain: 'ethereum', status: 'several_validators', effective_balance: null, slashed: null, validators: all, source: all[0]!.source, as_of: all[0]!.as_of, answer: all.map((x) => x.answer).join(' ') };
  }
  if (named === 'ton' || (!named && !isIndex && !isKey)) return ton(id);
  if (!isIndex && !isKey) throw new InputError('On Ethereum, send a validator index or a 0x public key with 96 hex digits.');
  return ethereum(isIndex ? index : id.toLowerCase());
}
