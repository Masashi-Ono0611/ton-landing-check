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
const amount = (text: string, name: string): number | null => { const t = text.replace(/[,_\s%]/g, ''); if (!t) return null; if (!/^\d+(\.\d+)?$/.test(t)) throw new InputError(`"${name}" must be a number.`); return Number(t); };
/** Never rounds a miss up to the target: 99.9496 is not 99.95. */
const show = (n: number, target: number | null) => { for (let d = 3; d <= 9; d++) { const r = round(n, d); if ((n === 100 || r < 100) && (target === null || Math.abs(n - target) < 1e-12 || (n < target) === (r < target) && r !== target)) return r; } return n; };
const time = (m: number) => (m >= 120 ? `${round(m / 60, 2)} hours` : `${round(m, 2)} minutes`);

/** `null` when the question brings no numbers of its own. */
export function fromNumbers(q: Numbers, now = Date.now()): Answer | null {
  const down = minutes(q.downtime, 'downtime'), planned = minutes(q.maintenance, 'maintenance') ?? 0, failed = amount(q.failed_requests, 'failed_requests'), total = amount(q.total_requests, 'total_requests'), told = amount(q.measured_uptime, 'measured_uptime'), target = amount(q.target || (/(\d+(?:\.\d+)?)\s*%/.exec(q.period)?.[1] ?? ''), 'target');
  if (target !== null && !(target > 0 && target <= 100)) throw new InputError('"target" must be a percentage up to 100.');
  if (down === null && failed === null && told === null) return null;
  const service = clean(q.service, 80) || 'the service', w = lengthOf(q.period.replace(/\d+(?:\.\d+)?\s*%/g, ' '));
  let exact: number, how: string, other: number | null = null, allowed = '';
  if (failed !== null) {
    if (!total || failed > total) throw new InputError('Give "total_requests" too. It must be larger than "failed_requests".');
    exact = (100 * (total - failed)) / total; how = `${failed.toLocaleString('en-US')} of ${total.toLocaleString('en-US')} requests failed`;
    if (target !== null) allowed = `${target}% allows ${Math.floor(Number((total * (100 - target) / 100).toPrecision(12))).toLocaleString('en-US')} failed requests`;
  } else if (down !== null) {
    if (down + planned > w.minutes) throw new InputError('The outage is longer than the period.');
    exact = 100 - (100 * down) / w.minutes; how = `${time(down)} of outage in ${w.label} (${round(w.minutes, 2).toLocaleString('en-US')} minutes)`;
    // Some contracts also take the maintenance out of the period.
    if (planned) other = 100 - (100 * down) / (w.minutes - planned);
    if (target !== null) allowed = `${target}% allows ${time((w.minutes * (100 - target)) / 100)}`;
  } else {
    if (told! > 100) throw new InputError('"measured_uptime" must be a percentage up to 100.');
    exact = told!; how = 'this is the uptime that you gave';
    if (target !== null) allowed = `${target}% allows ${time((w.minutes * (100 - target)) / 100)} in ${w.label}`;
  }
  // Counted in what may fail, so one failure among billions still breaks a target of 100%. The last digits of a decimal are noise.
  const bad = (x: number) => Number((100 - x).toPrecision(12)), lost = failed !== null ? Number(((100 * failed) / total!).toPrecision(12)) : null, spare = target === null ? 0 : Number((100 - target).toPrecision(12));
  const kept = (x: number) => (lost ?? bad(x)) <= spare * (1 + 1e-9), split = target !== null && other !== null && kept(exact) !== kept(other), met = target === null || split ? null : kept(exact), pct = show(exact, target);
  const rounded = target !== null && met === false && [1, 2, 3].some((d) => round(exact, d) >= target);
  return {
    service, period: w.label, status: target === null ? 'computed_without_target' : split ? 'depends' : met ? 'met' : 'missed', uptime_pct: pct, sla_target_pct: target, compliant: met, period_minutes: round(w.minutes, 2), downtime_minutes: down === null ? null : round(down, 2), basis: 'your numbers', sla_source: target === null ? null : 'the question',
    source: 'arithmetic on the numbers in the question', as_of: new Date(now).toISOString(),
    answer: [
      target === null ? `The uptime of ${service} is ${pct}%.` : split ? `It depends on the contract: ${service} is at ${pct}% of the whole period, and at ${show(other!, target)}% when the maintenance is also taken out of the period. The target is ${target}%.` : met ? `Yes, ${service} kept its target of ${target}%: the uptime is ${pct}%.` : `No, ${service} missed its target of ${target}%: the uptime is ${pct}%.`,
      `${how[0]!.toUpperCase()}${how.slice(1)}.`, allowed ? `${allowed}.` : '', rounded ? 'Be careful with a report that rounds this number: it then looks as if the target was kept.' : '',
      planned ? `The maintenance of ${time(planned)} is not counted as an outage.` : '', w.assumed && failed === null ? `We took ${w.label}, because the period was not clear.` : '',
      'We only did the arithmetic. We did not check the numbers.',
    ].filter(Boolean).join(' '),
  };
}
