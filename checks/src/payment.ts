import { InputError, clean, type Answer } from './errors.ts';

// The part after the check digits, from the SWIFT IBAN registry: n digits, a letters, c either.
const IBAN = new Map('AD 8n12c AE 19n AL 8n16c AT 16n AZ 4a20c BA 16n BE 12n BG 4a6n8c BH 4a14c BI 23n BR 23n1a1c BY 4c4n16c CH 5n12c CR 18n CY 8n16c CZ 20n DE 18n DJ 23n DK 14n DO 4c20n EE 16n EG 25n ES 20n FI 14n FK 2a12n FO 14n FR 10n11c2n GB 4a14n GE 2a16n GI 4a15c GL 14n GR 7n16c GT 24c HN 4a20n HR 17n HU 24n IE 4a14n IL 19n IQ 4a15n IS 22n IT 1a10n12c JO 4a4n18c KW 4a22c KZ 3n13c LB 4n20c LC 4a24c LI 5n12c LT 16n LU 3n13c LV 4a13c LY 21n MC 10n11c2n MD 20c ME 18n MK 3n10c2n MN 16n MR 23n MT 4a5n18c MU 4a19n3a NI 4a20n NL 4a10n NO 11n OM 3n16c PK 4a16c PL 24n PS 4a21c PT 21n QA 4a21c RO 4a16c RS 18n RU 14n15c SA 2n18c SC 4a20n3a SD 14n SE 20n SI 15n SK 20n SM 1a10n12c SO 19n ST 21n SV 4a20n TL 19n TN 20n TR 6n16c UA 6n19c VA 18n VG 4a16n XK 16n YE 4a4n18c'.match(/\w\w \w+/g)!.map((x) => x.split(' ') as [string, string]));
const shape = (f: string) => new RegExp(`^${f.replace(/(\d+)([nac])/g, (_, k, t) => `${{ n: '\\d', a: '[A-Z]', c: '[A-Z0-9]' }[t as 'n']}{${k}}`)}$`);
const size = (f: string) => 4 + f.match(/\d+/g)!.reduce((a, b) => a + +b, 0);
const names = new Intl.DisplayNames(['en'], { type: 'region' });
const isCountry = (c: string) => c !== 'ZZ' && !/^X[ABC]$/.test(c) && names.of(c) !== c;
const TEST_CARDS = new Set(['4242424242424242', '4111111111111111', '4012888888881881', '4000056655665556', '5555555555554444', '5105105105105100', '2223003122003222', '378282246310005', '371449635398431', '6011111111111117', '6011000990139424', '3530111333300000', '3566002020360505', '30569309025904', '38520000023237']);

export const luhn = (d: string) => [...d].reverse().reduce((s, c, i) => s + (i % 2 ? [0, 2, 4, 6, 8, 1, 3, 5, 7, 9][+c]! : +c), 0) % 10 === 0;
export const ibanOk = (s: string) => { let r = 0; for (const c of s.slice(4) + s.slice(0, 4)) for (const d of String(parseInt(c, 36))) r = (r * 10 + +d) % 97; return r === 1 && +s.slice(2, 4) >= 2 && +s.slice(2, 4) <= 98; };
export const abaOk = (d: string) => d !== '000000000' && [...d].reduce((s, c, i) => s + +c * [3, 7, 1][i % 3]!, 0) % 10 === 0;

export function network(d: string): { name: string; lengths: number[] } | null {
  const n = (k: number) => +d.slice(0, k).padEnd(k, '0');
  const between = (k: number, a: number, b: number) => d.length >= k && n(k) >= a && n(k) <= b;
  if (d[0] === '4') return { name: 'Visa', lengths: [13, 16, 19] };
  if (between(2, 51, 55) || between(4, 2221, 2720)) return { name: 'Mastercard', lengths: [16] };
  if (between(2, 34, 34) || between(2, 37, 37)) return { name: 'American Express', lengths: [15] };
  if (between(4, 2200, 2204)) return { name: 'Mir', lengths: [16, 17, 18, 19] };
  if (between(4, 3528, 3589)) return { name: 'JCB', lengths: [16, 17, 18, 19] };
  if (between(3, 300, 305) || between(2, 36, 36) || between(2, 38, 39)) return { name: 'Diners Club', lengths: [14, 15, 16, 17, 18, 19] };
  if (between(4, 6011, 6011) || between(3, 644, 649) || between(2, 65, 65)) return { name: 'Discover', lengths: [16, 17, 18, 19] };
  if (between(2, 62, 62)) return { name: 'UnionPay', lengths: [16, 17, 18, 19] };
  return null;
}

