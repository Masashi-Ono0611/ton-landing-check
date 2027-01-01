import { InputError, UpstreamError, clean, type Answer } from './errors.ts';
import { grabJson, grabWiki, plain, list } from './get.ts';
import { countryOf, stateOf } from './place.ts';

type Address = { addressLines: string[]; city: string | null; region: string | null; country: string; postalCode: string | null };
export type Lei = { attributes: { lei: string; entity: { category?: string | null; legalName: { name: string }; otherNames: { name: string }[]; transliteratedOtherNames: { name: string }[]; legalAddress: Address; headquartersAddress?: Address | null; registeredAs: string | null; jurisdiction: string | null; status: string; creationDate: string | null; expiration: { date: string | null; reason: string | null }; successorEntity: { name: string | null } }; registration: { status: string; lastUpdateDate: string; nextRenewalDate: string | null; corroborationLevel: string } } };

/** One legal form in its ways of writing: "S.à r.l.", "S.a.r.l." and "SARL"; "S. A." and "SA". */
const dots = (s: string) => s.replace(/(?<![\p{L}\p{N}])s\.?\s?[àa]\.?\s?r\.?\s?l(?![\p{L}\p{N}])\.?/giu, 'SARL').replace(/(?<![\p{L}\p{N}.])(\p{L})\.\s?(\p{L})\.(?:\s?(\p{L})\.)?(?![\p{L}\p{N}])/gu, '$1$2$3').replace(/soci[ée]t[ée] [àa] responsabilit[ée] limit[ée]e/gi, 'SARL');
const LONG = / (aktiengesellschaft|gesellschaft mit beschrankter haftung|kommanditgesellschaft|societe anonyme|societe par actions simplifiee|sociedad anonima|societa per azioni|naamloze vennootschap|besloten vennootschap|public limited company|limited liability company|limited partnership|aktiebolag|aktieselskab|kabushiki kaisha)\b/g;
const FORMS = new Set('the inc incorporated corp corporation co company ltd limited plc llc lp llp gmbh ag kg sa sas sarl bv nv spa srl ab as asa oy oyj kk se pty aps sro kgaa'.split(' '));
/** A name without its legal form, so "Tesla" fits "TESLA, INC." and not "Tesla Engineering Inc". */
export const core = (s: string) => { const w = plain(dots(s).replace(/\b(\w)\.(?=\w\b)/g, '$1').replace(/&/g, ' and ')).replace(LONG, '').split(' '); const k = w.filter((x) => !FORMS.has(x)); return (k.length ? k : w).join(' '); };
/** The legal form in its short spelling, or '' when the name has none. */
const SAME: [RegExp, string][] = [[/\baktiengesellschaft\b/g, 'ag'], [/\bgesellschaft mit beschrankter haftung\b/g, 'gmbh'], [/\bincorporated\b/g, 'inc'], [/\bcorporation\b/g, 'corp'], [/\bpublic limited company\b/g, 'plc'], [/\blimited liability company\b/g, 'llc'], [/\blimited partnership\b/g, 'lp'], [/\blimited\b/g, 'ltd'], [/\bsociete anonyme\b/g, 'sa'], [/\bsociete par actions simplifiee\b/g, 'sas'], [/\bsociedad anonima\b/g, 'sa'], [/\bsocieta per azioni\b/g, 'spa'], [/\bkommanditgesellschaft\b/g, 'kg'], [/\baktieselskab\b/g, 'as'], [/\bkabushiki kaisha\b/g, 'kk'], [/\bnaamloze vennootschap\b/g, 'nv'], [/\bbesloten vennootschap\b/g, 'bv'], [/\baktiebolag\b/g, 'ab']];
/** The whole name with its legal form in the short spelling: "Siemens AG" is "Siemens Aktiengesellschaft". */
export const whole = (s: string) => { let t = plain(dots(s).replace(/\b(\w)\.(?=\w\b)/g, '$1').replace(/&/g, ' and ')); for (const [r, x] of SAME) t = t.replace(r, x); return t; };
const form = (s: string) => { const t = whole(s); return t.split(' ').filter((w) => FORMS.has(w) && !['the', 'co', 'company'].includes(w)).join(' '); };
/** Both names have a legal form, and the forms are not the same: Acme GmbH is not Acme AG. */
const differ = (a: string, b: string) => !!form(a) && !!form(b) && form(a) !== form(b);
export const address = (a: Address) => clean([...a.addressLines, a.city, a.postalCode, a.region, a.country].filter(Boolean).join(', '), 200);
const DEAD = ['DUPLICATE', 'ANNULLED', 'CANCELLED'];
const URL_ = 'https://api.gleif.org/api/v1/lei-records';

