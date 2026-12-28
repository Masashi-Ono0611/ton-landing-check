import { InputError, UpstreamError } from './errors';
import { evm, type Hex } from './evm';
import type { Answer } from './services';

const NODE = 'https://bitcoin-rpc.publicnode.com';
/** Chainlink BTC / USD on Ethereum. It is written again at least every hour. */
const PRICE = '0xF4030086522a5bEEa4988F8cA5B36dbC97BeE88c' as Hex;
const ROUND = [{ type: 'function', name: 'latestRoundData', stateMutability: 'view', inputs: [], outputs: [{ type: 'uint80' }, { type: 'int256' }, { type: 'uint256' }, { type: 'uint256' }, { type: 'uint80' }] }] as const;
const DAY_BLOCKS = 144, EPOCH = 2016, HALVING = 210_000;

type Call = { method: string; params: unknown[] };
async function btc(calls: Call[]): Promise<any[]> {
  const res = await fetch(NODE, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(calls.map((c, id) => ({ jsonrpc: '1.0', id, ...c }))), signal: AbortSignal.timeout(9000) });
  if (!res.ok) throw new UpstreamError(`Bitcoin node: HTTP ${res.status}`);
  const got = (await res.json()) as { id: number; result: any }[];
  const by = new Map(Array.isArray(got) ? got.map((g) => [g.id, g.result]) : []);
  return calls.map((c, i) => {
    const r = by.get(i);
    if (r === undefined || r === null) throw new UpstreamError(`Bitcoin node: no answer to ${c.method}`);
    return r;
  });
}

