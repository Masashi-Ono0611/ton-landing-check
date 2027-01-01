import { clean, type Answer } from './errors.ts';

/*
 * Two or three bills with their names, the discount, charge and tax that change them, and what the ledger shows for each.
 * "SP61 for $840 and SP62 for $560, both before 7.5% sales tax. Our ledger records $903 and $609 respectively."
 */
const NUM = String.raw`\d{1,3}(?:,\d{3})+(?:\.\d{1,2})?|\d+(?:\.\d{1,2})?`, CUR = String.raw`(USD|EUR|GBP|CAD|AUD|CHF|[$€£])\s?`, SUM = String.raw`${CUR}(${NUM})(?![\d,.]*\d)`, ID = String.raw`([A-Z]{1,4}-?\d{1,6})`, cents = (x: string) => Math.round(Number(x.replace(/,/g, '')) * 100);
type Step = { kind: 'off' | 'on' | 'tax'; pct: number; name: string; only: string | null };

export function postings(s: string): Answer | null {
  const t = clean(s, 1500), cut = t.search(/\b(?:our|the|my)\s+(?:\w+\s+)?ledger\b/i); if (cut < 0) return null;
  if (/\b(?:if|unless|except|already|credit notes?|refund\w*|partial\w*|paid|instal?lments?|minimum|maximum|up to|at least|exempt|waived|per (?:unit|item|hour|day|kg)|each includes?|inclusive of|including|tax-inclusive|later|another|full price|net price|includes?|included|gross price)\b|n['’]t\b|[-−–]\s?[$€£]|[-−–](?:USD|EUR|GBP)/i.test(t)) return null;
  let left = t.slice(0, cut), right = t.slice(cut); const ask = right.search(/(?<=[.])\s+[^.]*\?\s*$|(?<=[.])\s+(?:With|Which|What|How|Can|Do|Does|Is|Are)\b/); let end = ask >= 0 ? right.slice(ask) : ''; if (ask >= 0) right = right.slice(0, ask);
  const bills = [...left.matchAll(new RegExp(String.raw`\b${ID}\s+(?:for|at|of)\s+${SUM}|${SUM}\s+(?:for|on|under)\s+(?:(?:invoice|bill|campaign|job|order|account)\s+)?${ID}\b`, 'g'))].map((m) => ({ id: (m[1] ?? m[6])!, cur: (m[2] ?? m[4])!, sum: cents((m[3] ?? m[5])!), text: m[0] })); if (bills.length < 2 || bills.length > 4 || new Set(bills.map((b) => b.id)).size !== bills.length || new Set(bills.map((b) => b.cur)).size !== 1) return null;
  for (const b of bills) left = left.replace(b.text, ' ; ');
  const ids = bills.map((b) => b.id), steps: Step[] = [];
  // A percentage in front of the last bill can belong to one bill alone.
  const lastBill = Math.max(...bills.map((b) => t.indexOf(b.text))), firstPct = t.search(/\d\s?%/); if (firstPct >= 0 && firstPct < lastBill) return null;
  // "Only MR18 attracts 20% VAT" is a rule for one bill, like "applies only to MR18".
  left = left.replace(/\bonly\s+([A-Z]{1,4}-?\d{1,6})\s+(?:attracts|carries|bears|receives|gets|has)\s+(?:an?\s+)?(\d{1,2}(?:\.\d+)?\s?%\s+(?:[a-z]+\s+){0,2}?(?:discount|rebate|handling charge|surcharge|sales tax|tax|VAT|GST))\b/gi, '$2 applies only to $1');
  const all = [...left.matchAll(/(?<![\d.])(\d{1,2}(?:\.\d+)?)\s?%\s+((?:[a-z]+\s+){0,2}?)(discount|rebate|handling charge|handling fee|service charge|surcharge|sales tax|tax|VAT|GST)\b(?:\s+applies\s+only\s+to\s+([A-Z]{1,4}-?\d{1,6})\b)?/gi)]; if (all.length > 3) return null;
  for (const m of all) { const kind = /discount|rebate/i.test(m[3]!) ? 'off' : /tax|VAT|GST/i.test(m[3]!) ? 'tax' : 'on'; if (m[4] && !ids.includes(m[4])) return null; steps.push({ kind, pct: Number(m[1]), name: m[3]!.toLowerCase().replace('vat', 'VAT').replace('gst', 'GST'), only: m[4] ?? null }); left = left.replace(m[0], ' ; '); }
  // The order of the words has to be the order of the sums: first the discount, then a charge, and the tax last.
  const rank = { off: 0, on: 1, tax: 2 }; if (steps.some((x, i) => i > 0 && rank[x.kind] <= rank[steps[i - 1]!.kind]) || steps.length > 1 && !/\b(?:followed by|before|then|after that)\b/i.test(left) || /\d/.test(left) || /\bafter\b(?! that)/i.test(left)) return null;
  const each = [...right.matchAll(new RegExp(String.raw`\b${ID}\s+(?:at|as|for|with)\s+${SUM}`, 'g'))], row = [...right.matchAll(new RegExp(SUM, 'g'))]; let got: number[];
  if (each.length === ids.length && row.length === ids.length && ids.every((id) => each.some((m) => m[1] === id))) got = ids.map((id) => cents(each.find((m) => m[1] === id)![3]!)); else if (!each.length && row.length === ids.length && /\brespectively\b/i.test(right) && !new RegExp(ID).test(right)) got = row.map((m) => cents(m[2]!)); else return null;
  if (row.some((m) => m[1] !== bills[0]!.cur) || /\d/.test([...each, ...row].reduce((x, m) => x.replace(m[0], ' '), right).replace(new RegExp(ID, 'g'), ' '))) return null;
  const tol = new RegExp(String.raw`\b${SUM}\s+(?:inclusive\s+)?tolerance\s+(?:per|for each)\s+(?:invoice|bill)\b`, 'i').exec(end); if (tol) end = end.replace(tol[0], ' '); if (/\d/.test(end.replace(new RegExp(ID, 'g'), ' ')) || /\btolerance\b/i.test(end.replace(/\b(?:zero|no) tolerance\b/gi, ' '))) return null;
  const room = tol ? cents(tol[2]!) : 0, c = bills[0]!.cur, cash = (n: number) => `${n < 0 ? '-' : ''}${/^[A-Z]/.test(c) ? `${c} ` : c}${(Math.abs(n) / 100).toLocaleString('en-US', { minimumFractionDigits: n % 100 ? 2 : 0, maximumFractionDigits: 2 })}`;
  const rows = bills.map((b, i) => { let x = b.sum; const how: string[] = [cash(b.sum)]; for (const p of steps) { if (p.only && p.only !== b.id) continue; const d = Math.round(x * p.pct / 100); x += p.kind === 'off' ? -d : d; how.push(`${p.kind === 'off' ? '-' : '+'} ${cash(d)} (${p.pct}% ${p.name})`); } return { id: b.id, due: x, got: got[i]!, gap: got[i]! - x, how: how.length > 1 ? `${how.join(' ')} = ${cash(x)}` : how[0]! }; });
  const bad = rows.filter((r) => Math.abs(r.gap) > room), due = rows.reduce((n, r) => n + r.due, 0), have = rows.reduce((n, r) => n + r.got, 0);
  return { status: bad.length ? 'discrepancy' : 'reconciled', reconciled: !bad.length, discrepancy: (have - due) / 100, rows: rows.map((r) => ({ id: r.id, expected: r.due / 100, ledger: r.got / 100, difference: r.gap / 100 })), source: 'the figures in the question', as_of: new Date().toISOString(),
    answer: `${bad.length ? `No, not all entries fit: ${bad.map((r) => `${r.id} is ${cash(Math.abs(r.gap))} too ${r.gap > 0 ? 'high' : 'low'}`).join(' and ')} in the ledger${room ? `, more than the tolerance of ${cash(room)}` : ''}.` : `Yes, every entry fits${room ? ` within the tolerance of ${cash(room)}` : ''}.`} ${rows.map((r) => `${r.id}: ${r.how}, and the ledger shows ${cash(r.got)}${r.gap ? ` (${r.gap > 0 ? '+' : '-'}${cash(Math.abs(r.gap))}${Math.abs(r.gap) <= room ? ', within the tolerance' : ''})` : ', which matches'}`).join('. ')}. In all: ${cash(due)} expected and ${cash(have)} in the ledger${have === due ? (bad.length ? ', so the totals agree only because the differences cancel each other. Equal totals do not make the entries right' : '') : `, a difference of ${cash(Math.abs(have - due))}`}. This rests on the figures in your question: we did not see the bills.` };
}