const SPELL: [RegExp, string][] = [[/\bag\b\.?$/i, 'Aktiengesellschaft'], [/\bgmbh$/i, 'Gesellschaft mit beschränkter Haftung'], [/\bplc$/i, 'Public Limited Company'], [/\bab$/i, 'Aktiebolag'], [/\bs\.?a\.?$/i, 'Société Anonyme'], [/\bn\.?v\.?$/i, 'Naamloze Vennootschap']];
/** One search finds only the spelling that it gets, so this asks for the short form, the long form and the bare name. */
export async function companies(name: string, country: string | null): Promise<{ rows: Lei[]; cut: boolean }> {
  const long = SPELL.find(([r]) => r.test(name));
  const asks = new Set([`entity.names|${name}`, `entity.legalName|${name}`, `entity.names|${core(name)}`, ...(long ? [`entity.legalName|${core(name)}`] : []), ...(long ? [`entity.legalName|${name.replace(long[0], long[1])}`] : [])]);
  let cut = false;
  const lists = await Promise.all([...asks].map(async (a) => {
    const [field, value] = [a.slice(0, a.indexOf('|')), a.slice(a.indexOf('|') + 1)];
    const q = new URLSearchParams({ [`filter[${field}]`]: value, 'page[size]': '200' });
    if (country) q.set('filter[entity.legalAddress.country]', country);
    const r = await grabJson<{ data: Lei[]; meta?: { pagination?: { total: number } } }>(`${URL_}?${q}`, { headers: { accept: 'application/vnd.api+json' } });
    if (!Array.isArray(r?.data)) throw new UpstreamError('GLEIF: no list');
    if ((r.meta?.pagination?.total ?? 0) > r.data.length) cut = true;
    return r.data;
  }));
  const rows = [...new Map(lists.flat().map((x) => [x.attributes.lei, x])).values()].filter((x) => !DEAD.includes(x.attributes.registration.status) && (!country || !x.attributes.entity.jurisdiction || x.attributes.entity.jurisdiction.slice(0, 2) === country));
  return { rows, cut };
}

type Claims = { entities?: Record<string, { claims?: { P1278?: { rank?: string; mainsnak?: { datavalue?: { value?: string } } }[] } }> };
/** The LEI that Wikidata (CC0) gives for a well-known name. It counts only when one single item has exactly this name, as its label or as an alias. */
async function known(name: string): Promise<string | null> {
  const api = 'https://www.wikidata.org/w/api.php?format=json&';
  const s = await grabWiki<{ 'search-continue'?: number; search?: { id: string; match?: { text?: string } }[] }>(`${api}${new URLSearchParams({ action: 'wbsearchentities', search: name, language: 'en', type: 'item', limit: '50' })}`);
  if (!Array.isArray(s?.search)) throw new UpstreamError('Wikidata: no list');
  const ids = [...new Set(s.search.filter((x) => /^Q\d+$/.test(x.id) && whole(x.match?.text ?? '') === whole(name)).map((x) => x.id))];
  // Another item with this name can be on the next page.
  if (ids.length !== 1 || s['search-continue'] !== undefined) return null;
  const e = await grabWiki<Claims>(`${api}${new URLSearchParams({ action: 'wbgetentities', ids: ids.join('|'), props: 'claims' })}`);
  const fit = ids.flatMap((id) => (e?.entities?.[id]?.claims?.P1278 ?? []).filter((c) => c.rank !== 'deprecated').map((c) => c.mainsnak?.datavalue?.value ?? '').filter((v) => /^[A-Z0-9]{18}\d{2}$/.test(v)));
  return new Set(fit).size === 1 ? fit[0] : null;
}

