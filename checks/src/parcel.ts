import { InputError, clean, type Answer } from './errors.ts';
import { list } from './get.ts';

type Fit = { carrier: string; kind: string; valid: boolean; url: string; origin?: string };
const digit = (s: string) => [...s].map(Number);
/** UPS: "1Z", 15 signs, and a check digit. A letter counts as its code less 63, modulo 10. */
const ups = (n: string) => { const v = [...n.slice(2, 17)].map((c) => (/\d/.test(c) ? +c : (c.charCodeAt(0) - 63) % 10)), sum = v.reduce((a, x, i) => a + (i % 2 ? 2 * x : x), 0); return (10 - (sum % 10)) % 10 === +n[17]!; };
/** The Universal Postal Union, S10: two letters, eight digits, a check digit, and the country of the post. */
const s10 = (n: string) => { const w = [8, 6, 4, 2, 3, 5, 9, 7], sum = digit(n.slice(2, 10)).reduce((a, x, i) => a + x * w[i]!, 0), c = 11 - (sum % 11); return (c === 10 ? 0 : c === 11 ? 5 : c) === +n[10]!; };
/** Weights 3 and 1 from the right, modulo 10: USPS and GS1. */
const mod10 = (n: string) => { const d = digit(n), c = d.pop()!, sum = d.reverse().reduce((a, x, i) => a + (i % 2 ? x : 3 * x), 0); return (10 - (sum % 10)) % 10 === c; };
const fedex12 = (n: string) => { const w = [3, 1, 7], d = digit(n), sum = d.slice(0, 11).reduce((a, x, i) => a + x * w[i % 3]!, 0); return (sum % 11) % 10 === d[11]; };
/** DHL Express: the first nine digits modulo 7. */
const dhl = (n: string) => +n.slice(0, 9) % 7 === +n[9]!;
/** ISO 6346, for freight containers: letters count from 10 without the multiples of 11, and each place counts double the one before it. */
const box = (n: string) => { const v = (c: string) => { if (/\d/.test(c)) return +c; const i = c.charCodeAt(0) - 55; return i + Math.floor((i - 1) / 10); }; return [...n.slice(0, 10)].reduce((a, c, i) => a + v(c) * 2 ** i, 0) % 11 % 10 === +n[10]!; };
const LINK = { ups: 'https://www.ups.com/track', usps: 'https://tools.usps.com/go/TrackConfirmAction', fedex: 'https://www.fedex.com/fedextrack/', dhl: 'https://www.dhl.com/en/express/tracking.html' };
const land = new Intl.DisplayNames(['en'], { type: 'region' });

