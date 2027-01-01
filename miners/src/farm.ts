import { TOKENS } from './tokens';
/** Money that the pool gives back, and no charge. */
const REBATE = /^(?![^]*\b(?:charge[sd]?|hosting|rent|(?:no|without|not|never|instead of|minus|less|after)\s+(?:an?\s+|any\s+|the\s+)?(?:fee\s+)?(?:rebates?|bonus|cashback|refunds?))\b)(?![^]*\bfees?\s+(?:of|is|was)\b)[^]*\b(?:fee\s+)?(?:rebates?|bonus|cashback|refunds?)\b/i;
const POWER = /(?:\$\s?(\d*\.?\d+)|(\d*\.?\d+)\s*(cents?|¢|dollars?|usd))\s*(?:per|a|an|\/)\s*(?:kwh|kilowatt[- ]?hour)/i;
const N = String.raw`(\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?)`, num = (x: string) => Number(x.replace(/,/g, ''));

/** "12 Antminer S21 miners, 200 TH/s and 3,500 W each": the machines of the asker. Null when a part is missing or stands there twice. */
export function machines(s: string): { count: number; th: number; watts: number; joules: number } | null {
  const h = [...s.matchAll(new RegExp(N + String.raw`\s*(TH|PH)(?:\/s|ps)?\b`, 'gi'))], w = [...s.matchAll(new RegExp(N + String.raw`\s*(kW|W|watts?|kilowatts?)\b(?!\s*h)`, 'gi'))];
  if (h.length !== 1 || w.length !== 1) return null;
  const n = /\b(\d{1,5})\s+(?:[\w-]+\s+){0,5}?(?:miners?|machines?|rigs?|units?|ASICs?|Antminers?|Whatsminers?)\b/i.exec(s), count = n ? Number(n[1]) : 1;
  const th = num(h[0]![1]!) * (/^P/i.test(h[0]![2]!) ? 1000 : 1), watts = num(w[0]![1]!) * (/^k/i.test(w[0]![2]!) ? 1000 : 1);
  if (!n && /\b(?:miners|machines|rigs|units|ASICs|Antminers|Whatsminers|fleet|farm|each|dozen|several|two|three|four|five|six|seven|eight|nine|ten|twelve|twenty|hundred)\b/i.test(s)) return null;
  // Without "each" the numbers can stand for one machine or for all.
  if (!(th > 0 && watts > 0 && count > 0) || (count > 1 && !/\beach\b|\bper (?:machine|miner|unit|rig)\b/i.test(s))) return null;
  const joules = watts / th;
  return joules >= 5 && joules <= 200 ? { count, th, watts, joules } : null;
}

/** The whole farm for one day, from the income of one PH/s. */
export function farm(s: string, a: Record<string, unknown>): Record<string, unknown> | null {
  const m = machines(s), p = POWER.exec(s), income = a.hashprice_usd_per_ph_day, sats = a.hashprice_sats_per_ph_day;
  if (!m || !p || typeof income !== 'number') return null;
  const price = Number(p[1] ?? p[2]) / (/^(?:cent|¢)/i.test(p[3] ?? '') ? 100 : 1);
  if (!(price > 0) || price > 5) return null;
  const all = m.th * m.count, earn = (income * all) / 1000, kwh = (m.watts * m.count * 24) / 1000, cost = kwh * price, left = earn - cost, even = earn / kwh, one = m.count === 1;
  const usd = (n: number) => `$${Math.abs(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`, cents = (n: number) => Number(n.toFixed(2)), plain = (n: number, d = 1) => n.toLocaleString('en-US', { maximumFractionDigits: d });
  return {
    machines: m.count, efficiency_j_per_th: cents(m.joules), your_hashrate: `${plain(all)} TH/s`, your_income_usd_per_day: cents(earn), your_income_btc_per_day: typeof sats === 'number' ? Number(((sats / 1e8) * (all / 1000)).toPrecision(8)) : null,
    power_kwh_per_day: cents(kwh), power_price_usd_per_kwh: price, power_cost_usd_per_day: cents(cost), profit_usd_per_day: cents(left), break_even_usd_per_kwh: Number(even.toFixed(4)),
    answer: `${left > 0 ? `Yes, about ${usd(left)} a day is left after power` : `No, about ${usd(left)} a day is lost`} at $${price} per kWh. ${one ? 'The machine earns' : `The ${m.count} machines together earn`} about ${usd(earn)} a day (${plain(all)} TH/s at $${(income / 1000).toFixed(4)} per TH/s) and ${one ? 'uses' : 'use'} ${plain(kwh)} kWh, which costs ${usd(cost)}. Income and power are equal at about $${even.toFixed(4)} per kWh. We took ${plain(m.watts)} W and ${plain(m.th)} TH/s for one machine from your question, which is ${m.joules.toFixed(1)} J/TH. Pool fees, cooling and the price of the machines are not counted. This is the income of now${typeof a.btc_usd === 'number' ? `, at $${a.btc_usd.toLocaleString('en-US')} per BTC` : ''}, and it changes with the price and the difficulty.`,
  };
}

