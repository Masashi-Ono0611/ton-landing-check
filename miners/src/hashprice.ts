import { InputError, UpstreamError } from './errors';
import { evm, type Hex } from './evm';
import type { Answer } from './services';

const NODE = 'https://bitcoin-rpc.publicnode.com';
/** Chainlink BTC / USD on Ethereum. It is written again at least every hour. */
const PRICE = '0xF4030086522a5bEEa4988F8cA5B36dbC97BeE88c' as Hex;
const ROUND = [{ type: 'function', name: 'latestRoundData', stateMutability: 'view', inputs: [], outputs: [{ type: 'uint80' }, { type: 'int256' }, { type: 'uint256' }, { type: 'uint256' }, { type: 'uint80' }] }] as const;
const DAY_BLOCKS = 144, EPOCH = 2016, HALVING = 210_000;

type Call = { method: string; params: unknown[] };
async function btc(calls: Call[], wait = 4500): Promise<any[]> {
  const res = await fetch(NODE, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(calls.map((c, id) => ({ jsonrpc: '1.0', id, ...c }))), signal: AbortSignal.timeout(wait) });
  if (!res.ok) throw new UpstreamError(`Bitcoin node: HTTP ${res.status}`);
  const got = (await res.json()) as { id: number; result: any }[];
  const by = new Map(Array.isArray(got) ? got.map((g) => [g.id, g.result]) : []);
  return calls.map((c, i) => {
    const r = by.get(i);
    if (r === undefined || r === null) throw new UpstreamError(`Bitcoin node: no answer to ${c.method}`);
    return r;
  });
}

type Block = { height: number; time: number; difficulty: number; fees: number };
type Source = { name: string; tip(): Promise<{ height: number; time: number; difficulty: number; behind: boolean }>; block(height: number): Promise<Block> };
const whole = (n: unknown): n is number => typeof n === 'number' && Number.isSafeInteger(n) && n >= 0;
const sound = <T extends { height: number; time: number; difficulty: number }>(b: T): T => { if (!whole(b.height) || !whole(b.time) || b.time > 8.64e12 || !Number.isFinite(b.difficulty) || !(b.difficulty >= 1)) throw new UpstreamError('Bitcoin: broken block data'); return b; };

