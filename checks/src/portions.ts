import type { Answer } from './errors.ts';

const NUM = String.raw`(\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?)`, val = (s: string) => Number(s.replace(/,/g, '')), plain = (n: number, d = 3) => n.toLocaleString('en-US', { maximumFractionDigits: d });
const WORDS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];

/** "Building A consumes 9,000 kWh overall and 7,500 kWh for IT. Building B consumes ...": one PUE for all is the sum over the sum, and not the average of the two. */
export function combinedPue(s: string): Answer | null {
  if (!/\bPUE\b/.test(s) || !/\b(?:combined|overall|total|together|both|joint|whole|portfolio|aggregate|average)\b/i.test(s.replace(/\bWh?\s+(?:overall|in total|total|altogether)\b|(?<=\d\s?[kMG]Wh?\s)(?:overall|in total|total|altogether)\b/g, ' '))) return null;
  const all = [...s.matchAll(new RegExp(String.raw`${NUM}\s*(kWh|MWh|GWh|kW|MW)\s+(?:overall|in total|total|altogether|(?:of )?(?:total|facility) (?:energy|power))\b[^.;\d]{0,25}${NUM}\s*(kWh|MWh|GWh|kW|MW)\s+(?:for|of|to|by|goes to|used by|in)\s+(?:the\s+)?IT\b`, 'g'))];
  // "Is it below 1.50?" is another question than "is it 1.50?".
  if (/\b(?:below|under|above|over|exceed\w*|at least|at most|less than|more than|lower than|higher than|better than|worse than|up to|within|between|target|limit|maximum|minimum|no more)\b|[<>≤≥]/i.test(s)) return null;
  // Every reading must belong to a pair, and all in one unit.
  if (all.length < 2 || all.length > 6 || new Set(all.flatMap((m) => [m[2], m[4]])).size !== 1 || (s.match(/\d\s*(?:[kMG]Wh?)\b/g) ?? []).length !== all.length * 2) return null;
  const rows = all.map((m) => ({ a: val(m[1]!), b: val(m[3]!) })); if (rows.some((r) => !(r.b > 0 && r.a >= r.b))) return null;
  const a = rows.reduce((t, r) => t + r.a, 0), b = rows.reduce((t, r) => t + r.b, 0), pue = a / b, mean = rows.reduce((t, r) => t + r.a / r.b, 0) / rows.length, u = all[0]![2]!, said = [...s.matchAll(/\bPUE\b[^.?!\d]{0,25}(\d\.\d{1,3})\b/g)], claim = said.length === 1 ? Number(said[0]![1]) : null, fits = claim === null ? null : Math.abs(claim - pue) < 0.5 * 10 ** -(said[0]![1]!.split('.')[1]!.length) + 1e-9;
  return { status: 'calculated', pue: Number(pue.toFixed(4)), total: a, it: b, unit: u, ...(claim === null ? {} : { stated_pue: claim, stated_pue_fits: fits }), sites: rows.map((r) => ({ total: r.a, it: r.b, pue: Number((r.a / r.b).toFixed(4)) })), source: 'the readings in the question', as_of: new Date().toISOString(),
    answer: `${fits === null ? '' : fits ? `Yes, a PUE of ${claim} fits. ` : `No, a PUE of ${claim} does not fit. `}The combined PUE is ${plain(pue)}: ${rows.map((r) => plain(r.a)).join(' + ')} = ${plain(a)} ${u} in total, divided by ${rows.map((r) => plain(r.b)).join(' + ')} = ${plain(b)} ${u} for IT. Each one alone: ${rows.map((r) => plain(r.a / r.b)).join(', ')}. ${Math.abs(mean - pue) > 0.0005 ? `The plain average of these is ${plain(mean)}${claim !== null && !fits && Math.abs(claim - mean) < 0.005 ? ', which is where the stated number comes from' : ''}, but it gives a small site the same weight as a large one. ` : ''}This rests on the readings in your question.` };
}

