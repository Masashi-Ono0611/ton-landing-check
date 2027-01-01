import { InputError, UpstreamError, type Answer } from './errors.ts';
import { cached, COMMON, only, type Open } from './price.ts';

/** Countries of the World Bank: three letters, two letters, usual name. Made from its country list on 2026-12-29. */
const COUNTRIES = (
  'ABW AW Aruba;AFG AF Afghanistan;AGO AO Angola;ALB AL Albania;AND AD Andorra;ARE AE United Arab Emirates;ARG AR Argentina;ARM AM Armenia;ASM AS American Samoa;ATG AG Antigua and Barbuda;AUS AU Australia;AUT AT Austria;' +
  'AZE AZ Azerbaijan;BDI BI Burundi;BEL BE Belgium;BEN BJ Benin;BFA BF Burkina Faso;BGD BD Bangladesh;BGR BG Bulgaria;BHR BH Bahrain;BHS BS Bahamas;BIH BA Bosnia and Herzegovina;BLR BY Belarus;BLZ BZ Belize;' +
  'BMU BM Bermuda;BOL BO Bolivia;BRA BR Brazil;BRB BB Barbados;BRN BN Brunei;BTN BT Bhutan;BWA BW Botswana;CAF CF Central African Republic;CAN CA Canada;CHE CH Switzerland;CHI JG Channel Islands;CHL CL Chile;CHN CN China;' +
  'CIV CI Côte d\'Ivoire;CMR CM Cameroon;COD CD DR Congo;COG CG Republic of the Congo;COL CO Colombia;COM KM Comoros;CPV CV Cabo Verde;CRI CR Costa Rica;CUB CU Cuba;CUW CW Curacao;CYM KY Cayman Islands;CYP CY Cyprus;' +
  'CZE CZ Czechia;DEU DE Germany;DJI DJ Djibouti;DMA DM Dominica;DNK DK Denmark;DOM DO Dominican Republic;DZA DZ Algeria;ECU EC Ecuador;EGY EG Egypt;ERI ER Eritrea;ESP ES Spain;EST EE Estonia;ETH ET Ethiopia;' +
  'FIN FI Finland;FJI FJ Fiji;FRA FR France;FRO FO Faroe Islands;FSM FM Micronesia;GAB GA Gabon;GBR GB United Kingdom;GEO GE Georgia;GHA GH Ghana;GIB GI Gibraltar;GIN GN Guinea;GMB GM Gambia;GNB GW Guinea-Bissau;' +
  'GNQ GQ Equatorial Guinea;GRC GR Greece;GRD GD Grenada;GRL GL Greenland;GTM GT Guatemala;GUM GU Guam;GUY GY Guyana;HKG HK Hong Kong;HND HN Honduras;HRV HR Croatia;HTI HT Haiti;HUN HU Hungary;IDN ID Indonesia;' +
  'IMN IM Isle of Man;IND IN India;IRL IE Ireland;IRN IR Iran;IRQ IQ Iraq;ISL IS Iceland;ISR IL Israel;ITA IT Italy;JAM JM Jamaica;JOR JO Jordan;JPN JP Japan;KAZ KZ Kazakhstan;KEN KE Kenya;KGZ KG Kyrgyzstan;' +
  'KHM KH Cambodia;KIR KI Kiribati;KNA KN Saint Kitts and Nevis;KOR KR South Korea;KWT KW Kuwait;LAO LA Laos;LBN LB Lebanon;LBR LR Liberia;LBY LY Libya;LCA LC Saint Lucia;LIE LI Liechtenstein;LKA LK Sri Lanka;' +
  'LSO LS Lesotho;LTU LT Lithuania;LUX LU Luxembourg;LVA LV Latvia;MAC MO Macao;MAF MF Saint Martin (French part);MAR MA Morocco;MCO MC Monaco;MDA MD Moldova;MDG MG Madagascar;MDV MV Maldives;MEX MX Mexico;' +
  'MHL MH Marshall Islands;MKD MK North Macedonia;MLI ML Mali;MLT MT Malta;MMR MM Myanmar;MNE ME Montenegro;MNG MN Mongolia;MNP MP Northern Mariana Islands;MOZ MZ Mozambique;MRT MR Mauritania;MUS MU Mauritius;' +
  'MWI MW Malawi;MYS MY Malaysia;NAM NA Namibia;NCL NC New Caledonia;NER NE Niger;NGA NG Nigeria;NIC NI Nicaragua;NLD NL Netherlands;NOR NO Norway;NPL NP Nepal;NRU NR Nauru;NZL NZ New Zealand;OMN OM Oman;PAK PK Pakistan;' +
  'PAN PA Panama;PER PE Peru;PHL PH Philippines;PLW PW Palau;PNG PG Papua New Guinea;POL PL Poland;PRI PR Puerto Rico;PRK KP North Korea;PRT PT Portugal;PRY PY Paraguay;PSE PS West Bank and Gaza;PYF PF French Polynesia;' +
  'QAT QA Qatar;ROU RO Romania;RUS RU Russia;RWA RW Rwanda;SAU SA Saudi Arabia;SDN SD Sudan;SEN SN Senegal;SGP SG Singapore;SLB SB Solomon Islands;SLE SL Sierra Leone;SLV SV El Salvador;SMR SM San Marino;SOM SO Somalia;' +
  'SRB RS Serbia;SSD SS South Sudan;STP ST Sao Tome and Principe;SUR SR Suriname;SVK SK Slovakia;SVN SI Slovenia;SWE SE Sweden;SWZ SZ Eswatini;SXM SX Sint Maarten (Dutch part);SYC SC Seychelles;SYR SY Syria;' +
  'TCA TC Turks and Caicos Islands;TCD TD Chad;TGO TG Togo;THA TH Thailand;TJK TJ Tajikistan;TKM TM Turkmenistan;TLS TL Timor-Leste;TON TO Tonga;TTO TT Trinidad and Tobago;TUN TN Tunisia;TUR TR Türkiye;TUV TV Tuvalu;' +
  'TZA TZ Tanzania;UGA UG Uganda;UKR UA Ukraine;URY UY Uruguay;USA US United States;UZB UZ Uzbekistan;VCT VC Saint Vincent and the Grenadines;VEN VE Venezuela;VGB VG British Virgin Islands;VIR VI US Virgin Islands;' +
  'VNM VN Vietnam;VUT VU Vanuatu;WSM WS Samoa;XKX XK Kosovo;YEM YE Yemen;ZAF ZA South Africa;ZMB ZM Zambia;ZWE ZW Zimbabwe'
).split(';').map((r) => ({ iso3: r.slice(0, 3), iso2: r.slice(4, 6), name: r.slice(7), group: false }));
/** Groups that people ask for by name. */
const GROUPS = 'WLD 1W World;EMU XC Euro area;EUU EU European Union;OED OE OECD members;SSF ZG Sub-Saharan Africa;LCN ZJ Latin America & Caribbean;NAC XU North America;SAS 8S South Asia;HIC XD High income countries;LIC XM Low income countries;MIC XP Middle income countries'.split(';').map((r) => ({ iso3: r.slice(0, 3), iso2: r.slice(4, 6), name: r.slice(7), group: true }));
type Place = (typeof COUNTRIES)[number];
export const PLACES: Place[] = [...COUNTRIES, ...GROUPS];
const ALIAS: Record<string, string> = {
  'united states of america': 'USA', america: 'USA', us: 'USA', usa: 'USA', uk: 'GBR', uae: 'ARE', eu: 'EUU', drc: 'COD', prc: 'CHN', 'u s': 'USA', 'u s a': 'USA', 'the us': 'USA', 'u k': 'GBR', britain: 'GBR', turkey: 'TUR', 'czech republic': 'CZE', 'the netherlands': 'NLD', 'republic of korea': 'KOR', 'korea rep': 'KOR', 'korea republic of': 'KOR',
  'democratic people s republic of korea': 'PRK', 'korea dem people s rep': 'PRK', 'russian federation': 'RUS', 'viet nam': 'VNM', 'ivory coast': 'CIV', 'cape verde': 'CPV', swaziland: 'SWZ', burma: 'MMR', macedonia: 'MKD', 'east timor': 'TLS', 'lao pdr': 'LAO', 'slovak republic': 'SVK', 'kyrgyz republic': 'KGZ',
  'syrian arab republic': 'SYR', 'brunei darussalam': 'BRN', 'egypt arab rep': 'EGY', 'iran islamic rep': 'IRN', 'islamic republic of iran': 'IRN', 'venezuela rb': 'VEN', 'yemen rep': 'YEM', 'hong kong sar china': 'HKG', 'hong kong sar': 'HKG', 'macao sar china': 'MAC', macau: 'MAC', 'bahamas the': 'BHS', 'gambia the': 'GMB', naoero: 'NRU',
  'congo dem rep': 'COD', 'democratic republic of the congo': 'COD', 'democratic republic of congo': 'COD', 'congo kinshasa': 'COD', 'd r congo': 'COD', 'congo rep': 'COG', 'republic of congo': 'COG', 'congo brazzaville': 'COG', palestine: 'PSE', 'st lucia': 'LCA', 'st kitts and nevis': 'KNA', 'st vincent and the grenadines': 'VCT',
  'people s republic of china': 'CHN', 'mainland china': 'CHN', 'republic of ireland': 'IRL', 'federal republic of germany': 'DEU', global: 'WLD', worldwide: 'WLD', 'the world': 'WLD', eurozone: 'EMU', 'latin america and the caribbean': 'LCN', oecd: 'OED', 'high income': 'HIC', 'low income': 'LIC', 'middle income': 'MIC',
};
/** "Japanese unemployment rate": the adjectives of some large countries. */
Object.assign(ALIAS, { american: 'USA', british: 'GBR', japanese: 'JPN', german: 'DEU', french: 'FRA', italian: 'ITA', spanish: 'ESP', canadian: 'CAN', australian: 'AUS', chinese: 'CHN', indian: 'IND', brazilian: 'BRA', mexican: 'MEX', russian: 'RUS', turkish: 'TUR', 'south korean': 'KOR', dutch: 'NLD', swiss: 'CHE', swedish: 'SWE', polish: 'POL', indonesian: 'IDN', 'south african': 'ZAF', korean: 'korea' });
/** Names that mean two countries. */
const TWO: Record<string, string> = { korea: 'South Korea or North Korea', congo: 'DR Congo or Republic of the Congo', 'virgin islands': 'British Virgin Islands or US Virgin Islands', 'saint martin': 'Saint Martin (French part) or Sint Maarten (Dutch part)' };

