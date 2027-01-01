import { inDigits } from './told.ts';
import { InputError, clean, type Answer } from './errors.ts';
import { round } from './get.ts';

/**
 * Many questions about an SLA bring their own numbers: "43 minutes down in a 30-day month, was 99.9% kept?".
 * No status page can answer that. It is arithmetic, and three things go wrong in it: the length of the period, planned
 * maintenance, and a result that is rounded up to the target.
 */
export type Numbers = { service: string; period: string; downtime: string; maintenance: string; failed_requests: string; total_requests: string; measured_uptime: string; target: string; /** The contract takes the maintenance out of the period itself. */ shorter?: boolean };
const MINUTE: Record<string, number> = { s: 1 / 60, m: 1, h: 60, d: 1440, w: 10_080 };
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

/** "12 min, 7 min and 1 h 5 min" is 84. A plain number is minutes. */
export function minutes(text: string, name: string): number | null {
  const t = clean(text, 300).toLowerCase().replace(/(\d),(?=\d{3}(?!\d))/g, '$1').trim();
  if (!t) return null;
  if (/^(none|zero|no)( downtime| outages?| maintenance)?$/.test(t)) return 0;
  const clock = /^(\d{1,3}):([0-5]\d)(?::([0-5]\d))?$/.exec(t);
  if (clock) return Number(clock[1]) * 60 + Number(clock[2]) + Number(clock[3] ?? 0) / 60;
  let sum = 0, any = false;
  const rest = t.replace(/(\d+(?:\.\d+)?|\.\d+)[\s-]*(seconds?|secs?|s|minutes?|mins?|m|hours?|hrs?|h|days?|d|weeks?|w)?(?![a-z.]|(?<=\d)\d)/g, (_, n: string, u?: string) => { sum += Number(n) * MINUTE[u?.[0] ?? 'm']!; any = true; return ' '; });
  if (!any || !/^(?:\s|[,;+&.]|\band\b|\bplus\b|\bof\b|\bdowntime\b|\boutages?\b|\btotal\b|\bmaintenance\b)*$/.test(rest)) throw new InputError(`Give "${name}" as minutes, or as times such as "12 min, 1 h 5 min".`);
  return sum;
}
/** The full length of the period, also when it is not over yet. */
export function lengthOf(text: string): { minutes: number; label: string; assumed: boolean } {
  if (/\blast month\b/i.test(text) && !/\b20\d\d\b/.test(text)) { const d = new Date(), last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 0)); text = `${['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'][last.getUTCMonth()]} ${last.getUTCFullYear()}`; }
  const t = inDigits(clean(text, 200)).toLowerCase(), of = (days: number, label: string, assumed = false) => ({ minutes: days * 1440, label, assumed });
  const dates = [...t.matchAll(/\b(20\d{2}-\d{2}-\d{2})\b/g)].map((m) => Date.parse(m[1]!));
  if (dates.length === 2 && dates.every(Number.isFinite) && dates[1]! >= dates[0]!) { const n = (dates[1]! - dates[0]!) / 86_400_000 + 1; return of(n, `${n} days`); }
  if (dates.length === 1 && !/\b(since|from|after|until)\b/.test(t)) return of(1, 'one day');
  if (/\b(an?|one|the|last|past|previous)[\s-]+hour\b/.test(t)) return of(1 / 24, 'one hour');
  const all = [...t.matchAll(/(?<![\d.,])(?<!\ballow(?:s|ed)?\s+(?:up to\s+)?)(\d{1,3}(?:,\d{3})+|\d+(?:\.\d+)?)[\s-]*(?:(?:(?:monitored|measured|observed|scheduled|eligible|billable|service|operating|agreed|total)(?=\s+(?:minutes?|hours?|days?)\b)|consecutive|continuous|calendar(?=\s+days?\b)|straight|full(?=\s+days?\b)|whole(?=\s+days?\b)|successive|running)\s+)?(minutes?|mins?|hours?|hrs?|h|days?|weeks?|months?|quarters?|years?)\b/g)];
  // A count with a comma can be of something else ("12,000 minutes of video"). A period in days or longer beside it is surer.
  const n = all[0] && /,/.test(all[0][1]!) && !/monitored|measured|observed|scheduled|eligible|billable|service|operating|agreed|total/.test(all[0][0]) ? all.find((x) => /^[dwqy]|^mo/.test(x[2]!)) ?? all[0] : all[0];
  if (n && Number(n[1]!.replace(/,/g, '')) > 0) { const u = n[2]!, size = Number(n[1]!.replace(/,/g, '')), days = /^mi/.test(u) ? 1 / 1440 : u[0] === 'h' ? 1 / 24 : u[0] === 'd' ? 1 : u[0] === 'w' ? 7 : u[0] === 'm' ? 30 : u[0] === 'q' ? 90 : 365; return of(size * days, `${size.toLocaleString('en-US')} ${u.replace(/s$/, '')}${size === 1 ? '' : 's'}`); }
  if (/\bweek\b/.test(t)) return of(7, 'one week');
  const year = Number(/\b(20\d{2})\b/.exec(t)?.[1]) || null, q = /\bq([1-4])\b/.exec(t), m = MONTHS.findIndex((x) => new RegExp(`\\b${x}(?:uary|ruary|ch|il|e|y|ust|t|tember|ober|ember)?\\b`).test(t));
  const span = (from: number, to: number) => (Date.UTC(year ?? 2026, to, 1) - Date.UTC(year ?? 2026, from, 1)) / 86_400_000;
  if (q) return of(span(Number(q[1]) * 3 - 3, Number(q[1]) * 3), `Q${q[1]}${year ? ` ${year}` : ''}`);
  if (m >= 0) return of(span(m, m + 1), `${MONTHS[m]![0]!.toUpperCase()}${MONTHS[m]!.slice(1)}${year ? ` ${year}` : ''}`, m === 1 && !year);
  if (/\bquarter/.test(t)) return of(90, 'a quarter of 90 days', true);
  if (/\b(year|annual)/.test(t) || year) return of(year ? span(0, 12) : 365, year ? String(year) : 'a year of 365 days');
  if (/\b(day|daily|today|yesterday)\b/.test(t)) return of(1, 'one day');
  return of(30, 'a month of 30 days', true);
}
const MANY: Record<string, number> = { hundred: 1e2, thousand: 1e3, k: 1e3, million: 1e6, m: 1e6, mn: 1e6, billion: 1e9, bn: 1e9 };
const amount = (text: string, name: string): number | null => {
  const t = text.replace(/(\d)[,_\s](?=\d{3}(?!\d))/g, '$1').trim();
  if (!t) return null;
  const m = /^(\d+(?:\.\d+)?)\s*(?:%|percent)?(?:\s*(hundred|thousand|million|billion|k|mn|m|bn)\b)?\s*(?:(?:failed|total|successful|http|api)\s+)*(?:requests?|checks?|calls?|probes?|deliver(?:y|ies)|shipments?|orders?|tickets?|transactions?|errors?|failures?|excursions?|breaches|events?|uptime|availability)?\.?$/i.exec(t);
  if (!m) throw new InputError(`"${name}" must be a number.`);
  return Number((Number(m[1]) * (m[2] ? MANY[m[2].toLowerCase()]! : 1)).toPrecision(15));
};
/** Never rounds a miss up to the target: 99.9496 is not 99.95. */
const show = (n: number, target: number | null) => { for (let d = 3; d <= 9; d++) { const r = round(n, d); if ((n === 100 || r < 100) && (target === null || Math.abs(n - target) < 1e-12 || (n < target) === (r < target) && r !== target)) return r; } return n; };
const time = (m: number) => `${round(m, 2).toLocaleString('en-US')} minutes${m >= 120 ? ` (${round(m / 60, 2)} hours)` : ''}`;

