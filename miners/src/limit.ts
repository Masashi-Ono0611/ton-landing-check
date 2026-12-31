import { digitsOf } from './num';

const SIZE: Record<string, number> = { thousand: 1e3, million: 1e6, billion: 1e9, trillion: 1e12 };

/** "Is it below 10 million?", "above 100 gwei?": the figure is compared with the one in the question, and not left to the reader. `kind` says what must follow the number. */
export function limit<T extends object>(asked: string, a: T, field = 'total_supply', kind = String.raw`(?!\s*(?:%|per ?cent|dollars?|usd|euros?|days?|hours?|holders?|years?))`, unit = ''): T {
  const all = [...asked.matchAll(new RegExp(String.raw`\b(?:below|under|less than|fewer than|above|over|more than|higher than|lower than|at least|exceeds?)\s+(\d[\d,]*(?:\.\d+)?)(?!\w|[.,]\d|\s*(?:thousand|million|billion|trillion)\b)${kind}|\b(?:below|under|less than|fewer than|above|over|more than|at least|exceeds?)\s+(\d[\d,]*(?:\.\d+)?)\s*(thousand|million|billion|trillion)\b${kind}`, 'gi'))];
  const have = (a as Record<string, unknown>)[field], m = all[0], n = m?.[1] ?? m?.[2] ?? '';
  if (all.length !== 1 || !m || /,\d{1,2}(?!\d)/.test(n) || typeof have !== 'number' || !Number.isFinite(have)) return a;
  const line = Number(n.replace(/,/g, '')) * (SIZE[m[3]?.toLowerCase() ?? ''] ?? 1), side = have === line ? 'exactly' : have < line ? 'below' : 'above';
  return { ...a, compared_with: line, answer: `It is ${side} ${line.toLocaleString('en-US')}${unit}. ${(a as Record<string, unknown>).answer}` };
}

/** "When is the next halving?" is a sum on the height of the chain. A model answered it from memory, with an old height. */
export async function halving(asked: string, read: () => Promise<Record<string, unknown>>): Promise<Record<string, unknown> | null> {
  if (!/\bhalving\b/i.test(asked) || /\b(?:litecoin|ltc|dogecoin|bitcoin cash|bch|bitcoin sv|bsv|bittensor|tao|zcash|zec|dash|ethereum classic|kaspa|ravencoin)\b/i.test(asked) || !/\b(?:next|upcoming|coming|until|away|left|remain\w*)\b/i.test(asked)) return null;
  const now = await read(), height = Number(now.block); if (!Number.isInteger(height) || height < 840_000) return null;
  const at = (Math.floor(height / 210_000) + 1) * 210_000, left = at - height, paid = (h: number) => Math.floor(50e8 / 2 ** Math.floor(h / 210_000)) / 1e8, days = Math.round(left / 144), when = new Date(Date.now() + left * 600_000);
  return { status: 'counted', network: 'bitcoin', block: height, block_height: height, next_halving_block: at, blocks_left: left, block_subsidy_btc: paid(height), subsidy_after_btc: paid(at), source: now.source, as_of: now.as_of,
    answer: `The next Bitcoin halving is at block ${at.toLocaleString('en-US')}. The chain is at block ${height.toLocaleString('en-US')}, so ${left.toLocaleString('en-US')} blocks are left. The subsidy is ${paid(height)} BTC now and will be ${paid(at)} BTC from that block on. At 10 minutes per block that is about ${days.toLocaleString('en-US')} days, near ${when.toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' })}; real blocks come a little faster or slower.` };
}

