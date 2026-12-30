import { InputError, clean, type Answer } from './errors.ts';
import { round } from './get.ts';

/**
 * Many questions about an SLA bring their own numbers: "43 minutes down in a 30-day month, was 99.9% kept?".
 * No status page can answer that. It is arithmetic, and three things go wrong in it: the length of the period, planned
 * maintenance, and a result that is rounded up to the target.
 */
export type Numbers = { service: string; period: string; downtime: string; maintenance: string; failed_requests: string; total_requests: string; measured_uptime: string; target: string };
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
  const t = clean(text, 200).toLowerCase(), of = (days: number, label: string, assumed = false) => ({ minutes: days * 1440, label, assumed });
  const dates = [...t.matchAll(/\b(20\d{2}-\d{2}-\d{2})\b/g)].map((m) => Date.parse(m[1]!));
  if (dates.length === 2 && dates.every(Number.isFinite) && dates[1]! >= dates[0]!) { const n = (dates[1]! - dates[0]!) / 86_400_000 + 1; return of(n, `${n} days`); }
  if (dates.length === 1 && !/\b(since|from|after|until)\b/.test(t)) return of(1, 'one day');
  if (/\b(an?|one|the|last|past|previous)[\s-]+hour\b/.test(t)) return of(1 / 24, 'one hour');
  const n = /\b(\d+(?:\.\d+)?)[\s-]*(minutes?|mins?|hours?|hrs?|h|days?|weeks?|months?|quarters?|years?)\b/.exec(t);
  if (n && Number(n[1]) > 0) { const u = n[2]!, days = /^mi/.test(u) ? 1 / 1440 : u[0] === 'h' ? 1 / 24 : u[0] === 'd' ? 1 : u[0] === 'w' ? 7 : u[0] === 'm' ? 30 : u[0] === 'q' ? 90 : 365; return of(Number(n[1]) * days, `${n[1]} ${u.replace(/s$/, '')}${Number(n[1]) === 1 ? '' : 's'}`); }
  if (/\bweek\b/.test(t)) return of(7, 'one week');
  const year = Number(/\b(20\d{2})\b/.exec(t)?.[1]) || null, q = /\bq([1-4])\b/.exec(t), m = MONTHS.findIndex((x) => new RegExp(`\\b${x}[a-z]*\\b`).test(t));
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
  const down = minutes(q.downtime, 'downtime'), planned = minutes(q.maintenance, 'maintenance') ?? 0, failed = amount(q.failed_requests, 'failed_requests'), total = failed === null ? null : amount(q.total_requests, 'total_requests'), told = amount(q.measured_uptime, 'measured_uptime'), none = /^(?:zero|no|0)\s+(?:[a-z]+\s+)?(?:excursions?|failures?|errors?|downtime|outages?|breaches|violations?|incidents?|misses|missed)\b/i.test(q.target.trim()), without = /^(?:none|n\/a|unknown|not (?:given|stated|specified)|no (?:sla|target|promise)\b.*)$/i.test(q.target.trim()), target = none ? 100 : without ? null : amount(q.target || (/(\d+(?:\.\d+)?)\s*%/.exec(q.period)?.[1] ?? ''), 'target');
  if (target !== null && !(target > 0 && target <= 100)) throw new InputError('"target" must be a percentage up to 100.');
  if (down === null && failed === null && told === null) return null;
  const service = clean(q.service, 80) || 'the service', w = lengthOf(q.period.replace(/\d+(?:\.\d+)?\s*%/g, ' '));
  let exact: number, how: string, counts = down, other: number | null = null, third: number | null = null, allowed = '';
  if (failed !== null) {
    if (!total || failed > total) throw new InputError('Give "total_requests" too. It must be larger than "failed_requests".');
    exact = (100 * (total - failed)) / total; how = `${failed.toLocaleString('en-US')} of ${total.toLocaleString('en-US')} requests failed`;
    if (target !== null) allowed = `${target}% allows ${Math.floor(Number((total * (100 - target) / 100).toPrecision(12))).toLocaleString('en-US')} failed requests`;
  } else if (down !== null) {
    if (down > w.minutes) throw new InputError('The outage is longer than the period.');
    // Our input says that this maintenance is a part of the outage time. Longer than the outage it cannot be, so then it stood apart.
    const inside = planned > 0 && planned <= down; counts = inside ? down - planned : down;
    exact = 100 - (100 * counts) / w.minutes; if (inside && w.minutes > planned) third = 100 - (100 * counts) / (w.minutes - planned); how = `${time(counts)} of outage count in ${w.label} (${round(w.minutes, 2).toLocaleString('en-US')} minutes)`;
    if (planned) other = inside ? 100 - (100 * down) / w.minutes : 100 - (100 * down) / Math.max(w.minutes - planned, down);
    if (inside) how = `${time(down)} of outage minus ${time(planned)} of planned maintenance leaves ${how}`;
    if (target !== null) allowed = `${target}% allows ${time((w.minutes * (100 - target)) / 100)}`;
  } else {
    if (told! > 100) throw new InputError('"measured_uptime" must be a percentage up to 100.');
    exact = told!; how = 'this is the uptime that you gave';
    if (target !== null) allowed = `${target}% allows ${time((w.minutes * (100 - target)) / 100)} in ${w.label}`;
  }
  // Counted in what may fail, so one failure among billions still breaks a target of 100%. The last digits of a decimal are noise.
  const bad = (x: number) => Number((100 - x).toPrecision(12)), lost = failed !== null ? Number(((100 * failed) / total!).toPrecision(12)) : null, spare = target === null ? 0 : Number((100 - target).toPrecision(12));
  const kept = (x: number) => (lost ?? bad(x)) <= spare * (1 + 1e-9), inside = planned > 0 && down !== null && planned <= down, turn = target !== null && other !== null && failed === null && kept(exact) !== kept(other), window = target !== null && third !== null && kept(exact) !== kept(third), split = (turn && !inside) || window, met = target === null || split ? null : kept(exact), pct = show(exact, target);
  const rounded = target !== null && met === false && [1, 2, 3].some((d) => round(exact, d) >= target);
  return {
    service, period: w.label, status: target === null ? 'computed_without_target' : split ? 'depends' : met ? 'met' : 'missed', uptime_pct: pct, sla_target_pct: target, compliant: met, period_minutes: round(w.minutes, 2), downtime_minutes: counts === null ? null : round(counts, 2), basis: 'your numbers', sla_source: target === null ? null : 'the question',
    source: 'arithmetic on the numbers in the question', as_of: new Date(now).toISOString(),
    answer: [
      target === null ? `The uptime of ${service} is ${pct}%.` : split ? `It depends on the contract: ${service} is at ${pct}% of the whole period, and at ${show(window ? third! : other!, target)}% when the maintenance is also taken out of the period. The target is ${target}%.` : met ? `Yes, ${service} kept its target of ${target}%: the uptime is ${pct}%.` : `No, ${service} missed its target of ${target}%: the uptime is ${pct}%.`,
      `${how[0]!.toUpperCase()}${how.slice(1)}.`, allowed ? `${allowed}.` : '', rounded ? 'Be careful with a report that rounds this number: it then looks as if the target was kept.' : '',
      turn && inside && !window ? `This depends on the maintenance: if the contract counts it, or if your outage time did not include it, the uptime is ${show(other!, target)}% and the answer turns around.` : planned && !inside && failed === null ? `The maintenance of ${time(planned)} is not counted as an outage.` : '',
      target !== null && met === false && failed === null && counts !== null ? `That is ${time(counts - (w.minutes * (100 - target)) / 100)} too much.` : '',
      told !== null && down !== null && failed === null && ((target !== null && kept100(told, target) !== met) || (Math.abs(told - exact) >= 0.005 && (other === null || Math.abs(told - other) >= 0.005))) ? `Your numbers do not fit together: you also gave an uptime of ${told}%, which would be ${time((w.minutes * (100 - told)) / 100)} of outage${target !== null && kept100(told, target) !== met ? ', and that would turn the answer around' : ''}. We used the outage time.` : '',
      failed !== null && down !== null ? `You also gave ${time(down)} of outage. We counted the requests, not the time.` : '', w.assumed && failed === null ? `We took ${w.label}, because the period was not clear.` : '',
      'We only did the arithmetic. We did not check the numbers.',
    ].filter(Boolean).join(' '),
  };
}

