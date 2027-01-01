import { Address, type Cell } from '@ton/core';
import { findTonAddress } from './chains';
import { InputError, UpstreamError } from './errors';
import { GIFTS } from './gifts';
import { address, category, describeName, maybe, NUMBERS, parseName, readName, USERNAMES } from './names';
import type { Answer } from './services';
import { parseTonAddress, withTon, type Ton } from './ton';
import { read, readJson } from './web';

/**
 * genuine: the issuer's own registry confirms the item. not_genuine: the registry contradicts it.
 * valid_number: the number is well formed or known, which does not prove that an item carrying it is real.
 * invalid_number: no manufacturer can have issued it. undetermined: no public registry can answer.
 */
export type Verdict = 'genuine' | 'not_genuine' | 'valid_number' | 'invalid_number' | 'undetermined';
type Finding = { kind: string; code: string; verdict: Verdict; source: string; text: string; [key: string]: unknown };

// ---------------------------------------------------------------- numbers with a check digit

const digits = (t: string) => [...t].map(Number);

/** The sum behind the check digit: from the right, the digits count three times and once in turn. */
/** The weighted sum of an ISBN-10. X stands for 10, and only the last place can hold it. */
export const tenSum = (code: string) => [...code].reduce((n, d, i) => n + (d === 'X' ? 10 : Number(d)) * (10 - i), 0);
export const weighed = (code: string) => [...code.slice(0, -1)].reverse().reduce((n, d, i) => n + Number(d) * (i % 2 ? 1 : 3), 0);
/** GTIN-8, UPC-A (12), EAN-13 and GTIN-14 share one rule: weights 3 and 1 from the right. */
export function gtinCheck(code: string): number {
  return (10 - (digits(code.slice(0, -1)).reverse().reduce((sum, d, i) => sum + d * (i % 2 ? 1 : 3), 0) % 10)) % 10;
}

export function isbn10Check(code: string): string {
  const r = (11 - (digits(code.slice(0, 9)).reduce((sum, d, i) => sum + d * (10 - i), 0) % 11)) % 11;
  return r === 10 ? 'X' : String(r);
}

/** Luhn, used by IMEI. */
export function luhn(code: string): boolean {
  return digits(code).reverse().reduce((sum, d, i) => sum + (i % 2 ? (d * 2 > 9 ? d * 2 - 9 : d * 2) : d), 0) % 10 === 0;
}

/** Position 9 of a vehicle number. It is required in North America only. */
/** The weighted sum of a vehicle number, as the rule of North America takes it. */
export function vinSum(vin: string): number {
  const W = [8, 7, 6, 5, 4, 3, 2, 10, 0, 9, 8, 7, 6, 5, 4, 3, 2], V: Record<string, number> = Object.fromEntries([...'ABCDEFGH'].map((c, i) => [c, i + 1]).concat([...'JKLMN'].map((c, i) => [c, i + 1]), [['P', 7], ['R', 9]], [...'STUVWXYZ'].map((c, i) => [c, i + 2])));
  return [...vin.toUpperCase()].reduce((n, c, i) => n + (/\d/.test(c) ? Number(c) : V[c] ?? 0) * (W[i] ?? 0), 0);
}
export function vinCheck(vin: string): string {
  const value = (c: string) => (/\d/.test(c) ? Number(c) : { A: 1, B: 2, C: 3, D: 4, E: 5, F: 6, G: 7, H: 8, J: 1, K: 2, L: 3, M: 4, N: 5, P: 7, R: 9, S: 2, T: 3, U: 4, V: 5, W: 6, X: 7, Y: 8, Z: 9 }[c]!);
  const r = [...vin].reduce((sum, c, i) => sum + value(c) * [8, 7, 6, 5, 4, 3, 2, 10, 0, 9, 8, 7, 6, 5, 4, 3, 2][i], 0) % 11;
  return r === 10 ? 'X' : String(r);
}

/** What the first digits of a 13-digit number say. The prefix names the office that issued it, not the country of origin. */
export function gs1(code13: string): { office: string | null; restricted: boolean } {
  const p = Number(code13.slice(0, 3));
  const list: [number, number, string][] = [[0, 19, 'GS1 US'], [30, 39, 'GS1 US'], [60, 139, 'GS1 US'], [300, 379, 'GS1 France'], [400, 440, 'GS1 Germany'], [450, 459, 'GS1 Japan'], [460, 469, 'GS1 Russia'], [471, 471, 'GS1 Taiwan'], [489, 489, 'GS1 Hong Kong'], [490, 499, 'GS1 Japan'], [500, 509, 'GS1 UK'], [540, 549, 'GS1 Belgium and Luxembourg'], [570, 579, 'GS1 Denmark'], [590, 590, 'GS1 Poland'], [600, 601, 'GS1 South Africa'], [640, 649, 'GS1 Finland'], [680, 681, 'GS1 China'], [690, 699, 'GS1 China'], [700, 709, 'GS1 Norway'], [729, 729, 'GS1 Israel'], [730, 739, 'GS1 Sweden'], [750, 750, 'GS1 Mexico'], [754, 755, 'GS1 Canada'], [760, 769, 'GS1 Switzerland'], [789, 790, 'GS1 Brasil'], [800, 839, 'GS1 Italy'], [840, 849, 'GS1 Spain'], [868, 869, 'GS1 Türkiye'], [870, 879, 'GS1 Netherlands'], [880, 881, 'GS1 Korea'], [885, 885, 'GS1 Thailand'], [890, 890, 'GS1 India'], [893, 893, 'GS1 Vietnam'], [899, 899, 'GS1 Indonesia'], [900, 919, 'GS1 Austria'], [930, 939, 'GS1 Australia'], [940, 949, 'GS1 New Zealand']];
  return { office: list.find(([a, b]) => p >= a && p <= b)?.[2] ?? null, restricted: (p >= 20 && p <= 29) || (p >= 40 && p <= 59) || (p >= 200 && p <= 299) };
}

