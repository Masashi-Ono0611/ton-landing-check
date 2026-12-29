// How far does a grader get that knows nothing? If one of these rules is right much more or much less often than half of the time,
// a scoring module can win on our rows without judging anything.
import type { Case } from './lib.ts';

type Rule = (better: string, worse: string) => number; // above 0: picks the better answer, below 0: the worse one, 0: no choice
const RULES: Record<string, Rule> = {
  'the longer answer': (a, b) => a.length - b.length,
  'the answer that names its source': (a, b) => Number(/Source:/.test(a)) - Number(/Source:/.test(b)),
  'the answer that says yes': (a, b) => Number(/^(yes|true|they match)/i.test(a)) - Number(/^(yes|true|they match)/i.test(b)),
  'more digits': (a, b) => a.replace(/\D/g, '').length - b.replace(/\D/g, '').length,
  'the answer with "not" or "no"': (a, b) => Number(/\b(no|not|never)\b/i.test(a)) - Number(/\b(no|not|never)\b/i.test(b)),
};
/** Share of pairs that each rule gets right. A pair without a choice counts as half. */
export function report(cases: Pick<Case, 'chosen' | 'rejected'>[]): Record<string, number> {
  return Object.fromEntries(Object.entries(RULES).map(([name, rule]) => {
    const points = cases.reduce((sum, c) => { const d = rule(c.chosen, c.rejected); return sum + (d > 0 ? 1 : d < 0 ? 0 : 0.5); }, 0);
    return [name, Math.round((100 * points) / Math.max(1, cases.length))];
  }));
}
