import type { Answer } from './errors.ts';

/*
 * Whole requests that are only arithmetic. Each one answers only when it has read every number of the question.
 * A number that is left over can be a condition, and then the older rules or a "not checked" are the better answer.
 */
const AMOUNT = String.raw`\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?`, val = (s: string) => Number(s.replace(/,/g, '')), cash = (n: number) => (Math.round(n * 100) / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }), neat = (n: number, d = 3) => Number(n.toFixed(d)).toLocaleString('en-US', { maximumFractionDigits: d });
const CUR = String.raw`(?:[$€£]|(?:USD|EUR|GBP|CHF|CAD|AUD)\b|(?:US )?dollars?\b|euros?\b|pounds?\b)`, now_ = () => new Date().toISOString();
/** Takes a match out of the text, so that what is left can be looked at. */
function taker(text: string) { let t = text; return { take: (r: RegExp) => { const m = r.exec(t); if (m) t = `${t.slice(0, m.index)} ; ${t.slice(m.index + m[0].length)}`; return m; }, rest: () => t }; }
const clear = (t: string) => !/\d/.test(t.replace(/\b(?:PO|INV|order|invoice)[-# ]?[A-Z]*\d[\w-]*/gi, ' '));

/** "20 chairs at 45.00 and 5 tables at 120.00, 10% discount on the chairs only, 20% VAT on everything. The invoice says 1,692.00." */
export function lines(text: string): Answer | null {
  if (!/\bdiscount\b|\boff\b/i.test(text) || !/\binvoic|\bbill/i.test(text)) return null;
  const s = taker(text), items: { n: number; what: string; price: number }[] = [];
  const one = new RegExp(String.raw`(?<![\w.,])(${AMOUNT})\s+((?:[a-z-]+\s+){0,2}[a-z-]+)\s+(?:at|@|for)\s+${CUR}?\s?(${AMOUNT})\s?${CUR}?(?:\s*(?:each|apiece|per\s+[a-z]+))?`, 'i'); for (let m = s.take(one); m && items.length < 12; m = s.take(one)) items.push({ n: val(m[1]!), what: m[2]!.toLowerCase(), price: val(m[3]!) });
  if (items.length < 2 || /(?:VAT|GST|tax)\s+(?:only\s+)?(?:on|for|to)\s+(?!everything\b|all\b|both\b|the (?:whole|total)\b)/i.test(text)) return null; // a tax on one line only is another sum
  const cut = s.take(/(\d{1,2}(?:\.\d+)?)\s*%\s*(?:discount|off)\s+(?:only\s+)?(?:on|for)\s+(?:only\s+)?(?:the\s+)?([a-z-]+(?:\s[a-z-]+)?)(?:\s+only)?/i), tax = s.take(/(\d{1,2}(?:\.\d+)?)\s*%\s*(?:VAT|GST|(?:sales )?tax)(?:\s+(?:on|to)\s+(?:everything|all(?: lines| items)?|the (?:whole|total)(?: order)?|both))?/i), says = s.take(new RegExp(String.raw`\b(?:invoice\w*|bill\w*)\b[^\d.;?!]{0,30}?${CUR}?\s?(${AMOUNT})\s?${CUR}?`, 'i'));
  if (!cut || !says || !clear(s.rest()) || /\bVAT|\btax/i.test(s.rest())) return null;
  const word = cut[2]!.toLowerCase().replace(/\s+(?:and|with|plus|only)$/, ''), all = /^(?:everything|all\b|both|total|whole|order)/.test(word), hit = items.filter((i) => all || word.split(' ').every((x) => i.what.split(' ').some((w) => w === x || `${w}s` === x || w === `${x}s`))); if (!hit.length) return null;
  const off = 1 - Number(cut[1]) / 100, parts = items.map((i) => ({ ...i, sum: Math.round(i.n * i.price * (hit.includes(i) ? off : 1) * 100) / 100 })), net = parts.reduce((x, p) => x + p.sum, 0), due = Math.round(net * (1 + (tax ? Number(tax[1]) / 100 : 0)) * 100) / 100, bill = val(says[1]!), gap = Math.round((bill - due) * 100) / 100, good = Math.abs(gap) < 0.011;
  const how = `${parts.map((p) => `${neat(p.n)} ${p.what} at ${cash(p.price)}${hit.includes(p) || hit.some((h) => h.what === p.what) ? ` less ${cut[1]}%` : ''} = ${cash(p.sum)}`).join('; ')}; together ${cash(net)}${tax ? `, and with ${tax[1]}% tax ${cash(due)}` : ''}`;
  return { status: good ? 'verified' : 'discrepancy', verified: good, amount: bill, computed_total: due, discrepancy: Math.abs(gap), discrepancies: good ? [] : [`the invoice asks for ${cash(bill)} and the order comes to ${cash(due)}`], source: 'the figures in the question', as_of: now_(), answer: `${good ? 'Verified: the figures agree.' : `Not verified: the invoice is ${cash(Math.abs(gap))} ${gap > 0 ? 'too high' : 'too low'}.`} ${how}. The invoice says ${cash(bill)}. This checks only the figures that were sent. It does not prove that the order is real or approved.` };
}

/** "Invoice total is 1,200.00 incl. 20% VAT. The ledger shows 1,000.00 net and 200.00 VAT." */
export function withTax(text: string): Answer | null {
  const s = taker(text), inv = s.take(new RegExp(String.raw`\binvoice\b[^\d;?!]{0,40}?${CUR}?\s?(${AMOUNT})\s?${CUR}?\s*[,(]?\s*(?:incl(?:\.|uding|usive of|udes)?|with)\s+(?:of\s+)?(\d{1,2}(?:\.\d+)?)\s*%\s*(?:VAT|GST|(?:sales )?tax)\)?`, 'i')); if (!inv) return null;
  const net = s.take(new RegExp(String.raw`(${AMOUNT})\s?${CUR}?\s+(?:net|before (?:VAT|tax))|\bnet\b(?:\s+(?:of|amount))?[^\d;.?!]{0,12}(${AMOUNT})`, 'i')), tax = s.take(new RegExp(String.raw`(${AMOUNT})\s?${CUR}?\s+(?:of\s+|in\s+)?(?:VAT|GST|tax)\b|\b(?:VAT|GST|tax)\b(?:\s+(?:of|amount))?[^\d;.?!]{0,12}(${AMOUNT})`, 'i')); if (!net || !tax || !clear(s.rest()) || !/\b(?:ledger|books|GL)\b/i.test(text)) return null;
  const gross = val(inv[1]!), rate = Number(inv[2]), a = val(net[1] ?? net[2]!), b = val(tax[1] ?? tax[2]!), own = gross / (1 + rate / 100), near = (x: number, y: number) => Math.abs(x - y) < 0.011, off = [...(near(a, own) ? [] : [`the net part should be ${cash(own)} and the ledger has ${cash(a)}`]), ...(near(b, gross - own) ? [] : [`the tax should be ${cash(gross - own)} and the ledger has ${cash(b)}`]), ...(near(a + b, gross) ? [] : [`net and tax in the ledger add up to ${cash(a + b)}, not ${cash(gross)}`])];
  return { status: off.length ? 'discrepancy' : 'reconciled', reconciled: !off.length, discrepancy: Math.round(Math.abs(gross - a - b) * 100) / 100, invoice_total: gross, ledger_total: Math.round((a + b) * 100) / 100, discrepancies: off, source: 'arithmetic on the figures that you sent', as_of: now_(), answer: `${off.length ? `Not reconciled: ${off.join('; ')}.` : 'Yes, reconciled: they agree.'} ${cash(gross)} with ${rate}% tax inside is ${cash(own)} net and ${cash(gross - own)} tax. The ledger has ${cash(a)} and ${cash(b)}, together ${cash(a + b)}.` };
}

/** "900 kW in total, 600 kW for IT. We plan to cut PUE to 1.3. How many kW, and what is that per year at 0.12 euros per kWh?" */
export function lowerPue(text: string, total: number | null, it: number | null): string | null {
  const m = /\b(?:cut|lower|reduce|bring|get|improve|drop|move)\w*\b[^.?!\d]{0,30}\bPUE\b[^.?!\d]{0,20}(?:from\s+\d(?:\.\d+)?\s+)?\bto\s+(\d(?:\.\d+)?)|\bPUE\s+(?:goal|target|of our plan)\s+(?:of|is)\s+(\d(?:\.\d+)?)/i.exec(text), goal = m ? Number(m[1] ?? m[2]) : 0; if (!m || !total || !it || goal < 1) return null;
  const need = goal * it, save = total - need, p = new RegExp(String.raw`([$€£])?\s?(\d+(?:\.\d+)?)\s*(${CUR}|cents?\b|ct\b)?\s*(?:per|a|\/)\s*kWh`, 'i').exec(text); if (save <= 0) return `A PUE of ${goal} is ${neat(need)} kW for the whole site at the same IT load. The site is at or under that already.`;
  const unit = p ? (p[1] ?? p[3] ?? '') : '', price = p ? Number(p[2]) / (/^c(?:ent|t)/i.test(unit) ? 100 : 1) : 0, year = save * 8760;
  return `To come to a PUE of ${goal} with the same IT load, the whole site must fall to ${neat(need)} kW, so you must save ${neat(save)} kW.${/\b(?:year|annual)/i.test(text) || p ? ` Over a year of 8,760 hours that is ${neat(year, 0)} kWh${price ? `, or ${cash(year * price)}${/^c/i.test(unit) ? ' in the main unit' : unit ? ` ${unit}` : ''} at ${price} per kWh` : ''}, if the load is the same at all hours.` : ''}`;
}

/** "A promises 99.9% and B 99.99%, per month of 30 days. How many minutes does each allow?" */
export function allowances(text: string): Answer | null {
  const all = [...new Set([...text.matchAll(/(?<![\d.])(9\d(?:\.\d{1,5})?)\s*%/g)].map((m) => Number(m[1])))]; if (all.length < 2 || all.length > 5 || !/\b(?:allow|permit|mean|difference|how (?:much|many|long))\w*/i.test(text) || !/\b(?:down\s?time|outage|minutes?|unavailab\w+)\b/i.test(text)) return null;
  const s = taker(text.replace(/(?<![\d.])9\d(?:\.\d{1,5})?\s*%/g, ' ')), d = s.take(/(\d{1,3})[\s-]*days?\b/i); if (!clear(s.rest())) return null;
  const year = !d && /\b(?:per|a|each) year\b|\b(?:yearly|annual)/i.test(text), days = d ? Number(d[1]) : year ? 365 : 30; if (!days || days > 366) return null;
  const least = (t: number) => days * 1440 * (100 - t) / 100, say = (m: number) => `${neat(m, 2)} minutes${m >= 90 ? ` (${neat(m / 60, 2)} hours)` : m < 10 ? ` (${neat(m * 60, 1)} seconds)` : ''}`, sorted = [...all].sort((a, b) => a - b), gap = least(sorted[0]!) - least(sorted.at(-1)!);
  return { status: 'allowance', compliant: null, sla_target_pct: null, uptime_pct: null, allowed: all.map((t) => ({ target_pct: t, minutes: Number(least(t).toFixed(4)) })), source: 'arithmetic on the numbers in the question', as_of: now_(), answer: `${all.map((t) => `${t}% allows ${say(least(t))} of downtime`).join('; ')}, each over ${days} days (${neat(days * 1440)} minutes). The difference is ${say(gap)}.${d || year ? '' : ' We took a month of 30 days.'}` };
}

/** "The hotel holds the room until 18:00. We land at 17:20 and the ride takes 50 minutes." */
export function inTime(text: string): Answer | null {
  const T = String.raw`(\d{1,2}):(\d\d)(?:\s?([ap])\.?m\.?)?`, min = (m: RegExpExecArray, i: number) => { const h = Number(m[i]), ap = m[i + 2]?.toLowerCase(); return h > 23 || Number(m[i + 1]) > 59 || (ap && (h < 1 || h > 12)) ? null : ((ap ? (h % 12) + (ap === 'p' ? 12 : 0) : h) * 60) + Number(m[i + 1]); };
  if ((text.match(/\b\d{1,2}:\d\d\b/g) ?? []).length !== 2) return null;
  const s = taker(text), end = s.take(new RegExp(String.raw`\b(?:holds?|held|holding|kept|keeps?|keep|reserved?|guaranteed?|valid|hold)\b[^.?!\d]{0,50}\b(?:until|till|by|up to)\s+${T}`, 'i')), here = s.take(new RegExp(String.raw`\b(?:lands?|arriv\w+|gets? in|touch\w* down|reach\w*|due in)\b[^.?!\d]{0,40}\bat\s+${T}`, 'i')); if (!end || !here) return null;
  const a = min(end, 1), b = min(here, 1); if (a === null || b === null) return null;
  let ride = 0, n = 0; const R = /(?<![\d.:])(\d{1,3}(?:\.\d+)?)[\s-]*(minutes?|mins?|hours?|hrs?)\b/i; for (let m = s.take(R); m && n < 6; m = s.take(R), n++) ride += Number(m[1]) * (/^h/i.test(m[2]!) ? 60 : 1);
  // Two zones or two days are no plain sum of minutes.
  const D = /\b\d{4}-\d\d-\d\d\b|\b\d{1,2}(?:st|nd|rd|th)?\s+(?:of\s+)?(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*|\b(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+\d{1,2}\b|\b(?:mon|tues|wednes|thurs|fri|satur|sun)day\b/gi;
  if (!n || a < 6 * 60 && b > a || (text.match(D) ?? []).length > 1 || /\bmidnight\b|\b(?:next|following) (?:day|morning)\b|\btomorrow\b/i.test(text) || new Set(text.match(/\b(?:UTC|GMT|CET|CEST|EST|EDT|PST|PDT|CST|CDT|JST|BST|IST)\b/g) ?? []).size > 1) return null;
  const rest = s.rest().replace(/\b\d{1,2}\s+(?:January|February|March|April|May|June|July|August|September|October|November|December)(?:\s+\d{4})?|\b\d{4}-\d\d-\d\d\b/gi, ' '); if (!clear(rest) || /\bdelay|\blate by\b/i.test(rest)) return null;
  const at = b + ride, hm = (m: number) => `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(Math.round(m % 60)).padStart(2, '0')}${m >= 1440 ? ' on the next day' : ''}`, late = at - a, size = `${neat(Math.abs(late), 0)} minute${Math.abs(late) === 1 ? '' : 's'}`;
  return { status: late > 0 ? 'expired' : 'held', route: null, locked: late <= 0, price: null, currency: null, expires_at: null, minutes_late: late, source: 'the times in the question', as_of: now_(), answer: `${late > 0 ? `No, the hold is over when you arrive: you come at about ${hm(at)}, ${size} after the end at ${hm(a)}. Ask now, before the end, to hold it longer, or name a late arrival` : `Yes, but only just as planned: you come at about ${hm(at)}, ${late ? `${size} before` : 'exactly at'} the end at ${hm(a)}. ${late > -60 ? 'That is a small margin, so ask for a later end' : 'A delay longer than that ends the hold'}`}. ${hm(b)} and ${neat(ride, 0)} minutes on the way make ${hm(at)}. Both times are taken as local time of the same place. Only the one who holds it can confirm the end.` };
}

/** "A 1.5 kW heater for 6 hours a day in January at 0.32 euros per kWh." */
export function appliance(text: string): Answer | null {
  const s = taker(text), p = s.take(new RegExp(String.raw`([$€£])?\s?(\d+(?:\.\d+)?)\s*(${CUR}|cents?\b|ct\b)?\s*(?:per|a|\/)\s*kWh`, 'i')), kw = s.take(/(?<![\d.])(\d+(?:\.\d+)?)[\s-]*(kW|W|watts?|kilowatts?)\b(?!h)/i), h = s.take(/(\d{1,2}(?:\.\d+)?)\s*(?:hours?|hrs?|h)\b\s*(?:a|per|each|every|\/)\s*day|\b(?:all day|24\/7|around the clock|all (?:year|month|week)|(?:the )?whole (?:year|month|week)|non-?stop|constantly|continuously|day and night)\b/i); if (!p || !kw || !h) return null;
  // "All year ... per month and per year": the two spans that somebody names.
  if (!h[1] && /\bper month\b/i.test(text) && /\bper year\b/i.test(text)) { const cents = /^c(?:ent|t)/i.test(p[3] ?? ''), pay = Number(p[2]) / (cents ? 100 : 1), kws = Number(kw[1]) / (/^k/i.test(kw[2]!) ? 1 : 1000), all = kws * 24 * 365, money = cents ? 'in the main unit of the money' : p[1] ?? p[3] ?? ''; return { status: 'calculated', price: Math.round(all * pay * 100) / 100, price_per_month: Math.round(all * pay / 12 * 100) / 100, energy_kwh: Number(all.toFixed(3)), source: 'arithmetic on the numbers in the question', as_of: now_(), answer: `It costs about ${cash(all * pay)} ${money} per year and ${cash(all * pay / 12)} per month: ${neat(kws)} kW for 24 hours on 365 days is ${neat(all)} kWh, and each kWh costs ${pay}. A month is one twelfth of the year here. This is the energy alone, without a standing charge.` }; }
  if (!h[1] && /\ball year|whole year/i.test(h[0])) return appliance(text.replace(h[0], '24/7 for 365 days'));
  const M = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'], d = s.take(/\b(\d{1,3})\s*days?\b/i), mo = d ? null : s.take(new RegExp(String.raw`\b(${M.join('|')})\b(?:\s+(\d{4}))?`, 'i')), k = mo ? M.findIndex((x) => x.toLowerCase() === mo[1]!.toLowerCase()) : -1, span = d ? Number(d[1]) : mo ? new Date(Date.UTC(mo[2] ? Number(mo[2]) : 2027, k + 1, 0)).getUTCDate() : /\b(?:a|per|each|one) year\b/i.test(s.rest()) ? 365 : /\b(?:a|per|each|one) month\b/i.test(s.rest()) ? 30 : /\b(?:a|per|each|one) week\b/i.test(s.rest()) ? 7 : 1; if (!clear(s.rest())) return null;
  const cent = /^c(?:ent|t)/i.test(p[3] ?? ''), price = Number(p[2]) / (cent ? 100 : 1), power = Number(kw[1]) / (/^k/i.test(kw[2]!) ? 1 : 1000), hours = h[1] ? Number(h[1]) : 24, kwh = power * hours * span, unit = cent ? 'in the main unit of the money' : p[1] ?? p[3] ?? '';
  return { status: 'calculated', price: Math.round(kwh * price * 100) / 100, energy_kwh: Number(kwh.toFixed(3)), source: 'arithmetic on the numbers in the question', as_of: now_(), answer: `It costs about ${cash(kwh * price)} ${unit}`.trim() + `: ${neat(power)} kW for ${neat(hours)} hours a day over ${span} day${span === 1 ? '' : 's'} is ${neat(kwh)} kWh, and each kWh costs ${price}. This is the energy alone, without a standing charge, and it takes the full power at all these hours; a heater with a thermostat uses less.` };
}

/** "48,000 yen or 330 US dollars. Which is cheaper?" Two prices for one thing. */
export const twoPrices = (text: string): boolean => /\b(?:cheaper|better deal|costs? less|less expensive|dearer|more expensive)\b/i.test(text) && /\bor\b/i.test(text);

/** Two invoices for the same goods must never both be paid. */
export function billedTwice(text: string): string | null {
  if (!/\b(?:second|another|further|additional)\s+invoice\b|\b(?:invoiced|billed|charged)\s+(?:us\s+)?(?:twice|again|two times)\b/i.test(text) || !/\b(?:same|identical)\s+(?:\d[\d,]*\s+)?(?!vendors?\b|suppliers?\b|compan|seller|firm|day|date|month|week|amount|address|bank|format)[a-z]|\b(?:invoiced|billed|charged)\s+(?:us\s+)?(?:twice|again|two times)\b/i.test(text) || /\b(?:unrelated|different|another order|other (?:goods|work|items)|not (?:for )?the same)\b/i.test(text)) return null;
  const ids = [...new Set((text.match(/\bINV[-# ]?\w*\d[\w-]*/gi) ?? []).map((x) => x.toUpperCase()))]; return `${ids.length === 2 ? `the two invoices ${ids[0]} and ${ids[1]}` : 'two invoices'} ask for the same goods: pay one of them and not both, until the vendor shows a second delivery`;
}

/** "I own 10 shares of Apple bought at 150 dollars." */
export function position(text: string, price: number): { data: object; say: string } | null {
  const n = /(?<![\d.,$])(\d{1,3}(?:,\d{3})+|\d+(?:\.\d+)?)\s+(?:[A-Z][\w.&]*\s+){0,2}(?:shares?|stocks?)\b/.exec(text), b = /\b(?:bought|paid|purchased|cost|entry)\b[^\d?!;]{0,40}?\$?\s?(\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?)(?!\s*(?:shares?|stocks?|%|years?|months?|days?))\s*(?:\$|USD\b|(?:US )?dollars?\b)?(\s*(?:in total|altogether|for all|total))?/i
    .exec((n ? text.replace(n[0], ' ') : text).replace(/\b(?:in|on|since|from)\s+(?:(?:\d{1,2}(?:st|nd|rd|th)?\s+)?(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s*(?:\d{1,2}(?:st|nd|rd|th)?)?,?\s*)?(?:(?:19|20)\d\d(?:-\d\d-\d\d)?)?(?![\d.,]*\d)/gi, ' ')); if (!n || !b || /\b(?:euros?|pounds?|EUR|GBP|yen)\b/i.test(text) || (text.match(/\bshares?\b/gi) ?? []).length > 2) return null;
  const q = val(n[1]!), paid = val(b[1]!) * (b[2] ? 1 : q), worth = q * price; if (!(q > 0 && paid > 0)) return null; const gain = worth - paid, pct = gain / paid * 100;
  return { data: { shares: q, value_usd: Math.round(worth * 100) / 100, cost_usd: Math.round(paid * 100) / 100, gain_usd: Math.round(gain * 100) / 100, gain_percent: Number(pct.toFixed(2)) }, say: `${neat(q)} share${q === 1 ? ' is' : 's are'} worth ${cash(worth)} USD now. You paid ${cash(paid)} USD, so the ${gain < 0 ? 'loss' : 'gain'} is ${cash(Math.abs(gain))} USD, or ${gain < 0 ? '-' : '+'}${Math.abs(pct).toFixed(1)}%, before fees, taxes and dividends.` };
}

/** "A hold for 24 hours at 10:00 UTC on 31 December, and it ends at 10:00 UTC on 2 January": the length and the end that the text gives do not fit. */
export function clash(text: string): Answer | null {
  const M = 'jan feb mar apr may jun jul aug sep oct nov dec'.split(' '), T = String.raw`(\d{1,2}):(\d\d)(?:\s*(?:UTC|GMT))?\s*(?:,|on)?\s*(\d{1,2})\s+(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?(?:\s+(20\d\d))?`;
  const at = [...text.matchAll(new RegExp(T, 'gi'))].map((m) => ({ i: m.index, y: m[5], t: Date.UTC(m[5] ? Number(m[5]) : 2027, M.indexOf(m[4]!.toLowerCase().slice(0, 3)), Number(m[3]), Number(m[1]), Number(m[2])) })), len = [...text.matchAll(/\b(\d{1,3})[\s-]*(hours?|days?)\b/gi)]; if (at.length !== 2 || len.length !== 1 || at.some((x) => !x.y) || !/\b(?:hold|held|guarantee\w*|lock\w*|reserv\w*|kept)\b/i.test(text)) return null;
  const end = /\b(?:ends?|until|expires?|till|runs? (?:out|to)|valid to)\b[^.?!;]{0,30}$/i, a = at.find((x) => !end.test(text.slice(0, x.i))), b = at.find((x) => end.test(text.slice(0, x.i))); if (!a || !b || b.t <= a.t) return null;
  const hours = Number(len[0]![1]) * (/^d/i.test(len[0]![2]!) ? 24 : 1), due = a.t + hours * 3600_000; if (due === b.t) return null;
  const say = (t: number) => `${new Date(t).toISOString().slice(0, 16).replace('T', ' ')} UTC`, gap = Math.abs(b.t - due) / 3600_000, now = Date.now(), first = Math.min(due, b.t);
  return { status: 'numbers_do_not_fit', route: null, locked: a.t > now ? false : first > now ? true : b.t > now || due > now ? null : false, price: null, currency: null, expires_at: new Date(first).toISOString(), stated_end: new Date(b.t).toISOString(), end_by_length: new Date(due).toISOString(), source: 'the times in the question', as_of: now_(), answer: `${a.t > now ? `The hold has not begun: it starts at ${say(a.t)}. ` : ''}The two statements do not fit. ${len[0]![0]} from ${say(a.t)} end at ${say(due)}, but the text gives ${say(b.t)} as the end, ${neat(gap)} hours ${b.t > due ? 'later' : 'earlier'}. Count only on the earlier one, ${say(first)}${first < now ? ', which is already over' : ''}, until the seller confirms the end in writing. Times without a zone are taken as UTC. We did not see the booking.` };
}

/** How many different moneys a text names. */
const currencies = (t: string): number => [/\$|\bUSD\b|\b(?:US )?dollars?\b/i, /€|\bEUR\b|\beuros?\b/i, /£|\bGBP\b|\bpounds?\b/i, /\bCHF\b|\bfrancs?\b/i, /\bCAD\b/, /\bAUD\b/, /¥|\bJPY\b|\byen\b/i].filter((r) => r.test(t)).length;

/** "Ticket 420 dollars, change fee 75 plus the fare difference. The new flight costs 510." */
export function changeCost(text: string): Answer | null {
  if (!/\b(?:fare )?difference\b/i.test(text) || !/\bchang\w*\b/i.test(text) || /\bcancel/i.test(text) || currencies(text) > 1) return null;
  const s = taker(text), N = String.raw`${CUR}?\s?(${AMOUNT})\s?${CUR}?`, fee = s.take(new RegExp(String.raw`\bchange (?:fee|charge|penalty)\b[^\d.?!;]{0,12}${N}|${N}\s+(?:change )?(?:fee|charge|penalty)\b`, 'i')), next = s.take(new RegExp(String.raw`\bnew (?:flight|fare|ticket|price|one)\b[^\d.?!;]{0,20}${N}`, 'i')), old = s.take(new RegExp(String.raw`\b(?:ticket|fare|paid|bought|cost|flight)\b[^\d.?!;]{0,20}${N}`, 'i')); if (!fee || !next || !old || !clear(s.rest())) return null;
  const f = val(fee[1] ?? fee[2]!), n = val(next[1]!), o = val(old[1]!), gap = n - o, u = /\b(USD|EUR|GBP|CHF|CAD|AUD|dollars?|euros?|pounds?)\b|[$€£]/i.exec(text)?.[0] ?? '', due = f + Math.max(0, gap);
  return { status: 'worked_out', fare: 'the fare in the question', refundable: null, change_allowed: true, change_fee: f, fare_difference: gap, amount_to_pay: due, source: 'the terms in the question', as_of: now_(), answer: `You pay ${cash(due)} ${u}`.trim() + `: the change fee of ${cash(f)} and ${gap > 0 ? `the fare difference of ${cash(gap)} (${cash(n)} less ${cash(o)})` : `no fare difference, because the new flight at ${cash(n)} is not dearer than the old one at ${cash(o)}${gap < 0 ? `. Ask if the ${cash(-gap)} that is left over comes back or is lost: the terms here do not say it` : ''}`}. The new trip then costs ${cash(o + due)} in all. We took the terms from your text and did not check them.` };
}

/** "The rule is debt under 36% and a score of 620 or more. Pass?" */
export function byRule(text: string, ratio: number | null, score: number | null): string | null {
  const d = /\b(?:debt(?:[- ]to[- ]income)?|DTI|ratio)\b[^.?!\d]{0,30}\b(under|below|less than|at most|up to|max(?:imum)?(?: of)?|no more than|not over|within)\s+(\d{1,2}(?:\.\d+)?)\s*%/i.exec(text), p = /\bscore\b[^.?!\d]{0,25}?(at least|over|above|min(?:imum)?(?: of)?|from)?\s*(\d{3})\s*(or (?:more|higher|above|better)|and (?:over|above|up)|minimum|\+)?/gi, l = [...text.matchAll(p)].filter((m) => m[1] || m[3]); if (!d && !l.length || d && ratio === null || l.length && score === null || !/\b(?:rule|need|require\w*|limit|criteri\w+|polic\w+|threshold|must)\b/i.test(text)) return null;
  const tests = [...(d ? [{ ok: /^(?:under|below|less than)$/i.test(d[1]!) ? ratio! < Number(d[2]) : ratio! <= Number(d[2]), say: `debt to income is ${neat(ratio!, 1)}% and the rule says ${d[1]!.toLowerCase()} ${d[2]}%` }] : []), ...(l[0] ? [{ ok: /^(?:over|above)$/i.test(l[0][1] ?? '') ? score! > Number(l[0][2]) : score! >= Number(l[0][2]), say: `the score is ${score} and the rule asks for ${/^(?:over|above)$/i.test(l[0][1] ?? '') ? 'more than ' : ''}${l[0][2]}${/^(?:over|above)$/i.test(l[0][1] ?? '') ? '' : ' or more'}` }] : [])];
  const any = tests.length > 1 && /\b(?:either|one of)\b|%\s*,?\s*or\b|\bor\s+(?:an?\s+|the\s+)?(?:(?:credit|FICO)\s+)?(?:score|DTI|debt)\b/i.test(text);
  return `${(any ? tests.some((t) => t.ok) : tests.every((t) => t.ok)) ? 'Pass by your rule' : 'No, it does not pass your rule'}: ${tests.map((t) => `${t.say} (${t.ok ? 'met' : 'not met'})`).join('; ')}${any ? '; one of the two is enough' : ''}. `;
}