const NOT_PROOF = 'Passing this check does not show that the account exists, is open, or belongs to anybody in particular. Only the bank or a payment provider can confirm that.';

/** One line of the public BIN list. Volunteers keep it, and nobody confirmed it. */
export type Listed = { brand: string; kind: string; bank: string; country: string };
const BRAND: Record<string, string> = { VISA: 'Visa', MASTERCARD: 'Mastercard', 'AMERICAN EXPRESS': 'American Express', DISCOVER: 'Discover', 'DINERS CLUB INTERNATIONAL': 'Diners Club', 'CHINA UNION PAY': 'UnionPay', RUPAY: 'RuPay', ELO: 'Elo', MAESTRO: 'Maestro', 'NSPK MIR': 'Mir', TROY: 'Troy', VERVE: 'Verve', DANKORT: 'Dankort', 'VISA/DANKORT': 'Visa/Dankort', 'JCB/RUPAY': 'JCB/RuPay', 'MAESTRO/BANCONTACT': 'Maestro/Bancontact' };
/** The first six digits of a card number or BIN. Nothing more leaves this function. */
export const binOf = (number: string): string | null => /^\d{6}(\d\d|\d{6,13})?$/.exec(number.toUpperCase().replace(/^\s*BIN\b[:\s]*/, '').replace(/[\s.-]/g, ''))?.[0].slice(0, 6) ?? null;
export function listed(file: string, bin: string): Listed | null {
  const line = `\n${file}`.split(`\n${bin.slice(3)}|`)[1]?.split('\n')[0]?.split('|');
  return line ? { brand: BRAND[line[0]!] ?? line[0]!, kind: line[1]!.toLowerCase(), bank: line[2]!, country: line[3]! } : null;
}

