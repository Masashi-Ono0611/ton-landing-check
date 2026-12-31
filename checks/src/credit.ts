import { InputError, clean, type Answer } from './errors.ts';
import { list, round } from './get.ts';

/*
 * Numbers about consumer credit: is a score possible on its scale, what the share of debt is, and which rule names it. We never see
 * the file of a person, so a score in a text is checked for being possible, and not for being true.
 */
type Scale = { name: string; low: number; high: number; bands: [number, string][] };
const FICO: Scale = { name: 'FICO Score (base versions)', low: 300, high: 850, bands: [[800, 'exceptional'], [740, 'very good'], [670, 'good'], [580, 'fair'], [300, 'poor']] };
const VANTAGE: Scale = { name: 'VantageScore 3.0 and 4.0', low: 300, high: 850, bands: [[781, 'superprime'], [661, 'prime'], [601, 'near prime'], [300, 'subprime']] };
const INDUSTRY: Scale = { name: 'FICO Auto and Bankcard Score', low: 250, high: 900, bands: [] };
const CANADA: Scale = { name: 'Canadian credit score (Equifax, TransUnion)', low: 300, high: 900, bands: [] };
const FACTORS = ['payment history 35%', 'amounts owed 30%', 'length of credit history 15%', 'new credit 10%', 'credit mix 10%'];
export const scaleOf = (t: string): Scale => /\b(?:canada|canadian)\b/i.test(t) ? CANADA : /\bvantage/i.test(t) ? VANTAGE : /\b(?:auto|bankcard|industry)\b[^.]{0,20}\b(?:score|fico)\b|\bfico\s+(?:auto|bankcard)\b/i.test(t) ? INDUSTRY : FICO;
const tidy = (t: string) => t.replace(/(\d),(?=\d{3}(?!\d))/g, '$1').replace(/(\d+(?:\.\d+)?)\s*k\b/gi, (_, n: string) => String(Number(n) * 1000));
/** Scores: a number after "score", "FICO" or "VantageScore", and not a version, a year or money. */
export function scores(text: string): number[] {
  const t = tidy(text).replace(/\b(?:vantage ?score|fico(?:\s+score)?)\s*(?:v(?:ersion)?\s*)?(?:\d{1,2}(?:\.\d)?|10\s*T)\b(?!\d)/gi, 'score').replace(/\b\d+\s*(?:-|–|to)\s*\d+\b/g, ' ');
  return [...new Set([...t.matchAll(/\bscore\b(?:\s+(?:can|could|ever|really|possibly))*\s+(?:be|reach(?:ed)?|hit|go (?:up to|above|over|as high as)|as high as)\s+(\d{3,4})(?![\d.]*\d|\s*(?:%|points?))/gi), ...t.matchAll(/\b(?:score|fico|vantage(?:score)?|rating|beacon)\b(?:\s+(?:of|is|was|at|as|with|a|an|shows?|says?|dropped|rose|fell|went|to|from|now|came|back|reported|listed|valid))*\s*[:=]?\s*(\d{1,4})(?![\d.]*\d|%|\s*%)/gi), ...t.matchAll(/\bscore\b[^.;\d]{0,50}\b(?:shows?|showing|returned|came back(?: at)?|reads?)\s+(\d{3})(?![\d.]*\d|\s*%)/gi), ...t.matchAll(/(?<![\d.$€£])(\d{3,4})\s+(?:credit\s+|fico\s+|vantage\s?)?score\b/gi)].map((m) => Number(m[1])))].slice(0, 5);
}
const M = '\\$?\\s*(\\d+(?:\\.\\d+)?)';
/** The money in a question: monthly debt, gross income, housing cost, and the balance and the limit of cards. */
export function money(text: string): { debt: number | null; income: number | null; housing: number | null; balance: number | null; limit: number | null } {
  let t = tidy(text); const get = (w: string) => { const a = new RegExp(`(?:\\b(?:yearly|annual|monthly)\\s+(?:gross\\s+)?)?(?:${w})\\b(?:\\s+(?:payments?|costs?|of|is|are|at|total|totals|monthly|gross|=))*\\s*[:=]?\\s*${M}([^.;,]{0,25})`, 'i').exec(t), b = new RegExp(`${M}(?:\\s*(?:usd|dollars))?((?:\\s*(?:\\/|per|a|in|of|monthly|yearly|annual|gross|total|month|mo|year|yr))*)\\s+(?:${w})\\b`, 'i').exec(t); return a ?? b; };
  const month = (m: RegExpExecArray | null) => { if (!m) return null; const yearly = /\b(?:year(?:ly)?|annual(?:ly)?|yr|annum)\b/i.test(`${m[0]}`); return yearly ? Number(m[1]) / 12 : Number(m[1]); };
  // "Loans and rent $2,480" is one sum for all debt, and not the cost of housing.
  const both = get('(?:loans?|cards?|debts?|car)\\s+(?:and|plus)\\s+(?:the\\s+)?(?:rent|mortgage|housing)|(?:rent|mortgage|housing)\\s+(?:and|plus)\\s+(?:the\\s+)?(?:loans?|cards?|debts?|car)'), mix = month(both), alone = (w: string) => { const all = t; t = both ? t.replace(both[0], ' ') : t; const m = month(get(w)); t = all; return m; };
  const sum = alone('debts?|obligations|debt payments|monthly payments') ?? mix, income = month(get('income|salary|earnings|earns?')), housing = alone('mortgage|rent|housing|PITI'), b = get('balances?|owes?'), l = get('limits?|credit line');
  return { debt: sum, income, housing, balance: b ? Number(b[1]) : null, limit: l ? Number(l[1]) : null };
}
const DTI = [['Conventional loan, Fannie Mae, underwritten by hand', '36%, and up to 45% with a higher score and reserves'], ['Conventional loan, Fannie Mae, by its software', 'up to 50%'], ['FHA, by hand', '31% for housing and 43% for all debt, and more with other strengths'], ['VA', '41% is a guide and not a limit']] as const;
const ADVERSE = 'A lender in the US that refuses because of a report must give the score that it used, its range, its date, who made it, and the main factors that hurt it: up to 4, and a fifth one if the number of inquiries was a factor (FCRA). It must also give the specific reasons or tell the person how to get them, normally within 30 days of a complete application (ECOA, Regulation B). The report is free on request within 60 days.';
/** The pages where these rules stand, read on 2026-12-30. */
const PAGES = { score: 'https://www.myfico.com/credit-education/what-is-a-fico-score', dti: 'https://selling-guide.fanniemae.com/sel/b3-6-02/debt-income-ratios', adverse: 'https://www.law.cornell.edu/uscode/text/15/1681m', reasons: 'https://www.consumerfinance.gov/rules-policy/regulations/1002/9/', time: 'https://www.law.cornell.edu/uscode/text/15/1681c', canada: 'https://www.canada.ca/en/financial-consumer-agency/services/credit-reports-score/credit-report-score-basics.html' };
const TIMES = 'Time in a US report: late payments and collections 7 years, Chapter 7 bankruptcy up to 10 years, hard inquiries 2 years.';