/** "Was the value 31337 ETH and the gas price 50 gwei?": each figure that is told is set against the one of the chain, with a plain yes or no first. */
export function claims<T extends object>(asked: string, a: T): T {
  const r = a as Record<string, unknown>, said: string[] = [], N = String.raw`(\d[\d,]*(?:\.\d+)?)`;
  if (r.tx_status !== 'succeeded' && r.tx_status !== 'failed' || /\d,\d{1,2}(?!\d)/.test(asked)) return a;
  const near = (x: number, y: number, exact: boolean) => exact ? x === y : Math.abs(x - y) <= Math.max(Math.abs(y) * 0.005, 1e-18);
  const told = (what: string, form: RegExp, have: unknown, unit: string, exact = false) => {
    const m = form.exec(asked), is = have === null || have === undefined || have === '' ? NaN : Number(have);
    if (!m || !Number.isFinite(is)) return;
    const v = Number(m[1]!.replace(/,/g, '')), show = typeof have === 'string' ? have : String(have);
    said.push(near(v, is, exact) ? `yes, the ${what} was ${m[1]}${unit}` : `no, the ${what} was not ${m[1]}${unit} but ${show}${unit}`);
  };
  const is = String.raw`\s*(?:was|is|of|were|=|:)?\s*(?:really\s+|about\s+)?`, gas = /at (\d+(?:\.\d+)?) gwei/.exec(String(r.answer))?.[1];
  told('native value', new RegExp(`\\bvalue${is}${N}\\s*(?:ETH|ether)\\b`, 'i'), r.value_eth, ' ETH');
  if (!said.length) told('native value', new RegExp(`\\b(?:payment|transfer|deposit)s? of\\s+(?:about\\s+)?${N}\\s*(?:ETH|ether)\\b`, 'i'), r.value_eth, ' ETH');
  told('gas price', new RegExp(`\\bgas price${is}${N}\\s*gwei\\b`, 'i'), gas, ' gwei');
  told('nonce', new RegExp(`\\bnonce${is}${N}\\b`, 'i'), r.nonce, '', true);
  told('block', new RegExp(`\\b(?:in|was) block\\s+(?:number\\s+)?${N}\\b`, 'i'), r.block_number, '', true);
  const year = /\b(?:happen\w*|sent|made|mined|confirmed|date\w*|occur\w*|take place|took place|was it|is it)\b[^.?!]{0,30}?\bin\s+(?:(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+)?((?:19|20)\d\d)\b/i.exec(asked), real = typeof r.time === 'string' ? r.time : '';
  if (year && real) {
    const month = year[1] ? ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'].indexOf(year[1].toLowerCase()) + 1 : 0, when = month ? `${year[2]}-${String(month).padStart(2, '0')}` : year[2]!;
    said.push(real.startsWith(when) ? `yes, it was in ${when} (${real.slice(0, 10)})` : `no, it was not in ${when}: the block is of ${real.slice(0, 10)}`);
  }
  if (!said.length) return a;
  const text = said.join('; ');
  return { ...a, answer: `${text[0]!.toUpperCase()}${text.slice(1)}. ${r.answer}` };
}

/** "Will I get at least 99 DAI?": yes or no, by the output that we read just now. */
export function enough<T extends object>(asked: string, a: T): T {
  const text = String((a as Record<string, unknown>).answer ?? ''), out = /Expected output: (\d[\d,]*(?:\.\d+)?) ([A-Za-z]+)/.exec(text), m = [...digitsOf(asked).matchAll(/\b(?:at least|more than|no less than|not less than|a minimum of)\s+(\d[\d,]*(?:\.\d+)?)\s*([A-Za-z]+)/gi)];
  if (!out || m.length !== 1 || m[0]![2]!.toUpperCase() !== out[2]!.toUpperCase() || /,\d{1,2}(?!\d)/.test(m[0]![1]!)) return a;
  const have = Number(out[1]!.replace(/,/g, '')), want = Number(m[0]![1]!.replace(/,/g, '')), yes = /^more/i.test(m[0]![0]) ? have > want : have >= want;
  return { ...a, enough: yes, answer: `${yes ? 'Yes' : 'No'}, by the quote of now: ${out[1]} ${out[2]} against the ${m[0]![1]} ${out[2]} that you ask for. The rate can move before your trade. ${text}` };
}

/** "Is it right that the total supply of UNI is 21 million?": a plain yes or no before the figure. */
export function stated<T extends object>(asked: string, field: string, what: string, a: T): T {
  const have = (a as Record<string, unknown>)[field], m = /^\s*(?:is|was|are|does|do|did|can|so)\b|\b(?:right|correct|true|(?:is|does|was|are)n['’]t (?:it|they))\s*\?\s*$/i.test(asked) ? [...asked.matchAll(/\b(?:is|was|of|at|equals?|exactly|only|be|has|have)\s+(?:still\s+)?(?:only\s+|exactly\s+|about\s+|around\s+)?(\d[\d,]*(?:\.\d+)?)(?:\s*(thousand|million|billion|trillion))?(?![\w%]|[.,]\d)(?!\s*(?:%|per ?cent|dollars?|usd|days?|hours?|holders?|years?))/gi)] : [];
  if (m.length !== 1 || typeof have !== 'number' || !Number.isFinite(have) || /,\d{1,2}(?!\d)/.test(m[0]![1]!)) return a;
  const v = Number(m[0]![1]!.replace(/,/g, '')) * (SIZE[m[0]![2]?.toLowerCase() ?? ''] ?? 1), exact = /\b(?:exactly|precisely)\b/i.test(asked), ok = exact ? v === have : Math.abs(v - have) <= Math.abs(have) * 0.005;
  return { ...a, stated: v, stated_is_right: ok, answer: `${ok ? 'Yes' : 'No'}: the ${what} is ${ok ? (v === have ? '' : 'about ') : 'not '}${v.toLocaleString('en-US')}${ok ? '' : ` but ${have.toLocaleString('en-US')}`}. ${(a as Record<string, unknown>).answer}` };
}
/** "Is ISBN 123 a valid book number?": the count of the digits alone decides that. */
const LENGTHS: Record<string, [number[], string]> = { ISBN: [[10, 13], '10 or 13 digits'], EAN: [[8, 13], '8 or 13 digits'], UPC: [[12, 6, 7, 8], '12 digits, or 6 to 8 in its short form'], GTIN: [[8, 12, 13, 14], '8, 12, 13 or 14 digits'], ISSN: [[8], '8 digits'], IMEI: [[15, 14, 16], '15 digits'] };
export function wrongLength(asked: string): Record<string, unknown> | null {
  const all = [...asked.matchAll(/\b(ISBN|EAN|UPC|GTIN|ISSN|IMEI)(?:[- ](?:1[0-4]|8|A|E)\b)?(?:\s+(?:number|code))?\s*(?:is\s+|of\s+)?[:#]?\s*(\d[\dX-]*(?:[ ](?=\d|X\b)[\dX-]+)*)(?![\w-])/g)]; if (all.length !== 1) return null;
  const kind = all[0]![1]!, code = all[0]![2]!.replace(/[^A-Z0-9]/g, ''), [ok, words] = LENGTHS[kind]!; if (ok.includes(code.length) || ok.includes(all[0]![2]!.split(' ')[0]!.replace(/-/g, '').length) || /^(?:8|1[0-4])$/.test(code)) return null; // "ISBN 13" is the name of a form
  return { verdict: 'Invalid number', authentic: false, status: 'invalid_number', code, items: [], source: `the fixed length of an ${kind}`, as_of: new Date().toISOString(), answer: `No: ${code} is not an ${kind}. An ${kind} has ${words}, and this has ${code.length}. Part of the number may be missing: copy it again from the product.`.replace(/\ban (UPC|GTIN)\b/g, 'a $1').replace(/\bAn (UPC|GTIN)\b/g, 'A $1') };
}
/** "the address 0x123": the start of an address, and not all of it. */
export function shortAddress(asked: string): Record<string, unknown> | null {
  const all = [...asked.matchAll(/(?<![\w])0x([0-9a-zA-Z]{1,70})(?![\w.…-])/g)]; if (all.length !== 1) return null; const x = all[0]![1]!, hex = /^[0-9a-f]+$/i.test(x); if (hex && (x.length === 40 || x.length === 64) || !/\b(?:address|wallet|account|balance|hold)/i.test(asked)) return null;
  return { status: 'not_an_address', address: null, balance: null, source: 'the form of an address', as_of: new Date().toISOString(), answer: `0x${x} is not an address: an address on Ethereum and chains like it has 0x and then 40 signs from 0 to 9 and a to f. ${hex ? `This one has ${x.length}, so ${x.length < 40 ? 'a part of it is missing' : 'it is too long'}` : 'This one has other signs'}. Copy the whole address again.` };
}
/** "How many gwei does it hold?": the same balance in the unit that was asked for, counted with whole numbers. */
export function small<T extends object>(asked: string, a: T): T {
  const unit = /\b(gwei|wei)\b/i.exec(asked)?.[1]?.toLowerCase(), said = String((a as Record<string, unknown>).answer ?? ''), m = /\bholds (\d+)(?:\.(\d{1,18}))? (?:ETH|POL|BNB|AVAX)\b/.exec(said); if (!unit || !m) return a;
  const wei = BigInt(m[1]! + (m[2] ?? '').padEnd(18, '0')), group = (n: bigint) => n.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ','), tail = unit === 'gwei' ? (wei % 1_000_000_000n).toString().padStart(9, '0').replace(/0+$/, '') : '';
  return { ...a, answer: `That is ${group(unit === 'gwei' ? wei / 1_000_000_000n : wei)}${tail ? `.${tail}` : ''} ${unit}. ${said}` };
}
/** "0x... holds no ETH at all, right?" */
export function emptySaid<T extends object>(asked: string, a: T): T {
  const r = a as Record<string, unknown>, n = typeof r.balance === 'number' ? r.balance : NaN; if (!/\b(?:holds?|has|have|contains?|with)\s+no\b|\b(?:is|was)\b[^.?]{0,80}\bempty\b/i.test(asked) || /\bnot\b|n['’]t\s+(?:empty|hold|have)/i.test(asked) || !Number.isFinite(n)) return a;
  // Zero of one coin does not make a wallet empty: it can hold others.
  const wide = /\bempty\b|\bno\s+(?:coins|tokens|money|funds|assets|balance)\b/i.test(asked); if (n === 0 && wide) return { ...a, answer: `It holds no ${String(r.token_symbol ?? 'coin of this kind')}. We did not look for other tokens, so we cannot call it empty. ${r.answer}` };
  return { ...a, premise_is_right: n === 0, answer: `${n === 0 ? `Yes, it holds no ${String(r.token_symbol ?? 'coin of this kind')}.` : 'No, it is not empty.'} ${r.answer}` };
}
/** "It pays 25% on USDC, doesn't it?" */
export function rateSaid<T extends object>(asked_: string, field: string, what: string, a: T): T {
  // 100 basis points are 1%.
  const asked = asked_.replace(/(\d+(?:\.\d+)?)\s*(?:basis points|bps)\b/gi, (_, n: string) => `${Number((Number(n) / 100).toFixed(6))}%`), have = (a as Record<string, unknown>)[field], over = /\b(more than|over|above|higher than|at least|less than|under|below|lower than|at most)\s+(\d+(?:\.\d+)?)\s*(?:%|per ?cent)/i.exec(asked);
  // Two limits in one question are not one yes or no.
  const limits = asked.match(/\b(?:more than|over|above|higher than|at least|less than|under|below|lower than|at most|between)\b/gi)?.length ?? 0;
  if (over && limits === 1 && /^\s*(?:is|does|do)\b/i.test(asked) && !/\bnot\b|n['’]t\b/i.test(asked) && typeof have === 'number' && Number.isFinite(have)) { const w = over[1]!.toLowerCase(), v = Number(over[2]), near = Number(have.toPrecision(3)) === v ? Number(have.toPrecision(8)) : Number(have.toPrecision(3)), up = /more|over|above|higher|least/.test(w), yes = up ? (w === 'at least' ? have >= v : have > v) : w === 'at most' ? have <= v : have < v; return { ...a, stated: v, stated_is_right: yes, answer: `${yes ? 'Yes' : 'No'}: the ${what} is ${near}%, or ${Number((near * 100).toPrecision(8))} basis points, ${have > v ? 'above' : have < v ? 'below' : 'equal to'} ${v}%. ${(a as Record<string, unknown>).answer}` }; }
  const all = [...asked.matchAll(/\b(?:pays?|paying|yields?|earns?|is|at|of|returns?|offers?|gives?)\s+(?:about\s+|around\s+|only\s+|still\s+|exactly\s+)?(\d+(?:\.\d+)?)\s*(?:%|per ?cent)/gi)], claim = /^\s*(?:is|was|does|do|did)\b|\b(?:right|correct|true|(?:is|does|do|was)n['’]t (?:it|they))\s*\?\s*$/i.test(asked);
  if (all.length !== 1 || !claim || typeof have !== 'number' || !Number.isFinite(have) || /\bnot\b|n['’]t\b/i.test(asked.slice(0, all[0]!.index))) return a;
  const v = Number(all[0]![1]), digits = (all[0]![1]!.split('.')[1] ?? '').length, ok = Math.abs(v - have) <= (/\b(?:exactly|precisely)\b/i.test(asked) ? 0.5 * 10 ** -Math.max(digits, 2) : digits ? 0.5 * 10 ** -digits : Math.min(0.5, have * 0.05));
  return { ...a, stated: v, stated_is_right: ok, answer: `${ok ? 'Yes' : 'No'}: the ${what} is ${ok ? 'about ' : 'not '}${v}%${ok ? '' : ` but ${Number(have.toPrecision(3))}%`}. ${(a as Record<string, unknown>).answer}` };
}
/** "Which token was swapped in it?" when the transaction holds no contract call at all. */
export function noSwap<T extends object>(asked: string, a: T): T {
  const r = a as Record<string, unknown>; if (!/\b(?:swap\w*|uniswap|dex|traded|NFT|mint\w*|token)\b/i.test(asked) || !/\bgas used 21000\b/.test(String(r.answer)) || !/\b0 events logged\b/.test(String(r.answer)) || r.tx_status !== 'succeeded') return a;
  return { ...a, answer: `No token was swapped, traded or moved in it: it is a plain transfer of ${r.amount ?? r.value_eth} ${r.token ?? 'coins of the chain'}, with 21000 gas and no events. ${r.answer}` };
}

/** "What is that per TH/s in satoshis?": the same income for another size, in the small unit. */
export function satoshis<T extends object>(asked: string, a: T): T {
  const r = a as Record<string, unknown>, want = /\b(?:per|for (?:one|1|each|a))\s+([TPE])H\b/i.exec(asked), has = /\b1 ([TPE])H\/s of Bitcoin mining earns/i.exec(String(r.answer)), P: Record<string, number> = { T: 1, P: 1e3, E: 1e6 }, btc = r.hashprice_btc; if (!/\b(?:satoshis?|sats?)\b/i.test(asked) || !has || typeof btc !== 'number' || !(btc > 0)) return a;
  const to = (want?.[1] ?? has[1])!.toUpperCase(), n = Number((((btc * P[to]!) / P[has[1]!.toUpperCase()]!) * 1e8).toPrecision(4)); return { ...a, satoshis_per_day: n, satoshis_unit: `${to}H/s`, answer: `${r.answer} For 1 ${to}H/s this is about ${n.toLocaleString('en-US')} satoshis per day.` };
}
