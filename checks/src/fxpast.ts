import { InputError, UpstreamError, type Answer } from './errors.ts';
import { pairOf } from './fx.ts';
import { dates } from './ontime.ts';

/*
 * The rate of a past day. The ECB publishes one reference rate per currency and working day, and its data service gives any of them.
 * A currency that the ECB does not list, or a day before 1999, gets no figure.
 */
const DAY = 86_400_000, iso = (t: number) => new Date(t).toISOString().slice(0, 10);
export type Rows = (codes: string[], from: string, to: string) => Promise<string>;
const read: Rows = async (codes, from, to) => {
  const res = await fetch(`https://data-api.ecb.europa.eu/service/data/EXR/D.${codes.join('+')}.EUR.SP00.A?startPeriod=${from}&endPeriod=${to}&format=csvdata&detail=dataonly`, { headers: { 'user-agent': 'false-green/0.1' }, signal: AbortSignal.timeout(9000) });
  if (res.status === 404) { await res.body?.cancel(); return ''; }
  if (!res.ok) { await res.body?.cancel(); throw new UpstreamError(`the ECB answered ${res.status}`); }
  return res.text();
};
/** Null when the question names no past day. */
export async function fxPast(s: string, now: number, rows: Rows = read): Promise<Answer | null> {
  const l = dates(s, now), today = Date.parse(iso(now)); if (l.length !== 1 || l[0]!.day >= today || /\b(?:since|until|between|average|highest|lowest|chang\w*|now|today|compar\w*|trend)\b/i.test(s)) return null;
  const day = l[0]!.day, bare = s.replace(/\b20\d\d-\d\d-\d\d\b|\b\d{1,2}(?:st|nd|rd|th)?\s+(?:of\s+)?(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\.?(?:,?\s+(?:19|20)\d\d)?\b|\b(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\.?\s+\d{1,2}(?:st|nd|rd|th)?(?:,?\s+(?:19|20)\d\d)?\b/gi, ' '), p = pairOf(bare); if (!p) return null;
  if (day < Date.UTC(1999, 0, 4)) throw new InputError('The ECB has no reference rate before 4 January 1999.');
  const codes = [p.from_currency, p.to_currency].filter((c) => c !== 'EUR'), text = await rows(codes, iso(day - 8 * DAY), iso(day)), got = new Map<string, Map<string, number>>();
  for (const line of text.trim().split(/\r?\n/).slice(1)) { const c = line.split(','), v = Number(c.at(-1)), d = c.at(-2)!; if (codes.includes(c[2]!) && /^\d{4}-\d\d-\d\d$/.test(d) && v > 0) (got.get(d) ?? got.set(d, new Map()).get(d)!).set(c[2]!, v); }
  const last = [...got.keys()].sort().filter((d) => codes.every((c) => got.get(d)!.has(c))).at(-1), base = { from_currency: p.from_currency, to_currency: p.to_currency, amount: Number(p.amount), asked_date: iso(day), as_of: new Date(now).toISOString() };
  if (!last) return { ...base, status: 'no_rate_for_that_day', converted_amount: null, source: 'European Central Bank, reference rates', answer: `No rate: the ECB has no reference rate for ${codes.join(' and ')} on ${iso(day)} or in the week before it. We do not give the rate of now in its place.` };
  const per = (c: string) => (c === 'EUR' ? 1 : got.get(last)!.get(c)!), rate = per(p.to_currency) / per(p.from_currency), out = rate * Number(p.amount), show = (n: number) => n.toLocaleString('en-US', n >= 1 ? { minimumFractionDigits: 2, maximumFractionDigits: 2 } : { maximumSignificantDigits: 4 }), one = Number(rate.toPrecision(6));
  return { ...base, status: 'past_rate', rate: one, rate_date: last, converted_amount: Number(out.toFixed(4)), source: `European Central Bank, reference rates of ${last} (https://data.ecb.europa.eu)`, answer: `${Number(p.amount) === 1 ? '' : `${Number(p.amount).toLocaleString('en-US')} ${p.from_currency} was ${show(out)} ${p.to_currency} on ${last}. `}By the ECB reference rate of ${last}, 1 ${p.from_currency} was ${one} ${p.to_currency}.${last !== iso(day) ? ` ${iso(day)} was no working day of the ECB, so this is the rate of the last one before it.` : ''}${codes.length > 1 ? ` It follows from the two euro rates: 1 EUR was ${per(p.from_currency)} ${p.from_currency} and ${per(p.to_currency)} ${p.to_currency}.` : ''} The ECB sets it once a day at about 14:15 CET, for information and not for deals. A bank or a card gave another rate on that day.` };
}