/** "Company number 00445790": the number of a national register. */
export const numberOfCompany = (s: string): string | null => /\b(?:company|registration|registered|register|companies house)\s+(?:number|no\.?|nr\.?|#)\s*:?\s*([A-Z]{0,3}\s?\d{5,10})\b/i.exec(s)?.[1]?.replace(/\s/g, '').toUpperCase() ?? null;
export async function byNumber(number: string, country: string | null): Promise<Answer> {
  const d = await grabJson<{ data: Lei[] }>(`${URL_}?filter[entity.registeredAs]=${encodeURIComponent(number)}${country ? `&filter[entity.legalAddress.country]=${country}` : ''}&page[size]=50`), as_of = new Date().toISOString();
  if (!d) throw new UpstreamError('The register of LEIs did not answer.');
  const rows = d.data.filter((r) => r.attributes.entity.registeredAs?.toUpperCase() === number && (!country || r.attributes.entity.legalAddress.country === country));
  if (rows.length === 1) { const a = await registry({ company: rows[0]!.attributes.lei, jurisdiction: '' }); return { ...a, answer: `Company number ${number} is ${clean(rows[0]!.attributes.entity.legalName.name, 100)}. ${a.answer}` }; }
  return { status: rows.length ? 'several' : 'not_found', source: 'GLEIF', as_of, matches: rows.slice(0, 5).map((r) => ({ name: clean(r.attributes.entity.legalName.name, 100), country: r.attributes.entity.legalAddress.country, lei: r.attributes.lei })), answer: rows.length ? `The number ${number} belongs to ${rows.length} companies in different registers: ${list(rows.slice(0, 5).map((r) => `${clean(r.attributes.entity.legalName.name, 80)} (${r.attributes.entity.legalAddress.country})`))}. Name the country.` : `No company with the number ${number}${country ? ` in ${country}` : ''} has an LEI. Only companies with an LEI are in this register, and most small companies have none, so this does not say that the company does not exist. Look in the register of the country.` };
}
export async function registry(q: { company: string; jurisdiction: string }): Promise<Answer> {
  // "X AG, formerly Y AG": the old name is no part of the new one.
  let name = clean(q.company, 200).replace(/,?\s*\(?\b(?:formerly|previously|once)\s+(?:known as\s+|called\s+)?\p{Lu}[^)]*\)?\s*$/u, ''), where = clean(q.jurisdiction, 200).replace(/[?.!\s]+$/, '');
  // "Apple Inc., incorporated in Delaware, United States": the place is no part of the name, and it is the place that must fit.
  const put = /^(.{2,120}?),?\s+(?:a company\s+)?(?:incorporated|registered|organi[sz]ed|domiciled|formed|established)\s+(?:in|under the laws of)\s+(?:the\s+)?(?:state of\s+)?(\p{Lu}[\p{L} .-]{1,30}?)(?:,\s*(?:United States(?: of America)?|USA|U\.S\.A?\.?|US))?[.?!\s]*$/u.exec(name);
  if (put && (!where || where === name.replace(/[?.!\s]+$/, ''))) { name = put[1]!.trim(); where = put[2]!.trim(); }
  const nation = /^(england( (and|&) wales)?|wales|scotland|northern ireland)$/i.test(where) ? where : null;
  if (nation) where = 'United Kingdom';
  const asked = /\b(?:status|address|record|details|number|registration|entry)\s+(?:of|for)\s+(.+?)(?:\s+(?:in|on|with)\s+(.+?))?\?*$/i.exec(name);
  if (asked && /\?|^(what|give|show|find|is|look)\b/i.test(name)) { name = asked[1]; if (!where && asked[2]) where = asked[2]; }
  if (where === clean(q.company, 200).replace(/[?.!\s]+$/, '')) where = asked?.[2] ? clean(asked[2]) : ''; // the network put the same question in both
  if (where.length > 40) throw new InputError('Give only the country or US state as "jurisdiction".');
  if (!name) throw new InputError('Give "company": a legal name or an LEI.');
  const code = /\b[A-Z0-9]{18}\d{2}\b/.exec(name.toUpperCase())?.[0];
  const us = /^us[- ]?([a-z]{2})$/i.exec(where)?.[1];
  const country = us ? 'US' : countryOf(where) ?? (stateOf(where) ? 'US' : null);
  const state = us ? us.toUpperCase() : country === 'US' || !countryOf(where) ? stateOf(where) : null;
  if (where && !country) throw new InputError(`"${clean(where, 40)}" is not a country or a US state that we know.`);
  const both = /^[a-z]{2}$/i.test(where) && country !== 'US' ? stateOf(where) : null; // "CA" is Canada and California
  const base = { source: 'GLEIF, the global register of legal entity identifiers (CC0)', as_of: new Date().toISOString() };
  let hits: Lei[], cut = false, elsewhere: string[] = [];
  if (code) {
    const r = await grabJson<{ data: Lei }>(`${URL_}/${code}`);
    if (r && !r.data?.attributes) throw new UpstreamError('GLEIF: no record in the answer');
    hits = r ? [r.data] : [];
  } else {
    const [near, far] = await Promise.all([companies(name, country), both ? companies(name, 'US') : null]);
    cut = near.cut || !!far?.cut;
    const all = [...near.rows, ...(far ? far.rows.filter((x) => x.attributes.entity.jurisdiction === `US-${both}`) : [])];
    const names = (x: Lei) => [x.attributes.entity.legalName, ...x.attributes.entity.otherNames, ...x.attributes.entity.transliteratedOtherNames].map((n) => n.name);
    const legal = all.filter((x) => core(x.attributes.entity.legalName.name) === core(name));
    const named = all.filter((x) => names(x).some((n) => core(n) === core(name)));
    // Samsung Electronics has its legal name in Korean. Its English name with the same legal form says more than a GmbH of the same words.
    const full = legal.some((x) => whole(x.attributes.entity.legalName.name) === whole(name)) ? [] : named.filter((x) => !legal.includes(x) && names(x).some((n) => whole(n) === whole(name)));
    hits = full.length ? [...full, ...legal.filter((x) => !differ(name, x.attributes.entity.legalName.name))] : legal.length ? legal : named;
  }
  // "BMW AG" is a name that everybody uses, and the register has only "Bayerische Motoren Werke".
  let brand = false, unread = false;
  if (!code && hits.every((x) => differ(name, x.attributes.entity.legalName.name))) {
    const link = await known(name).catch(() => { unread = true; return null; });
    const r = link ? await grabJson<{ data: Lei }>(`${URL_}/${link}`) : null;
    if (r?.data?.attributes && !DEAD.includes(r.data.attributes.registration.status)) { hits = [r.data]; brand = true; }
  }
  // A company of another place is not the one that was asked for.
  const inside = (x: Lei) => { const j = x.attributes.entity.jurisdiction ?? ''; return (!country || j.slice(0, 2) === country || (both && j === `US-${both}`)) && (!state || j === `US-${state}` || j === 'US'); };
  elsewhere = hits.filter((x) => !inside(x)).map((x) => `${clean(x.attributes.entity.legalName.name)} (${x.attributes.entity.jurisdiction}, LEI ${x.attributes.lei})`);
  hits = hits.filter(inside);
  let exact = code ? [] : hits.filter((x) => whole(x.attributes.entity.legalName.name) === whole(name));
  // "BNP PARIBAS S.A." is the name of a branch abroad, and the company itself is "BNP PARIBAS": a branch does not stand for its company.
  const office = (x: Lei) => (x.attributes.entity as { category?: string }).category === 'BRANCH'; if (exact.length && exact.every(office) && !/\bbranch\b/i.test(q.company)) { const own = hits.filter((x) => !office(x) && core(x.attributes.entity.legalName.name) === core(name)); if (own.length) exact = own; }
  let alike = exact.length ? hits.length - exact.length : 0;
  if (exact.length) hits = exact;
  const none = { legal_name: null, registration_id: null, lei: null, active: null, jurisdiction: null, registered_address: null, incorporated: null };
  if (!hits.length && cut && !elsewhere.length) return { ...base, status: 'search_incomplete', ...none, answer: `The search for "${clean(name)}" gave more companies than we read, and none of the first ones has this name. Give the full legal name or the LEI.` };
  if (!hits.length) return { ...base, status: 'not_in_this_register', ...none, answer: `${elsewhere.length ? `Not found in ${clean(where, 40)}, but in another place: ${list(elsewhere.slice(0, 3))}. We do not take that one for yours. ` : ''}GLEIF has no record under the name "${clean(name)}"${where ? ` in ${clean(where, 40)}` : ''}. This does not show that the company does not exist: only companies that needed an LEI are in it. Look in the national register, or try the full legal name.${unread ? ' We could not look for a better known name of it at the moment.' : ''}` };
  // A branch has a record of its own under the name of its company. The question is for the company, unless it speaks of a branch.
  const heads = hits.filter((x) => x.attributes.entity.category !== 'BRANCH'), offices = heads.length === 1 && hits.length > 1 && !/\bbranch\b/i.test(q.company) ? hits.filter((x) => x !== heads[0]) : [];
  if (offices.length) hits = heads;
  // Letter for letter the name that was asked for, and no branch: the others are named in the answer by their number.
  const letters = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]/gu, ''), same_ = heads.length > 1 && !/\bbranch\b/i.test(q.company) ? heads.filter((x) => letters(x.attributes.entity.legalName.name) === letters(name)) : [];
  if (same_.length === 1) { alike += hits.length - 1; hits = same_; }
  if (hits.length > 1) {
    const some = hits.slice(0, 5).map((x) => `${clean(x.attributes.entity.legalName.name)} (${x.attributes.entity.jurisdiction}, LEI ${x.attributes.lei}, ${x.attributes.entity.category === 'BRANCH' ? 'a branch, ' : ''}${x.attributes.entity.status.toLowerCase()}, address ${address(x.attributes.entity.legalAddress)})`);
    return { ...base, status: 'several_companies', ...none, candidates: some, answer: `${hits.length} different companies fit the name "${clean(name)}": ${list(some)}${hits.length > 5 ? ' and more' : ''}. We do not pick one. Ask again with the country, the US state or the LEI.` };
  }
  const { entity: e, registration: r, lei } = hits[0].attributes;
  const other = !code && !brand && differ(name, e.legalName.name) && core(e.legalName.name) === core(name);
  if (other) return { ...base, status: 'other_legal_form', ...none, candidates: [`${clean(e.legalName.name)} (${e.jurisdiction}, LEI ${lei})`], answer: `We found ${clean(e.legalName.name, 200)} in ${e.jurisdiction} (LEI ${lei}), but its legal form is not the one in "${clean(name)}". It can be another company, so we do not say that it is yours. Ask again with this name or LEI if you meant it.` };
  const active = e.status === 'ACTIVE' ? true : e.status === 'INACTIVE' ? false : null;
  const stale = r.status === 'LAPSED';
  const latin = [...e.transliteratedOtherNames, ...e.otherNames].map((n) => clean(n.name, 200)).find((n) => /^[\x20-\x7e]+$/.test(n)) ?? null;
  const title = `${clean(e.legalName.name, 200)}${latin && !/[a-z]/i.test(e.legalName.name) ? ` (${latin})` : ''}`;
  const checked = r.lastUpdateDate.slice(0, 10);
  return {
    ...base, status: active === false ? 'inactive' : stale ? 'active_but_record_not_renewed' : active ? 'active' : 'undetermined', legal_name: clean(e.legalName.name, 200), registration_id: e.registeredAs, lei, active, jurisdiction: e.jurisdiction,
    registered_address: address(e.legalAddress), incorporated: e.creationDate?.slice(0, 10) ?? null, lei_status: r.status, record_updated: checked, next_renewal: r.nextRenewalDate?.slice(0, 10) ?? null, corroboration: r.corroborationLevel,
    answer: `${brand ? `${cut ? 'The records that we read have' : 'The register has'} no company with the exact name "${clean(name)}". Wikidata links this name to the company below. ` : code || core(e.legalName.name) === core(name) ? '' : `"${clean(name)}" is another name of this company. `}${title} is ${active === null ? 'listed without a clear status' : active ? 'listed as active' : `listed as inactive${e.expiration.date ? ` since ${e.expiration.date.slice(0, 10)}` : ''}${e.expiration.reason ? ` (${clean(e.expiration.reason).toLowerCase().replace(/_/g, ' ')})` : ''}`} in ${e.jurisdiction}${e.registeredAs ? `, company number ${e.registeredAs}` : ''}, LEI ${lei}; the state of its LEI record is ${clean(r.status, 30)}. Registered address: ${address(e.legalAddress)}.${e.headquartersAddress ? (address(e.headquartersAddress) === address(e.legalAddress) ? ' The headquarters have the same address.' : ` Headquarters: ${address(e.headquartersAddress)}.`) : ''}${offices.length ? ` The register also has ${offices.length === 1 ? 'a branch' : `${offices.length} branches`} under this name: ${list(offices.slice(0, 3).map((x) => `LEI ${x.attributes.lei}, ${address(x.attributes.entity.legalAddress)}`))}.` : ''}${e.creationDate ? ` The register gives ${e.creationDate.slice(0, 10)} as its start; after a move to another state or country this can be the date of the move.` : ''}${stale ? ` But the record was not renewed (LEI status ${clean(r.status)}): its check was due${r.nextRenewalDate ? ` on ${r.nextRenewalDate.slice(0, 10)}` : ''} and was not done, so "active" is old news.` : ` The LEI registration is ${clean(r.status).toLowerCase()}${r.status === 'ISSUED' ? ', which means that the record is kept up' : ''}${r.nextRenewalDate ? `, and its next renewal is due on ${r.nextRenewalDate.slice(0, 10)}` : ''}; it was last updated on ${checked}. That is about the record, not about the health of the company.`}${r.corroborationLevel === 'FULLY_CORROBORATED' ? '' : ' The data was not fully checked against an official register.'} "Active" means that the company exists. It does not mean that it is solvent or honest: a bankrupt company can stay listed as active.${nation ? ` The register says ${e.jurisdiction}; it does not show if that is ${nation}.` : ''}${alike ? ` ${alike} other ${alike === 1 ? 'company has' : 'companies have'} almost the same name; we took the one that fits your spelling.` : ''}${cut ? ' The search gave more results than we read, so there can be another company with this name.' : ''}`,
  };
}