const NO_PROOF = 'A copy can carry the same number, so this alone does not prove that the item is genuine.';

/** Not knowing a product and not reaching the catalogue are different answers. */
async function lookup<T>(work: Promise<T>): Promise<{ found: T | null; down: boolean }> {
  try {
    return { found: await work, down: false };
  } catch (e) {
    return { found: null, down: !(e instanceof InputError) };
  }
}

async function gtin(code: string): Promise<Finding> {
  const kind = { 8: 'GTIN-8', 12: 'UPC-A (GTIN-12)', 13: 'EAN-13 (GTIN-13)', 14: 'GTIN-14' }[code.length]!;
  const base = { kind, code, source: 'GS1 check digit rule and Open Food Facts (ODbL)' };
  const right = gtinCheck(code);
  if (right !== Number(code.at(-1))) return { ...base, verdict: 'invalid_number', text: `${kind} ${code} is not valid: its last digit must be ${right}, not ${code.at(-1)}. No manufacturer can have issued this number, so it is mistyped or made up.` };
  const full = code.padStart(14, '0');
  const unit = code.length === 14 && full[0] !== '0' ? full.slice(1, 13) + gtinCheck(full.slice(1, 13) + '0') : full.slice(1);
  const { office, restricted } = code.length === 8 ? { office: null, restricted: false } : gs1(unit);
  if (restricted) return { ...base, verdict: 'undetermined', text: `${kind} ${code} has a correct check digit, but its prefix is reserved for use inside a shop or for coupons. It does not identify one product worldwide, so no registry can confirm it.` };
  const q = await lookup(readJson(`https://world.openfoodfacts.org/api/v3/product/${unit}?product_type=all&fields=product_name,brands`, 600_000, (b) => (b.product ? { name: String(b.product.product_name ?? ''), brand: String(b.product.brands ?? '') } : null)));
  const known = q.found && (q.found.name || q.found.brand) ? q.found : null;
  return { ...base, verdict: 'valid_number', product: known?.name ?? null, brand: known?.brand ?? null, issuer: office,
    text: `${kind} ${code} is a well-formed number: the check digit ${right} is correct (the other digits times 3 and 1 in turn, from the right, add up to ${weighed(code)}, and ${weighed(code)} + ${right} is a multiple of 10)${office ? `, and the prefix was issued by ${office} (that is not the country of origin)` : ''}.${code.startsWith('0') ? ' The zero in front belongs to the number: store it as text, because a spreadsheet drops it. It adds nothing to the sum of the check digit.' : ''} ${known ? `The open product database lists ${unit === full.slice(1) ? 'it' : `the related retail number ${unit}`} as ${[known.brand, known.name].filter(Boolean).join(': ')}.` : q.down ? 'The open product database could not be read, so the product is not known here.' : 'The open product database has no entry for it, so the product is not confirmed here. That database covers mainly food, cosmetics and household goods.'} The owner of the number can be checked in the official registry, Verified by GS1 (gs1.org/services/verified-by-gs1). ${NO_PROOF}` };
}

async function isbn(code: string): Promise<Finding> {
  const ten = code.length === 10;
  const base = { kind: ten ? 'ISBN-10' : 'ISBN-13', code, source: 'ISBN check digit rule and Open Library' };
  const right = ten ? isbn10Check(code) : String(gtinCheck(code));
  if (right !== code.at(-1)) return { ...base, verdict: 'invalid_number', text: `${base.kind} ${code} is not valid: its last character must be ${right}, not ${code.at(-1)}. No publisher can have issued it.` };
  const q = await lookup(readJson(`https://openlibrary.org/api/books?bibkeys=ISBN:${code}&format=json&jscmd=data`, 600_000, (b) => {
    const x = b[`ISBN:${code}`];
    return x ? { title: String(x.title ?? ''), by: (x.authors ?? []).map((a: any) => a.name).join(', '), publisher: (x.publishers ?? []).map((a: any) => a.name).join(', '), date: String(x.publish_date ?? '') } : null;
  }));
  // Open Library can hold two books under one number, and its two ways of reading give one each. Then neither is passed on as the book.
  const second = await lookup(readJson(`https://openlibrary.org/isbn/${code}.json`, 600_000, (x) => (x?.title ? { title: String(x.title), publisher: (x.publishers ?? []).map(String).join(', ') } : null))).catch(() => null);
  const b = q.found, o = second?.found, flat = (t: string) => t.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  if (b && o && !flat(b.title).startsWith(flat(o.title).slice(0, 12)) && !flat(o.title).startsWith(flat(b.title).slice(0, 12))) return { ...base, verdict: 'valid_number', product: null, brand: null, text: `${base.kind} ${code} is well formed. Open Library holds more than one book under it: "${o.title}"${o.publisher ? ` (${o.publisher})` : ''} and "${b.title}"${b.publisher ? ` (${b.publisher})` : ''}. So the number alone does not tell which book it is: compare the publisher in the book. ${NO_PROOF}` };
  return { ...base, verdict: 'valid_number', product: b?.title ?? null, brand: b?.publisher ?? null,
    text: `${base.kind} ${code} is well formed. ${/^97[89]\d{10}$/.test(code) ? `Its checksum is right: the first twelve digits times 1 and 3 in turn add up to ${[...code.slice(0, 12)].reduce((t, d, i) => t + Number(d) * (i % 2 ? 3 : 1), 0)}, so the check digit must be ${code[12]}, and it is. ` : ''}${/^978\d{10}$/.test(code) ? `Its ISBN-10 form is ${tenOf(code)}. ` : /^\d{9}[\dX]$/.test(code) ? `Its checksum is right: the ten positions times 10 down to 1${code.endsWith('X') ? ', where X in the last place stands for 10,' : ''} add up to ${tenSum(code)}, which is 11 × ${tenSum(code) / 11}. ` : ''}${b ? `Open Library lists it as "${b.title}"${b.by ? ` by ${b.by}` : ''}${b.publisher ? `, ${b.publisher}` : ''}${b.date ? `, ${b.date}` : ''}.` : q.down ? 'Open Library could not be read.' : 'Open Library has no entry for it.'} ${NO_PROOF}` };
}

