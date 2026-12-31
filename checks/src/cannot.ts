import { clean, type Answer } from './errors.ts';

const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
/** "29 February 2023", "April 31, 2024", "2023-02-29": a day that no calendar has. */
export function noDay(text: string): string | null {
  const M = MONTHS.join('|'), all = [...text.matchAll(new RegExp(String.raw`\b(\d{1,2})(?:st|nd|rd|th)?\s+(?:of\s+)?(${M}),?\s+(\d{4})\b|\b(${M})\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})\b|\b(\d{4})-(\d\d)-(\d\d)\b`, 'gi'))];
  for (const m of all) {
    const day = Number(m[1] ?? m[5] ?? m[9]), month = m[8] ? Number(m[8]) - 1 : MONTHS.indexOf((m[2] ?? m[4])!.toLowerCase()), year = Number(m[3] ?? m[6] ?? m[7]), last = month >= 0 && month < 12 ? new Date(Date.UTC(year, month + 1, 0)).getUTCDate() : 0;
    if (last === 0) return `There is no day ${m[0]}: a year has 12 months.`;
    if (day < 1 || day > last) return `There is no ${m[0]}: ${MONTHS[month]!.replace(/^./, (c) => c.toUpperCase())} ${year} has ${last} days.`;
  }
  return null;
}

const GONE = /\b(?:of|in|for)\s+(?:the\s+)?(?:former\s+)?(Yugoslavia|Czechoslovakia|Soviet Union|USSR|East Germany|West Germany)\b/i;
const HEIRS: Record<string, string> = { yugoslavia: 'Serbia, Croatia, Slovenia, Bosnia and Herzegovina, North Macedonia, Montenegro and Kosovo', czechoslovakia: 'Czechia and Slovakia', 'soviet union': 'Russia, Ukraine, Kazakhstan and twelve others', ussr: 'Russia, Ukraine, Kazakhstan and twelve others', 'east germany': 'Germany', 'west germany': 'Germany' };