export function credit(q: { question: string }, now = Date.now()): Answer {
  const text = clean(q.question, 3000); if (!text) throw new InputError('Give "question": a score with its model, or debt and income, or a question about the factors.');
  const scale = scaleOf(text), found = scores(text), m = money(text), base = { as_of: new Date(now).toISOString(), scale: scale.name, range: [scale.low, scale.high] }, say: string[] = [];
  const uk = /\b(?:UK|United Kingdom|Britain|Experian UK|Equifax UK|Schufa|CIBIL|India)\b/i.test(text);
  const checked = uk ? [] : found.map((n) => { const ok = n >= scale.low && n <= scale.high; return { score: n, possible: ok, band: ok ? scale.bands.find(([from]) => n >= from)?.[1] ?? null : null }; });
  for (const c of checked) say.push(c.possible ? `${c.score} is possible on the scale of the ${scale.name}, ${scale.low} to ${scale.high}${c.band ? `, and lies in the range "${c.band}"` : ''}` : `${c.score} is NOT possible on the scale of the ${scale.name}, which goes from ${scale.low} to ${scale.high}. So this number is wrong, or it comes from another scale`);
  if (uk && found.length) say.push('This country has its own scales, and they differ for each bureau. We hold only the scales of the US and Canada, so we do not judge the number');
  const debt = m.debt, dti = debt !== null && m.income ? round((debt / m.income) * 100, 1) : null, front = m.housing !== null && m.income ? round((m.housing / m.income) * 100, 1) : null, said = /(\d{1,3}(?:\.\d+)?)\s*%\s*(?:DTI|debt[ -]to[ -]income)|(?:DTI|debt[ -]to[ -]income)(?:\s+(?:ratio|of|is|at|was))*\s*[:=]?\s*(\d{1,3}(?:\.\d+)?)\s*%/i.exec(text), claim = said ? Number(said[1] ?? said[2]) : null, ratio = dti ?? claim;
  if (dti !== null) say.push(`debt to income is ${dti}%: ${round(debt!, 2)} of monthly debt from ${round(m.income!, 2)} of gross monthly income${claim !== null && Math.abs(claim - dti) > 0.6 ? `. The ${claim}% in your text does NOT fit these numbers` : ''}`);
  if (front !== null) say.push(`housing takes ${front}% of the gross income`);
  if (ratio !== null) say.push(`against common limits, ${ratio}% is ${ratio <= 36 ? 'inside each of them' : ratio <= 43 ? 'above the 36% of a loan underwritten by hand, and inside 43%' : ratio <= 50 ? 'above 43%, and only some programs go up to 50%' : 'above 50%, which most programs do not take'}`);
  const use = m.balance !== null && m.limit ? round((m.balance / m.limit) * 100, 1) : null; if (use !== null) say.push(`the cards are used to ${use}% of the limit. ${use > 30 ? 'More than 30% usually hurts the score' : 'This is under the usual advice of 30%'}`);
  const wants = { dti: /\b(?:dti|debt[ -]to[ -]income|benchmark)/i.test(text), adverse: /\b(?:adverse|den(?:y|ied|ial)|declin\w+|reject\w*|refus\w+|reasons?|factors?)\b/i.test(text), time: /\b(?:how long|stay|years|bankruptcy|collections?|late payments?|inquir\w+)\b/i.test(text) }, any = say.length > 0;
  const part = FACTORS.filter((f) => new RegExp(`\\b${f.replace(/ \d+%$/, '').replace('length of credit history', '(?:length|age) of (?:the )?(?:credit )?history').replace('amounts owed', '(?:amounts? owed|(?:credit )?utilization)')}\\b`, 'i').test(text)), weigh = part.length > 0 && /\b(?:weights?|percent\w*|share|how (?:much|important)|counts?|breakdown|carry|carries)\b/i.test(text);
  if (weigh) say.push(`${list(part.map((f) => f.replace(/ (\d+%)$/, ' counts for $1')))} of a FICO Score, for people in general, by the published breakdown of FICO: ${FACTORS.join(', ')}. The weight can differ for one person${VANTAGE === scale ? '. VantageScore uses other weights' : ''}`);
  if ((wants.dti && (!weigh || /\bdti\b|debt/i.test(text))) || (!any && !weigh && !wants.adverse && !wants.time)) say.push(`common limits for debt to income in US home loans: ${DTI.map(([a, b]) => `${a}: ${b}`).join('; ')}. The fixed 43% limit of the general Qualified Mortgage rule was replaced by a price test, so 43% is no longer a legal ceiling`);
  if (wants.adverse || (!any && !weigh)) say.push(`weight of the factors in a FICO Score, for people in general: ${FACTORS.join(', ')}. ${ADVERSE}`);
  if (wants.time) say.push(TIMES);
  if (!any && !weigh) say.push(`scales: ${FICO.name} and ${VANTAGE.name} 300 to 850, ${INDUSTRY.name} 250 to 900, Canada 300 to 900. FICO ranges: ${FICO.bands.map(([n, b]) => `${b} from ${n}`).join(', ')}`);
  const sources = [scale === CANADA ? PAGES.canada : PAGES.score, ...(ratio !== null || wants.dti ? [PAGES.dti] : []), ...(wants.adverse ? [PAGES.adverse, PAGES.reasons] : []), ...(wants.time ? [PAGES.time] : [])];
  const wrong = checked.some((c) => !c.possible) || (claim !== null && dti !== null && Math.abs(claim - dti) > 0.6);
  return { ...base, status: wrong ? 'numbers_do_not_fit' : any ? 'numbers_checked' : 'rules_only', valid: checked.length ? checked.every((c) => c.possible) : null, scores: checked, debt_to_income_percent: dti ?? claim, housing_percent: front, utilization_percent: use, factors: FACTORS, sources, source: 'Published scales of FICO and VantageScore, the rules FCRA and Regulation B, and the guides of Fannie Mae, FHA and VA; the ratios are calculated', answer: `${say.map((s) => s[0]!.toUpperCase() + s.slice(1)).join('. ')}. We do not see any credit file, so we cannot confirm that a score belongs to a person: only the person or a lender with a legal reason can ask the bureau. A lender also decides by its own rules. Rules read at ${list(sources)} .` };
}
