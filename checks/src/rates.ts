import { InputError, UpstreamError, clean, type Answer } from './errors.ts';
import { grab, grabJson } from './get.ts';
import { cached, type Open } from './price.ts';

export type Point = { pct: number; date: string; low?: number };
export type Table = Record<string, Point>;
type Rate = { source: 'nyfed' | 'ecbkey' | 'estr' | 'boe' | 'boc' | 'ust'; key: string; name: string; by: string; note: string; fresh?: number };
const LOAN = 'It is a benchmark, not a loan offer: your contract says what you pay on top of it.';
const MARGIN = 'It is a policy rate, not a loan offer: your contract says what you pay.';
const RATES: [RegExp, Rate][] = [
  [/sofr.*\b30[- ]?day|\b30[- ]?day.*sofr/i, { source: 'nyfed', key: 'SOFR30', name: '30-day average SOFR', by: 'the New York Fed', note: LOAN }],
  [/sofr.*\b90[- ]?day|\b90[- ]?day.*sofr/i, { source: 'nyfed', key: 'SOFR90', name: '90-day average SOFR', by: 'the New York Fed', note: LOAN }],
  [/sofr.*\b180[- ]?day|\b180[- ]?day.*sofr/i, { source: 'nyfed', key: 'SOFR180', name: '180-day average SOFR', by: 'the New York Fed', note: LOAN }],
  [/\bsofr\b|secured overnight/i, { source: 'nyfed', key: 'SOFR', name: 'SOFR (overnight)', by: 'the New York Fed', note: LOAN }],
  [/\bobfr\b|overnight bank funding/i, { source: 'nyfed', key: 'OBFR', name: 'the Overnight Bank Funding Rate', by: 'the New York Fed', note: LOAN }],
  [/\btgcr\b|tri-?party general/i, { source: 'nyfed', key: 'TGCR', name: 'the Tri-Party General Collateral Rate', by: 'the New York Fed', note: LOAN }],
  [/\bbgcr\b|broad general/i, { source: 'nyfed', key: 'BGCR', name: 'the Broad General Collateral Rate', by: 'the New York Fed', note: LOAN }],
  [/(fed|federal|fomc).*(target|policy|range|upper|lower|bound)|(lower|upper|bottom|top|target|range).*(fed|federal) funds|\bfomc\b/i, { source: 'nyfed', key: 'TARGET', name: 'the federal funds target range', by: 'the New York Fed', note: MARGIN }],
  [/\beffr\b|fed(eral)? funds|federal reserve.*rate|\bfed rate\b/i, { source: 'nyfed', key: 'EFFR', name: 'the effective federal funds rate', by: 'the New York Fed', note: LOAN }],
  [/\bsonia\b|sterling overnight/i, { source: 'boe', key: 'IUDSOIA', name: 'SONIA', by: 'the Bank of England', note: LOAN }],
  [/bank of england|\bboe\b|(uk|british|england).*(base|bank|policy) rate|\bbank rate\b/i, { source: 'boe', key: 'IUDBEDR', name: 'the Bank Rate of the Bank of England', by: 'the Bank of England', note: MARGIN }],
  [/€str|\bestr\b|euro short[- ]?term/i, { source: 'estr', key: 'WT', name: 'the euro short-term rate (€STR)', by: 'the ECB', note: LOAN }],
  [/(ecb|euro).*deposit|deposit facility/i, { source: 'ecbkey', key: 'DFR', name: 'the deposit facility rate of the ECB', by: 'the ECB', note: MARGIN }],
  [/(ecb|euro).*marginal|marginal lending/i, { source: 'ecbkey', key: 'MLFR', name: 'the marginal lending rate of the ECB', by: 'the ECB', note: MARGIN }],
  [/(ecb|euro(pean|zone)?).*(refi|main|key|policy)|main refinancing/i, { source: 'ecbkey', key: 'MRR_FR', name: 'the main refinancing rate of the ECB', by: 'the ECB', note: MARGIN }],
];
/** These come before the list of what we leave out, because their names hold words from it. */
const DEBT = 'This is what the US government pays on average on all such debt that is still open. It is not the yield of a new one, and not a loan offer.';
const debt = (key: string, what: string): Rate => ({ source: 'ust', key, name: `the average interest rate on ${what}`, by: 'the US Treasury', note: DEBT, fresh: 45 });
const FIRST: [RegExp, Rate][] = [
  [/(canad\w*).*\bprime\b|\bprime\b.*canad/i, { source: 'boc', key: 'V80691311', name: 'the usual prime rate of Canadian banks', by: 'the Bank of Canada', note: 'Each bank sets its own prime rate, and a loan adds its own margin to it.', fresh: 14 }],
  [/canad\w*.*\b(policy|overnight|key|benchmark|target)\b.*\brates?\b|\b(policy|overnight|key|benchmark|target)\b.*\brates?\b.*canad|canad\w*.*\btarget for the overnight|bank of canada('s)? (current )?(interest )?rate\b/i, { source: 'boc', key: 'V39079', name: 'the policy interest rate of the Bank of Canada', by: 'the Bank of Canada', note: MARGIN, fresh: 10 }],
];
/** Only a question made of these words is about exactly these rates. "French", "real", "new" or "13-week" makes it another one. */
const PLAIN = new Set('a an and are as at average avg bank banks bill bills bond bonds canada canada\'s canadian central current currently date day for from government how in interest is it its key latest lending marketable me most newest note notes now of on or outstanding overnight policy prime published rate rates recent s set standard states target tell the to today treasuries treasury u.s u.s. united us usual what what\'s which jan january feb february mar march apr april may jun june jul july aug august sep sept september oct october nov november dec december'.split(' '));
const plain = (t: string) => !/\d[- ]*days?\b/i.test(t) && t.toLowerCase().replace(/’/g, "'").split(/[\s,;:?!()"]+/).every((w) => { const x = w.replace(/\.$/, ''); return !x || PLAIN.has(x) || PLAIN.has(w) || /^(20\d\d|\d{1,2}(st|nd|rd|th)?|20\d\d-\d\d-\d\d)$/.test(x); });
/** The question can name more than one kind of debt. */
const DEBTS: [RegExp, Rate][] = [[/\bbills?\b/i, debt('Treasury Bills', 'US Treasury bills')], [/(?<!floating rate )\bnotes?\b/i, debt('Treasury Notes', 'US Treasury notes')], [/\bbonds?\b/i, debt('Treasury Bonds', 'US Treasury bonds')]];
/** Rates that people ask for by name and that we cannot or must not give. */
const APART: [RegExp, string, string][] = [
  [/sofr.*index|index.*sofr|percentile|volume/i, 'not_covered', 'We read the rate in percent, not an index value, a percentile or a volume.'],
  [/term sofr|sofr.*\b\d+[- ]?month|\d+[- ]?month.*sofr/i, 'not_covered', 'Term SOFR for 1, 3, 6 or 12 months belongs to CME and is not open data, so we do not repeat it. It is not the same as overnight SOFR or its averages: check which one your contract names.'],
  [/discount (rate|window)|primary credit|iorb|interest on reserve|treasury|t-?bill|bund|gilt|yield/i, 'not_covered', 'We do not read discount window rates, interest on reserves or bond yields. They are not the same as the federal funds rate.'],
  [/\blibor\b/i, 'ended', 'LIBOR is not published any more: the last US dollar settings ended in 2024. A number that looks like a current LIBOR is not one. US contracts mostly moved to SOFR, and sterling contracts to SONIA.'],
  [/euribor/i, 'not_covered', 'Euribor belongs to its administrator (EMMI) and is not open data, so we do not repeat it. The euro short-term rate (€STR) of the ECB is open, but it is not the same rate.'],
  [/\bprime\b/i, 'not_covered', 'For prime rates we read only the usual one of Canadian banks. US banks usually set theirs 3 points above the top of the federal funds target range, but that is a habit of banks, not a number that we can confirm.'],
  [/\b(boj|japan\w*|tona|canad\w*|corra|australia\w*|rba|swiss|switzerland|saron|india|brazil\w*|selic|chin\w+|lpr|mexic\w*|norw\w+|swed\w+|korea\w*)\b/i, 'not_covered', 'We do not read this rate of this country or central bank.'],
  [/\b(mortgage\w*|home loan|refinanc\w* (a |my )?(home|house|loan)|fha|jumbo|heloc|home equity|pmms|freddie)\b/i, 'not_covered', 'We do not read mortgage rates. Freddie Mac publishes the usual US average, but its terms do not let a program collect it, so we leave it out. An average is also not an offer: only a lender can give you one.'],
];

/** The notices that the publishers ask for. */
const TERMS: Record<Rate['source'], string> = {
  nyfed: 'The New York Fed reference rates are subject to the Terms of Use posted at newyorkfed.org. The New York Fed is not responsible for this copy and does not endorse this service.',
  boe: 'Contains Bank of England data licensed under the Open Government Licence v3.0.',
  boc: 'Source: Bank of Canada.', ust: 'Source: US Treasury Fiscal Data.',
  ecbkey: 'Source: ECB statistics.', estr: 'Source: ECB statistics.',
};
const csv = (text: string) => { const [h, ...rows] = text.trim().split(/\r?\n/).map((l) => l.split(',').map((x) => x.trim())); return rows.map((r) => Object.fromEntries(h.map((k, i) => [k, r[i] ?? '']))); };
const number = (s: unknown) => { const n = (typeof s === 'string' && s.trim()) || typeof s === 'number' ? Number(s) : NaN; return Number.isFinite(n) ? n : null; };
const text = async (url: string, seconds: number) => { const r = await grab(url, {}, seconds); if (!r) throw new UpstreamError(`${new URL(url).host}: HTTP 404`); return r.text(); };

const READ: Record<Rate['source'], (now: number) => Promise<Table>> = {
  async nyfed() {
    type Ref = { effectiveDate: string; type: string; percentRate?: number; targetRateFrom?: number; targetRateTo?: number; average30day?: number; average90day?: number; average180day?: number };
    const r = await grabJson<{ refRates: Ref[] }>('https://markets.newyorkfed.org/api/rates/all/latest.json');
    const out: Table = {};
    for (const x of r?.refRates ?? []) {
      const put = (k: string, n?: number, low?: number) => { if (typeof n === 'number') out[k] = { pct: n, date: x.effectiveDate, ...(low === undefined ? {} : { low }) }; };
      if (x.type === 'SOFRAI') { put('SOFR30', x.average30day); put('SOFR90', x.average90day); put('SOFR180', x.average180day); } else put(x.type, x.percentRate);
      if (x.type === 'EFFR') put('TARGET', x.targetRateTo, x.targetRateFrom);
    }
    return out;
  },
  async ecbkey() { return Object.fromEntries(csv(await text('https://data-api.ecb.europa.eu/service/data/FM/D.U2.EUR.4F.KR.MRR_FR+DFR+MLFR.LEV?lastNObservations=1&format=csvdata&detail=dataonly', 50)).flatMap((r) => { const n = number(r.OBS_VALUE); return n === null ? [] : [[r.PROVIDER_FM_ID, { pct: n, date: r.TIME_PERIOD }]]; })); },
  async estr() {
    const r = csv(await text('https://data-api.ecb.europa.eu/service/data/EST/B.EU000A2X2A25.WT?lastNObservations=1&format=csvdata&detail=dataonly', 50))[0]; const n = number(r?.OBS_VALUE); const out: Table = {}; if (n !== null) out.WT = { pct: n, date: r.TIME_PERIOD }; return out;
  },
  async boc() {
    const out: Table = {};
    for (const k of ['V39079', 'V80691311']) {
      const r = await grabJson<{ observations?: Record<string, any>[] }>(`https://www.bankofcanada.ca/valet/observations/${k}/json?recent=1`), x = r?.observations?.[0], n = number(x?.[k]?.v);
      if (n !== null) out[k] = { pct: n, date: String(x!.d) };
    }
    return out;
  },
  async ust() {
    const r = await grabJson<{ data?: { record_date: string; security_type_desc: string; security_desc: string; avg_interest_rate_amt: string }[] }>('https://api.fiscaldata.treasury.gov/services/api/fiscal_service/v2/accounting/od/avg_interest_rates?sort=-record_date&page%5Bsize%5D=30');
    const out: Table = {}, day = r?.data?.[0]?.record_date;
    for (const x of r?.data ?? []) { const n = number(x.avg_interest_rate_amt); if (n !== null && x.record_date === day && x.security_type_desc === 'Marketable') out[x.security_desc] = { pct: n, date: x.record_date }; }
    return out;
  },
  async boe(now) {
    const M = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const d = new Date(now - 30 * 864e5);
    const rows = csv(await text(`https://www.bankofengland.co.uk/boeapps/database/_iadb-fromshowcolumns.asp?csv.x=yes&Datefrom=${String(d.getUTCDate()).padStart(2, '0')}/${M[d.getUTCMonth()]}/${d.getUTCFullYear()}&Dateto=now&SeriesCodes=IUDBEDR,IUDSOIA&CSVF=TN&UsingCodes=Y&VPD=Y&VFD=N`, 25));
    const out: Table = {};
    for (const r of rows) for (const k of ['IUDBEDR', 'IUDSOIA']) { const n = number(r[k]); const m = /^(\d{2}) (\w{3}) (\d{4})$/.exec(r.DATE); if (n !== null && m) out[k] = { pct: n, date: `${m[3]}-${String(M.indexOf(m[2]) + 1).padStart(2, '0')}-${m[1]}` }; }
    return out;
  },
};
export type ReadRates = (s: Rate['source'], now: number) => Promise<Table>;
export const reader = (open: Open = new Map()): ReadRates => (s, now) => cached(open, `rates ${s}`, 1800, () => READ[s](now));

const MONTH = '(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*';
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

export async function rates(q: { rate: string }, read: ReadRates = reader(), now = Date.now()): Promise<Answer> {
  const t = clean(q.rate, 300);
  if (!t) throw new InputError('Give "rate", for example SOFR, federal funds, ECB deposit rate or SONIA.');
  const as_of = new Date(now).toISOString();
  const none = { rate_pct: null, rate_low_pct: null, date: null, source: null, as_of };
  const kinds = plain(t) && /\b(average|avg)\b/i.test(t) && /\btreasury\b/i.test(t) && !/canad/i.test(t) ? DEBTS.filter(([r]) => r.test(t)).map(([, x]) => x) : [];
  const first = kinds[0] ?? (plain(t) && !/treasury|\b(notes?|bills?|bonds?|average|us|u\.s\.?|united states)(?!\w)/i.test(t) ? FIRST.find(([r]) => r.test(t))?.[1] : undefined);
  const apart = first ? undefined : APART.find(([r]) => r.test(t));
  if (apart) return { status: apart[1], rate: t.slice(0, 80), ...none, answer: apart[2] };
  if (/\b(will|forecast|predict\w*|expect\w*|next (week|month|quarter|year|meeting))\b/i.test(t)) return { status: 'not_covered', rate: t.slice(0, 80), ...none, answer: 'We read published rates only. Nobody has published a rate for a day that has not come, and we make no forecast.' };
  const hit = first ?? RATES.find(([r]) => r.test(t))?.[1] ?? null;
  if (!hit) return { status: 'not_covered', rate: t.slice(0, 80), ...none, answer: `"${t.slice(0, 80)}" is not a published rate that we read. We read SOFR and its averages, federal funds, OBFR, TGCR, BGCR, the ECB rates, €STR, the Bank Rate, SONIA, the policy and prime rates of Canada and the average rates on US Treasury debt. We cannot give a personal loan offer: only a lender can.` };
  const all = await read(hit.source, now), p = all[hit.key];
  if (!p || !(p.pct > -5 && p.pct < 100)) throw new UpstreamError(`${hit.source}: no value for ${hit.key}`);
  const day = dated(t), [py, pm, pd] = p.date.split('-').map(Number);
  const other = (day.y !== null && day.y !== py) || (day.m !== null && day.m !== pm) || (day.d !== null && day.d !== pd);
  const past = /\b(yesterday|ago|last (week|month|quarter|year|january|february|march|april|may|june|july|august|september|october|november|december)|history|historical|average for)\b/i.test(t);
  // An old date needs the history, and we read only the newest value.
  // 03/02 is a day in March for some and in February for others.
  const unclear = /\b\d{1,2}[/.]\d{1,2}[/.]\d{2,4}\b/.test(t) || (/\baverage\b/i.test(t) && !hit.name.includes('average'));
  if (other || past || unclear) return { status: 'not_covered', rate: hit.name, ...none, answer: `We read only the newest value of a rate (${p.pct}% for ${p.date}). You seem to ask about another time, or about an average that we do not read, so we do not give the newest number for it.` };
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
    status: late ? 'stale' : 'published', rate: hit.name, rate_pct: late ? null : lower ? p.low! : p.pct, rate_low_pct: range && !late ? p.low! : null, last_rate_pct: p.pct, date: p.date, age_days: days, source: hit.by, terms: TERMS[hit.source], as_of,
    answer: `${hit.name[0].toUpperCase()}${hit.name.slice(1)} is ${range ? `${p.low}% to ${p.pct}%` : `${p.pct}%`}, published by ${hit.by} for ${p.date}.${range ? ` The single number in this answer is the ${lower ? 'bottom' : 'top'} of the range.` : ''}${late ? ` That is ${days} days old, later than normal, so we give no current rate.` : ''} ${hit.note}`,
  };
}
