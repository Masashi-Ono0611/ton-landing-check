import { billedTwice, lines } from './briefs.ts';
import { InputError, clean, type Answer } from './errors.ts';
import { grabJson, plain } from './get.ts';

/** Money in hundredths of a cent, so that no sum has a rounding error of the computer. */
const U = 10_000;
export type Line = { item: string; qty: number | null; price: number | null; total: number | null };
export type Paper = { id: string | null; vendor: string | null; currency: string | null; lines: Line[]; subtotal: number | null; tax: number | null; rate: number | null; shipping: number | null; discount: number | null; total: number | null };
// "(50.00)" is a negative amount in a ledger. The open bracket of "(20 tons at 5)" is not.
const D = String.raw`\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?`, NUM = String.raw`-?\((?:${D})\)|-?(?:${D})`, CUR = String.raw`(?:US\$|USD|EUR|GBP|JPY|CAD|AUD|CHF|INR|SGD|[$€£¥₹])`;
const val = (s: string) => { const n = Number(s.replace(/[^\d.]/g, '')); return /^-|^\(/.test(s.trim()) ? -n : n; };
/** 1,00,30,000 is how India writes 10,030,000. In much of Europe 3.450,00 is 3,450.00, and beside a currency 25,50 is 25.50. */
const west = (t: string) => t.replace(/(?<![\d.,])\d{1,3}(?:\.\d{3})+,\d{2}(?![\d]|[.,]\d)/g, (m) => m.replace(/\./g, '').replace(',', '.'))
  .replace(new RegExp(`(${CUR}\\s?)(\\d{1,3}),(\\d{2})(?![\\d]|[.,]\\d)|(?<![\\d.,])(\\d{1,3}),(\\d{2})(?=\\s?${CUR})(?!\\s?${CUR}\\s?\\d)`, 'g'), (_, c, a, b, x, y) => (c ? `${c}${a}.${b}` : `${x}.${y}`)).replace(/(?<![\d.,])\d{1,2}(?:,\d\d)+,\d{3}(?![\d]|,\d)/g, (m) => m.replace(/,/g, ''));
const cash = (s: string) => Math.round(val(s) * U);
const SIGNS: Record<string, string> = { '$': 'USD', 'US$': 'USD', '€': 'EUR', '£': 'GBP', '¥': 'JPY', '₹': 'INR' };
const M = `${CUR}?\\s*(${NUM})\\s*${CUR}?`;
const key = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').replace(/\b(units?|pcs|pieces?|of|each|the|a|at|line|item|qty|quantity|metric|tons?|tonnes?|mt|kgs?)\b/g, ' ').replace(/\s+/g, ' ').trim().replace(/(\w{3,})s\b/g, '$1');

/** "36C77622P0157" is a number of a contract, not 36 of something. */
const coded = (m: string) => /[A-Z]/.test(m) && (m.match(/\d/g) ?? []).length >= 4 && !/^(?:US|USD|EUR|GBP|JPY|CAD|AUD|CHF|INR|SGD)\d|\d(?:USD|EUR|GBP|JPY|CAD|AUD|CHF|INR|SGD)$/.test(m);
/** Order numbers, dates, accounts and payment terms hold digits that are no quantity and no amount. */
const bare = (t: string) => t.replace(/[^\S\n]+/g, ' ').replace(/\b[A-Z0-9][A-Z0-9-]{7,39}\b/g, (m) => (coded(m) ? ' ' : m)).replace(/\b(?:order|po|invoice|rechnung|facture|contract|requisition|vendor|supplier)\s{0,3}(?:(?:no\.?|number|id|#|:)\s{0,3})?\d{4,}\b(?![.,]\d)/gi, ' ').replace(/\b[A-Z]{1,8}(?:-[A-Z0-9]+)*-\d[\w-]*|#\s*\d[\w-]*|\b(?:PO|INV|GRN|SO)\s?\d[\w-]*/gi, ' ')
  .replace(/\b\d{4}-\d\d(?:-\d\d)?\b|\b\d{1,2}[/.]\d{1,2}[/.]\d{2,4}\b|\b(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+\d{1,2}(?:st|nd|rd|th)?(?:,?\s+\d{4})?\b|\b\d{1,2}\s+(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?(?:\s+\d{4})?\b/gi, ' ')
  .replace(/\b(?:invoice|bill|rechnung)\s*(?:no\.?\s*|#\s*)?\d{1,3}(?=\s+(?:for|over|of|from|total|dated)\b[^;\n]*\d)/gi, ' ')
  .replace(/\b\d+\s+(?:line )?(?:items?|lines?|products?)\s*:/gi, ' ')
  .replace(/\b(?:account|acct\.?|line|item|page|batch|cost cent(?:er|re))\s+(?:no\.?\s*)?\d+\b:?|\bnet[- ]?\d+\b(?![.,]\d)|\b\d+\s+days?\b/gi, ' ');
const PRICED = new RegExp(`(?:(${CUR}\\s?(?:${D}))\\s+for\\s+)?(?<![\\d,])(\\d[\\d,]*(?:\\.\\d+)?\\s*(?:x|units?|pcs|pieces|[a-z]{1,12})?\\s*@\\s*${CUR}?\\s?(?:${D}))\\s*(?:\\+|plus)\\s*(\\d{1,2}(?:\\.\\d+)?)\\s?%\\s?(VAT|GST|(?:sales )?tax)\\b(?:\\s*=\\s*(${CUR}?\\s?(?:${D})))?`, 'gi');
/** Reads one paper: "10 x Widget @ 25.00 = 250.00; subtotal 250; tax 8%; total 270", or a table with | between the cells. */
export function read(text: string): Paper {
  // "100 + 18% GST (18) = 118" is a net amount, its tax and a total.
  // "10 M8 x 40 mm bolts" and "20 boards 50 x 100 mm": a size is no quantity and no price.
  const t = west(text).replace(/\bM\d{1,2}(?:\.\d+)?\s*[x×]\s*\d+(?:[.,]\d+)?(?:\s*(?:mm|cm))?\b/g, ' ').replace(/(?<=(?<![\d.,])\d{1,6}\s+(?:[A-Za-z-]+\s+){0,4})\d+(?:\.\d+)?\s*[x×]\s*\d+(?:\.\d+)?(?:\s*[x×]\s*\d+(?:\.\d+)?)?\s*(?:mm|cm|inch(?:es)?|ft)\b/gi, ' ').replace(/(\d\s+[A-Za-z][^,;|@\n\d.]{1,60}),\s*(?:(?:model|type|article|art\.|sku|ref\.?|part|size|colou?r|in)\s+[\w-]{1,24}),?\s+(?=(?:at|@|for)\s)/gi, '$1 ').replace(/[–—−]/g, '-').replace(/[×✕]/g, 'x').replace(/\b(?:(?:have|has|had|were|was|only)\s+)?(?:arrived|came in|turned up)\b/gi, 'received')
    // "$6,480.00 for 80 units @ $75.00 + 8% VAT" and "80 units @ $75.00 + 8% VAT = $6,480.00": the tax belongs to the line and not to the price of one.
    .replace(PRICED, (_, first, line, rate, kind, last) => `${line}; ${kind} ${rate}%${first ?? last ? `; total ${first ?? last}` : ''}`)
    // In "24 x coffee beans, 1 kg at 14.11" the kilogram is the size of a pack, and 24 is the quantity.
    .replace(/(\d\s*x\s+[A-Za-z][^,;|@\n\d]{1,60}),\s*(\d+(?:\.\d+)?\s?(?:kg|g|lbs?|oz|ml|cl|l|lit(?:er|re)s?|m|cm|mm|inch|pack)\b)(?=\s*(?:@|at\b|for\b))/gi, '$1 $2').replace(new RegExp(`(?<![\\d.,(-]|-\\s)(${CUR}?\\s?(?<![\\d.,(-])(?:${D}))\\s?\\+\\s?(\\d{1,2}(?:\\.\\d+)?)\\s?%\\s?(GST|VAT|tax)\\b(?:\\s?\\(?=?\\s?(${CUR}?\\s?(?:${D}))\\)?)?\\s?=\\s?(${CUR}?\\s?(?:${D}))`, 'gi'), (_, n, r, w, x, a) => `; subtotal ${n}; ${w} ${r}%${x ? `; ${w} ${x}` : ''}; total ${a}`);
  const p: Paper = { id: /\b((?:PO|INV|GRN|SO|CN|BILL|LEDGER|GL)[-#\s]?[A-Z]*-?\d[\w-]*)\b/i.exec(t)?.[1] ?? null, vendor: clean(/\b(?:vendor|supplier|seller|from)\s*[:=]?\s+([A-Z][\w&.' -]{1,50}?)(?=[,;\n|]|\s(?:for|with|total|PO|invoice)\b|$)/.exec(t)?.[1] ?? '', 60) || null, currency: null, lines: [], subtotal: null, tax: null, rate: null, shipping: null, discount: null, total: null };
  const c = new RegExp(CUR).exec(t)?.[0]; p.currency = c ? SIGNS[c] ?? c : /\d\s*euros?\b/i.test(t) ? 'EUR' : /\d\s*(?:pounds sterling|british pounds)\b/i.test(t) ? 'GBP' : /\d\s*(?:japanese )?yen\b/i.test(t) ? 'JPY' : /\d\s*(?:us |u\.s\. )?dollars\b/i.test(t) ? 'USD' : null;
  const loose: Line[] = [];
  // A thousands comma stays inside its number. Every other comma can end a cell.
  // Long runs of blanks or digits are no paper, and they make the patterns below slow.
  for (const raw of bare(t).replace(/[^\S\n]+/g, ' ').replace(/\d{16,}/g, ' ').split(/[;\n]|,(?!\d{3}(?!\d))\s*|\.\s+(?=[A-Z])|\band\b(?=\s+(?:tax|vat|shipping|freight|a?\s*total)|\s+\d[\d.,]*\s*(?:x\b|\*|@|[a-z]+(?:\s[a-z]+){0,2}\s*(?:@|x\b|at\b)))/i)) {
    const s = raw.trim(); if (!s || !/\d/.test(s)) continue;
    // A budget is what may be spent, not what was ordered.
    if (/\b(budget|authority|limit|cap|ceiling|threshold)\b/i.test(s) && !/@|\bx\b|\btotal\b/i.test(s)) continue;
    const label = (r: string) => new RegExp(`(?:^|[\\s|:])(?:${r})\\b[^\\d%$€£¥₹-]*${M}(?!\\s*%)(?!\\d|[.,]\\d)`, 'i').exec(s)?.[1];
    const pct = /(?:tax|vat|gst)\b[^\d%]*(\d+(?:\.\d+)?)\s*%/i.exec(s) ?? /(\d+(?:\.\d+)?)\s*%\s*(?:sales )?(?:tax|vat|gst)/i.exec(s); if (pct) p.rate = Number(pct[1]);
    const sub = label('sub-?\\s?total|net(?: amount)?'); if (sub) { p.subtotal = cash(sub); continue; }
    const tax = label('(?:sales )?tax(?: amount)?|vat|gst'); if (tax && !(pct && val(tax) === p.rate)) { p.tax = cash(tax); continue; } if (pct) { const paid = new RegExp(`%[^\\d]*${M}`).exec(s)?.[1]; if (paid) p.tax = cash(paid); continue; }
    const ship = label('shipping|freight|delivery(?! (?:note|slip|docket))|postage'); if (ship && !/\bx\b|@/.test(s)) { p.shipping = cash(ship); continue; }
    const off = label('discount|rebate'); if (off) { p.discount = Math.abs(cash(off)); continue; }
    const cells = s.split('|').map((x) => x.trim()).filter(Boolean);
    if (cells.length >= 3 && cells.slice(1).every((x) => new RegExp(`^${M}$`).test(x))) { const n = cells.slice(1).map((x) => new RegExp(`^${M}$`).exec(x)![1]!); p.lines.push({ item: clean(cells[0]!, 60), qty: val(n[0]!), price: cash(n[1]!), total: n[2] ? cash(n[2]) : null }); continue; }
    const m = new RegExp(`(${NUM})\\s*(?:x|units?|pcs|pieces)?\\s*(?:of\\s+)?([A-Za-z][^@|]*?)?\\s*(?:@|\\bat\\b|\\bx\\b|\\*|\\bof\\b(?=\\s*${CUR}\\s*\\d)|\\bfor\\b(?=.*each))\\s*${M}(?:\\s*(?:each|per \\w+|/\\w+|a piece))?(?:[^\\d=]*(?:=|:|total(?:ing|ling)?|->)\\s*${M})?`, 'i').exec(s);
    if (m) { const lead = clean(s.slice(0, m.index).replace(/^.*?:\s*(?=\S)|\bline\s*\d*\b/gi, '').replace(/[|:-]+\s*$/, ''), 60); p.lines.push({ item: clean(m[2]?.replace(/^x\s+/i, '') || lead || `line ${p.lines.length + 1}`, 60), qty: /^\(/.test(m[1]!) ? Math.abs(val(m[1]!)) : val(m[1]!), price: cash(m[3]!), total: m[4] ? cash(m[4]) : null }); if (!/total/i.test(s.slice(m.index + m[0].length))) continue; }
    const all = label('(?:grand |invoice |order |po |amount )?(?:total|summe|gesamtbetrag|betrag|zahlung|montant|due|amount|balance|payable|paid|posted|booked|recorded)(?: (?:of|amount|due|is))?'); if (all) { p.total = cash(all); continue; }
    const only = new RegExp(`^(?:[^\\d]*?[\\s:])?${M}[^\\d]*$`).exec(s); if (only && !m) { if (/received|delivered|\bunits?\b|\bpcs\b/i.test(s) && !new RegExp(CUR).test(s)) p.lines.push({ item: clean(s.replace(new RegExp(NUM, 'g'), '').replace(/received|delivered/gi, ''), 60), qty: val(only[1]!), price: null, total: null }); else if (/\b(ledger|gl|erp|entry|record|register|invoiced?|billed|order|value|worth)\b/i.test(s) || new RegExp(CUR).test(s) || /\.\d\d$/.test(only[1]!) || /^\s*[\d,.]+\s*$/.test(s)) loose.push({ item: clean(s.slice(0, s.search(new RegExp(M))).replace(/^.*:|^.*\b(?:shows?|has|lists?|records?|contains?)\b/i, '').replace(new RegExp(`${CUR}\\s*$`), ''), 60) || `line ${loose.length + 1}`, qty: null, price: null, total: cash(only[1]!) }); }
    else { const got = new RegExp(`(${NUM})\\s*(?:units?|pcs|pieces)?\\s*(?:of\\s+)?([A-Za-z][\\w -]*?)?\\s*(?:received|delivered|ordered)?$`, 'i').exec(s); if (got && !m && !/PO|INV|date|terms|days/i.test(s)) p.lines.push({ item: clean(got[2] || `line ${p.lines.length + 1}`, 60), qty: val(got[1]!), price: null, total: null }); }
  }
  // "A $100, B $250" are lines, not one total after another.
  if (!p.lines.length && loose.length > 1) p.lines = loose;
  else if (loose.length && p.total === null) p.total = loose.at(-1)!.total;
  return p;
}
type Gap = { what: string; expected: number; found: number };
const ok = (a: number, b: number) => Math.abs(a - b) <= U / 200; // half a cent
const show = (n: number, cur: string | null) => `${cur ? `${cur} ` : ''}${(n / U).toFixed(2)}`;
/** Adds the paper up again. */
export function sums(p: Paper): { gaps: Gap[]; due: number | null; checks: number } {
  const gaps: Gap[] = []; let checks = 0;
  const test = (what: string, expected: number, found: number | null) => { if (found === null) return; checks++; if (!ok(expected, found)) gaps.push({ what, expected, found }); };
  const each = p.lines.map((l) => { const n = l.qty !== null && l.price !== null ? Math.round(l.qty * l.price) : null; if (n !== null) test(`the line "${l.item}" (${l.qty} x ${(l.price! / U).toFixed(2)})`, n, l.total); return n ?? l.total; });
  const net = each.length && each.every((x) => x !== null) ? each.reduce((a, x) => a! + x!, 0) : null;
  if (net !== null) test('the subtotal', net, p.subtotal);
  const base = net ?? p.subtotal, after = base === null ? null : base - (p.discount ?? 0), tax = p.rate !== null && after !== null ? Math.round((after * p.rate) / 100 / 100) * 100 : null;
  // Tax is normal on the net amount before or after a discount, so both are right.
  if (tax !== null && !(p.discount && p.tax !== null && ok(Math.round((base! * p.rate!) / 100), p.tax))) test(`the tax (${p.rate}%)`, tax, p.tax);
  const due = after === null ? null : after + (p.tax ?? tax ?? 0) + (p.shipping ?? 0);
  if (due !== null) test('the total', due, p.total);
  return { gaps, due, checks };
}
/** Compares two papers line by line. Lines without the same name are told as such, not guessed. */
export function match(a: Paper, b: Paper, an: string, bn: string) {
  const out: { text: string; money: number }[] = [], left = [...b.lines];
  for (const l of a.lines) {
    const k = key(l.item); let i = left.findIndex((x) => key(x.item) === k); if (i < 0) i = left.findIndex((x) => k && key(x.item) && (key(x.item).includes(k) || k.includes(key(x.item)))); if (i < 0 && a.lines.length === 1 && b.lines.length === 1 && [k, key(left[0]!.item)].some((x) => /^\d*$/.test(x))) i = 0;
    const r = i < 0 ? null : left.splice(i, 1)[0]!;
    if (!r) { if (b.lines.length) out.push({ text: `"${l.item}" is on the ${an} but not on the ${bn}`, money: l.qty !== null && l.price !== null ? l.qty * l.price : l.total ?? 0 }); continue; }
    if (l.qty !== null && r.qty !== null && l.qty !== r.qty) out.push({ text: `"${l.item}": the ${an} has ${l.qty} and the ${bn} has ${r.qty}`, money: (l.qty - r.qty) * (l.price ?? r.price ?? 0) });
    if (l.price === null && r.price === null && l.total !== null && r.total !== null && !ok(l.total, r.total)) out.push({ text: `"${l.item}": the ${an} has ${show(l.total, null)} and the ${bn} has ${show(r.total, null)}`, money: l.total - r.total });
    if (l.price !== null && r.price !== null && !ok(l.price, r.price)) out.push({ text: `"${l.item}": the unit price is ${show(l.price, null)} on the ${an} and ${show(r.price, null)} on the ${bn}`, money: (l.price - r.price) * Math.min(l.qty ?? 1, r.qty ?? l.qty ?? 1) });
  }
  if (a.lines.length) for (const r of left) out.push({ text: `"${r.item}" is on the ${bn} but not on the ${an}`, money: -(r.qty !== null && r.price !== null ? r.qty * r.price : r.total ?? 0) });
  if (a.currency && b.currency && a.currency !== b.currency) out.push({ text: `the currencies differ (${a.currency} and ${b.currency}), so the amounts cannot be compared`, money: 0 });
  return out;
}
const worth = (p: Paper) => p.total ?? sums(p).due;
const seen = (p: Paper) => p.lines.length > 0 || worth(p) !== null;
const told = (g: Gap, cur: string | null) => `${g.what} should be ${show(g.expected, cur)}, but the paper says ${show(g.found, cur)} (${show(Math.abs(g.found - g.expected), cur)} ${g.found > g.expected ? 'too much' : 'too little'})`;
const long = (s: string) => { if (s.length > 12_000) throw new InputError('This text is too long. Send at most 12,000 characters.'); };

/** Cuts one text that holds several papers: each clause goes to the paper that was named last. */
export function papersIn(text: string): { order: string; invoice: string; received: string; ledger: string } {
  const out = { order: '', invoice: '', received: '', ledger: '' }; let at: keyof typeof out | null = null, before = '';
  // "The invoice is 300 and only part of it was delivered": the second half is about the goods.
  text = text.replace(/(?:,\s+|(?<!\s)\s+)(?:and|but)\s+(?=(?:only\s+)?(?:(?:a\s+)?part|some|half|most|\d[\d,.]*)\b[^.;,]{0,40}\b(?:arrived|came|delivered|received|turned up)\b)/gi, '\nreceived: ');
  const cut = text.split(/(?<=[;\n])|(?<=\.)\s+(?=[A-Z])|(?:,\s+|(?<!\s)\s+)(?=(?:but|while|whereas|against|versus|vs\.?|and (?:the|our|a)|the) (?:the |our |a )?(?:invoice|supplier invoice|vendor invoice|ledger|general ledger|gl|erp|po|purchase order|goods receipt|receipt|receiving|warehouse|delivery note|grn)\b)/i);
  for (const c of cut) {
    const hits = ([['ledger', /\b(ledger|gl|erp|accounts payable|ap entry|booked|posted)\b/i], ['received', /\b(goods receipt|receipt|receiving|grn|delivery note|received|delivered|warehouse)\b/i], ['invoice', /\b(invoiced?|inv[-#]?\d[\w-]*|billed)\b/i], ['order', /\b(purchase order|po[-#\s]?\d[\w-]*|po|ordered)\b/i]] as const).flatMap(([k, r]) => { const i = c.search(r); return i < 0 ? [] : [{ k, i }]; }).sort((a, b) => a.i - b.i);
    if (hits[0]) at = hits[0].k;
    if (at) out[at] += `${before}${c.trim()}\n`; else before += `${c.trim()}\n`;
    if (at) before = '';
  }
  return out;
}

const CAME = /\b(?:arrived?|came(?: in)?|turned up|received|delivered|delivery (?:note|slip|docket)|goods receipt|packing (?:slip|list)|grn)\b/i;
/** "The invoice, received on Monday," is a paper that came, and no goods. */
const BILL = /\b(?:invoice|bill|quote|payment|order)s?,?\s+(?:(?:that |which )?(?:we |i )?(?:was |were |just )?)(?:received|delivered|arrived|came)\b|\b(?:received|got)\s+(?:an?|the|this|their|your)\s+(?:invoice|bill|quote|payment|order)\b/gi;
/** "Only part of the 20 was delivered" holds a number and no count. */
const VAGUE = /\b(?:only (?:a )?part|part of|partly|partial(?:ly)?|some of|half|most of|almost|nearly|incomplete|fewer|not all|will (?:be|arrive|come|follow)|to (?:be delivered|come|follow)|tomorrow|expected|outstanding|on (?:the|its) way|scheduled)\b/i;
const WEIGHT: Record<string, [string, number]> = { tonne: ['kg', 1000], 'metric ton': ['kg', 1000], mt: ['kg', 1000], kg: ['kg', 1], kilo: ['kg', 1], kilogram: ['kg', 1], g: ['kg', 0.001], gram: ['kg', 0.001], litre: ['l', 1], liter: ['l', 1], l: ['l', 1], ml: ['l', 0.001], dozen: ['one', 12] };
const weight = (s: string) => { const w = s.trim().toLowerCase().replace(/^(metric tons?).*/, 'metric ton').split(/\s+(?!ton\b)/)[0]!; return WEIGHT[w] ?? WEIGHT[w.replace(/s$/, '')] ?? null; };
/** What came, in the units of the order: "the note shows 10 chairs and 4 tables", "1,800 kg arrived", "60 arrived on Monday and 40 on Tuesday". Null when a part of it is not clear. */
export function cameIn(text: string, lines: Line[]): Line[] | null {
  if (!lines.length || lines.some((l) => l.qty === null)) return null;
  const t = text.replace(/\b(?:\d{1,2}(?:st|nd|rd|th)?\s+(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?(?:,?\s+\d{4})?|(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+\d{1,2}(?:st|nd|rd|th)?(?:,?\s+\d{4})?|\d{4}-\d\d-\d\d)\b/gi, ' ').replace(BILL, 'invoice '), sum = new Map<Line, number>();
  for (const sentence of t.split(/(?<=[.;?!])\s+|\n/)) {
    let on = false;
    for (const c of sentence.split(/,?\s+(?:and|but|while|whereas|then)\s+|,\s+(?!\d{3})/i)) {
      if (CAME.test(c)) on = true; else if (/\b(?:order(?:ed)?|invoiced?|bill(?:ed|s)?|paid|pay)\b/i.test(c)) on = false;
      if (!on || !/\d/.test(c)) continue;
      if (VAGUE.test(c) || /\b(?:total|altogether|in all|not|never|missing|short|damaged|broken|rejected|returned|late|left|each|days?|weeks?|hours?|if)\b|n['’]t\b|[$€£%@]|\bat \d/i.test(c)) return null;
      for (const m of c.matchAll(/(?<![\w.,#-])(\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?)(?![\w,]*\d)\s*((?:metric\s+)?[a-z]+)?(?:\s+(?:of\s+)?([a-z]+))?/gi)) {
        const n = val(m[1]!), noun = /^(?:arrived?|came|were|was|have|has|had|on|in|at|more|of|then|turned|received|delivered|units?|pcs|pieces?|items?)$/i.test(m[2] ?? '') ? '' : m[2] ?? '', w = noun ? weight(noun) : null;
        const same = lines.filter((l) => noun && key(noun) && key(l.item).split(' ').includes(key(noun))), one = lines.length === 1 ? lines[0]! : null, from = one ? weight(one.item) : null, hit = same.length === 1 ? same[0]! : one && (!noun || (w && from && w[0] === from[0])) ? one : null;
        // "10 kg flour" is no "10 kg rice".
        const goods = one && w ? key(one.item) : '', named = w && m[3] && !/^(?:arrived?|came|were|was|have|has|had|on|in|at|more|then|turned|received|delivered|by|from|to|this|last|yesterday|today)$/i.test(m[3]) ? key(m[3]) : '';
        if (!hit || (goods && named && !goods.split(' ').includes(named))) return null;
        sum.set(hit, (sum.get(hit) ?? 0) + (hit === one && w && from ? (n * w[1]) / from[1] : n));
      }
    }
  }
  return sum.size ? [...sum].map(([l, n]) => ({ item: l.item, qty: Math.round(n * 1e6) / 1e6, price: null, total: null })) : null;
}

/** "PO check. Claimed: X, USD 5. On file: X, USD 5." has two sides, and their amounts must never be added. */
export function claimedIn(text: string): { claimed: string; file: string } | null {
  const m = /\b(?:claimed|claim|submitted|presented|invoice says)\s*[:=]\s*(.+?)[.;,|/\s]*\b(?:on file|on record|in our (?:records|system)|recorded|registered|actual)\s*[:=]\s*(.+)$/is.exec(text); return m && /\d/.test(m[1]!) && /\d/.test(m[2]!) ? { claimed: m[1]!.trim(), file: m[2]!.trim() } : null;
}
/** "INV-107A" alone, and its amount inside "PO-107 ($1,200) / GRN-107 / INV-107A ($1,200)". */
export function paperOf(id: string, text: string): { own: string; rest: string } | null {
  const name = id.trim(); if (!/^[A-Z]{2,5}[-#\s]?\d[\w-]{0,20}$/i.test(name)) return null;
  const parts = text.split(/\s+[/|]\s+|[;\n]\s*/), own = parts.filter((x) => x.trim().toUpperCase().startsWith(name.toUpperCase()) && !/^[\w-]/.test(x.trim().slice(name.length))), rest = parts.filter((x) => !own.includes(x)); return own.length === 1 && rest.length ? { own: own[0]!.trim(), rest: rest.join('\n') } : null;
}

type Award = { 'Award ID': string; 'Recipient Name': string; 'Award Amount': number; 'Awarding Agency': string; 'Start Date': string | null; 'End Date': string | null; Description: string | null };
const firm = (s: string) => plain(s).replace(/\b(inc|incorporated|llc|ltd|limited|corp|corporation|co|company|lp|llp|the|and)\b/g, ' ').replace(/\s+/g, ' ').trim();
/** US federal purchase orders are public. Undefined when the service did not answer. */
async function federal(text: string): Promise<Award | null | undefined> {
  const id = (text.toUpperCase().match(/\b[A-Z0-9][A-Z0-9-]{11,19}\b/g) ?? []).map((x) => x.replace(/-/g, '')).find((x) => /^[A-Z0-9]{6}\d\d[A-Z][A-Z0-9]{4,8}$/.test(x)); if (!id) return null;
  const got = await grabJson<{ results?: Award[] }>('https://api.usaspending.gov/api/v2/search/spending_by_award/', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ filters: { award_ids: [id], award_type_codes: ['A', 'B', 'C', 'D'] }, fields: ['Award ID', 'Recipient Name', 'Award Amount', 'Awarding Agency', 'Start Date', 'End Date', 'Description'], limit: 5, page: 1 }) }, 12, 2).catch(() => undefined);
  if (!got?.results) return undefined;
  const same = got.results.filter((r) => r['Award ID'] === id); return same.length === 1 ? same[0]! : null;
}

/** An extract of an ERP system: "stated_po_total: 51277.04", with lines that have a quantity, a unit price and an amount. Null for any other text. */
function snapshot(text: string) {
  let rest = text;
  const at = (keys: string) => new RegExp(`(?<![\\w-])["']?(?:stated_|po_|order_)*(?:${keys})(?:_(?:usd|eur|gbp|cad|aud|amount))?["']?\\s*[:=]\\s*["']?${CUR}?\\s*(-?(?:${D}))(?!\\s*%|[\\w-])`, 'i').exec(rest);
  const money = (keys: string) => { const m = at(keys); return m ? cash(m[1]!) : null; };
  const word = (keys: string) => new RegExp(`(?<![\\w-])["']?(?:${keys})["']?\\s*[:=]\\s*(?:"([^"\\n]{1,120})"|'([^'\\n]{1,120})'|([\\w-]{1,60}))`, 'i').exec(rest)?.slice(1).find(Boolean) ?? null;
  const lines = [...text.matchAll(new RegExp(`\\b(?:qty|quantity)(?:_ordered)?["']?\\s*[:=]\\s*["']?(${D})["']?\\s*,?\\s*["']?(?:unit_price|unit_cost|price)(?:_usd)?["']?\\s*[:=]\\s*["']?\\$?(${D})["']?\\s*,?\\s*["']?(?:stated_)?(?:ext|extended|extension|extended_price|line_total|amount|total)(?:_usd)?["']?\\s*[:=]\\s*["']?\\$?(${D})`, 'gi'))]
    .map((m, i) => ({ raw: m[0], name: [...text.slice(Math.max(0, m.index - 220), m.index).matchAll(/\bsku["']?\s*[:=]\s*["']?([\w-]+)/gi)].at(-1)?.[1] ?? `${i + 1}`, qty: cash(m[1]!), price: cash(m[2]!), ext: cash(m[3]!) }));
  const count = (r: RegExp) => (text.match(r) ?? []).length, money_ = [...text.matchAll(/_(usd|eur|gbp|cad|aud)["']?\s*[:=]|\bcurrency["']?\s*[:=]\s*["']?(usd|eur|gbp|cad|aud)\b/gi)].map((m) => (m[1] ?? m[2])!.toUpperCase());
  // A line that we could not read would make the sum wrong, and two currencies cannot be added.
  if (!lines.length || Math.max(count(/\b(?:qty|quantity)(?:_ordered)?["']?\s*[:=]/gi), count(/\b(?:unit_price|unit_cost|price)(?:_usd)?["']?\s*[:=]/gi)) > lines.length || new Set(money_).size > 1) return null;
  for (const l of lines) rest = rest.replace(l.raw, ' '.repeat(l.raw.length)); // the "total" of a line is not the total of the order
  const total = money('total|grand_total');
  if (total === null) return null;
  const sub = money('subtotal|sub_total|merchandise_total|goods_total|lines_total'), extra = ['freight', 'shipping', 'handling', 'surcharge', 'duty', 'insurance', 'tax|sales_tax|vat'].flatMap((k) => { const v = money(k); return v === null ? [] : [{ name: k.split('|')[0]!, v }]; }), off = Math.abs(money('discount') ?? 0);
  const first = text.search(/[\w]+["']?\s*[:=]\s*(?:["'{\n]|[\w]+["']?\s*[:=])|\b(?:po_id|po_number|line_items)\b/), head = first > 0 ? text.slice(0, first) : '';
  return { lines, total, sub, extra, off, head, cur: money_[0] ?? (/\$/.test(text) ? 'USD' : null), id: word('po_id|po_number|po_no'), vendor: word('vendor|vendor_name|supplier'), centre: word('cost_center|cost_centre'), state: /\bapproval\w*["']?\s*[:=]\s*\{?\s*["']?(?:approval_)?status["']?\s*[:=]\s*["']?([A-Za-z_ ]{2,30})/i.exec(text)?.[1]?.trim() ?? word('approval_status'), role: word('role|approver|approver_role'), tier: money('tier_limit|approval_limit|sign_off_limit|signoff_limit|authority_limit|limit'), cap: money('budget_cap|budget|budget_limit|budget_total|approved_budget'), spent: ['prior_encumbrances|prior_encumbrance|encumbered|encumbrances|committed', 'actuals|actuals_to_date|spent|spent_to_date|expended|ytd_spend'].map(money) };
}
function fromSnapshot(x: NonNullable<ReturnType<typeof snapshot>>, base: Record<string, unknown> & { po_number: string | null; vendor: string | null }, cap: number | null, others: { name: string; total: number | null; cur: string | null; id: string | null }[], receipt: boolean): Answer {
  const m = (n: number) => show(n, x.cur), wrong: string[] = [], fine: string[] = []; let gap = 0;
  const test = (good: boolean, yes: string, no: string, by = 0) => { if (good) fine.push(yes); else { wrong.push(no); gap ||= by; } };
  const bad = x.lines.filter((l) => !ok(l.qty * l.price / U, l.ext));
  test(!bad.length, `each of the ${x.lines.length} lines is quantity times price`, bad.map((l) => `line ${l.name} should be ${m(l.qty * l.price / U)}, but it says ${m(l.ext)}`).join('; '), bad[0] ? bad[0].ext - bad[0].qty * bad[0].price / U : 0);
  const sum = x.lines.reduce((a, l) => a + l.ext, 0), due = (x.sub ?? sum) + x.extra.reduce((a, e) => a + e.v, 0) - x.off;
  if (x.sub !== null) test(ok(sum, x.sub), `the lines add up to the subtotal ${m(x.sub)}`, `the lines add up to ${m(sum)}, but the subtotal says ${m(x.sub)}`, x.sub - sum);
  const parts = [...x.extra.map((e) => ` and ${e.name} ${m(e.v)}`), x.off ? ` less ${m(x.off)}` : ''].join('');
  test(ok(due, x.total), `${x.sub === null ? 'the lines' : 'the subtotal'}${parts} make${x.sub !== null && !x.extra.length ? 's' : ''} the total ${m(x.total)}`, `${x.sub === null ? 'the lines' : 'the subtotal'}${parts} come to ${m(due)}, but the total says ${m(x.total)}`, x.total - due);
  // The request repeats the main facts of the order before the extract.
  const asked = [...x.head.matchAll(/(?:US)?\$\s?([\d,]+(?:\.\d+)?)/g)].map((h) => cash(h[1]!));
  if (asked.length === 1) test(ok(asked[0]!, x.total), 'the amount in the request is the same', `the request says ${m(asked[0]!)}, but the order says ${m(x.total)}`, asked[0]! - x.total);
  const same = (v: string) => v.toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (base.po_number && x.id && same(base.po_number) !== same(x.id)) wrong.push(`the request is about ${base.po_number}, but the figures belong to ${clean(x.id, 60)}`);
  if (cap !== null) test(x.total <= cap, `the total is inside your limit ${m(cap)}`, `the total ${m(x.total)} is over your limit ${m(cap)}`, x.total - cap);
  const centre = /\bCC-[\w-]+/i.exec(x.head)?.[0];
  if (centre && x.centre) test(centre.toUpperCase() === x.centre.toUpperCase(), `the cost centre ${x.centre} is the same`, `the request says cost centre ${centre}, but the order says ${clean(x.centre, 60)}`);
  const bare = (v: string) => firm(v.replace(/\([^)]*\)/g, ' '));
  if (base.vendor && x.vendor && bare(base.vendor) && bare(x.vendor)) test(bare(base.vendor).includes(bare(x.vendor)) || bare(x.vendor).includes(bare(base.vendor)), 'the vendor is the same', `the request names ${base.vendor}, but the order names ${clean(x.vendor, 80)}`);
  if (x.state) test(/^(?:fully )?(?:approved|released)$/i.test(x.state), `the approval status is "${x.state}"`, `the approval status is "${x.state}"`);
  if (x.tier !== null) test(x.total <= x.tier, `the total is inside the sign-off limit ${m(x.tier)}${x.role ? ` (${clean(x.role, 60)})` : ''}`, `the total ${m(x.total)} is over the sign-off limit ${m(x.tier)}${x.role ? ` (${clean(x.role, 60)})` : ''} by ${m(x.total - x.tier)}`, x.total - x.tier);
  let left: number | null = null;
  if (x.cap !== null) {
    left = x.cap - x.spent.reduce<number>((a, v) => a + (v ?? 0), 0);
    test(x.total <= left, `the budget still has ${m(left)}, and ${m(left - x.total)} is left after this order`, `the budget has only ${m(left)} left (${m(x.cap)}${x.spent.some((v) => v) ? ` less ${m(x.cap - left)} already taken` : ''}), so this order of ${m(x.total)} is ${m(x.total - left)} too much`, x.total - left);
  }
  for (const o of others) {
    if (o.cur && x.cur && o.cur !== x.cur) wrong.push(`the ${o.name} is in ${o.cur}, but the extract is in ${x.cur}`);
    if (o.id && x.id && same(o.id) !== same(x.id)) wrong.push(`the ${o.name} is about ${clean(o.id, 60)}, but the extract is about ${clean(x.id, 60)}`);
  }
  for (const o of others) if (o.total !== null && !(o.cur && x.cur && o.cur !== x.cur)) test(ok(o.total, x.total), `the ${o.name} has the same total`, `the total of the ${o.name} is ${m(o.total)}, but the extract says ${m(x.total)}`, o.total - x.total);
  const open = [...others.filter((o) => o.total === null).map((o) => `the total of the ${o.name}`), ...(receipt ? ['the receipt of the goods'] : [])], good = !wrong.length && !open.length;
  const list = (a: string[]) => a.join('; ');
  return { ...base, po_number: base.po_number ?? x.id, vendor: base.vendor ?? (x.vendor ? clean(x.vendor, 80) : null), status: wrong.length ? 'discrepancy' : good ? 'verified' : 'not_verified', verified: good, amount: x.total / U, computed_total: due / U, currency: x.cur, budget_left_before: left === null ? null : left / U, discrepancy: Math.abs(gap) / U, discrepancies: wrong,
    answer: `${wrong.length ? `Not verified, do not commit the money yet. ${wrong.length === 1 ? 'One check fails' : `${wrong.length} checks fail`}: ${list(wrong)}.${fine.length ? ` These checks pass: ${list(fine)}.` : ''}` : `${good ? 'Verified: all' : 'Not fully verified. The'} ${fine.length} checks ${good ? '' : 'that we could do '}pass. ${list(fine).replace(/^./, (c) => c.toUpperCase())}.`}${open.length ? ` We did not compare ${open.join(' and ')}: compare ${open.length > 1 ? 'them' : 'it'} yourself before you pay.` : ''} This compares only the figures that you sent. We did not look into the ERP system.` };
}

export async function order(q: { po_number: string; vendor: string; order: string; invoice: string; received: string; limit: string }, now = Date.now()): Promise<Answer> {
  // "Invoice 88 lists 7 chairs": 88 is its name and no quantity.
  const named = (t: string) => t.replace(/\b(invoice|order|bill|quote|PO)\s+(?:no\.?\s*|number\s+|#\s*)?\d+\s+(?=(?:lists?|has|shows?|says|is for|covers|contains)\b)/gi, '$1 '); q = { ...q, order: named(q.order), invoice: named(q.invoice) };
  const priced = !q.invoice.trim() && !q.received.trim() && !q.limit.trim() ? lines(q.order) : null; if (priced) return { po_number: q.po_number || null, vendor: q.vendor || null, ...priced };
  [q.order, q.invoice, q.received].forEach(long);
  const texts = [q.order, q.invoice, q.received].map((t) => t.replace(/\s+/g, ' ').trim()).filter(Boolean), two = new Set(texts).size === 1 ? claimedIn(texts[0]!) : null; if (two) q = { ...q, order: two.file, invoice: two.claimed, received: '', limit: q.limit.length > 60 ? '' : q.limit };
  const base = { po_number: clean(q.po_number, 60) || null, vendor: clean(q.vendor, 80) || null, source: 'arithmetic on the figures that you sent', as_of: new Date(now).toISOString() };
  // "3 pallets of 48 boxes at 2.50 per box" are 144 boxes.
  const packs = (s: string) => s
    // "2 x 4 m timber beams, that is 2 beams of 4 metres, at 18.00 per beam": two beams, and 4 m is their length.
    .replace(/(?<![\w.,]|\d\s+(?:[A-Za-z-]+\s+){1,4}|\b[A-Z]{1,3}\d*\s)(\d{1,5})\s*x\s*\d+(?:\.\d+)?\s*(?:mm|cm|m|metres?|meters?|ft|foot|inch(?:es)?|kg|g|ml|l|litres?|liters?)\s+(?!(?:at|for|per|each)\b)((?:[a-z]+\s+){0,3}?[a-z]+)(?:,\s*(?:that is|i\.e\.|meaning|so)\s+\d+\s+[a-z]+\s+of\s+\d+(?:\.\d+)?(?:\s+[a-z]+)?,)?(?=\s+(?:at|@|for)\s)(?!\s+(?:at|@|for)\s+[^\s]*\d[\d,.]*\s*(?:[$€£]|USD|EUR|GBP|dollars|euros|pounds)?\s*(?:per|a|\/)\s*(?:running\s+)?(?:mm|cm|m|metres?|meters?|ft|foot|inch|kg|kilo\w*|g|grams?|ml|l|litres?|liters?)\b)/gi, '$1 $2')
    .replace(/(?<![\d.,])(\d{1,5})\s+[a-z]+\s+of\s+(\d{1,5})\s+([a-z]+)(\s+(?:at|@|for)\s+(?:[$€£]|USD|EUR|GBP)?\s?\d[\d,]*(?:\.\d+)?(?:\s?(?:[$€£]|USD|EUR|GBP|dollars|euros))?\s*(?:per|a|\/)\s*)([a-z]+)\b/gi, (m, a: string, n: string, inner: string, mid: string, unit: string) => (key(inner) && key(inner) === key(unit) || inner.toLowerCase() === `${unit.toLowerCase()}es` ? `${Number(a) * Number(n)} ${inner}${mid}${unit}` : m))
    // "3 x 40 tiles, that is 3 boxes of 40, at 2.00 per tile".
    .replace(/(?<![\d.,])(\d{1,5})\s*x\s*(\d{1,5})\s+([a-z]+)(?:,\s*(?:that is|i\.e\.|meaning|so)\s+\d+\s+[a-z]+\s+of\s+\d+(?:\s+[a-z]+)?,)?(\s+(?:at|@|for)\s+(?:[$€£]|USD|EUR|GBP)?\s?\d[\d,]*(?:\.\d+)?(?:\s?(?:[$€£]|USD|EUR|GBP|dollars|euros))?\s*(?:per|a|\/)\s*)([a-z]+)\b/gi, (m, a: string, n: string, inner: string, mid: string, unit: string) => (key(inner) && key(inner) === key(unit) || inner.toLowerCase() === `${unit.toLowerCase()}es` ? `${Number(a) * Number(n)} ${inner}${mid}${unit}` : m))
    // "and were billed 110" is the invoice.
    .replace(/,?\s+(?:and|but|then)\s+(?:(?:we|i)\s+)?(?:were|was|got|have been|had been)\s+(?:then\s+)?(?:billed|charged|invoiced)\s+(?:for\s+)?(?=(?:[$€£]|USD|EUR|GBP)?\s?\d[\d,]*(?:\.\d+)?\s?(?:[$€£]|USD|EUR|GBP|dollars|euros|pounds)?\s*(?:[.;?!]|,\s|$|in total\b|for (?:it|them|that)\b))/gi, '. The invoice is '); q = { ...q, order: packs(q.order), invoice: packs(q.invoice) };
  const whole = [q.order, q.invoice, q.received].filter((x, i, l) => l.indexOf(x) === i).join('\n'), prose = !q.invoice.trim() && !q.received.trim();
  if (!q.invoice.trim() && !q.received.trim()) { const p = papersIn(q.order); if (/\d/.test(p.order) && /\d/.test(p.invoice + p.received)) q = { ...q, order: p.order, invoice: p.invoice, received: p.received }; }
  // "3 widgets have not arrived" is a count of what is missing, and never of what came.
  const lost = /[^.;,\n]*\b(?:not|never)\s+(?:yet\s+)?(?:been\s+)?(?:arrived?|delivered|received|come in|turned up)\b[^.;,\n]*/i.exec(q.received)?.[0].trim() ?? ''; if (lost) q = { ...q, received: q.received.replace(lost, ' ') };
  const po = read(q.order), inv = read(q.invoice), got = read(q.received), arrived_ = lost ? null : cameIn(CAME.test(q.received) || !q.received.trim() ? whole : `Received ${q.received}`, (inv.lines.length ? inv : po).lines); if (arrived_ && (prose || !got.lines.length || got.lines.some((l) => weight(l.item)))) got.lines = arrived_; else if (whole.replace(BILL, 'invoice ').split(/(?<=[.;?!])\s+|\n/).some((s) => CAME.test(s) && VAGUE.test(s))) got.lines = [];
  const cap = new RegExp(M).exec(q.limit)?.[1] ?? new RegExp(`\\b(?:budget|limit|cap|ceiling)\\s{0,3}(?:(?:is|was|set|of|at|to|:|=)\\s{0,3}){0,3}${M}`, 'i').exec(q.order)?.[1] ?? null;
  const from = [q.order, q.invoice].find((t) => snapshot(t));
  if (from) {
    // The same text often comes in every field. Another text is another paper, and it must not be passed over.
    const own = (t: string) => { const [a, b] = [t, from].map((v) => v.replace(/\s+/g, ' ').trim()) as [string, string]; return !a || a === b || (a.length > 60 && b.startsWith(a)); };
    return fromSnapshot(snapshot(from)!, base, q.limit.length < 60 && cap ? cash(cap) : null, [q.order, q.invoice].filter((t) => !own(t)).map((t) => { const rest = t.trim().startsWith(from.trim()) ? t.trim().slice(from.trim().length) : t, e = snapshot(rest), p = read(rest); return { name: t === q.invoice ? 'invoice' : 'order', total: e?.total ?? worth(p), cur: e?.cur ?? p.currency, id: e?.id ?? (/^(?:[A-Z]+-)*PO\b/i.test(p.id ?? '') ? p.id : null) }; }), !own(q.received));
  }
  const award = await federal(q.po_number.trim() || q.order);
  if (award) {
    const paid = Math.round(award['Award Amount'] * U), wrong: string[] = [], asked = worth(inv) ?? worth(po), name = base.vendor ?? po.vendor;
    if (name && firm(name) && !firm(award['Recipient Name']).includes(firm(name)) && !firm(name).includes(firm(award['Recipient Name']))) wrong.push(`the vendor in the public record is ${clean(award['Recipient Name'], 80)}, not ${name}`);
    const other = [inv, po].map((p) => p.currency).find((c) => c && c !== 'USD');
    if (other) wrong.push(`your paper is in ${other} and the public record is in USD`);
    // A true order can still be billed wrongly, or never have arrived.
    wrong.push(...sums(po).gaps.map((g) => told(g, 'USD')), ...sums(inv).gaps.map((g) => `on the invoice, ${told(g, 'USD')}`), ...(inv.lines.length && po.lines.length ? match(inv, po, 'invoice', 'order').map((m) => m.text) : []));
    if (got.lines.length) { const m = inv.lines.length || po.lines.length ? match(inv.lines.length ? inv : po, { ...got, currency: null }, inv.lines.length ? 'invoice' : 'order', 'receipt').map((x) => x.text) : []; wrong.push(...m); if (!m.length && got.lines.every((l) => l.qty === 0)) wrong.push('the receipt shows that nothing arrived'); }
    if (!other && asked !== null && !ok(asked, paid)) wrong.push(`${worth(inv) !== null ? 'the invoice' : 'your paper'} says ${show(asked, 'USD')} and the public record says ${show(paid, 'USD')}, a difference of ${show(Math.abs(asked - paid), 'USD')}`);
    if (cap && !other && (asked ?? paid) > cash(cap)) wrong.push(`the amount ${show(asked ?? paid, 'USD')} is over the limit of ${show(cash(cap), 'USD')}`);
    return { ...base, po_number: award['Award ID'], vendor: clean(award['Recipient Name'], 80), source: 'USAspending.gov, the public record of US federal spending', status: wrong.length ? 'discrepancy' : 'verified', verified: !wrong.length, amount: paid / U, currency: 'USD', discrepancy: other ? null : asked === null ? 0 : Math.abs(asked - paid) / U, discrepancies: wrong,
      answer: `${wrong.length ? `Not verified. ${wrong.join('; ')}.` : 'Verified against the public record.'} ${award['Award ID']} is a real order of the US government: ${clean(award['Awarding Agency'], 80)} to ${clean(award['Recipient Name'], 80)}, ${show(paid, 'USD')}${award['Start Date'] ? `, ${award['Start Date']}${award['End Date'] ? ` to ${award['End Date']}` : ''}` : ''}${award.Description ? `, "${clean(award.Description, 120)}"` : ''} (USAspending.gov).${!other && asked !== null && ok(asked, paid) ? ` The amount that you gave, ${show(asked, 'USD')}, is the same.` : ''}${cap && !other && !wrong.some((w) => w.includes('limit')) ? ` It is inside the limit of ${show(cash(cap), 'USD')}.` : ''} The record does not show if the goods arrived, or if this invoice was paid before.` };
  }
  const lone = !seen(inv) && !got.lines.length && !po.lines.length && !sums(po).checks && !cap && po.total !== null;
  if ((!seen(po) && !seen(inv)) || lone) return { ...base, po_number: base.po_number ?? po.id, status: 'not_verified', verified: false, amount: lone ? po.total! / U : null, currency: lone ? po.currency : null, discrepancy: null, discrepancies: [], answer: `Not verified: ${lone ? `only one figure (${show(po.total!, po.currency)}) was given, and there is nothing to compare it with. ` : ''}${base.po_number ? `${lone ? 'Purchase' : 'purchase'} order ${base.po_number}` : `${lone ? 'The' : 'the'} purchase order`} cannot be confirmed from its number alone. Most purchase orders are private records of a company or a city. ${award === undefined ? 'The public record of US federal orders did not answer.' : 'We can look up only orders of the US federal government, and this is none that we found.'} To check one, send its lines (quantity and unit price), the tax and the total, and the invoice or the receipt to compare. Do not pay on the number alone.` };
  const main = seen(po) ? po : inv, s = sums(main), cur = main.currency ?? inv.currency, what = s.gaps.map((g) => told(g, cur)); let gap = s.gaps.at(-1) ? s.gaps.at(-1)!.found - s.gaps.at(-1)!.expected : 0;
  // The bill of another company is no bill for this order.
  const sellers = [base.vendor ?? po.vendor, inv.vendor].map((v) => (v && !/\d|^(?:mon|tues|wednes|thurs|fri|satur|sun)day\b|^(?:january|february|march|april|may|june|july|august|september|october|november|december|stock|warehouse|store|our|your|purchase|order|invoice)\b/i.test(v) ? firm(v) : '')) as [string, string];
  if (sellers[0] && sellers[1] && !sellers[0].includes(sellers[1]) && !sellers[1].includes(sellers[0])) what.push(`the invoice comes from ${inv.vendor}, but the order is with ${base.vendor ?? po.vendor}`);
  if (seen(po) && seen(inv)) {
    what.push(...sums(inv).gaps.map((g) => `on the invoice, ${told(g, cur)}`)); const m = match(inv, po, 'invoice', 'order'); what.push(...m.map((x) => x.text));
    const [x, y] = [worth(inv), worth(po)]; if (x !== null && y !== null && !ok(x, y) && s.gaps.length === 1 && ok(x, s.gaps[0]!.expected)) what.push(`the invoice of ${show(x, cur)} is what the lines of the order come to, so the wrong figure is the total that the order states`); else if (x !== null && y !== null && !ok(x, y)) { gap = x - y; what.push(`the invoice asks for ${show(x, cur)} and the order is ${show(y, cur)}, a difference of ${show(Math.abs(gap), cur)}`); } else if (m.length) gap = m.reduce((n, d) => n + d.money, 0);
  }
  // An invoice with one total has no quantities, so what came is set against the order.
  const set = inv.lines.length ? inv : po.lines.length ? po : null;
  if (got.lines.length && set) for (const m of match(set, { ...got, currency: null }, set === inv ? 'invoice' : 'order', 'receipt')) { what.push(m.text); if (!gap) gap = m.money; }
  // A word about what arrived that we could not read must never end in "Verified".
  const vague = !arrived_ && whole.replace(BILL, 'invoice ').split(/(?<=[.;?!])\s+|\n/).some((s) => CAME.test(s) && VAGUE.test(s)), unread = !lost && (vague || !(got.lines.length && set)) && !!set && /\d/.test(whole) && whole.replace(BILL, 'invoice ').split(/(?<=[.;?!])\s+|\n/).some((s) => CAME.test(s) && /\d/.test(s));
  const pay = got.lines.length && set && !lost && got.lines.length === set.lines.length && set.lines.every((l) => l.price !== null && l.qty !== null && got.lines.some((g) => g.qty !== null && key(g.item) === key(l.item))) && !set.tax && !set.rate && !set.discount && !set.shipping ? set.lines.reduce((n, l) => n + Math.min(l.qty!, got.lines.find((g) => key(g.item) === key(l.item))!.qty!) * l.price!, 0) : null;
  if (lost) what.push(`the receipt says: "${clean(lost, 160)}"`);
  const again = billedTwice(whole); if (again) what.push(again);
  const amount = worth(main); if (cap && amount !== null && amount > cash(cap)) what.push(`the amount ${show(amount, cur)} is over the limit of ${show(cash(cap), cur)}`), gap ||= amount - cash(cap);
  if (got.lines.length === 1 && got.lines[0]!.qty === 0 && !what.some((w) => w.includes('receipt'))) what.push('the receipt shows that nothing arrived');
  const checks = s.checks + (seen(po) && seen(inv) ? 1 : 0) + (got.lines.length && set ? 1 : 0) + (cap && amount !== null ? 1 : 0), blank = !seen(po) && !!(q.order.trim() || q.po_number.trim()), good = !what.length && checks > 0 && !blank && !unread, due_ = pay !== null && set && what.length && !ok(pay, sums(set).due ?? pay) ? ` At the prices of the ${set === inv ? 'invoice' : 'order'}, what came is worth ${show(pay, cur)}${amount !== null && !ok(worth(inv) ?? amount, pay) ? `, ${show(Math.abs((worth(inv) ?? amount) - pay), cur)} ${(worth(inv) ?? amount) > pay ? 'less' : 'more'} than the ${worth(inv) !== null ? 'invoice' : 'order'}` : ''}.` : '';
  return { ...base, po_number: base.po_number ?? main.id, vendor: base.vendor ?? main.vendor, status: what.length ? 'discrepancy' : unread && checks > 0 ? 'receipt_unclear' : good ? 'verified' : 'not_verified', verified: good, amount: amount === null ? null : amount / U, computed_total: s.due === null ? null : s.due / U, currency: cur, discrepancy: gap ? Math.abs(gap) / U : 0, discrepancies: what,
    answer: `${what.length ? `Not verified. ${what.length} difference${what.length === 1 ? '' : 's'}: ${what.join('; ')}. Hold the payment until this is cleared.${due_}` : unread && checks > 0 ? `Not verified: the text also says what arrived, and we could not read that part. ${amount === null ? 'The other figures' : `The other figures, ${show(amount, cur)},`} agree. Send what came as a list, for example "received: 10 chairs; 4 tables".` : good ? `Verified: the figures agree. ${amount === null ? 'Only quantities were given, no amounts' : s.due !== null ? `${main.lines.length === 1 ? 'The line comes' : `The ${main.lines.length} lines add up`} to ${show(s.due!, cur)}` : `The amount is ${show(amount!, cur)}`}${seen(po) && seen(inv) ? '. The invoice is the same as the order' : ''}${got.lines.length ? set ? '. The receipt fits' : '. The receipt has quantities, but neither the order nor the invoice gives one, so we could not compare them' : ''}${cap && amount !== null ? `. It is inside the limit of ${show(cash(cap), cur)}` : ''}.` : blank && checks > 0 ? `Not verified: the invoice (${amount === null ? 'quantities only' : show(amount, cur)}) ${s.checks ? 'adds up' : 'was read'}${cap && amount !== null ? ` and is inside the limit of ${show(cash(cap), cur)}` : ''}, but the order has no figures here, so the two cannot be compared.` : `Not verified: only one figure (${amount === null ? 'a quantity' : show(amount, cur)}) was given, and there is nothing to compare it with.`} This checks only the figures that were sent. It does not prove that the order is real or approved.` };
}

type Entry = { id: string; amount: number };
/** "INV-1 500.00; INV-2 300.00" as a list of numbers and amounts. Null when the text is not such a list. */
export function entries(text: string): Entry[] | null {
  const parts = west(text).split(/[;\n]|,(?!\d{3}\b)/).map((s) => s.trim()).filter(Boolean), out: Entry[] = [];
  for (const s of parts) { const m = new RegExp(`\\b([A-Z]{1,6}[-#]?\\d[\\w-]*|#\\d+)\\b[^\\d]*?${M}\\s*$`, 'i').exec(s); if (m) out.push({ id: m[1]!.toUpperCase(), amount: cash(m[2]!) }); }
  // A clause that is left over can hold a charge, so it is kept under its own words. A total is not an entry.
  if (out.length < 2 || out.length < parts.length * 0.6) return null;
  const end = out.at(-1)!, before = out.slice(0, -1); if (/\btotal\b/i.test(parts.at(-1)!) && before.length > 1 && ok(before.reduce((n, e) => n + e.amount, 0), end.amount)) out.pop();
  for (const s of parts) { if (!/\d/.test(s) || /\btotal\b/i.test(s) || new RegExp(`\\b([A-Z]{1,6}[-#]?\\d[\\w-]*|#\\d+)\\b[^\\d]*?${M}\\s*$`, 'i').test(s)) continue; const m = new RegExp(`^([^\\d]*?)${M}\\s*$`).exec(s); if (!m) return null; out.push({ id: clean(m[1]!, 40).toUpperCase() || 'AN ENTRY WITHOUT A NUMBER', amount: cash(m[2]!) }); }
  return out;
}
/** A builder bills all work to date, less a part kept back until the end, less what was paid before. */
function retained(invoice: string, book: string) {
  const all = west(book), rate = /(?<![\d.,])(\d{1,2}(?:\.\d+)?)\s?%\s?retention|retention (?:of|at|is|rate)?\s?(\d{1,2}(?:\.\d+)?)\s?%/i.exec(all), pick = (r: string) => [...all.matchAll(new RegExp(`${r}[^\\d.;%\\n]{0,40}?${M}(?!\\s?%|\\d|[.,]\\d)`, 'gi'))].map((m) => cash(m[1]!));
  const done = pick('\\b(?:certified|work done|valuation|value of (?:the )?work)\\b(?: work)?(?: (?:to date|done|so far))?'), paid = pick('\\b(?:earlier|previous(?:ly)?|prior|already|last)\\b(?: \\w+){0,3}? (?:paid|payments?|certified)\\b');
  const inv = read(invoice), led = read(book), a = worth(inv), r = Number(rate?.[1] ?? rate?.[2]), currency = inv.currency ?? led.currency;
  // More than one figure for the same thing is no clear case, and a payment told before retention needs another sum.
  if (inv.currency && led.currency && inv.currency !== led.currency) return null;
  if (!rate || a === null || done.length !== 1 || paid.length !== 1 || /before retention|gross of retention/i.test(all)) return null;
  const net = Math.round(done[0]! * (1 - r / 100)), due = net - paid[0]!, says = /\btotal\b/i.test(book) ? led.total : null; if (says !== null && !ok(says, due)) return null;
  const good = ok(a, due), how = `${show(done[0]!, currency)} certified less ${r}% retention is ${show(net, currency)}, and less ${show(paid[0]!, currency)} paid before, ${show(due, currency)} is due now`, gap = `the invoice asks for ${show(a, currency)}, and that is ${show(Math.abs(a - due), currency)} ${a > due ? 'too much' : 'too little'}`;
  return { status: good ? 'reconciled' : 'discrepancy', reconciled: good, discrepancy: Math.abs(a - due) / U, invoice_total: a / U, ledger_total: due / U, currency, discrepancies: good ? [] : [gap], explanation: how, answer: `${good ? 'Reconciled' : 'Not reconciled'}: ${how}. ${good ? `The invoice asks for the same ${show(a, currency)}` : gap[0]!.toUpperCase() + gap.slice(1)}. We read the earlier payment as the amount after retention. This compares only the figures that were sent.` };
}
/** The total of one short paper: the amount after "=", the last amount, or quantity times price when only a price is there. */
function totalOf(t: string): { cents: number; cur: string | null } | null {
  const all = [...t.matchAll(/(-|\()?\s?(?:([$€£]|\b(?:USD|EUR|GBP)\b)\s?(-?\d[\d,]*(?:\.\d{1,2})?)|(?<![\w.,-])(\d[\d,]*(?:\.\d{1,2})?)\s?(€|£|(?:USD|EUR|GBP)\b)|(?<![\d.,])(\d[\d,]*\.\d{2})(?![\d%]))/g)], last = all.at(-1); if (!last) return null;
  // A credit or a minus is no simple invoice. The other rules handle it.
  if (all.some((m) => (m[1] === '-' || (m[1] === '(' && /^\s*\)/.test(t.slice(m.index! + m[0].length)) && /\bcredit\b/i.test(t)) || (m[3] ?? '').startsWith('-')))) return null;
  const sign = all.map((m) => m[2] ?? m[5]).find(Boolean), cur = sign ? SIGNS[sign] ?? sign : null, n = /(?<![\d.,])(\d[\d,]*(?:\.\d+)?)\s?(?:u|units?|pcs?|pieces?|x)?\s*[@×x]\s*$/i.exec(t.slice(0, last.index));
  return { cents: Math.round(cash(last[3] ?? last[4] ?? last[6]!) * (all.length === 1 && n ? Number(n[1]!.replace(/,/g, '')) : 1)), cur };
}
/** The invoice against the order of the same chain. Null when the order or an amount is missing. */
function chain(id: string, l: { own: string; rest: string }, tolerance: string): Answer | null {
  const order = l.rest.split('\n').filter((x) => /^\s*(?:PO|purchase order)\b/i.test(x)), x = totalOf(l.own), y = order.length === 1 ? totalOf(order[0]!) : null; if (!x || !y) return null;
  const receipts = l.rest.split('\n').filter((x) => /^\s*(?:GRN|GR|receipt|goods receipt|delivery note)\b/i.test(x)), name = clean(id, 40), mixed = !!x.cur && !!y.cur && x.cur !== y.cur, c = x.cur ?? y.cur, d = Math.abs(x.cents - y.cents), pc = /(\d+(?:\.\d+)?)\s*%/.exec(tolerance)?.[1], fix = pc ? null : new RegExp(M).exec(tolerance)?.[1], allow = pc ? (y.cents * Number(pc)) / 100 : fix ? cash(fix) : 0;
  const n = [...new Set([...[l.own, order[0]!, ...(receipts.length === 1 ? receipts : [])].join(' ; ').matchAll(/(?<![\d.,$])(\d{1,6})\s?(?:u|units?|pcs?|pieces?)\b/gi)].map((m) => Number(m[1])))], near = !mixed && !ok(x.cents, y.cents) && d <= allow;
  const gap = [...(mixed ? [`${name} is in ${x.cur} and the order is in ${y.cur}, so the amounts cannot be compared`] : ok(x.cents, y.cents) || near ? [] : [`${name} is ${show(x.cents, c)} and the order is ${show(y.cents, c)}, a difference of ${show(d, c)}`]), ...(n.length > 1 ? [`the quantities differ: ${n.join(' and ')}`] : [])];
  return { status: gap.length ? 'discrepancy' : near ? 'within_tolerance' : 'reconciled', reconciled: !gap.length, discrepancy: mixed ? null : d / U, invoice_total: x.cents / U, ledger_total: y.cents / U, currency: mixed ? null : c, discrepancies: gap, explanation: gap.length ? gap.join('; ') : 'the papers agree',
    answer: `${gap.length ? `Not reconciled: ${gap.join('; ')}` : near ? `Reconciled: ${name} is ${show(x.cents, c)} and the order is ${show(y.cents, c)}. The difference of ${show(d, c)} is inside the tolerance that you gave (${clean(tolerance, 30)})` : `Reconciled: ${name} is ${show(x.cents, c)}, and so is the order${n.length ? `. The quantity is ${n[0]} on each paper that names one` : ''}`}. This checks only the figures that were sent.` };
}

export async function ledger(q: { invoice: string; ledger: string; tolerance: string }, now = Date.now()): Promise<Answer> {
  // The two fields can hold only the numbers of the papers, and the third one the whole question: "INV-508 ($6,480.00 ...) against GL-442 ($6,000.00)".
  long(q.tolerance);
  const full = (id: string) => (/^[A-Za-z]*[-# ]?\d[\w-]*$/.test(id.trim()) && !/^\d+(?:\.\d+)?$/.test(id.trim()) ? new RegExp(`(?<![\\w-])${id.trim().replace(/[^\w ]/g, '\\$&')}\\s*\\(((?:[^()]|\\([^()]*\\))*)\\)`, 'i').exec(q.tolerance)?.[1] ?? null : null), more = { invoice: full(q.invoice), ledger: full(q.ledger) };
  if (more.invoice || more.ledger) q = { invoice: more.invoice ? `${q.invoice.trim()}: ${more.invoice}` : q.invoice, ledger: more.ledger ? `${q.ledger.trim()}: ${more.ledger}` : q.ledger, tolerance: /\btolerance\b[^.\d;]{0,25}(\d+(?:\.\d+)?\s?%)/i.exec(q.tolerance)?.[1] ?? /(\d+(?:\.\d+)?\s?%)\s+tolerance\b/i.exec(q.tolerance)?.[1] ?? '' };
  long(q.invoice); long(q.ledger);
  // "INV-9 total 995.00, tolerance 1%": the rule can stand behind a figure when its own field is empty.
  if (!q.tolerance.trim()) { const T = /[,;(]?\s*\b(?:(?:with(?:in)?\s+)?(?:a\s+|the\s+)?tolerance\s*(?:of|is|:|=)?\s*(\d+(?:\.\d+)?\s?%)|(?:with(?:in)?\s+)?(?:a\s+|the\s+)?(\d+(?:\.\d+)?\s?%)\s+tolerance)(?![\w%])\)?/i, x = T.exec(q.invoice), y = T.exec(q.ledger), v = [x, y].flatMap((m) => (m ? [(m[1] ?? m[2])!.replace(/\s/g, '')] : [])); if (v.length && new Set(v).size === 1 && (`${q.invoice}; ${q.ledger}`.match(/\btolerance\b/gi) ?? []).length === v.length && !/\b(?:old|former|previous|past|expired|current|new)\s+tolerance\b/i.test(`${q.invoice}; ${q.ledger}`) && !/\b(?:no|not|without|zero)\b[^.;]{0,20}\btolerance\b/i.test(`${q.invoice}; ${q.ledger}`)) q = { invoice: q.invoice.replace(T, ''), ledger: q.ledger.replace(T, ''), tolerance: v[0]! }; }
  const base = { source: 'arithmetic on the figures that you sent', as_of: new Date(now).toISOString() };
  if (!q.invoice.trim()) throw new InputError('Give "invoice": its lines or its total.');
  const lone = paperOf(q.invoice, q.ledger), one = lone && chain(q.invoice.trim(), lone, q.tolerance); if (one) return { ...base, ...one };
  if (!q.ledger.trim()) { const p = papersIn(q.invoice), other = [p.ledger, p.order, p.received].find((x) => /\d/.test(x)); if (/\d/.test(p.invoice) && other) q = { ...q, invoice: p.invoice, ledger: other }; }
  // "..., ledger posted $90" inside the invoice text is the other side.
  else { const i = q.invoice.search(/\b(?:ledger|gl|erp)\s{1,3}(?:(?:entry|balance|record)\s{1,3})?(?:(?:posted|posts|shows?|showed|has|records?|recorded|booked|is|reads|says)\b|[=:])[^;\n]*$|\b(?:ledger|gl|erp)[=:][^;\n]*$/i), own = i < 0 ? '' : q.invoice.slice(0, i); if (own && /\d/.test(bare(own))) q = { ...q, invoice: own }; }
  const kept = retained(q.invoice, q.ledger); if (kept) return { ...base, ...kept };
  const [ea, eb] = [entries(q.invoice), entries(q.ledger)], pc = /(\d+(?:\.\d+)?)\s*%/.exec(q.tolerance)?.[1], fix = pc ? null : new RegExp(M).exec(q.tolerance)?.[1];
  const what: string[] = []; let a: number | null, b: number | null, cur: string | null, note = '';
  if (ea && eb) {
    const [x, y] = [q.invoice, q.ledger].map((t) => { const c = new RegExp(CUR).exec(t)?.[0]; return c ? SIGNS[c] ?? c : null; }); cur = x ?? y ?? null; if (x && y && x !== y) what.push(`the currencies differ (${x} and ${y}), so the amounts cannot be compared`);
    a = ea.reduce((n, e) => n + e.amount, 0); b = eb.reduce((n, e) => n + e.amount, 0);
    const twice = (l: Entry[], n: string) => l.filter((e, i) => l.findIndex((x) => x.id === e.id) < i).forEach((e) => what.push(`${e.id} is in the ${n} more than once (${show(e.amount, cur)})`)); twice(ea, 'invoice list'); twice(eb, 'ledger');
    for (const e of new Map(ea.map((x) => [x.id, x])).values()) { const r = eb.find((x) => x.id === e.id); if (!r) what.push(`${e.id} (${show(e.amount, cur)}) is not in the ledger`); else if (!ok(r.amount, e.amount)) what.push(`${e.id} is ${show(e.amount, cur)} on the invoice and ${show(r.amount, cur)} in the ledger, a difference of ${show(Math.abs(e.amount - r.amount), cur)}`); }
    for (const e of new Map(eb.map((x) => [x.id, x])).values()) if (!ea.some((x) => x.id === e.id)) what.push(`${e.id} (${show(e.amount, cur)}) is in the ledger without an invoice`);
  } else {
    const x = read(q.invoice), y = read(q.ledger); cur = x.currency ?? y.currency; a = worth(x); b = worth(y);
    what.push(...sums(x).gaps.map((g) => `on the invoice, ${told(g, cur)}`), ...sums(y).gaps.map((g) => `in the ledger, ${told(g, cur)}`), ...(x.lines.length && y.lines.length ? match(x, y, 'invoice', 'ledger').map((m) => m.text) : x.currency && y.currency && x.currency !== y.currency ? [`the currencies differ (${x.currency} and ${y.currency}), so the amounts cannot be compared`] : []));
    // The receipt can be told inside the ledger text: "GRN-510 (certified scale weight: 19.72 MT)".
    const came = [...q.ledger.matchAll(/\b(?:GRN|goods receipt|scale weight|weighed|received)\b[^.;\n]{0,60}?(?<![\w.,-])(\d{1,7}(?:\.\d+)?)\s?(?:MT|metric tons?|tons?|tonnes?|kgs?|units?|pcs)\b/gi)], one = x.lines.length === 1 ? x.lines[0]! : null;
    if (came.length === 1 && one?.qty && one.price !== null) {
      const n = Number(came[0]![1]), miss = one.qty - n, room = Number(pc ?? /(?:\+\/-|±)\s?(\d+(?:\.\d+)?)\s?%/.exec(q.ledger)?.[1] ?? 0), far = Math.abs(miss / one.qty) * 100, told_ = `the invoice bills ${one.qty} and the receipt shows ${n}, ${far.toFixed(2)}% ${miss > 0 ? 'less' : 'more'}, worth ${show(Math.abs(miss) * one.price, cur)}`;
      if (far > room + 1e-9) what.push(told_); else if (miss) note = ` But ${told_}. That is inside the tolerance of ${room}%.`;
    }
    const net = x.lines.length && x.lines.every((l) => l.price !== null && l.qty !== null) ? x.lines.reduce((s, l) => s + Math.round(l.qty! * l.price!), 0) : null, tax = x.tax ?? (a === null ? null : x.subtotal !== null ? a - x.subtotal : x.rate !== null && net !== null && ok(a, net * (1 + x.rate / 100)) ? a - net : null);
    if (a !== null && b !== null && tax && ok(a - b, tax)) note = ` The whole difference is the tax of ${show(tax, cur)}: the amounts before tax agree. Look whether the ledger holds the tax in another account.`;
  }
  if (a === null || b === null) return { ...base, status: 'not_enough', reconciled: false, discrepancy: null, invoice_total: a === null ? null : a / U, ledger_total: b === null ? null : b / U, currency: cur, discrepancies: what, explanation: 'an amount is missing', answer: `Not reconciled: ${a === null ? 'no amount could be read in the invoice' : 'no amount could be read in the ledger'}, so there is nothing to compare.${what.length ? ` Already wrong: ${what.join('; ')}.` : ''} Send both sides with their amounts, for example "INV-7 total 1,250.00" and "ledger entry 1,200.00".` };
  const gap = a - b, allow = pc ? Math.abs(b) * Number(pc) / 100 : fix ? cash(fix) : 0;
  if (!ok(a, b) && !what.some((w) => w.startsWith('the currencies differ'))) what.push(`the invoice total is ${show(a, cur)} and the ledger total is ${show(b, cur)}: the ledger is ${show(Math.abs(gap), cur)} ${gap > 0 ? 'short' : 'over'}`);
  const mixed = what.some((w) => w.startsWith('the currencies differ'));
  const near = !mixed && !ok(a, b) && allow > 0 && Math.abs(gap) <= allow && what.length === 1, good = !what.length || near;
  return { ...base, status: good ? near || note ? 'within_tolerance' : 'reconciled' : 'discrepancy', reconciled: good, discrepancy: mixed ? null : Math.abs(gap) / U, invoice_total: a / U, ledger_total: b / U, currency: cur, discrepancies: what, explanation: what[0] ?? 'both sides agree',
    answer: good ? `Reconciled: ${near ? `the difference of ${show(Math.abs(gap), cur)} is inside the tolerance that you gave (${clean(q.tolerance, 30)})` : `the invoice and the ledger both come to ${show(a, cur)}, and no line differs`}.${note} This compares only the figures that were sent.` : `Not reconciled. ${what.length} difference${what.length === 1 ? '' : 's'}: ${what.join('; ')}. ${mixed ? '' : `Net difference: ${show(Math.abs(gap), cur)}.`}${gap === 0 && !mixed ? ' The totals agree, but the lines do not: a check of the totals alone would miss this.' : ''}${note}` };
}

/** "Ordered 1,200 kg at USD 2.40, received 1,150 kg, invoice USD 2,880": one line, what came, and what is asked. Null when a number is left that this does not understand. */
export function settle(question: string): Answer | null {
  const t = question.replace(/(?<![\d.,])(\d{1,3}(?:\.\d{3})*),(\d\d)(?![\d,.]*\d)/g, (_, a: string, b: string) => `${a.replace(/\./g, '')}.${b}`).replace(/(\d),(?=\d{3}(?!\d))/g, '$1');
  const N = '(\\d+(?:\\.\\d+)?)', C = '(US\\$|USD|EUR|GBP|JPY|CHF|CAD|AUD|[$€£¥])\\s?', find = (s: string) => new RegExp(s, 'i').exec(t);
  const o = find(`\\b(?:order(?:ed|s)?|PO|purchase order)\\b[^.;\\d]{0,30}${N}\\s*([a-z]+)?(?:\\s+[a-z]+){0,4}?\\s*(?:@|at|for)\\s*${C}${N}\\s*(?:each|apiece|a piece|per\\s+[a-z]+|/\\s?[a-z]+)?`), got = find(`\\b(?:received|delivered|arrived)\\s*:?\\s*(?:only\\s+)?${N}(?!\\s*%)`) ?? find(`(?<![\\d.])${N}\\s*[a-z]*\\s+(?:(?:were|was|have been|has been|only)\\s+)?(?:received|delivered|arrived)\\b`), bill = find(`\\binvoice[sd]?\\b[^.;\\d]{0,40}?${C}${N}(?!\\s*(?:each|per|/))`);
  // No word about a delivery, and the question only holds the invoice against the order: then the order is the measure.
  const paper = !got && /\b(?:match\w*|agrees?|correct\w*|right|consistent|overcharg\w*|overbill\w*|in line|same as|reconcil\w*|difference|expected)\b/i.test(t) && !/\b(?:receiv\w*|deliver\w*|arriv\w*|receipt|short|missing|partial\w*|back-?order\w*|ship\w*|came|cancel\w*|chang\w*|amend\w*|reduc\w*|increas\w*|revis\w*|later|then|instead|not|never)\b|n['’]t\b/i.test(t);
  if (!o || !got && !paper || !bill || !/\b(?:each|apiece|a piece|per\s|\/)/i.test(o[0]) && !/@|\bat\b/i.test(o[0])) return null;
  const rate = find(`${N}\\s?%\\s*(?:sales\\s+)?(?:tax|VAT|GST)\\b`), cut = find(`${N}\\s?%\\s*(?:[a-z-]+\\s+){0,3}discount\\b|discount\\s+of\\s+${N}\\s?%`), off = cut ? Number(cut[1] ?? cut[2]) : 0;
  const qty = Number(o[1]), price = Number(o[4]), came = got ? Number(got[1]) : Number(o[1]), asked = Number(bill[2]), sign = (c: string) => ({ $: 'USD', 'US$': 'USD', '€': 'EUR', '£': 'GBP', '¥': 'JPY' })[c.toUpperCase()] ?? c.toUpperCase(), cur = sign(o[3]!); if (sign(bill[1]!) !== cur) return null;
  // Every number of the text must have a place. A second line, a fee or an earlier payment changes the sum.
  const known = [qty, price, came, asked, ...(rate ? [Number(rate[1])] : []), ...(cut ? [off] : [])], left = (t.replace(/\b(?:PO|INV|invoice|order)\s*(?:no\.?|number)?[\s#-]*\d{3,}\b(?!\.)/gi, ' ').match(/\d+(?:\.\d+)?/g) ?? []).map(Number); if (left.some((n) => !known.includes(n)) || /\b(?:credit note|deposit|prepaid|already paid|shipping|freight|tolerance|damaged|rejected|returned|defective|second invoice|fees?|charges?|surcharge|handling|insurance|includ\w*|incl\.?|inclusive|gross|net|on (?:mon|tues|wednes|thurs|fri|satur|sun)day)\b|[-−]\s?(?:US\$|USD|EUR|GBP|JPY|CHF|CAD|AUD|[$€£¥])\s?\d|(?:US\$|USD|EUR|GBP|JPY|CHF|CAD|AUD|[$€£¥])\s?[-−]\s?\d/i.test(t)) return null;
  // Two deliveries, two units or a discount that lowers the bill itself need more than this sum.
  if (got && (t.match(/\b(?:received|delivered|arrived)\b/gi) ?? []).filter((_, i, l) => l.length > 1).length > 1 && (t.match(new RegExp(`(?<![\\d.])${came}(?![\\d.]*\\d)`, 'g')) ?? []).length > 1 && came !== qty) return null;
  // Each number stands once: "50" as a price and again as a cancelled quantity is a second fact. An invoice "for tables" is not the one for the chairs.
  const item = o[2]?.toLowerCase().replace(/s$/, ''), billed = paper ? new RegExp(`${bill[0].replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s+(?:for|covers?|lists?)\\s+(?:the\\s+)?([a-z]+)`, 'i').exec(t)?.[1]?.toLowerCase().replace(/s$/, '') : undefined;
  if (paper && (left.length !== 3 + (rate ? 1 : 0) + (cut ? 1 : 0) || billed && billed !== item && !/^(?:order|good|item|thi|that|them|all)$/.test(billed))) return null;
  if (new Set((t.match(/\d\s*(kg|kilograms?|g|grams?|lbs?|pounds?|tons?|tonnes?|litres?|liters?|ml|boxes|pallets|dozens?)\b/gi) ?? []).map((x) => x.replace(/^\d\s*/, '').toLowerCase())).size > 1 || cut && !/\b(?:early|prompt|within|payment|cash)\b/i.test(t)) return null;
  const two = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100, m = (n: number) => `${cur} ${two(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`, use = Math.min(qty, came), net = two(use * price), tax = rate ? two(net * Number(rate[1]) / 100) : 0, due = two(net + tax), gap_ = two(asked - due), /* half a cent of tax can be rounded up or down */ over = paper && rate && Math.abs(gap_) <= 0.01 ? 0 : gap_, pay = two(Math.min(due, asked) * (1 - off / 100));
  // "Was I overcharged?" asks the other way round, so that answer has no yes or no in front.
  const plain_ = !/\b(?:overcharg\w*|overbill\w*|difference|wrong|too (?:much|high)|mismatch\w*)\b/i.test(t);
  const how = `${use} x ${price} = ${m(net)}${rate ? `, plus ${rate[1]}% tax of ${m(tax)} = ${m(due)}` : ''}`;
  return { status: over > 0 ? 'discrepancy' : over < 0 ? 'under_billed' : 'verified', verified: over === 0, supported_amount: due, disputed_amount: Math.max(0, over), amount_to_pay: pay, currency: cur, discrepancy: Math.abs(over), source: 'The numbers in your question, worked out by code', as_of: new Date().toISOString(),
    answer: `${paper && over ? `${plain_ ? 'No, the' : 'The'} invoice does not match the order. ` : ''}${over > 0 ? `Pay ${m(pay)}${cut ? '' : ', not the full invoice'}. ${m(due)} is supported and ${m(over)} is disputed` : over < 0 ? `The invoice is ${m(-over)} lower than ${paper ? 'the order' : 'the goods that came'}: ${m(asked)} asked, ${m(due)} supported. Pay no more than it asks, and tell the supplier` : `${!paper ? 'The invoice is right' : plain_ ? 'Yes, the invoice matches the order' : 'The invoice matches the order'}: ${m(due)}`}. ${came < qty ? `${came} of ${qty} came, so only what came is paid: ` : came > qty ? `${came} came and only ${qty} were ordered, so ${qty} count: ` : ''}${how}, and the invoice asks for ${m(asked)}.${cut ? ` The discount of ${off}% on ${m(Math.min(due, asked))} leaves ${m(pay)}, if you pay inside its time.` : ''} ${paper ? 'The question does not say if the goods came, so check that before you pay. ' : ''}We used the numbers of your question and saw no paper.` };
}