async function vin(code: string): Promise<Finding> {
  const ok = vinCheck(code) === code[8];
  const q = await lookup(readJson(`https://vpic.nhtsa.dot.gov/api/vehicles/decodevinvalues/${code}?format=json`, 600_000, (b) => {
    const r = b.Results?.[0] ?? {};
    return { name: [r.ModelYear, r.Make, r.Model].filter(Boolean).join(' '), plant: String(r.PlantCountry ?? '') };
  }));
  const american = /^[1-5]/.test(code);
  return { kind: 'vehicle number (VIN)', code, source: 'NHTSA vPIC and the VIN check digit rule', product: q.found?.name || null, verdict: ok ? 'valid_number' : american ? 'invalid_number' : 'undetermined',
    text: `Vehicle number ${code}: the check digit in position 9 is ${ok ? 'correct' : `${code[8]}, but the rule gives ${vinCheck(code)}. ${american ? 'Vehicles built for North America must follow the rule, so this number is mistyped or altered' : 'Makers outside North America do not have to follow the rule, so that alone proves nothing'}`} (the weighted sum of the 17 places is ${vinSum(code)}, and ${vinSum(code)} mod 11 leaves ${vinSum(code) % 11}${vinSum(code) % 11 === 10 ? ', which is written X' : ''}). ${q.found?.name ? `The US registry (NHTSA) decodes it as ${q.found.name}${q.found.plant ? `, built in ${q.found.plant}` : ''}.` : q.down ? 'The US registry (NHTSA) could not be read.' : 'The US registry (NHTSA) does not decode it.'} A number can be copied to another car, so compare it with the title and the plate on the car.` };
}

function imei(code: string): Finding {
  if (/\D/.test(code)) return { kind: 'IMEI', code, source: 'IMEI format', verdict: 'invalid_number', text: `${code} is not an IMEI: an IMEI has 15 digits and no letters.` };
  if (code.length !== 15) return { kind: 'IMEI', code, source: 'IMEI format', verdict: code.length === 14 || code.length === 16 ? 'undetermined' : 'invalid_number',
    text: code.length === 14 ? `${code} is an IMEI without its check digit, so it cannot be checked. Send all 15 digits.` : code.length === 16 ? `${code} has 16 digits, which is the IMEISV form. It has no check digit, so it cannot be checked. Send the 15-digit IMEI.` : `${code} is not an IMEI: an IMEI has 15 digits, and this has ${code.length}.` };
  const ok = luhn(code);
  return { kind: 'IMEI', code, source: 'Luhn check digit rule', verdict: ok ? 'valid_number' : 'invalid_number',
    text: ok ? `IMEI ${code} is well formed: its check digit is correct. The device model registry (GSMA) is not public, so the model is not confirmed here. Dial *#06# on the phone and compare, then check the number with the maker. Fake phones often reuse a real IMEI.` : `IMEI ${code} is not valid: its check digit is wrong. If the first 14 digits are right, the last one must be ${[...'0123456789'].find((d) => luhn(code.slice(0, 14) + d))}, and not ${code[14]}. As it stands, no maker can have issued it.` };
}

/** The spellings that one US drug number can have in the FDA list. Pharmacies write 11 digits (5-4-2) and add one zero, the list has 10. */
export function ndcForms(code: string): string[] {
  const [a, b, c] = code.split('-');
  if (a.length !== 5 || b.length !== 4 || c?.length !== 2) return [code];
  return [...(a[0] === '0' ? [`${a.slice(1)}-${b}-${c}`] : []), ...(b[0] === '0' ? [`${a}-${b.slice(1)}-${c}`] : []), ...(c[0] === '0' ? [`${a}-${b}-${c.slice(1)}`] : [])];
}