const kept100 = (x: number, target: number) => x >= target - 1e-9;
/** `null` when the question brings no numbers of its own. */
export function fromNumbers(q: Numbers, now = Date.now()): Answer | null {
  const down = minutes(q.downtime, 'downtime'), care = minutes(q.maintenance, 'maintenance') ?? 0, planned = q.shorter ? 0 : care, failed = amount(q.failed_requests, 'failed_requests'), total = failed === null ? null : amount(q.total_requests, 'total_requests'), told = amount(q.measured_uptime, 'measured_uptime'), none = /^(?:zero|no|0)\s+(?:[a-z]+\s+)?(?:excursions?|failures?|errors?|downtime|outages?|breaches|violations?|incidents?|misses|missed)\b/i.test(q.target.trim()), without = /^(?:none|n\/a|unknown|not (?:given|stated|specified)|no (?:sla|target|promise)\b.*)$/i.test(q.target.trim()), target = none ? 100 : without ? null : amount(q.target || (/(\d+(?:\.\d+)?)\s*%/.exec(q.period)?.[1] ?? ''), 'target');
  if (target !== null && !(target > 0 && target <= 100)) throw new InputError('"target" must be a percentage up to 100.');
  if (down === null && failed === null && told === null) return null;
  const service = clean(q.service, 80) || 'the service', all = lengthOf(q.period.replace(/\d+(?:\.\d+)?\s*%/g, ' ')), w = q.shorter && care > 0 && care < all.minutes ? { ...all, minutes: all.minutes - care, label: `${all.label} less ${time(care)} of maintenance` } : all;
  let exact: number, how: string, counts = down, other: number | null = null, third: number | null = null, allowed = '';
  if (failed !== null) {
    if (!total || failed > total) throw new InputError('Give "total_requests" too. It must be larger than "failed_requests".');
    exact = (100 * (total - failed)) / total; how = `${failed.toLocaleString('en-US')} of ${total.toLocaleString('en-US')} requests failed`;
    if (target !== null) allowed = `${target}% allows ${Math.floor(Number((total * (100 - target) / 100).toPrecision(12))).toLocaleString('en-US')} failed requests`;
  } else if (down !== null) {
    if (down > w.minutes) throw new InputError('The outage is longer than the period.');
    // Our input says that this maintenance is a part of the outage time. Longer than the outage it cannot be, so then it stood apart.
    const inside = planned > 0 && planned <= down; counts = inside ? down - planned : down;
    exact = 100 - (100 * counts) / w.minutes; if (inside && w.minutes > planned) third = 100 - (100 * counts) / (w.minutes - planned); how = `${time(counts)} of outage count in ${w.label}${/^[\d,.]+ minutes?$/.test(w.label) ? '' : ` (${round(w.minutes, 2).toLocaleString('en-US')} minutes)`}`;
    if (planned) other = inside ? 100 - (100 * down) / w.minutes : 100 - (100 * down) / Math.max(w.minutes - planned, down);
    if (inside) how = `${time(down)} of outage minus ${time(planned)} of planned maintenance leaves ${how}`;
    if (target !== null) { const may = Number(((w.minutes * (100 - target)) / 100).toPrecision(12)), left = Number((may - counts).toPrecision(12)); allowed = `${target}% allows ${time(may)}${left > 0 ? `, so ${time(left)}${left < 120 ? ` (${round(left * 60, 1).toLocaleString('en-US')} seconds)` : ''} of allowed outage are left in this period` : ''}`; }
  } else {
    if (told! > 100) throw new InputError('"measured_uptime" must be a percentage up to 100.');
    exact = told!; how = 'this is the uptime that you gave';
    if (target !== null) allowed = `${target}% allows ${time((w.minutes * (100 - target)) / 100)} in ${w.label}`;
  }
  // Counted in what may fail, so one failure among billions still breaks a target of 100%. The last digits of a decimal are noise.
  const bad = (x: number) => Number((100 - x).toPrecision(12)), lost = failed !== null ? Number(((100 * failed) / total!).toPrecision(12)) : null, spare = target === null ? 0 : Number((100 - target).toPrecision(12));
  const kept = (x: number) => (lost ?? bad(x)) <= spare * (1 + 1e-9), inside = planned > 0 && down !== null && planned <= down, turn = target !== null && other !== null && failed === null && kept(exact) !== kept(other), window = target !== null && third !== null && kept(exact) !== kept(third), split = (turn && !inside) || window, met = target === null || split ? null : kept(exact), pct = show(exact, target);
  const rounded = target !== null && met === false && [1, 2, 3].some((d) => round(exact, d) >= target), secs = { had: Math.round((counts ?? 0) * 60), may: target === null ? 0 : Number((w.minutes * 60 * (100 - target) / 100).toPrecision(12)) };
  return {
    service, period: w.label, status: target === null ? 'computed_without_target' : split ? 'depends' : met ? 'met' : 'missed', uptime_pct: pct, sla_target_pct: target, compliant: met, period_minutes: round(w.minutes, 2), downtime_minutes: counts === null ? null : round(counts, 2), basis: 'your numbers', sla_source: target === null ? null : 'the question',
    source: 'arithmetic on the numbers in the question', as_of: new Date(now).toISOString(),
    answer: [
      target === null ? `The uptime of ${service} is ${pct}%.` : split ? `It depends on the contract: ${service} is at ${pct}% of the whole period, and at ${show(window ? third! : other!, target)}% when the maintenance is also taken out of the period. The target is ${target}%.` : met ? `Yes, ${service} kept its target of ${target}%: the uptime is ${pct}%.` : `No, ${service} missed its target of ${target}%: the uptime is ${pct}%.`,
      `${how[0]!.toUpperCase()}${how.slice(1)}.`, allowed ? `${allowed}.` : '', rounded ? 'Be careful with a report that rounds this number: it then looks as if the target was kept.' : '',
      turn && inside && !window ? `This depends on the maintenance: if the contract counts it, or if your outage time did not include it, the uptime is ${show(other!, target)}% and the answer turns around.` : planned && !inside && failed === null ? `The maintenance of ${time(planned)} is not counted as an outage.` : '',
      target !== null && met === false && failed === null && counts !== null && counts - (w.minutes * (100 - target)) / 100 >= 0.005 ? `That is ${time(counts - (w.minutes * (100 - target)) / 100)} too much.` : '',
      // A miss by seconds is a miss. In whole seconds nothing can be rounded away.
      target !== null && met !== null && failed === null && counts !== null && (Math.abs(counts - secs.may / 60) < 1 || secs.had % 60 !== 0) && Math.abs(counts * 60 - secs.had) < 1e-6 ? `In seconds: ${secs.had.toLocaleString('en-US')} of outage against ${secs.may.toLocaleString('en-US', { maximumFractionDigits: 2 })} allowed, ${secs.had > secs.may ? `${round(secs.had - secs.may, 2).toLocaleString('en-US')} second${round(secs.had - secs.may, 2) === 1 ? '' : 's'} too much, and a rounded figure does not change that` : `${round(secs.may - secs.had, 2).toLocaleString('en-US')} second${round(secs.may - secs.had, 2) === 1 ? '' : 's'} to spare`}.` : '',
      told !== null && down !== null && failed === null && Number(exact.toFixed((String(told).split('.')[1] ?? '').length)) !== told && ((target !== null && kept100(told, target) !== met) || (Math.abs(told - exact) >= 0.005 && (other === null || Math.abs(told - other) >= 0.005))) ? `Your numbers do not fit together: you also gave an uptime of ${told}%, which would be ${time((w.minutes * (100 - told)) / 100)} of outage${target !== null && kept100(told, target) !== met ? ', and that would turn the answer around' : ''}. We used the outage time.` : '',
      failed !== null && down !== null ? `You also gave ${time(down)} of outage. We counted the requests, not the time.` : '', w.assumed && failed === null ? `We took ${w.label}, because the period was not clear.` : '',
      'We only did the arithmetic. We did not check the numbers.',
    ].filter(Boolean).join(' '),
  };
}