/** The fixed rates of the currencies that the euro replaced: units for one euro, by the regulations of the Council of the EU. */
const OLD: [RegExp, string, number][] = [
  [/\b(?:(?:german|deutsche?)[\s-]?marks?|d-marks?|DEM)\b/i, 'German marks', 1.95583], [/\b(?:french francs?|FRF)\b/i, 'French francs', 6.55957], [/\b(?:italian lir[ae]s?|ITL)\b/i, 'Italian lire', 1936.27], [/\b(?:(?:spanish )?pesetas?|ESP)\b/i, 'Spanish pesetas', 166.386],
  [/\b(?:dutch guilders?|NLG)\b/i, 'Dutch guilders', 2.20371], [/\b(?:belgian francs?|BEF)\b/i, 'Belgian francs', 40.3399], [/\b(?:austrian schillings?|ATS)\b/i, 'Austrian schillings', 13.7603], [/\b(?:finnish mark(?:ka|kaa|s)?|FIM)\b/i, 'Finnish markka', 5.94573],
  [/\b(?:irish (?:pounds?|punts?)|IEP)\b/i, 'Irish pounds', 0.787564], [/\b(?:portuguese escudos?|PTE)\b/i, 'Portuguese escudos', 200.482], [/\b(?:(?:greek )?drachmas?|GRD)\b/i, 'Greek drachmas', 340.75], [/\b(?:croatian kunas?|kunas?|HRK)\b/i, 'Croatian kuna', 7.5345],
];
const SIZE: Record<string, number> = { hundred: 100, thousand: 1e3, k: 1e3, million: 1e6, m: 1e6, billion: 1e9, bn: 1e9 };
/** "10,50" has a decimal comma, "1,000" and "1.000.000" have groups. Null for a form that can be read in two ways. */
export function figure(s: string, size = ''): number | null {
  const t = /^\d+(?:\.\d+)?$/.test(s) && !/^[1-9]\d{0,2}\.\d{3}$/.test(s) ? s : /^\d{1,3}(?:,\d{3})+(?:\.\d+)?$/.test(s) ? s.replace(/,/g, '') : /^\d{1,3}(?:\.\d{3}){2,}$/.test(s) ? s.replace(/\./g, '') : /^\d+,\d{1,2}$/.test(s) ? s.replace(',', '.') : null;
  return t === null ? null : Number(t) * (SIZE[size.toLowerCase()] ?? 1);
}
export function oldMoney(text: string, field = ''): { answer: string; amount: number | null; rate: number } | null {
  if (/\b(?:in|on|of|from|during|before|since)\s+(?:\w+\s+)?(?:19\d\d|200[01])\b|\bgold/i.test(text)) return null;
  const hit = OLD.filter(([r]) => r.test(text)); if (hit.length !== 1) return null;
  const [r, name, rate] = hit[0]!, N = String.raw`(?<![\d.,])(\d+(?:[.,]\d+)*)\s*(hundred|thousand|million|billion|bn|k|m)?`, old = new RegExp(`${N}\\s*(?:${r.source})`, 'i').exec(text), euro = new RegExp(String.raw`${N}\s*(?:euros?|EUR)\b`, 'i').exec(text) ?? new RegExp(String.raw`€\s?${N}`, 'i').exec(text), show = (n: number) => n.toLocaleString('en-US', { maximumFractionDigits: 2 });
  if (old && euro) return null;
  // The field "amount" counts the first currency. Without a sum that we can read, the rate alone is the answer.
  const back = !old && !euro && /^\s*(?:EUR|euros?)\b/i.test(text), hit_ = old ?? euro, amount = hit_ ? figure(hit_[1]!, hit_[2]) : field.trim() ? figure(field.trim()) : null, sum = amount === null ? `1 euro is ${rate} ${name}` : euro || back ? `${show(amount)} euros are ${show(amount * rate)} ${name}` : `${show(amount)} ${name} are ${show(amount / rate)} euros`;
  return { amount, rate, answer: `${sum}, by the fixed rate of 1 euro = ${rate} ${name}. The euro replaced this currency, so it has no market rate today, and the fixed rate does not change.${/\b(?:dollars?|USD|pounds?|GBP|yen|JPY|CHF)\b/i.test(text.replace(/irish (?:pounds?|punts?)/gi, '')) ? ' For another currency, ask for the rate of the euro and use the sum in euros.' : ''} It says nothing about what the money could buy at that time.` };
}
const INSIDE = /(?<![\d.])(?:10(?:\.\d{1,3}){3}|127(?:\.\d{1,3}){3}|192\.168(?:\.\d{1,3}){2}|172\.(?:1[6-9]|2\d|3[01])(?:\.\d{1,3}){2}|169\.254(?:\.\d{1,3}){2})(?![\d.]*\d)/;

/** A question about something that cannot be: the answer says why, in place of a field that seems to be missing. */
export function cannot(path: string, text: string, now = Date.now(), amount = ''): Answer | null {
  const give = (status: string, source: string, answer: string, more: Record<string, unknown> = {}): Answer => ({ status, ...more, source, as_of: new Date(now).toISOString(), answer });
  if (path === '/recorded') { const no = noDay(text); if (no) return give('no_such_day', 'the calendar', `${no} So there is no weather to report. Check the date.`); }
  if (path === '/macro') { const m = GONE.exec(text)?.[1]; if (m) return give('not_covered', 'none', `We have no figure for ${m}: that country does not exist any more, and the World Bank, whose data we read, lists only the countries of today. Ask for ${HEIRS[m.toLowerCase()]}.`); }
  if (path === '/fx') { const o = oldMoney(text, amount); if (o) return give('fixed_rate', 'the fixed conversion rates of the euro, set by the Council of the EU', o.answer, { amount: o.amount, units_per_euro: o.rate }); }
  if (path === '/cert' || path === '/health') { const ip = INSIDE.exec(text)?.[0]; if (ip && !/\b(?:[a-z0-9-]+\.)+[a-z]{2,}\b/i.test(text)) return give('not_reachable', 'the ranges of private addresses (RFC 1918, RFC 3927, RFC 1122)', `We cannot look at ${clean(ip, 40)}: it is an address inside a private network or on one machine, and nobody can reach it from the internet. Look from a computer in the same network${path === '/cert' ? `, for example with "openssl s_client -connect ${ip}:443"` : ''}.`); }
  return null;
}