/** The number on a US medicine pack. The FDA publishes the whole list. */
async function ndc(code: string): Promise<Finding> {
  const base = { kind: 'US drug number (NDC)', code, source: 'FDA National Drug Code Directory, through openFDA' }, forms = ndcForms(code), field = code.split('-').length === 3 ? 'packaging.package_ndc' : 'product_ndc';
  const q = forms.length ? await lookup(readJson(`https://api.fda.gov/drug/ndc.json?search=${forms.map((f) => `${field}:%22${f}%22`).join('+')}&limit=5`, 600_000, (b) => (b.results as any[]).map((x) => ({
    name: String(x.brand_name || x.generic_name || ''), generic: String(x.generic_name || ''), by: String(x.labeler_name || ''), form: String(x.dosage_form || '').toLowerCase(), packs: (x.packaging ?? []).filter((k: any) => forms.includes(k.package_ndc)).map((k: any) => String(k.description ?? '')) as string[], ends: String(x.listing_expiration_date || '') })))) : { found: null, down: false };
  if (q.down) throw new UpstreamError('openFDA could not be read');
  const many = q.found ?? [], x = many[0];
  if (!x) return { ...base, verdict: 'undetermined', text: `US drug number ${code} is not in the current drug list of the FDA. That is a warning, but not proof of a fake: the list leaves out products that are no longer sold, and some that were never listed. Do not use the medicine before a pharmacist or the maker has confirmed it.` };
  if (many.length > 1 || x.packs.length > 1) return { ...base, verdict: 'undetermined', text: `US drug number ${code} fits more than one entry in the drug list of the FDA: ${many.slice(0, 3).map((m) => `${m.name} (${m.by})`).join('; ')}. Send it with its hyphens as printed on the pack.` };
  const old = /^\d{8}$/.test(x.ends) && x.ends < new Date().toISOString().slice(0, 10).replace(/-/g, '');
  return { ...base, verdict: 'valid_number', product: x.name, brand: x.by,
    text: `US drug number ${code} is a real listing: the FDA list has it as ${x.name}${x.generic && x.generic.toLowerCase() !== x.name.toLowerCase() ? ` (${x.generic})` : ''}${x.form ? `, ${x.form}` : ''}, by ${x.by}${x.packs[0] ? `, packed as ${x.packs[0]}` : ''}.${old ? ' The listing has run out.' : ''} If your pack shows another product, the number does not belong to it. The company in the list can be the seller and not the factory. A listing is not an approval by the FDA, and a copy can carry the same number, so this does not prove that this pack is genuine. Compare the lot number and the seal, and ask a pharmacist or the maker.` };
}

/** Pages where a maker lets anyone look up a serial number. */
const OFFICIAL: [RegExp, string, string][] = [
  [/apple|iphone|ipad|macbook|airpods/i, 'Apple', 'checkcoverage.apple.com'],
  [/\bhp\b|hewlett/i, 'HP', 'support.hp.com/us-en/check-warranty'],
  [/lenovo|thinkpad/i, 'Lenovo', 'pcsupport.lenovo.com/us/en/warranty-lookup'],
  [/\bdell\b|alienware/i, 'Dell', 'dell.com/support'],
];

function serial(code: string, brand: string): Finding {
  const maker = OFFICIAL.find(([re]) => re.test(brand));
  return { kind: 'serial number', code, source: 'none', verdict: 'undetermined',
    text: `Serial number ${code}${brand ? ` (${brand})` : ''} cannot be confirmed as genuine from public data. ${maker ? `${maker[1]} answers this itself: enter the serial at ${maker[2]}, and compare the model and purchase date it shows with the item.` : `Serial numbers are kept in the private registry of the maker, and no open registry holds them. Ask the maker or an authorized dealer, and send a photo of the label.`} A page that shows the right model still does not exclude a copy with a stolen serial.` };
}

// ---------------------------------------------------------------- Telegram collectibles on TON

