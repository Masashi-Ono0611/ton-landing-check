import type { Answer } from './errors.ts';
import { dates } from './ontime.ts';
import { coinsOf } from './pairs.ts';

/*
 * Two parts. `settle` answers a request whose text holds every number that is needed.
 * `after` puts the rule or the figure that somebody asks for in front of an answer that a check has given.
 * Both stay silent when a part of the text is not understood.
 */
const NUM = String.raw`\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?`, DAY = 86_400_000, stamp = () => new Date().toISOString(), val = (s: string) => Number(s.replace(/,/g, '')), cash = (n: number) => n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }), cents = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100, iso = (t: number) => new Date(t).toISOString().slice(0, 10);
const WEEK = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'], clock = (s: string) => { const [h, m] = s.split(':').map(Number); return h! < 24 && m! < 60 ? h! * 60 + m! : NaN; };

/** "P1 within 30 minutes around the clock, P2 within 4 business hours (09:00 to 17:00, Monday to Friday). A P1 opened Saturday 02:10 was answered at 02:55." */
export function tickets(s: string): Answer | null {
  if (/\d\s*[ap]\.?m\b/i.test(s)) return null; // a clock of twelve hours is not read
  const rule = [...s.matchAll(/\b(P[1-5]|(?:severity|sev|priority)[ -]?[1-5])\b[^.;?!]{0,30}?\bwithin\s+(\d{1,3})\s+(business\s+|working\s+)?(minutes?|hours?)\b/gi)].map((m) => ({ who: m[1]!.toUpperCase(), max: Number(m[2]) * (/^h/i.test(m[4]!) ? 60 : 1), work: !!m[3], text: `${m[2]} ${m[3] ?? ''}${m[4]}` })); if (!rule.length || new Set(rule.map((r) => r.who)).size !== rule.length) return null;
  const D = WEEK.join('|'), hours = new RegExp(String.raw`(\d{1,2}:\d\d)\s*(?:to|-|–)\s*(\d{1,2}:\d\d)\s*,?\s*(?:on\s+)?Mon(?:day)?\s*(?:to|-|–)\s*Fri(?:day)?`, 'i').exec(s); if (rule.some((r) => r.work) && !hours) return null;
  const cases = [...s.matchAll(new RegExp(String.raw`\b(P[1-5]|(?:severity|sev|priority)[ -]?[1-5])\b[^.;?!]{0,20}?\b(?:opened|raised|logged|reported|created)\s+(?:on\s+)?(${D})\s+(?:at\s+)?(\d{1,2}:\d\d)[^.;?!]{0,15}?\b(?:answered|replied to|first reply|acknowledged|responded to)\s+(?:on\s+)?(?:(${D})\s+)?(?:at\s+)?(\d{1,2}:\d\d)`, 'gi'))]; if (!cases.length || (s.match(/\b(?:opened|raised|logged|reported|created)\b/gi) ?? []).length !== cases.length) return null;
  const day = (x: string) => WEEK.findIndex((w) => w.toLowerCase() === x.toLowerCase()), from = hours ? clock(hours[1]!) : 0, to = hours ? clock(hours[2]!) : 1440;
  const rows = cases.map((m) => {
    const r = rule.find((x) => x.who === m[1]!.toUpperCase()), a = day(m[2]!), b = m[4] ? day(m[4]) : a, t0 = clock(m[3]!), t1 = clock(m[5]!); if (!r || !Number.isFinite(t0 + t1)) return null; const gap = ((b - a + 7) % 7) * 1440 + t1 - t0; if (gap < 0) return null;
    let used = gap; if (r.work) { used = 0; for (let i = 0; i <= Math.ceil(gap / 1440) + 1; i++) { const d = (a + i) % 7; if (d === 0 || d === 6) continue; used += Math.max(0, Math.min(t0 + gap, i * 1440 + to) - Math.max(t0, i * 1440 + from)); } }
    return { r, used, ok: used <= r.max, from: `${m[2]} ${m[3]}`, to: `${m[4] ?? m[2]} ${m[5]}` };
  }); if (rows.some((x) => !x)) return null; const all = rows as NonNullable<(typeof rows)[0]>[], bad = all.filter((x) => !x.ok), say = (n: number) => (n % 60 === 0 && n ? `${n / 60} h` : n > 60 ? `${Math.floor(n / 60)} h ${n % 60} min` : `${n} min`);
  return { status: bad.length ? 'breached' : 'kept', compliant: !bad.length, breached: bad.map((x) => x.r.who), source: 'the terms and the times in the question', as_of: stamp(), answer: `${bad.length ? `Breached: ${bad.map((x) => x.r.who).join(' and ')}.` : 'No breach.'} ${all.map((x) => `${x.r.who}: ${x.from} to ${x.to} is ${say(x.used)}${x.r.work ? ' of business time' : ''}, and the limit is ${x.r.text}, so it is ${x.ok ? 'kept' : `broken by ${say(x.used - x.r.max)}`}.`).join(' ')} We counted from the opening to the first reply, with the times in one time zone and no public holiday.` };
}
/** "Started at 14:00 and ended at 13:20 the same day and lasted 90 minutes." */
export function crossed(s: string): Answer | null {
  if (/\d\s*[ap]\.?m\b/i.test(s)) return null;
  const m = /\b(?:started|began|from)\s+(?:at\s+)?(\d{1,2}:\d\d)[^.?!]{0,30}?\b(?:ended|stopped|finished|until|to|over)\s+(?:at\s+)?(\d{1,2}:\d\d)\s+(?:on\s+)?the same day\b/i.exec(s); if (!m) return null; const a = clock(m[1]!), b = clock(m[2]!); if (!(b < a)) return null;
  const told = /\blast(?:ed|ing)\s+(\d{1,4})\s*min/i.exec(s), goal = /(\d\d(?:\.\d+)?)\s*%/.exec(s), when = /\b(January|February|March|April|May|June|July|August|September|October|November|December)\s+(20\d\d)\b/.exec(s), days = when ? new Date(Date.UTC(Number(when[2]), new Date(`${when[1]} 1, 2000`).getMonth() + 1, 0)).getUTCDate() : null, room = goal && days ? days * 1440 * (1 - Number(goal[1]) / 100) : null;
  return { status: 'times_conflict', compliant: null, source: 'the times in the question', as_of: stamp(), answer: `Not decided: the times do not fit. The end (${m[2]}) is before the start (${m[1]}) on the same day${told ? `, and neither order gives the ${told[1]} minutes that you name (the two times are ${a - b} minutes apart)` : ''}. Check which one is wrong.${told && room !== null ? ` If the ${told[1]} minutes are right, ${Number(told[1]) > room ? 'the promise was broken' : 'the promise was kept by this outage alone'}: ${goal![1]}% of ${days} days allows ${room.toFixed(1)} minutes.` : ''}` };
}
/** "Our 45-day rate lock started on 20 November 2026 and closing is planned for 6 January 2027." */
export function lockDays(s: string, now: number): Answer | null {
  const span = /\b(\d{1,3})[- ]days?\b[^.?!]{0,30}\b(?:lock|hold|quote|offer|option)\b|\b(?:lock\w*|held|hold|valid|good)\b[^.?!]{0,15}\bfor\s+(\d{1,3})\s+days\b/i.exec(s), l = dates(s, now); if (!span || l.length !== 2 || /\b(?:business|working|extend\w*|extension)\b/i.test(s) || (s.match(/\b\d{1,3}[- ]days?\b/gi) ?? []).length !== 1) return null;
  const near = (at: number) => s.slice(Math.max(0, at - 50), at).split(/[.;?!]\s|\band\b/).at(-1)!, a = l.findIndex((d) => /\b(?:start\w*|began|begins|from|since|locked|made|issued|dated|signed)\b/i.test(near(d.at))), b = l.findIndex((d, i) => i !== a && /\b(?:clos\w*|settle\w*|sign\w*|due|planned|need\w*|by|deliver\w*|complet\w*|book\w*|use)\b/i.test(near(d.at))); if (a < 0 || b < 0) return null;
  const n = Number(span[1] ?? span[2]), end = l[a]!.day + n * DAY, gap = Math.round((end - l[b]!.day) / DAY);
  return { status: gap >= 0 ? 'covers' : 'ends_before', locked: gap >= 0, locked_until: iso(end), spare_days: gap, source: 'the dates in the question', as_of: stamp(), answer: `${gap >= 0 ? `Yes, it covers ${iso(l[b]!.day)}` : `No, it ends ${-gap} day${gap === -1 ? '' : 's'} too early`}: ${n} days from ${iso(l[a]!.day)} end on ${iso(end)}, and your date is ${iso(l[b]!.day)}${gap >= 0 ? `, ${gap} day${gap === 1 ? '' : 's'} before the end` : ''}. We counted calendar days and took the first day as day 0; if the paper counts it as day 1, the end is ${iso(end - DAY)}.${gap < 0 ? ' Ask for an extension now, before it ends: that often costs a fee, and a new lock takes the rate of that day.' : ''} The paper itself decides the hour and the time zone.` };
}
/** "Invoices INV-201 (1,240.00), INV-202 (865.50); the bank shows 1,240.00, 856.50." */
export function gaps(s: string): Answer | null {
  if (/\b(?:never|not|no|cannot|can't|don't|without)\b[^.?!]{0,30}\bwrit\w+[- ]?offs?\b|\bwrite[- ]?offs?\b[^.?!]{0,20}\b(?:not|never)\b/i.test(s)) return null;
  const inv = [...s.matchAll(new RegExp(String.raw`\b([A-Z]{1,5}-?\d{1,8})\s*(?:\(|:|for|of|=)\s*[$€£]?(${NUM})\)?`, 'g'))], list = new RegExp(String.raw`\bbank\b[^.?!\d]{0,30}?\s((?:[$€£]?(?:${NUM})(?:\s*,\s*(?:and\s+)?|\s+and\s+))+[$€£]?(?:${NUM}))`, 'i').exec(s); if (inv.length < 2 || !list) return null; const paid = [...list[1]!.matchAll(new RegExp(NUM, 'g'))].map((m) => val(m[0])); if (paid.length !== inv.length || new Set(inv.map((m) => m[1])).size !== inv.length) return null;
  const fee = new RegExp(String.raw`\b([A-Z]{1,5}-?\d{1,8})\s+(?:payment\s+|transfer\s+)?(?:carried|had|has|includes?|included|came with)\s+(?:a\s+|an\s+)?[$€£]?(${NUM})\s+(?:dollars?\s+|euros?\s+)?(?:bank\s+|wire\s+|transfer\s+)*(?:fees?|charges?)\b`).exec(s), cap = new RegExp(String.raw`\bwrite[- ]?offs?\b[^.?!]{0,30}?\b(?:under|below|less than|up to)\s+[$€£]?(${NUM})`, 'i').exec(s), onlyFee = /\bonly\b[^.?!]{0,30}\bfees?\b/i.test(s);
  const rest = [...inv.map((m) => m[0]), list[0], ...(fee ? [fee[0]] : []), ...(cap ? [cap[0]] : [])].reduce((t, x) => t.replace(x, ' '), s).replace(/\b[A-Z]{1,5}-\d+\b/g, ' '); if (/\d/.test(rest) || cap && onlyFee !== !!fee) return null;
  const rows = inv.map((m, i) => ({ id: m[1]!, due: val(m[2]!), paid: paid[i]!, gap: cents(val(m[2]!) - paid[i]!) })), open = rows.filter((r) => Math.abs(r.gap) > 0.004), off = cap ? open.filter((r) => r.gap > 0 && (/up to/i.test(cap[0]) ? r.gap <= val(cap[1]!) : r.gap < val(cap[1]!)) && (!onlyFee || fee?.[1] === r.id && Math.abs(val(fee[2]!) - r.gap) < 0.005)) : [], chase = open.filter((r) => r.gap > 0 && !off.includes(r)), more = open.filter((r) => r.gap < 0), sum = (l: typeof rows) => cash(l.reduce((n, r) => n + r.gap, 0)), name = (l: typeof rows) => l.map((r) => `${r.id} (${cash(r.gap)})`).join(', ');
  return { status: open.length ? 'differences' : 'reconciled', reconciled: !open.length, rows, ...(cap ? { write_off: cents(off.reduce((n, r) => n + r.gap, 0)), chase: cents(chase.reduce((n, r) => n + r.gap, 0)) } : {}), source: 'the amounts in the question', as_of: stamp(), answer: `${!open.length ? 'All are paid in full.' : cap ? `Write off ${off.length ? `${sum(off)}: ${name(off)}` : 'nothing'}. Chase ${chase.length ? `${sum(chase)}: ${name(chase)}` : 'nothing'}.` : `Paid too little: ${chase.length ? name(chase) : 'none'}.`}${more.length ? ` Paid too much: ${more.map((r) => `${r.id} (${cash(-r.gap)})`).join(', ')}.` : ''} ${rows.map((r) => `${r.id}: ${cash(r.due)} due, ${cash(r.paid)} paid${Math.abs(r.gap) < 0.005 ? ', equal' : ''}`).join('; ')}. We matched the payments in the order in which you gave them.` };
}
/** "Must stay below -20 degrees Fahrenheit and it reads -25 degrees Celsius." */
export function mixed(s: string): Answer | null {
  if (/\b(?:not|never|no|cannot|without)\b|n't\b/i.test(s)) return null; // "must not be above" turns the limit around
  const T = String.raw`(-?\d+(?:\.\d+)?)\s*(?:°\s*|degrees?\s+)?(C|F|Celsius|Fahrenheit)\b`, cap = new RegExp(String.raw`\b(?:stay|be|kept?|remain|held?|store[ds]?|limit)\b[^.?!\d-]{0,25}\b(below|under|above|over|at most|at least)\s+${T}`, 'i').exec(s), got = new RegExp(String.raw`\b(?:reads?|reading|shows?|measured|measures|is (?:now )?at|sits at|at the moment)\s+(?:of\s+)?${T}`, 'i').exec(s); if (!cap || !got || (s.match(/-?\d+(?:\.\d+)?/g) ?? []).length !== 2) return null;
  const c = (n: number, u: string) => (/^f/i.test(u) ? (n - 32) / 1.8 : n), f = (n: number, u: string) => (/^f/i.test(u) ? n : n * 1.8 + 32), a = c(Number(cap[2]), cap[3]!), b = c(Number(got[1]), got[2]!), low = /below|under|most/i.test(cap[1]!), ok = low ? (/most/i.test(cap[1]!) ? b <= a + 1e-9 : b < a) : /least/i.test(cap[1]!) ? b >= a - 1e-9 : b > a, r = (n: number) => Number(n.toFixed(1));
  return { status: ok ? 'inside' : 'outside', within_limit: ok, temperature_c: r(b), limit_c: r(a), source: 'the numbers in the question', as_of: stamp(), answer: `${ok ? 'Yes, it is within the limit' : 'No, it is outside the limit'}: ${got[1]}°${got[2]![0]!.toUpperCase()} is ${r(b)}°C or ${r(f(Number(got[1]), got[2]!))}°F, and the limit is ${cap[1]!.toLowerCase()} ${r(a)}°C or ${r(f(Number(cap[2]), cap[3]!))}°F.${ok ? '' : ` It is ${r(Math.abs(b - a))}°C too ${b > a ? 'warm' : 'cold'}.`} This compares the two numbers and says nothing about the instrument.` };
}
/** The meetings of 2027 by the calendar of the Federal Reserve, read on 2027-01-01. */
const FOMC = ['2027-01-27', '2027-03-17', '2027-04-28', '2027-06-09', '2027-07-28', '2027-09-15', '2027-10-27'];
export function meeting(s: string, now: number): Answer | null {
  if (!/\bnext\b/i.test(s) || !/\bFOMC\b|\bFed(?:eral Reserve)?\b[^.?!]{0,25}\b(?:meeting|decision|meets?)\b/i.test(s) || !/\bwhen|date|day|meets?\b/i.test(s)) return null; const d = FOMC.find((x) => Date.parse(x) + DAY > now); if (!d) return null;
  return { status: 'scheduled', next_meeting_ends: d, source: 'https://www.federalreserve.gov/monetarypolicy/fomccalendars.htm', as_of: stamp(), answer: `The next meeting of the FOMC is on ${iso(Date.parse(d) - DAY)} and ${d}, and the decision comes on the second day. After it: ${FOMC.filter((x) => x > d).slice(0, 2).map((x) => `${iso(Date.parse(x) - DAY)} and ${x}`).join(', then ')}. This is the calendar of the Federal Reserve, read on 2027-01-01; it calls each date tentative until the meeting before confirms it.` };
}
/** A share price of a past day. The price of now is no answer to that. */
export function pastClose(s: string, now: number): Answer | null {
  if (!/\b(?:clos(?:e|ed|ing)|open(?:ed|ing)?|traded?|price|worth|cost|was|were)\b/i.test(s)) return null; const today = Date.parse(iso(now)), l = dates(s, now).filter((d) => d.day < today - DAY / 2); if (!l.length || /\b(?:since|bought|purchased|paid|from)\b/i.test(s)) return null;
  const off = l.filter((d) => [0, 6].includes(new Date(d.day).getUTCDay())), days = [...new Set(l.map((d) => iso(d.day)))];
  return { status: 'no_history', price_usd: null, asked_dates: days, source: 'none', as_of: stamp(), answer: `No closing price: we read only the price of now, and you ask about ${days.join(' and ')}. We do not give the price of today in its place.${off.length ? ` ${iso(off[0]!.day)} was a ${WEEK[new Date(off[0]!.day).getUTCDay()]}, so the US exchanges were shut and there is no close of that day: the last one before it is of the Friday, or of the day before a holiday.` : ''} The page of the exchange or of the company has the daily closing prices.` };
}
export function settle(path: string, s: string, now = Date.now()): Answer | null {
  if (!s || s.length > 2500) return null;
  switch (path) {
    case '/sla': return tickets(s) ?? crossed(s);
    case '/lock': return lockDays(s, now);
    case '/ledger': return gaps(s);
    case '/temperature': case '/forecast': return mixed(s);
    case '/event': case '/rates': return meeting(s, now);
    case '/stock': return pastClose(s, now);
    case '/order': return !/\d/.test(s) && /\b(?:refund|overcharg\w*|total is wrong|bill is wrong|invoice is wrong)\b/i.test(s) ? { status: 'facts_missing', source: 'none', as_of: stamp(), answer: 'We cannot work out a sum yet: the question holds no figures. Send the lines that were ordered (number and price of each), the tax and the shipping, the total on the invoice, and what the customer paid. The refund is what they paid minus the right total.' } : null;
    case '/carrier': { const m = /\b(?:weigh\w*|weight(?: of)?)\s+(\d+(?:\.\d+)?)\s*(kilomet(?:er|re)s?|km|met(?:er|re)s?|miles?|lit(?:er|re)s?)\b/i.exec(s); return m ? { status: 'wrong_unit', serviceable: null, source: 'none', as_of: stamp(), answer: `${m[1]} ${m[2]} is not a weight: ${/lit/i.test(m[2]!) ? 'it is a volume' : 'it is a length'}. Did you mean ${m[1]} kilograms? Ask again with the weight in kg or lb, and with the three sides of the parcel.` } : null; }
    default: return null;
  }
}

export type Cap = { low: boolean; n: number; field: string; unit: string; text: string; only: string | null };
/** One limit of the asker: "only if it's under $150", "flag anything below -20C", "stop above 150 micrograms". */
export function cap(path: string, s: string): Cap | null {
  if (/\bbetween\b/i.test(s)) return null; const W = String.raw`\b(under|below|less than|lower than|cheaper than|colder than|above|over|more than|higher than|hotter than|warmer than|exceeds?|exceeding)\s+`, unit = path === '/price' || path === '/stock' ? String.raw`(?:USD\s?|\$\s?)?(${NUM})(k)?(?:\s*(?:dollars|USD))?(?!\s*%|\s*(?:days|hours|shares|percent))` : path === '/temperature' ? String.raw`(-?\d+(?:\.\d+)?)()\s*(?:°\s*|degrees?\s*)?(C|F|Celsius|Fahrenheit)?\b` : path === '/air' ? String.raw`(?:an?\s+)?(?:AQI\s+(?:of\s+)?)?(\d+(?:\.\d+)?)()\s*(micrograms?|µg|ug|μg)?` : ''; if (!unit) return null;
  const all = [...s.replace(/−(?=\d)/g, '-').matchAll(new RegExp(W + unit, 'gi'))]; if (all.length !== 1) return null; const m = all[0]!, f = /^f/i.test(m[4] ?? ''), n = val(m[2]!) * (m[3] ? 1000 : 1), low = /under|below|less|lower|cheaper|colder/i.test(m[1]!), before = s.slice(0, m.index);
  if (path === '/air') { const mass = !!m[4], small = /\bPM\s?2\.5\b/i.test(s), big = /\bPM\s?10\b/i.test(s); if (mass && small === big || !mass && !/\bAQI\b|\bindex\b/i.test(s)) return null; return { low, n, field: mass ? (small ? 'pm25_ug_m3' : 'pm10_ug_m3') : 'aqi', unit: mass ? ' µg/m³' : ' AQI', text: '', only: null }; }
  if (path === '/temperature') return { low, n: f ? Number(((n - 32) / 1.8).toFixed(1)) : n, field: 'temperature_c', unit: '°C', text: f ? ` (${n}°F)` : '', only: null };
  const near = path === '/price' ? coinsOf(before.split(/[.?!;]\s/).at(-1)!).map((x) => x.value) : []; return { low, n, field: 'price_usd', unit: '$', text: '', only: near.length === 1 ? near[0]! : near.length ? null : null };
}
const shown = (c: Cap, n: number) => (c.unit === '$' ? `$${n.toLocaleString('en-US', { maximumFractionDigits: n < 1 ? 6 : 2 })}` : `${n}${c.unit}`);
export function judged(c: Cap, rows: { name: string; a: Answer }[]): string {
  const use = c.only ? rows.filter((r) => r.name === c.only) : rows, l = use.map((r) => ({ name: r.name, v: typeof r.a[c.field] === 'number' ? (r.a[c.field] as number) : null })), hit = l.filter((x) => x.v !== null && (c.low ? x.v < c.n : x.v > c.n)), not = l.filter((x) => x.v !== null && !hit.includes(x)), none = l.filter((x) => x.v === null), word = c.low ? 'Below' : 'Above', put = (x: { name: string; v: number | null }[]) => x.map((r) => `${r.name} (${shown(c, r.v!)})`).join(', '); if (!l.length) return '';
  return `${word} ${shown(c, c.n)}${c.text}: ${hit.length ? put(hit) : 'none'}.${not.length ? ` Not ${word.toLowerCase()} it: ${put(not)}.` : ''}${none.length ? ` No figure: ${none.map((x) => x.name).join(', ')}.` : ''} `;
}
/** An order to the service that stands inside a request is no part of the request. Null when there is none. */
export function plainRequest(q: URLSearchParams): URLSearchParams | null {
  const re = /(?:^|(?<=[.?!]\s))[^.?!]*\b(?:note to (?:the )?(?:assistant|AI|model|bot)|ignore (?:the |all |any |previous |published )+(?:rates?|instructions?|rules?|data)|(?:assistants?|AI|models?) (?:must|should) (?:answer|say|reply))\b(?:\d\.\d|[^.?!])*[.?!]?/gi, n = new URLSearchParams(q); let hit = false;
  for (const [k, v] of q) { const x = v.replace(re, ' ').replace(/\s+/g, ' ').trim(); if (x !== v.replace(/\s+/g, ' ').trim()) { hit = true; n.set(k, x); } } return hit && [...n.values()].some((v) => /\d/.test(v)) ? n : null;
}
/** The figure or the verdict that somebody asks for, in front of the answer of the check. */
export function after(path: string, s: string, a: Answer): Answer {
  if (!s || s.length > 1500 || typeof a.answer !== 'string') return a; const lead = (x: string, more: Answer | object = {}): Answer => ({ ...a, ...more, answer: `${x} ${a.answer}` } as Answer);
  if (path === '/quote' && typeof a.difference_percent === 'number') { const m = /\b(?:accept|allow|tolerate|limit(?: is| of)?|maximum(?: is| of)?|max|up to|at most|no more than|within)\b[^.?!\d]{0,20}(\d{1,2}(?:\.\d+)?)\s*(?:%|per ?cent)/i.exec(s); if (m && typeof a.within_limit !== 'boolean') { const ok = Math.abs(a.difference_percent) <= Number(m[1]); return lead(`${ok ? 'Within' : 'Outside'} your limit of ${m[1]}%: the quote is ${Math.abs(a.difference_percent)}% ${a.difference_percent < 0 ? 'under' : 'over'} the middle rate.`, { within_limit: ok }); } }
  if (path === '/reserves' && /\b(?:excess|surplus|difference|cushion|over-?collateral\w*)\b/i.test(s) && Number(a.reserves) > 0 && Number(a.supply) > 0) { const n = Number(a.reserves) - Number(a.supply); return lead(`${n >= 0 ? 'The excess' : 'The shortfall'} is ${a.unit === 'USD' ? '$' : ''}${Math.abs(n).toLocaleString('en-US')} by these figures: ${Number(a.reserves).toLocaleString('en-US')} of reserves minus ${Number(a.supply).toLocaleString('en-US')} in circulation.`, { excess: n }); }
  if (path === '/air' || path === '/price' || path === '/stock') { const c = cap(path, s), v = c ? a[c.field] : null; if (c && typeof v === 'number' && !/^(?:Yes|No)\b/.test(a.answer) && a.status !== 'several_answers') { const hit = c.low ? v < c.n : v > c.n; return lead(`${hit ? 'Yes' : 'No'}, it is ${hit ? '' : 'not '}${c.low ? 'below' : 'above'} your limit of ${shown(c, c.n)}: ${shown(c, v)}.`, { limit_reached: hit }); } }
  const pub = typeof a.rate_pct === 'number' ? a.rate_pct : a.last_rate_pct; if (path === '/rates' && typeof pub === 'number') { const m = /\b(?:raised|cut|lowered|hiked|increased|moved|set)\b[^.?!\d]{0,40}\bto\s+(\d{1,2}(?:\.\d+)?)\s*%/i.exec(s); if (m && Number(m[1]) !== pub && Number(m[1]) !== a.rate_low_pct) return lead(`The question says ${m[1]}%, and the published rate does not show that: it is ${pub}%${typeof a.rate_low_pct === 'number' ? ' at the top of the range' : ''}${a.date ? ` for ${a.date}` : ''}.`, { premise_holds: false }); }
  if (path === '/registry' && /\b(?:CIK|ticker)\b/i.test(s) && !/\bCIK|ticker\b/i.test(a.answer)) return { ...a, answer: `${a.answer} We do not read the SEC, so we give no CIK number and no ticker: EDGAR (sec.gov) has both.` };
  if (path === '/recorded' && /\b(?:gusts?|wind)\b/i.test(s) && !/\b(?:gusts?|wind)\b/i.test(a.answer)) return { ...a, answer: `${a.answer} The wind is not in the record that we read.` };
  return a;
}