const NODE_SOURCE: Source = {
  name: 'Bitcoin node (PublicNode)',
  async tip() {
    const [info] = await btc([{ method: 'getblockchaininfo', params: [] }]);
    if (info.chain !== 'main' || info.initialblockdownload !== false || !whole(info.headers) || !whole(info.blocks) || Math.abs(info.headers - info.blocks) > 2) throw new UpstreamError('Bitcoin node: it is not up to date');
    return sound({ height: info.blocks, time: info.time, difficulty: Number(info.difficulty), behind: info.headers !== info.blocks });
  },
  async block(height) {
    const [own] = await btc([{ method: 'getblockstats', params: [height, ['totalfee', 'time', 'blockhash']] }]);
    const [head] = await btc([{ method: 'getblockheader', params: [own.blockhash] }]);
    // A block that was replaced meanwhile has -1 confirmations.
    if (head.height !== height || !(head.confirmations >= 1)) throw new UpstreamError('Bitcoin node: the header does not belong to the block');
    if (!whole(own.totalfee)) throw new UpstreamError('Bitcoin node: broken fees');
    return sound({ height, time: own.time, difficulty: Number(head.difficulty), fees: own.totalfee });
  },
};
const space = async (path: string, wait = 4500): Promise<any> => {
  const res = await fetch(`https://mempool.space/api/${path}`, { signal: AbortSignal.timeout(wait) });
  if (!res.ok) { await res.body?.cancel(); throw new UpstreamError(`mempool.space: HTTP ${res.status}`); }
  return path.startsWith('block-height/') ? res.text() : res.json();
};
const SPACE_SOURCE: Source = {
  name: 'mempool.space',
  async tip() {
    const [last] = await space('v1/blocks');
    return sound({ height: last?.height, time: last?.timestamp, difficulty: Number(last?.difficulty), behind: false });
  },
  async block(height) {
    const hash = await space(`block-height/${height}`);
    if (!/^[0-9a-f]{64}$/.test(hash)) throw new UpstreamError('mempool.space: no such block');
    const b = await space(`v1/block/${hash}`);
    if (b?.height !== height || !whole(b.extras?.totalFees)) throw new UpstreamError('mempool.space: broken block');
    // A block can be replaced between the two requests.
    if ((await space(`block-height/${height}`)) !== hash) throw new UpstreamError('mempool.space: the block was replaced');
    return sound({ height, time: b.timestamp, difficulty: Number(b.difficulty), fees: b.extras.totalFees });
  },
};
/** Asks the node first, and the second source when the node is busy or gives something broken. */
async function read<T>(ask: (s: Source) => Promise<T>): Promise<T & { name: string }> {
  let first: unknown;
  for (const s of [NODE_SOURCE, SPACE_SOURCE]) {
    try { return { ...(await ask(s)), name: s.name }; } catch (e) { if (e instanceof InputError) throw e; first ??= e; }
  }
  throw first;
}
/** The fees of the last 144 blocks. One request for the whole list, because 144 requests make the free node refuse. */
async function averageFees(height: number): Promise<{ fees: number; blocks: number }> {
  try {
    const list = ((await space('v1/mining/blocks/fees/24h', 2500)) as { avgHeight: number; avgFees: number }[]).filter((b) => b.avgHeight > height - DAY_BLOCKS && b.avgHeight <= height);
    // Each entry must stand for one block. It may lag behind the tip by a few.
    if (new Set(list.map((b) => b.avgHeight)).size === list.length && list.length >= DAY_BLOCKS - 6 && list.every((b) => whole(b.avgHeight) && whole(b.avgFees))) return { fees: list.reduce((s, b) => s + b.avgFees, 0) / list.length, blocks: list.length };
  } catch { /* ask the node */ }
  const blocks = await btc(Array.from({ length: DAY_BLOCKS }, (_, i) => ({ method: 'getblockstats', params: [height - i, ['totalfee']] })), 13_000); // The node needs 5 to 7 seconds for 144 blocks.
  if (!blocks.every((b) => whole(b.totalfee))) throw new UpstreamError('Bitcoin node: broken fees');
  return { fees: blocks.reduce((s, b) => s + b.totalfee, 0) / DAY_BLOCKS, blocks: DAY_BLOCKS };
}
const subsidyAt = (height: number) => Math.floor(50e8 / 2 ** Math.floor(height / HALVING));