/** Each carrier whose numbers look like this one, and if the check digit is right. */
export function fits(raw: string): Fit[] {
  const n = raw.toUpperCase().replace(/[\s.-]/g, ''), out: Fit[] = [];
  if (/^1Z[0-9A-Z]{15}\d$/.test(n)) out.push({ carrier: 'UPS', kind: 'UPS 1Z number', valid: ups(n), url: LINK.ups });
  if (/^[A-Z]{2}\d{9}[A-Z]{2}$/.test(n)) { const cc = n.slice(11); let name = cc; try { name = land.of(cc) ?? cc; } catch { /* not a country */ } if (name !== cc) out.push({ carrier: cc === 'US' ? 'USPS' : `the post of ${name}`, kind: 'postal number of the UPU (S10)', valid: s10(n), url: cc === 'US' ? LINK.usps : 'https://www.upu.int/', origin: name }); }
  if (/^(?:420\d{5}(?:\d{4})?)?9[1-5]\d{18,20}$/.test(n)) { const m = n.replace(/^420\d{5}(?:\d{4})?(?=9[1-5]\d{18}(?:\d{2})?$)/, ''); if (/^9[1-5]\d{18}(?:\d{2})?$/.test(m)) out.push({ carrier: 'USPS', kind: 'USPS number', valid: mod10(m), url: LINK.usps }); }
  if (/^\d{12}$/.test(n)) out.push({ carrier: 'FedEx', kind: 'FedEx number with 12 digits', valid: fedex12(n), url: LINK.fedex });
  if (/^\d{15}$/.test(n)) out.push({ carrier: 'FedEx', kind: 'FedEx Ground number with 15 digits', valid: mod10(n), url: LINK.fedex });
  if (/^\d{10}$/.test(n)) out.push({ carrier: 'DHL Express', kind: 'DHL Express waybill with 10 digits', valid: dhl(n), url: LINK.dhl });
  return out;
}
/** Numbers that UPS and many web pages use as an example, and plain rows of digits. No parcel is behind them. */
const SAMPLE = new Set(['1Z999AA10123456784', '1Z12345E0205271688', '1Z12345E6605272234', '1Z12345E0305271640', '1Z12345E1305277940', '1Z12345E6205277936', '1Z12345E1505270452', '123456789012', '1234567890']);
/** "12345678" in a number: someone typed an example. */
const counted = (n: string, all: boolean) => (all ? /^[A-Z]*1234567890(?:1(?:2(?:3(?:4(?:5(?:67?)?)?)?)?)?)?$/ : /12345678/).test(n);
/** Carriers whose rule for a check digit we do not know. We name their own page and give no verdict on the number. */
const OTHER: [RegExp, string, string][] = [[/\bgls\b/i, 'GLS', 'https://gls-group.com/track'], [/\b(?:evri|hermes)\b/i, 'Evri', 'https://www.evri.com/track-a-parcel'], [/\bsf[\s-]?(?:express|international)\b/i, 'SF Express', 'https://www.sf-international.com/us/en/dynamic_function/waybill'], [/\bontrac\b/i, 'OnTrac', 'https://www.ontrac.com/tracking'], [/\bjne\b/i, 'JNE', ''], [/\b(?:dpd|geopost)\b/i, 'DPD', ''], [/\byodel\b/i, 'Yodel', ''], [/\baramex\b/i, 'Aramex', ''], [/\b(?:amazon|amzl)\b/i, 'Amazon Logistics', ''], [/\bj&t\b/i, 'J&T Express', ''], [/\blasership\b/i, 'LaserShip', '']];
const BRAND: [RegExp, string][] = [[/\bups\b|united parcel/i, 'UPS'], [/\busps\b|us postal|united states postal/i, 'USPS'], [/\bfed\s?ex\b/i, 'FedEx'], [/\bdhl\b/i, 'DHL']];
/** A word with at least five digits is a number of a parcel. */
export const numbersIn = (s: string) => [...new Set([...s.matchAll(/(?<![\w])(?:1Z[\s-]?[0-9A-Z][0-9A-Z\s-]{14,24}?\d(?![\w])|[A-Z]{2}\s?\d{3}\s?\d{3}\s?\d{3}\s?[A-Z]{2}(?![\w])|\d(?:[ -]?\d){7,33}(?![\w])|(?=[A-Z0-9]*\d{5})[A-Z0-9]{8,30}(?![\w]))/gi)].map((m) => m[0].toUpperCase().replace(/[\s-]/g, '')))];

