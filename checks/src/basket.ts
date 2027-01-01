import { clean, type Answer } from './errors.ts';
import { list } from './get.ts';
import { read, sums } from './books.ts';

/*
 * An order of a shop, added up again: lines, discount, tax, delivery, and the payment next to it.
 * A total that is right is no proof of a payment. A payment that is only authorized is not settled, and the same charge twice is one too many.
 */
const CUR = String.raw`(?:US\$|USD|EUR|GBP|CAD|AUD|CHF|[$€£])`, N = String.raw`\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?`, CASH = `(?:${CUR}\\s?(${N})|(${N})\\s?${CUR})`;
const num = (m: RegExpExecArray | RegExpMatchArray, i: number) => Number((m[i] ?? m[i + 1])!.replace(/,/g, ''));
const PAY = String.raw`(?:card statement|bank statement|statement|payment log|ledger|card|bank|paypal|receipt|customer|buyer|we|i)?[^.;\d$€£]{0,30}?\b(?:paid|charged?|charges|auth(?:ori[sz]ed|ori[sz]ation)?|captured?|settled|debited|posted|statement|payment)\b`;

const SIGN: Record<string, string> = { '$': 'USD', 'US$': 'USD', '€': 'EUR', '£': 'GBP' };
/** "Authorized $100" alone is a promise of the bank, not a payment. */
const settledIn = (p: { words: string }[]) => p.some((x) => !/\bauth/i.test(x.words) || /\b(?:captured?|settled|posted|paid)\b/i.test(x.words));