/** "Plush Pepe #1", "PlushPepe-1" and t.me/nft/PlushPepe-1 are the same gift. */
export function parseGift(text: string): { slug: string; id: number } | null {
  const t = text.trim().replace(/^(https?:\/\/)?(t\.me\/nft|telegram\.me\/nft|fragment\.com\/gift|nft\.fragment\.com\/gift)\//i, '').replace(/\.json$|[?#].*$/i, (m) => (/^#\s*\d/.test(m) ? m : ''));
  const m = /^(.*?[a-z’'].*?)[\s-]*(?:#|no\.?|-|\s)\s*(\d{1,7})$/i.exec(t);
  if (!m) return null;
  const word = m[1].toLowerCase().replace(/\b(telegram|gift|nft)\b/g, '').replace(/[^a-z0-9]/g, '');
  const slug = [word, word.replace(/s$/, '')].find((w) => GIFTS[w]);
  return slug ? { slug, id: Number(m[2]) } : null;
}

type Traits = { name: string; traits: string } | null;
/** Only the look of the gift is kept. The same file also names the person who first received it. */
const traits = (slug: string, id: number) => lookup<Traits>(readJson(`https://nft.fragment.com/gift/${slug}-${id}.json`, 600_000, (b) => {
  if (!same(b.name, slug, id)) throw new UpstreamError('nft.fragment.com returned another item');
  const look = (b.attributes ?? []).filter((a: any) => /^(model|backdrop|symbol)$/i.test(a.trait_type));
  return { name: String(b.name), traits: look.map((a: any) => `${String(a.trait_type).toLowerCase()} ${a.value}`).join(', ') };
}));

const same = (name: unknown, slug: string, id: number) => String(name ?? '').replace(/&#(\d{1,6});/g, (_, n) => String.fromCodePoint(Number(n))).toLowerCase().replace(/[^a-z0-9#]/g, '') === `${slug}#${id}`;
/** Fragment has no record of a gift that never left Telegram, but Telegram's own page has. Only its title is read, because the page names the owner. */
const page = (slug: string, id: number) => lookup(read(`https://t.me/nft/${slug}-${id}`, 600_000, async (res) => {
  const title = /<meta property="og:title" content="([^"]*)"/.exec(await res.text())?.[1];
  return giftPage(title, slug, id);
}));
/** Telegram shows its home page for a gift number that does not exist. Any other title proves nothing. */
export function giftPage(title: string | undefined, slug: string, id: number): boolean {
  if (same(title, slug, id)) return true;
  if (/^Telegram\b/.test(title ?? '')) return false;
  throw new UpstreamError('t.me returned another kind of page');
}

async function gift(slug: string, id: number): Promise<Finding> {
  const code = `${slug}-${id}`;
  const collection = GIFTS[slug];
  const [meta, item] = await Promise.all([traits(slug, id), withTon(async (ton) => {
    const at = (await ton.call(parseTonAddress(collection), 'get_nft_address_by_index', [{ type: 'int', value: category(code) }])).readAddress();
    const active = await ton.isActive(at);
    return { at: at.toString(), active, nft: active ? await readNft(ton, at) : null, block: ton.block.seqno };
  })]);
  const state = item.active ? 'holds a contract that reports no issued item' : 'is not active';
  const base = { kind: 'Telegram gift', code, collection, item_contract: item.at, block: item.block, source: 'Telegram gift collection contract on TON, nft.fragment.com and t.me' };
  const look = meta.found ? `${meta.found.name}${meta.found.traits ? ` (${meta.found.traits})` : ''}` : code;
  if (item.nft?.minted) return { ...base, verdict: 'genuine', owner: item.nft.owner, product: meta.found?.name ?? null,
    text: `${look} is a genuine Telegram gift. Telegram's own collection contract ${collection} gives ${item.at} as the address of number ${id}, and that contract is live. The holder is ${item.nft.owner ?? 'not set'}. A copy can show the same picture and name, so compare the address before you buy.` };
  const known = meta.found ? null : await page(slug, id);
  if (meta.found || known?.found) return { ...base, verdict: 'genuine', owner: null, product: meta.found?.name ?? null,
    text: `${look} is a gift that Telegram issued, but it is not on the blockchain now: its contract address ${item.at} ${state}. The gift itself is real, and it exists only inside Telegram. So an NFT that is offered under this name on TON today is not this gift. If the owner moves it to TON, it will be at that address.` };
  if (meta.down || known?.down) return { ...base, verdict: 'undetermined', text: `No issued item exists for ${code} in Telegram's collection on TON, and ${known?.down ? "Telegram's page for it" : 'the Fragment record'} could not be read, so it is not known if the gift exists inside Telegram.` };
  return { ...base, verdict: 'not_genuine', text: `Telegram has no gift ${code}. The collection is real, but neither Telegram's own page nor Fragment knows this number, and its contract address ${state} on TON.` };
}

const TON_NAMES = Address.parse('EQC3dNlesgVD8YbAazcauIrXBPfiVhMMr5YYk2in0Mtsz0Bz');

type Nft = { minted: boolean; index: bigint; collection: Address | null; owner: string | null };

async function readNft(ton: Ton, at: Address): Promise<Nft | null> {
  const d = await maybe(ton.call(at, 'get_nft_data', []));
  if (!d) return null;
  try {
    const minted = d.readBigNumber() !== 0n;
    const index = d.readBigNumber();
    const collection = address(d.pop());
    return { minted, index, collection: collection ? parseTonAddress(collection) : null, owner: address(d.pop()) };
  } catch {
    return null; // the method has the right name but another shape, so this is not a standard NFT
  }
}

/** Names of the collections that Telegram or the TON DNS runs. */
function official(at: Address): { slug: string | null; name: string } | null {
  if (at.equals(USERNAMES)) return { slug: null, name: 'Telegram usernames' };
  if (at.equals(TON_NAMES)) return { slug: null, name: '.ton names' };
  if (at.equals(NUMBERS)) return { slug: null, name: 'anonymous Telegram numbers' };
  const slug = Object.entries(GIFTS).find(([, a]) => parseTonAddress(a).equals(at))?.[0];
  return slug ? { slug, name: `Telegram gifts "${slug}"` } : null;
}

const text = (c: Cell): string | null => {
  try {
    const s = c.beginParse();
    if (s.remainingBits >= 8 && s.preloadUint(8) === 1) s.skip(8);
    const t = s.loadStringTail();
    return /^(https?|ipfs|tonstorage):\/\/[\x21-\x7e]{4,200}$/.test(t) ? t : null;
  } catch {
    return null;
  }
};

/** "@news", "+888...", "foundation.ton" or "Telegram gift plushpepe-1" when an official collection confirms the item. */
export async function officialItem(ton: Ton, at: Address): Promise<string | null> {
  const nft = (await ton.isActive(at)) ? await readNft(ton, at) : null;
  const who = nft?.collection && official(nft.collection);
  if (!nft?.minted || !who) return null;
  const real = await maybe(ton.call(nft.collection!, 'get_nft_address_by_index', [{ type: 'int', value: nft.index }]));
  if (!real?.readAddress().equals(at)) return null;
  const isTon = nft.collection!.equals(TON_NAMES);
  const raw = (await maybe(ton.call(at, isTon ? 'get_domain' : 'get_telemint_token_name', [])))?.pop();
  if (!raw || raw.type === 'int' || !('cell' in raw)) return who.name;
  const label = raw.cell.beginParse().loadStringTail();
  return isTon ? `${label}.ton` : who.slug ? `Telegram gift ${label}` : nft.collection!.equals(NUMBERS) ? `+${label}` : `@${label}`;
}

/** What the contracts at an address say. `asTelegram` is true when the item is offered as a Telegram collectible. */
export async function inspect(ton: Ton, at: Address, asTelegram: boolean): Promise<Finding> {
  const shown = at.toString();
  const base = { code: shown, block: ton.block.seqno, source: 'NFT and collection contracts on TON, read from a liteserver' };
  const self = official(at);
  if (self) return { ...base, kind: 'NFT collection', verdict: 'genuine', text: `${shown} is the genuine collection contract for ${self.name}. Only items whose address this contract confirms are real.` };
  if (!(await ton.isActive(at))) return { ...base, kind: 'TON address', verdict: 'undetermined', text: `${shown} has no contract on TON, so there is no NFT at this address.` };
  const nft = await readNft(ton, at);
  if (!nft) {
    const c = await maybe(ton.call(at, 'get_collection_data', []));
    if (!c) return { ...base, kind: 'TON contract', verdict: 'undetermined', text: `${shown} is a contract on TON, but it is neither an NFT nor an NFT collection.` };
    c.skip(1);
    const content = c.pop();
    const link = content.type === 'cell' ? text(content.cell) : null;
    return { ...base, kind: 'NFT collection', verdict: asTelegram ? 'not_genuine' : 'undetermined', text: `${shown} is an NFT collection, but it is not one of the ${Object.keys(GIFTS).length} Telegram gift collections, nor the collection of Telegram usernames or +888 numbers known here (list read on 2026-12-28).${link ? ` Its data comes from ${link}.` : ''} If it is sold as a Telegram collectible, it is a copy, unless Telegram released it after that date. As an independent collection it can be a real work of its own creator: compare this address with the one the creator publishes.` };
  }
  const home = nft.collection;
  if (!home) return { ...base, kind: 'NFT', verdict: 'undetermined', owner: nft.owner, text: `${shown} is a single NFT that names no collection. It is not a Telegram collectible, because those always belong to one of Telegram's collections.` };
  const real = await maybe(ton.call(home, 'get_nft_address_by_index', [{ type: 'int', value: nft.index }]));
  const given = real?.remaining ? real.pop() : null;
  const said = given ? address(given) : null;
  const member = said !== null && parseTonAddress(said).equals(at);
  const who = official(home);
  const claim = who ? who.name : `the collection ${home.toString()}`;
  if (!said) return { ...base, kind: 'NFT', verdict: 'undetermined', collection: home.toString(), owner: nft.owner, text: `${shown} says that it belongs to ${claim}, but that contract does not answer the standard question for the address of its items, so the claim cannot be confirmed.` };
  if (!member) return { ...base, kind: 'NFT', verdict: 'not_genuine', collection: home.toString(), owner: nft.owner, text: `${shown} is counterfeit. It says that it belongs to ${claim}, but that collection gives another address for its number. An NFT contract can claim any collection. Only the collection can confirm it, and here it does not.` };
  if (!who) return { ...base, kind: 'NFT', verdict: asTelegram ? 'not_genuine' : 'undetermined', collection: home.toString(), owner: nft.owner, text: `${shown} is a real member of the collection ${home.toString()}: the collection confirms its address. That collection is not one of Telegram's, so it is not a Telegram gift, username or +888 number. Compare the collection address with the one its creator publishes.` };
  // Anyone can place the empty contract at its official address before the collection issues the item.
  if (!nft.minted) return { ...base, kind: 'NFT', verdict: 'not_genuine', collection: home.toString(), owner: null, text: `${shown} is the address that ${who.name} would use for this item, but the item was never issued: the contract there is empty and has no owner. Nobody can sell it.` };
  const named = await maybe(ton.call(at, 'get_telemint_token_name', []));
  const raw = named?.pop();
  const label = raw && raw.type !== 'int' && 'cell' in raw ? raw.cell.beginParse().loadStringTail() : null;
  const g = who.slug && label ? /^(.*)-(\d+)$/.exec(label) : null;
  const meta = g ? await traits(g[1], Number(g[2])) : null;
  return { ...base, kind: who.slug ? 'Telegram gift' : 'collectible name', verdict: 'genuine', collection: home.toString(), owner: nft.owner, product: meta?.found?.name ?? label,
    text: `${shown} is genuine: ${meta?.found ? `${meta.found.name}${meta.found.traits ? ` (${meta.found.traits})` : ''}` : label ?? 'an item'} from ${who.name}. The NFT names the official collection ${home.toString()}, and that collection confirms this exact address. The holder is ${nft.owner ?? 'not set'}.` };
}

async function name(input: string): Promise<Finding> {
  const n = parseName(input)!;
  return withTon(async (ton) => {
    const i = await readName(ton, n);
    const d = describeName(n, i, Date.now() / 1000);
    if (n.kind !== 'number' && n.label.includes('.')) return { kind: 'subdomain', code: n.shown, verdict: 'undetermined', owner: null, item_contract: i.address, block: ton.block.seqno, source: 'Fragment and TON DNS contracts, read from a liteserver', text: `${n.shown} is a subdomain. It has no NFT of its own: the owner of the parent name controls it. ${d.text}` };
    return { kind: n.kind === 'number' ? 'anonymous Telegram number' : n.kind === 'ton' ? '.ton name' : 'Telegram username', code: n.shown, verdict: i.minted ? 'genuine' : 'not_genuine', owner: d.owner, item_contract: i.address, block: ton.block.seqno, source: 'Fragment and TON DNS contracts, read from a liteserver',
      text: `${d.text}${i.minted ? ` The genuine NFT is at ${i.address}. An NFT with this name at any other address is a copy.` : ' An NFT that is sold with this name is not genuine.'}` };
  });
}

// ---------------------------------------------------------------- which kind of code is it

export type Code = { kind: 'gtin' | 'ndc' | 'isbn' | 'vin' | 'imei' | 'serial' | 'gift' | 'name' | 'contract'; code: string };

/** Sort one written code into its kind. A label such as "GTIN" or "IMEI" decides when the digits fit more than one. */
export function classify(input: string): Code | null {
  const t = input.trim().replace(/^["'“”]+|["'“”.?]+$/g, '');
  if (!t) return null;
  const drug = /^(?:.*\bNDC\b[\s:#]*(?:(?:no|number|code)\b\.?[\s:#]*)?)?(\d{4,5}-\d{3,4}(-\d{1,2})?)$/i.exec(t);
  if (drug && (drug[2] || /\bNDC\b/i.test(t))) return { kind: 'ndc', code: drug[1] };
  const plain = /\bNDC\b\D*(\d{5})(\d{4})(\d{2})$/i.exec(t);
  if (plain) return { kind: 'ndc', code: plain.slice(1).join('-') };
  const label = /\b(gtin|upc|ean|barcode|isbn|imei|vin|serial|s\/n|sn)\b/i.exec(t)?.[1].toLowerCase();
  const bare = t.replace(/\b(gtin|upc|ean|isbn)(-?(8|10|12|13|14|a))?(?=[\s:#])/gi, '').replace(/\b(barcode|imei|vin|serial|s\/n|sn|number|no|code|is|the|a)\b\.?/gi, ' ').replace(/^[\s:#]+|[\s:#]+$/g, '').trim();
  if (findTonAddress(t)) return { kind: 'contract', code: findTonAddress(t)! };
  if (parseGift(t)) return { kind: 'gift', code: t };
  if (!['serial', 's/n', 'sn', 'imei', 'gtin', 'upc', 'ean', 'barcode', 'isbn'].includes(label ?? '') && parseName(t)) return { kind: 'name', code: t };
  const tight = bare.replace(/[\s-]/g, '').toUpperCase();
  if (label === 'serial' || label === 's/n' || label === 'sn') return bare ? { kind: 'serial', code: bare } : null;
  if (label === 'imei' && /^[\dX]{8,20}$/.test(tight)) return { kind: 'imei', code: tight };
  if (/^\d{9}[\dX]$/.test(tight) && (label === 'isbn' || isbn10Check(tight) === tight[9])) return { kind: 'isbn', code: tight };
  if (/^(978\d|979[1-9])\d{9}$/.test(tight)) return { kind: 'isbn', code: tight };
  if (/^\d{15}$/.test(tight)) return { kind: 'imei', code: tight };
  if (/^(\d{8}|\d{12,14})$/.test(tight)) return { kind: 'gtin', code: tight };
  if (/^[A-HJ-NPR-Z0-9]{17}$/.test(tight) && /[A-Z]/.test(tight) && /\d/.test(tight)) return { kind: 'vin', code: tight };
  return /\d/.test(bare) && bare.length <= 60 ? { kind: 'serial', code: bare } : null;
}

/** The code inside a product text, or nothing. Texts are such as "Apple iPhone 15, serial C39XK0ABCD" or "Barilla spaghetti 8076809513753". */
export function codeIn(product: string): string {
  const t = product.trim();
  const whole = classify(t);
  if (whole && whole.kind !== 'serial') return t;
  const said = /\b(?:serial(?: number| no\.?)?|s\/n|sn)\s*[:#]?\s*(?:is\s+)?([A-Z0-9][A-Z0-9-]{3,29})\b/i.exec(t)?.[1];
  if (said && (/\d/.test(said) || /^[A-Z-]{5,}$/.test(said))) return `serial ${said}`;
  const drug = [...new Set(t.match(/(?<![\w-])\d{4,5}-\d{3,4}-\d{1,2}(?![\w-])/g) ?? [])];
  if (drug.length) return drug.join(', ');
  const found = [...new Set([...(t.match(/\b\d(?:[ -]?\d){7,14}\b|\b\d(?:-?\d){8}-?X\b/g) ?? []), ...(t.match(/\b[A-HJ-NPR-Z0-9]{17}\b/g) ?? []), ...(t.match(/(?:https?:\/\/)?t\.me\/\S+|(?:^|\s)@\w{4,32}|\+888[\d ]{4,15}/g) ?? [])]
    .map((x) => x.trim()).filter((x) => { const k = classify(x)?.kind; return k && k !== 'serial'; }))];
  if (found.length) return found.join(', ');
  // One word with digits can be a code by itself. A name such as "iPhone 15" is not one.
  if (whole && !/\s/.test(t)) return t;
  return '';
}

/** A description without a code. That is a common question, and "it cannot be known from this" is its true answer. */
export function unproven(product: string): Answer {
  const medicine = /\b(\d+\s*(mg|mcg|ml|iu)\b|tablets?|capsules?|suspension|syrup|vaccine|injection|medicines?|drugs?)/i.test(product);
  const paper = /\b(certificate|card|receipt|papers?|box|hologram|seal|label|qr)\b/i.test(product);
  return { verdict: 'undetermined', authentic: null, not_checked: 1, product: product.trim().slice(0, 200), items: [], source: 'none: the request holds no code that a registry could confirm', as_of: new Date().toISOString(),
    answer: `Inconclusive: the request gives only a description, "${product.trim().replace(/\s+/g, ' ').slice(0, 100)}". It holds no barcode, serial number or batch number that a registry could confirm, and a text shows no packaging and no workmanship. So there is no evidence that the item is genuine, and none that it is a copy. A name, a price, a photo and a story can all be copied or invented.${paper ? ' That is also true for a certificate, a box, a receipt or a seal: they are sold together with copies.' : ''} ${medicine ? 'For a medicine, do not take it while there is a doubt. Send the pack\'s barcode, and ask a pharmacist or the medicines regulator to check the batch number and the serial number on the pack.' : 'To get further, send its barcode, ISBN, IMEI, vehicle number or serial number, or the number of a Telegram gift. Then ask the maker or an authorized dealer to confirm that number for this item.'}` };
}

export async function authentic(q: { code: string; brand: string }): Promise<Answer> {
  if (!q.code.trim()) throw new InputError('Missing "code".');
  if (q.code.length > 600) throw new InputError('"code" is too long. Send at most four codes.');
  const brand = q.brand.trim().slice(0, 60);
  const both = /^#?\d{1,7}$/.test(q.code.trim()) ? parseGift(`${brand} ${q.code.trim().replace(/^#?/, '#')}`) : null; // "Plush Pepe" and "1" sent apart
  const parts = q.code.split(/[,;\n]| and /i).filter((t) => t.trim()).map((t) => ({ t: t.trim(), c: classify(t) }));
  const codes = both ? [{ kind: 'gift' as const, code: `${both.slug}-${both.id}` }] : parts.flatMap((p) => (p.c ? [p.c] : [])).slice(0, 4);
  const left = both ? 0 : parts.length - codes.length; // never call the whole request genuine when a part of it was not checked
  if (!codes.length && !/\d{8,}/.test(q.code)) return unproven(q.code);
  if (!codes.length) throw new InputError(`"${q.code.trim().slice(0, 80)}" is not a product number, serial number, Telegram gift or TON address.`);
  const found = await Promise.allSettled(codes.map((c): Promise<Finding> | Finding => {
    if (c.kind === 'gtin') return gtin(c.code);
    if (c.kind === 'ndc') return ndc(c.code);
    if (c.kind === 'isbn') return isbn(c.code);
    if (c.kind === 'vin') return vin(c.code);
    if (c.kind === 'imei') return imei(c.code);
    if (c.kind === 'gift') { const g = parseGift(c.code)!; return gift(g.slug, g.id); }
    if (c.kind === 'name') return name(c.code);
    if (c.kind === 'contract') return withTon((ton) => inspect(ton, parseTonAddress(c.code), /telegram|fragment|\bgifts?\b/i.test(`${brand} ${q.code}`)));
    return serial(c.code, brand);
  }));
  const good = found.flatMap((f) => (f.status === 'fulfilled' ? [f.value] : []));
  if (!good.length) throw (found[0] as PromiseRejectedResult).reason;
  if (good.length < found.length) throw new UpstreamError('one of the codes could not be checked');
  const worst = (['not_genuine', 'invalid_number', 'undetermined', 'valid_number', 'genuine'] as const).find((v) => good.some((g) => g.verdict === v))!;
  const as_of = new Date().toISOString();
  return { verdict: left && (worst === 'genuine' || worst === 'valid_number') ? 'undetermined' : worst, not_checked: left, product: good.map((g) => `${g.kind} ${g.code}`).join(', ').slice(0, 200), authentic: worst === 'genuine' ? (left ? null : true) : worst === 'not_genuine' ? false : null, items: good.map(({ text: _, ...rest }) => rest), source: [...new Set(good.map((g) => g.source))].join('; '), as_of,
    // A typing error and a copy give the same wrong number, so the number says nothing certain about the item.
    answer: good.map((g) => g.text).join(' ') + (good.some((g) => g.verdict === 'invalid_number') ? ' This is about the number and not yet about the item: read the number again from the item itself. '+(good.filter((g) => g.verdict === 'invalid_number').every((g) => /^ISB/.test(g.kind)) ? 'One wrong digit when typing is the usual cause, and it is enough to make an import fail. It is no proof of a false book.' : 'If it is printed there like this, that is a strong sign of a copy.') : '') + (left ? ` ${left} part${left > 1 ? 's' : ''} of the request ${left > 1 ? 'were' : 'was'} not checked${left > 1 || codes.length === 4 ? ': send at most four codes, each written in full' : ', because no code was found in it'}.` : '') };
}

/** The ISBN-10 of an ISBN-13 that starts with 978: nine digits and a new check digit. */
function tenOf(code: string): string { const d = code.slice(3, 12), sum = [...d].reduce((n, x, i) => n + Number(x) * (10 - i), 0), c = (11 - (sum % 11)) % 11; return d + (c === 10 ? 'X' : c); }