/** Bitcoin per day for 1 PH/s. A block takes difficulty * 2^32 hashes on average. */
export const btcPerPh = (difficulty: number, rewardSats: number) => ((1e15 * 86400) / (difficulty * 2 ** 32)) * (rewardSats / 1e8);
const UNITS: Record<string, number> = { T: 1e-3, P: 1, E: 1e3 };
/** Bitcoin takes 600 seconds per block as its target, so difficulty stands for this hash rate. */
const network = (difficulty: number) => (difficulty * 2 ** 32) / 600 / 1e18;
const usd = (n: number) => `$${n.toLocaleString('en-US', n < 1 ? { maximumSignificantDigits: 4 } : { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const coins = (n: number) => n.toFixed(n < 0.0001 ? 11 : 8).replace(/\.?0+$/, '');

export async function hashprice(q: { network: string; unit: string; efficiency: string; block_height?: string }): Promise<Answer> {
  if (q.network.trim() && !/^\s*(btc|bitcoin|bitcoin mainnet|sha-?256)\s*$/i.test(q.network)) throw new InputError('Only Bitcoin is covered. Other networks, Bitcoin Cash included, have their own difficulty and price.');
  const unit = q.unit.trim() ? /^(?:(?:usd|\$|btc)\s*(?:\/|per)\s*)?(?:1\s*)?([TPE])H(?:\/s|ps|\/sec|\/second)?(?:\s*(?:\/|per)\s*(?:d|day))?$/i.exec(q.unit.trim())?.[1].toUpperCase() : 'P';
  if (!unit) throw new InputError('"unit" must be TH/s, PH/s or EH/s.');
  const joules = q.efficiency.trim() ? Number(/^(\d+(?:\.\d+)?)\s*(?:J\/TH|W\/TH(?:\/s)?|joules? per terahash)?$/i.exec(q.efficiency.trim())?.[1]) : 20;
  if (!(joules >= 1 && joules <= 10_000)) throw new InputError('"efficiency" must be the joules per terahash of the machine, for example 17.5.');

  const [info] = await btc([{ method: 'getblockchaininfo', params: [] }]);
  const height = Number(info.blocks), difficulty = Number(info.difficulty);
  if (!(height > 900_000) || !(difficulty > 1e12)) throw new UpstreamError('Bitcoin node: broken chain data');
  if (info.chain !== 'main' || info.initialblockdownload !== false || !Number.isSafeInteger(info.headers) || !Number.isSafeInteger(info.blocks) || Math.abs(info.headers - height) > 2) throw new UpstreamError('Bitcoin node: it is not up to date');
  const sats = (n: unknown) => typeof n === 'number' && Number.isSafeInteger(n) && n >= 0;
  const stats = (h: number): Call => ({ method: 'getblockstats', params: [h, ['subsidy', 'totalfee', 'time', 'blockhash']] });
  const asked = q.block_height?.trim() ?? '', named = asked.replace(/^(?:block\s*)?#?/i, '');
  if (asked) {
    if (!/^(\d{1,9}|\d{1,3}(,\d{3}){1,2})$/.test(named)) throw new InputError('"block_height" must be the number of a Bitcoin block, for example 800000.');
    const at = Number(named.replace(/,/g, ''));
    if (at > height) throw new InputError(`Bitcoin has no block ${at} yet. The latest one is ${height}.`);
    return atHeight(at, height, UNITS[unit], unit, sats, stats);
  }
  const start = height - (height % EPOCH);
  const [blocks, [first], round] = await Promise.all([
    btc(Array.from({ length: DAY_BLOCKS }, (_, i) => stats(height - i))),
    btc([stats(start)]),
    evm('ethereum').readContract({ address: PRICE, abi: ROUND, functionName: 'latestRoundData' }).catch(() => null),
  ]);
  if (!blocks.every((b) => sats(b.totalfee))) throw new UpstreamError('Bitcoin node: broken fees');
  const now = Date.now() / 1000, tip = blocks[0].time, age = now - tip;
  // Miners set the time of a block themselves, up to two hours ahead.
  if (!sats(tip) || !sats(first.time) || !(age > -7200 && age < 4 * 3600)) throw new UpstreamError('Bitcoin node: its last block has no usable time');
  // The next block decides what a miner can earn from now on.
  const subsidy = Math.floor(50e8 / 2 ** Math.floor((height + 1) / HALVING));
  const fees = blocks.reduce((s, b) => s + b.totalfee, 0) / DAY_BLOCKS;
  // Bitcoin compares the time of 2,015 intervals with 2,016 targets, and changes difficulty by a factor of 4 at most.
  const done = height - start, left = EPOCH - done, seconds = tip - first.time, target = EPOCH * 600;
  const change = done >= DAY_BLOCKS && seconds > 0 ? target / Math.min(Math.max((seconds / done) * (EPOCH - 1), target / 4), target * 4) : null;
  if (left <= 2 && info.headers !== height) throw new UpstreamError('Bitcoin node: it is not up to date, and the difficulty changes in these blocks');
  if (left === 1 && change === null) throw new UpstreamError('Bitcoin node: the next difficulty could not be worked out');
  const used = left === 1 ? difficulty * change! : difficulty, drift = change === null ? null : (change - 1) * 100;
  const perPh = btcPerPh(used, subsidy + fees), written = round ? now - Number(round[3]) : NaN;
  const price = round && written > -60 && written < 3 * 3600 && round[1] > 0n ? Number(round[1]) / 1e8 : null;
  const amount = perPh * UNITS[unit], dollars = price === null ? null : amount * price;
  const breakEven = price === null ? null : (perPh * price) / (joules * 24); // 1 PH/s at 1 J/TH draws 1 kW
  const share = (fees / (subsidy + fees)) * 100;

  const earns = dollars === null ? `${coins(amount)} BTC` : `${usd(dollars)} (${coins(amount)} BTC)`;
  const priced = price === null ? '. The price of Bitcoin could not be read, so there is no value in dollars' : `, at ${usd(price)} per BTC`;
  const profit = breakEven === null ? '' : ` It is income, not profit: a machine that uses ${joules} J/TH only covers its electricity below ${usd(breakEven)} per kWh.`;
  const turn = drift === null ? '' : left === 1 ? ` The next block starts a new difficulty, about ${drift > 0 ? '+' : ''}${drift.toFixed(1)}% from the last one, and this answer already uses it.` : ` Difficulty changes in ${left} blocks, by about ${drift > 0 ? '+' : ''}${drift.toFixed(1)}% if blocks keep coming at this speed${drift > 0.5 ? ', and the income then falls' : drift < -0.5 ? ', and the income then rises' : ''}.`;
  return {
    network: 'bitcoin', unit: `${unit}H/s per day`, hashprice_sats_per_ph_day: Number((perPh * 1e8).toFixed(6)), hashrate_eh_s: Number(network(used).toFixed(6)), fees_from: `average of the last ${DAY_BLOCKS} blocks`, hashprice_usd_per_ph_day: price === null ? null : Number((perPh * price).toFixed(6)), hashprice_usd: dollars === null ? null : Number(dollars.toPrecision(8)), hashprice_btc: Number(amount.toPrecision(10)), btc_usd: price, difficulty: used,
    block_subsidy_btc: subsidy / 1e8, average_fees_btc: Number((fees / 1e8).toFixed(8)), fee_share_percent: Number(share.toFixed(2)), break_even_usd_per_kwh: breakEven === null ? null : Number(breakEven.toFixed(4)), efficiency_j_per_th: joules,
    next_difficulty_change_percent: drift === null ? null : Number(drift.toFixed(2)), blocks_to_next_difficulty: left, block: height, source: 'Bitcoin node (PublicNode); price from Chainlink BTC/USD on Ethereum', as_of: new Date(tip * 1000).toISOString(),
    answer: `1 ${unit}H/s of Bitcoin mining earns about ${earns} per day before costs, at block ${height}. This uses difficulty ${(used / 1e12).toFixed(2)}T, the block subsidy of ${subsidy / 1e8} BTC and average fees of ${(fees / 1e8).toFixed(4)} BTC per block over the last ${DAY_BLOCKS} blocks (${share.toFixed(1)}% of the reward)${priced}.${profit} Pool fees are not taken off.${turn}`,
  };
}

/** The hashprice of one past block: its whole subsidy and fees, at the difficulty that it was mined at. */
async function atHeight(at: number, tip: number, scale: number, unit: string, sats: (n: unknown) => boolean, stats: (h: number) => Call): Promise<Answer> {
  const day = Math.min(DAY_BLOCKS, at + 1), blocks = await btc(Array.from({ length: day }, (_, i) => stats(at - i))), own = blocks[0];
  if (!blocks.every((b) => sats(b.totalfee) && sats(b.subsidy)) || !sats(own.time)) throw new UpstreamError('Bitcoin node: broken block data');
  const [head] = await btc([{ method: 'getblockheader', params: [own.blockhash] }]), difficulty = Number(head.difficulty);
  // A block that was replaced meanwhile has -1 confirmations.
  if (head.height !== at || !(difficulty >= 1) || !(head.confirmations >= 1)) throw new UpstreamError('Bitcoin node: the header does not belong to the block');
  const reward = own.subsidy + own.totalfee, perPh = btcPerPh(difficulty, reward), amount = perPh * scale;
  const fees = blocks.reduce((s, b) => s + b.totalfee, 0) / day, smooth = btcPerPh(difficulty, own.subsidy + fees), round = (n: number) => Number((n * 1e8).toFixed(6)), when = new Date(own.time * 1000).toISOString();
  const text = (n: number) => round(n).toLocaleString('en-US', { maximumFractionDigits: 2 });
  return {
    network: 'bitcoin', unit: `${unit}H/s per day`, hashprice_sats_per_ph_day: round(perPh), hashprice_sats_per_ph_day_average_fees: round(smooth), hashprice_usd_per_ph_day: null, hashprice_usd: null, hashprice_btc: Number(amount.toPrecision(10)), btc_usd: null, hashrate_eh_s: Number(network(difficulty).toPrecision(12)), difficulty,
    block_subsidy_btc: own.subsidy / 1e8, block_fees_btc: own.totalfee / 1e8, average_fees_btc: Number((fees / 1e8).toFixed(8)), fee_share_percent: reward ? Number(((own.totalfee / reward) * 100).toFixed(2)) : 0, fees_from: 'this block', block: at, blocks_since: tip - at, source: 'Bitcoin node (PublicNode)', as_of: when,
    answer: `At block ${at} (${when}), the Bitcoin hashprice was ${text(perPh)} satoshis per PH/s per day (${coins(perPh)} BTC). It takes all that this block could pay, ${own.subsidy / 1e8} BTC of subsidy and ${coins(own.totalfee / 1e8) || '0'} BTC of fees, at its difficulty of ${difficulty < 1e9 ? difficulty.toLocaleString('en-US') : `${(difficulty / 1e12).toFixed(2)}T`}, which stands for a network of ${network(difficulty).toLocaleString('en-US', { maximumSignificantDigits: 5 })} EH/s. ${day === DAY_BLOCKS ? `With the average fees of the ${DAY_BLOCKS} blocks up to it, it would be ${text(smooth)}. ` : ''}No value in dollars is given, because the price at that time was not read. It is income before electricity and pool fees.`,
  };
}