const T = String.raw`\d[\d,]*(?:\.\d+)?[\s-]*(?:seconds?|secs?|minutes?|mins?|hours?|hrs?|h|days?)(?:(?:\s*,)?\s*(?:and\s+)?\d+(?:\.\d+)?\s*(?:seconds?|secs?|minutes?|mins?|hours?|hrs?)\b)*`, PCT = String.raw`(\d{1,3}(?:\.\d+)?)\s*(?:%|percent)`, COUNT = String.raw`(\d[\d,]*(?:\.\d+)?(?:\s*(?:thousand|million|billion|k|m|bn)\b)?)`;
const NINES: Record<string, string> = { two: '99', 2: '99', three: '99.9', 3: '99.9', four: '99.99', 4: '99.99', five: '99.999', 5: '99.999', six: '99.9999', 6: '99.9999' };
/** The network has only two fields for this, a service and a period, so the numbers of a question stand inside one of them. */
export function numbersIn(service: string, period: string, now = Date.now()): Answer | null {
  let t = clean(service === period ? service : `${service}. ${period}`, 600).replace(/\b(two|three|four|five|six|[2-6])[\s-]nines\b/gi, (_, n: string) => `target ${NINES[n.toLowerCase()]}%`);
  const take = (...all: string[]) => { for (const r of all) { const m = new RegExp(r, 'i').exec(t), v = m?.slice(1).find(Boolean); if (m && v) { t = `${t.slice(0, m.index)} ; ${t.slice(m.index + m[0].length)}`; return v; } } return ''; };
  // A time that was needed for an answer or a repair, against its own limit.
  const limit = String.raw`(\d[\d,]*(?:\.\d+)?[\s-]*(?:seconds?|secs?|minutes?|mins?|hours?|hrs?|h|days?))[\s-]*(?:(?:first|initial|response|resolution|time|P\d|sev\w*)[\s-]*)*(?:SLA|SLO|target|limit|threshold|commitment)\b`, did = String.raw`(?:respon\w+|resol\w+|restor\w+|repli\w+|answer\w*|acknowledg\w+|fixed|closed)(?:\s+(?:time|was|were|is|in|within|after|took|of|at|a|an|the|ticket|incident|P\d))*[\s:=]+(${T})`;
  const most = new RegExp(limit, 'i').exec(t), rest = most ? `${t.slice(0, most.index)} ; ${t.slice(most.index + most[0].length)}` : t, real = most ? new RegExp(did, 'i').exec(rest) : null;
  if (most && real && !/%/.test(t)) {
    const a = minutes(real[1]!.replace(/-/g, ' '), 'time')!, b = minutes(most[1]!.replace(/-/g, ' '), 'limit')!, met = a <= b;
    return { service: 'the case in the question', period: 'one case', status: met ? 'met' : 'missed', uptime_pct: null, sla_target_pct: null, compliant: met, basis: 'your numbers', sla_source: 'the question', source: 'arithmetic on the numbers in the question', as_of: new Date(now).toISOString(), answer: `${met ? 'Yes, the limit was kept' : 'No, the limit was missed'}: it took ${time(a)}, and the limit is ${time(b)}. ${met ? `That leaves ${time(b - a)}.` : `That is ${time(a - b)} too long.`} We only compared the two numbers. If the contract counts only business hours, or stops the clock while it waits for the customer, the result can change.` };
  }
  const target = take(String.raw`${PCT}\s*(?:(?:monthly|annual|yearly|quarterly|uptime|availability|service|level)\s+)*(?:SLA|SLO|target|commitment|guarantee|promise|threshold|objective|goal)\b`, String.raw`\b(?:SLA|SLO|target|commitment|guarantee\w*|promise\w*|threshold|objective|goal|meet|met|hold|held|keep|kept|against|versus|vs\.?|breach\w*|miss\w*|violat\w*|below|under)\b[^\d%.;]{0,30}${PCT}`);
  // Outage time that is called unplanned has no maintenance in it.
  const apart = /\bunplanned\b|\b(?:excluding|without|not counting|on top of|plus)\b[^.;]{0,40}\b(?:planned|maintenance)/i.test(t);
  const planned = take(String.raw`(${T})\s+(?:(?:of|was|were|is|are)\s+)?(?:planned|scheduled)\s+(?:maintenance|downtime|work)`, String.raw`(?:planned|scheduled)\s+maintenance\s*(?:of|was|:|=)?\s*(${T})`);
  const bar = String.raw`(?<!\b(?:allows?|allowed|permits?|permitted|maximum|max|limit of|up to|budget of|at most|only)\s{1,3})(?<![\d.,])`;
  const down = take(String.raw`${bar}(${T})\s+(?:of\s+)?(?:(?:total|unplanned|cumulative|actual|recorded|measured)\s+)*(?:down\s?time|outages?|down\b|unavailab\w+)`, String.raw`\b(?:down\s?time|outages?|down|unavailab\w+)\s*(?:(?:of|was|were|for|is|totall?ed|totall?ing|lasted|lasting|reached|:|=)\s*)*(${T})`);
  const failed = take(String.raw`${COUNT}\s+(?:(?:requests?|calls?|checks?)\s+)?(?:failed|failures|errors|errored|5xx)\b`), total = failed ? take(String.raw`;\s*(?:(?:requests?|calls?|checks?)\s+)?(?:out\s+of|of|from|in|/)\s*(?:a\s+total\s+of\s+)?${COUNT}(?!\s*-?\s*(?:days?|hours?|months?|minutes?|weeks?))`, String.raw`${COUNT}\s*(?:total\s+)?(?:requests?|calls?|checks?|transactions?)\b`) : '';
  const told = take(String.raw`(?:uptime|availability)\s*(?:(?:of|was|is|at|:|=|measured|came|in|reached|actual)\s*)*${PCT}`, String.raw`${PCT}\s*(?:(?:actual|measured|observed|recorded|monthly)\s+)*(?:uptime|availability|available)\b`, String.raw`(?:measured|observed|recorded|actual|achieved|delivered|ran at|was at|came in at)\D{0,12}${PCT}`);
  if (!down && !told && !(failed && total)) return null;
  try { return fromNumbers({ service: 'the service', period: t.replace(/\d+(?:\.\d+)?\s*%/g, ' '), downtime: down.replace(/-/g, ' '), maintenance: apart ? '' : planned.replace(/-/g, ' '), failed_requests: failed && total ? failed : '', total_requests: total, measured_uptime: told, target }, now); } catch (e) { if (e instanceof InputError) return null; throw e; }
}