export function parcel(q: { tracking_number: string; carrier: string }): Answer {
  const text = q.tracking_number.slice(0, 600).replace(/(?<=\d)\.(?=\d)/g, ' '), parts = [...new Set(text.toUpperCase().split(/[\s,;]+/).filter((w) => fits(w).some((f) => f.valid)))], nums = parts.length ? parts : numbersIn(text); if (!text.trim()) throw new InputError('Give "tracking_number", as it stands on the receipt.');
  if (nums.length > 1) throw new InputError('More than one number was given. Ask for one parcel at a time.');
  const n = nums[0] ?? clean(text, 200).toUpperCase().split(/[^A-Z0-9-]+/).filter((w) => /\d/.test(w)).sort((a, b) => b.length - a.length)[0] ?? clean(text, 40), all = fits(n), told = BRAND.find(([r]) => r.test(q.carrier) || r.test(text))?.[1] ?? null, mine = told ? all.filter((f) => f.carrier.startsWith(told)) : all, good = all.filter((f) => f.valid), as_of = new Date().toISOString();
  const base = { tracking_number: clean(n, 40), carrier: told ?? (good.length === 1 ? good[0]!.carrier : null), delivered: null, last_location: null, last_update: null, as_of, source: 'the check digit of the number' };
  const NO = 'We do not see the scans of the carrier, so we give no place and no delivery status.', where = (f?: Fit) => (f ? ` The live status is only at ${f.url} .` : '');
  if (SAMPLE.has(n) && !(told && !mine.length)) return { ...base, status: 'sample_number', number_valid: all.some((f) => f.valid), answer: `No status: ${n} is a well-known example number, and no real parcel is behind it. If a shop sent it to you as proof of shipment, treat that as a warning sign. ${NO}` };
  const other = told ? undefined : OTHER.find(([r]) => r.test(q.carrier) || r.test(text));
  if (counted(n, !!other) && !all.some((f) => f.valid)) return { ...base, status: 'sample_number', number_valid: all.length ? false : null, answer: `No status: ${clean(n, 40)} holds the digits 12345678 in a row, so it looks like an example that someone typed, and not like the number of a real parcel.${all.length ? ` In the form of a ${list(all.map((f) => f.kind), 'or')}, its check digit is wrong too.` : ''} If a shop sent it to you as proof of shipment, treat that as a warning sign. ${NO}` };
  if (/^[A-Z]{3}[UJZ]\d{7}$/.test(n)) { const good = box(n); return { ...base, status: good ? 'container_number' : 'number_wrong', number_valid: good, answer: `No status: ${n} is ${good ? 'a well-formed number of' : 'in the form of a number of'} a freight container (ISO 6346), not of a parcel. ${good ? `Its check digit ${n[10]} is right: owner code ${n.slice(0, 3)}, serial number ${n.slice(4, 10)}.` : `But its check digit ${n[10]} is wrong, so the number has a typing error or was made up.`} The register of the BIC at https://www.bic-code.org/ says who owns the code. ${good ? 'The shipping line that carries it shows where it is, best with the number of the bill of lading. ' : ''}${NO}` }; }
  // A postal number names its country, so it counts also when another carrier is named.
  if (other && n.length >= 8 && /\d{4}/.test(n) && !good.some((f) => f.origin || f.kind.includes('1Z'))) return { ...base, carrier: other[1], status: 'not_checkable', number_valid: null, answer: `The status of ${clean(n, 40)} is not known to us. ${other[1]} publishes no rule for a check digit that we know, so we cannot say if the number is real or has a typing error.${good.length ? ` The same digits would also fit a ${list(good.map((f) => f.kind), 'or')}, which can be chance.` : ''} We do not see the scans of ${other[1]}, so we give no place and no delivery status. ${other[2] ? `Enter the number at ${other[2]} .` : `Enter the number on the site of ${other[1]}.`} If the site does not know it a day or two after the shipment, ask the sender for a photo of the receipt.` };
  if (!all.length) return { ...base, status: 'format_not_known', number_valid: null, answer: `No status: ${clean(n, 40)} does not look like a number of UPS, USPS, FedEx, DHL Express or a national post${told ? `, also not of ${told}` : ''}. ${/^[A-Z]+$/.test(n) || n.length < 8 ? 'It is too short or has no digits. ' : 'It can belong to a smaller carrier. '}${NO} Ask the sender for the carrier and the number on the receipt.` };
  if (told && !mine.length) return { ...base, status: 'wrong_carrier', number_valid: false, answer: `No status: this is not the form of a ${told} number. It looks like a ${list(all.map((f) => f.kind), 'or')}${good.length ? ', and the check digit fits' : ', but the check digit does not fit there either'}. Ask the sender which carrier has the parcel. ${NO}${where(good[0])}` };
  const ok = mine.filter((f) => f.valid);
  if (!ok.length) return { ...base, status: 'number_wrong', number_valid: false, answer: `No status: the check digit of this ${list(mine.map((f) => f.kind), 'or')} is wrong, so the number has a typing error or was made up. No parcel can have it. Compare each digit with the receipt. ${NO}` };
  return { ...base, status: 'number_valid', number_valid: true, answer: `The number is well formed: it is a ${list(ok.map((f) => f.kind), 'or')}${ok[0]!.origin ? `, given out by the post of ${ok[0]!.origin}` : ''}, and its check digit is right. That does not prove that a parcel exists. ${NO}${where(ok[0])}` };
}