const plain = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, ' ').trim();
const NAMES: [string, string][] = [...PLACES.map((p): [string, string] => [plain(p.name), p.iso3]), ...Object.entries(ALIAS), ...Object.keys(TWO).map((k): [string, string] => [k, k])].sort((a, b) => b[0].length - a[0].length);
type Indicator = { id: string; name: string; ask: RegExp; note: string; /** Percent when it is not given. */ unit?: 'USD' | 'people' | 'years' | 'births per woman' };
export const INDICATORS: Indicator[] = [
  { id: 'SL.UEM.TOTL.ZS', name: 'unemployment rate', ask: /(total )?unemployment(, total)?( rate)?( ?\((% of total labou?r force|%)\))?( ?\(model+ed ilo estimate\))?|jobless rate|sl\.uem\.totl\.zs/g, note: 'It is an estimate from a model of the ILO for the whole year, so it differs from the monthly national figure in the news.' },
  { id: 'FP.CPI.TOTL.ZG', name: 'inflation rate', ask: /(consumer[- ]prices? |cpi |annual |yearly )*inflation( rate)?(, consumer prices)?( ?\((annual )?%\))?|fp\.cpi\.totl\.zg/g, note: 'It is the average change of consumer prices over the whole year, so it differs from the monthly figure in the news.' },
  { id: 'NY.GDP.MKTP.KD.ZG', name: 'GDP growth rate', ask: /(real |annual )*gdp (annual )?growth( rate)?( ?\((annual )?%\))?|growth( rate)? of (the )?(real )?gdp|gdp rate|economic growth( rate)?|ny\.gdp\.mktp\.kd\.zg/g, note: 'It is the growth over the whole year without price changes. Statistics offices still revise such figures later.' },
  { id: 'NY.GDP.PCAP.CD', name: 'GDP per person', unit: 'USD', ask: /(nominal )?gdp (per capita|per person|per head)( ?\((current )?(us ?\$|usd)\))?|ny\.gdp\.pcap\.cd/g, note: 'It is in US dollars of that year (nominal), so the exchange rate changes it too, and it is not what a person earns.' },
  { id: 'GC.DOD.TOTL.GD.ZS', name: 'debt of the central government as a share of GDP', ask: /central government debt(,? total)?( ?\(% of gdp\)| to gdp( ratio)?| as (a )?(%|percent|percentage|share) of gdp)?|gc\.dod\.totl\.gd\.zs/g, note: 'It counts the central government only, so it is lower than figures of general government debt. Many countries do not report it.' },
  { id: 'BN.CAB.XOKA.GD.ZS', name: 'current account balance as a share of GDP', ask: /current account( balance)?( ?\(% of gdp\)| to gdp( ratio)?| as (a )?(%|percent|percentage|share) of gdp)|bn\.cab\.xoka\.gd\.zs/g, note: 'A minus means that more money went out than came in.' },
  { id: 'NY.GDP.MKTP.CD', name: 'GDP', unit: 'USD', ask: /(nominal |total )*(gdp|gross domestic product)( ?\((nominal|(current )?(us ?\$|usd))\))?|ny\.gdp\.mktp\.cd/g, note: 'It is in US dollars of that year (nominal), so the exchange rate changes it too. Statistics offices still revise such figures later.' },
  { id: 'SP.POP.TOTL', name: 'population', unit: 'people', ask: /(total )?population( size|, total)?|number of (people|inhabitants)|sp\.pop\.totl/g, note: 'It is an estimate for the middle of the year.' },
  { id: 'SP.DYN.LE00.IN', name: 'life expectancy at birth', unit: 'years', ask: /(average )?life expectancy( at birth)?(, total)?( ?\(years\))?|sp\.dyn\.le00\.in/g, note: 'It is for women and men together: the years that a child born then would live if the death rates of that year stayed the same.' },
  { id: 'SP.DYN.TFRT.IN', name: 'fertility rate', unit: 'births per woman', ask: /(total )?fertility( rate)?(, total)?( ?\(births per woman\))?|births per woman|children per woman|sp\.dyn\.tfrt\.in/g, note: 'About 2.1 keeps a population stable without migration.' },
];
const ASK = `${COMMON} was were rate annual yearly data figure how much percent percentage % on did have has newest observed actual official historical`;