/** The answer never repeats the number: a caller may have sent a real card. */
/** How many digits after the check digits name the bank, by the IBAN registry. */
const BANK_DIGITS: Record<string, number> = { DE: 8, FR: 5, ES: 4, CH: 5, AT: 5, BE: 3, PL: 8, PT: 4, SE: 3, NO: 4, DK: 4, LU: 3, CZ: 4, SK: 4, HU: 3, GR: 3 };
export function payment(q: { number: string; institution: string }, known: Listed | null = null): Answer {
  if (!q.number) throw new InputError('Give "number": a card BIN, an IBAN, a BIC or a US routing number.');
  if (/^\s*0x[0-9a-f]{64}\s*$/i.test(q.number)) throw new InputError('This has the form of the hash of a blockchain transaction, and this service checks the numbers of bank accounts and cards. A private key has the same form: if it is one, send it to nobody. For a transaction, use a service that reads the chain.');
  if (q.number.length > 60) throw new InputError('"number" is too long.');
  const said = q.number.toUpperCase().match(/^\s*(IBAN|BIC|SWIFT|ABA|RTN|BIN)\b[:\s]*/);
  const s = q.number.toUpperCase().slice(said?.[0].length ?? 0).replace(/[\s.-]/g, '');
  const kind = { IBAN: 'IBAN', BIC: 'BIC', SWIFT: 'BIC', ABA: 'ABA', RTN: 'ABA', BIN: 'BIN' }[said?.[1] ?? ''];
  const who = q.institution ? clean(q.institution, 60) : null;
  const claim = who ? ` Whether ${who} issued it is not confirmed: a public list is not proof.` : '';
  const out = (type: string, valid: boolean | null, status: string, text: string, more: Record<string, unknown> = {}): Answer =>
    ({ type, valid_format: valid, status, account_confirmed: null, issuer_confirmed: null, network: null, issuing_bank: more.bank_code ?? null, issuing_country: more.country ?? null, card_type: null, source: 'arithmetic check on the number itself, no lookup', ...more, as_of: new Date().toISOString(), answer: text });
  const bad = (type: string, why: string, more = {}) => out(type, false, 'invalid', `Not valid as ${type}: ${why} A payment to it would be refused or go nowhere.`, more);

  if (kind === 'IBAN' && !/^[A-Z]{2}\d{2}[A-Z0-9]{6,30}$/.test(s)) return bad('an IBAN', 'an IBAN starts with two letters and two digits.');
  if (kind === 'BIC' && !/^[A-Z0-9]{4}[A-Z]{2}[A-Z0-9]{2}([A-Z0-9]{3})?$/.test(s)) return bad('a BIC', 'a BIC has 8 or 11 characters, with the country code in places 5 and 6.');
  if (kind === 'ABA' && !/^\d{9}$/.test(s)) return bad('a US routing number', 'a routing number has 9 digits.');
  if (kind === 'BIN' && !/^\d{6}(\d\d)?$/.test(s)) return bad('a card BIN', 'a BIN has 6 or 8 digits.');
  if (kind !== 'BIC' && /^[A-Z]{2}\d{2}[A-Z0-9]{6,30}$/.test(s)) {
    const country = s.slice(0, 2), format = IBAN.get(country);
    // Some countries use numbers of this form that are not in the registry that we hold, Morocco for one. Right check digits are then no proof, and no fault either.
    if (!format && ibanOk(s)) return { ...bad('an IBAN', `${country} is not in the list of countries that we hold.`, { country }), valid: null, status: 'country_not_in_registry', answer: `Not decided: the check digits fit (the whole number leaves 1 when it is divided by 97), and the number has ${s.length} characters${/^\d+$/.test(s.slice(4)) ? ', all digits after the two letters' : ''}. But ${country} is not in the IBAN registry of SWIFT that we hold, so we have no official length and no official form to compare with. Some countries use such numbers without being in that registry. Ask the bank if the number can receive a payment from your country.` };
    if (!format) return bad('an IBAN', `${country} is not a country in the IBAN registry, and the check digits do not fit either.`, { country });
    const need = size(format);
    if (s.length !== need) return bad('an IBAN', `an IBAN of ${country} has ${need} characters, and this one has ${s.length}.`, { country });
    if (!ibanOk(s)) return bad('an IBAN', 'the check digits do not match, so at least one character is wrong.', { country });
    if (!shape(format).test(s.slice(4))) return bad('an IBAN', `the check digits match, but ${country} does not use letters and digits in this order.`, { country });
    const bank = s.slice(4).match(/^[A-Z]{4}/)?.[0] ?? (country === 'IT' || country === 'SM' ? s.slice(5, 10) : BANK_DIGITS[country] ? s.slice(4, 4 + BANK_DIGITS[country]!) : null);
    return out('IBAN', true, 'well_formed', `The IBAN is well formed: ${need} characters for ${country} (the two letters, two check digits and ${need - 4} more${/^(?:\d+n)+$/.test(format) ? ', which must all be digits and are' : `, with letters and digits only where this country allows them${/\d+c/.test(format) ? `: here ${[...format.matchAll(/(\d+)c/g)].reduce((n, m) => n + Number(m[1]), 0)} of them may be letters or digits` : ''}`}), and the check digits match (the whole number leaves 1 when it is divided by 97). You can store it without the spaces; we do not repeat the number here.${country === 'IT' || country === 'SM' ? ` The letter ${s[4]} behind the two check digits belongs there: it is the national check character.` : ''}${bank ? ` It names the bank with the code ${bank}.` : ''}${claim} ${NOT_PROOF}`, { country, bank_code: bank });
  }
  if (kind === 'BIC' || /^[A-Z]{6}[A-Z0-9]{2}([A-Z0-9]{3})?$/.test(s)) {
    if (!isCountry(s.slice(4, 6))) return bad('a BIC', `${s.slice(4, 6)} is not a country code.`);
    return out('BIC', true, 'well_formed', `The BIC has the right shape: bank code ${s.slice(0, 4)}, country ${s.slice(4, 6)}, location code ${s.slice(6, 8)}${s.length === 11 ? `, branch code ${s.slice(8)}${s.endsWith('XXX') ? ', which stands for the primary office' : ''}` : '. Both lengths are allowed, 8 and 11 characters: without the three characters of a branch it names the primary office, and a system that wants 11 can write XXX behind it'}. A BIC has no check digits, so a wrong one can look right.${claim} ${NOT_PROOF}`, { country: s.slice(4, 6), bank_code: s.slice(0, 4) });
  }
  if (!/^\d+$/.test(s)) throw new InputError('This is not an IBAN, a BIC, a US routing number or a card number. Payment tokens can only be checked by the provider that made them.');
  if (s.length === 9) {
    const p = +s.slice(0, 2);
    const range = (p <= 12) || (p >= 21 && p <= 32) || (p >= 61 && p <= 72) || p === 80;
    if (!abaOk(s)) return bad('a US routing number', 'the check digit does not match.');
    if (!range) return bad('a US routing number', `no routing number starts with ${s.slice(0, 2)}.`);
    return out('US routing number', true, 'well_formed', `The routing number is well formed: the check digit matches (the digits times 3, 7, 1, 3, 7, 1, 3, 7, 1 add up to ${[...s].reduce((n, d, i) => n + Number(d) * [3, 7, 1][i % 3]!, 0)}, a multiple of 10) and the first two digits are in use. The sum does not say which bank uses the number now.${claim} ${NOT_PROOF}`);
  }
  const range = network(s), shared = !known?.brand && /^65/.test(s);
  // The list knows single numbers, a range knows only the network that owns most of it.
  const net = known?.brand && known.brand !== range?.name ? { name: known.brand, lengths: null } : range;
  const place = known?.country && isCountry(known.country) ? names.of(known.country)! : null;
  const card = { network: shared ? null : net?.name ?? null, issuing_bank: known?.bank || null, issuing_country: known?.country || null, card_type: known?.kind || null };
  const says = known ? ` A public list of BINs says: ${[known.brand, known.kind && `${known.kind} card`, known.bank && `issued by ${known.bank}`, place && `in ${place}`].filter(Boolean).join(', ')}. The list is from February 2025 and no bank confirmed it.` : '';
  const from = known ? { source: 'arithmetic check on the number itself, and the list github.com/venelinkochev/bin-list-data (CC BY 4.0, February 2025)' } : {};
  if (s.length === 6 || s.length === 8) {
    const what = shared ? 'The BIN starts with 65. Discover, RuPay in India and Elo in Brazil all use numbers there, so the range does not show the network, and the BIN is not in our list.' : net ? `The BIN belongs to ${net.name}${range && range.name !== net.name ? `, although its first digits are in a range of ${range.name}` : ''}.` : 'The BIN is not in a range of the large card networks that this service knows, and not in our list.';
    const test = [...TEST_CARDS].some((c) => c.startsWith(s)) ? ' A test card number that payment companies publish for developers has the same first digits. The first digits alone do not show if a card is a test card, who owns it, or if a payment will pass.' : '';
    return out('card BIN', net ? true : null, net ? 'well_formed' : 'undetermined', `${what}${says} A BIN has no check digit, so this does not show that the BIN is active or that a card exists.${test}${claim}`, { ...card, test_card_prefix: test !== '', ...from });
  }
  if (s.length >= 12 && s.length <= 19) {
    const care = ' Do not send full card numbers to a service like this one. The first 6 to 8 digits are enough to ask about the network.';
    if (TEST_CARDS.has(s)) return out('card number', true, 'test_number', `This is a public test number of ${net?.name ?? 'a card network'}. It passes the check digit, and no real account is behind it. That is exactly why a passed check proves so little.`, { ...card, ...from });
    if (net?.lengths && !net.lengths.includes(s.length)) return bad('a card number', `${net.name} does not use ${s.length} digits.${care}`, { ...card, ...from });
    if (!luhn(s)) return bad('a card number', `the check digit does not match.${care}`, { ...card, ...from });
    return out('card number', true, 'well_formed', `The card number is well formed${net && !shared ? ` for ${net.name}` : ''}: the check digit matches.${says}${claim} ${NOT_PROOF}${care}`, { ...card, ...from });
  }
  throw new InputError(`A number with ${s.length} digits is not a card number, a BIN or a US routing number. Account numbers without a country code cannot be checked.`);
}
