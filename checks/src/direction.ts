/** The first word of an answer must fit the direction of the question. "Is it under-collateralised?" must not get "Yes" for "it is covered". */
const NOT = /\bnot\b|n['’]t\b|\bnever\b/i;
export function direction(path: string, question: string, answer: string): string {
  // "Is it false that X is on the list?" asks for the opposite of "Is X on the list?".
  const turned = ['/sla', '/sanctions', '/reserves', '/cert'].includes(path) ? /^\W*(?:is it|would it be|am i|are we)\s+(wrong|false|incorrect|untrue|a lie|a mistake)\s+(?:(?:to (?:say|claim|think|state|write)|in saying)\s+)?that\s+([^]+)$/i.exec(question) : null;
  if (turned) { const own = direction(path, turned[2]!, answer), m = /^(Yes|No)\b[,:]?\s*/.exec(own), not = own === answer && /\b(?:not|never|no longer)\b|n['’]t\b/i.test(turned[2]!.split(/[.?!]/)[0]!); return m ? `${(m[1] === 'Yes') !== not ? 'No, that is not' : 'Yes, that is'} ${turned[1]!.toLowerCase()}. ${own.slice(m[0].length).replace(/^[a-z]/, (c) => c.toUpperCase())}` : own; }
  const q = question.trim(); if (!q || NOT.test(q)) return answer;
  if (path === '/reserves') {
    if (!/\b(?:under[- ]?collaterali[sz]ed|under[- ]?backed|unbacked|insolvent|(?:short|out) of reserves|shortfall|(?:gap|hole) in (?:the |its )?reserves)\b/i.test(q) || /^No, the report does not show/.test(answer)) return answer;
    // Other answers that start with "No" say that the figures prove nothing, and that is no shortfall.
    return answer.replace(/^Yes, (?:by the latest numbers: )?([^])/, (_, c: string) => `No, the report shows no shortfall. ${c.toUpperCase()}`).replace(/^No: (?=the reported reserves of .{1,60} are smaller)t/, 'Yes, there is a shortfall. T');
  }
  if (path === '/sla') return /\b(?:miss(?:ed)?|breach(?:ed)?|violat(?:e|ed)|fail(?:ed)?(?: to (?:meet|keep|reach))?|f[ae]ll (?:below|short of))\s+(?:(?:our|the|its|their|a|\d+(?:\.\d+)?%|uptime|monthly|service)\s+){0,4}(?:target|sla|objective|slo|goal|promise|commitment|\d+(?:\.\d+)?%)|\b(?:did|have|has)\s+(?:we|they|it|you)\s+(?:breach|violate|miss|fail)(?:ed)?\s+(?:it|that|this)\b/i.test(q) && !/\b(?:meet|met|keep|kept|within)\b(?<!to (?:meet|keep))/i.test(q) ? answer.replace(/^Yes, (?=.{1,120}? kept its target)/, 'No, it was not missed: ').replace(/^No, (?=.{1,120}? missed its target)/, 'Yes: ') : answer;
  if (path === '/landing') return /\b(?:unsafe|dangerous|risky|a risk|a bad idea)\b/i.test(q) ? answer.replace(/^No, do not type/, 'Yes, it is unsafe. Do not type') : answer;
  if (path === '/registry') {
    const m = /\b(lapsed|expired|out of date|active|current|valid)\b[^?]*\?/i.exec(q), s = /state of its LEI record is ([A-Z_]+)/.exec(answer), have = s?.[1]; if (!m || !have || /\b(?:through|until|till|by|in|after|before|on)\s+(?:\w+\s+){0,2}20\d\d\b|\bnext\b/i.test(q) || !/\bLEI\b/i.test(q) || !/^\W*(?:is|has|are|did)\b/i.test(q) || /^(?:Yes|No)\b/.test(answer)) return answer;
    const old = /lapsed|expired|out of date/i.test(m[1]!), yes = old ? have === 'LAPSED' : have === 'ISSUED'; return `${yes ? 'Yes' : 'No'}, the LEI is ${have}. ${answer}`;
  }
  return answer;
}
