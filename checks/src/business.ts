import { InputError, clean, type Answer } from './errors.ts';
import { grabJson, grabWiki, list } from './get.ts';
import { look, parent, type Look } from './mail.ts';
import { countryOf } from './place.ts';
import { address, companies, core, registry, type Lei } from './registry.ts';

/* A company profile from two open registers: Wikidata and GLEIF, both CC0. Each value has its date, and what is not there stays empty. */
type Snak = { datavalue?: { value?: unknown } };
type Claim = { rank?: string; mainsnak?: Snak; qualifiers?: Record<string, Snak[]> };
type Item = { descriptions?: Record<string, { value: string }>; labels?: Record<string, { value: string }>; aliases?: Record<string, { value: string }[]>; claims?: Record<string, Claim[]>; sitelinks?: Record<string, unknown> };
const API = 'https://www.wikidata.org/w/api.php?format=json&', FREE = /^((gmail|googlemail|icloud|me|mac|aol|protonmail|qq|163|126)\.com|(outlook|hotmail|live|yahoo|ymail)\.[a-z.]{2,6}|(gmx|web)\.(de|net|at|ch|com)|proton\.me|pm\.me)$/;
const get = <T>(q: Record<string, string>) => grabWiki<T>(`${API}${new URLSearchParams(q)}`);
const id = (c?: Claim) => (c?.mainsnak?.datavalue?.value as { id?: string } | undefined)?.id ?? null;
const when = (s?: Snak[]) => /^\+(\d{4})/.exec((s?.[0]?.datavalue?.value as { time?: string } | undefined)?.time ?? '')?.[1] ?? null;
/** The claims that still hold: no end date, the preferred ones first, then the latest. */
export const valid = (item: Item, p: string) => { const l = (item.claims?.[p] ?? []).filter((c) => c.rank !== 'deprecated' && c.mainsnak?.datavalue && !c.qualifiers?.P582); const best = l.filter((c) => c.rank === 'preferred'); return (best.length ? best : l).sort((a, b) => Number(when(b.qualifiers?.P585) ?? 0) - Number(when(a.qualifiers?.P585) ?? 0)); };
const hostOf = (u: string) => { try { return new URL(u).hostname.replace(/^www\./, '').toLowerCase(); } catch { return ''; } };
/** A domain, an address of e-mail or a name out of the question. */
export function subject(s: string): { domain: string | null; name: string | null; mail?: true } {
  const mail = /[\w.+-]+@([\w-]+(?:\.[\w-]+)+)/.exec(s)?.[1], d = (mail ?? /(?:https?:\/\/)?((?:[a-z0-9-]+\.)+[a-z]{2,})(?=[\/\s,:;?!)]|\.?$)/i.exec(s)?.[1])?.toLowerCase().replace(/^www\./, '') ?? null;
  if (d) return { domain: parent(d), name: null, ...(mail ? { mail: true as const } : {}) };
  // A name in quotation marks inside a sentence is the name: "The only name on the record is 'Mercury'."
  const quoted = s.trim().split(/\s+/).length > 4 ? /(?<![\p{L}\p{N}])["“'‘]([^"”'’]{2,80})["”'’](?![\p{L}\p{N}])/u.exec(s)?.[1] : null; if (quoted) return { domain: null, name: clean(quoted, 120) };
  // "Build a public-register profile for X, the US software company. I need ...": the frame and the description are no part of the name.
  s = s.replace(/^\s*(?:we|i)(?:\s+(?:are|am)|['’](?:re|m))\s+(?:adding|onboarding|evaluating|considering|reviewing|researching|checking|profiling)\s+(?=\p{Lu})/u, '').replace(/^\s*(?:We|I)(?:\s+(?:are|am)|['’](?:re|m))\s+(?:adding|onboarding|evaluating|considering|reviewing|researching|checking|profiling)\s+(?=\p{Lu})/u, '').replace(/^\s*(?:please\s+)?(?:(?:can|could) you\s+)?(?:build|create|make|compile|write|prepare|give me|i need|we need)\s+(?:an?\s+|the\s+)?(?:[\w-]+\s+){0,3}?profile\s+(?:for|of|on|about)\s+/i, '').replace(/^\s*(?:our|my|the)\s+[\w\s-]{3,40}?\s(?:has|lists|shows|names|says|gives|contains|is)\s+(?=[\p{L}\p{N}])/iu, '').replace(/(?<=[\p{L}\p{N}.)])\s*,\s+(?:the|an?|which|who|headquartered|based|incorporated|registered|located)\s[\s\S]*$/iu, '').replace(/\.\s+(?=(?:I|We|Can|Could|Please|Which|What|Give|Show)\b)[\s\S]*$/, '.');
  const said = s.replace(/^\s*(?:please\s+)?(?:enrich|profile|look up|find|get|company|give me)\b[:\s]*(?:the\s+)?(?:company|business|record(?: of| for)?|data (?:on|for|of))?[:\s]*/i, '').split(/[:?\n]|,\s*(?=(?:legal|tax|hq|head|employee|industry|ceo|domain|website|founded)\b)|\s+-\s+(?!(?:\p{Lu}[\p{L}.&]*\s+){1,3}(?:A\/S|AG|SE|SA|AB|ASA|Ltd|PLC|NV)\b)/iu)[0]!;
  return { domain: null, name: clean(said, 120).replace(/[."']+$/, '') || null };
}
async function items(domain: string | null, name: string | null): Promise<{ id: string; item: Item }[]> {
  let ids: string[] = [];
  if (domain) {
    const urls = ['https://', 'http://'].flatMap((p) => ['www.', ''].flatMap((w) => ['/', ''].map((e) => `P856=${p}${w}${domain}${e}`)));
    ids = ((await get<{ query?: { search?: { title: string }[] } }>({ action: 'query', list: 'search', srlimit: '10', srprop: '', srsearch: `haswbstatement:${urls.join('|')}` }))?.query?.search ?? []).map((x) => x.title);
  }
  // "shop.acme.com" or a page with a language in its address is not found by the exact address, so the name of the domain is tried and its site compared.
  if (!ids.length) ids = ((await get<{ search?: { id: string }[] }>({ action: 'wbsearchentities', search: name ?? domain!.split('.')[0]!, language: 'en', type: 'item', limit: '10' }))?.search ?? []).map((x) => x.id);
  // Wikidata has "Atlas Air", and the question "Atlas Air Inc.".
  const short = name?.replace(/[,\s]+(?:inc(?:orporated)?|corp(?:oration)?|llc|ltd|limited|plc|gmbh|ag|se|ab|asa|oyj|s\.?p\.?a\.?|s\.?a\.?|n\.?v\.?|co(?:mpany)?)\.?$/i, '');
  if (!ids.length && short && short !== name) ids = ((await get<{ search?: { id: string }[] }>({ action: 'wbsearchentities', search: short, language: 'en', type: 'item', limit: '10' }))?.search ?? []).map((x) => x.id);
  if (!ids.length) return [];
  const got = (await get<{ entities?: Record<string, Item> }>({ action: 'wbgetentities', ids: ids.join('|'), props: 'claims|labels|aliases|sitelinks|descriptions', languages: 'en|mul' }))?.entities ?? {};
  return ids.flatMap((i) => (got[i] ? [{ id: i, item: got[i]! }] : []));
}
/** The active companies of the legal register with this very name. Another name can be an old one of a firm that was renamed, so it counts only next to a legal name in another script. */
const legal = async (name: string, country: string | null) => { const { rows, cut } = await companies(name, country); return { cut, rows: rows.filter((x) => { const e = x.attributes.entity; return e.status === 'ACTIVE' && (e.category !== 'BRANCH' || /\bbranch\b/i.test(name)) && [e.legalName, ...(/[a-z]/i.test(e.legalName.name) ? [] : [...e.otherNames, ...e.transliteratedOtherNames])].some((n) => core(n.name) === core(name)); }) }; };
const FIRM = ['P1278', 'P1128', 'P452', 'P169', 'P249', 'P414', 'P159', 'P1454', 'P112', 'P3608', 'P2139'];
const MONEY: Record<string, string> = { Q4917: 'USD', Q4916: 'EUR', Q25224: 'GBP', Q8146: 'JPY', Q25344: 'CHF', Q25417: 'DKK', Q122922: 'SEK', Q132643: 'NOK', Q39099: 'CNY', Q202040: 'KRW', Q80524: 'INR', Q1104069: 'CAD', Q259502: 'AUD' };
/** The newest yearly revenue. A value for a day can be that of a quarter, so only a value for a whole year counts. A value without its year or its currency is not shown: it could be from any time. */
export function turnover(item: Item): { amount: number; currency: string; year: string; say: string } | null {
  const all = (item.claims?.P2139 ?? []).filter((c) => c.rank !== 'deprecated').flatMap((c) => { const v = c.mainsnak?.datavalue?.value as { amount?: string; unit?: string } | undefined, p = c.qualifiers?.P585?.[0]?.datavalue?.value as { time?: string; precision?: number } | undefined, amount = Number(v?.amount), currency = MONEY[v?.unit?.split('/').at(-1) ?? ''], t = String(p?.time ?? ''), year = /^\+(\d{4})/.exec(t)?.[1]; return amount > 0 && currency && year && (p?.precision ?? 9) === 9 ? [{ amount, currency, year, at: t }] : []; }).sort((a, b) => (a.at < b.at ? 1 : -1)), r = all[0];
  // Two different values for the same year: we do not know which one is right.
  // "KRW 117.61" for a car maker is a figure in billions whose unit was lost. So small a sum in such a currency is not shown, and no older one takes its place.
  if (r && /^(?:KRW|JPY|IDR|VND|INR|CNY|RUB|HUF|CLP|COP|USD|EUR|GBP)$/.test(r.currency) && r.amount < 1000) return null;
  if (!r || all.some((x) => x.year === r.year && x.currency === r.currency && Math.abs(x.amount - r.amount) > r.amount * 0.02)) return null;
  const size = r.amount >= 1e9 ? `${Number((r.amount / 1e9).toFixed(2))} billion` : r.amount >= 1e6 ? `${Number((r.amount / 1e6).toFixed(1))} million` : r.amount.toLocaleString('en-US');
  return { amount: r.amount, currency: r.currency, year: r.year, say: `${r.currency} ${size} (${r.year}${Number(r.year) < new Date().getUTCFullYear() - 2 ? ', which is old' : ''})` };
}
export async function profile(q: { company: string }, ask: Look = look): Promise<Answer> {
  const text = clean(q.company, 400); if (!text) throw new InputError('Give "company": a name, a web domain or a work e-mail.');
  const { domain, name: given, mail } = subject(text), name = given?.replace(/(?<=\S)\s+Aktiengesellschaft$/i, ' AG') ?? given, base = { as_of: new Date().toISOString(), source: 'Wikidata (CC0) and GLEIF (CC0), read now' }, empty = { company: name, domain, employee_count: null, industry: null, headquarters: null, legal_name: null, lei: null, tax_id: null, ceo: null };
  if (domain && mail && FREE.test(domain)) return { ...base, status: 'personal_mail', ...empty, answer: `${domain} is a mail service for private people, so the address does not tell a company. Give the name or the web domain of the company.` };
  if (!domain && !name) throw new InputError('Give "company": a name, a web domain or a work e-mail.');
  const [all, dns] = await Promise.all([items(domain, name), domain ? Promise.all([ask(domain, 'A'), ask(domain, 'MX')]).then(([a, m]) => ({ a: a.count > 0, mx: m.count > 0 && !(m.plain.length > 0 && m.plain.every((x) => /^0 \.$/.test(x))) })).catch(() => null) : null]);
  const weight = (i: Item) => FIRM.reduce((n, p) => n + (i.claims?.[p] ? 1 : 0), 0) * 100 + Object.keys(i.sitelinks ?? {}).length;
  const sites = (i: Item) => (i.claims?.P856 ?? []).map((c) => hostOf(String(c.mainsnak?.datavalue?.value ?? ''))), label = (i: Item) => i.labels?.en?.value ?? i.labels?.mul?.value ?? '';
  const fit = all.filter(({ item }) => weight(item) >= 100 && (domain ? sites(item).some((h) => h === domain || h.endsWith(`.${domain}`)) : [label(item), ...[...(item.aliases?.en ?? []), ...(item.aliases?.mul ?? [])].map((x) => x.value)].some((x) => core(x) === core(name!)))).sort((a, b) => weight(b.item) - weight(a.item)), hit = fit[0];
  // One bare word with several firms behind it ("Mercury") names no single company. The candidates are named, and none is picked.
  const links = (i: Item) => Object.keys(i.sitelinks ?? {}).length, gone = (i: Item) => !!i.claims?.P576;
  // A planet or a fruit has such a claim by chance. A head office, an LEI, a stock exchange, staff, a chief or a legal form make a firm.
  const firms = fit.filter((x) => weight(x.item) >= 200 && ['P159', 'P1278', 'P414', 'P1128', 'P169', 'P1454'].some((p) => x.item.claims?.[p]));
  const tied = (a: { item: Item }, b: { id: string }) => ['P127', 'P137', 'P749', 'P178', 'P1830', 'P355', 'P1056'].some((p) => (a.item.claims?.[p] ?? []).some((c) => (c.mainsnak?.datavalue?.value as { id?: string } | undefined)?.id === b.id));
  // Netflix, Inc. and its service Netflix share one web site, so they are one firm for this question.
  if (!domain && name && firms.length > 1 && fit[0] === firms[0] && core(name) === name.toLowerCase() && !/\s/.test(name.trim()) && !firms.slice(1).every((x) => sites(x.item).some((h) => sites(firms[0]!.item).includes(h)) || tied(x, firms[0]!) || tied(firms[0]!, x)) && (gone(firms[0]!.item) || links(firms[0]!.item) < 4 * links(firms[1]!.item))) {
    const some = firms.slice(0, 5).map(({ id: i, item }) => `${clean(label(item), 80)}${item.descriptions?.en?.value ? ` (${clean(item.descriptions.en.value, 80)}${gone(item) ? ', dissolved' : ''})` : ''} https://www.wikidata.org/wiki/${i}`);
    return { ...base, status: 'several_companies', ...empty, candidates: some, answer: `Not one company: "${name}" alone fits ${firms.length} firms in Wikidata, and we do not pick one. Candidates: ${some.join('; ')}. Give the country, the web domain, a register number or the full legal name, and we fill the profile for that one. No LEI is entered from a bare name.` };
  }
  const live = dns ? ` The domain ${dns.a ? 'answers' : 'has no address'} and ${dns.mx ? 'has a' : 'has no'} mail server.` : '', extra = { domain_resolves: dns ? dns.a : null, domain_has_mail: dns ? dns.mx : null };
  if (!hit) {
    const { rows: same, cut } = name ? await legal(name, null) : { rows: [], cut: false }, bare = (x: string) => x.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
    // "SAP SE" is the company with this very legal form, and not each "SAP S.r.l.".
    const very = !cut && name && bare(core(name)) !== bare(name) ? same.filter((x) => bare(x.attributes.entity.legalName.name) === bare(name)) : [], reg = very.length === 1 ? very : same;
    if (reg.length === 1) { const e = reg[0]!.attributes.entity, lei = reg[0]!.attributes.lei; return { ...base, status: 'legal_data_only', ...empty, ...extra, company: name, legal_name: clean(e.legalName.name, 160), lei, registered_address: address(e.legalAddress), registration_id: e.registeredAs, answer: `${clean(e.legalName.name, 160)}: LEI ${lei}, register number ${e.registeredAs ?? 'not given'}, registered at ${address(e.legalAddress)}. Only the register of legal entities has this company. Employees, industry, management and the place of the head office are not in open data, so we leave them empty and do not guess.` }; }
    return { ...base, status: reg.length ? 'several_companies' : 'not_found', ...empty, ...extra, candidates: reg.slice(0, 5).map((x) => `${clean(x.attributes.entity.legalName.name)} (${x.attributes.entity.jurisdiction}, LEI ${x.attributes.lei})`), answer: `${reg.length ? `${reg.length} companies have the name "${name}": ${list(reg.slice(0, 5).map((x) => `${clean(x.attributes.entity.legalName.name)} in ${x.attributes.entity.jurisdiction}`))}. We do not pick one. Give the web domain.` : `No open record connects ${domain ?? `"${name}"`} with a company. Wikidata and GLEIF have mainly larger firms, so a small one can exist and not be there. We do not fill the fields with a guess.`}${live}` };
  }
  const { item } = hit, industry = valid(item, 'P452').slice(0, 3).map(id), seat = valid(item, 'P159')[0], boss = valid(item, 'P169').slice(0, 2).map(id), began = valid(item, 'P112').slice(0, 5).map(id), chair = valid(item, 'P488').slice(0, 2).map(id), countries = valid(item, 'P17').slice(0, 5).map(id), country = countries[0] ?? null, owner = id(valid(item, 'P749')[0]);
  const ids = [...new Set([...industry, id(seat), ...boss, ...began, ...chair, ...countries, owner].filter((x): x is string => !!x))], names = ids.length ? (await get<{ entities?: Record<string, Item> }>({ action: 'wbgetentities', ids: ids.join('|'), props: 'labels', languages: 'en|mul' }))?.entities ?? {} : {};
  const say = (x: string | null) => (x && names[x] ? clean(label(names[x]!), 80) || null : null);
  let lei = String(valid(item, 'P1278')[0]?.mainsnak?.datavalue?.value ?? ''), byName = false;
  let record = /^[A-Z0-9]{20}$/.test(lei) ? (await grabJson<{ data: Lei }>(`https://api.gleif.org/api/v1/lei-records/${lei}`).catch(() => null))?.data : null;
  // Without an LEI in Wikidata, one single active company with this name in the same country counts, and the answer says how it was found.
  const land = countryOf(say(country) ?? ''); if (!/^[A-Z0-9]{20}$/.test(lei) && land) { const same = await legal(clean(label(item), 120), land).catch(() => ({ rows: [], cut: true })); if (!same.cut && same.rows.length === 1) { record = same.rows[0]!; lei = record.attributes.lei; byName = true; } }
  const e = record?.attributes?.entity;
  const heads = valid(item, 'P1128')[0], count = Number((heads?.mainsnak?.datavalue?.value as { amount?: string } | undefined)?.amount) || null, year = when(heads?.qualifiers?.P585), tax = clean(String(valid(item, 'P3608')[0]?.mainsnak?.datavalue?.value ?? ''), 30) || null, founded = when([valid(item, 'P571')[0]?.mainsnak ?? {}]), closed = when([(item.claims?.P576 ?? [])[0]?.mainsnak ?? {}]);
  const sale = turnover(item);
  const street = clean(String((seat?.qualifiers?.P6375?.[0]?.datavalue?.value as { text?: string } | undefined)?.text ?? ''), 120), city = say(id(seat)), site = domain ?? sites(item)[0] ?? null, fields = industry.map(say).filter((x): x is string => !!x), ceo = boss.map(say).filter((x): x is string => !!x).join(', ') || null, people = (l: (string | null)[]) => l.map(say).filter((x): x is string => !!x), founders = people(began), chairs = people(chair);
  const /* Volunteers can put a wrong country first. The register knows where the head office is, so a country that it does not confirm is left out. */ seatLand = e?.headquartersAddress?.country ?? e?.legalAddress?.country ?? null, home = !seatLand ? country : countries.find((c) => c && countryOf(say(c) ?? '') === seatLand) ?? null, headquarters = [street, city, say(home)].filter(Boolean).filter((x, i, a) => !a.slice(0, i).some((y) => y!.includes(x!))).join(', ') || null, title = clean(label(item), 120);
  const old = year && Number(year) < new Date().getUTCFullYear() - 2, open = [!count && 'the number of employees', !sale && !item.claims?.P2139 && 'the revenue', !fields.length && 'the industry', !ceo && 'the chief executive', !tax && 'a tax number', !e && 'the legal register entry'].filter((x): x is string => !!x);
  return { ...base, status: closed ? 'dissolved' : 'found', company: title, domain: site, employee_count: count, employee_count_year: year, revenue: sale?.amount ?? null, revenue_currency: sale?.currency ?? null, revenue_year: sale?.year ?? null, industry: fields.join(', ') || null, headquarters, legal_name: e ? clean(e.legalName.name, 160) : null, registered_address: e ? address(e.legalAddress) : null, registration_id: e?.registeredAs ?? null, lei: e ? lei : null, tax_id: tax, ceo, chair: chairs.join(', ') || null, founders, founded, parent: say(owner), ...extra, not_found: open, sources: [`https://www.wikidata.org/wiki/${hit.id}`, ...(e ? [`https://search.gleif.org/#/record/${lei}`] : [])],
    answer: `${title}${site ? ` (${site})` : ''}${closed ? `, dissolved in ${closed}` : ''}: ${[e && `legal name ${clean(e.legalName.name, 160)}, register number ${e.registeredAs ?? 'not given'}, LEI ${lei}${byName ? ' (found by the name and the country, so check it)' : ''}`, headquarters && `headquarters ${headquarters}`, e && address(e.legalAddress) && `registered address ${address(e.legalAddress)}`, count && `${count.toLocaleString('en-US')} employees (${year ?? 'no date given'}${old ? ', which is old' : ''})`, sale && `revenue ${sale.say}`, fields.length && `industry ${list(fields)}`, ceo && `chief executive ${ceo}`, chairs.length && `chair ${list(chairs)}`, tax && `VAT number ${tax}`, (founded || founders.length) && `founded${founded ? ` in ${founded}` : ''}${founders.length ? ` by ${list(founders)}` : ''}`, say(owner) && `owned by ${say(owner)!.replace(/\.$/, '')}`].filter(Boolean).join('; ')}.${open.length ? ` Not in open data, so left empty: ${list(open)}.` : ''}${!sale && item.claims?.P2139 ? ' Wikidata has revenue figures, but no single clear one for a year, so we show none.' : ''}${live}${e ? ' Sources: the legal name, the register number, the LEI and the registered address come from the global LEI register (GLEIF), all other fields from Wikidata.' : ' Source of all fields: Wikidata.'} Volunteers write Wikidata, so check the number of employees, the revenue and the management before a contract.` };
}

/**
 * "What is the CIK of Tesla?" A small firm in France is called just TESLA, and the register finds that one first.
 * A bare name with no country gets the company that the open record knows by it in front, and the namesake behind it.
 */
export async function wellKnown(name: string, where: string, a: Answer, find: (q: { company: string }) => Promise<Answer> = profile, read: typeof registry = registry): Promise<Answer> {
  const bare = name.trim(); if (where || !/^[\p{L}\d&.' -]{2,30}$/u.test(bare) || bare.split(/\s+/).length > 3 || /\d{4}/.test(bare) || /\b(?:inc|corp|corporation|ltd|limited|llc|plc|gmbh|ag|sa|se|nv|bv|co|kk|spa|srl|oy|ab|as)\b\.?$/i.test(bare)) return a;
  if (!['active', 'inactive', 'several_companies', 'search_incomplete', 'not_in_this_register'].includes(String(a.status))) return a;
  const p = await find({ company: bare }).catch(() => null), lei = typeof p?.lei === 'string' ? p.lei : null; if (!p || p.status !== 'found' || !lei || a.lei === lei) return a;
  const b = await read({ company: lei, jurisdiction: '' }).catch(() => null); if (!b || b.lei !== lei) return a;
  return { ...b, namesakes: a.lei ? [a.lei] : null, answer: `We took the best known company of this name, by Wikidata: ${String(p.company ?? bare)}. ${b.answer} Other companies are called "${bare}" too, so give the country, the state or the LEI if you mean another one.` };
}
