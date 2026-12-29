import { InputError, UpstreamError, clean, type Answer } from './errors.ts';
import { grab, grabJson } from './get.ts';
import { cached, type Open } from './price.ts';

export type Point = { pct: number; date: string; low?: number };
export type Table = Record<string, Point>;
type Rate = { source: 'nyfed' | 'ecbkey' | 'estr' | 'boe'; key: string; name: string; by: string; note: string };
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
/** Rates that people ask for by name and that we cannot or must not give. */
const APART: [RegExp, string, string][] = [
  [/sofr.*index|index.*sofr|percentile|volume/i, 'not_covered', 'We read the rate in percent, not an index value, a percentile or a volume.'],
  [/term sofr|sofr.*\b\d+[- ]?month|\d+[- ]?month.*sofr/i, 'not_covered', 'Term SOFR for 1, 3, 6 or 12 months belongs to CME and is not open data, so we do not repeat it. It is not the same as overnight SOFR or its averages: check which one your contract names.'],
  [/discount (rate|window)|primary credit|iorb|interest on reserve|treasury|t-?bill|bund|gilt|yield/i, 'not_covered', 'We do not read discount window rates, interest on reserves or bond yields. They are not the same as the federal funds rate.'],
  [/\blibor\b/i, 'ended', 'LIBOR is not published any more: the last US dollar settings ended in 2024. A number that looks like a current LIBOR is not one. US contracts mostly moved to SOFR, and sterling contracts to SONIA.'],
  [/euribor/i, 'not_covered', 'Euribor belongs to its administrator (EMMI) and is not open data, so we do not repeat it. The euro short-term rate (€STR) of the ECB is open, but it is not the same rate.'],
  [/\bprime\b/i, 'not_covered', 'We do not read a published prime rate. US banks usually set it 3 points above the top of the federal funds target range, but that is a habit of banks, not a number that we can confirm.'],
  [/\b(boj|japan\w*|tona|canad\w*|corra|australia\w*|rba|swiss|switzerland|saron|india|brazil\w*|selic|chin\w+|lpr|mexic\w*|norw\w+|swed\w+|korea\w*)\b/i, 'not_covered', 'We do not read this central bank or country.'],
  [/\b(mortgage\w*|home loan|refinanc\w* (a |my )?(home|house|loan)|fha|jumbo|heloc|home equity|pmms|freddie)\b/i, 'not_covered', 'We do not read mortgage rates. Freddie Mac publishes the usual US average, but its terms do not let a program collect it, so we leave it out. An average is also not an offer: only a lender can give you one.'],
];

/** The notices that the publishers ask for. */
const TERMS: Record<Rate['source'], string> = {
  nyfed: 'The New York Fed reference rates are subject to the Terms of Use posted at newyorkfed.org. The New York Fed is not responsible for this copy and does not endorse this service.',
  boe: 'Contains Bank of England data licensed under the Open Government Licence v3.0.',
  ecbkey: 'Source: ECB statistics.', estr: 'Source: ECB statistics.',
};
const csv = (text: string) => { const [h, ...rows] = text.trim().split(/\r?\n/).map((l) => l.split(',').map((x) => x.trim())); return rows.map((r) => Object.fromEntries(h.map((k, i) => [k, r[i] ?? '']))); };
const number = (s: unknown) => { const n = typeof s === 'string' && !s.trim() ? NaN : Number(s); return Number.isFinite(n) ? n : null; };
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

export async function rates(q: { rate: string }, read: ReadRates = reader(), now = Date.now()): Promise<Answer> {
  const t = clean(q.rate, 300);
  if (!t) throw new InputError('Give "rate", for example SOFR, federal funds, ECB deposit rate or SONIA.');
  const as_of = new Date(now).toISOString();
  const none = { rate_pct: null, rate_low_pct: null, date: null, source: null, as_of };
  const apart = APART.find(([r]) => r.test(t));
  if (apart) return { status: apart[1], rate: t.slice(0, 80), ...none, answer: apart[2] };
  // An old date needs the history, and we read only the newest value.
  const old = /\b(19\d\d|20\d\d)\b/.exec(t)?.[1];
  if (old && Number(old) < new Date(now).getUTCFullYear()) return { status: 'not_covered', rate: t.slice(0, 80), ...none, answer: `We read only the newest value of a rate, not the one of ${old}. We do not give today's number for an old date.` };
  const hit = RATES.find(([r]) => r.test(t))?.[1] ?? null;
  if (!hit) return { status: 'not_covered', rate: t.slice(0, 80), ...none, answer: `"${t.slice(0, 80)}" is not a published rate that we read. We read SOFR and its averages, federal funds, OBFR, TGCR, BGCR, the ECB rates, €STR, the Bank Rate and SONIA. We cannot give a personal loan offer: only a lender can.` };
  const p = (await read(hit.source, now))[hit.key];
  if (!p || !(p.pct > -5 && p.pct < 100)) throw new UpstreamError(`${hit.source}: no value for ${hit.key}`);
  const iso = /\b\d{4}-\d{2}-\d{2}\b/.exec(t)?.[0];
  const past = /\b(yesterday|ago|last (week|month|quarter|year|january|february|march|april|may|june|july|august|september|october|november|december)|history|historical|average for|(jan|feb|mar|apr|jun|jul|aug|sept?|oct|nov|dec)[a-z]*\.? \d{1,2}|\d{1,2} (jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*)\b/i.test(t);
  if (iso ? iso !== p.date : past) return { status: 'not_covered', rate: hit.name, ...none, answer: `We read only the newest value of a rate (${p.pct}% for ${p.date}). You asked about another day, and we do not give the newest number for it.` };
  if (Number.isNaN(Date.parse(p.date))) throw new UpstreamError(`${hit.source}: no date`);
  const lower = p.low !== undefined && /\b(lower|bottom|floor|minimum)\b/i.test(t);
  const days = Math.floor((now - Date.parse(p.date)) / 864e5);
  const late = days > 7;
  const range = p.low !== undefined;
  return {
    status: late ? 'stale' : 'published', rate: hit.name, rate_pct: late ? null : lower ? p.low! : p.pct, rate_low_pct: range && !late ? p.low! : null, last_rate_pct: p.pct, date: p.date, age_days: days, source: hit.by, terms: TERMS[hit.source], as_of,
    answer: `${hit.name[0].toUpperCase()}${hit.name.slice(1)} is ${range ? `${p.low}% to ${p.pct}%` : `${p.pct}%`}, published by ${hit.by} for ${p.date}.${range ? ` The single number in this answer is the ${lower ? 'bottom' : 'top'} of the range.` : ''}${late ? ` That is ${days} days old, later than normal, so we give no current rate.` : ''} ${hit.note}`,
  };
}
