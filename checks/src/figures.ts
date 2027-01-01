import { lineByLine } from './limits.ts';
import { spfWalk } from './stated-facts.ts';
import { clean, type Answer } from './errors.ts';

/*
 * Sums that a question settles with its own figures, in forms that the older readers leave out.
 * Each function gives null when a word, a number or a second condition is not understood. Then the check answers as before.
 */
const stamp = () => new Date().toISOString(), OWN = 'the figures in the question, calculated by code';
const ONES = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'], TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];
const WORD = String.raw`(?:(?:${TENS.slice(2).join('|')})(?:-(?:${ONES.slice(1, 10).join('|')}))?|${[...ONES].reverse().join('|')})`;
const NUM = String.raw`\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?`, END = String.raw`(?![\d,.]*\d)`, val = (s: string) => Number(s.replace(/,/g, ''));
const count = (w: string): number => { const t = w.toLowerCase(); if (/^\d/.test(t)) return val(t); const [a, b] = t.split('-'), i = TENS.indexOf(a!); return i > 1 ? i * 10 + (b ? ONES.indexOf(b) : 0) : ONES.indexOf(t); };
const r2 = (n: number) => Math.round((n + Number.EPSILON * Math.sign(n)) * 100) / 100, neat = (n: number, d = 4) => n.toLocaleString('en-US', { maximumFractionDigits: d });
/** No digit and no number in words is left: each one was used. "One" alone is mostly a pronoun. */
const spent = (rest: string) => !/\d/.test(rest) && !new RegExp(String.raw`\b(?:${WORD.replace(/\|one\b/, '').replace(/\|zero\b/, '')}|dozen|half|third|quarter|double[sd]?|twice|thrice)\b`, 'i').test(rest.replace(/\bone\b/gi, ' '));
const CODE: Record<string, string> = { $: 'USD', '€': 'EUR', '£': 'GBP' }, CUR = String.raw`(USD|EUR|GBP|CHF|CAD|AUD|NZD|SGD|INR|JPY|SEK|NOK|DKK|PLN|[$€£])\s?`, unit = (c: string) => CODE[c] ?? c.toUpperCase();
const cash = (c: string, n: number) => `${n < 0 ? '-' : ''}${/^[A-Z]/i.test(c) ? `${c.toUpperCase()} ` : c}${Math.abs(n).toLocaleString('en-US', { minimumFractionDigits: Number.isInteger(r2(n)) ? 0 : 2, maximumFractionDigits: 2 })}`;
const NEGATED = /\b(?:not|never|neither|nor|cannot|unless|except|excluding|excluded|exclud\w*|waiv\w*|however|but)\b|n['’]t\b/i;

/** What was refused or taken back, and a figure that is only a bound: neither may enter a sum as if it were granted or exact. */
const DENIED = /\b(?:den(?:y|ies|ied|ial)|refus\w*|declin\w*|reject\w*|ineligible|disallow\w*|forfeit\w*|revok\w*|void\w*|withdr[ae]w\w*|lost|disput\w*|instead|wrongly|asked for|requested|wants?|hopes?|promis\w*)\b/i;
const BOUND = /\b(?:at most|at least|up to|as (?:much|many|little|few) as|(?:no|not) (?:more|less|fewer) than|(?:more|less|fewer) than|capp?(?:ed)?|maximum|minimum|about|around|roughly|approximately|almost|nearly|between|estimated)\b/i;
const ELSE = /\b(?:another|other|different|separate|competitor\w*|friend\w*|partner\w*|wife|husband|brother|sister|colleague\w*|neighbou?r\w*|his|her|their|unrelated)\b/i, PAST = /\b(?:last|previous\w*|prior|former\w*|yesterday|used to|earlier|next)\b/i;
/** The sentences that tell something. A question that holds a figure tells something too. */
const toldIn = (s: string) => s.split(/(?<=[.?!])\s+/).filter((x) => !/\?\s*['"”’]?$/.test(x) || /\d/.test(x)).join(' ');

/** "Four minutes of complete downtime and twelve minutes of impaired access, weighted at 50%, in 10,000 monitored minutes." Both ways of counting. */
export function partOutage(raw: string): Answer | null {
  // "An hour" and "half an hour" are durations too. One that stays in words is not read, see below.
  let s = raw.replace(/\b(?:a|one) minute and a half\b/gi, '1.5 minutes').replace(/\b(?:an|one) hour and a half\b/gi, '90 minutes').replace(/\bhalf an hour\b|\b(?:a )?half-hour\b/gi, '30 minutes').replace(/\b(?:a )?quarter of an hour\b/gi, '15 minutes').replace(/\ban?[ -](?:(?:full|whole)\s+)?(?=(?:hour|minute|second)\b(?!-))/gi, '1 ').replace(new RegExp(String.raw`(?<![\w-])(${WORD})(?=[- ](?:(?:full|whole|complete|monitored)\s+)?(?:minutes?|hours?|seconds?)\b)`, 'gi'), (w) => String(count(w))).replace(/(?<=\d)-(?=(?:minute|hour|second)s?\b)/gi, ' ').replace(/(?<![\w-])(two|three|four|five|six)\s+(?:separate\s+|distinct\s+|further\s+)?(\d+(?:\.\d+)?)\s+(minute|hour|second)s?\s+(?=(?:interruptions|degradations|slowdowns|disruptions|outages|incidents|periods|episodes)\b)/gi, (_, n: string, x: string, u: string) => `${Number(count(n)) * Number(x)} ${u}s `).replace(/\b(?:no|without(?: any)?)\s+(?:other\s+|further\s+)?(?:exclusions?|incidents?|outages?|downtime|maintenance)\b/gi, ' ');
  // "Two separate degraded periods of 15 and 25 minutes, weighted at 30% each."
  s = s.replace(/\b(?:2|two)\s+(?:separate\s+|distinct\s+)?(degraded|impaired|partial|limited|reduced|restricted)\s+(?:service\s+)?(?:periods|intervals|spells|phases|incidents)\s+of\s+(\d+(?:\.\d+)?)\s+(?:minutes?\s+)?and\s+(\d+(?:\.\d+)?)\s+minutes\b/gi, (_, w: string, a: string, b: string) => `${Number(a) + Number(b)} minutes of ${w} service`).replace(/(\b(?:weighted|counted|rated|scored)\s+(?:at|as)\s+\d{1,2}(?:\.\d+)?\s?%(?:\s+severity)?)\s+each\b/gi, '$1');
  // "Does it pass under each method?" holds no figure, so its words change no sum.
  const told = toldIn(s), bare = s.replace(/\b(?:the|its|our|their) only (?=(?:incidents?|interruptions?|outages?|disruptions?|problems?|faults?|events?)\b)/gi, '');
  // A part that the question leaves out changes the sum, wherever it is said.
  if (NEGATED.test(bare) || /\b(?:exclud\w*|ignor\w*|disregard\w*|leav(?:e|ing) (?:out|aside)|apart from|without|only|alone|just|if|forgiv\w*|credited|suppos\w*|assum\w*)\b/i.test(bare) || DENIED.test(told.replace(/\bpromis\w*/gi, ' ')) || ELSE.test(told) || PAST.test(told) || BOUND.test(told)) return null;
  if (NEGATED.test(told) || /\b(?:maintenance|planned|scheduled (?:work|down)|credits?|refund\w*|each|every|per|daily|hourly|weekly|apiece|if|about|around|almost|nearly|over (?:the )?limit|up to|at least|more than|less than|under(?=\s+\d)|ignor\w*|discount\w*|overlap\w*|simultaneous\w*|same time|during the|of which|including|included)\b/i.test(told)) return null;
  const T = String.raw`(${NUM})\s+((?:\w+\s+){0,2}?)(minutes?|hours?|seconds?)\b`, size = (n: string, u: string) => val(n) * (/^h/i.test(u) ? 60 : /^s/i.test(u) ? 1 / 60 : 1);
  const share = [...s.matchAll(/\b(?:weighted|counted|counts?|rated|scored|valued)\s+(?:only\s+)?(?:at|as|by|with|for)\s+(?:a\s+)?(?:(?:weight|factor|severity)\s+of\s+)?(?:(\d{1,2}(?:\.\d+)?)\s?(?:%|percent\b)|(0?\.\d+)(?![\d%])|(half)\b)(?:\s+(?:weight|severity|impact|of (?:their|its|the) (?:duration|length|time)))?/gi)], goal = [...s.replace(share[0]?.[0] ?? '#', ' ').matchAll(/(?<![\d.])(9\d(?:\.\d+)?)\s?(?:%|percent\b)/gi)]; if (goal.length !== 1 || share.length !== 1) return null;
  const whole = [...s.matchAll(new RegExp(String.raw`\b(?:over|across|in|of|out of|during|for|within|covers?|measured over|spans?)\s+(?:a\s+(?:period|window|total)\s+of\s+|a\s+|the\s+)?${T}`, 'gi'))].filter((m) => /\b(?:monitored|measured|service|total|scheduled|observed|operating|elapsed|recorded|contract|consecutive|continuous)\b/i.test(m[2]!) || /\b(?:over|across|out of|window of|period of|total of)\b/i.test(m[0]) && size(m[1]!, m[3]!) >= 600); if (whole.length !== 1) return null;
  const span = size(whole[0]![1]!, whole[0]![3]!), w = share[0]![3] ? 0.5 : share[0]![2] ? Number(share[0]![2]) : Number(share[0]![1]) / 100;
  // The weight belongs to the incident right before it, so its place is kept as a mark.
  s = s.replace(share[0]![0], ' # ').replace(whole[0]![0], ' . ').replace(goal[0]![0], ' . ');
  const parts = s.split(/(?:,\s*(?:and\s+|then\s+|plus\s+)?|;|\s+and\s+|\s+plus\s+|\s+then\s+|[.?!](?=\s|$)|:)(?=[^#]*?[a-z\d])/i), rows: { n: number; part: boolean; marked: boolean }[] = []; let free = 0;
  for (const p of parts) {
    const d = [...p.matchAll(new RegExp(T, 'gi'))]; if (!d.length) { if (/#/.test(p)) { if (!rows.length) return null; rows.at(-1)!.marked = true; } if (/\d/.test(p) || /\b(?:outages?|downtime|offline|unavailab\w*|degrad\w*|impair\w*|interrupt\w*|blackout\w*|slow\w*|went down|was down)\b/i.test(p) && told.includes(p.replace(/[\s#.]+$/, '').trim().slice(0, 40))) return null; continue; } if (d.length > 1) return null;
    const some = /#/.test(p) && /\b(?:interruptions?|disruptions?|incidents?)\b/i.test(p) && !/\b(?:complete|total|full|fully|entire|hard)\b/i.test(p) || /\b(?:impair\w*|degrad\w*|partial\w*|slow\w*|reduced|limited|intermittent|latency|restricted|brownout)\b/i.test(p), all = /\b(?:complete|total|full|fully|entire|hard|down|downtime|outages?|offline|unavailab\w*|blackout|shutdown|failure)\b/i.test(p), strong = /\b(?:complete|total|full|fully|entire|hard)\b/i.test(p); if (!some && !all || some && strong || !spent(p.replace(d[0]![0], ' ')) || /\b(?:both|several|repeated|recurring|times)\b/i.test(p)) return null;
    rows.push({ n: size(d[0]![1]!, d[0]![3]!), part: some, marked: /#/.test(p) }); free++;
  }
  // Each duration was read: no unit of time may be left in words.
  if (/\b(?:hours?|minutes?|seconds?|days?|weeks?|months?)\b/i.test(parts.reduce((t, p) => `${t} ${p.replace(new RegExp(T, 'gi'), ' ')}`, ''))) return null;
  const part = rows.filter((x) => x.part), full = rows.filter((x) => !x.part); if (free > 6 || part.length !== 1 || !full.length || !part[0]!.marked || full.some((x) => x.marked) || !(span > 0) || !(w > 0 && w < 1)) return null;
  const n = (x: number) => Number(x.toFixed(6)), a = n(full.reduce((t, x) => t + x.n, 0)), b = part[0]!.n, target = Number(goal[0]![1]), may = n(span * (100 - target) / 100), ways = [['weighted', n(a + b * w), `${neat(a)} + ${neat(b)} x ${neat(w * 100)}%`], ['full-duration', n(a + b), `${neat(a)} + ${neat(b)}`]] as const, ok = ways.map((x) => x[1] <= may + 1e-9); if (a + b > span) return null;
  return { status: ok[0] === ok[1] ? (ok[0] ? 'met' : 'missed') : 'depends_on_the_rule', compliant: ok[0] === ok[1] ? ok[0] : null, target_percent: target, allowed_minutes: may, weighted_minutes: ways[0][1], full_minutes: ways[1][1], weighted_uptime_pct: n(100 - ways[0][1] / span * 100), full_uptime_pct: n(100 - ways[1][1] / span * 100), source: OWN, as_of: stamp(),
    answer: `${ok[0] === ok[1] ? (ok[0] ? 'Yes, it is met by both ways of counting' : 'No, it is missed by both ways of counting') : 'It depends on the way of counting: yes with weights, no with full durations'}. ${target}% of ${neat(span)} minutes allows ${neat(may)} minutes. ${ways.map(([name, d, sum], i) => `The ${name} downtime is ${sum} = ${neat(d)} minutes, so the availability is ${neat(100 - d / span * 100)}%: ${Math.abs(d - may) < 1e-9 ? 'exactly at the limit, so it still passes' : ok[i] ? `it passes with ${neat(may - d)} minutes to spare` : `it fails by ${neat(d - may)} minutes`}`).join('. ')}. The contract decides which way counts. We only did the arithmetic on the figures in your question.` };
}

/** "18 sessions at USD 40 each. Three instructor-cancelled sessions qualify for full refunds. The school invoiced USD 680." */
export function cancelledUnits(raw: string): Answer | null {
  const s = raw.replace(/\b(?:no|without(?: any)?)\s+(?:additional|extra|other|further)\s+(?:charges?|fees?|costs?)(?:\s+or\s+\w+)?\b|\b(?:no|without)\s+(?:tax(?:es)?|VAT|fees?)\b/gi, ' ');
  if (/%|\bper ?cent\b|\b(?:tax(?:es)?|VAT|GST|fees?|shipping|delivery|deposit|partial\w*|half|only|first|last|if|unless|except|not|never|no|neither|none|another|already|paid|credit note|balance|discount\w*|minimum|late|waiv\w*|replac\w*|rescheduled|make-?up|each way|package|bundle|up to|would|could|may|might|pending|requested|whether|disputed?)\b|n['’]t\b/i.test(s)) return null;
  const C = `${CUR}(${NUM})${END}`, at = [...s.matchAll(new RegExp(String.raw`(?<![\d.,-])(${NUM}|${WORD})\s+((?:[a-z][a-z-]*\s+){1,4}?)(?:(?:at|for)\s+${C}\s+(?:each|apiece|per\s+([a-z]+)|an?\s+([a-z]+)))`, 'gi'))]; if (at.length !== 1) return null;
  const stem = (x: string) => x.toLowerCase().replace(/(?<=s|x|z|ch|sh)es$|(?<!s)s$/, ''), noun = at[0]![2]!.trim().split(/\s+/).at(-1)!, per = at[0]![5] ?? at[0]![6]; if (per && stem(per) !== stem(noun)) return null;
  const rest = s.replace(at[0]![0], ' # '), OFF = String.raw`(?:cancel+ed|called off|missed by the (?:teacher|instructor|provider|school|seller))`, N = String.raw`${noun.slice(0, -1).replace(/[^a-z]/gi, '')}[a-z]*`, W = String.raw`(${NUM}|${WORD})(?:\s+of\s+(?:them|these|those|the\s+${N}))?`;
  const off = [...rest.matchAll(new RegExp(String.raw`(?<![\d.,-])${W}\s+(?:(?:[a-z]+-)?cancel+ed\s+${N}|(?:${N}\s+)?(?:(?:were|was|are|is|have been|has been|got)\s+)?${OFF}(?=\s*(?:[.,;]|$)|\s+(?:and|by|because|so|which|that|with|on|in|this|last|due|for|at|(?:will )?gets?|receives?|qualif\w+|are|is|were|was|carry|come)\b))\b`, 'gi'))]; if (off.length !== 1) return null;
  const tail = rest.slice(off[0]!.index + off[0]![0].length).split(/[.?!;](?:\s|$)/).slice(0, 2).join(' ; '); // The refund has to be granted in plain words, and right behind the cancellation: "qualify for full refunds", "are fully refunded".
  const GRANT = /^(?:\s+(?:by|from)\s+(?:the|our|your)\s+[a-z]+)?\s*[,;]?\s*(?:and|which|that|so|they|these|both|all|the\s+\w+)?\s*(?:(?:qualify|qualifies|qualified|(?:are|is|were|was)\s+eligible)\s+for|(?:are|is|were|was)\s+(?:entitled|due)(?:\s+to)?|(?:will\s+)?(?:gets?|receives?|got|received|carry|carries|have|has)|come\s+with|(?:are|is|were|was|have been|has been|will be|must be)(?=\s+(?:fully|refunded|credited|reimbursed)))\s+(?:(?:a|the|their)\s+)?(?:full\s+(?:refunds?|credits?|reimbursements?)|fully\s+(?:refunded|credited|reimbursed)|(?:refunded|credited|reimbursed)\s+in\s+full)(?=\s*(?:[.,;]|$)|\s+(?:and|by|because|under|as)\b)/i;
  if (!GRANT.test(tail) || DENIED.test(s) || ELSE.test(s) || PAST.test(s) || BOUND.test(toldIn(s)) || /\b(?:weekly|monthly|yearly|daily|(?:per|a|each|every)\s+(?:day|week|month|year|term))\b/i.test(s)) return null;
  const bill = [...rest.matchAll(new RegExp(String.raw`\b(?:invoiced?|bill(?:ed|s)?|charg(?:ed|es)|asks?(?: for)?|demands?)\b(?:\s+(?:us|me|you|shows?|says?|is|was|for|of|a|the|total|amount|states?|lists?))*\s+${C}`, 'gi'))]; if (bill.length > 1) return null;
  const left = [off[0]![0], bill[0]?.[0] ?? ''].filter(Boolean).reduce((t, x) => t.replace(x, ' '), rest); if (!spent(left) || /\b(?:cancel\w*|refunded|deduct\w*|subtract\w*|credited)\b/i.test(left.replace(/\b(?:fully|in full)\b/gi, ' ').replace(/\brefunded\b(?=[^.?!]*$)/i, ' ').replace(/\b(?:are|is|were|was|be|been)\s+(?:refunded|credited)\b/gi, ' ')) || new Set([at[0]![3]!, ...(bill[0] ? [bill[0][1]!] : [])].map(unit)).size > 1 || /[$€£¥]|\b(?:USD|EUR|GBP|JPY|CHF)\b/.test(left)) return null;
  if (!/\b(?:pay|payable|owe|due|right|correct|overcharg\w*|amount|total|refund)\b[^?]*\?/i.test(s)) return null;
  const n = count(at[0]![1]!), k = count(off[0]![1]!), p = val(at[0]![4]!), c = at[0]![3]!; if (!(n > 0 && k > 0 && k <= n && p > 0 && Number.isInteger(n) && Number.isInteger(k))) return null;
  const gross = r2(n * p), back = r2(k * p), due = r2(gross - back), told = bill[0] ? val(bill[0][2]!) : null, gap = told === null ? 0 : r2(told - due), m = (x: number) => cash(c, x);
  return { status: told === null ? 'worked_out' : gap ? 'mismatch' : 'matches', verified: told === null ? null : gap === 0, payable: due, expected_total: due, credit_due: back, billed_total: told, difference: gap, source: OWN, as_of: stamp(),
    answer: `${m(due)} is payable. ${n} ${noun} at ${m(p)} make ${m(gross)}, and the full refund for the ${k} cancelled is ${k} x ${m(p)} = ${m(back)}: ${m(gross)} - ${m(back)} = ${m(due)}.${told === null ? '' : gap ? ` The invoice says ${m(told)}, which is ${m(Math.abs(gap))} too ${gap > 0 ? 'much. Ask for a corrected invoice before you pay' : 'little. Ask the seller why before you pay'}.` : ' The invoice says the same.'} This rests on the figures in your question: we did not see the order, the invoice or the record of the cancellations.` };
}

/** "Refund 70% of the fare, with a guaranteed minimum refund of EUR 175": a share with a floor or a ceiling, on the refund or on the charge. */
export function boundedRefund(raw: string): Answer | null {
  const s = clean(raw, 1500).replace(/[’]/g, "'"); if (!/\?/.test(s) || !/\b(?:refund\w*|reimburs\w*|get back|money back|cancel\w*)\b/i.test(s)) return null;
  const C = `${CUR}(${NUM})${END}`, paid = [...s.matchAll(new RegExp(String.raw`\b(?:paid|cost(?:s|ing)?|fare (?:was|is|of)|price (?:was|is|of)|booking (?:was|cost|of)|ticket (?:was|of)|for)\s+(?:me\s+|us\s+|a total of\s+|exactly\s+)?${C}`, 'gi'))]; if (paid.length !== 1) return null;
  const c = paid[0]![1]!, fare = val(paid[0]![2]!); let rest = s.replace(paid[0]![0], ' ');
  const pct = [...rest.matchAll(/(?<![\d.])(\d{1,3}(?:\.\d+)?)\s?(?:%|percent)\s+of\s+(?:the\s+|your\s+|my\s+)?(?:(?:ticket|booking|original|full|paid|total)\s+)?(?:fare|price|amount(?: paid)?|cost|payment)\b/gi)]; if (pct.length !== 1 || Number(pct[0]![1]) > 100) return null;
  const BACK = /\b(?:refund\w*|reimburs\w*|returns?|returned|pays? back|give(?:s|n)? back|get back)\b/i, KEEP = /\b(?:charges?|fees?|keeps?|retains?|retained|withholds?|deducts?|deducted|deduction|penalty)\b/i;
  const kind = (t: string): 'back' | 'keep' | null => { const a = BACK.test(t), b = KEEP.test(t); return a === b ? null : a ? 'back' : 'keep'; };
  // The verb of the share stands before it in the same sentence, or right behind it: "70% of the fare is refunded".
  const head = rest.slice(0, pct[0]!.index).split(/[.?!;:]\s|['"“]/).at(-1)!, next = rest.slice(pct[0]!.index + pct[0]![0].length), shareIs = kind(head) ?? (BACK.test(head) || KEEP.test(head) ? null : kind(next.split(/[.?!;,]/)[0]!)); if (!shareIs) return null;
  const KINDS = String.raw`(?:refund|reimbursement|charge|fee|cancellation charge|cancellation fee|deduction|penalty)`, LOW = String.raw`(?:guaranteed\s+minimum|minimum|at least|no(?:t)? less than|never less than)`, HIGH = String.raw`(?:maximum|at most|up to|no(?:t)? more than|never more than|capped at|cap of|limited to|not exceeding|not to exceed)`, LINK = String.raw`(?:\s+(?:guaranteed\s+)?(${KINDS}))?(?:\s+(?:of|is|being))?\s+`;
  const low = [...rest.matchAll(new RegExp(String.raw`\b${LOW}${LINK}${C}`, 'gi'))], high = [...rest.matchAll(new RegExp(String.raw`\b${HIGH}${LINK}${C}`, 'gi'))]; if (low.length > 1 || high.length > 1 || !low.length && !high.length) return null;
  for (const m of [...pct, ...low, ...high]) rest = rest.replace(m[0], ' ');
  // "(EUR 175 minimum)" and every other figure is not read. A time limit, a tax or a second case makes another sum.
  if (!spent(rest) || [...low, ...high].some((m) => unit(m[2]!) !== unit(c)) || /%|[$€£¥]/.test(rest)) return null;
  if (/\b(?:unless|except|only|provided|whichever|excluding|non-?refundable|not|never|no|already|partly|hours?|days?|weeks?|months?|before|after|until|within|later|then|tax(?:es)?|VAT|voucher|credit|points|deposit|instal?lments?|insurance|discount|plus|minus|less|additional|administration|booking fee|service fee|each|every|per|passengers?|travell?ers?|people|persons?|tickets|children|waiv\w*|remaining|rounded|rest|balance|weather|another|nearest)\b|n't\b/i.test(rest.replace(/\b(?:not (?:been )?used|unused)\b/gi, ' ')) || /\bif\b/i.test(rest.replace(/\bif (?:i|we) cancel(?: (?:it|this|now|today|my \w+|the \w+|our \w+))*\b/gi, ' '))) return null;
  // A bound belongs to the noun in front of it: "20% of the fare, with the refund capped at $300" limits the refund and not the fee.
  const on = (m: RegExpMatchArray): 'back' | 'keep' | null => { if (m[1]) return kind(m[1]); const at = s.indexOf(m[0]), from = Math.max(...['. ', '? ', '; ', '! '].map((x) => s.lastIndexOf(x, at))) + 1, share = s.indexOf(pct[0]![0]), before = s.slice(share >= from && share < at ? share + pct[0]![0].length : from, at), after = s.slice(at + m[0].length).split(/[.?!;]/)[0]!; if (BACK.test(before) || KEEP.test(before)) return kind(before); return BACK.test(after) || KEEP.test(after) ? (kind(after) === shareIs ? shareIs : null) : shareIs; };
  const share = r2(fare * Number(pct[0]![1]) / 100), L = low[0] ? { side: on(low[0]), n: val(low[0][3]!) } : null, H = high[0] ? { side: on(high[0]), n: val(high[0][3]!) } : null; if (L && !L.side || H && !H.side || !(fare > 0) || (L?.n ?? 0) > fare || L && H && (L.side !== H.side || L.n > H.n)) return null;
  // "Up to 80%" is no exact share, and a ceiling is no guarantee.
  const say = toldIn(s), ahead = s.slice(Math.max(0, s.indexOf(pct[0]![0]) - 24), s.indexOf(pct[0]![0])); if (/\b(?:up to|at most|at least|as much as|maximum(?: of)?|minimum(?: of)?|(?:more|less) than|about|around|roughly|approximately)\s*$/i.test(ahead) || DENIED.test(s) || ELSE.test(say) || /\b(?:may|might|could|discretion\w*|ineligible|eligible|entitled|weekly|monthly|yearly|annual\w*)\b/i.test(say)) return null;
  if (H && !L && /\b(?:guarantee\w*|at least|minimum|for sure|certain\w*)\b[^?]*\?/i.test(s.slice(Math.max(0, ...['. ', '! ', "' ", '” '].map((x) => s.lastIndexOf(x)))))) return null;
  const side = (L ?? H)!.side!, start = side === shareIs ? share : r2(fare - share); let end = start; if (L) end = Math.max(end, L.n); if (H) end = Math.min(end, H.n); const back = side === 'back' ? end : r2(fare - end), kept = r2(fare - back), m = (n: number) => cash(c, n), word = side === 'back' ? 'refund' : 'charge';
  const why = [L ? `the minimum ${word} is ${m(L.n)}, ${start < L.n ? 'which is more, so it applies' : start > L.n ? 'which is less, so the percentage stays' : 'the same amount'}` : '', H ? `the maximum ${word} is ${m(H.n)}, ${start > H.n ? 'which is less, so it applies' : start < H.n ? 'which is more, so it changes nothing' : 'the same amount'}` : ''].filter(Boolean).join(', and ');
  return { status: 'worked_out', refundable: back > 0, amount_back: back, kept, currency: unit(c), source: 'the terms and the figures in the question', as_of: stamp(), answer: `${m(back)} is due back, by the terms in your question. ${pct[0]![1]}% of ${m(fare)} is ${m(share)}${side === shareIs ? '' : `, which leaves a ${word} of ${m(start)}`}; ${why}. The seller keeps ${m(kept)}. We added no other fee and no other condition: the full terms of the seller can hold more.` };
}

/** "Shift $2,000 of my limit from one card to another. Both have $5,000 limits and $1,500 balances." The limits move, the debts stay. */
export function limitMoved(s: string): Answer | null {
  const A = String.raw`([$€£])\s?(${NUM})${END}`, SIDE = String.raw`(?:(?:the|my|our|a)\s+)?(one|another|other|first|second|1st|2nd|card\s+(?:[A-D]|1|2|one|two))(?:\s+(?:card|one|account))?`;
  const go = [...s.matchAll(new RegExp(String.raw`\b(?:shift|mov|transfer|reallocat|reassign|redistribut)(?:e|es|ed|ing|s)?\s+${A}\s+(?:of|in)\s+(?:(?:my|the|our|available|unused|total|credit)\s+){0,3}(?:limits?|lines?|credit)\s+from\s+${SIDE}\s+(?:on)?to\s+${SIDE}\b`, 'gi'))]; if (go.length !== 1) return null;
  if (NEGATED.test(s) || /%|\b(?:annual|interest|fee|new (?:card|purchase)|raises?|increas\w*|pay(?:s|ing)? (?:off|down)|paid|close[sd]?|closing|three|third|joint|authorized user|business|each month|pending|would like|doubl\w*|half)\b/i.test(s)) return null;
  const told = toldIn(s); if (DENIED.test(told) || ELSE.test(told.replace(go[0]![0], ' ')) || PAST.test(told) || BOUND.test(told) || /\b(?:combined|total|joint|shared|overall|average)\s+(?:[$€£]\s?[\d,.]+\s+)?(?:credit\s+)?(?:limits?|balances?|debts?|lines?)\b/i.test(told)) return null;
  const place = (x: string) => (/^(?:first|1st|card\s+(?:A|1|one))$/i.test(x) ? 0 : /^(?:second|2nd|card\s+(?:B|2|two))$/i.test(x) ? 1 : -1), NAME = String.raw`\b(first|second|1st|2nd|card\s+(?:A|B|1|2|one|two))\b`, sign = go[0]![1]!;
  const plain = s.replace(go[0]![0], ' # '); let rest = plain; const lim: (number | undefined)[] = [], owe: (number | undefined)[] = [], same = /\b(?:both|each|the two cards)\b/i.test(plain) && !new RegExp(NAME, 'i').test(plain); let bad = false, seen = 0;
  for (const m of plain.matchAll(new RegExp(String.raw`${A}\s+(?:credit\s+)?(limits?|lines?|balances?|debts?|owed|owing)\b|\b(limits?|lines?|balances?|debts?|owes?)\s+(?:of\s+|is\s+|=\s*)?${A}(?!\s+(?:credit\s+)?(?:limit|line|balance|debt))`, 'gi'))) {
    const to = /^l/i.test(m[3] ?? m[4]!) ? lim : owe, n = val(m[2] ?? m[6]!); seen++; bad ||= (m[1] ?? m[5]) !== sign; rest = rest.replace(m[0], ' ');
    if (same) { bad ||= to.length > 0; to[0] = to[1] = n; continue; }
    // Two different cards: each sum goes to the card that is named with it, and never by the order of the text.
    const behind = new RegExp(String.raw`^\s+(?:on|for|of|with|at)\s+(?:(?:the|my)\s+)?${NAME}`, 'i').exec(plain.slice(m.index + m[0].length))?.[1], from = Math.max(...['. ', '? ', '; ', '! '].map((x) => plain.lastIndexOf(x, m.index))) + 1, before = [...plain.slice(from, m.index).matchAll(new RegExp(NAME, 'gi'))].at(-1)?.[1], k = place((behind ?? before ?? '').replace(/\s+/g, ' ')); if (k < 0 || to[k] !== undefined) return null; to[k] = n;
  }
  if (bad || ![lim[0], lim[1], owe[0], owe[1]].every((x) => x !== undefined) || seen !== (same ? 2 : 4) || !spent(rest.replace(/\bcard\s+(?:1|2|one|two)\b|\btwo(?=\s+(?:\w+\s+)?cards\b)/gi, ' ').replace(/\b(?:first|second|1st|2nd)\b/gi, ' ')) || /[$€£]/.test(rest)) return null;
  let from = place(go[0]![3]!), to = place(go[0]![4]!); if (same && /^one$/i.test(go[0]![3]!) && /^(?:an)?other$/i.test(go[0]![4]!)) { from = 0; to = 1; } if (from < 0 || to < 0 || from === to) return null;
  const sum = val(go[0]![2]!), after = lim.map((x) => x!); after[from]! -= sum; after[to]! += sum; if (!(sum > 0) || after[from]! <= 0 || lim.some((x) => x! <= 0)) return null;
  const pct = (b: number, l: number) => `${Number((b / l * 100).toFixed(2))}%`, m = (x: number) => cash(sign, x), all = owe[0]! + owe[1]!, top = lim[0]! + lim[1]!, line = (i: number, name: string) => `The card that ${name} goes from ${pct(owe[i]!, lim[i]!)} (${m(owe[i]!)} of ${m(lim[i]!)}) to ${pct(owe[i]!, after[i]!)} (${m(owe[i]!)} of ${m(after[i]!)})`;
  return { status: 'calculated', moved_limit: sum, giving_card_before: pct(owe[from]!, lim[from]!), giving_card_after: pct(owe[from]!, after[from]!), receiving_card_before: pct(owe[to]!, lim[to]!), receiving_card_after: pct(owe[to]!, after[to]!), combined: pct(all, top), source: OWN, as_of: stamp(),
    answer: `${line(from, 'gives up limit')}. ${line(to, 'gets it')}. The overall utilization stays at ${pct(all, top)}: ${m(all)} of ${m(top)}, because the ${m(sum)} of limit only moves and the debt stays the same.${owe[from]! > after[from]! ? ' The first card would then be over its limit, so the issuer can refuse it.' : ''} Scores can look at single cards too, so the higher share on one card can count against you even with the same total. We do not predict a change of the score: that depends on the whole file and on the model. This rests on the figures in your question.` };
}

/** One SPF record and several addresses: each is walked alone. "~ip4:192.0.2.151" is a valid term with its own result. */
export function spfMany(raw: string): Answer | null {
  if (!/\bSPF\b/i.test(raw)) return null; let text = raw; if (!/["'“‘`]v=spf1\b/i.test(text)) text = text.replace(/\bv=spf1(?:\s+[^\s"'“”‘’`]+)*?\s+[+\-~?]?all\b/gi, (r) => `"${r}"`);
  const Q = /["'“‘`]v=spf1\b[^"'”’`]*["'”’`]/gi, records = text.match(Q) ?? []; if (!records.length || records.length > 6) return null;
  const bare = text.replace(Q, ' '), IP = /(?<![\d.])(?:\d{1,3}\.){3}\d{1,3}(?![\d./]*\d)/g, ips = [...new Set(bare.match(IP) ?? [])]; if (ips.length < 2 || ips.length > 8 || /\d\/\d|\d\s*(?:-|–|to|through)\s*(?:\d{1,3}\.){3}/.test(bare) || ips.some((x) => x.split('.').some((n) => Number(n) > 255))) return null;
  const pieces = text.split(/(["'“‘`]v=spf1\b[^"'”’`]*["'”’`])/gi), rows = ips.map((ip) => ({ ip, a: spfWalk(`${pieces.map((p) => (/^["'“‘`]v=spf1/i.test(p) ? p : p.replace(IP, (x) => (x === ip ? x : ' ')))).join('')} SPF result`) })); if (rows.some((x) => !x.a)) return null;
  const all = rows.map(({ ip, a }) => ({ ip, result: String(a!.spf_result), lookups: Number(a!.dns_lookups), term: / matches (\S+?)(?=[.,]?(?:\s|$))/.exec(a!.answer)?.[1] ?? null })), same = new Set(all.map((x) => x.lookups)).size === 1, NAME: Record<string, string> = { pass: 'Pass', fail: 'Fail', softfail: 'SoftFail', neutral: 'Neutral', permerror: 'PermError' };
  return { status: 'from_your_facts', results: all.map((x) => ({ ip: x.ip, spf_result: x.result, matched: x.term, dns_lookups: x.lookups })), lookup_limit: 10, source: 'the records in the question, walked by code by the rules of RFC 7208', as_of: stamp(),
    answer: `${all.map((x) => `${x.ip}: ${NAME[x.result] ?? x.result}${x.term ? ` (it matches ${x.term})` : ' (no address matches, so the last rule decides)'}`).join('. ')}. The terms are read from left to right and the first match ends the check; the sign in front of that term gives the result: + or no sign is Pass, ~ is SoftFail, - is Fail, ? is Neutral. DNS lookups: ${same ? `each check uses ${all[0]!.lookups} of the 10 allowed` : all.map((x) => `${x.lookups} for ${x.ip}`).join(', ')}. ip4, ip6 and all need no lookup; include, a, mx, ptr, exists and redirect count. This rests on the record in your question; we did not read it from the DNS.` };
}

/** "€2.50 per kilogram. LN61 covers 84 kilograms. The ledger assigns €225 to LN61": one price for all bills, and the amount in front of the bill. */
export function ratedBills(s: string, lines: (s: string) => Answer | null = lineByLine): Answer | null {
  const C = `(?:([$€£])\\s?|(USD|EUR|GBP)\\s)(${NUM})${END}`, cut = s.search(/\bledger\b/i); let a: Answer | null = null;
  if (cut > 0 && !/\b(?:minimum|first|above|beyond|surcharge|call-?out|base charge|standing|plus|tier\w*|twice|double|another|other rate|maximum|waiv\w*|already|only|before|cancel\w*)\b/i.test(s) && !NEGATED.test(toldIn(s)) && !DENIED.test(toldIn(s)) && !BOUND.test(toldIn(s)) && !ELSE.test(toldIn(s)) && !PAST.test(toldIn(s)) && !/\b(?:per|an?|each|every)\s+(?:day|week|month|quarter|year)\b|\b(?:dai|week|month|year|annual)ly\b/i.test(s)) {
    let left = s.slice(0, cut), right = s.slice(cut); const rate = [...left.matchAll(new RegExp(String.raw`${C}\s*(?:per|an?|for (?:each|every|one|a)|\/)\s*([a-z]+)\b`, 'gi'))], ID = String.raw`([A-Z]{1,5}-?\d{1,6})`;
    if (rate.length === 1) {
      const stem = (x: string) => x.toLowerCase().replace(/s$/, ''), u = stem(rate[0]![4]!), price = `${rate[0]![1] ?? `${rate[0]![2]} `}${rate[0]![3]}`; let wrong = false, hits = 0; left = left.replace(rate[0]![0], ' ');
      left = left.replace(new RegExp(String.raw`\b${ID}\s+(?:(?:is|was)\s+)?(?:for|of|covers|covering|has|lists|includes|counts|records)\s+(${NUM})${END}\s+([a-z]+)\b`, 'g'), (_, id: string, n: string, w: string) => { hits++; wrong ||= stem(w) !== u; return `${id} for ${n.replace(/,/g, '')} ${w} units at ${price} each`; });
      if (!hits || wrong) return null;
    }
    // "€225 to LN61 and €275 to LN62", with the amount first in each pair.
    if (new RegExp(String.raw`^[^\d]*?(?:[$€£]\s?|\b(?:USD|EUR|GBP)\s)\d`).test(right.replace(new RegExp(ID), (x, _, at: number) => (new RegExp(String.raw`[$€£]\s?\d|\b(?:USD|EUR|GBP)\s\d`).test(right.slice(0, at)) ? x : 'ID0')))) right = right.replace(new RegExp(String.raw`${C}\s+(?:to|for|against|under|on)\s+(?:(?:invoice|bill)\s+)?${ID}\b`, 'g'), (_, g: string | undefined, w: string | undefined, n: string, id: string) => `${id} at ${g ?? `${w} `}${n}`);
    a = lines(`${left}${right}`);
  }
  a ??= lines(s); if (!a) return null;
  // "Does the total conceal any discrepancies?" A "no" about the lines would read as "no discrepancies".
  const ask = /\b(?:conceal\w*|hid(?:e|es|ing|den)|mask\w*|discrepanc\w*|differences?|errors?|mismatch\w*|mistakes?|disagree\w*)\b[^.?!]*\?/i.test(s) && !/\b(?:match|agree|reconcile[sd]?|correct|right|equal|free (?:of|from)|without|no)\b[^.?!]*\?/i.test(s); if (!ask) return a;
  const even = a.difference === 0;
  return { ...a, answer: a.answer.replace(/^Yes, each line matches/, 'No, there is no discrepancy: each line matches').replace(/^No, not all lines match/, even ? 'Yes, the equal totals hide discrepancies' : 'Yes, there are discrepancies') };
}

/** "6,600 kWh, including 5,000 kWh for IT. Cooling uses twice as much as all other support systems combined." */
export function splitOverhead(s: string): Answer | null {
  const TIMES: Record<string, number> = { half: 0.5, twice: 2, double: 2, thrice: 3, triple: 3 }, E = String.raw`(${NUM})${END}\s*(kWh|MWh|GWh|kW|MW)\b`, all = [...s.matchAll(new RegExp(E, 'g'))]; if (all.length !== 2 || all[0]![2] !== all[1]![2]) return null;
  const it = all.filter((m) => /^\s*(?:(?:per|a|each|every)\s+(?:day|week|month|year|hour)\s+)?(?:(?:is|was|goes|going|used|needed|drawn|consumed)\s+)?(?:for|by|to|of|in)?\s*(?:the\s+)?IT\b(?=\s*(?:equipment|loads?|hardware|systems?|servers?|devices|gear|use|alone|[.,;?!)]|and\s+(?:cooling|the cooling|its|has|is)\b|$))/.test(s.slice(m.index + m[0].length)) || /\bIT\b(?:\s+\w+){0,2}\s+(?:uses?|used|consum\w+|draws?|takes?|needs?|load (?:is|of)|energy (?:is|of))\s+$/.test(s.slice(0, m.index))), whole = all.find((m) => m !== it[0]); if (it.length !== 1 || !whole || !/\b(?:consum\w+|uses?|used|draws?|total|overall|whole|needs?|takes?|site|facility|centre|center)\b/i.test(s.slice(0, whole.index + whole[0].length + 30))) return null;
  const REST = String.raw`(?:all\s+(?:of\s+)?)?(?:the\s+)?(?:other|remaining|rest of the|non-cooling)\s+(?:(?:support|non-IT|overhead|auxiliary|facility|infrastructure|ancillary)\s+)?(?:systems?|loads?|overhead|energy|equipment|consumers?|services|categories|support)`;
  const k = [...s.matchAll(new RegExp(String.raw`\bcooling(?:\s+(?:system|plant|equipment|load))?s?\s+(?:uses?|used|consumes?|consumed|needs?|draws?|takes?|accounts? for|requires?|is)\s+(?:(?:exactly|about)\s+)?(?:(half|twice|double|thrice|triple)|(${NUM}|${WORD})\s+times)\s+(?:as\s+much(?:\s+(?:energy|power|electricity))?\s+as\s+|the\s+(?:energy|power|amount|consumption)\s+of\s+|of\s+)?${REST}\b`, 'gi'))]; if (k.length !== 1 || /\babout\b/i.test(k[0]![0])) return null;
  const rest = [whole[0], it[0]![0], k[0]![0]].reduce((t, x) => t.replace(x, ' '), s).replace(/\b(?:if|as|since|assuming)\s+(?:these|those|the)\s+(?:\w+\s+){0,2}(?:are|is|account for|make up|cover)\s+(?:everything|all|the whole|the total)\b/gi, ' '); if (!spent(rest) || NEGATED.test(rest) || /%|\b(?:below|under|above|target|limit|heat reuse|reused|solar|generat\w*|export\w*|battery|only|before|after|another|second|if|average|peak|per cent)\b/i.test(rest)) return null;
  // All readings have to cover one and the same time and one and the same site.
  const LEN = /\b(?:per|a|an|each|every|one|this)\s+(hour|day|night|week|month|quarter|year)\b|\b(hour|dai|night|week|month|quarter|year)ly\b|\b(annual)(?:ly)?\b|\/\s?(hour|h|day|d|week|month|year|yr)\b/gi, norm = (x: string) => ({ dai: 'day', annual: 'year', yr: 'year', h: 'hour', d: 'day' } as Record<string, string>)[x.toLowerCase()] ?? x.toLowerCase(), lens = [...s.matchAll(LEN)].map((m) => ({ at: m.index, n: norm((m[1] ?? m[2] ?? m[3] ?? m[4])!) }));
  const sentence = (at: number) => s.slice(0, at).split(/[.?!]\s/).length, timed = [whole, it[0]!].map((m) => lens.some((l) => sentence(l.at) === sentence(m.index))); if (new Set(lens.map((l) => l.n)).size > 1 || timed[0] !== timed[1] || lens.length && /W$/.test(whole[2]!) && !/Wh$/.test(whole[2]!)) return null;
  if (DENIED.test(s) || BOUND.test(rest) || PAST.test(s) || /\b(?:yesterday|today|January|February|March|April|May|June|July|August|September|October|November|December|summer|winter|hours?|days|weeks|months|years|cooling of|saved|savings)\b/.test(s) || ELSE.test(s.replace(k[0]![0], ' ').replace(/\?[^?]*$/, '').replace(/\b(?:remaining|other)\s+(?:overhead|support)\b/gi, ' ')) || new Set([...s.matchAll(/\b(?:building|site|hall|facility|campus|cent(?:er|re))\s+([A-Z]|\d+)\b/gi)].map((m) => m[1])).size > 1) return null;
  const n = k[0]![1] ? TIMES[k[0]![1].toLowerCase()]! : count(k[0]![2]!), T = val(whole[1]!), I = val(it[0]![1]!), O = T - I; if (!(n > 0) || !(I > 0) || !(O > 0)) return null;
  const u = whole[2]!, other = O / (n + 1), cool = O - other, pue = T / I, f = (x: number) => neat(Number(x.toFixed(2)), 2), per = /\b(?:per|a|each|every)\s+(day|week|month|year|hour)\b|\b(dai|week|month|year|annual)ly\b|\bannual\b/i.exec(s), span = !per || /W$/.test(u) ? '' : ` per ${per[1]?.toLowerCase() ?? ({ dai: 'day', week: 'week', month: 'month', year: 'year' } as Record<string, string>)[(per[2] ?? 'year').toLowerCase()] ?? 'year'}`;
  return { status: 'calculated', pue: Number(pue.toFixed(4)), total: T, it: I, overhead: O, cooling: Number(cool.toFixed(4)), other_overhead: Number(other.toFixed(4)), unit: u, source: 'the readings in the question', as_of: stamp(),
    answer: `Cooling takes ${f(cool)} ${u}${span}, the other overhead ${f(other)} ${u}${span}, and the PUE is ${neat(pue, 3)}. The overhead is ${neat(T)} - ${neat(I)} = ${neat(O)} ${u}. Cooling is ${neat(n)} times the rest, so the rest is ${neat(O)} / ${neat(n + 1)} = ${f(other)} ${u} and cooling is ${f(cool)} ${u}. PUE: ${neat(T)} / ${neat(I)} = ${neat(pue, 3)}. Check: ${neat(I)} + ${f(cool)} + ${f(other)} = ${neat(T)} ${u}. This takes your words that these parts are everything, and it rests on your readings.` };
}

/** "6,600 kWh per month" for the site and "5,000 kWh per year" for IT: a ratio of the two would be wrong, so none is given. */
export function mixedPeriods(s: string): Answer | null {
  const all = [...s.matchAll(new RegExp(String.raw`(${NUM})${END}\s*([kMG]Wh)\b`, 'g'))]; if (all.length !== 2 || !/\bIT\b/.test(s) || !/\b(?:PUE|cooling|overhead)\b/i.test(s)) return null;
  const norm: Record<string, string> = { hourly: 'hour', daily: 'day', weekly: 'week', monthly: 'month', quarterly: 'quarter', yearly: 'year', annually: 'year', annual: 'year' }, per = all.map((m, i) => { const w = /\b(?:per|a|an|each|every)\s+(hour|day|week|month|quarter|year)\b|\b(hourly|daily|weekly|monthly|quarterly|yearly|annually|annual)\b/i.exec(s.slice(m.index + m[0].length, all[i + 1]?.index ?? s.length).split(/[.?!](?:\s|$)/)[0]!); return w && !/\b(?:same period|same time|according to|readings?|reports?|meters?|metered)\b/i.test(s.slice(m.index + m[0].length, all[i + 1]?.index ?? s.length).split(/[.?!](?:\s|$)/)[0]!) ? w[1]?.toLowerCase() ?? norm[w[2]!.toLowerCase()]! : null; });
  if (!per[0] || !per[1] || per[0] === per[1]) return null;
  return { status: 'periods_differ', pue: null, source: 'the readings in the question', as_of: stamp(), answer: `No PUE is given: the two readings cover different periods. ${all[0]![1]} ${all[0]![2]} is for one ${per[0]}, and ${all[1]![1]} ${all[1]![2]} is for one ${per[1]}, so dividing one by the other would be wrong. Send the energy of the whole site and of the IT equipment for the same period, and we work out the PUE, the overhead and the cooling.` };
}
/** "Excluding the full outage, do we meet it?" A sum with every outage would answer another question. */
export function outageLeftOut(s: string): Answer | null {
  const m = /\b(?:excluding|exclude|leaving out|leave out|ignoring|ignore|disregarding|not counting|don['’]t count|without counting|apart from)\s+(?:the\s+|any\s+|our\s+)?(?:\w+\s+){0,2}?(?:outages?|downtime|degradations?|degraded|slowdowns?|impairments?|incidents?)\b/i.exec(s); if (!m || /\b(?:not|never|without|cannot)\s+$|n['’]t\s+$/i.test(s.slice(0, m.index)) || !/\d\s?%/.test(s) || !/\b(?:weighted|counted|counts?|rated|scored)\s+(?:only\s+)?(?:at|as|by)\b/i.test(s)) return null;
  return { status: 'not_decided', compliant: null, source: 'none', as_of: stamp(), answer: `Not decided: you leave a part of the outages out ("${clean(m[0], 80)}"), and we could not read for sure which minutes that takes away. So we give neither a yes nor a no. Ask again with only the minutes that count, each with its weight, and with the length of the period.` };
}

/** The ports of a policy whose sentences name a service beside each of them: "permits HTTPS on TCP 443 and Z39.50 on TCP 210". Rewritten as one plain list. */
export function plainPolicy(text: string): string {
  const MAY = /\b(?:allows?|permits?|approves?|authori[sz]es|(?:is|are)\s+(?:allowed|permitted|approved|authori[sz]ed|cleared)|(?:approved|authori[sz]ed|cleared)\s+for)\b/i, PORT = /\b(tcp|udp)\s+(?:port\s+)?(\d{1,5})(?![\d.]*\d)(?!\s*(?:-|–|to|through)\s*\d)|(?<![\d.])(\d{1,5})\/(tcp|udp)\b/gi, got: string[] = [];
  const keep = text.split(/(?<=[.?!;])(?=\s+[\p{Lu}"'“])|(?<=\n)/u).filter((p) => {
    // A question, a scan line, a source, a ban or a condition is not read here.
    if (!MAY.test(p) || /\?\s*$/.test(p) || /\b(?:open|closed|filtered|listen\w*|exposed?|not|never|no|deny|denies|denied|block\w*|forbid\w*|prohibit\w*|except\w*|excluding|but|from|if|unless|until|when|while|only|solely|exclusively|nothing|temporar\w*|formerly|previously|used to|both|either|neither|former|old|another|second|inbound to|ranges?)\b|n['’]t\b/i.test(p)) return true;
    const own = [...p.matchAll(PORT)].map((m) => `${(m[1] ?? m[4])!.toLowerCase()} ${m[2] ?? m[3]}`), named = (p.match(/\b(?:on|over|via)\s+(?:tcp|udp)\s+(?:port\s+)?\d/gi) ?? []).length; if (!named) return true;
    // Each other number has to belong to a name, as in Z39.50, HTTP/2, IPv6 or "TLS 1.3".
    if (/(?<![\w.])\d/.test(p.replace(PORT, ' ').replace(/\b(?:TLS|SSL|HTTP|version|v|SMB|SNMP|OAuth)\s?\/?\d(?:\.\d)?\b/gi, ' '))) return true;
    got.push(...own); return false;
  });
  return got.length ? `${keep.join(' ').trim()} The policy allows only ${[...new Set(got)].join(' and ')}.` : text;
}
/** Ports that the policy names beside a permission and that the list of allowed ports does not hold: we did not understand that part, so no breach may rest on it. */
export function unreadPorts(text: string, ports: number[]): number[] {
  const MAY = String.raw`(?:allow|permit|approv|authori[sz]|clear|sanction)\w*`, CUE = new RegExp(String.raw`(\b(?:not|never|no longer|nor|cannot|un)\s*(?:\w+\s+){0,2}?${MAY}|n['’]t\s+(?:\w+\s+)?${MAY}|\b(?:but|and)\s+(?:not|never)\b|\b(?:den(?:y|ies|ied)|block\w*|forbid\w*|prohibit\w*|except\w*|excluding|close|disallow\w*|reject\w*|other than)\b)|\b${MAY}`, 'gi');
  const rules = text.split(/(?<=[.?!;])\s+|\n/).filter((p) => !/\?\s*$/.test(p) && !/\b(?:open|closed|filtered|listen\w*|scan\w*|inventory|shows?|found|reads?|exposed)\b/i.test(p));
  return ports.filter((n) => rules.some((p) => {
    // "8000 to 8100" names each port between the two.
    const at = new RegExp(String.raw`\b(?:tcp|udp|ports?)\s+(?:port\s+)?${n}(?!\d)|(?<![\d.])${n}\/(?:tcp|udp)\b`, 'i').exec(p)?.index ?? [...p.matchAll(/(?<![\d.])(\d{1,5})(?:\/(?:tcp|udp))?\s*(?:-|–|to|through)\s*(\d{1,5})(?![\d.]*\d)/gi)].find((m) => Number(m[1]) <= n && n <= Number(m[2]))?.index; if (at === undefined) return false;
    // The word of permission or of refusal that stands nearest before the port decides, and without one the first behind it.
    const cues = [...p.matchAll(CUE)], cue = cues.filter((m) => m.index < at).at(-1) ?? cues[0]; return !!cue && !cue[1];
  }));
}

/** "The Moon orbits the Earth" and "The Earth orbits the Moon": the two ends of a relation have changed places. Words without a direction ("meets", "is", "and") are left alone. */
export function swapped(a: string, b: string): string {
  const w = (t: string) => t.match(/[\p{L}\p{N}]+(?:['’]\p{L}+)?/gu) ?? [], x = w(a), y = w(b), low = (l: string[]) => l.map((z) => z.toLowerCase()), X = low(x), Y = low(y), n = X.length; if (n !== Y.length || n < 3 || n > 24 || /[,;:]/.test(a + b)) return '';
  const BOTH = /^(?:and|or|nor|with|between|meets?|met|marr\w+|weds?|equals?|equal\w*|match\w*|resembl\w+|border\w*|touch\w*|neighbou?rs?|adjoin\w*|intersect\w*|cross\w*|overlap\w*|near\w*|beside|next|same|differ\w*|similar\w*|unlike|like|related|parallel|adjacent|join\w*|fac(?:e|es|ed|ing)|connect\w*|link\w*|collid\w*|fights?|fought|plays?|played|drew|ties?|tied|dat(?:es|ed|ing)|shar\w+|agree\w*|opposite|alongside|versus|vs|plus|times|accompan\w+|cooperat\w*|compet\w*|talk\w*|balanc\w*|complement\w*|contradict\w*|siblings?|twins?|cousins?|friends?|partners?|means?|becomes?|called|namely|not|never|no|if|when|while|because)$/, LINK = /^(?:is|are|was|were|be|been|the|an?|being)$/;
  const VERB = /^(?:\w+(?:s|ed)|is|are|was|were|has|have|had|can|must|will|would|should|may|might|could|does|did|do|than|ate|eat|beat|won|lost|gave|give|took|take|told|tell|taught|teach|saw|see|led|lead|paid|pay|sent|send|sold|sell|bought|buy|hit|cut|held|hold|caught|catch|drove|drive|wrote|write|chase|love|hate|follow|attack|defeat|owe|owns?|above|below|under|over|inside|outside|before|after|behind|in|on|to|into|onto|from|by)$/;
  const FRONT = /^(?:from|to|into|onto|in|on|at|by|with|for|of|under|over|above|below|behind|beside|near|through|across|along|towards?|down|up|out|off|away|here|there|then|now|today|yesterday|tomorrow|tonight|often|always|sometimes|once|so|who|what|which|where|how|why|\w+ly)\b/;
  const run = (l: string[], i: number, k: number) => l.slice(i, k).join(' ');
  for (let post = 0; post <= Math.min(n - 3, 8); post++) {
    if (post && X[n - post] !== Y[n - post]) break; const m = n - post;
    for (let p = Math.min(6, m - 2); p >= 1; p--) for (let q = Math.min(6, m - p - 1); q >= 1; q--) {
      const P = run(X, 0, p), V = X.slice(p, m - q), Q = run(X, m - q, m); if (P === Q || run(Y, 0, q) !== Q || run(Y, q, m - p) !== V.join(' ') || run(Y, m - p, m) !== P) continue;
      // "From Dover sails the ferry" only moves the place to the front.
      if ([P, Q].some((z) => FRONT.test(z))) return '';
      if (V.length > 6 || V.some((z) => BOTH.test(z)) || V.every((z) => LINK.test(z)) || !V.some((z) => VERB.test(z) && !/^(?:the|this|his|its|as)$/.test(z)) || !VERB.test(V[0]!) || LINK.test(V[0]!) && V.length < 3 && !/^(?:in|on|under|over|above|below|behind|inside|before|after|\w+er|\w+ed)$/.test(V[1] ?? '')) return '';
      const v = run(x, p, m - q);
      return ` But the relation is turned around, so they do not mean the same: the first says "${run(x, 0, p)}" ${v} "${run(x, m - q, m)}", and the second says "${run(y, 0, q)}" ${v} "${run(y, m - p, m)}". The two sides have changed places, and one text cannot stand in for the other. The score counts words and does not see their order.`;
    }
  }
  return '';
}
