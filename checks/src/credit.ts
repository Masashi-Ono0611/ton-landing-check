import { InputError, clean, type Answer } from './errors.ts';
import { list, round } from './get.ts';

/*
 * Numbers about consumer credit: is a score possible on its scale, what the share of debt is, and which rule names it. We never see
 * the file of a person, so a score in a text is checked for being possible, and not for being true.
 */
type Scale = { name: string; low: number; high: number; bands: [number, string][] };
const FICO: Scale = { name: 'FICO Score (base versions)', low: 300, high: 850, bands: [[800, 'exceptional'], [740, 'very good'], [670, 'good'], [580, 'fair'], [300, 'poor']] };
const VANTAGE: Scale = { name: 'VantageScore 3.0 and 4.0', low: 300, high: 850, bands: [[781, 'superprime'], [661, 'prime'], [601, 'near prime'], [300, 'subprime']] };
/** The first two versions had a scale of their own, with letters. */
const OLD_VANTAGE: Scale = { name: 'VantageScore 1.0 and 2.0', low: 501, high: 990, bands: [[901, 'grade A'], [801, 'grade B'], [701, 'grade C'], [601, 'grade D'], [501, 'grade F']] };
const NEXTGEN: Scale = { name: 'FICO NextGen Score', low: 150, high: 950, bands: [] };
const INDUSTRY: Scale = { name: 'FICO Auto and Bankcard Score', low: 250, high: 900, bands: [] };
const CANADA: Scale = { name: 'Canadian credit score (Equifax, TransUnion)', low: 300, high: 900, bands: [] };
const FACTORS = ['payment history 35%', 'amounts owed 30%', 'length of credit history 15%', 'new credit 10%', 'credit mix 10%'];
/** The usual advice is to stay under 30%. Exactly 30% is not under it, so the unrounded share decides. */
export const advice = (balance: number, limit: number): string => { const d = balance * 100 - limit * 30; return Math.abs(d) < 1e-6 * limit ? 'The usual advice is to stay under 30%, and this is exactly 30%, so not under it' : d > 0 ? 'More than 30% usually hurts the score' : 'This is under the usual advice of 30%'; };
export const scaleOf = (t: string): Scale => /\bnext ?gen\b/i.test(t) ? NEXTGEN : /\b(?:canada|canadian)\b/i.test(t) ? CANADA : /\bvantage ?(?:score)?\s*(?:v(?:ersion)?\.?\s*)?[12](?:\.0)?\b(?![.\d])/i.test(t) ? OLD_VANTAGE : /\bvantage/i.test(t) ? VANTAGE : /\b(?:auto|bankcard|industry)\b[^.]{0,20}\b(?:score|fico)\b|\bfico\s+(?:auto|bankcard)\b/i.test(t) ? INDUSTRY : FICO;
const tidy = (t: string) => t.replace(/(\d),(?=\d{3}(?!\d))/g, '$1').replace(/(\d+(?:\.\d+)?)\s*k\b/gi, (_, n: string) => String(Number(n) * 1000));
/** Scores: a number after "score", "FICO" or "VantageScore", and not a version, a year or money. */
export function scores(text: string): number[] {
  const t = tidy(text).replace(/\b(?:vantage ?score|fico(?:\s+(?:auto|bankcard|industry))?(?:\s+score)?)\s*(?:v(?:ersion)?\s*)?(?:\d{1,2}(?:\.\d)?|10\s*T)\b(?!\d)/gi, 'score').replace(/\b\d+\s*(?:-|–|to)\s*\d+\b/g, ' ');
  // "Is 940 a possible FICO NextGen score?"
  return [...new Set([...t.matchAll(/\b(\d{3})\s+(?:is\s+)?(?:an?\s+)?(?:possible|valid|real|legitimate)\s+(?:[\w.]+\s+){0,3}score\b/gi), ...t.matchAll(/\bscore\b(?:\s+(?:can|could|ever|really|possibly))*\s+(?:be|reach(?:ed)?|hit|go (?:up to|above|over|as high as)|as high as)\s+(\d{3,4})(?![\d.]*\d|\s*(?:%|points?))/gi), ...t.matchAll(/\b(?:score|fico|vantage(?:score)?|rating|beacon)\b(?:\s+(?:of|is|was|at|as|with|a|an|shows?|says?|dropped|rose|fell|went|to|from|now|came|back|reported|listed|valid))*\s*[:=]?\s*(\d{1,4})(?![\d.]*\d|%|\s*%)/gi), ...t.matchAll(/\bscore\b[^.;\d]{0,50}\b(?:shows?|showing|returned|came back(?: at)?|reads?)\s+(\d{3})(?![\d.]*\d|\s*%)/gi), ...t.matchAll(/(?<![\d.$€£])(\d{3,4})\s+(?:credit\s+|fico\s+|vantage\s?)?score\b/gi), ...t.matchAll(/(?<![\d.$€£])(\d{3})\s+(?:as|is|was|labell?ed(?: as)?|listed as|shown as|marked as)\s+(?:an?\s+|the\s+|his\s+|her\s+|my\s+)?(?:credit\s+|auto\s+|bankcard\s+)?score\b/gi)].map((m) => Number(m[1])))].slice(0, 5);
}
const M = '\\$?\\s*(\\d+(?:\\.\\d+)?)';
/** The money in a question: monthly debt, gross income, housing cost, and the balance and the limit of cards. */
export function money(text: string): { debt: number | null; income: number | null; housing: number | null; balance: number | null; limit: number | null } {
  let t = tidy(text); const get = (w: string) => { const a = new RegExp(`(?:\\b(?:yearly|annual|monthly)\\s+(?:gross\\s+)?)?(?:${w})\\b(?:\\s+(?:payments?|costs?|of|is|are|at|total|totals|monthly|gross|=))*\\s*[:=]?\\s*${M}([^.;,]{0,25})`, 'i').exec(t), b = new RegExp(`${M}(?:\\s*(?:usd|dollars))?((?:\\s*(?:\\/|per|a|each|every|in|of|on|towards?|my|our|all|existing|monthly|yearly|annual|gross|total|month|mo|year|yr))*)\\s+(?:${w})\\b`, 'i').exec(t); return a ?? b; };
  const month = (m: RegExpExecArray | null) => { if (!m) return null; const yearly = /\b(?:year(?:ly)?|annual(?:ly)?|yr|annum)\b/i.test(/\bmonth(?:ly)?\b/i.test(m[0]) ? m[0].replace(/\b(?:throughout|during|over|across|for|in)\s+the\s+(?:entire\s+|whole\s+|full\s+)?year\b|\ball year\b/gi, ' ') : m[0]); return yearly ? Number(m[1]) / 12 : Number(m[1]); };
  // "Loans and rent $2,480" is one sum for all debt, and not the cost of housing.
  const both = get('(?:loans?|cards?|debts?|car)\\s+(?:and|plus)\\s+(?:the\\s+)?(?:rent|mortgage|housing)|(?:rent|mortgage|housing)\\s+(?:and|plus)\\s+(?:the\\s+)?(?:loans?|cards?|debts?|car)'), mix = month(both), alone = (w: string) => { const all = t; t = both ? t.replace(both[0], ' ') : t; const m = month(get(w)); t = all; return m; };
  const sum = alone('debts?|obligations|debt payments|monthly payments') ?? mix, income = month(get('income|salary|earnings|earns?')), housing = alone('mortgage|rent|housing|PITI'), b = get('balances?|owes?'), l = get('limits?|credit line');
  return { debt: sum, income, housing, balance: b ? Number(b[1]) : null, limit: l ? Number(l[1]) : null };
}
/** Income by month with the word that says which one it is: gross (before tax) or take-home. Pay by the week or the hour is left to others. */

