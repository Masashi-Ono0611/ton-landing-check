import { list } from './get.ts';
import { type Answer } from './errors.ts';

/*
 * Results of trials that stand in the question with their intervals. "What do they say together?" has one right calculation, so no model does it.
 * Each result is weighted by how exact it is. The random-effects way (DerSimonian and Laird) also counts how far the trials are apart.
 */
const N = '(\\d*\\.\\d+|\\d+)', S = '([-−–+]?\\d*\\.\\d+|[-−–+]?\\d+)';
const num = (s: string) => Number(s.replace(/[−–]/, '-').replace('+', ''));
/** The names of the measures. Short names count only in capitals: "or" is a word. */
const KINDS: [string, RegExp, RegExp][] = [['hazard ratio', /\bhazard ratios?\b/i, /\bHRs?\b/], ['odds ratio', /\bodds ratios?\b/i, /\bORs?\b/], ['rate ratio', /\b(?:incidence )?rate ratios?\b/i, /\bIRRs?\b/], ['risk ratio', /\b(?:risk ratios?|relative risks?)\b/i, /\bRRs?\b/]];
const kindsIn = (t: string) => KINDS.filter(([, long, short]) => long.test(t) || short.test(t)).map(([k]) => k);
export type Pooled = { n: number; each: { value: number; low: number; high: number; clear: boolean }[]; fixed: [number, number, number]; random: [number, number, number]; i2: number; q: number; ratio: boolean };
export function pooled(t: string): Pooled | null {
  const kinds = kindsIn(t), ratio = kinds.length > 0, diff = /\b(?:mean differences?|effect sizes?|standardi[sz]ed|SMDs?|MDs?|Cohen|Hedges|risk differences?)\b/i.test(t); if (ratio === diff || kinds.length > 1) return null;
  const P = ratio ? N : S, re = new RegExp(`(?<![\\d.])${P}\\s*(?:,\\s*)?[(\\[]\\s*(?:(\\d\\d)\\s*%\\s*(?:CI|confidence interval)?\\s*[:,]?\\s*)?(?:CI\\s*[:,]?\\s*)?${P}\\s*(?:to|,|;|-|–|—)\\s*${P}\\s*[)\\]]`, 'gi');
  const all = [...t.matchAll(re)].map((m) => ({ value: num(m[1]!), level: m[2] ? Number(m[2]) : null, low: num(m[3]!), high: num(m[4]!) }));
  if (all.length < 2 || all.length > 40) return null; const told = [...t.matchAll(/\b(\d\d)\s*%\s*(?:CIs?\b|confidence|intervals?|credible)/gi)].map((m) => Number(m[1])), levels = new Set([...told, ...all.map((x) => x.level ?? told[0] ?? 95)]); if (levels.size !== 1) return null; const z = { 90: 1.6449, 95: 1.96, 99: 2.5758 }[[...levels][0]!]; if (!z) return null;
  const f = ratio ? Math.log : (x: number) => x, g = ratio ? Math.exp : (x: number) => x, none = ratio ? 1 : 0;
  if (all.some((x) => !(x.low < x.high && x.low <= x.value && x.value <= x.high) || (ratio && x.low <= 0))) return null;
  const rows = all.map((x) => ({ y: f(x.value), w: 1 / ((f(x.high) - f(x.low)) / (2 * z)) ** 2 })), sum = (k: (r: typeof rows[number]) => number) => rows.reduce((n, r) => n + k(r), 0);
  const W = sum((r) => r.w), mean = sum((r) => r.w * r.y) / W, q = sum((r) => r.w * (r.y - mean) ** 2), df = rows.length - 1, tau = Math.max(0, (q - df) / (W - sum((r) => r.w ** 2) / W)), V = sum((r) => 1 / (1 / r.w + tau)), wide = sum((r) => r.y / (1 / r.w + tau)) / V;
  const three = (m: number, w: number): [number, number, number] => [g(m), g(m - z / Math.sqrt(w)), g(m + z / Math.sqrt(w))];
  return { n: all.length, each: all.map(({ value, low, high }) => ({ value, low, high, clear: low > none || high < none })), fixed: three(mean, W), random: three(wide, V), i2: q > df ? (q - df) / q * 100 : 0, q, ratio };
}
export function pool(t: string): Answer | null {
  const p = pooled(t); if (!p) return null; const none = p.ratio ? 1 : 0, d = (x: number) => x.toFixed(2), say = ([m, a, b]: [number, number, number]) => `${d(m)} (${d(a)} to ${d(b)})`, clear = p.each.filter((x) => x.clear), [m, a, b] = p.random, shows = a > none || b < none, what = kindsIn(t)[0] ?? 'effect';
  return { status: 'calculated', agreement: p.i2 < 25 ? 'they_agree' : p.i2 < 60 ? 'partly' : 'they_disagree', claim: null, studies: p.each, source_count: p.n, sources: [], pooled: { model: 'random effects (DerSimonian-Laird)', value: Number(m.toFixed(4)), low: Number(a.toFixed(4)), high: Number(b.toFixed(4)) }, i_squared: Math.round(p.i2), as_of: new Date().toISOString(), source: 'Calculated by code from the results in the question', brief: `Together: ${what} ${say(p.random)}.`,
    answer: `Together the ${p.n} trials give ${/^[aeiou]/.test(what) ? 'an' : 'a'} ${what} of ${say(p.random)}. The interval ${shows ? `leaves out ${none}, so together they show an effect` : `includes ${none}, so together they do not settle that there is an effect; that is no proof that there is none`}. One by one: ${clear.length ? `${clear.length} of ${p.n} ${clear.length === 1 ? 'is' : 'are'} clear, with an interval that leaves out ${none}: ${list(clear.map((x) => say([x.value, x.low, x.high])))}` : `none is clear, because every interval includes ${none}`}. The trials are ${p.i2 < 25 ? 'close to each other' : p.i2 < 60 ? 'somewhat apart' : 'far apart, so one common number says little'} (I² ${Math.round(p.i2)}%). Method: inverse-variance weights${p.ratio ? ' on the logarithm of the ratio' : ''}, random effects (DerSimonian and Laird); with fixed effects it is ${say(p.fixed)}. We did not check the numbers or the quality of the trials.` };
}