const EU = 'AT BE BG CY CZ DE DK EE EL ES FI FR HR HU IE IT LT LU LV MT NL PL PT RO SE SI SK XI'.split(' ');
type Vies = { isValid: boolean; userError: string; name: string; address: string; requestDate: string };

/** The name in a request about a vendor. A whole question is no name, and must not be compared with the register as one. */
export function nameOf(text: string): string {
  const t = text.replace(/\b[A-Z]{2}(?=[0-9A-Z]*\d{2})[0-9A-Z]{6,13}\b/g, ' ').replace(/\s+/g, ' ').trim();
  if (!/\?|\b(?:verify|check|vat|valid|vendor|supplier|registered|legitimate|number|confirm|look up|validate)\b/i.test(t)) return t.replace(/^[\s,;:.-]+|[\s,;:-]+$/g, '');
  const m = /\b(?:vendor|supplier|company|belongs? to|registered to|issued to|owned by|for|of|from|does|is)\s+(?:the\s+)?["“']?((?:\p{Lu}[\p{L}\p{N}&.'-]*|&)(?:\s+(?:\p{Lu}[\p{L}\p{N}&.'-]*|&|of|de|und|and|van|der)(?=\s|$|[,?"”']))*)/u.exec(t.replace(/\b(?:VAT|LEI|EU|VIES|TIN|ID)\b/g, '|'));
  return m ? m[1]!.replace(/\s+(?:of|de|und|and|van|der|&)$/i, '').replace(/[.,]+$/, (x) => (/\b(?:Inc|Ltd|Co|Corp|S\.A|B\.V|N\.V)[.,]+$/.test(m[1]!) ? '.' : '')) : '';
}
/** The form of each number after the letters of the country, as the FAQ of VIES lists it. */
const VAT_FORMS: Record<string, [RegExp, string]> = {
  AT: [/^U\w{8}$/, '"U" and 8 characters'], BE: [/^\d{9,10}$/, '10 digits'], BG: [/^\d{9,10}$/, '9 or 10 digits'], CY: [/^\w{9}$/, '9 characters'], CZ: [/^\d{8,10}$/, '8 to 10 digits'], DE: [/^\d{9}$/, '9 digits'], DK: [/^\d{8}$/, '8 digits'], EE: [/^\d{9}$/, '9 digits'], EL: [/^\d{9}$/, '9 digits'], ES: [/^\w{9}$/, '9 characters'], FI: [/^\d{8}$/, '8 digits'], FR: [/^\w{2}\d{9}$/, '2 characters and 9 digits'], HR: [/^\d{11}$/, '11 digits'], HU: [/^\d{8}$/, '8 digits'], IE: [/^\w{8,9}$/, '8 or 9 characters'], IT: [/^\d{11}$/, '11 digits'], LT: [/^(?:\d{9}|\d{12})$/, '9 or 12 digits'], LU: [/^\d{8}$/, '8 digits'], LV: [/^\d{11}$/, '11 digits'], MT: [/^\d{8}$/, '8 digits'], NL: [/^\w{12}$/, '12 characters'], PL: [/^\d{10}$/, '10 digits'], PT: [/^\d{9}$/, '9 digits'], RO: [/^\d{2,10}$/, '2 to 10 digits'], SE: [/^\d{12}$/, '12 digits'], SI: [/^\d{8}$/, '8 digits'], SK: [/^\d{10}$/, '10 digits'],
};
export async function vendor(q: { vendor: string; vat_number: string; question?: string }): Promise<Answer> {
  const raw = clean(q.vat_number, 300).toUpperCase();
  let who = nameOf(clean(q.vendor, 300)).slice(0, 200);
  const words = raw.match(/\b(?:AT|BE|BG|CY|CZ|DE|DK|EE|EL|GR|ES|FI|FR|HR|HU|IE|IT|LT|LU|LV|MT|NL|PL|PT|RO|SE|SI|SK|XI|GB)(?=[0-9A-Z]*\d{2})[0-9A-Z]{6,13}(?![0-9A-Z/])/g) ?? [];
  if (raw.length > 22 ? new Set(words).size !== 1 : /[^0-9A-Z .-]/.test(raw)) throw new InputError('Give one VAT number with its country code and nothing else, for example IE6388047V.');
  const flat = (raw.length > 22 ? words[0]! : raw).replace(/[^0-9A-Z]/g, '');
  if (!flat) throw new InputError('Give "vat_number" with its country code, for example IE6388047V.');
  const land = flat.startsWith('GR') ? 'EL' : flat.slice(0, 2);
  const base = { vendor: who || null, vat_number: flat, source: 'VIES, the VAT register service of the European Commission', as_of: new Date().toISOString() };
  const none = { valid: null, registered_name: null, registered_address: null, name_matches: null };
  if (!EU.includes(land)) return { ...base, status: 'not_covered', ...none, answer: `${flat} is not a VAT number of an EU country or Northern Ireland${land === 'GB' ? ' (Great Britain left VIES in 2021)' : ''}. We read only VIES, so we cannot say if it is valid.` };
  const number = flat.slice(2), form = VAT_FORMS[land];
  if (form && !form[0].test(number)) return { ...base, status: 'malformed', ...none, valid: false, answer: `No: ${flat} does not have the form of a VAT number of ${land}. After "${flat.slice(0, 2)}" come ${form[1]}, and here come ${number.length} characters: "${number}". We did not ask the register, because no such number can be in it. Check it for a missing or a wrong character.` };
  if (!/^[0-9A-Z]{6,12}$/.test(number)) throw new InputError('This is too short or too long for an EU VAT number.');
  const r = await grabJson<Vies>(`https://ec.europa.eu/taxation_customs/vies/rest-api/ms/${land}/vat/${number}`, {}, 20);
  if (!r || !['VALID', 'INVALID'].includes(r.userError) || r.isValid !== (r.userError === 'VALID')) return { ...base, status: 'register_not_available', ...none, answer: `The VAT register of ${land} did not answer VIES (${clean(r?.userError ?? 'no reply', 40)}). This is not "invalid". Try again later.` };
  if (!r.isValid) return { ...base, status: 'not_valid', ...none, valid: false, answer: `VIES says that ${land}${number} is not valid for trade between EU countries today. A company can still exist and have only a national tax number. Do not pay on this number before the vendor explains it.` };
  const shown = (s: string) => { const t = clean(s.replace(/\n/g, ', '), 200); return /^[-\s]*$/.test(t) ? null : t; };
  const name = shown(r.name), place = shown(r.address);
  // "H & M Hennes & Mauritz AB": the sign in the name can cut it short. If the question holds the whole registered name, that is the name.
  if (name && q.question && !name.includes('||') && name.trim().split(/\s+/).length > 1 && ` ${clean(q.question, 1000).toLowerCase()} `.replace(/[.,?!;:"“”()]/g, ' ').replace(/\s+/g, ' ').includes(` ${name.toLowerCase().replace(/[.,]/g, ' ').replace(/\s+/g, ' ').trim()} `)) who = name;
  // Some registers give several names, joined by "||".
  const same = !name || !who ? null : name.split('||').some((n) => { const a = core(n), b = core(who); return a === b && !differ(n, who); });
  const near = same === false && name!.split('||').some((n) => { const a = core(n), b = core(who); const all = a.split(' '), want = b.split(' ').filter((w) => w.length > 2); return a === b || a.startsWith(`${b} `) || b.startsWith(`${a} `) || (want.some((w) => w.length > 4) && want.every((w) => all.includes(w)) && all.length - want.length <= 2); });
  // "Helsingin yliopisto" is the University of Helsinki: a register writes a university in the language of its country.
  const UNI = /\b(?:university|yliopisto|universit(?:y|ät|aet|é|e|eit|et|etet|à|a|as|ate?a)|universidad(?:e)?|uniwersytet|univerzita|univerza|egyetem|sveučilište|πανεπιστήμιο|universitatea|ülikool|universitāte|universitetas)\b/iu, stem5 = (s: string) => core(s).replace(UNI, ' ').split(/\s+/).filter((w) => w.length > 4).map((w) => w.normalize('NFD').replace(/\p{M}/gu, '').slice(0, 5)), KIND = /\b(?:techn\p{L}*|applied|sciences?|medic\p{L}*|econom\p{L}*|arts?|music|business|agricultur\p{L}*|polytech\p{L}*|catholic|free|open|metropolitan)\b/iu, english = (s: string) => /\buniversity\b/i.test(s), /* "Complutense" and "Autónoma" are two universities of Madrid: only the place may stand beside the word */ left_ = (s: string) => core(s).replace(UNI, ' ').split(/\s+/).filter((w) => w && !/^(?:of|the|de|la|di|der|die|zu|van|von|du|del|des|do|da|in|at)$/i.test(w)).length, school = same === false && !near && english(who) !== english(name!) && !KIND.test(who) && !KIND.test(name!) && UNI.test(who.toLowerCase()) && UNI.test(name!.toLowerCase()) && left_(who) === 1 && left_(name!) === 1 && stem5(who).some((w) => stem5(name!).includes(w));
  return {
    ...base, vat_number: `${land}${number}`, status: school ? 'valid_name_in_other_language' : same === null ? 'valid_owner_not_confirmed' : same ? 'valid_and_name_fits' : near ? 'valid_but_name_differs_in_part' : 'valid_but_other_name', valid: true, registered_name: name, registered_address: place, name_matches: same,
    answer: `VIES says that ${land}${number} is valid today. ${name ? `It belongs to ${name}${place ? `, ${place}` : ''}.` : `The register of ${land} does not show whose number it is, so "valid" does not show that it is ${who ? `the number of ${who}` : 'the number of your vendor'}.`}${near ? ` The name "${who}" fits only in part: the register writes more or other words around it, which can be the legal form in the language of the country. Two companies of one group can have such names too, so compare the full name on the contract.` : school ? ` That is very likely the same institution: both names say "university" and share the name of the place, and the register writes it in the language of the country. Compare the address and the register number with the invoice to be sure.` : same === false ? ` That is not the name "${who}". A valid number of another company is a known trick on invoices: ask before you pay.` : same ? ` This fits the name "${who}".` : ''} It says nothing about bank details.`,
  };
}

/** The company that a question names with its legal form: "a vendor application lists Etablissementen Franz Colruyt NV". Null: none, or more than one. */
export function firmIn(s: string): string | null {
  const all = [...new Set([...s.matchAll(/(?<![\p{L}\d])((?:\p{Lu}[\p{L}\d&.'’-]*\s+){1,5}(?:NV|SA|S\.A\.|GmbH|AG|SE|BV|B\.V\.|N\.V\.|Ltd|Limited|PLC|plc|SpA|S\.p\.A\.|SAS|SARL|AB|Oy|Oyj|A\/S|ApS|SL|S\.L\.|Kft|srl|S\.r\.l\.))(?![\p{L}\d])/gu)].map((m) => m[1]!.replace(/^(?:The|A|An|Our|Does|Is|Did|Can|Would|Supplier|Vendor|Company)\s+/, '').trim()))].filter((x) => x.includes(' '));
  return all.length === 1 ? all[0]! : null;
}