/** "... each and a $12.80 extension cord": a line of the order, or a "price break" that lowers it? It is a line only when the sum then fits. */
const EXTRA = new RegExp(`(?:,\\s*)?\\band\\s+(?:an?|one)\\s+(${CUR}\\s?(?:${N}))\\s+([a-z][a-z -]{2,30}?)(?=[.,;])`, 'i');
export function basket(text: string): Answer | null {
  const m = EXTRA.exec(text); if (!m) return order(text);
  const a = order(text.replace(m[0], `; 1 x ${m[2]} at ${m[1]}`)); return a && Array.isArray(a.discrepancies) && !a.discrepancies.length ? a : null;
}
function order(text: string): Answer | null {
  if (/\b[2-9]\s+for\s+[1-8]\b(?!\s*\.\d)/i.test(text)) return null;
  if (text.length > 6000) return null;
  const N10 = ['one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve'];
  // "Invoice 88 lists 7 chairs": 88 is the name of the paper, and no quantity.
  const plain = text.replace(/\b(invoice|order|bill|quote|PO)\s+(?:no\.?\s*|number\s+|#\s*)?[A-Z]*-?\d+\s+(?=(?:lists?|has|shows?|says|is for|covers|contains)\b)/gi, '$1 ');
  let t = plain.replace(new RegExp(`\\b(${N10.join('|')})(?=\\s+(?:[A-Za-z-]+\\s+){1,4}?(?:at|for|@)\\s*${CUR})`, 'gi'), (w) => String(N10.indexOf(w.toLowerCase()) + 1)).replace(/[–—−]/g, '-').replace(/[×✕]/g, 'x').replace(/\s+/g, ' ');
  // "1x Laptop bag ($300)" and "1x$120" are lines too.
  t = t.replace(new RegExp(`(\\d+)\\s*x\\s*([A-Za-z][^()+,;]{0,50}?)\\s*\\((${CUR}\\s?(?:${N}))\\)`, 'g'), '$1 x $2 at $3').replace(new RegExp(`(\\d+)\\s*x\\s*(${CUR}\\s?(?:${N}))`, 'g'), '$1 x item at $2').replace(/\s\+\s/g, '; ').replace(/[[\]]/g, ';').replace(/\bship\b/gi, 'shipping');
  t = t.replace(new RegExp(`((?:shipping|delivery|freight)\\s*:?\\s*${CASH})\\s*=\\s*`, 'gi'), '$1; total ').replace(/\s=\s*(?=[$€£])/g, ' = ');
  // "$5.00 shipping" is a delivery, and "2 lamps at $34 and 1 cable at $9" are two lines.
  t = t.replace(new RegExp(`(${CASH})\\s+(?:for\\s+)?(shipping|delivery|freight)\\b(?!\\s*(?:[:=]|is|of|costs?)?\\s*(?:${CUR}|\\d))`, 'gi'), (_, c) => `; shipping ${c}; `).replace(new RegExp(`(${CASH})\\s+(?=(?:shipping|delivery|freight)\\b)`, 'gi'), '$1; ').replace(new RegExp(`\\s+and\\s+(?=\\d+\\s*(?:x\\s*)?[A-Za-z][^.;,]{0,40}?\\s(?:at|@|for)\\s*${CUR})`, 'g'), '; ');
  // "40 hours at 85 USD plus 300 USD travel": the second sum is a line of its own.
  t = t.replace(new RegExp(`(?:,\\s*)?\\b(?:plus|and)\\s+(${CUR}\\s?(?:${N})|(?:${N})\\s?${CUR})\\s+(?:for\\s+|of\\s+|in\\s+)?(travel(?:\\s+(?:costs?|expenses?))?|expenses|materials?|parts|setup|installation|hosting|licen[cs]es?|labou?r)\\b`, 'gi'), '; 1 x $2 at $1');
  // "10% off the lamps" is a discount on one line alone.
  const part = /(?<![\d.])(\d{1,3}(?:\.\d+)?)\s?%\s?(?:discount|off)\s+(?:on\s+|of\s+)?(?:the|each|every)\s+([a-z][a-z -]{2,30}?)(?=[,.;]|\s+(?:and|with|plus)\b|$)/i.exec(t), one = part && !/\b(?:order|total|subtotal|goods|items|basket|cart|price|purchase|sale|bill)\b/i.test(part[2]!) ? { off: Number(part[1]), name: part[2]!.trim().toLowerCase().replace(/s$/, '') } : null; if (part && one) t = t.replace(part[0], ' ');
  const cut = /(?<![\d.])(\d{1,3}(?:\.\d+)?)\s?%\s?(?:discount|off|coupon|promo\w*|voucher|rebate|reduction)|\b(?:discount|coupon|voucher|rebate|promo(?: code)?)\s*(?:of|:|cuts?|takes?|gives?)?\s*(\d{1,3}(?:\.\d+)?)\s?%/i.exec(t), off = cut ? Number(cut[1] ?? cut[2]) : null; if (cut) t = t.replace(cut[0], ' '); if (cut && one) return null; if ((cut || one) && /%\s?(?:discount|off|coupon|promo)/i.test(t)) return null; // two discounts: which one is on what?
  if (off !== null && off > 100) return null;
  const pays: { v: number; words: string; cur: string | null }[] = [];
  t = t.replace(/\s+and\s+(?=(?:again\s+)?(?:paid|charged|settled|debited|captured)\b)/gi, '; ');
  t = t.replace(new RegExp(`${PAY}([^.;\\d$€£]{0,40})${CASH}([^.;,\\d$€£]{0,40})`, 'gi'), (all, _a, x, y) => { pays.push({ v: Number((x ?? y).replace(/,/g, '')), words: all, cur: SIGN[new RegExp(CUR).exec(all)?.[0] ?? ''] ?? new RegExp(CUR).exec(all)?.[0] ?? null }); return '; '; });
  // A discount in words that we could not read ("a fifth less", a voucher of a second kind) would be left out of the sum in silence.
  const cutAlone = /\b(?:voucher|coupon|discount|rebate|promo(?: code)?|gift card|store credit|loyalty|half price|free)\b/i.test(t.replace(/\b(?:no|without(?: any)?)\s+(?:voucher|coupon|discount|rebate|promo)\w*|\bfree (?:shipping|delivery)\b/gi, ' '));
  const p = read(t), s = sums({ ...p, total: null }), U = 10_000, cur = p.currency; if (!p.lines.some((l) => l.price !== null && l.qty !== null)) return null;
  if (s.due === null || p.lines.some((l) => l.qty === null || l.price === null || !(l.qty > 0))) return null;
  const lines = p.lines.map((l) => ({ name: l.item, v: Math.round(l.qty! * l.price!), l })), net = lines.reduce((a, l) => a + l.v, 0), for_ = one ? lines.filter((l) => l.name.toLowerCase().includes(one.name)) : [], piece = one ? Math.round((for_.reduce((a, l) => a + l.v, 0) * one.off) / 10_000) * 100 : 0, less = piece + (off === null ? p.discount ?? 0 : Math.round((net * off) / 10_000) * 100), after = net - less, tax = p.tax ?? (p.rate === null ? 0 : Math.round((after * p.rate) / 10_000) * 100), due = after + tax + (p.shipping ?? 0);
  // A discount on a line that we do not find would give a wrong sum.
  if (one && (for_.length !== 1 || one.off > 100)) return null;
  if (cutAlone && !less) return null;
  // A sum of money that has no place in the addition would be missing in silence.
  const placed = [...lines.flatMap((l) => [l.v, l.l.price!]), less, tax, p.shipping ?? 0, p.total ?? 0, net, after, due, ...pays.map((x) => Math.round(x.v * U))]; if ([...text.matchAll(new RegExp(CASH, 'g'))].some((x) => !placed.some((v) => Math.abs(v - num(x, 1) * U) < U / 100))) return null;
  const m = (n: number) => `${cur ? `${cur} ` : ''}${(n / U).toFixed(2)}`, near = (a: number, b: number) => Math.abs(a - b) < U / 100;
  const steps = [...lines.map((l) => `${l.l.qty} x ${clean(l.name, 50)} at ${m(l.l.price!)} = ${m(l.v)}`), ...(less ? [`discount${one ? ` ${one.off}% on ${clean(for_[0]!.name, 40)}` : off === null ? '' : ` ${off}%`} -${m(less)}`] : []), ...(tax ? [`tax${p.rate === null ? '' : ` ${p.rate}%`} ${m(tax)}`] : []), ...(p.shipping ? [`delivery ${m(p.shipping)}`] : [])];
  const wrong: string[] = [], fine: string[] = [], test = (what: string, v: number) => (near(v, due) ? fine : wrong).push(near(v, due) ? `${what} ${m(v)} is the same` : `${what} is ${m(v)}, ${m(Math.abs(v - due))} ${v > due ? 'more' : 'less'} than the order comes to`);
  if (p.total !== null) test('the stated total', p.total);
  // A question ("was I charged twice?") tells no fact.
  const told = text.split(/(?<=[.;!?\n])\s+/).filter((x) => !/\?\s*$/.test(x) || /\d/.test(x)).join(' ');
  const twice = /\b(?:duplicate[ds]?|twice|double)\b[^.;?]{0,30}\b(?:charge\w*|payments?|debits?|settlements?)|\b(?:charged|debited|billed|paid)\b[^.;?]{0,20}\b(?:twice|double)\b|\btwo\b[^.;?]{0,20}\b(?:charges|payments|debits)\b[^;?]{0,25}\beach\b/i.test(told), held = pays.length > 0 && !/\b(?:shipping|shipment|delivery|order)\s+(?:is\s+)?pending\b/i.test(told) && /\b(?:pending|authori[sz]ed only|not (?:yet )?(?:captured|settled)|on hold|uncaptured|capture (?:is )?(?:scheduled|due|planned|open))\b/i.test(told) && !/\bnot pending\b/i.test(told) || (pays.length > 0 && !settledIn(pays)), unpaid = /\b(?:not|never|n't)\s+(?:yet\s+)?(?:been\s+)?(?:paid|charged|received|captured)\b|\bunpaid\b/i.test(told), back = /\b(?:refunded|reversed|voided|declined|failed)\b/i.exec(told)?.[0].toLowerCase();
  const other = pays.find((x) => x.cur && cur && x.cur !== cur); if (other) wrong.push(`the payment is in ${other.cur}, but the order is in ${cur}`);
  // Several payments without a word about a copy: parts of one price, or one too many. Only their sum tells.
  const settled = pays.filter((x) => !/\bauth/i.test(x.words)), sum = (settled.length ? settled : pays).reduce((a, x) => a + Math.round(x.v * U), 0);
  if (!other && !twice && pays.length > 1) test('the sum of the payments', sum); else if (!other) for (const x of pays) test(twice ? 'each charge' : 'the payment', Math.round(x.v * U));
  if (twice) wrong.push(`the text tells of the same charge twice, so ${m(due)} would be paid too much. One of the two belongs back to the buyer, if both are settled`);
  if (unpaid) wrong.push('the text says that it is not paid');
  if (held) wrong.push('the payment is not settled yet: an authorization or a pending charge can still fall away');
  if (back) wrong.push(`the text says "${back}", so this payment does not count`);
  const status = wrong.length ? 'mismatch' : pays.length ? 'match' : p.total !== null ? 'sum_is_right' : 'computed';
  return { status: 'from_your_facts', check: status, computed_total: due / U, stated_total: p.total === null ? null : p.total / U, paid_amounts: pays.map((x) => x.v), currency: cur, discrepancies: wrong, source: 'arithmetic on the figures in the question',
    answer: `${wrong.length ? `No, this does not match: ${list(wrong)}.` : pays.length ? `Yes, the figures match: the order comes to ${m(due)}, and the payment is the same.` : p.total !== null ? `Yes, the total is right: ${m(due)}.` : `The order comes to ${m(due)}.`} The sum: ${steps.join('; ')}; total ${m(due)}.${wrong.length && fine.length ? ` Right: ${list(fine)}.` : ''} This is from the figures in the question. Whether the shop has this order in its books, only the shop or its payment provider can confirm.` };
}

/** A payment without a list of goods: the same charge twice, or money that is only held. Only what the text tells, and no sum. */
/** "$165 for the screen and $45 for diagnostics, half the diagnostic fee waived, $15 tax added, $210 paid": what is due, and what comes back. */
export function waived(text: string): Answer | null {
  if (text.length > 1500 || /\b(?:refund(?:ed|s)?|credited|discount|coupon|deposit|tip|each|per|twice|already|includ\w*|inclusive)\b|n['’]t\b|\b(?:not|never)\b/i.test(text)) return null;
  const all = [...text.matchAll(new RegExp(CASH, 'g'))].map((m) => ({ v: num(m, 1), at: m.index, end: m.index + m[0].length, as: m[0].trim() })), w = [...text.matchAll(/\b(?:waived|took off|dropped|removed)\s+(half|a third|a quarter|(\d{1,2})\s?%)\s+(?:of\s+)?the\s+(\p{L}{4,})\s+(?:fee|charge|cost)\b/giu)]; if (all.length !== 4 || w.length !== 1 || (text.match(/\d+(?:\.\d+)?\s?%/g) ?? []).length > (w[0]![2] ? 1 : 0)) return null;
  const tax = all.filter((x) => /^\s+(?:sales\s+)?(?:tax|VAT)\b/i.test(text.slice(x.end)) || /\b(?:tax|VAT)\s+(?:of|was)\s+$/i.test(text.slice(0, x.at))), paid = all.filter((x) => /\b(?:paid|payment (?:of|for)|charged me|debit of|charge of)\s+$/i.test(text.slice(0, x.at))); if (tax.length !== 1 || paid.length !== 1 || tax[0] === paid[0]) return null;
  // The fee is the sum whose next words name it: "$45 for diagnostics" and "the diagnostic fee".
  const lines = all.filter((x) => x !== tax[0] && x !== paid[0]), stem = w[0]![3]!.toLowerCase().slice(0, 6), fee = lines.filter((x) => new RegExp(`^\\s+(?:(?:for|as)\\s+)?(?:an?\\s+|the\\s+)?${stem}`, 'i').test(text.slice(x.end))), other = lines.find((x) => x !== fee[0]); if (fee.length !== 1 || !other || new Set(all.map((x) => x.as.replace(/[\d.,\s]/g, ''))).size > 1) return null;
  const share = w[0]![2] ? Number(w[0]![2]) / 100 : ({ half: 1 / 2, 'a third': 1 / 3, 'a quarter': 1 / 4 } as Record<string, number>)[w[0]![1]!.toLowerCase()]!, r2 = (x: number) => Math.round(x * 100 + 1e-7) / 100, off = r2(fee[0]!.v * share), due = r2(lines[0]!.v + lines[1]!.v - off + tax[0]!.v), more = r2(paid[0]!.v - due), sign = new RegExp(CUR).exec(text)![0], cash = (x: number) => `${sign}${x.toFixed(2)}`;
  return { check: more === 0 ? 'match' : 'mismatch', status: 'from_your_facts', computed_total: due, paid_total: paid[0]!.v, difference: more, source: 'the facts in the question', answer: `${more > 0 ? `Ask for ${cash(more)} back` : more < 0 ? `Nothing comes back: ${cash(-more)} is still open` : 'Nothing comes back: the payment is right'}. Due: ${cash(other.v)} + ${cash(fee[0]!.v)} - ${cash(off)} waived + ${cash(tax[0]!.v)} tax = ${cash(due)}, and ${cash(paid[0]!.v)} was paid. This takes the tax as the fixed sum that you gave. The shop or its payment provider must confirm the payment itself.` };
}
export function charge(text: string): Answer | null {
  if (text.length > 6000) return null; const t = text.replace(/\s+/g, ' ').split(/(?<=[.!?])\s+/).filter((x) => !(/\?\s*$/.test(x) && /^(?:and |but |so )?(?:did|does|do|was|were|is|are|am|have|has|should|can|could|may|why|how|what)\b/i.test(x))).join(' '), cash = new RegExp(CASH, 'g'), sums_ = [...t.matchAll(cash)].map((m) => ({ v: num(m, 1), as: m[0].trim() })); if (!sums_.length || /\b(?:refund\w*|returned|credited|chargeback)\b/i.test(t) || new Set(sums_.map((x) => { const c = new RegExp(CUR).exec(x.as)![0]; return SIGN[c] ?? c; })).size > 1) return null;
  const base = { status: 'from_your_facts', computed_total: null, source: 'the facts in the question', stated_total: null, currency: SIGN[new RegExp(CUR).exec(t)?.[0] ?? ''] ?? new RegExp(CUR).exec(t)?.[0] ?? null }, end = ' This is from the facts in the question. Whether the shop has the order in its books, only the shop or its payment provider can confirm.';
  const two = new RegExp(`\\b(two|2|three|3)\\b[^.;?]{0,25}\\b(?:charges|payments|debits|transactions)\\b[^.;?\\d$€£]{0,15}(${CASH})`, 'i').exec(t), n = two ? (/two|2/i.test(two[1]!) ? 2 : 3) : 0;
  // Two orders of the same price are two charges, and right.
  if (two && !/\b(?:orders|purchases|items|separate|another|instal?lments?|parts|bookings|tickets|subscriptions)\b/i.test(t.replace(two[0], ' '))) { const v = num(two, 3), rest = [...t.replace(two[0], ' ').matchAll(cash)].map((m) => num(m, 1)); if (rest.length && rest.every((x) => Math.abs(x - v) < 0.005)) return { ...base, check: 'mismatch', paid_amounts: Array(n).fill(v) as number[], discrepancies: [`${n} charges for one price`], answer: `Yes, by these facts you were billed ${n === 2 ? 'twice' : 'three times'}: the order is for ${two[2]!.trim()} once, and the card shows ${n} charges of that sum. ${n === 2 ? 'One of them' : 'Two of them'} belongs back to you, if ${n === 2 ? 'both are' : 'all are'} settled. First see if one is still "pending": a shop often reserves the sum once and charges it once, and the reservation falls away after some days. If all stay, ask the shop for the money back with the order number and the days of the charges, and else your bank.${end}` }; }
  const held = /\b(?:authori[sz]ed|authori[sz]ation|on hold|pending|reserved)\b/i.exec(t), done = /\b(?:captured|settled|posted|cleared)\b/i.exec(t.replace(/\b(?:no|not|never|without|n't)\s+(?:\w+\s+){0,2}(?:captured?|settled|posted|cleared)\b/gi, ' '));
  const near = held ? [...(t.split(/(?<=[.!?;])\s+/).find((x) => x.includes(held[0])) ?? '').matchAll(cash)].map((m) => m[0].trim()) : [], what = near.length === 1 ? near[0]! : sums_.length === 1 ? sums_[0]!.as : 'the money';
  if (held && !done && /\b(?:paid|payment|charge\w*|captur\w*|settle\w*)\b/i.test(t) && !/\b(?:shipping|shipment|delivery)\s+(?:is\s+)?pending\b/i.test(t)) return { ...base, check: 'mismatch', paid_amounts: [], discrepancies: [`the payment is "${held[0].toLowerCase()}" and not captured`], answer: `No, do not count it as paid: the text says "${held[0].toLowerCase()}", and nothing says that the money was captured. An authorization only reserves ${what} on the card. The shop must still capture it, and if it does not, the reservation falls away, on most cards within about a week. Count it as paid when the payment provider shows "captured" or "settled".${end}` };
  return null;
}