const T = String.raw`\d[\d,]*(?:\.\d+)?[\s-]*(?:seconds?|secs?|minutes?|mins?|hours?|hrs?|h|days?)(?:(?:\s*,)?\s*(?:and\s+)?\d+(?:\.\d+)?\s*(?:seconds?|secs?|minutes?|mins?|hours?|hrs?)\b)*`, PCT = String.raw`(\d{1,3}(?:\.\d+)?)\s*(?:%|percent)`, COUNT = String.raw`(\d[\d,]*(?:\.\d+)?(?:\s*(?:thousand|million|billion|k|m|bn)\b)?)`;
const NINES: Record<string, string> = { two: '99', 2: '99', three: '99.9', 3: '99.9', four: '99.99', 4: '99.99', five: '99.999', 5: '99.999', six: '99.9999', 6: '99.9999' };
const WORDS_: Record<string, number> = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, fifteen: 15, twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, ninety: 90 };
/** The target that a question names, and nothing when it names two. */
export const targetIn = (q: string): string => { const all = [...q.matchAll(/\b(?:SLA|SLO|target|guarantee[sd]?|promise[sd]?|commit\w*|objective)\b(?:(?!measured|actual|achiev|reached|came|observed|recorded)[^?!%\d]){0,30}(\d{2,3}(?:\.\d+)?)\s?%|\b(?:required|agreed|promised|allowed|contractual)\s+(\d{2,3}(?:\.\d+)?)\s?%(?!\s+of\b)|(\d{2,3}(?:\.\d+)?)\s?%\s*(?:(?:monthly|yearly|annual|uptime|availability|service[- ]level)\s+){0,3}(?:SLA|SLO|target|guarantee|commitment|objective|agreement|contract|promise|requirement|threshold)\b|\b(?:contract|agreement)\s+(?:says?|states?|requires?|demands?|calls for|asks for|names?|sets?)\s+(?:at least\s+|an?\s+)?(?<says>\d{2,3}(?:\.\d+)?)\s?%|\b(?:must|shall|ha[sv]e? to|needs? to|is to|should)\s+(?:[a-z]+\s+){1,3}?(?<must>\d{2,3}(?:\.\d+)?)\s?%|\b(two|three|four|five|six)[\s-]nines\b/gi)].map((m) => m[1] ?? m[2] ?? m[3] ?? m.groups?.must ?? m.groups?.says ?? NINES[m.at(-1)!.toLowerCase()]!).filter((x) => Number(x) > 50 && Number(x) <= 100), one = [...new Set(all)]; return one.length === 1 ? one[0]! : ''; };
/** The network has only two fields for this, a service and a period, so the numbers of a question stand inside one of them. */
const CUT = /(\d+(?:\.\d+)?) minutes?,?\s+(?:including|of which|which included?s?)\s+(\d+(?:\.\d+)?|one|two|three|four|five|six|seven|eight|nine|ten) minutes?\b[^.?!]{0,40}?maintenance/i;
export function numbersIn(service: string, period: string, now = Date.now()): Answer | null {
  const a = counted(service, period, now), m = CUT.exec(`${service}. ${period}`); if (!a || !m || typeof a.answer !== 'string') return a;
  const all = Number(m[1]), off = /\d/.test(m[2]!) ? Number(m[2]) : ['one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'].indexOf(m[2]!.toLowerCase()) + 1, left = Number((all - off).toFixed(6));
  return left > 0 && a.answer.includes(`${left} minutes of outage count`) ? { ...a, answer: `${a.answer} The ${all} minutes hold ${off} minutes of maintenance, and ${all} - ${off} = ${left}.` } : a;
}
function counted(service: string, period: string, now: number): Answer | null {
  // "We were down 18 minutes. Would we still pass with 25 minutes?" holds a real case and a supposed one.
  // "2,5 hours" has a decimal comma.
  [service, period] = [service, period].map((x) => x.replace(/(?<![\d.,])(\d{1,3}),(\d{1,2})(?=[\s-]*(?:minutes?|mins?|hours?|hrs?|h)\b)/gi, '$1.$2')) as [string, string];
  const all = service === period ? service : `${service}. ${period}`, SHORT = String.raw`\d+(?:\.\d+)?[\s-]*(?:seconds?|secs?|minutes?|mins?|hours?|hrs?)\b`, sup = new RegExp(String.raw`[,;]?\s*(?:and\s+|but\s+)?\b(?:would|could)\s+(?:we|it|they|the \w+)\s+[^.?!\d]{0,60}?(${SHORT})[^.?!\d]*[.?!]?`, 'i').exec(all);
  if (sup) {
    const rest = `${all.slice(0, sup.index)}. ${all.slice(sup.index + sup[0].length)}`, own = [...rest.matchAll(new RegExp(SHORT, 'gi'))], real = own.length === 1 ? numbersIn(rest, '', now) : null, more = /\b(?:another|additional|extra|further|more|on top)\b/i.test(sup[0]), long = (x: string) => parseFloat(x) * MINUTE[/[a-z]/i.exec(x)![0].toLowerCase()]!, then = own.length !== 1 ? '' : more ? `${Number((long(own[0]![0]) + long(sup[1]!)).toFixed(6))} minutes` : sup[1]!, other = real && typeof real.compliant === 'boolean' ? numbersIn(rest.replace(own[0]![0], then), '', now) : null;
    if (real && other && typeof other.compliant === 'boolean') return { ...real, supposed_compliant: other.compliant, answer: `${real.answer} And with ${then} of downtime${more ? ' in all' : ''}: ${other.answer}` };
  }
  let t = clean(service === period ? service : `${service}. ${period}`, 600).replace(/\b(two|three|four|five|six|[2-6])[\s-]nines\b/gi, (_, n: string) => `target ${NINES[n.toLowerCase()]}%`);
  // "0,05%" has a decimal comma. "Downtime was 0.05% of the month" is an uptime of 99.95%, and "we allow 10 basis points of downtime" is a target of 99.9%.
  t = t.replace(/(?<![\d.,])(\d{1,3}),(\d{1,4})(?=\s*(?:%|percent\b))/g, '$1.$2').replace(/(\d+(?:\.\d+)?)\s*(?:basis points|bps)\b/gi, (_, n: string) => `${Number((Number(n) / 100).toFixed(6))}%`);
  // "18 minutes, including 4 minutes of maintenance", and the contract takes it out of the outage and of the period.
  const left = (n: string) => Number((100 - Number(n)).toFixed(6)), maintained = (x: string) => (/\bexclud\w+\b[^.?!]{0,60}\b(?:eligible|measured|total|agreed|service)\s+(?:time|period|hours|minutes)\b|\bfrom both\b/i.test(x) ? x.replace(/(\d+(?:\.\d+)?) minutes?,?\s+(?:including|of which|which included?s?)\s+(\d+(?:\.\d+)?) minutes?\s+(?:of |was |were )?((?:\w+\s+){0,2}maintenance)/i, (all: string, a: string, b: string, c: string) => (Number(b) < Number(a) ? `${Number((Number(a) - Number(b)).toFixed(6))} minutes. Apart from that there were ${b} minutes of ${c}` : all)) : x);
  t = t.replace(/\b(?:allow(?:s|ed)?|permits?|accepts?|tolerates?)\s+(?:up to\s+|at most\s+)?(\d+(?:\.\d+)?)\s*%\s+(?:of\s+)?(?:down\s?time|outages?)\b/gi, (all: string, n: string) => (Number(n) < 50 ? `target ${left(n)}%` : all)).replace(/\b(?:down\s?time|outages?)\s+(?:was|is|were|came to|of)\s+(?:only\s+|about\s+)?(\d+(?:\.\d+)?)\s*%(?:\s+of\s+(?:the|this|that)\s+(?:month|year|week|quarter|period|time))?(?!\s*(?:of\b|lower|higher|less|more|below|above|better|worse|down|up\b|longer|shorter|fewer|greater|smaller))/gi, (all: string, n: string) => (Number(n) < 50 ? `measured uptime was ${left(n)}%` : all));
  // "down for one hour", "half an hour", "twenty-five minutes", "an hour and a half". A larger word, as in "a hundred and five minutes", is not read.
  const UNIT = 'one|two|three|four|five|six|seven|eight|nine', TENS = 'twenty|thirty|forty|fifty|sixty|ninety', n_ = (w: string) => w.toLowerCase().split(/[\s-]+/).reduce((n, x) => n + WORDS_[x]!, 0);
  t = t.replace(/\bhalf an hour\b/gi, '30 minutes').replace(new RegExp(String.raw`(?<!\b(?:hundred|thousand|half)[\s-]+(?:and\s+)?)(?:(?<!\band[\s-]+)|(?<=\b(?:hours?|minutes?|days?)\s+and\s+))\b((?:${TENS})[\s-](?:${UNIT})|${TENS}|${UNIT}|ten|eleven|twelve|fifteen|an?)(\s+and a half)?[\s-]+(hours?|minutes?|seconds?)\b(\s+and a half\b)?`, 'gi'), (all: string, n: string, a: string | undefined, u: string, b: string | undefined) => (/^an?$/i.test(n) && /s$/i.test(u) ? all : `${n_(n) + (a || b ? 0.5 : 0)} ${u}`)).replace(/(\d) (hours?|minutes?) and an? (hour|minute|second)\b/gi, '$1 $2 and 1 $3');
  t = maintained(t);
  // "The contract removes 120 minutes of planned maintenance. An unrelated failure lasted 89 minutes."
  t = t.replace(/(?<!(?:\b(?:not|never|cannot)|n['’]t)\s+(?:\w+\s+)?)\b(?:removes?|excludes?|subtracts?|deducts?|ignores?|allows?)\s+(\d+(?:\.\d+)?\s*(?:minutes?|hours?))\s+of\s+((?:planned|scheduled|agreed)\s+maintenance)\b/gi, '$2 of $1 excluded').replace(/\b(?:an?|one|the)\s+(?:(?:unrelated|unplanned|separate|single|other)\s+)?(?:failure|fault|crash)\s+(?:that\s+)?(?:lasted|took|ran for)\s+(?=\d)/gi, 'an outage of ');
  // "Four interruptions of 8, 11, 14 and 16 minutes": numbers that share one unit are one sum.
  t = t.replace(/(?<![\d.,]|\b(?:days?|dates?|weeks?|no\.?|number|incidents?|on|january|february|march|april|may|june|july|august|september|october|november|december)\s)(\d+(?:\.\d+)?(?:(?:\s*,\s+|\s+and\s+|\s*,\s+and\s+|\s*\+\s*)\d+(?:\.\d+)?)+)[\s-]*(seconds?|secs?|minutes?|mins?|hours?|hrs?)\b/gi, (whole: string, all: string, u: string) => /^[\d.]+\s*,\s*[\d.]+$/.test(all) ? whole : `${Number(all.split(/[^\d.]+/).reduce((n, x) => n + Number(x), 0).toFixed(6))} ${u}`);
  // "we recorded two incidents: 12 minutes on 4 December and 9 minutes on 19 December".
  t = t.replace(/\b(?:(?:two|three|four|five|six|\d{1,2})\s+)?(?:incidents?|outages?|interruptions?|failures?)\s*:\s*(?=\d)(?![^.;]*\b(?:each|apiece)\b)/gi, 'downtime of ');
  // "20 minutes on Monday and 15 minutes on Tuesday" is one sum.
  const D = String.raw`(?:\s+(?:on|in|at)\s+(?:the\s+)?(?:(?:mon|tues|wednes|thurs|fri|satur|sun)day|(?:first|second|third|fourth|last)\s+week|morning|afternoon|evening|night|week\s+\d|(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*(?:\s+\d{1,2})?|\d{1,2}\s+(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*))`, days = new RegExp(String.raw`(?<![\d.,])(\d+(?:\.\d+)?)\s*(minutes?|mins?|hours?|hrs?|seconds?)${D}(?:\s*,\s*(?:and\s+)?|\s+and\s+)(?:for\s+|then\s+|another\s+)?(\d+(?:\.\d+)?)\s*(minutes?|mins?|hours?|hrs?|seconds?)(?=${D})`, 'i');
  for (let i = 0; i < 12 && days.test(t); i++) t = t.replace(days, (_, a: string, u: string, b: string, v: string) => `${Number(((Number(a) * MINUTE[u[0]!.toLowerCase()]!) + Number(b) * MINUTE[v[0]!.toLowerCase()]!).toFixed(6))} minutes`);
  // "Two disruptions lasting 20 minutes each" is 40 minutes.
  t = t.replace(/(?<![\d.,])\b(two|three|four|five|six|seven|eight|nine|ten|\d{1,3}(?:,\d{3})+|\d{1,6})\s+((?:\w+\s+){0,2}?(?:outages?|interruptions?|disruptions?|blackouts?|incidents?|failures?))([^.;\d]{0,30}?)(\d+(?:\.\d+)?)[\s-]*(seconds?|secs?|minutes?|mins?|hours?|hrs?)\b(\s+(?:each|apiece|per (?:outage|incident|interruption|disruption))\b)?/gi, (all: string, n: string, what: string, mid: string, x: string, u: string, each?: string) => !each && !/\beach\b/i.test(mid) ? all : `${what}${mid}${Number((Number(x) * (Number(n.replace(/,/g, '')) || ['two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'].indexOf(n.toLowerCase()) + 2)).toFixed(6))} ${u}`);
  t = t.replace(/\bincidents?\s*:\s*(?=\d)(?![^.;]*\b(?:each|apiece)\b)/gi, 'downtime of ');
  const take = (...all: string[]) => { for (const r of all) { const m = new RegExp(r, 'i').exec(t), v = m?.slice(1).find(Boolean); if (m && v) { t = `${t.slice(0, m.index)} ; ${t.slice(m.index + m[0].length)}`; return v; } } return ''; };
  // "1,000 of 2,000,000 requests failed": the first number is the one that failed.
  t = t.replace(new RegExp(String.raw`${COUNT}\s+(?:out\s+of|of)\s+${COUNT}\s+(requests?|calls?|checks?|transactions?)\s+(?:have\s+|had\s+)?(?:failed|errored)`, 'i'), '$1 failed out of $2 $3');
  // A partial outage with its weight: "40 minutes degraded, weighted at 50%" counts as 20 minutes. Only the contract says if it weighs so.
  let part = 0, whole = 0; const parts: string[] = [];
  for (const r of [String.raw`(${T})\s+(?:of\s+)?(?:partial\w*|degrad\w+)(?:\s+(?:outage|downtime|service|performance|availability))?[^.;\d]{0,60}?\b(?:weigh\w+|count\w*|affect\w+|impact\w+|hit\w*)[^.;\d]{0,25}${PCT}(?:\s+(?:of\s+(?:the\s+)?(?:users|requests|customers|traffic|capacity)|weight))?`, String.raw`\b(?:partial\w*|degrad\w+)[^.;\d]{0,40}(${T})[^.;\d]{0,60}?\b(?:weigh\w+|count\w*|affect\w+|impact\w+|hit\w*)[^.;\d]{0,25}${PCT}(?:\s+(?:of\s+(?:the\s+)?(?:users|requests|customers|traffic|capacity)|weight))?`, String.raw`(${T})[^.;\d]{0,30}\b(?:affect\w+|impact\w+|hit\w*)[^.;\d]{0,20}${PCT}\s+of\s+(?:the\s+)?(?:users|requests|customers|traffic|capacity)`]) for (let m = new RegExp(r, 'i').exec(t); m; m = new RegExp(r, 'i').exec(t)) { const all = minutes(m[1]!.replace(/-/g, ' '), 'downtime')!, w = Number(m[2]); if (!(w > 0 && w <= 100)) break; part += all * w / 100; whole += all; parts.push(`${time(all)} at ${w}% count as ${time(all * w / 100)}`); t = `${t.slice(0, m.index)} ; ${t.slice(m.index + m[0].length)}`; }
  // A time that was needed for an answer or a repair, against its own limit.
  const limit = String.raw`(\d[\d,]*(?:\.\d+)?[\s-]*(?:seconds?|secs?|minutes?|mins?|hours?|hrs?|h|days?))[\s-]*(?:(?:first|initial|response|resolution|time|P\d|sev\w*)[\s-]*)*(?:SLA|SLO|target|limit|threshold|commitment)\b`, did = String.raw`(?:respon\w+|resol\w+|restor\w+|repli\w+|answer\w*|acknowledg\w+|fixed|closed)(?:\s+(?:time|was|were|is|in|within|after|took|of|at|a|an|the|ticket|incident|P\d))*[\s:=]+(${T})`;
  const most = new RegExp(limit, 'i').exec(t), rest = most ? `${t.slice(0, most.index)} ; ${t.slice(most.index + most[0].length)}` : t, real = most ? new RegExp(did, 'i').exec(rest) : null;
  if (most && real && !/%/.test(t)) {
    const a = minutes(real[1]!.replace(/-/g, ' '), 'time')!, b = minutes(most[1]!.replace(/-/g, ' '), 'limit')!, met = a <= b;
    return { service: 'the case in the question', period: 'one case', status: met ? 'met' : 'missed', uptime_pct: null, sla_target_pct: null, compliant: met, basis: 'your numbers', sla_source: 'the question', source: 'arithmetic on the numbers in the question', as_of: new Date(now).toISOString(), answer: `${met ? 'Yes, the limit was kept' : 'No, the limit was missed'}: it took ${time(a)}, and the limit is ${time(b)}. ${met ? `That leaves ${time(b - a)}.` : `That is ${time(a - b)} too long.`} We only compared the two numbers. If the contract counts only business hours, or stops the clock while it waits for the customer, the result can change.` };
  }
  const target = take(String.raw`${PCT}\s*(?:(?:monthly|annual|yearly|quarterly|uptime|availability|service|service-level|level)\s+)*(?:SLA|SLO|target|commitment|guarantee|promise|threshold|objective|goal|agreement|contract|requirement)\b`, String.raw`\b(?:contract|agreement|terms)\s+(?:says?|states?|requires?|demands?|calls for|asks for|names?|sets?|is)\b[^\d%.;]{0,20}${PCT}`, String.raw`\b(?:SLA|SLO|target|commitment|guarantee\w*|promise\w*|threshold|objective|goal|minimum|at least|no less than|not less than|requires?|required|must|shall|floor|meet|met|hold|held|keep|kept|against|versus|vs\.?|breach\w*|miss\w*|violat\w*|below|under)\b[^\d%.;]{0,30}${PCT}`);
  // "removes 120 minutes of planned maintenance from eligible time": the period itself gets shorter.
  const shorter = /\bmaintenance\b[^.;]{0,25}\bexcluded\s+from\s+(?:the\s+)?(?:\w+\s+)?(?:eligible|total|agreed|billable|measured|service|scheduled|counted)\s+(?:service\s+)?(?:time|hours|minutes|period)\b/i.test(t) && !/\b(?:outage|downtime)\b[^.;]{0,30}\b(?:includ\w*|of which)\b/i.test(t);
  // "does not exclude planned maintenance": then it can count as an outage, and the text has to say if the service was down in it.
  if (/(?:\b(?:not|never|cannot)|n['’]t)\s+(?:\w+\s+)?(?:exclude|remove|subtract|deduct)\b[^.;]{0,50}\bmaintenance\b|\bmaintenance\b[^.;]{0,30}(?:\b(?:not|never|cannot)|n['’]t)\s+(?:be\s+)?(?:\w+\s+)?(?:excluded|removed|subtracted|deducted)\b/i.test(t)) return null;
  // Outage time that is called unplanned has no maintenance in it.
  const apart = /\bunplanned\b|\b(?:excluding|without|not counting|on top of|plus)\b[^.;]{0,40}\b(?:planned|maintenance)|\bmaintenance\b[^.;]{0,60}\b(?:excluded|not counted|does not count|exempt)/i.test(t) && !/\b(?:including|includes?|included|of which|inclusive of)\b/i.test(t);
  const planned = take(String.raw`(${T})\s+(?:(?:of|was|were|is|are)\s+)?(?:planned|scheduled)\s+(?:maintenance|downtime|work)`, String.raw`(?:planned|scheduled)\s+maintenance\s*(?:of|was|:|=)?\s*(${T})`);
  const bar = String.raw`(?<!\b(?:allows?|allowed|permits?|permitted|maximum|max|limit of|up to|budget of|at most|only)\s{1,3})(?<![\d.,])`;
  const down = take(String.raw`${bar}(${T})\s+(?:of\s+)?(?:(?:total|unplanned|cumulative|actual|recorded|measured|full|complete|major|hard)\s+)*(?:down\s?time|outages?|down\b|unavailab\w+|interruptions?|disruptions?|blackouts?)`, String.raw`\b(?:down\s?time|outages?|down|unavailab\w+|interruptions?|disruptions?|blackouts?)\s*(?:(?:of|was|were|for|is|exactly|about|around|roughly|approximately|only|just|totall?ed|totall?ing|lasted|lasting|reached|added up to|adds? up to|adding up to|amounted to|came to|summed to|stood at|that|which|each|in total|:|=)\s*)*(${T})`);
  const failed = take(String.raw`${COUNT}\s+(?:(?:requests?|calls?|checks?)\s+)?(?:failed|failures|errors|errored|5xx)\b`), total = failed ? take(String.raw`;\s*(?:(?:requests?|calls?|checks?)\s+)?(?:out\s+of|of|from|in|/)\s*(?:a\s+total\s+of\s+)?${COUNT}(?!\s*-?\s*(?:days?|hours?|months?|minutes?|weeks?))`, String.raw`${COUNT}\s*(?:total\s+)?(?:requests?|calls?|checks?|transactions?)\b`) : '';
  const told = take(String.raw`(?:uptime|availability)\s*(?:(?:of|was|is|at|:|=|measured|came|in|reached|actual)\s*)*${PCT}`, String.raw`${PCT}\s*(?:(?:actual|measured|observed|recorded|monthly)\s+)*(?:uptime|availability|available)\b`, String.raw`(?:measured|observed|recorded|actual|achieved|delivered|ran at|was at|came in at)\D{0,12}${PCT}`);
  if (!down && !told && !(failed && total) && !part) return null;
  // Two weights for two incidents: one of them alone would be wrong for the other.
  if ((t.match(/(?<![\d.])\d{1,2}(?:\.\d+)?\s?%(?=\s*(?:,|and\b|respectively\b))/g) ?? []).length > 1 && /\b(?:weighted|counted|rated|scored)\b/i.test(t) && /\brespectively\b/i.test(t)) return null;
  // Some of the time counts only in part, and this does not see which: a plain sum would be wrong.
  if (!part && /\b(?:weighted|counted|rated|scored)\s+(?:only\s+)?(?:at|as|by)\s+(?:a\s+)?\d{1,2}(?:\.\d+)?\s?%/i.test(t)) return null;
  // "Eight minutes completely offline" beside a weighted part: without it the sum would be too good.
  if (part && !down && /\b(?:completely|fully|entirely|totally|complete|full|total|hard)\s+(?:offline|down|unavailable|inaccessible|outages?|failures?|shutdowns?|downtime)\b|\b(?:shutdown|disconnection|power cut|crash)\b/i.test(t)) return null;
  try { const full = part ? (down ? minutes(down.replace(/-/g, ' '), 'downtime')! : 0) : 0, a = fromNumbers({ service: 'the service', period: t.replace(/\d+(?:\.\d+)?\s*%/g, ' '), downtime: part ? String(Number((full + part).toFixed(6))) : down.replace(/-/g, ' '), maintenance: apart && !shorter ? '' : planned.replace(/-/g, ' '), shorter, failed_requests: failed && total ? failed : '', total_requests: total, measured_uptime: part ? '' : told, target }, now), b = a && part ? fromNumbers({ service: 'the service', period: t.replace(/\d+(?:\.\d+)?\s*%/g, ' '), downtime: String(Number((full + whole).toFixed(6))), maintenance: apart ? '' : planned.replace(/-/g, ' '), failed_requests: '', total_requests: '', measured_uptime: '', target }, now) : null; return a && part ? { ...a, answer: String(a.answer).replace('We only did the arithmetic.', `The outage time is weighted: ${parts.join(', ')}${full ? `, and ${time(full)} of full outage count whole` : ''}. ${b ? `If the contract counts each such minute whole, it is ${time(full + whole)} of outage and an uptime of ${b.uptime_pct}%${b.compliant === null || b.compliant === undefined ? '' : `, so the target was ${b.compliant ? 'kept too' : 'missed'}`}.` : 'That holds only if the contract weighs a partial outage so.'} The contract says which way counts. We only did the arithmetic.`) } : a; } catch (e) { if (e instanceof InputError) return null; throw e; }
}
