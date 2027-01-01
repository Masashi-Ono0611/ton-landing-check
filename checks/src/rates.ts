import { InputError, UpstreamError, clean, type Answer } from './errors.ts';
import { grab, grabJson } from './get.ts';
import { cached, type Open } from './price.ts';

export type Point = { pct: number; date: string; low?: number; /** The first day with this value, when the history that we read shows the change. */ since?: string };
export type Table = Record<string, Point>;
type Rate = { source: 'nyfed' | 'rrp' | 'ecbkey' | 'estr' | 'estravg' | 'boe' | 'boc' | 'ust' | 'h15' | 'riks' | 'nbp'; key: string; name: string; by: string; note: string; fresh?: number };
const LOAN = 'It is a benchmark, not a loan offer: your contract says what you pay on top of it.';
const MARGIN = 'It is a policy rate, not a loan offer: your contract says what you pay.';
const RATES: [RegExp, Rate][] = [
  [/sofr.*\b30[- ]?day|\b30[- ]?day.*sofr/i, { source: 'nyfed', key: 'SOFR30', name: '30-day average SOFR', by: 'the New York Fed', note: LOAN }],
  [/sofr.*\b90[- ]?day|\b90[- ]?day.*sofr/i, { source: 'nyfed', key: 'SOFR90', name: '90-day average SOFR', by: 'the New York Fed', note: LOAN }],
  [/sofr.*\b180[- ]?day|\b180[- ]?day.*sofr/i, { source: 'nyfed', key: 'SOFR180', name: '180-day average SOFR', by: 'the New York Fed', note: LOAN }],
  [/\bsofr\b|secured overnight/i, { source: 'nyfed', key: 'SOFR', name: 'SOFR (overnight)', by: 'the New York Fed', note: LOAN }],
  [/\bobfr\b|overnight bank funding/i, { source: 'nyfed', key: 'OBFR', name: 'the Overnight Bank Funding Rate', by: 'the New York Fed', note: `It covers loans between banks and some of their deposits for one night without security, so it is not SOFR, which comes from loans against Treasuries. The value of a day comes out on the next business day. ${LOAN}` }],
  [/\btgcr\b|tri-?party general/i, { source: 'nyfed', key: 'TGCR', name: 'the Tri-Party General Collateral Rate', by: 'the New York Fed', note: LOAN }],
  [/\bbgcr\b|broad general/i, { source: 'nyfed', key: 'BGCR', name: 'the Broad General Collateral Rate', by: 'the New York Fed', note: LOAN }],
  [/(fed|federal|fomc).*(target|policy|range|upper|lower|bound)|(lower|upper|bottom|top|target|range).*(fed|federal) funds|\bfomc\b/i, { source: 'nyfed', key: 'TARGET', name: 'the federal funds target range', by: 'the New York Fed', note: MARGIN }],
  [/^(?=[^]*\b(?:reverse repo(?:s|rates?)?|reverse repurchase)\b)(?=[^]*\b(?:fed|federal reserve|FOMC|US|U\.S\.|american)\b)(?![^]*\b(?:RBI|Reserve Bank of India|State Bank of Pakistan|Bangladesh Bank)\b)|\bon ?rrp\b/i, { source: 'rrp', key: 'RRP', name: 'the offering rate of the overnight reverse repurchase facility of the Federal Reserve', by: 'the New York Fed', note: 'It is what the Federal Reserve pays to money market funds and banks that lend it cash for one night against Treasuries, not a loan offer.' }],
  [/\beffr\b|fed(eral)? funds|federal reserve.*rate|\bfed rate\b/i, { source: 'nyfed', key: 'EFFR', name: 'the effective federal funds rate', by: 'the New York Fed', note: LOAN }],
  [/\bsonia\b|sterling overnight/i, { source: 'boe', key: 'IUDSOIA', name: 'SONIA', by: 'the Bank of England', note: LOAN }],
  [/bank of england|\bboe\b|(uk|british|england).*(base|bank|policy) rate|(?<!\bcentral )\bbank rate\b/i, { source: 'boe', key: 'IUDBEDR', name: 'the Bank Rate of the Bank of England', by: 'the Bank of England', note: MARGIN }],
  [/(?=.*(?:€str|\bestr\b|euro short[- ]?term))(?=.*\b(?:compound\w*|average))(?=.*\b(?:(?:one|1)[- ]weeks?)\b)/i, { source: 'estravg', key: 'EU000A2QQF16', name: 'the compounded €STR average over one week', by: 'the ECB', note: LOAN }],
  [/(?=.*(?:€str|\bestr\b|euro short[- ]?term))(?=.*\b(?:compound\w*|average))(?=.*\b(?:(?:one|1)[- ]months?)\b)/i, { source: 'estravg', key: 'EU000A2QQF24', name: 'the compounded €STR average over one month', by: 'the ECB', note: LOAN }],
  [/(?=.*(?:€str|\bestr\b|euro short[- ]?term))(?=.*\b(?:compound\w*|average))(?=.*\b(?:(?:three|3)[- ]months?)\b)/i, { source: 'estravg', key: 'EU000A2QQF32', name: 'the compounded €STR average over three months', by: 'the ECB', note: LOAN }],
  [/(?=.*(?:€str|\bestr\b|euro short[- ]?term))(?=.*\b(?:compound\w*|average))(?=.*\b(?:(?:six|6)[- ]months?)\b)/i, { source: 'estravg', key: 'EU000A2QQF40', name: 'the compounded €STR average over six months', by: 'the ECB', note: LOAN }],
  [/(?=.*(?:€str|\bestr\b|euro short[- ]?term))(?=.*\b(?:compound\w*|average))(?=.*\b(?:(?:twelve|12)[- ]months?|(?:one|1)[- ]year)\b)/i, { source: 'estravg', key: 'EU000A2QQF57', name: 'the compounded €STR average over twelve months', by: 'the ECB', note: LOAN }],
  [/€str|\bestr\b|euro short[- ]?term/i, { source: 'estr', key: 'WT', name: 'the euro short-term rate (€STR)', by: 'the ECB', note: LOAN }],
  [/(ecb|euro).*deposit|deposit facility/i, { source: 'ecbkey', key: 'DFR', name: 'the deposit facility rate of the ECB', by: 'the ECB', note: MARGIN }],
  [/(ecb|euro).*marginal|marginal lending/i, { source: 'ecbkey', key: 'MLFR', name: 'the marginal lending rate of the ECB', by: 'the ECB', note: MARGIN }],
  [/(ecb|euro(pean|zone)?).*(refi|main|key|policy)|main refinancing/i, { source: 'ecbkey', key: 'MRR_FR', name: 'the main refinancing rate of the ECB', by: 'the ECB', note: MARGIN }],
];
/** These come before the list of what we leave out, because their names hold words from it. */
const DEBT = 'This is what the US government pays on average on all such debt that is still open. It is not the yield of a new one, and not a loan offer.';
const debt = (key: string, what: string): Rate => ({ source: 'ust', key, name: `the average interest rate on ${what}`, by: 'the US Treasury', note: DEBT, fresh: 45 });
const CORRA: Rate = { source: 'boc', key: 'AVG.INTWO', name: 'the Canadian Overnight Repo Rate Average (CORRA)', by: 'the Bank of Canada', note: 'It is the average cost of borrowing for one night against Canadian government debt. It is published on the next business day, and it is not the target of the central bank. Your contract says which days it uses, how it compounds and which margin comes on top.', fresh: 10 };
const RIKS: Rate = { source: 'riks', key: 'SECBREPOEFF', name: 'the policy rate of the Riksbank', by: 'the Riksbank (Sweden)', note: MARGIN, fresh: 10 };
const NBP: Rate = { source: 'nbp', key: 'ref', name: 'the reference rate of Narodowy Bank Polski', by: 'Narodowy Bank Polski (Poland)', note: MARGIN, fresh: 10 };
const FIRST: [RegExp, Rate][] = [
  [/(canad\w*).*\bprime\b|\bprime\b.*canad/i, { source: 'boc', key: 'V80691311', name: 'the usual prime rate of Canadian banks', by: 'the Bank of Canada', note: 'Each bank sets its own prime rate, and a loan adds its own margin to it.', fresh: 14 }],
  [/canad\w*.*\b(policy|overnight|key|benchmark|target)\b.*\brates?\b|\b(policy|overnight|key|benchmark|target)\b.*\brates?\b.*canad|canad\w*.*\btarget for the overnight|bank of canada('s)? (current )?(interest )?rate\b/i, { source: 'boc', key: 'V39079', name: 'the policy interest rate of the Bank of Canada', by: 'the Bank of Canada', note: MARGIN, fresh: 10 }],
];
/** Only a question made of these words is about exactly these rates. "French", "real", "new" or "13-week" makes it another one. */
const PLAIN = new Set('a an and are as at average avg bank banks bill bills bond bonds canada canada\'s canadian central current currently date day for from government how in interest is it its key latest lending marketable me most newest note notes now of on or outstanding overnight policy prime published rate rates recent s set standard states target tell the to today treasuries treasury u.s u.s. united us usual what what\'s which jan january feb february mar march apr april may jun june jul july aug august sep sept september oct october nov november dec december'.split(' '));
const plain = (t: string) => !/\d[- ]*days?\b/i.test(t) && t.toLowerCase().replace(/’/g, "'").split(/[\s,;:?!()"]+/).every((w) => { const x = w.replace(/\.$/, ''); return !x || PLAIN.has(x) || PLAIN.has(w) || /^(20\d\d|\d{1,2}(st|nd|rd|th)?|20\d\d-\d\d-\d\d)$/.test(x); });
const MONTH = '(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*';
const FED = 'the Federal Reserve (H.15)';
const WORDS: [RegExp, string][] = [[/\bone\b/gi, '1'], [/\btwo\b/gi, '2'], [/\bthree\b/gi, '3'], [/\bfour\b/gi, '4'], [/\bfive\b/gi, '5'], [/\bsix\b/gi, '6'], [/\bseven\b/gi, '7'], [/\bten\b/gi, '10'], [/\btwenty\b/gi, '20'], [/\bthirty\b/gi, '30']];
/** A word outside this list ("Portugal", "spread", "auction", "mortgage", "average") makes it another question. */
const KNOWN = new Set(`a an and as at be bank banks benchmark bill bills board bond bonds cash check close cmt constant credit current currently daily date day does equal fed federal figure find for from get give government h.15 how i in indexed inflation inflation-indexed interest is it journal key know latest lending level loan look major market marketable maturity maturities me much my need newest nominal note notes now of on our percent percentage please primary prime protected published rate rates real recent reference release reported reserve reserve's right secondary securities security show standing street t t-bill t-bills t-bond t-bonds t-note t-notes tbill tbills tell that the their these this tips to today today's treasury treasury's treasuries u.s u.s. united us states usa value wall was what what's which window wsj yield yielding yields you your
 discount jan january feb february mar march apr april may jun june jul july aug august sep sept september oct october nov november dec december`.split(/\s+/));
/** US rates of the H.15 release. */
function release(q: string): Rate | undefined {
  // The terms go first, then the dates. A number that is left over ("2- and 10-year") is a second term.
  const terms: string[] = [], rest = WORDS.reduce((s, [r, n]) => s.replace(r, n), q.replace(/[’`]/g, "'"))
    .replace(/(?<![\d.-])(\d{1,3})[- ]?(years?|yrs?|y|months?|mo|m|weeks?|wks?)\b(?![- ]old)/gi, (_, d: string, u: string) => { const n = +d, k = u[0]!.toLowerCase(); terms.push(k === 'y' ? `${n}Y` : k === 'w' ? ({ 4: '1M', 13: '3M', 26: '6M', 52: '1Y' } as Record<number, string>)[n] ?? '?' : n === 12 ? '1Y' : `${n}M`); return ' '; })
    .replace(new RegExp(`\\b\\d{4}-\\d\\d(?:-\\d\\d)?\\b|\\b${MONTH}\\.? \\d{1,2}(?:st|nd|rd|th)?\\b|\\b\\d{1,2}(?:st|nd|rd|th)? ${MONTH}\\b|\\b20\\d\\d\\b`, 'gi'), ' ');
  const words = rest.toLowerCase().split(/[\s,;:?!()"%/]+/).map((w) => w.replace(/^[-.']+|[-.']+$/g, '')).filter(Boolean), has = (...w: string[]) => w.some((x) => words.includes(x));
  if (words.some((w) => !KNOWN.has(w))) return undefined;
  const bill = has('t-bill', 't-bills', 'tbill', 'tbills', 'bill', 'bills'), paper = bill || has('treasury', "treasury's", 'treasuries', 't-note', 't-notes', 't-bond', 't-bonds', 'cmt', 'tips') || (has('constant') && has('maturity', 'maturities')) || (has('us', 'u.s', 'usa', 'united') && has('bond', 'bonds', 'note', 'notes'));
  if (has('prime')) return paper || terms.length || has('discount', 'window') ? undefined : { source: 'h15', key: 'PRIME', name: 'the US bank prime loan rate', by: FED, note: 'It is the rate that most of the 25 largest US banks post. Each bank sets its own, and a loan adds its own margin to it.', fresh: 8 };
  if (has('discount') || (has('primary') && has('credit'))) {
    if (!bill || has('credit', 'window')) return paper || terms.length || (has('secondary') && has('credit')) || !(has('window') || has('primary') || has('fed', 'federal')) ? undefined : { source: 'h15', key: 'DISCOUNT', name: 'the US discount window rate for primary credit', by: FED, note: 'It is what a sound bank pays at the Federal Reserve, not a loan offer for a person or a company.', fresh: 8 };
  }
  if (!paper || terms.length !== 1) return undefined;
  const term = terms[0]!, said = term.replace(/(\d+)(.)/, (_, n, u) => `${n}-${u === 'Y' ? 'year' : 'month'}`);
  if (has('tips', 'inflation', 'inflation-indexed', 'real')) return !bill && /^(5|7|10|20|30)Y$/.test(term) ? { source: 'h15', key: `REAL${term}`, name: `the ${said} real yield of US Treasury TIPS`, by: FED, note: 'It is the yield above inflation, at constant maturity.', fresh: 8 } : undefined;
  // The yield of a bill is told by the yield curve, and its rate by the discount rate.
  if (bill && !has('yield', 'yields', 'yielding')) return /^(3M|6M|1Y)$/.test(term) ? { source: 'h15', key: `BILL${term}`, name: `the ${said} US Treasury bill rate (secondary market)`, by: FED, note: 'It is on a discount basis, so the investment yield of the same bill is a little higher.', fresh: 8 } : undefined;
  return /^((1|3|6)M|(1|2|3|5|7|10|20|30)Y)$/.test(term) ? { source: 'h15', key: `CMT${term}`, name: `the ${said} US Treasury yield (constant maturity)`, by: FED, note: `${bill ? 'It is a point on the yield curve, close to the yield of one bill but not the same. ' : ''}It is the yield at the end of that day, not a live price, and not a loan offer.`, fresh: 8 } : undefined;
}
/** The question can name more than one kind of debt. */
const DEBTS: [RegExp, Rate][] = [[/\bbills?\b/i, debt('Treasury Bills', 'US Treasury bills')], [/(?<!floating rate )\bnotes?\b/i, debt('Treasury Notes', 'US Treasury notes')], [/\bbonds?\b/i, debt('Treasury Bonds', 'US Treasury bonds')]];
const MORTGAGE = 'We do not read mortgage rates. Freddie Mac publishes the usual US average, but its terms do not let a program collect it, so we leave it out. An average is also not an offer: only a lender can give you one.';
/** Rates that people ask for by name and that we cannot or must not give. */
const APART: [RegExp, string, string][] = [
  [/sofr.*index|index.*sofr|percentile|volume/i, 'not_covered', 'We read the rate in percent, not an index value, a percentile or a volume.'],
  [/term sofr|sofr.*\b\d+[- ]?month|\d+[- ]?month.*sofr/i, 'not_covered', 'Term SOFR for 1, 3, 6 or 12 months belongs to CME and is not open data, so we do not repeat it. It is not the same as overnight SOFR or its averages: check which one your contract names.'],
  [/^(?![^]*\b(?:SONIA|SOFR|€STR|ESTR|EFFR)\b)(?=[^]*\b(?:mortgage\w*|heloc)\b)|\bmortgage\s+(?:interest\s+)?rates?\b|\bheloc\b/i, 'not_covered', MORTGAGE],
  [/discount (rate|window)|primary credit|iorb|interest on reserve|treasur(?!y\s+(?:analyst|analysts|manager|managers|officer|staff|unit|office|group|operations|function|colleague|colleagues|workbook|sheet|forecast|plan|planning|briefing|team|desk|department|memo|report|note to|spreadsheet|dashboard|review|committee|model|policy))|t-?bill|bund|gilt|yield/i, 'not_covered', 'We read the US Treasury yields for one term at a time (1, 3 or 6 months, 1 to 30 years), the real yields of TIPS, and the US discount window rate. We do not read this one. Name one term, for example "10-year Treasury yield".'],
  [/\blibor\b/i, 'ended', 'LIBOR is not published any more: the last US dollar settings ended in 2024. A number that looks like a current LIBOR is not one. US contracts mostly moved to SOFR, and sterling contracts to SONIA.'],
  [/euribor/i, 'not_covered', 'Euribor belongs to its administrator (EMMI) and is not open data, so we do not repeat it. The euro short-term rate (€STR) of the ECB is open, but it is not the same rate.'],
  [/\bprime\b/i, 'not_covered', 'We read the prime rate of US banks and the usual one of Canadian banks. This question seems to be about another rate.'],
  [/\b(boj|japan\w*|tona|canad\w*|corra|australia\w*|rba|swiss|switzerland|saron|india|brazil\w*|selic|chin\w+|lpr|mexic\w*|norw\w+|swed\w+|korea\w*)\b/i, 'not_covered', 'We do not read this rate of this country or central bank.'],
  [/^(?![^]*\b(?:SONIA|SOFR|€STR|ESTR|EFFR)\b)[^]*\b(mortgage\w*|home loan|refinanc\w* (a |my )?(home|house|loan)|fha|jumbo|heloc|home equity|pmms|freddie)\b/i, 'not_covered', MORTGAGE],
];

/** The notices that the publishers ask for. */
const TERMS: Record<Rate['source'], string> = {
  nyfed: 'The New York Fed reference rates are subject to the Terms of Use posted at newyorkfed.org. The New York Fed is not responsible for this copy and does not endorse this service.',
  boe: 'Contains Bank of England data licensed under the Open Government Licence v3.0.',
  boc: 'Source: Bank of Canada.', ust: 'Source: US Treasury Fiscal Data.', h15: 'Source: Board of Governors of the Federal Reserve System, H.15 Selected Interest Rates.',
  riks: 'Source: Sveriges Riksbank.', nbp: 'Source: Narodowy Bank Polski.', ecbkey: 'Source: ECB statistics.', estr: 'Source: ECB statistics.', estravg: 'Source: ECB statistics.', rrp: 'Source: Federal Reserve Bank of New York, Markets Data.',
};
const csv = (text: string) => { const [h, ...rows] = text.trim().split(/\r?\n/).map((l) => l.split(',').map((x) => x.trim())); return rows.map((r) => Object.fromEntries(h.map((k, i) => [k, r[i] ?? '']))); };
const number = (s: unknown) => { const n = (typeof s === 'string' && s.trim()) || typeof s === 'number' ? Number(s) : NaN; return Number.isFinite(n) ? n : null; };
const text = async (url: string, seconds: number) => { const r = await grab(url, {}, seconds); if (!r) throw new UpstreamError(`${new URL(url).host}: HTTP 404`); return r.text(); };

/** The newest value of a daily list, and the first day on which it stood there. No first day when the list does not show the change. */
export function lately(rows: [string, number | null][]): Point | null {
  const l = rows.filter((x): x is [string, number] => x[1] !== null && /^\d{4}-\d\d-\d\d$/.test(x[0])).sort((a, b) => (a[0] < b[0] ? -1 : 1)), end = l.at(-1); if (!end) return null;
  let i = l.length - 1; while (i > 0 && l[i - 1]![1] === end[1]) i--; return { pct: end[1], date: end[0], ...(i > 0 ? { since: l[i]![0] } : {}) };
}
/** The H.15 page: five days in columns, and sections that repeat the names of the terms. */
export function h15(page: string): Table {
  const out: Table = {}, cells = (row: string) => [...row.matchAll(/<t[hd]\b[^>]*>([\s\S]*?)<\/t[hd]>/g)].map((m) => m[1]!.replace(/<a\b[\s\S]*?<\/a>/g, '').replace(/<[^<>]+>|&nbsp;/g, ' ').replace(/\s+/g, ' ').trim());
  const MON = 'JanFebMarAprMayJunJulAugSepOctNovDec'; let days: (string | null)[] = [], part = '';
  for (const [, row] of page.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/g)) {
    const [name = '', ...v] = cells(row!);
    if (name === 'Instruments') { days = v.map((x) => { const m = /^(\d{4}) ([A-Z][a-z]{2}) (\d{1,2})\b/.exec(x), i = m ? MON.indexOf(m[2]!) : -1; return i < 0 ? null : `${m![1]}-${String(i / 3 + 1).padStart(2, '0')}-${m![3]!.padStart(2, '0')}`; }); continue; }
    if (v.every((x) => !x)) { if (name) part = name; continue; }
    const term = /^(\d+)-(month|year)$/.exec(name), t = term ? `${term[1]}${term[2] === 'year' ? 'Y' : 'M'}` : '';
    const key = name === 'Bank prime loan' ? 'PRIME' : name === 'Discount window primary credit' ? 'DISCOUNT' : !t ? '' : part === 'Nominal' ? `CMT${t}` : part === 'Inflation indexed' ? `REAL${t}` : part.startsWith('Treasury bills') ? `BILL${t}` : '';
    if (key) for (let i = Math.min(v.length, days.length) - 1; i >= 0; i--) { const n = number(v[i]); if (n !== null && days[i]) { out[key] = { pct: n, date: days[i]! }; break; } }
  }
  return out;
}
const READ: Record<Rate['source'], (now: number) => Promise<Table>> = {
  async nyfed() {
    type Ref = { effectiveDate: string; type: string; percentRate?: number; targetRateFrom?: number; targetRateTo?: number; average30day?: number; average90day?: number; average180day?: number };
    const [r, h] = await Promise.all([grabJson<{ refRates: Ref[] }>('https://markets.newyorkfed.org/api/rates/all/latest.json'), grabJson<{ refRates: Ref[] }>('https://markets.newyorkfed.org/api/rates/unsecured/effr/last/250.json').catch(() => null)]), held = lately((h?.refRates ?? []).map((x) => [x.effectiveDate, x.targetRateTo ?? null]));
    const out: Table = {};
    for (const x of r?.refRates ?? []) {
      const put = (k: string, n?: number, low?: number) => { if (typeof n === 'number') out[k] = { pct: n, date: x.effectiveDate, ...(low === undefined ? {} : { low }) }; };
      if (x.type === 'SOFRAI') { put('SOFR30', x.average30day); put('SOFR90', x.average90day); put('SOFR180', x.average180day); } else put(x.type, x.percentRate);
      if (x.type === 'EFFR') put('TARGET', x.targetRateTo, x.targetRateFrom);
    }
    if (out.TARGET && held?.since && held.pct === out.TARGET.pct && held.date === out.TARGET.date) out.TARGET.since = held.since;
    return out;
  },
  async rrp() { const r = await grabJson<{ repo?: { operations?: { operationDate?: string; operationMethod?: string; term?: string; details?: { percentOfferingRate?: number }[] }[] } }>('https://markets.newyorkfed.org/api/rp/reverserepo/fixed/results/last/120.json'), p = lately((r?.repo?.operations ?? []).filter((x) => x.term === 'Overnight' && x.operationMethod === 'Fixed Rate' && typeof x.details?.[0]?.percentOfferingRate === 'number').map((x) => [String(x.operationDate), x.details![0]!.percentOfferingRate!])); const out: Table = {}; if (p) out.RRP = p; return out; },
  async estravg() { const keys = ['EU000A2QQF16', 'EU000A2QQF24', 'EU000A2QQF32', 'EU000A2QQF40', 'EU000A2QQF57'], rows = csv(await text(`https://data-api.ecb.europa.eu/service/data/EST/B.${keys.join('+')}.CR?lastNObservations=5&format=csvdata`, 50)), out: Table = {}; for (const k of keys) { const p = lately(rows.filter((x) => x.KEY?.includes(k)).map((x) => [x.TIME_PERIOD!, number(x.OBS_VALUE)])); if (p) out[k] = p; } return out; },
  async ecbkey() { const rows = csv(await text('https://data-api.ecb.europa.eu/service/data/FM/D.U2.EUR.4F.KR.MRR_FR+DFR+MLFR.LEV?lastNObservations=500&format=csvdata&detail=dataonly', 50)), out: Table = {}; for (const k of ['MRR_FR', 'DFR', 'MLFR']) { const p = lately(rows.filter((x) => x.PROVIDER_FM_ID === k).map((x) => [x.TIME_PERIOD!, number(x.OBS_VALUE)])); if (p) out[k] = p; } return out; },
  /** The file holds the rates in force with the day from which each one holds. */
  async nbp(now) { const t = await text('https://static.nbp.pl/dane/stopy/stopy_procentowe.xml', 20), tag = /<pozycja\b[^>]*\bid="ref"[^>]*>/.exec(t)?.[0] ?? '', pct = /\boprocentowanie="(\d{1,2},\d{1,2})"/.exec(tag)?.[1], since = /\bobowiazuje_od="(\d{4}-\d\d-\d\d)"/.exec(tag)?.[1]; return pct && since && Date.parse(since) <= now ? { ref: { pct: Number(pct.replace(',', '.')), date: new Date(now).toISOString().slice(0, 10), since } } as Table : {}; },
  async riks() { const r = await grabJson<{ date: string; value: number }[]>(`https://api.riksbank.se/swea/v1/Observations/SECBREPOEFF/${new Date(Date.now() - 500 * 864e5).toISOString().slice(0, 10)}`, {}, 12, 1, 400, true), p = lately((r ?? []).map((x) => [x.date, number(x.value)])); const out: Table = {}; if (p) out.SECBREPOEFF = p; return out; },
  async estr() {
    const r = csv(await text('https://data-api.ecb.europa.eu/service/data/EST/B.EU000A2X2A25.WT?lastNObservations=1&format=csvdata&detail=dataonly', 50))[0]; const n = number(r?.OBS_VALUE); const out: Table = {}; if (n !== null) out.WT = { pct: n, date: r.TIME_PERIOD }; return out;
  },
  async boc() {
    const out: Table = {};
    for (const k of ['V39079', 'V80691311', 'AVG.INTWO']) {
      const r = await grabJson<{ observations?: Record<string, any>[] }>(`https://www.bankofcanada.ca/valet/observations/${k}/json?recent=400`), p = lately((r?.observations ?? []).map((x) => [String(x.d), number(x[k]?.v)]));
      if (p) out[k] = p;
    }
    return out;
  },
  async ust() {
    const r = await grabJson<{ data?: { record_date: string; security_type_desc: string; security_desc: string; avg_interest_rate_amt: string }[] }>('https://api.fiscaldata.treasury.gov/services/api/fiscal_service/v2/accounting/od/avg_interest_rates?sort=-record_date&page%5Bsize%5D=30');
    const out: Table = {}, day = r?.data?.[0]?.record_date;
    for (const x of r?.data ?? []) { const n = number(x.avg_interest_rate_amt); if (n !== null && x.record_date === day && x.security_type_desc === 'Marketable') out[x.security_desc] = { pct: n, date: x.record_date }; }
    return out;
  },
  async h15() { return h15(await text('https://www.federalreserve.gov/releases/h15/', 25)); },
  async boe(now) {
    const M = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const d = new Date(now - 400 * 864e5);
    const rows = csv(await text(`https://www.bankofengland.co.uk/boeapps/database/_iadb-fromshowcolumns.asp?csv.x=yes&Datefrom=${String(d.getUTCDate()).padStart(2, '0')}/${M[d.getUTCMonth()]}/${d.getUTCFullYear()}&Dateto=now&SeriesCodes=IUDBEDR,IUDSOIA&CSVF=TN&UsingCodes=Y&VPD=Y&VFD=N`, 25));
    const out: Table = {};
    for (const r of rows) for (const k of ['IUDBEDR', 'IUDSOIA']) { const n = number(r[k]); const m = /^(\d{2}) (\w{3}) (\d{4})$/.exec(r.DATE); if (n !== null && m) { const date = `${m[3]}-${String(M.indexOf(m[2]) + 1).padStart(2, '0')}-${m[1]}`, was = out[k]; out[k] = { pct: n, date, ...(was && was.pct !== n ? { since: date } : was?.since ? { since: was.since } : {}) }; } }
    return out;
  },
};
export type ReadRates = (s: Rate['source'], now: number) => Promise<Table>;
export const reader = (open: Open = new Map()): ReadRates => (s, now) => cached(open, `rates ${s}`, 1800, () => READ[s](now));

/** The day, month and year that a question names. "May" alone can be the verb. */
function dated(t: string): { y: number | null; m: number | null; d: number | null } {
  const iso = /\b(\d{4})-(\d{2})(?:-(\d{2}))?\b/.exec(t);
  if (iso) return { y: +iso[1], m: +iso[2], d: iso[3] ? +iso[3] : null };
  const num = (x: string) => 'janfebmaraprmayjunjulaugsepoctnovdec'.indexOf(x.slice(0, 3).toLowerCase()) / 3 + 1;
  const y = /\b(19\d\d|20\d\d)\b/.exec(t)?.[1];
  const a = new RegExp(`\\b${MONTH}\\.? (\\d{1,2})(?:st|nd|rd|th)?\\b`, 'i').exec(t), b = new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)? (?:of )?${MONTH}\\b`, 'i').exec(t);
  const c = new RegExp(`\\b(?:in|for|during|of|since) (?:early |mid |late )?${MONTH}\\b`, 'i').exec(t) ?? new RegExp(`\\b${MONTH}\\.?,? (?:19|20)\\d\\d\\b`, 'i').exec(t);
  const m = a ? num(a[1]) : b ? num(b[2]) : c ? num(c[1]) : null;
  return { y: y ? +y : null, m, d: a ? +a[2] : b ? +b[1] : null };
}

/** The pages of central banks whose terms or servers do not let us read the number. */
const PAGES: [RegExp, string, string][] = [
  [/\b(?:boj|japan\w*|tona)\b/i, 'the Bank of Japan', 'https://www.boj.or.jp/en/mopo/'], [/\b(?:rba|australia\w*)\b/i, 'the Reserve Bank of Australia', 'https://www.rba.gov.au/statistics/cash-rate/'],
  [/\b(?:swiss|switzerland|snb|saron)\b/i, 'the Swiss National Bank', 'https://www.snb.ch/en/'], [/\bnorw\w+/i, 'Norges Bank', 'https://www.norges-bank.no/en/'],
  [/\b(?:danmarks nationalbank|nationalbanken|denmark)\b/i, 'Danmarks Nationalbank', 'https://www.nationalbanken.dk/en'],
  [/\b(?:rbi|india)\b/i, 'the Reserve Bank of India', 'https://www.rbi.org.in/'], [/\b(?:brazil\w*|selic)\b/i, 'the Central Bank of Brazil', 'https://www.bcb.gov.br/en'],
];
const PRIMARY: Rate = { source: 'h15', key: 'DISCOUNT', name: 'the US discount window rate for primary credit', by: FED, note: 'It is what a sound bank pays at the Federal Reserve, not a loan offer for a person or a company.', fresh: 8 };
const OTHER_BANK = /\b(?:Magyar Nemzeti Bank|Narodowy Bank Polski|Czech National Bank|Česká národní banka|National Bank of (?!Canada)\p{Lu}\p{L}+|Central Bank of (?:the )?(?:Republic of )?\p{Lu}\p{L}+(?: \p{Lu}\p{L}+)?|Banco Central (?:del?|do) (?:la )?\p{Lu}\p{L}+|Banco de (?:México|Mexico|la República)|Banxico|Bank of (?:Korea|Israel|Thailand|Japan|Mexico|Ghana|Uganda|Zambia|Tanzania|Jamaica|Mongolia)|Bank Indonesia|Bank Negara Malaysia|Bangko Sentral ng Pilipinas|State Bank of (?:Vietnam|Pakistan)|People['’]s Bank of China|Reserve Bank of (?:India|Australia|New Zealand|Fiji|Malawi|Zimbabwe)|South African Reserve Bank|Norges Bank|Sveriges Riksbank|Riksbank|Danmarks Nationalbank|Swiss National Bank|Hong Kong Monetary Authority|Monetary Authority of Singapore|Saudi Central Bank)\b/u;
export async function rates(q: { rate: string; question?: string }, read: ReadRates = reader(), now = Date.now()): Promise<Answer> {
  // "Our UK treasury dashboard" is a team and no kind of debt.
  const t = clean(q.rate, 300).replace(/\btreasury (?=(?:analyst|analysts|manager|managers|officer|staff|unit|office|group|operations|function|colleague|colleagues|workbook|sheet|forecast|plan|planning|dashboard|team|desk|department|report|system|policy|model|function|page)s?\b)/gi, '');
  if (!t) throw new InputError('Give "rate", for example SOFR, federal funds, ECB deposit rate or SONIA.');
  // Another central bank than the ones that we read: its rate must not get the number of the ECB or of the Bank of England.
  // "The ECB's compounded €STR index": a level such as 108.4, and no percentage.
  if (/(?:€STR|\bESTR|euro short-term rate)\b[^.?!]{0,20}(?<!\bnot (?:the |an )?)\bindex\b(?!-(?:linked|based|tied)| (?:linked|based|tied) (?:loan|bond|contract|mortgage|product))/i.test(q.question || t) && !/\bnot\s+(?:the\s+|an\s+)?index\b|\bSOFR\b/i.test(q.question || t)) return { status: 'not_covered', rate: t.slice(0, 80), rate_pct: null, rate_low_pct: null, date: null, source: null, as_of: new Date(now).toISOString(), answer: 'Not read: you ask for the level of the compounded €STR index, and we read the overnight rate and its averages in percent. The percentage would be a wrong answer. The ECB publishes the index each TARGET working day in its data portal (data.ecb.europa.eu) and on its page on the €STR, with a reference date for each level. For the interest between two payment dates, divide the later level by the earlier one and take away 1: that is the interest for the whole time, and no yearly rate.' };
  const banks = [...new Set((q.question || t).match(new RegExp(OTHER_BANK.source, 'gu')) ?? [])], bank = banks.length ? [banks.length > 1 ? 'a central bank that we do not read' : banks[0]!] : null; if (bank && !/\b(?:ECB|European Central Bank|Federal Reserve|Fed|FOMC|New York Fed|Bank of England|Bank of Canada|SOFR|SONIA|€STR|ESTR|EFFR)\b|\b(?:[Ff]ederal funds|[Ff]ed funds|[Uu]S|U\.S\.|[Tt]reasur\w+|[Pp]rime rate|CORRA|[Ee]uro short-term)\b/.test(q.question || t)) return { status: 'not_covered', rate: t.slice(0, 80), rate_pct: null, rate_low_pct: null, date: null, source: null, as_of: new Date(now).toISOString(), answer: `Not read: ${bank[0]} sets this rate, and we have no source for it, so we give no number and no day. The rate of another central bank would be a wrong answer. Its own website names the rate, the decision and the day from which it applies. A policy rate is what the central bank pays or charges banks. What you pay stands in your own contract.` };
  // "Our loan is SOFR plus 2.25%": the all-in rate, and the interest for some days.
  const full = q.question || t, plus = /\b((?:term |overnight )?SOFR|€STR|ESTR|SONIA|prime(?: rate)?|(?:the )?Bank Rate|federal funds(?: rate)?|EFFR)\s*(?:plus|\+)\s*(\d{1,2}(?:\.\d+)?)\s*(%|percent(?:age points)?|bps|basis points)/i.exec(full);
  if (plus && !/\bterm\b/i.test(plus[1]!)) {
    const base = await rates({ rate: plus[1]!, question: '' }, read, now), add = Number(plus[2]) / (/^b/i.test(plus[3]!) ? 100 : 1); if (typeof base.rate_pct !== 'number') return base;
    const all = Number((base.rate_pct + add).toFixed(5)), d = /\b(\d{1,3})\s*days?\b/i.exec(full), money = /(?:\b(?:on|of|for)\s+)?([$€£])?\s?(\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d{4,}(?:\.\d+)?|\d+(?:\.\d+)?\s?(?:million|m\b))/i.exec(full.replace(/\b(?:19|20)\d\d\b/g, ' ')), year = /\/\s?365\b/.test(full) || /SONIA|Bank Rate/i.test(plus[1]!) && !/\/\s?360/.test(full) ? 365 : 360;
    const sum = money ? Number(money[2]!.replace(/[^\d.]/g, '')) * (/m/i.test(money[2]!) ? 1e6 : 1) : 0, n = (x: number) => x.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }), interest = d && sum ? sum * all / 100 * Number(d[1]) / year : null;
    return { ...base, all_in_pct: all, margin_pct: add, ...(interest === null ? {} : { interest: Math.round(interest * 100) / 100 }), answer: `Your rate is ${all}% with the newest value: ${base.rate_pct}% plus ${add} points.${interest === null ? '' : ` For ${d![1]} days on ${n(sum)} that is ${n(interest)} of interest, counted as actual/${year} and without compounding. A loan that sets the rate each day, or on another day, gives another sum.`} ${base.answer}` };
  }
  // Two rates of the ECB in one question.
  const ecb = ([['main refinancing', /main refinanc\w*|\brefi\b/i], ['deposit facility', /deposit (?:facility|rate)/i], ['marginal lending', /marginal lending/i]] as const).filter(([, r]) => r.test(q.question || t));
  if (ecb.length > 1 && /\b(?:ecb|euro\w*)\b/i.test(q.question || t)) { const rest = ecb.reduce((s, [, r]) => s.replace(new RegExp(r.source, 'gi'), ' '), q.question || t), all = await Promise.all(ecb.map(([n]) => rates({ rate: `ECB ${n} rate`, question: rest }, read, now))); return { ...all[0]!, rates: all.map((a, i) => ({ rate: ecb[i]![0], rate_pct: a.rate_pct, date: a.date })), answer: all.map((a) => a.answer).join(' ') }; }
  const as_of = new Date(now).toISOString();
  const none = { rate_pct: null, rate_low_pct: null, date: null, source: null, as_of };
  const kinds = plain(t) && /\b(average|avg)\b/i.test(t) && /\btreasury\b/i.test(t) && !/canad/i.test(t) ? DEBTS.filter(([r]) => r.test(t)).map(([, x]) => x) : [];
  const canada = `${q.question ?? ''} ${t}`, first = kinds[0] ?? (/\bbank of canada\b/i.test(canada) && /\btarget for the overnight rate\b|\bovernight rate target\b|\bpolicy interest rate\b/i.test(canada) && !/\b(?:corra|average|prime|mortgage\w*|yields?|bonds?|bills?|forecast\w*|history|historical|highest|lowest)\b/i.test(canada) ? FIRST.find(([, r]) => r.key === 'V39079')?.[1] : undefined) ?? (/\bprimary credit\b(?! (?:facility|line|agreement|card))/i.test(canada) && /\b(?:discount window|federal reserve|fed)\b/i.test(canada) && !/\b(?:secondary|seasonal) credit\b|\b(?:spread|history|historical|forecast\w*|SOFR|€STR|ESTR|SONIA|EFFR|bills?|notes?|bonds?|yields?|prime|mortgage\w*|federal funds)\b/i.test(canada) ? PRIMARY : undefined) ?? (/\bcorra\b|\bcanadian overnight repo rate\b/i.test(t) && !/\b(?:term corra|index|compound\w*|forecast\w*|history|historical|highest|lowest|spread|\d+[- ]?(?:day|month)s?)\b/i.test(canada) ? CORRA : undefined) ?? (/\briksbank\b|\bswed\w+\b.*\b(?:policy|repo|key)\b/i.test(t) && !/\b(?:swestr|mortgage\w*|bonds?)\b/i.test(t) ? RIKS : undefined) ?? (/\b(?:narodowy bank polski|nbp|national bank of poland)\b|\b(?:poland|polish)\b.*\breference rate\b/i.test(canada) && /\b(?:reference|policy|key|main)\b[^.?!]{0,20}\brate\b/i.test(canada) && !/\b(?:wibor|polstr|wiron|lombard|deposit|rediscount|discount|mortgage\w*|bonds?|exchange|forecast\w*|history|historical|highest|lowest|average)\b/i.test(canada) ? NBP : undefined) ?? (plain(t) && !/treasury|\b(notes?|bills?|bonds?|average|us|u\.s\.?|united states)(?!\w)/i.test(t) ? FIRST.find(([r]) => r.test(t))?.[1] : undefined) ?? release(t);
  const apart = first ? undefined : APART.find(([r]) => r.test(t));
  const contract = /\b(?:agreement|contract|loan|mortgage|borrow\w*|credit|financing|interest payable)\b/i.test(`${q.question ?? ''} ${t}`) ? ' A policy rate is what the central bank pays or charges banks. What you pay stands in your own contract: its reference rate, its margin and its dates.' : '';
  const unread = (page: (typeof PAGES)[number]) => ({ status: 'not_covered', rate: t.slice(0, 80), ...none, official_page: page[2], answer: `We do not read the rates of ${page[1]}, so we give no number and no guess. Its own page has the rate of today: ${page[2]} .${contract}` });
  if (apart) { const page = /do not read this rate of/.test(apart[2]) ? PAGES.find(([r]) => r.test(t)) : null; return page ? { ...unread(page), status: apart[1] } : { status: apart[1], rate: t.slice(0, 80), ...none, answer: apart[2] }; }
  // The index is a level such as 118.4 that grows each day, and no percentage.
  if (/\b(?:SONIA|SOFR|€STR|ESTR)\s+(?:Compounded\s+|Averages?\s+)?Index\b/i.test(t) && /\bindex\b/i.test(t)) return { status: 'not_covered', rate: t.slice(0, 80), ...none, answer: 'We do not read the level of a compounded index, such as the SONIA Compounded Index or the SOFR Index, so we give no number for it. The daily rate in percent is another figure and cannot take its place: for the interest of a period, divide the index at its end by the index at its start and take off 1: from 100 to 105 is 5% for that period. The central bank that publishes the rate also publishes the index with its dates: the Bank of England for SONIA, the New York Fed for SOFR and the ECB for €STR.' };
  if (/\b(will|forecast|predict\w*|expect\w*|next (week|month|quarter|year|meeting))\b/i.test(t.replace(/\b(?:prepar\w*|writ\w*|build\w*|mak\w*|updat\w*|for)\s+(?:an?|our|my|the|its|their|this)\s+(?:\w+\s+){0,2}forecast\b/gi, ' ')) || /^\s*what will (?!(?:you|we|i)\b)/i.test(q.question ?? '')) return { status: 'not_covered', rate: t.slice(0, 80), ...none, answer: 'We read published rates only. Nobody has published a rate for a day that has not come, and we make no forecast.' };
  // "€STR" alone in the field, and the question asks for its average over three months.
  const found_ = first ?? RATES.find(([r]) => r.test(t))?.[1] ?? null, hit = found_?.source === 'estr' && !/\b(?:not|rather than|instead of|versus|vs|compared? (?:with|to)|and not|overnight|daily)\b/i.test(q.question ?? '') ? RATES.find(([r, x]) => x.source === 'estravg' && r.test(`${t} ${q.question ?? ''}`))?.[1] ?? found_ : found_;
  // "policy rate" alone reached us, but the question names Norway.
  const named = hit ? [] : PAGES.filter(([r]) => r.test(q.question ?? '')); if (named.length === 1) return unread(named[0]!);
  if (!hit) return { status: 'not_covered', rate: t.slice(0, 80), ...none, answer: `${/\b(?:New Zealand|RBNZ|Official Cash Rate|OCR)\b/i.test(t) ? 'Not read: the Official Cash Rate of New Zealand is set by the Reserve Bank of New Zealand, and we have no source for it that we may use. Its own site, rbnz.govt.nz, gives the rate and the day from which it applies' : /^[\w .%-]{1,40}$/.test(t) ? `"${t}" is not a published rate that we read` : 'Not read: we find no published rate in your question that we read'}. We read SOFR and its averages, federal funds, OBFR, TGCR, BGCR, the ECB rates, €STR, the Bank Rate, SONIA, the US prime rate, US Treasury yields, the policy and prime rates of Canada, the policy rates of Sweden and Poland and the average rates on US Treasury debt. We cannot give a personal loan offer: only a lender can.` };
  const all = await read(hit.source, now), p = all[hit.key];
  if (!p || !(p.pct > -5 && p.pct < 100)) throw new UpstreamError(`${hit.source}: no value for ${hit.key}`);
  const said = (q.question ?? '').match(/\b(?:on|in|at|for|during|as of|since)\s+(?:(?:the\s+)?\d{1,2}(?:st|nd|rd|th)?\s+(?:of\s+)?[A-Z][a-z]+\.?,?\s+|[A-Z][a-z]+\.?\s+(?:\d{1,2}(?:st|nd|rd|th)?,?\s+)?)?(?:19|20)\d\d\b/)?.[0], own = dated(t), day = own.y || own.m || own.d || !said ? own : dated(said), [py, pm, pd] = p.date.split('-').map(Number);
  // A day between the newest value and today has no value of its own yet: the newest one is the answer, with its date.
  const asked = day.y && day.m && day.d ? Date.UTC(day.y, day.m - 1, day.d) : null, soon = asked !== null && asked >= Date.parse(p.date) && asked <= now;
  const other = !soon && ((day.y !== null && day.y !== py) || (day.m !== null && day.m !== pm) || (day.d !== null && day.d !== pd));
  const past = /\b(yesterday|ago|last (week|month|quarter|year|january|february|march|april|may|june|july|august|september|october|november|december)|history|historical|average for)\b/i.test(t);
  // An old date needs the history, and we read only the newest value.
  // 03/02 is a day in March for some and in February for others.
  const unclear = /\b\d{1,2}[/.]\d{1,2}[/.]\d{2,4}\b/.test(t) || (/\baverage\b/i.test(t.replace(/\brepo rate average\b/gi, ' ')) && !hit.name.includes('average'));
  if (other || past || unclear) return { status: 'not_covered', rate: hit.name, ...none, last_rate_pct: p.pct, answer: `We read only the newest value of a rate (${p.pct}% for ${p.date}). You seem to ask about another time, or about an average that we do not read, so we do not give the newest number for it.` };
  if (Number.isNaN(Date.parse(p.date))) throw new UpstreamError(`${hit.source}: no date`);
  const lower = p.low !== undefined && /\b(lower|bottom|floor|minimum)\b/i.test(t);
  const days = Math.floor((now - Date.parse(p.date)) / 864e5);
  if (days < 0) throw new UpstreamError(`${hit.source}: a date in the future`);
  const late = days > (hit.fresh ?? 7);
  const range = p.low !== undefined;
  if (kinds.length > 1 && !late) {
    const each = kinds.map((k) => ({ rate: k.name, rate_pct: all[k.key]?.pct ?? null }));
    if (each.some((x) => x.rate_pct === null || !(x.rate_pct > -5 && x.rate_pct < 100))) throw new UpstreamError('ust: a kind of debt is missing');
    return { status: 'published', rate: 'the average interest rates on US Treasury debt', ...none, rates: each, date: p.date, age_days: days, source: hit.by, terms: TERMS.ust, answer: `For ${p.date}, the US Treasury publishes these averages: ${each.map((x) => `${x.rate.replace('the average interest rate on ', '')} ${x.rate_pct}%`).join(', ')}. ${DEBT}` };
  }
  return {
    status: late ? 'stale' : 'published', rate: hit.name, rate_pct: late ? null : lower ? p.low! : p.pct, rate_low_pct: range && !late ? p.low! : null, last_rate_pct: p.pct, date: p.date, in_force_since: p.since ?? null, age_days: days, source: hit.by, terms: TERMS[hit.source], as_of,
    answer: `${hit.name[0].toUpperCase()}${hit.name.slice(1)} is ${range ? `${p.low}% to ${p.pct}%` : `${p.pct}%${/\b(?:in|as|expressed in) (?:basis points|bps)\b/i.test(q.question || t) ? ` (${Number((p.pct * 100).toFixed(4))} basis points)` : ''}`}, published by ${hit.by} for ${p.date}, the newest day that its data had when we read it${hit.note === MARGIN && !p.since ? '. That is the day of the value and not the day on which the rate was set' : ''}.${p.since && hit.note === MARGIN ? ` It took effect on ${p.since}: that is the first day with this value in the data.` : ''}${hit.source === 'nyfed' && !late ? ' The New York Fed publishes the value of a business day on the next business day, so on a weekend or a holiday the newest value is of an earlier day.' : ''}${range ? ` The single number in this answer is the ${lower ? 'bottom' : 'top'} of the range.` : ''}${late ? ` That is ${days} days old, later than normal, so we give no current rate.` : ''} ${hit.note}${hit.key === 'TARGET' ? ' The range is a target that the Federal Reserve sets. The effective federal funds rate (EFFR) is another number: the median of the overnight loans that were really made, weighted by their size, which the New York Fed publishes each business day.' : ''}`,
  };
}