/** Bitcoin per day for 1 PH/s. A block takes difficulty * 2^32 hashes on average. */
export const btcPerPh = (difficulty: number, rewardSats: number) => ((1e15 * 86400) / (difficulty * 2 ** 32)) * (rewardSats / 1e8);
const UNITS: Record<string, number> = { M: 1e-9, G: 1e-6, T: 1e-3, P: 1, E: 1e3 };
/** Bitcoin takes 600 seconds per block as its target, so difficulty stands for this hash rate. */
const network = (difficulty: number) => (difficulty * 2 ** 32) / 600 / 1e18;
const usd = (n: number) => `$${n.toLocaleString('en-US', n < 1 ? { maximumSignificantDigits: 4 } : { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const coins = (n: number) => n.toFixed(n < 0.0001 ? 11 : 8).replace(/\.?0+$/, '');

/** The network can put the whole question into an optional field. */
// It can also be cut to its first words: "How lucrative was hashing". No unit and no number of joules starts with such a word.
const CUT = /^(?:how|what|whats|which|when|give|verify|check|is|was|were|did|does|compute|calculate|tell)\b/i;
const isQuestion = (text: string) => CUT.test(text.trim()) || /\?\s*$/.test(text) || text.trim().split(/\s+/).length >= 7;
const OTHER_COINS = /\b(?:testnet\d?|signet|regtest|bitcoin[ -](?:cash|sv|gold)|bch|bsv|btg|litecoin|ltc|doge(?:coin)?|kaspa|kas|ethereum classic|etc|monero|xmr|zcash|zec|ravencoin|rvn|ethereum|eth|dash|kadena|kda|alephium|digibyte|dgb|nervos|ckb|ergo|conflux|aleo|namecoin|fractal)\b/i;
const OTHER_TIMES = /\b(?:hourly|weekly|monthly|yearly|annual(?:ly)?)\b|(?:\bper|\ban?|\beach|\/)\s*(?:h|hr|hour|minute|week|month|year)\b/i;

/** Takes only the part that belongs to the field. No part means the default; two different ones, or anything that would change the meaning, is refused. */
function fromQuestion(text: string, part: RegExp, name: string): string {
  if (!isQuestion(text)) return text;
  if (OTHER_COINS.test(text)) throw new InputError('Only Bitcoin is covered. Other networks, Bitcoin Cash included, have their own difficulty and price.');
  if (OTHER_TIMES.test(text)) throw new InputError('Only the income per day is given.');
  if (name === 'unit' && /(?<![\w-])[KZ]H(?:\/s(?:ec(?:ond)?)?|ps)?\b/i.test(text)) throw new InputError('"unit" must be TH/s, PH/s or EH/s.');
  const found = [...new Set([...text.matchAll(part)].map((m) => m[1].toUpperCase()))];
  if (found.length > 1) throw new InputError(`"${name}" holds more than one value. Send only one.`);
  return found[0] ?? '';
}

/** "250 TH/s": the caller has a machine of that size and wants its income. */
/** "twelve 90 TH/s machines with eight 160 TH/s machines": two fleets, the old one first. Null when the text has not exactly two. */
export function fleets(s: string): { text: string; th: number }[] | null {
  const N = ['one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve'], all = [...s.matchAll(/(?<![\w.,-])(\d{1,3}(?:,\d{3})+|\d{1,6}|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)\s+(\d+(?:\.\d+)?)[ -]?([TP])H(?:\/s|ps)?\s+(?:\w+\s+){0,2}?(?:machines?|miners?|rigs?|units?|ASICs?)\b/gi)], every = [...s.matchAll(/\d[ -]?[TPE]H(?:\/s|ps)?\b/gi)];
  if (all.length !== 2 || every.length !== 2 || !/\b(?:replac\w*|swap\w*|instead|upgrad\w*|versus|vs|compar\w*)\b/i.test(s)) return null;
  const made = all.map((m) => ({ text: `${m[1]} x ${m[2]} ${m[3]!.toUpperCase()}H/s`, th: (N.indexOf(m[1]!.toLowerCase()) + 1 || Number(m[1]!.replace(/,/g, ''))) * Number(m[2]) * (/p/i.test(m[3]!) ? 1000 : 1) }));
  // "twenty two", "one hundred and ten": the word before belongs to the number, and we do not read such a number.
  if (made.some((x) => !(x.th > 0)) || all.some((m) => /(?:\b(?:twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|thousand|dozen|point)(?:\s+and)?)[\s-]+$/i.test(s.slice(0, m.index)))) return null;
  // "Buy eight A to replace twelve B" names the new ones first.
  return /\b(?:replaces?|replacing|instead of)\s*$/i.test(s.slice(all[0]!.index! + all[0]![0].length, all[1]!.index)) ? made.reverse() : made;
}
export async function hashprice(q: Parameters<typeof perUnit>[0] & { question?: string }): Promise<Answer> {
  const two = fleets(q.question ?? '') ?? fleets(q.unit);
  if (two) { const a = await perUnit({ network: q.network, unit: 'TH/s', efficiency: '', block_height: q.block_height, fees: q.fees }), each = Number(a.hashprice_btc), price = typeof a.hashprice_usd === 'number' ? a.hashprice_usd : null, [old, next] = two as [{ text: string; th: number }, { text: string; th: number }], more = next.th - old.th; if (each > 0) return { ...a, old_hashrate_th: old.th, new_hashrate_th: next.th, extra_btc_per_day: Number((more * each).toPrecision(8)), change_percent: Number(((more / old.th) * 100).toFixed(2)), answer: `The new machines bring ${coins(Math.abs(more) * each)} BTC a day ${more < 0 ? 'less' : 'more'}${price === null ? '' : ` (${usd(Math.abs(more) * price)})`}, before costs: ${more < 0 ? '-' : '+'}${Math.abs((more / old.th) * 100).toFixed(2)}%. Now: ${old.text} = ${old.th.toLocaleString('en-US')} TH/s, ${coins(old.th * each)} BTC a day. Then: ${next.text} = ${next.th.toLocaleString('en-US')} TH/s, ${coins(next.th * each)} BTC a day. ${a.answer}` }; }
  const m = /(?<![\w.,/-])(\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?)\s*([TPE])H(?:\/s(?:ec(?:ond)?)?|ps)?\b/i.exec(q.unit), size = Number(m?.[1]!.replace(/,/g, '') ?? 1);
  if (!m || size === 1 || !(size > 0)) return perUnit(q);
  const a = await perUnit({ ...q, unit: q.unit.replace(m[0], `${m[2]}H/s`) }), btc = Number(a.hashprice_btc) * size, dollars = typeof a.hashprice_usd === 'number' ? a.hashprice_usd * size : null; if (!(btc > 0)) return a;
  const mine = `${size.toLocaleString('en-US', { maximumFractionDigits: 8 })} ${m[2]!.toUpperCase()}H/s`;
  return { ...a, your_hashrate: mine, your_income_btc_per_day: Number(btc.toPrecision(8)), your_income_usd_per_day: dollars === null ? null : Number(dollars.toPrecision(8)), answer: `${mine} earns about ${dollars === null ? `${coins(btc)} BTC` : `${usd(dollars)} (${coins(btc)} BTC)`} per day before costs, and at the same rate ${coins(btc * 7)} BTC in 7 days or ${coins(btc * 30)} BTC in 30 days. ${a.answer}` };
}
async function perUnit(q: { network: string; unit: string; efficiency: string; block_height?: string; fees?: string }): Promise<Answer> {
  const unitLetter = fromQuestion(q.unit, /(?<![\w-])(?<![JW]\/)([MGTPE])H(?:\/s(?:ec(?:ond)?)?|ps)?\b/gi, 'unit');
  q = {
    ...q,
    unit: isQuestion(q.unit) && unitLetter ? `${unitLetter}H/s` : unitLetter,
    efficiency: fromQuestion(q.efficiency, /(-?\d+(?:[.,]\d+)?)\s*(?:[JW]\/TH|joules? per terahash)\b/gi, 'efficiency'),
    network: fromQuestion(q.network, /\b(bitcoin)\b/gi, 'network'),
  };
  if (q.network.trim() && !/^\s*(btc|bitcoin|bitcoin mainnet|sha-?256)\s*$/i.test(q.network)) throw new InputError('Only Bitcoin is covered. Other networks, Bitcoin Cash included, have their own difficulty and price.');
  const unit = q.unit.trim() ? /^(?:(?:usd|\$|btc)\s*(?:\/|per)\s*)?(?:1\s*)?([MGTPE])H(?:\/s|ps|\/sec|\/second)?(?:\s*(?:\/|per)\s*(?:d|day))?$/i.exec(q.unit.trim())?.[1].toUpperCase() : 'P';
  if (!unit) throw new InputError('"unit" must be TH/s, PH/s or EH/s.');
  // In our time such a small machine earns a part of a satoshi that no reader needs. In the first years it earned whole coins.
  if (/[MG]/.test(unit) && !q.block_height?.trim()) throw new InputError('"unit" must be TH/s, PH/s or EH/s. MH/s and GH/s work for an old block only, with "block_height".');
  const joules = q.efficiency.trim() ? Number(/^(\d+(?:\.\d+)?)\s*(?:J\/TH|W\/TH(?:\/s)?|joules? per terahash)?$/i.exec(q.efficiency.trim())?.[1]) : 20;
  if (!(joules >= 1 && joules <= 10_000)) throw new InputError('"efficiency" must be the joules per terahash of the machine, for example 17.5.');

  const asked = q.block_height?.trim() ?? '', named = asked.replace(/^(?:block\s*)?#?/i, '');
  if (asked) {
    if (!/^(\d{1,9}|\d{1,3}(,\d{3}){1,2})$/.test(named)) throw new InputError('"block_height" must be the number of a Bitcoin block, for example 800000.');
    return atHeight(Number(named.replace(/,/g, '')), UNITS[unit], unit, /average/.test(q.fees ?? ''));
  }
  const [{ tip: last, first, name }, round] = await Promise.all([
    read(async (s) => {
      const tip = await s.tip();
      if (!(tip.height > 900_000) || !(tip.difficulty > 1e12)) throw new UpstreamError('Bitcoin: broken chain data');
      // Miners set the time of a block themselves, up to two hours ahead.
      const age = Date.now() / 1000 - tip.time;
      if (!(age > -7200 && age < 4 * 3600)) throw new UpstreamError('Bitcoin: the last block has no usable time');
      return { tip, first: await s.block(tip.height - (tip.height % EPOCH)) };
    }),
    evm('ethereum').readContract({ address: PRICE, abi: ROUND, functionName: 'latestRoundData' }).catch(() => null),
  ]);
  const { height, difficulty, time: tip } = last, start = first.height, now = Date.now() / 1000;
  // The next block decides what a miner can earn from now on.
  const subsidy = subsidyAt(height + 1), { fees, blocks: counted } = await averageFees(height);
  const sample = counted === DAY_BLOCKS ? `the last ${DAY_BLOCKS} blocks` : `${counted} of the last ${DAY_BLOCKS} blocks`;
  // Bitcoin compares the time of 2,015 intervals with 2,016 targets, and changes difficulty by a factor of 4 at most.
  const done = height - start, left = EPOCH - done, seconds = tip - first.time, target = EPOCH * 600;
  const change = done >= DAY_BLOCKS && seconds > 0 ? target / Math.min(Math.max((seconds / done) * (EPOCH - 1), target / 4), target * 4) : null;
  if (left <= 2 && last.behind) throw new UpstreamError('Bitcoin node: it is not up to date, and the difficulty changes in these blocks');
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
    network: 'bitcoin', unit: `${unit}H/s per day`, hashprice_sats_per_ph_day: Number((perPh * 1e8).toFixed(6)), hashrate_eh_s: Number(network(used).toFixed(6)), fees_from: `average of ${sample}`, hashprice_usd_per_ph_day: price === null ? null : Number((perPh * price).toFixed(6)), hashprice_usd: dollars === null ? null : Number(dollars.toPrecision(8)), hashprice_btc: Number(amount.toPrecision(10)), btc_usd: price, difficulty: used,
    block_subsidy_btc: subsidy / 1e8, average_fees_btc: Number((fees / 1e8).toFixed(8)), fee_share_percent: Number(share.toFixed(2)), break_even_usd_per_kwh: breakEven === null ? null : Number(breakEven.toFixed(4)), efficiency_j_per_th: joules,
    next_difficulty_change_percent: drift === null ? null : Number(drift.toFixed(2)), blocks_to_next_difficulty: left, block: height, source: `${name}; average fees from mempool.space or the node; price from Chainlink BTC/USD on Ethereum`, as_of: new Date(tip * 1000).toISOString(),
    answer: `1 ${unit}H/s of Bitcoin mining earns about ${earns} per day before costs, at block ${height}. This uses difficulty ${(used / 1e12).toFixed(2)}T, the block subsidy of ${subsidy / 1e8} BTC and average fees of ${(fees / 1e8).toFixed(4)} BTC per block over ${sample} (${share.toFixed(1)}% of the reward)${priced}.${profit} Pool fees are not taken off.${turn}`,
  };
}

/** The hashprice of one past block: its whole subsidy and fees, at the difficulty that it was mined at. */
async function atHeight(at: number, scale: number, unit: string, mean = false): Promise<Answer> {
  const own = await read(async (s) => {
    const tip = await s.tip();
    if (at > tip.height && tip.behind) throw new UpstreamError('Bitcoin node: it is behind');
    if (at > tip.height) throw new InputError(`Bitcoin has no block ${at} yet. The latest one is ${tip.height}.`);
    return { ...(await s.block(at)), since: tip.height - at };
  });
  // The caller can ask for the fees of the 144 blocks up to this one. They can lie in another epoch of difficulty, so the difficulty of the last one counts.
  const day = mean && at >= DAY_BLOCKS ? await averageFees(at).catch(() => null) : null;
  if (day) own.fees = Math.round(day.fees);
  const { difficulty } = own, subsidy = subsidyAt(at), reward = subsidy + own.fees, perPh = btcPerPh(difficulty, reward), amount = perPh * scale;
  const round = (n: number) => Number((n * 1e8).toFixed(6)), when = new Date(own.time * 1000).toISOString();
  const text = (n: number) => round(n).toLocaleString('en-US', { maximumFractionDigits: 2 });
  return {
    network: 'bitcoin', unit: `${unit}H/s per day`, hashprice_sats_per_ph_day: round(perPh), hashprice_usd_per_ph_day: null, hashprice_usd: null, hashprice_btc: Number(amount.toPrecision(10)), btc_usd: null, hashrate_eh_s: Number(network(difficulty).toPrecision(12)), difficulty,
    block_subsidy_btc: subsidy / 1e8, block_fees_btc: own.fees / 1e8, fee_share_percent: reward ? Number(((own.fees / reward) * 100).toFixed(2)) : 0, fees_from: day ? `average of the ${day.blocks} blocks up to this one` : 'this block', block: at, blocks_since: own.since, source: own.name, as_of: when,
    answer: `At block ${at} (${when}), the Bitcoin hashprice was ${text(perPh)} satoshis per PH/s per day (${coins(perPh)} BTC)${unit === 'P' ? '' : `, which is ${text(amount)} satoshis (${/[MG]/.test(unit) && amount < 1e-9 ? amount.toPrecision(4) : amount.toFixed(12).replace(/\.?0+$/, '')} BTC) per ${unit}H/s per day`}. It takes ${day ? `the subsidy and the average fees of the ${day.blocks} blocks that end at this one` : 'all that this block could pay'}, ${subsidy / 1e8} BTC of subsidy and ${coins(own.fees / 1e8) || '0'} BTC of fees (${reward ? ((own.fees / reward) * 100).toFixed(2) : '0'}% of the reward${reward && own.fees ? `: ${text(perPh * subsidy / reward)} satoshis of the hashprice come from the subsidy and ${text(perPh * own.fees / reward)} from fees` : ''}), at its difficulty of ${difficulty < 1e9 ? difficulty.toLocaleString('en-US') : `${(difficulty / 1e12).toFixed(2)}T`}, which stands for a network of ${network(difficulty).toLocaleString('en-US', { maximumSignificantDigits: 5 })} EH/s. ${day ? '' : `${mean ? 'The average fees of the 144 blocks could not be read now, so the fees are those of this one block. ' : ''}The fees of one block jump up and down, so blocks next to it can differ. `} No value in dollars is given, because the price at that time was not read. It is income before electricity and pool fees.`,
  };
}
