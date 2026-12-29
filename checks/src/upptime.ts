import { InputError, clean, type Answer } from './errors.ts';
import { grabJson, list, round } from './get.ts';
import { cached, type Open } from './price.ts';
import { period } from './sla.ts';

const DAY = 86_400_000;
type Site = { name: string; url: string; uptime: string; dailyMinutesDown?: Record<string, number> };
const host = (u: string) => { try { return new URL(/^https?:/i.test(u) ? u : `https://${u}`).hostname.toLowerCase().replace(/^www\./, ''); } catch { return ''; } };
const words = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

/** Upptime is a free monitor that writes the minutes of outage of each day into a public repository. `null` when the question is about something else. */
export async function upptime(q: { service: string; period: string; target: string; question: string }, open: Open = new Map(), now = Date.now()): Promise<Answer | null> {
  const text = `${q.service} ${q.question}`, named = /(?:^|github\.com\/|\s)([a-z0-9][a-z0-9-]{0,38}\/[\w.-]{1,60})(?=$|[\s?,;:)'’]|\.\s)/i.exec(q.service.trim()) ?? (/\bupptime\b/i.test(q.question) ? /(?:github\.com\/|\s|^)([a-z0-9][a-z0-9-]{0,38}\/[\w.-]{1,60})(?=$|[\s?,;:)'’]|\.\s)/i.exec(q.question) : null);
  // The project itself watches a few large sites in public.
  const repo = named && !/^https?:$/i.test(named[1]!) && !/^\d+\/\d+$/.test(named[1]!) ? named[1]!.replace(/\.git$/, '') : /^(?:https?:\/\/)?(?:www\.google\.com|en\.wikipedia\.org|news\.ycombinator\.com)\/?$/i.test(q.service.trim()) ? 'upptime/upptime' : null;
  if (!repo) return null;
  const all = await cached(open, `upptime ${repo}`, 900, () => grabJson<Site[]>(`https://raw.githubusercontent.com/${repo}/HEAD/history/summary.json`, {}, 12, 2, 400, true));
  if (!Array.isArray(all) || !all.length || !all.every((s) => typeof s?.name === 'string' && typeof s.url === 'string')) return null;
  if (all.some((s) => !s.dailyMinutesDown || typeof s.dailyMinutesDown !== 'object')) return null; // without the record of the days, no uptime is known
  const p = period(q.period || q.question || 'last 30 days', now), told = /(\d{1,3}(?:\.\d+)?)\s*%/.exec(q.target ? `${q.target.replace(/%?\s*$/, '')}%` : `${q.period} ${q.question}`)?.[1], target = told ? Number(told) : null;
  if (target !== null && !(target > 0 && target <= 100)) throw new InputError('A target is a percentage from 0 to 100, for example 99.9%.');
  const one = all.filter((s) => host(s.url) && (host(q.service) === host(s.url) || ` ${words(text)} `.includes(` ${words(s.name)} `) || text.toLowerCase().includes(host(s.url)))), sites = one.length ? one : all;
  const other = one.length ? null : [...q.question.matchAll(/\b(?:https?:\/\/)?((?:[a-z0-9-]+\.)+[a-z]{2,})\b/gi)].map((m) => host(m[1]!)).find((h) => h && h !== 'github.com' && !repo.toLowerCase().includes(h));
  if (other) return { service: other, period: clean(q.period, 60) || null, status: 'not_covered', uptime_pct: null, sla_target_pct: null, compliant: null, basis: 'the public Upptime record', sla_source: null, source: `https://github.com/${repo}`, as_of: new Date(now).toISOString(), answer: `The Upptime repository ${repo} does not watch ${other}. It watches ${list(all.slice(0, 8).map((s) => clean(s.name, 60)))}. So we give no uptime for ${other}.` };
  // The monitor writes whole days in UTC, so the first and the last day of the period count in full.
  if (p.to - p.from < DAY) return { service: repo, period: p.label, status: 'too_short', uptime_pct: null, sla_target_pct: target, compliant: null, basis: 'the public Upptime record', sla_source: null, source: `https://github.com/${repo}`, as_of: new Date(now).toISOString(), answer: `The Upptime record of ${repo} has the minutes of outage of whole days only, so it cannot say what happened in ${p.label}. Ask about one day or more.` };
  const from = Math.floor(p.from / DAY) * DAY, to = Math.min(now, Math.ceil(p.to / DAY) * DAY), total = (to - from) / 60_000;
  const rows = sites.map((s) => { const down = Object.entries(s.dailyMinutesDown ?? {}).reduce((n, [d, m]) => { const at = Date.parse(d); return at >= from && at < to && typeof m === 'number' && m > 0 ? n + Math.min(m, 1440) : n; }, 0); return { name: clean(s.name, 60), url: clean(s.url, 200), down, exact: 100 - (100 * down) / total, pct: 0 }; }).sort((a, b) => a.exact - b.exact);
  // Never round a miss up to the target.
  for (const r of rows) for (let d = 3; d < 9; d++) { r.pct = round(r.exact, d); if (target === null || (r.pct >= target) === (r.exact >= target)) break; }
  const low = rows[0]!, met = target === null ? null : low.exact >= target, say = (r: typeof low) => `${r.name} ${r.pct}% (${r.down ? `${r.down.toLocaleString('en-US')} minutes down` : 'no outage'})`;
  return {
    service: rows.length === 1 ? low.name : repo, period: p.label, status: target === null ? 'measured_without_target' : met ? 'met' : 'missed', uptime_pct: low.pct, sla_target_pct: target, compliant: met, basis: 'the public Upptime record', sla_source: target === null ? null : 'the question', sites: rows.slice(0, 20),
    source: `https://github.com/${repo} (Upptime, data under the Open Database License)`, as_of: new Date(now).toISOString(),
    answer: `${target === null ? `Over ${p.label}, the uptime of ${rows.length === 1 ? low.name : `the ${rows.length} sites`} in the Upptime repository ${repo} was: ` : met ? `Yes, the target of ${target}% was met over ${p.label}: ` : `No, the target of ${target}% was missed over ${p.label}: `}${list(rows.slice(0, 8).map(say))}.${rows.length > 8 ? ` ${rows.length - 8} more sites were better than these.` : ''}${rows.length > 1 ? ` The lowest is ${low.name}, and we take that one as the result.` : ''}${target !== null ? ` ${target}% allows ${round((total * (100 - target)) / 100, 1).toLocaleString('en-US')} minutes in this time.` : ' No target was given, so we do not say met or missed.'} We added the minutes of outage of each day from the public record. The monitor checks about every 5 minutes, so a short outage can be missing.`,
  };
}
