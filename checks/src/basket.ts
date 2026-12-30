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

export function basket(text: string): Answer | null {
  if (text.length > 6000) return null;
  let t = text.replace(/[–—−]/g, '-').replace(/[×✕]/g, 'x').replace(/\s+/g, ' ');
  // "1x Laptop bag ($300)" and "1x$120" are lines too.
  t = t.replace(new RegExp(`(\\d+)\\s*x\\s*([A-Za-z][^()+,;]{0,50}?)\\s*\\((${CUR}\\s?(?:${N}))\\)`, 'g'), '$1 x $2 at $3').replace(new RegExp(`(\\d+)\\s*x\\s*(${CUR}\\s?(?:${N}))`, 'g'), '$1 x item at $2').replace(/\s\+\s/g, '; ').replace(/[[\]]/g, ';').replace(/\bship\b/gi, 'shipping');
  t = t.replace(new RegExp(`((?:shipping|delivery|freight)\\s*:?\\s*${CASH})\\s*=\\s*`, 'gi'), '$1; total ').replace(/\s=\s*(?=[$€£])/g, ' = ');
  const cut = /(?<![\d.])(\d{1,3}(?:\.\d+)?)\s?%\s?(?:discount|off|coupon|promo\w*)|\b(?:discount|coupon)\s*(?:of|:)?\s*(\d{1,3}(?:\.\d+)?)\s?%/i.exec(t), off = cut ? Number(cut[1] ?? cut[2]) : null; if (cut) t = t.replace(cut[0], ' '); if (off !== null && off > 100) return null;
  const pays: { v: number; words: string; cur: string | null }[] = [];
  t = t.replace(/\s+and\s+(?=(?:again\s+)?(?:paid|charged|settled|debited|captured)\b)/gi, '; ');
  t = t.replace(new RegExp(`${PAY}([^.;\\d$€£]{0,40})${CASH}([^.;,\\d$€£]{0,40})`, 'gi'), (all, _a, x, y) => { pays.push({ v: Number((x ?? y).replace(/,/g, '')), words: all, cur: SIGN[new RegExp(CUR).exec(all)?.[0] ?? ''] ?? new RegExp(CUR).exec(all)?.[0] ?? null }); return '; '; });
  const p = read(t), s = sums({ ...p, total: null }), U = 10_000, cur = p.currency; if (!p.lines.some((l) => l.price !== null && l.qty !== null)) return null;
  if (s.due === null || p.lines.some((l) => l.qty === null || l.price === null || !(l.qty > 0))) return null;
  const lines = p.lines.map((l) => ({ name: l.item, v: Math.round(l.qty! * l.price!), l })), net = lines.reduce((a, l) => a + l.v, 0), less = off === null ? p.discount ?? 0 : Math.round((net * off) / 10_000) * 100, after = net - less, tax = p.tax ?? (p.rate === null ? 0 : Math.round((after * p.rate) / 10_000) * 100), due = after + tax + (p.shipping ?? 0);
  const m = (n: number) => `${cur ? `${cur} ` : ''}${(n / U).toFixed(2)}`, near = (a: number, b: number) => Math.abs(a - b) < U / 100;
  const steps = [...lines.map((l) => `${l.l.qty} x ${clean(l.name, 50)} at ${m(l.l.price!)} = ${m(l.v)}`), ...(less ? [`discount${off === null ? '' : ` ${off}%`} -${m(less)}`] : []), ...(tax ? [`tax${p.rate === null ? '' : ` ${p.rate}%`} ${m(tax)}`] : []), ...(p.shipping ? [`delivery ${m(p.shipping)}`] : [])];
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
