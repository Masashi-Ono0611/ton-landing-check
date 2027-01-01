import { clean, type Answer } from './errors.ts';

/*
 * Two kinds of question that bring everything along: a refund clause with its fare, and a passage beside its original.
 * Code does the sum and compares the words. Each function gives null when a word or a number is left that it does not understand.
 */
const stamp = () => new Date().toISOString(), W: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };
const CUR = String.raw`(USD|EUR|GBP|INR|CAD|AUD|JPY|CHF|SEK|NOK|DKK|PLN|CZK|THB|SGD|HKD|NZD|ZAR|BRL|MXN|[$€£¥₹])\s?`, NUM = String.raw`(\d{1,3}(?:,\d{3})+(?:\.\d{1,2})?|\d+(?:\.\d{1,2})?)(?![\d,.]*\d)`, val = (s: string) => Number(s.replace(/,/g, ''));
const r2 = (n: number) => Math.round((n + 1e-9) * 100) / 100;

/** "I paid EUR 2,960. The clause says, 'Refund 80% of the fare.'" and its usual relatives: a charge per day, a charge in percent with a fixed fee, a share for each passenger, a rounding. */
export function refundClause(s: string): Answer | null {
  // "Deduct EUR 28 for each activated day, including today, then refund the remaining balance. Exactly three days count."
  let t = clean(s, 1500).replace(/[’]/g, "'").replace(/,?\s*(?:and )?then refund the (?:remaining balance|balance|remainder|rest)\b/i, ' and refund the rest'); if (/\bexactly \w+ days count\b/i.test(t)) t = t.replace(/\ba \w+-day (?=(?:\w+ ){0,2}(?:pass|ticket|card)\b)/gi, 'a ').replace(/\b(?:and )?(?:I )?activated it \w+ days ago\b/gi, ' ').replace(/(\bfor (?:each|every) )(?:activated|used|started) day(?:, including today,?)?/i, '$1completed day since booking').replace(/\bexactly (\w+) days count(?: under this rule)?\b/i, 'exactly $1 days have elapsed'); if (!/\b(?:refund\w*|get back|money back|returned|receive|arrive)\b/i.test(t) || !/\?/.test(t)) return null;
  // A second condition, a tax, a credit or a time limit makes another sum.
  if (/\b(?:unless|except|only if|provided|if|taxes|tax|VAT|voucher|credit|points|miles|minimum|maximum|at least|at most|up to|capped?|whichever|excluding|non-?refundable|not|never|no refund|already|partly|used (?:one|half|part)|half|third|quarter|hours?|weeks?|months?|later|then|plus tax|deposit|instal?lments?|insurance|discount|per cent of the remaining|remaining fare)\b/i.test(t.replace(/\bremaining reservations? (?:are|is) unaffected\b|\bnot (?:been )?used\b/gi, ' '))) return null;
  const paid = [...t.matchAll(new RegExp(String.raw`\b(?:paid|cost(?:s|ing)?|fare (?:was|is|of)|price (?:was|is|of)|booking (?:was|cost)|for)\s+(?:me\s+|us\s+|a total of\s+)?${CUR}${NUM}`, 'gi'))], p0 = paid[0]; if (!p0) return null;
  const cur = p0[1]!, fare = val(p0[2]!), m = (n: number) => (/^[A-Z]/.test(cur) ? `${cur} ` : cur) + n.toLocaleString('en-US', { minimumFractionDigits: Number.isInteger(n) ? 0 : 2, maximumFractionDigits: 2 });
  let rest = t.replace(p0[0], ' '); const take = (r: RegExp) => { const x = r.exec(rest); if (x) rest = rest.replace(x[0], ' '); return x; }, same = (c: string | undefined) => !c || c.toUpperCase() === cur.toUpperCase();
  let back = NaN, how = '', line = '';
  const shared = take(/\bdivide the (?:booking )?(?:price|fare|cost) equally (?:among|between) (?:all |the )?(?:passengers|travell?ers|guests|people)\b/i);
  if (shared) {
    const all = take(/\bfor (one|two|three|four|five|six|seven|eight|nine|ten|\d{1,2}) (?:passengers|travell?ers|guests|people)\b/i), gone = take(/\b(one|two|three|four|five|six|seven|eight|nine|ten|\d{1,2}) (?:passengers?|travell?ers?|guests?|people)\s+(?:cancel(?:s|led|ed)?|withdr[ae]ws?|drop(?:s|ped)? out)\b/i), pct = take(/\brefund (\d{1,3}(?:\.\d+)?)\s?% of each cancel+ed (?:passenger|travell?er|guest|person)'s share\b/i), n = (x: string) => W[x.toLowerCase()] ?? Number(x);
    if (!all || !gone || !pct) return null; const a = n(all[1]!), b = n(gone[1]!), q = Number(pct[1]); if (!(a >= 2) || !(b >= 1) || b > a || q > 100) return null;
    back = r2(fare / a * b * q / 100); how = `${m(fare)} / ${a} = ${m(r2(fare / a))} for each passenger, ${b} cancelled ${b === 1 ? 'share is' : 'shares are'} ${m(r2(fare / a * b))}, and ${q}% of that is ${m(back)}`; line = a > b ? ` The ${a - b} other reservation${a - b === 1 ? '' : 's'} stay${a - b === 1 ? 's' : ''} as booked.` : '';
  } else {
    const pct = take(/\brefund (\d{1,3}(?:\.\d+)?)\s?% of the (?:fare|price|ticket price|amount paid|booking price)\b/i);
    if (pct) {
      const q = Number(pct[1]), step = take(new RegExp(String.raw`,?\s*rounded (down|up) to the nearest (?:whole |full )?(?:multiple of )?(?:${CUR})?(\d{1,4})\b`, 'i')); if (q > 100 || step && !same(step[2])) return null;
      const raw = r2(fare * q / 100), by = step ? Number(step[3]) : 0; back = by ? r2((/down/i.test(step![1]!) ? Math.floor(raw / by + 1e-9) : Math.ceil(raw / by - 1e-9)) * by) : raw; if (by > fare || back > fare) return null;
      how = `${q}% of ${m(fare)} = ${m(raw)}${by ? `, rounded ${step![1]!.toLowerCase()} to a multiple of ${m(by)} = ${m(back)}` : ''}`;
    } else {
      const day = take(new RegExp(String.raw`\b(?:after )?deduct(?:ing|s)? ${CUR}${NUM} for (?:each|every) (?:completed |full |elapsed )?day (?:since|after|from) (?:the )?(?:booking|purchase)\b`, 'i'));
      if (day) {
        const gone = take(/\b(?:exactly )?(one|two|three|four|five|six|seven|eight|nine|ten|\d{1,3}) (?:completed |full |whole )?days? (?:have|has|had) (?:elapsed|passed|gone by)\b/i); if (!gone || !same(day[1])) return null;
        const d = W[gone[1]!.toLowerCase()] ?? Number(gone[1]), off = r2(val(day[2]!) * d); back = r2(Math.max(0, fare - off)); how = `${d} x ${m(val(day[2]!))} = ${m(off)}, and ${m(fare)} - ${m(off)} = ${m(r2(fare - off))}${off > fare ? ', so nothing is left to refund' : ''}`;
      } else {
        const keep = take(/\b(?:keeps?|retains?|charges?|deducts?|withholds?|takes?)\s+(?:an?\s+)?(?:cancel+ation (?:charge|fee)\s+(?:of\s+)?)?(\d{1,2}(?:\.\d+)?)\s?% of the (?:fare|price|ticket price)\b/i), fee = take(new RegExp(String.raw`\b(?:plus|and) (?:an? )?(?:(?:fixed|flat) )?(?:administration |service |booking |processing |handling )?(?:fee|charge) of ${CUR}${NUM}`, 'i')); const only = !keep && !fee ? take(new RegExp(String.raw`\b(?:flat |fixed )?cancel+ation (?:fee|charge) (?:of |is |was )${CUR}${NUM}`, 'i')) : null;
        if (only) { if (!same(only[1])) return null; const off = val(only[2]!); back = r2(Math.max(0, fare - off)); how = `${m(fare)} - ${m(off)} = ${m(r2(fare - off))}${off > fare ? ', so nothing is left to refund' : ''}`; }
        else {
        if (!keep || !fee || !same(fee[1])) return null;
        const share = r2(fare * Number(keep[1]) / 100), flat = val(fee[2]!); back = r2(Math.max(0, fare - share - flat)); how = `${keep[1]}% of ${m(fare)} = ${m(share)}, plus the fee of ${m(flat)} = ${m(r2(share + flat))} kept, and ${m(fare)} - ${m(r2(share + flat))} = ${m(r2(fare - share - flat))}${share + flat > fare ? ', so nothing is left to refund' : ''}`;
        }
      }
    }
  }
  if (!(back >= 0) || /\d/.test(rest) || new RegExp(String.raw`\b(?:${Object.keys(W).slice(1).join('|')})\b`, 'i').test(rest) || /\b(?:deduct\w*|fee|charge|keeps?|minus|less)\b/i.test(rest)) return null;
  // What is left must not hold a time limit, a waiver or a smaller circle of people: "before departure", "is waived", "for the cancelled passenger only".
  if (/\b(?:before|after|until|within|by the|departed|departure|missed|late|waiv\w*|only|family|group|each|every|per|children|child|adults?|passengers?|travell?ers?)\b/i.test(rest)) return null;
  return { status: 'worked_out', refundable: back > 0, amount_back: back, kept: r2(fare - back), currency: cur, source: 'the clause and the figures in the question', as_of: stamp(), answer: `${m(back)} is due back, by the clause in your question: ${how}. ${m(r2(fare - back))} of the fare is not refunded.${line} We added no other fee and no other condition: the full terms of the seller can hold more.` };
}

const plainWords = (x: string) => x.toLowerCase().replace(/[’‘]/g, "'").match(/[\p{L}\p{N}]+(?:'[\p{L}]+)*/gu) ?? [];
/** "Original by Hazel Wood: '...' Blog: '...'": is the sentence taken over, does it stand in quotation marks, and is its maker named? */
export function credited(s: string): Answer | null {
  const t = clean(s, 3000), m = /\b[Oo]riginal(?: text| passage| sentence)?(?: written)? by (\p{Lu}[\p{L}'’-]+(?: \p{Lu}[\p{L}.'’-]+){0,3}):\s*['‘"“](.{20,600}?)['’"”]\s+(?:the )?([\p{Lu}][\p{L} -]{2,30}):\s*['‘"“]([\s\S]{20,1500})['’"”]\s*$/u.exec(t); if (!m || !/\b(?:credit\w*|acknowledg\w*|attribut\w*|uncredited|cit(?:e|ed|ation)|borrow\w*|cop(?:y|ied)|source)\b/i.test(t.replace(m[2]!, ' ').replace(m[4]!, ' '))) return null;
  const who = m[1]!, source = m[2]!.trim(), text = m[4]!, label = m[3]!.trim().toLowerCase(), want = plainWords(source), all = plainWords(text); if (want.length < 6) return null;
  // Only the whole original, word for word, is judged here. A changed or shortened one needs a reader.
  const at = all.findIndex((_, i) => want.every((w, k) => all[i + k] === w)); if (at < 0) return null;
  const quotes = [...text.matchAll(/[“"]([^“”"]+)[”"]/g), ...text.matchAll(/‘((?:[^‘’]|’(?=\p{L})){8,}?)’(?!\p{L})/gu), ...text.matchAll(/(?<![\p{L}\p{N}])'([^']{8,})'(?!\p{L})/gu)].map((x) => plainWords(x[1]!)), holds = (q: string[], part: string[]) => q.some((_, i) => part.every((w, k) => q[i + k] === w)), inside = quotes.some((q) => holds(q, want)), some = !inside && quotes.filter((q) => q.length >= 2 && holds(want, q)).sort((a, b) => b.length - a.length)[0];
  const family = who.split(' ').at(-1)!, around = plainWords(text).filter((_, i) => i < at || i >= at + want.length), given = who.split(' ')[0]!,
    // "James Wood" is not Hazel Wood: another first name in front makes another person.
    // The name has to stand outside the sentence itself, as a word of its own.
    bare = text.replace(new RegExp(source.replace(/[.!?]+$/, '').split(/\s+/).map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('\\s+'), 'i'), ' ; '),
    named = bare.toLowerCase().includes(who.toLowerCase()) || [...bare.matchAll(new RegExp(String.raw`(?:(\p{Lu}[\p{L}'’-]+\.?)\s+)?(?<![\p{L}])${family.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\p{L}])`, 'gu'))].some((x) => !x[1] || x[1] === given || /^(?:Mr|Mrs|Ms|Dr|Prof|As|By|In|When|And|But|Author|Writer|Poet|To|From|Thanks|\p{L}+ing)\.?$/u.test(x[1]) || who.split(' ').includes(x[1])), own = around.length, same = `The ${label} repeats the whole sentence of ${who} word for word (${want.length} words): "${source}"`;
  const verdict = inside && named ? 'credited' : inside || named ? 'partly_credited' : 'not_credited';
  const say = verdict === 'credited' ? `Yes, it is credited correctly. ${same}. It stands in quotation marks, and ${who} is named as its maker.`
    : verdict === 'not_credited' ? `No, it is not credited. ${same}. There are no quotation marks around it, and ${who} is not named. Put the sentence in quotation marks and name ${who}, or write it in your own words.`
    : inside ? `Not fully. ${same}. The quotation marks are there, but ${who} is not named. Add the name.`
    : `Not fully. ${same}. ${who} is named, but ${some ? `only ${some.length} of the ${want.length} words stand in quotation marks ("${some.join(' ')}"), and the rest reads like the words of the ${label}. Move the closing mark to the end of the sentence` : 'there are no quotation marks, so a reader cannot see that the words themselves are taken over. Add them around the sentence'}.`;
  return { status: verdict, overlap_found: true, in_quotation_marks: inside, maker_named: named, copied_words: want.length, source: 'the two texts in the question, compared by code', as_of: stamp(), answer: `${say}${own > 3 ? ` The other ${own} words of the ${label} do not stand in the original.` : ''} We compared only these two texts. Whether a use needs permission is another question.` };
}