const MONTHS = 'january february march april may june july august september october november december'.split(' ');
/** "$3,200 gross monthly, a raise of $400 per month starting in July, monthly debt of $1,020, averaged over the entire year". Every number must have its place, or we say nothing. */
export function raised(text: string): Answer | null {
  const N = String.raw`\$\s?(\d[\d,]*(?:\.\d+)?)`, num = (x: string) => Number(x.replace(/,/g, ''));
  const base = new RegExp(String.raw`${N}\s+gross\s+(?:monthly|(?:per|a|each)\s+month)\b|\bgross\s+monthly\s+(?:income|pay|salary)\s+(?:is|of)\s+${N}`, 'gi');
  const up = new RegExp(String.raw`\braise\s+of\s+${N}\s+(?:per|a|each)\s+month\s+(?:starting|beginning|effective|from)\s+(?:in\s+)?(${MONTHS.join('|')})\b`, 'gi');
  const owed = new RegExp(String.raw`\bmonthly\s+debt\s+(?:payments?|obligations?)\s+(?:of|are|is|total)\s+${N}`, 'gi');
  const b = [...text.matchAll(base)], r = [...text.matchAll(up)], d = [...text.matchAll(owed)];
  if (b.length !== 1 || r.length !== 1 || d.length !== 1 || (text.match(/\d[\d,]*(?:\.\d+)?/g) ?? []).length !== 3) return null;
  if (!/\baverag\w*\b[^.?!]{0,40}\b(?:entire|whole|full|calendar)\s+year\b/i.test(text) || !/\b(?:debt[- ]to[- ]income|dti)\b/i.test(text)) return null;
  if (/\b(?:not|never|no|if|unless|except|instead|bonus|partner|spouse|wife|husband|co-?borrower|net|after[- ]tax|next year|last year|fiscal|second raise|another raise|doubles?|half|twice|includ\w*|after|reflect\w*|already|now|currently|temporary|end(?:s|ed|ing)?|until|through|then|paid off|percentages|ratios|average of)\b|n['’]t\b|\$\s?[\d.,]+\s?[km]\b/i.test(text)) return null;
  const from = num(b[0]![1] ?? b[0]![2]!), more = num(r[0]![1]!), debt = num(d[0]![1]!), month = r[0]![2]!, at = MONTHS.indexOf(month.toLowerCase()), late = 12 - at, mean = from + more * late / 12;
  if (!(from > 0) || !(more > 0) || !(debt > 0)) return null;
  const usd = (x: number) => `$${(Math.round(x * 100) / 100).toLocaleString('en-US', { maximumFractionDigits: 2 })}`, pct = Math.round(debt / mean * 1000) / 10;
  const split = at ? `${usd(from)} a month for ${at} month${at === 1 ? '' : 's'} and ${usd(from + more)} a month for ${late} month${late === 1 ? '' : 's'} from ${month} on` : `${usd(from + more)} a month for all 12 months`;
  return { status: 'from_your_facts', debt_to_income_percent: pct, average_monthly_income: Math.round(mean * 100) / 100, answer: `The debt-to-income ratio is ${pct}%: ${usd(debt)} of monthly debt divided by ${usd(mean)} of average gross monthly income. The income: ${split}, ${usd(from * 12 + more * late)} in the year, divided by 12. This counts a calendar year from January to December. A lender can use the income of today and not this average.`, source: 'The facts of the question, all of them used' };
}

const GROSS = 'gross|before[- ]tax|pre-?tax', NET = 'take[- ]home|net(?!\\s+worth)|after[- ]tax';
export function pay(text: string, kind: string): number | null {
  const t = tidy(text), m = new RegExp(`\\b(?:${kind})(?:\\s+(?:monthly|yearly|annual|pay|income|salary|wages?|earnings|of|is|are|at))*\\s*[:=]?\\s*${M}([^.;,$]{0,15})`, 'i').exec(t) ?? new RegExp(`${M}((?:\\s*(?:/|per|a|each|in|of|is|my|usd|dollars|monthly|yearly|annual|month|mo|year|yr|income|salary|pay))*)\\s+(?:${kind})\\b`, 'i').exec(t);
  if (!m) return null;
  // "$72,000 gross a year": the time can stand behind the word.
  // "$6,000 plus an annual bonus": the year belongs to the bonus.
  const own = m[0].replace(/(?:\b(?:plus|and|with|but)\b|[+&](?!\s*(?:\/|$|(?:per|each|every|in|gross|an?\s+(?:year|month|week|day|hour))\b)))[\s\S]*$/i, ''), said = own + (own !== m[0] ? '' : /^\s*(?:a|an|per|each|every|\/)\s*[\w-]+/i.exec(t.slice(m.index + m[0].length))?.[0] ?? '');
  // "$4,200 gross monthly for nine months of the year and nothing during the other three": the sum of a month is no steady income.
  // "A raise of $400 a month starting in July": the income of a year has two parts then.
  if (kind !== NET && /\b(?:raise|increase|rise)\b[^.?!]{0,40}\b(?:starting|beginning|from|effective)\s+(?:in\s+)?(?:January|February|March|April|May|June|July|August|September|October|November|December|next)\b/i.test(t)) return null;
  if (/\b(?:gross|income|earn\w*|pays me|salary)\b[^.?!]{0,30}\bmonthly\s+for\s+(?:\w+|\d+)\s+months\b/i.test(t) || /\bnothing\s+(?:during|in|for)\s+the\s+(?:other|remaining)\b/i.test(t)) return null;
  return /\b(?:hour|day|week|fortnight|bi-?weekly|weekly|hourly|daily|paycheck)/i.test(said) ? null : /\b(?:year(?:ly)?|annual(?:ly)?|yr|annum)\b/i.test(said) ? Number(m[1]) / 12 : Number(m[1]);
}
/** Each monthly debt that the text names with its amount. Housing counts too: the total ratio takes all of them. */
const DEBTS: [string, string][] = [['housing', '(?:mortgage|rent|housing|PITI)(?:\\s+payments?)?'], ['car', '(?:car|auto|vehicle)\\s+(?:payments?|loans?|notes?|leases?)'], ['student loan', 'student\\s+loans?(?:\\s+payments?)?'], ['personal loan', 'personal\\s+loans?(?:\\s+payments?)?'], ['cards', 'minimum\\s+(?:credit[- ]?card\\s+)?payments?|(?:credit[- ]?)?cards?\\s+(?:payments?|minimums?)'], ['support', 'child support|alimony']];
export function debts(text: string): { name: string; amount: number }[] {
  const t = tidy(text); return DEBTS.flatMap(([name, w]) => { const more = [...t.matchAll(new RegExp(`\\b(?:${w})\\b(?:\\s+(?:of|is|are|at|monthly|each month|a month|per month|=))*\\s*[:=]?\\s*${M}(?!\\s*%)([^.;,]{0,14})`, 'gi'))].filter((x) => !/\b(?:year|annual|yr)/i.test(x[0])), each = more.map((x) => Number(x[1])); if (each.length > 1 && /\b(?:second|another|other|two|both|2nd)\b/i.test(t)) return each.map((amount) => ({ name, amount })); const a = new RegExp(`\\b(?:${w})\\b(?:\\s+(?:of|is|are|at|monthly|each month|a month|per month|=))*\\s*[:=]?\\s*${M}(?!\\s*%)([^.;,]{0,14})`, 'i').exec(t) ?? new RegExp(`${M}(?:\\s*(?:\\/|per|a|each|in|of|for|the|monthly|month|mo))*\\s+(?:${w})\\b`, 'i').exec(t); return a && !/\b(?:year|annual|yr)/i.test(a[0]) ? [{ name, amount: Number(a[1]) }] : []; });
}
/** Each card with its balance and its limit. */
export function cards(text: string): { balance: number; limit: number }[] {
  const t = tidy(text); return [...t.matchAll(new RegExp(`${M}\\s+balance\\b[^.;\\d$]{0,30}${M}\\s+(?:credit\\s+)?(?:limit|line)|\\bbalance(?:\\s+(?:of|is|was))?\\s*[:=]?\\s*${M}[^.;\\d$]{0,30}\\b(?:limit|line)(?:\\s+(?:of|is|was))?\\s*[:=]?\\s*${M}`, 'gi'))].map((m) => ({ balance: Number(m[1] ?? m[3]), limit: Number(m[2] ?? m[4]) })).filter((c) => c.limit > 0);
}
const DTI = [['Conventional loan, Fannie Mae, underwritten by hand', '36%, and up to 45% with a higher score and reserves'], ['Conventional loan, Fannie Mae, by its software', 'up to 50%'], ['FHA, by hand', '31% for housing and 43% for all debt, and more with other strengths'], ['VA', '41% is a guide and not a limit']] as const;
const ADVERSE = 'A lender in the US that refuses because of a report must give the score that it used, its range, its date, who made it, and the main factors that hurt it: up to 4, and a fifth one if the number of inquiries was a factor (FCRA). It must also give the specific reasons or tell the person how to get them, normally within 30 days of a complete application (ECOA, Regulation B). The report is free on request within 60 days.';
/** The pages where these rules stand, read on 2026-12-30. */
const PAGES = { score: 'https://www.myfico.com/credit-education/what-is-a-fico-score', dti: 'https://selling-guide.fanniemae.com/sel/b3-6-02/debt-income-ratios', adverse: 'https://www.law.cornell.edu/uscode/text/15/1681m', reasons: 'https://www.consumerfinance.gov/rules-policy/regulations/1002/9/', time: 'https://www.law.cornell.edu/uscode/text/15/1681c', canada: 'https://www.canada.ca/en/financial-consumer-agency/services/credit-reports-score/credit-report-score-basics.html' };
const TIMES = 'Time in a US report: late payments and collections 7 years, Chapter 7 bankruptcy up to 10 years, hard inquiries 2 years.';

export function credit(q: { question: string }, now = Date.now()): Answer {
  const text = clean(q.question, 3000); if (!text) throw new InputError('Give "question": a score with its model, or debt and income, or a question about the factors.');
  // Two scores on two scales are two questions.
  const parts = text.split(/(?<=[?.;:])\s+|,\s+(?=(?:an?\s+|the\s+)?(?:fico|vantage|bankcard|canad)[^,.;?]{0,20}(?:\.\d)?[^,.;?]{0,20}\d{3}(?!\d))|,?\s+and\s+(?=(?:can|is|does|could)\b|(?:an?\s+|the\s+)?(?:fico|vantage|bankcard|canad)[^.;?]{0,40}\d{3}(?!\d))/i).filter((p) => scores(p).length && /\b(?:vantage|fico|bankcard|auto score|canad)/i.test(p)); if (parts.length > 1 && parts.length < 6 && (text.match(/(?<![\d.])(?<!\b(?:case|file|report|ticket|account|no\.?|number)\s+#?)\d{3}(?![\d.]*\d)/gi) ?? []).every((n) => parts.some((p) => p.includes(n))) && new Set(parts.map((p) => scaleOf(p).name)).size > 1 && !/\b(?:debt|income|limit|balance)\b|[$€£]/i.test(text)) { const each = parts.map((p) => credit({ question: p }, now)), wrong = each.some((x) => x.status === 'numbers_do_not_fit'); return { ...each[0]!, ...('valid' in each[0]! ? { valid: each.every((x) => x.valid !== false) && !wrong } : {}), scale: each.map((x) => x.scale).join('; '), range: each.map((x) => x.range), scores: each.flatMap((x) => (x.scores as unknown[] | undefined) ?? []), status: wrong ? 'numbers_do_not_fit' : each[0]!.status, answer: `${parts.map((p) => { const s = scaleOf(p); return scores(p).map((n) => { const ok = n >= s.low && n <= s.high, band = ok ? s.bands.find(([from]) => n >= from)?.[1] : null; return `${n} is ${ok ? 'possible' : 'NOT possible'} on the scale of the ${s.name}, ${s.low} to ${s.high}${band ? `, and lies in the range "${band}"` : ''}`; }).join(', and '); }).join('. ')}. We do not see any credit file, so we cannot confirm that a score belongs to a person.` } as Answer; }
  const mean = raised(text);
  if (mean) return { as_of: new Date(now).toISOString(), ...mean };
  const gross = pay(text, GROSS), net = pay(text, NET), scale = scaleOf(text), found = scores(text), m = money(text), base = { as_of: new Date(now).toISOString(), scale: scale.name, range: [scale.low, scale.high] }, say: string[] = [];
  // Lenders divide by the income before tax. A take-home sum in its place gives a higher share, and the two must not be mixed up.
  if (gross !== null || net !== null) m.income = gross;
  const uk = /\b(?:UK|United Kingdom|Britain|Experian UK|Equifax UK|Schufa|CIBIL|India)\b/i.test(text);
  const checked = uk ? [] : found.map((n) => { const ok = n >= scale.low && n <= scale.high; return { score: n, possible: ok, band: ok ? scale.bands.find(([from]) => n >= from)?.[1] ?? null : null }; });
  for (const c of checked) say.push(c.possible ? `${c.score} is possible on the scale of the ${scale.name}, ${scale.low} to ${scale.high}${c.band ? `, and lies in the range "${c.band}"` : ''}. It is ${c.score - scale.low} points above the lowest score of this scale and ${scale.high - c.score} below the highest` : `${c.score} is NOT possible on the scale of the ${scale.name}, which goes from ${scale.low} to ${scale.high}. ${c.score < scale.low ? `It is ${scale.low - c.score} points below the lowest score` : `It is ${c.score - scale.high} points above the highest score`}. So this number is wrong, or it comes from another scale`);
  if (scale === INDUSTRY && checked.length) say.push(`the base FICO Score stops at ${FICO.high}, but the industry versions for car loans and cards run from ${INDUSTRY.low} to ${INDUSTRY.high}, so a number over ${FICO.high} can stand on this scale${/\btypo\b|\bstop at\b|\bmax\w*\b/i.test(text) ? ' and need not be a typing error' : ''}`);
  if (uk && found.length) say.push('This country has its own scales, and they differ for each bureau. We hold only the scales of the US and Canada, so we do not judge the number');
  // No stated total: the listed debts make it, when more than housing alone is named.
  const listed = debts(text), sum = m.debt === null && listed.length > 1 ? listed.reduce((n, x) => n + x.amount, 0) : null, debt = m.debt ?? sum, dti = debt !== null && m.income ? round((debt / m.income) * 100, 1) : null, front = m.housing !== null && m.income ? round((m.housing / m.income) * 100, 1) : null, said = /(\d{1,3}(?:\.\d+)?)\s*%\s*(?:DTI|debt[ -]to[ -]income)|(?:DTI|debt[ -]to[ -]income)(?:\s+(?:ratio|of|is|at|was))*\s*[:=]?\s*(\d{1,3}(?:\.\d+)?)\s*%/i.exec(text), claim = said ? Number(said[1] ?? said[2]) : null, ratio = dti ?? claim;
  if (dti !== null) say.push(`debt to income is ${dti}%: ${round(debt!, 2)} of monthly debt${sum !== null ? ` (${listed.map((x) => `${x.name} ${round(x.amount, 2)}`).join(' + ')})` : ''} from ${round(m.income!, 2)} of gross monthly income${gross === null && !/\b(?:gross|before[- ]tax|pre-?tax)\b/i.test(text) ? ' (the text does not say if the income is gross or take-home, and we took it as gross)' : ''}${claim !== null && Math.abs(claim - dti) > 0.6 ? `. The ${claim}% in your text does NOT fit these numbers` : ''}`);
  if (net && debt !== null) say.push(`against the take-home income of ${round(net, 2)} a month, the same debt is ${round((debt / net) * 100, 1)}%${gross ? `. Lenders use the gross figure, ${dti}%; the take-home figure shows what is left to live on` : '. Lenders use the gross income, which the text does not give, so this is not the ratio that they would see'}`);
  if (front !== null) say.push(`housing takes ${front}% of the gross income`);
  if (ratio !== null) say.push(`against common limits, ${ratio}% is ${ratio <= 36 ? 'inside each of them' : ratio <= 43 ? 'above the 36% of a loan underwritten by hand, and inside 43%' : ratio <= 50 ? 'above 43%, and only some programs go up to 50%' : 'above 50%, which most programs do not take'}`);
  const many = cards(text), pct = (c: { balance: number; limit: number }) => round((c.balance / c.limit) * 100, 1), all = many.length > 1 ? { balance: many.reduce((n, c) => n + c.balance, 0), limit: many.reduce((n, c) => n + c.limit, 0) } : null;
  // The combined share is all balances over all limits. The mean of the single shares is another number, and the wrong one.
  if (all) { const mean = round(many.reduce((n, c) => n + pct(c), 0) / many.length, 1); say.push(`${list(many.map((c, i) => `card ${i + 1} is used to ${pct(c)}% (${round(c.balance, 2)} of ${round(c.limit, 2)})`))}. Together the cards are used to ${pct(all)}%: ${round(all.balance, 2)} of balances from ${round(all.limit, 2)} of limits${mean !== pct(all) ? `. The mean of the single shares, ${mean}%, is not the combined share` : ''}. ${advice(all.balance, all.limit)}${many.some((c) => pct(c) >= 30) && pct(all) <= 30 ? ', but a score can also look at each card alone' : ''}`); }
  const use = all ? pct(all) : m.balance !== null && m.limit ? round((m.balance / m.limit) * 100, 1) : null; if (use !== null && !all) say.push(`the cards are used to ${use}% of the limit. ${advice(m.balance!, m.limit!)}`);
  // "What is the range, and is 720 good?" asks for the scale, and not for the rules of loans.
  if (!say.length && !uk && /\b(?:ranges?|scales?|good|bad|fair|poor|excellent|exceptional|average|highest|lowest|maximum|minimum|top|bottom|ceiling|(?:super|sub)?prime|near[- ]prime)\b/i.test(text) && /\bscores?\b|\bfico\b|\bvantage/i.test(text) && !/\b(?:dti|debt|income|loan|mortgage|den(?:y|ied|ial)|factors?|weights?|how long|bureau)\b/i.test(text)) {
    const n = [...new Set([...text.matchAll(/(?<![\d.,$])([2-9]\d\d)(?![\d.,]*\d|\s*(?:%|dollars|usd))/gi)].map((x) => Number(x[1])))].filter((x) => x !== scale.low && x !== scale.high), at = (x: number) => scale.bands.find(([from]) => x >= from)?.[1];
    const band = /\b(superprime|near[- ]prime|subprime|prime|exceptional|excellent|very good|good|fair|poor)\b/i.exec(text)?.[1]?.toLowerCase().replace('-', ' '), k = n.length || /\b(?:ranges?|scales?|highest|lowest|maximum|minimum|top|bottom)\b/i.test(text) ? -1 : scale.bands.findIndex(([, b]) => b === band);
    if (k >= 0) say.push(`"${band}" on the ${scale.name} is ${scale.bands[k]![0]} to ${k ? scale.bands[k - 1]![0] - 1 : scale.high}`);
    if (scale.bands.length) say.push(`${n.length === 1 && n[0]! >= scale.low && n[0]! <= scale.high ? `${n[0]} lies in the range "${at(n[0]!)}" of the ${scale.name}, which goes from ${scale.low} to ${scale.high}` : `the ${scale.name} goes from ${scale.low} to ${scale.high}`}. Its ranges are: ${scale.bands.map(([from, b]) => `${b} from ${from}`).join(', ')}. Each lender draws its own line, so a good score is no promise of a loan`);
    else say.push(`the ${scale.name} goes from ${scale.low} to ${scale.high}`);
  }
  const wants = { dti: /\b(?:dti|debt[ -]to[ -]income|benchmark)/i.test(text), adverse: /\b(?:adverse|den(?:y|ied|ial)|declin\w+|reject\w*|refus\w+|reasons?|factors?)\b/i.test(text), time: /\b(?:how long|stay|years|bankruptcy|collections?|late payments?|inquir\w+)\b/i.test(text) }, any = say.length > 0;
  const part = FACTORS.filter((f) => new RegExp(`\\b${f.replace(/ \d+%$/, '').replace('length of credit history', '(?:length|age) of (?:the )?(?:credit )?history').replace('amounts owed', '(?:amounts? owed|(?:credit )?utilization)')}\\b`, 'i').test(text)), weigh = part.length > 0 && /\b(?:weights?|percent\w*|share|how (?:much|important)|counts?|breakdown|carry|carries)\b/i.test(text);
  if (weigh) say.push(`${list(part.map((f) => f.replace(/ (\d+%)$/, ' counts for $1')))} of a FICO Score, for people in general, by the published breakdown of FICO: ${FACTORS.join(', ')}. The weight can differ for one person${/^Vantage/.test(scale.name) ? '. VantageScore uses other weights' : ''}`);
  if ((wants.dti && (!weigh || /\bdti\b|debt/i.test(text))) || (!any && !weigh && !wants.adverse && !wants.time)) say.push(`common limits for debt to income in US home loans: ${DTI.map(([a, b]) => `${a}: ${b}`).join('; ')}. The fixed 43% limit of the general Qualified Mortgage rule was replaced by a price test, so 43% is no longer a legal ceiling`);
  if (wants.adverse || (!any && !weigh)) say.push(`weight of the factors in a FICO Score, for people in general: ${FACTORS.join(', ')}. ${ADVERSE}`);
  if (wants.time) say.push(TIMES);
  if (!any && !weigh) say.push(`scales: ${FICO.name} and ${VANTAGE.name} 300 to 850, ${INDUSTRY.name} 250 to 900, Canada 300 to 900. FICO ranges: ${FICO.bands.map(([n, b]) => `${b} from ${n}`).join(', ')}`);
  const sources = [scale === CANADA ? PAGES.canada : PAGES.score, ...(ratio !== null || wants.dti ? [PAGES.dti] : []), ...(wants.adverse ? [PAGES.adverse, PAGES.reasons] : []), ...(wants.time ? [PAGES.time] : [])];
  const wrong = checked.some((c) => !c.possible) || (claim !== null && dti !== null && Math.abs(claim - dti) > 0.6);
  // "Which bureaus run that site?" is about credit, but about none of our tables.
  const off_topic = !any && !weigh && !wants.dti && !wants.adverse && !wants.time && !/\b(?:scales?|ranges?|fico|vantage\w*|factors?|weights?)\b/i.test(text);
  return { ...base, off_topic, status: wrong ? 'numbers_do_not_fit' : any ? 'numbers_checked' : 'rules_only', valid: checked.length ? checked.every((c) => c.possible) : null, scores: checked, debt_to_income_percent: dti ?? claim, take_home_percent: net && debt !== null ? round((debt / net) * 100, 1) : null, housing_percent: front, utilization_percent: use, factors: FACTORS, sources, source: 'Published scales of FICO and VantageScore, the rules FCRA and Regulation B, and the guides of Fannie Mae, FHA and VA; the ratios are calculated', answer: `${say.map((s) => s[0]!.toUpperCase() + s.slice(1)).join('. ')}. We do not see any credit file, so we cannot confirm that a score belongs to a person: only the person or a lender with a legal reason can ask the bureau. A lender also decides by its own rules. Rules read at ${list(sources)} .` };
}