const PART: Record<string, number> = { half: 0.5, 'one half': 0.5, 'a third': 1 / 3, 'one third': 1 / 3, 'a quarter': 0.25, 'one quarter': 0.25 };
/** "Retain 30% of the fare as a charge. Issue half the remaining balance as cash and half as travel credit." */
export function splitRefund(s: string): Answer | null {
  const paid = [...s.matchAll(new RegExp(String.raw`(?:\b(USD|EUR|GBP|CHF|CAD|AUD)\s?|([$€£])\s?)${NUM}(?![\d.,]*\d)`, 'g'))], keep = [...s.matchAll(new RegExp(String.raw`\b(?:retain|withhold|deduct|keep)s?\s+${NUM}\s?%\s+of\s+the\s+(?:fare|price|amount|ticket|total)`, 'gi'))];
  const split = /\b(half|one half|a third|one third|a quarter|one quarter)\s+(?:of\s+)?(?:the\s+)?(?:remaining\s+(?:balance|amount|sum)|balance|remainder|rest)\s+(?:as|in)\s+(cash|(?:travel |flight |store )?(?:credit|vouchers?))\s+and\s+(half|the rest|the remainder|the other half|one half)\s+(?:as|in)\s+(cash|(?:travel |flight |store )?(?:credit|vouchers?))\b/i.exec(s);
  // A second amount, a part that is not given back or "199,90" would change the sum.
  const other = s.replace(paid[0]?.[0] ?? '', ' ').replace(keep[0]?.[0] ?? '', ' ');
  if (/\d/.test(other.replace(/\b(?:19|20)\d\d\b/g, ' ')) || /\b(?:non-?refundable|includ\w*|excluding|extras?|insurance|baggage|deposit)\b/i.test(s)) return null;
  if (paid.length !== 1 || keep.length !== 1 || !split || (s.match(/%/g) ?? []).length !== 1 || !/\bcancel\w*\b/i.test(s) || /\b(?:minimum|at least|at most|maximum|except|unless|plus|tax(?:es)?|fees?|within|used|per (?:person|ticket))\b/i.test(s.replace(/\bunused\b/gi, ' ')) || new RegExp(String.raw`\b(?:${WORDS.slice(2).join('|')}|[2-9]|\d\d+)\s+(?:\w+\s+)?(?:tickets?|seats?|passengers?|people|reservations?)\b`, 'i').test(s)) return null;
  const p = PART[split[1]!.toLowerCase()]!; if (/^(?:half|one half|the other half)$/i.test(split[3]!) && p !== 0.5) return null; const sum = val(paid[0]![3]!), rate = val(keep[0]![1]!); if (!(rate >= 0 && rate <= 100) || split[2]!.toLowerCase() === split[4]!.toLowerCase()) return null;
  const c = Math.round(sum * 100), fee = Math.round(c * rate / 100), rest = c - fee, one = Math.round(rest * p), two = rest - one, sign = paid[0]![1] ? `${paid[0]![1]} ` : paid[0]![2]!, m = (x: number) => `${sign}${(x / 100).toFixed(2)}`, a = split[2]!.toLowerCase(), b = split[4]!.toLowerCase();
  return { status: 'worked_out', refundable: rest > 0, change_allowed: null, change_fee: null, checked_bags: null, cancellation_charge: fee / 100, remaining: rest / 100, parts: [{ form: a, amount: one / 100 }, { form: b, amount: two / 100 }], rules: [`${rate}% of the fare is kept`], source: 'the fare and the terms in the question', as_of: new Date().toISOString(),
    answer: `${m(one)} as ${a} and ${m(two)} as ${b}, by the terms in your question. The charge is ${rate}% of ${m(c)} = ${m(fee)}, so ${m(rest)} remains, and it is split after the charge. We did not check if other terms or a law give you more.` };
}