/** Codes that are also English words. */
const WORDS = new Set(`${ASK} and at be but by my no per so am`.toUpperCase().split(' ').filter((w) => w !== 'US'));

/** "By what percentage did the annual average consumer price index increase in 2022 compared with 2021?" is the inflation rate of 2022. Gives that year. */
export function priceRise(question: string): string | null {
  const q = question.toLowerCase(), m = /\b(20\d\d|19\d\d),? (?:compared (?:with|to)|relative to|from|over|against|versus|vs\.?) (20\d\d|19\d\d)\b/.exec(q);
  return m && Number(m[1]) === Number(m[2]) + 1 && (/\b(?:what|how many) percent(?:age)?\b/.test(q) || (/\bhow much\b/.test(q) && /\bpercent(?:age)?\b|%/.test(q))) && /\b(?:annual|yearly) average (?:consumer price index|cpi)\b/.test(q) && !/\b(?:months?|core|food|hicp|harmoni[sz]ed|unemploy\w*|gdp)\b/.test(q) ? m[1]! : null;
}
export type Said = { places: string[]; ids: string[]; years: number[]; latest: boolean };
/** Takes the indicators, years and places out of one field. Whatever is left must be an ordinary word: "Tokyo", "youth", "index" or "May" would ask for another number. */
export function said(field: string, text: string, now: number): Said {
  const code = text.toUpperCase(), exact = PLACES.find((p) => p.iso3 === code || p.iso2 === code);
  if (exact) return { places: [exact.iso3], ids: [], years: [], latest: false };
  const ids = new Set<string>(), found = new Set<string>(), years = new Set<number>();
  // In a sentence, "US" and "DE" in capital letters are countries, but "What IS" does not ask about Iceland.
  const marked = /[a-z]/.test(text) ? text.replace(/(?<![\w.-])[A-Z]{2,3}(?!\w|[.-]\w| ?\$)/g, (m) => { const p = WORDS.has(m) ? undefined : PLACES.find((x) => x.iso3 === m || x.iso2 === m); if (p) found.add(p.iso3); return p ? ' , ' : m; }) : text;
  let rest = marked.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/\s+/g, ' ');
  for (const i of INDICATORS) rest = rest.replace(new RegExp(`(?<![\\w.-])(?:${i.ask.source})(?![\\w%]|[.-]\\w)`, 'g'), () => { ids.add(i.id); return ' '; });
  rest = rest.replace(/\b((according to|from|by) )?(the )?(world bank|world development indicators)\b('s)?/g, ' ').replace(/\b(tell|give|show) us\b/g, ' ')
    .replace(/\b(last|this) year\b/g, (m) => { years.add(m[0] === 'l' ? now - 1 : now); return ' '; })
    .replace(/\b(the )?year (?=\d{4}\b)|\bhow high\b/g, ' ')
    .replace(/(?<![\w.,-])\d{4}(?!\w|[.,-]\d)/g, (m) => { years.add(Number(m)); return ' '; });
  const latest = /\b(latest|current|currently|now|today|newest|most recent)\b/.test(rest);
  rest = rest.replace(/\b(most recent|latest|newest)( year)?\b/g, ' ');
  if (/[^a-z0-9\s.,;:?!'"’“”()&%-]|\d%|-\d/.test(rest)) throw new InputError(`"${field}" holds a sign that this service does not read.`);
  rest = ` ${rest.split('%').map(plain).join(' % ')} `;
  for (const [n, iso] of NAMES) while (rest.includes(` ${n} `)) { found.add(iso); rest = rest.replace(` ${n} `, ' , '); }
  if (!only(rest.replaceAll(',', ' '), ASK)) throw new InputError(`"${field}" holds something besides a known indicator, a country and a year. This service has yearly totals of whole countries on the World Bank list: unemployment rate, inflation rate, GDP growth rate, GDP, GDP per person, population, debt of the central government and current account balance as a share of GDP. It has no cities, months, age groups or index levels.`);
  return { places: [...found], ids: [...ids], years: [...years], latest };
}

/** Our dated copy of the yearly series, made by scripts/macro.ts: year and value, newest first. */
export type Copy = Record<string, { updated: string; places: Record<string, [number, number][]> }>;
export type Series = { copy?: boolean; updated: string; /** Newest first. */ values: { year: number; value: number }[] };
export type Load = (iso3: string, id: string) => Promise<Series>;
/** The World Bank leaves the three letters empty for its income groups, so those rows are matched by their two letters. */
export const isOf = (r: any, iso3: string) => (r?.countryiso3code ? r.countryiso3code === iso3 : r?.country?.id === PLACES.find((p) => p.iso3 === iso3)?.iso2);
export function readSeries(b: any, id: string, iso3: string): Series {
  if (!Array.isArray(b?.[1]) || !b[1].length || b[0]?.total !== b[1].length || b[1].some((r: any) => r?.indicator?.id !== id || !isOf(r, iso3))) throw new UpstreamError('the World Bank sent no usable series');
  return { updated: /^\d{4}-\d\d-\d\d$/.test(b[0]?.lastupdated) ? b[0].lastupdated : '', values: b[1].filter((r: any) => typeof r.value === 'number' && /^\d{4}$/.test(r.date)).map((r: any) => ({ year: Number(r.date), value: r.value })).sort((x: any, y: any) => y.year - x.year) };
}
export function fromCopy(copy: Copy, iso3: string, id: string): Series {
  const own = copy[id]?.places[iso3];
  if (!own) throw new UpstreamError('the World Bank did not answer');
  return { copy: true, updated: copy[id]!.updated, values: own.map(([year, value]) => ({ year, value })) };
}
/** The whole series is one small file, so the latest year, a given year and the nearest year need one request. A slow source gives way to our dated copy. */
export const loader = (open: Open = new Map(), copy: Copy = {}): Load => (iso3, id) => cached<Series>(open, `${iso3} ${id}`, (s) => (s.copy ? 600 : 21_600), async () => {
  try {
    const res = await fetch(`https://api.worldbank.org/v2/country/${iso3}/indicator/${id}?format=json&per_page=200`, { headers: { 'user-agent': 'false-green/0.1' }, signal: AbortSignal.timeout(2500) });
    if (res.ok) return readSeries(await res.json(), id, iso3);
    await res.body?.cancel();
  } catch { /* use the copy */ }
  return fromCopy(copy, iso3, id);
});

export async function macro(q: { indicator: string; country: string; year: string }, load: Load = loader(), now = Date.now()): Promise<Answer> {
  const texts = [q.indicator, q.country, q.year], as_of = new Date(now).toISOString(), current = new Date(now).getUTCFullYear();
  if (!q.indicator) throw new InputError('Give "indicator": for example unemployment rate, inflation rate, GDP growth rate, GDP or population.');
  if (texts.some((t) => t.length > 300)) throw new InputError('A field is too long.');
  const none = { indicator: null, indicator_id: null, country: null, country_code: null, year: null, rate_pct: null, value: null, unit: null, nearest_year: null, nearest_rate_pct: null, nearest_value: null, latest_year: null, is_estimate: null, is_group: null, source: 'none', as_of };
  const all = [said('indicator', q.indicator, current), said('country', q.country, current), said('year', q.year, current)];
  const one = <T>(what: string, l: T[]) => { const v = [...new Set(l)]; if (v.length > 1) throw new InputError(`More than one ${what} was named. Ask about one at a time.`); return v[0]; };
  const id = one('indicator', all.flatMap((x) => x.ids)), where = one('country', all.flatMap((x) => x.places)), year = one('year', all.flatMap((x) => x.years)), latest = all.some((x) => x.latest);
  if (id && INDICATORS.find((i) => i.id === id)!.unit && texts.some((t) => /%|\bper ?cent(?:age)?\b/i.test(t))) throw new InputError('This figure is not a percentage. Ask for the GDP growth rate, or leave out the percent sign.');
  if (!id) throw new InputError('"indicator" must be one of: unemployment rate, inflation rate, GDP growth rate, GDP, GDP per person, population, central government debt as a share of GDP, current account balance as a share of GDP.');
  if (!where) throw new InputError('Give "country", for example Japan or USA.');
  if (TWO[where]) throw new InputError(`That name means two places: ${TWO[where]}. Say which one.`);
  const ind = INDICATORS.find((i) => i.id === id)!, head = { ...none, indicator: ind.name, indicator_id: ind.id };

  const place = PLACES.find((p) => p.iso3 === where)!, s = await load(place.iso3, ind.id), newest = s.values[0];
  if (latest && year !== undefined && year !== newest?.year) throw new InputError('The question asks for the latest figure and also names another year. Ask about one at a time.');
  const hit = year === undefined ? newest : s.values.find((v) => v.year === year);
  const near = hit || year === undefined ? undefined : [...s.values].sort((a, b) => Math.abs(a.year - year) - Math.abs(b.year - year))[0];
  const round = (n: number) => Number(n.toFixed(3)), pct = (n: number) => (!ind.unit ? `${round(n)}%` : ind.unit === 'people' ? `${Math.round(n).toLocaleString('en-US')} people` : ind.unit !== 'USD' ? `${Number(n.toFixed(2))} ${ind.unit}` : Math.abs(n) >= 1e12 ? `$${(n / 1e12).toFixed(3)} trillion` : Math.abs(n) >= 1e9 ? `$${(n / 1e9).toFixed(2)} billion` : Math.abs(n) >= 1e6 ? `$${(n / 1e6).toFixed(2)} million` : `$${Math.round(n).toLocaleString('en-US')}`);
  const out = { ...head, country: place.name, country_code: place.iso3, is_group: place.group, year: year ?? hit?.year ?? null, latest_year: newest?.year ?? null, is_estimate: ['SL.UEM.TOTL.ZS', 'SP.POP.TOTL'].includes(ind.id), data_updated: s.updated || null, read: s.copy ? 'our copy of the World Bank data' : 'live', source: `World Bank, ${ind.id}, CC BY 4.0, https://data.worldbank.org/indicator/${ind.id}` };
  const copied = s.copy ? ` The live source did not answer in time, so this comes from our copy of its data of ${s.updated}.` : '';
  const group = place.group ? ` ${place.name} is a group of countries, so this is a combined figure, not that of any one country.` : '';
  if (!hit) return { ...out, status: 'no_value', nearest_year: near?.year ?? null, nearest_rate_pct: near && !ind.unit ? round(near.value) : null, nearest_value: near ? round(near.value) : null, unit: ind.unit ?? 'percent',
    answer: `No value: ${s.copy ? 'our copy of the World Bank data' : 'the World Bank'} has no ${ind.name} for ${place.name}${year === undefined ? '' : ` in ${year}`}${year !== undefined && year >= current ? `, because that year is not over or its figure is not out yet` : ''}. ${near ? `The nearest year with one is ${near.year}, with ${pct(near.value)}. That is not the figure for ${year}.` : 'It has none for any year.'}${copied}` };
  const age = current - hit.year;
  return { ...out, status: 'ok', rate_pct: ind.unit ? null : round(hit.value), value: round(hit.value), unit: ind.unit ?? 'percent',
    answer: `${ind.name[0]!.toUpperCase()}${ind.name.slice(1)}, ${place.name}: ${pct(hit.value)} in ${hit.year}.${year === undefined ? ` That is the latest year that ${s.copy ? 'our copy' : 'the World Bank'} has${age > 1 ? `, ${age} years back` : ''}, not the figure of today.` : ''}${group} ${ind.note}${copied} Source: World Bank, CC BY 4.0.` };
}