/** "The host charges a fixed 2,500 satoshis daily for a 220 TH/s miner. What percentage of the gross revenue is that?" */
export function feeShare<T extends object>(s: string, a: T): T {
  const x = a as Record<string, unknown>, sats = x.hashprice_sats_per_ph_day, N = String.raw`(\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?)`, fee = [...s.matchAll(new RegExp(String.raw`${N}\s*(satoshis?|sats?|BTC)\s+(?:daily|(?:per|a|each|every)\s+day)\b`, 'gi'))], rig = [...s.matchAll(new RegExp(String.raw`${N}\s*([TPE])H(?:\/s|ps)?\b`, 'g'))];
  if (typeof sats !== 'number' || !(sats > 0) || typeof x.answer !== 'string' || fee.length !== 1 || rig.length !== 1 || !/\b(?:charg\w*|fees?|costs?|rent|pays?|paid)\b[^.?!]{0,60}$/i.test(s.slice(0, fee[0]!.index!)) || /\b(?:earn\w*|mak(?:es?|ing)|produc\w*|yield\w*|receiv\w*|generat\w*|revenue|income)\b[^.?!]{0,40}$/i.test(s.slice(0, fee[0]!.index!)) || /\b(?:remains?|left|keep|after)\b/i.test(s) || !/\b(?:what|which)\s+(?:percent(?:age)?|share|fraction)\b/i.test(s) || /\b(?:(?:each|per|every) (?:machine|miner|unit|rig)|two|three|four|five|six|seven|eight|nine|ten|\d+\s+(?:\w+\s+)?(?:miners|machines|rigs|units)|uptime|pool fee|electricity|power cost)\b|\bhours?\b|\d\s?%/i.test(s)) return a;
  const v = (t: string) => Number(t.replace(/,/g, '')), cost = v(fee[0]![1]!) * (/^btc/i.test(fee[0]![2]!) ? 1e8 : 1), gross = sats * v(rig[0]![1]!) * ({ T: 0.001, P: 1, E: 1000 } as Record<string, number>)[rig[0]![2]!]!, n = (t: number) => Math.round(t).toLocaleString('en-US'); if (!(gross > 0)) return a;
  const part = (cost / gross) * 100; return { ...a, gross_sats_per_day: Math.round(gross), fee_share_of_gross_percent: Number(part.toFixed(2)), answer: REBATE.test(s) ? `The rebate adds about ${part.toFixed(2)}% to the gross revenue: ${n(cost)} satoshis per day on top of about ${n(gross)} that ${rig[0]![1]} ${rig[0]![2]}H/s earns before costs, so ${n(gross + cost)} in all. ${x.answer.replace(/^.*? in 30 days\. /s, '')}` : `${part.toFixed(2)}% of the gross revenue: the charge is ${n(cost)} satoshis per day, and ${rig[0]![1]} ${rig[0]![2]}H/s earns about ${n(gross)} satoshis per day before costs.${part > 100 ? ' So the charge is more than the whole revenue.' : ` ${n(gross - cost)} satoshis per day are left before power.`} ${x.answer.replace(/^.*? in 30 days\. /s, '')}` };
}
/** "One million satoshis over seven days: what constant hashrate?" The goal per day over what one PH/s earns in a day. */
export function needed<T extends object>(s: string, a: T): T {
  const W = ['one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen'], x = a as Record<string, unknown>, sats = x.hashprice_sats_per_ph_day, N = String.raw`(\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?|${W.join('|')})`, v = (t: string) => (W.indexOf(t.toLowerCase()) >= 0 ? W.indexOf(t.toLowerCase()) + 1 : Number(t.replace(/,/g, '')));
  const goal = [...s.matchAll(new RegExp(String.raw`(?<![\d.,])\b${N}\s*(thousand\s+|million\s+)?(satoshis?|sats?|BTC|bitcoins?)\b`, 'gi'))], span = [...s.matchAll(new RegExp(String.raw`\b(?:over|in|within|during|for)\s+(?:the\s+|a\s+)?(?:next\s+)?${N}[\s-]+(days?|weeks?)\b`, 'gi'))];
  if (typeof sats !== 'number' || !(sats > 0) || typeof x.answer !== 'string' || goal.length !== 1 || span.length !== 1 || !/\b(?:what|which|how much|how many)\b[^.?!]{0,40}\b(?:hash ?rate|hash ?power|[TPE]H(?:\/s)?)\b/i.test(s) || /\d\s*[TPE]H(?:\/s|ps)?\b|\d\s?%|\b(?:net|profit|pool fees?|electricity|power cost|uptime|per (?:machine|miner|rig)|each|daily|per day|every day)\b/i.test(s)) return a;
  const sum = v(goal[0]![1]!) * (/^t/i.test(goal[0]![2] ?? '') ? 1e3 : goal[0]![2] ? 1e6 : 1) * (/^b/i.test(goal[0]![3]!) ? 1e8 : 1), days = v(span[0]![1]!) * (/^w/i.test(span[0]![2]!) ? 7 : 1), ph = sum / days / sats, n = (t: number) => t.toLocaleString('en-US', { maximumFractionDigits: 2 }); if (!(ph > 0) || !Number.isFinite(ph)) return a;
  return { ...a, needed_ph_per_s: Number(ph.toPrecision(5)), answer: `About ${Number(ph.toPrecision(4))} PH/s: ${n(sum)} satoshis over ${days} day${days === 1 ? '' : 's'} are ${n(sum / days)} per day, and one PH/s earns ${n(sats)} satoshis per day at this hashprice. This is the expected gross output, if the difficulty and the fees stay as they were. ${x.answer}` };
}
/** "180 TH/s for sixteen hours and 420 TH/s for the remaining eight hours each day": the shares of the day, added up. */
export function schedule<T extends object>(s: string, a: T): T {
  const N = ['', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen', 'twenty'], x = a as Record<string, unknown>, sats = x.hashprice_sats_per_ph_day;
  const m = [...s.matchAll(new RegExp(String.raw`(\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?)\s*([TPE])H(?:\/s|ps)?\s+(?:for|during|over)\s+(?:the\s+)?(?:first\s+|next\s+|remaining\s+|other\s+|last\s+)?(\d{1,2}(?:\.\d+)?|${N.slice(1).join('|')})\s+hours?\b`, 'gi'))];
  if (m.length < 2 || m.length > 5 || typeof sats !== 'number' || typeof x.answer !== 'string' || m.length !== (s.match(/\d\s*[TPE]H(?:\/s|ps)?\b/gi) ?? []).length || m.length !== (s.match(/\bhours?\b/gi) ?? []).length || /\b(?:or|versus|vs|instead|rather|better|worse|compare\w*|difference|whichever|either)\b|\bwhich\b|\b(?:each|per) (?:machine|miner|unit|rig)\b|\b(?:miners|machines|rigs|units)\b|\b(?:net|profit|pool fee|electricity|power)\b|%/i.test(s)) return a;
  const rows = m.map((r) => ({ text: `${r[1]} ${r[2]!.toUpperCase()}H/s`, ph: Number(r[1]!.replace(/,/g, '')) * ({ T: 0.001, P: 1, E: 1000 } as Record<string, number>)[r[2]!.toUpperCase()]!, h: N.indexOf(r[3]!.toLowerCase()) > 0 ? N.indexOf(r[3]!.toLowerCase()) : Number(r[3]) })), hours = rows.reduce((t, r) => t + r.h, 0); if (!(hours > 0) || hours > 24) return a;
  const part = rows.map((r) => (sats * r.ph * r.h) / 24), sum = part.reduce((t, v) => t + v, 0), n = (v: number) => Math.round(v).toLocaleString('en-US');
  const rest = x.answer.replace(/^.*? in 30 days\. /s, '');
  return { ...a, your_hashrate: null, your_income_btc_per_day: Number((sum / 1e8).toFixed(8)), your_income_usd_per_day: null, earned_sats_per_day: Math.round(sum), answer: `About ${n(sum)} satoshis (${(sum / 1e8).toFixed(8)} BTC) for ${hours} hours before costs: ${rows.map((r, i) => `${r.text} for ${r.h} hours gives ${n(part[i]!)}`).join(', ')}. ${rest}` };
}
/** "How many satoshis did each kilowatt-hour generate?": the income of a day over the power of a day. */
export function perKwh<T extends object>(s: string, a: T): T {
  const x = a as Record<string, unknown>, m = machines(s.replace(/\beach (?=kwh\b|kilowatt[- ]?hour)/gi, 'a ')), sats = x.hashprice_sats_per_ph_day;
  if (!m || typeof sats !== 'number' || typeof x.answer !== 'string' || !/\b(?:satoshis?|sats?)\b/i.test(s) || !/\b(?:per|each|every|an?)\s+(?:kwh|kilowatt[- ]?hour)\b|\/\s?kwh\b/i.test(s) || /\b(?:net|profit|after|pool fee)\b/i.test(s)) return a;
  // "Limit electricity to 65% of expected gross mining receipts": the highest price is that share of the income.
  const pct = [...s.matchAll(/(?<![\d.])(\d{1,3}(?:\.\d+)?)\s?%/g)], cap = /(?<![\d.])(\d{1,2}(?:\.\d+)?)\s?%\s+of\s+(?:the\s+|its\s+|our\s+)?(?:\w+\s+){0,3}?(?:receipts|income|revenue|rewards|earnings)\b/i.exec(s); const spend = /\b(?:limit|cap|restrict|keep|hold)\w*\s+(?:\w+\s+){0,2}?(?:electricity|power|energy)\b[^.?!]{0,25}\b(?:to|at|under|below|within)\b/i.test(s); if (pct.length && (!cap || pct.length !== 1 || !spend)) return a;
  const day = (sats * m.th * m.count) / 1000, kwh = (m.watts * m.count * 24) / 1000, each = day / kwh, n = (v: number) => v.toLocaleString('en-US', { maximumFractionDigits: 2 });
  const top = cap ? each * Number(cap[1]) / 100 : null;
  return { ...a, sats_per_kwh: Number(each.toFixed(4)), ...(top === null ? {} : { max_sats_per_kwh: Number(top.toFixed(4)) }), answer: `${top === null ? '' : `At most about ${n(top)} satoshis for each kWh keeps the power at ${cap![1]}% of the income: ${n(each)} x ${cap![1]}%. `}About ${n(each)} satoshis for each kWh: ${n(day)} satoshis a day / ${n(kwh)} kWh a day (${n((m.watts * m.count) / 1000)} kW x 24 hours). This is the expected gross income, before fees and power. ${x.answer}` };
}

/** "How many dollars a day does 1 PH/s earn, and is it above 40?" Only for one PH/s, and only when 40 is the one limit. */
export function overLine<T extends object>(s: string, a: T): T {
  const x = a as Record<string, unknown>, m = [...s.matchAll(/\b(above|over|more than|at least|below|under|less than)\s+\$?\s?(\d+(?:\.\d+)?)(?:\s*(?:US\s+)?(?:USD|dollars?))?(?:\s+(?:a|per)\s+day)?\s*[?.!]*\s*$/gi)];
  const n = x.hashprice_usd_per_ph_day; if (m.length !== 1 || typeof n !== 'number' || typeof x.answer !== 'string' || /^(?:Yes|No)\b/.test(x.answer) || !/^1 PH\/s\b/.test(x.answer) || !/\b(?:dollars?|USD)\b|\$/i.test(s) || /\b(?:cost|electricity bill|profit|net|after|kWh|sats?)\b/i.test(s)) return a;
  const lim = Number(m[0]![2]), w = m[0]![1]!.toLowerCase(), ok = /above|over|more/.test(w) ? n > lim : w === 'at least' ? n >= lim : n < lim;
  return { ...a, meets_limit: ok, answer: `${ok ? 'Yes' : 'No'}, it is ${ok ? '' : 'not '}${w} $${lim}: it is $${n.toFixed(2)}. ${x.answer}` };
}

/** A yes or a no in front of a finding, when the question has one plain limit or one plain property. */
export function direct<T extends object>(path: string, s: string, a: T): T {
  const x = a as Record<string, unknown>, say = String(x.answer ?? ''); if (!say || s.length > 400 || /^(?:Yes|No|It is (?:above|below|exactly))\b/.test(say)) return a; const lead = (t: string): T => ({ ...a, answer: `${t} ${say}` });
  if (path === '/balance' && typeof x.balance === 'number' && typeof x.token_symbol === 'string') {
    const m = [...s.matchAll(/\b(more than|over|above|at least|less than|under|below)\s+(\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?)\s*([A-Za-z]{2,8})\b/gi)]; if (m.length !== 1 || m[0]![3]!.toUpperCase() !== x.token_symbol.toUpperCase()) return a;
    const n = Number(m[0]![2]!.replace(/,/g, '')), w = m[0]![1]!.toLowerCase(), ok = /more|over|above/.test(w) ? x.balance > n : w === 'at least' ? x.balance >= n : x.balance < n; return { ...lead(`${ok ? 'Yes' : 'No'}, it is ${ok ? '' : 'not '}${w} ${m[0]![2]} ${x.token_symbol}.`), meets_limit: ok };
  }
  if (path === '/tx' && x.status === 'landed' && / succeeded and is confirmed\b/.test(say)) return /^\s*(?:did|has|was)\b[^?]*\b(?:fail|failed|revert|reverted)\b[^?]*\?\s*$/i.test(s) && !/\b(?:or|succe\w*|not)\b/i.test(s) ? lead('No, it did not fail.') : /^\s*(?:did|has|was|is)\b[^?]*\b(?:succeed|succeeded|successful|confirmed|go through|gone through|land|landed)\b[^?]*\?\s*$/i.test(s) && !/\b(?:or|fail\w*|not|and)\b/i.test(s) ? lead('Yes, it went through.') : a;
  if (path === '/dns' && typeof x.dnssec === 'boolean' && /\bDNSSEC\b/i.test(s) && /^\s*(?:does|is|has)\b/i.test(s) && !/\b(?:MX|TXT|CAA|SPF|DMARC|and|or)\b/i.test(s)) return lead(x.dnssec ? 'Yes, its answers are signed with DNSSEC.' : 'No, its answers are not signed with DNSSEC.');
  if (path === '/liquidity' && typeof x.liquidity_usd === 'number') { const m = [...s.matchAll(/\b(more than|over|above|at least|less than|under|below)\s+\$?\s?(\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?)(?![\d,.]*\d)\s*(thousand|million|billion|k|m|bn?)?(?:\s+(?:US\s+)?(?:dollars|USD))?(?![\d.%])/gi)]; if (m.length === 1) { const n = Number(m[0]![2]!.replace(/,/g, '')) * ({ t: 1e3, k: 1e3, m: 1e6, b: 1e9 } as Record<string, number>)[(m[0]![3] ?? '').slice(0, 1).toLowerCase()]! || Number(m[0]![2]!.replace(/,/g, '')), w = m[0]![1]!.toLowerCase(), v = x.liquidity_usd, ok = /more|over|above/.test(w) ? v > n : w === 'at least' ? v >= n : v < n; return { ...lead(`${ok ? 'Yes' : 'No'}, it is ${ok ? '' : 'not '}${w} $${n.toLocaleString('en-US')}.`), meets_limit: ok }; } }
  if (path === '/verify' && x.status === 'mismatch' && Array.isArray(x.mismatches) && x.mismatches.length === 1 && /\bat least\b|\bhow much\b[^?]*\b(?:short|missing)\b/i.test(s)) { const m = /^amount is (\d+(?:\.\d+)?), not (\d+(?:\.\d+)?)$/.exec(String(x.mismatches[0])); if (m) { const d = Number(m[2]) - Number(m[1]), n = Math.abs(d).toFixed(Math.max((m[1]!.split('.')[1] ?? '').length, (m[2]!.split('.')[1] ?? '').length)); return { ...lead(d > 0 ? `No, it is ${n} short: ${m[1]} arrived, and you ask for ${m[2]}.` : `It paid more than that: ${m[1]}, which is ${n} over ${m[2]}.`), shortfall: d > 0 ? Number(n) : 0 }; } }
  if (path === '/signed' && x.status === 'unchanged' && /^\s*(?:is|does)\b/i.test(s)) return lead('Yes, it matches.');
  if (path === '/crossing' && /\b(?:native|issued by|official)\b/i.test(s) && /\bUSDC\b/.test(s)) { const at = [...new Set((s.match(/0x[0-9a-f]{40}/gi) ?? []).map((y) => y.toLowerCase()))], on = at.length === 1 ? Object.entries(TOKENS).filter(([c, t]) => c !== 'bsc' && t.USDC?.toLowerCase() === at[0]).map(([c]) => c) : []; if (on.length === 1) return lead(`This address is the native USDC of Circle on ${on[0]}, by our table of the addresses that Circle publishes.${TOKENS.ethereum?.USDC && on[0] !== 'ethereum' && /\bethereum\b/i.test(s) ? ` USDC on ethereum has another address: ${TOKENS.ethereum.USDC}.` : ''}`); }
  return a;
}

const COUNT = ['', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve'];
/** "165,000 gas each. How many POL would processing ten claims consume?": the cost of one, times the count. */
export function manyCalls<T extends object>(s: string, a: T): T {
  const x = a as Record<string, unknown>, one = Number(x.transaction_cost_native), coin = typeof x.answer === 'string' ? /costs about [\d.]+ ([A-Z]{2,6})\b/.exec(x.answer)?.[1] : undefined; if (!(one > 0) || !coin || typeof x.answer !== 'string') return a;
  const WHAT = '(?:claims?|transactions?|transfers?|swaps?|mints?|calls?|payments?|orders?|trades?|deposits?|withdrawals?|votes?|updates?|registrations?)', m = [...s.matchAll(new RegExp(`(?<![\\w.,])(\\d{1,3}(?:,\\d{3})+|\\d{1,6}|${COUNT.slice(2).join('|')})\\s+(?:such\\s+|of these\\s+|identical\\s+|separate\\s+)?${WHAT}\\b`, 'gi'))];
  // The gas must be that of one: "165,000 gas each". Two counts, or gas for all of them, are not read.
  if (m.length !== 1 || !/\bgas\s+(?:each|apiece|per\b)|\b(?:each|every|per)\b[^.?!]{0,50}\bgas\b/i.test(s) || /\b(?:in total|altogether|batch\w*|bundled?)\b/i.test(s)) return a;
  const n = COUNT.indexOf(m[0]![1]!.toLowerCase()) > 0 ? COUNT.indexOf(m[0]![1]!.toLowerCase()) : Number(m[0]![1]!.replace(/,/g, '')); if (!(n > 1)) return a;
  const sum = Number((one * n).toPrecision(6)), usd = typeof x.transaction_cost_usd === 'number' ? Number((x.transaction_cost_usd * n).toPrecision(3)) : null;
  return { ...a, count: n, total_cost_native: sum, answer: `All ${n.toLocaleString('en-US')} together cost about ${sum} ${coin}${usd === null ? '' : ` ($${usd})`}: ${n.toLocaleString('en-US')} x ${one} ${coin}. ${x.answer}` };
}
/** "discarded 3% of submitted work": the part of the income that was lost. "A fixed 2,500 satoshis daily": the charge as a share of the income. */
export function portion<T extends object>(s: string, a: T): T {
  const x = a as Record<string, unknown>, day = x.your_income_btc_per_day; if (typeof day !== 'number' || !(day > 0) || typeof x.answer !== 'string' || /\b(?:net|profit|electricity|power cost|kwh)\b/i.test(s)) return a;
  const pct = [...s.matchAll(/(?<![\d.,])(\d{1,2}(?:\.\d+)?)\s?(?:%|percent\b)/gi)], sats = (v: number) => Math.round(v * 1e8).toLocaleString('en-US'), coins = (v: number) => v.toFixed(8);
  // Only the plain forms, with the word right next to the percentage: "discarded 3% of ...", "3% stale shares", "3% of the shares were rejected", "a stale share rate of 3%".
  const LOST = '(?:stale|rejected|discarded|invalid|wasted|lost)', i = pct[0]?.index ?? 0, close = pct.length === 1 && (new RegExp(`^\\s+(?:of\\s+(?:\\w+\\s+){1,3}(?:was|were|is|are|got)\\s+)?${LOST}\\b`, 'i').test(s.slice(i + pct[0]![0].length)) || new RegExp(`\\b(?:${LOST}|discards?|rejects?)\\s+(?:(?:shares?|work)\\s+)?(?:rate\\s+)?(?:(?:of|was|is)\\s+)?(?:about\\s+)?$`, 'i').test(s.slice(0, i)));
  if (close && /\b(?:stale|rejected|discard\w*|invalid|wasted|lost)\b/i.test(s) && /\b(?:lost|lose|loss|forgone|forwent|missed|wasted)\b/i.test(s)) { const p = Number(pct[0]![1]) / 100, gone = day * p; return { ...a, lost_btc_per_day: Number(gone.toFixed(8)), answer: `${pct[0]![1]}% of the work is lost, and with it about ${coins(gone)} BTC (${sats(gone)} satoshis) of the expected income per day: ${coins(day)} BTC x ${p}. What stays is ${coins(day - gone)} BTC per day. ${x.answer}` }; }
  const fee = [...s.matchAll(/(?<![\d.,])(\d{1,3}(?:,\d{3})+|\d+)\s*(?:satoshis?|sats?)\b(?:\s+(?:daily|per day|a day|each day|every day))/gi)];
  if (fee.length === 1 && !pct.length && !REBATE.test(s) && /\b(?:charg\w*|fee|cost|rent|hosting)\b/i.test(s) && /\b(?:percent\w*|share|proportion|fraction)\b/i.test(s)) { const f = Number(fee[0]![1]!.replace(/,/g, '')), share = (f / (day * 1e8)) * 100; return { ...a, charge_percent_of_income: Number(share.toFixed(2)), answer: `The charge takes about ${share.toFixed(2)}% of the expected gross income: ${f.toLocaleString('en-US')} of ${sats(day)} satoshis per day. ${x.answer}` }; }
  return a;
}
