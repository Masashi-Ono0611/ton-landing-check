import { InputError, UpstreamError, clean, type Answer } from './errors.ts';
import { grab, list, plain, round } from './get.ts';
import { target as address } from './health.ts';
import { cached, type Open } from './price.ts';
import { PAGES, PROVIDERS, REGIONS, type Page } from './sla-data.ts';

/**
 * "99.9%" on a status page is a number that the company works out from the outages that it admits, and on many pages a partial outage
 * counts for only 30%. This adds up the seconds again, in both ways, and says when the choice decides the answer.
 */
const DAY = 86_400_000, WEIGHT = 0.3;
export type Span = [number, number];
/** Seconds of full outage, of partial outage, and of trouble that the company itself does not call an outage. */
export type Part = { name: string; group?: string; full: number; part: number; slight: number; /** The record has an outage without its times. */ unsure?: boolean; /** Seconds of outage on the first day, which lies only partly in the period. */ edge?: number };
type Seen = {
  parts: Part[]; seconds: number; from: string; to: string;
  /** Why the record does not reach back to the start of the period. */
  short?: string;
  /** Large incidents that name no part, and parts without a full record. With one of them the answer cannot be "met". */
  unnamed?: number; missing?: string[]; perRegion?: boolean; note?: string;
};
type Window = { from: number; to: number };
type Spans = Record<'full' | 'part' | 'slight', Span[]>;
const day = (t: number) => new Date(t).toISOString().slice(0, 10);
const when = (text: string): number => { const t = Date.parse(text); if (Number.isNaN(t)) throw new UpstreamError('The record of outages has a time that cannot be read'); return t; };

/** The address of a page can come from the caller: no redirects, and not more than 8 MB. */
export async function read<T>(host: string, path: string, seconds = 10, turns = 2): Promise<T> {
  const res = await grab(`${address(host).origin}${path}`, { headers: { accept: 'application/json' }, redirect: 'manual' }, seconds, turns);
  const reader = res?.body?.getReader(), parts: Uint8Array[] = [];
  let size = 0;
  while (reader) { const { done, value } = await reader.read(); if (done) break; parts.push(value); size += value.length; if (size > 8e6) { await reader.cancel(); throw new UpstreamError(`${host}: the answer is too large`); } }
  const v = await new Response(new Blob(parts as BlobPart[])).json().catch(() => null);
  if (!v || typeof v !== 'object') throw new UpstreamError(`${host}: no record of outages`);
  return v as T;
}

/** Two incidents at the same time are one outage. */
export function length(spans: Span[], from: number, to: number): number {
  let sum = 0, end = from;
  for (const [a, b] of [...spans].sort((x, y) => x[0] - y[0])) { const s = Math.max(a, end), e = Math.min(b, to); if (e > s) { sum += e - s; end = e; } }
  return sum / 1000;
}

const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
/** The days that a text names. All days are days in UTC. */
export function period(text: string, now: number): { from: number; to: number; label: string; assumed: boolean } {
  const t = clean(text, 300).toLowerCase(), today = Math.floor(now / DAY) * DAY, d = new Date(now), y = d.getUTCFullYear(), m = d.getUTCMonth();
  const make = (from: number, to: number, label: string, assumed = false) => {
    if (from >= now) throw new InputError('This period is in the future.');
    if (to <= from) throw new InputError('The period ends before it starts.');
    return { from, to: Math.min(to, now), label, assumed };
  };
  const days = [...t.matchAll(/\b(20\d{2}-\d{2}-\d{2})\b/g)].map((x) => (day(Date.parse(x[1]!) || 0) === x[1] ? Date.parse(x[1]!) : NaN));
  if (days.some(Number.isNaN)) throw new InputError('This is not a date.');
  if (days.length >= 2) return make(days[0]!, days[1]! + DAY, `${day(days[0]!)} to ${day(days[1]!)}`);
  if (days.length === 1 && /\b(since|from|after)\b/.test(t)) return make(days[0]!, now, `since ${day(days[0]!)}`);
  if (days.length === 1) return make(days[0]!, days[0]! + DAY, day(days[0]!));
  const span = /\b(?:an?|one|the|past|last|previous)[\s-]*(hour|day|week|month|quarter|year)s?\b/.exec(t), many = /\b(\d{1,4})[\s-]*(hour|day|week|month|quarter|year)s?\b/.exec(t);
  if (many) { const n = Number(many[1]), unit = { hour: DAY / 24, day: DAY, week: 7 * DAY, month: 30 * DAY, quarter: 90 * DAY, year: 365 * DAY }[many[2] as 'day']!; if (!n) throw new InputError('Give a period longer than zero.'); return make(now - n * unit, now, `the last ${n} ${many[2]}${n === 1 ? '' : 's'}`); }
  const q = /\b(?:(20\d{2})\W{0,3})?q([1-4])\b(?:\W{0,4}(20\d{2}))?/.exec(t);
  if (q) { const k = (Number(q[2]) - 1) * 3, said = q[1] ?? q[3], year = said ? Number(said) : k > m ? y - 1 : y; return make(Date.UTC(year, k, 1), Date.UTC(year, k + 3, 1), `Q${q[2]} ${year}`); }
  // "May I ask" is not a month.
  const name = /\b(?:(20\d{2})\W{0,3})?(january|february|march|april|may(?=\W{0,3}20\d{2}|\W*$)|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sept?|oct|nov|dec)\b\.?(?:\W{0,4}(20\d{2}))?/.exec(t);
  if (name) { const k = MONTHS.findIndex((x) => x.startsWith(name[2]!.slice(0, 3))), said = name[1] ?? name[3], year = said ? Number(said) : k > m ? y - 1 : y; return make(Date.UTC(year, k, 1), Date.UTC(year, k + 1, 1), `${MONTHS[k]![0]!.toUpperCase()}${MONTHS[k]!.slice(1)} ${year}`); }
  if (/\bthis month|month to date|current month\b/.test(t)) return make(Date.UTC(y, m, 1), now, 'this month so far');
  if (/\b(last|previous) (calendar )?month\b/.test(t)) return make(Date.UTC(y, m - 1, 1), Date.UTC(y, m, 1), `${MONTHS[(m + 11) % 12]![0]!.toUpperCase()}${MONTHS[(m + 11) % 12]!.slice(1)} ${m ? y : y - 1}`);
  if (/\b(this|current) quarter|quarter to date\b/.test(t)) return make(Date.UTC(y, m - (m % 3), 1), now, 'this quarter so far');
  if (/\b(last|previous) quarter\b/.test(t)) return make(Date.UTC(y, m - (m % 3) - 3, 1), Date.UTC(y, m - (m % 3), 1), 'the last full quarter');
  if (/\bthis year|year to date\b/.test(t)) return make(Date.UTC(y, 0, 1), now, 'this year so far');
  // "2026-11"
  const iso = /\b(20\d{2})-(0[1-9]|1[0-2])\b(?!-\d)/.exec(t);
  if (iso) { const k = Number(iso[2]) - 1, year = Number(iso[1]); return make(Date.UTC(year, k, 1), Date.UTC(year, k + 1, 1), `${MONTHS[k]![0]!.toUpperCase()}${MONTHS[k]!.slice(1)} ${year}`); }
  const only = /\b(20\d{2})\b/.exec(t);
  if (only) return make(Date.UTC(Number(only[1]), 0, 1), Date.UTC(Number(only[1]) + 1, 0, 1), only[1]!);
  if (/\b(?:year|annual)\W?look\W?back\b/.test(t)) return make(now - 365 * DAY, now, 'the last 365 days');
  if (/\byesterday\b/.test(t)) return make(today - DAY, today, 'yesterday');
  if (/\btoday\b/.test(t)) return make(today, now, 'today');
  if (span) return make(now - { hour: DAY / 24, day: DAY, week: 7 * DAY, month: 30 * DAY, quarter: 90 * DAY, year: 365 * DAY }[span[1] as 'day']!, now, `the last ${span[1]}`);
  return make(now - 30 * DAY, now, 'the last 30 days', true);
}

export type Component = { id: string; name: string; group?: boolean; group_id?: string | null; showcase?: boolean };
type Timeline = { component: { name: string }; days: { date: string; outages: { p?: number; m?: number } }[] };
/** The part that a question names: "GitHub Actions" names Actions. */
const inText = (text: string, names: string[], page: Page): string | null => {
  const t = ` ${plain(text)} `;
  return names.filter((x) => { const n = plain(x); return n.length > 1 && !page.names.includes(n) && !/^(support|live|status|services?|other)$/.test(n) && t.includes(` ${n} `); }).sort((a, b) => b.length - a.length)[0] ?? null;
};

/** Pages of Statuspage give the seconds of outage for each day, for up to 90 days. A day is the smallest unit, so this does not fit "the last hour". */
async function bars(host: string, all: Component[], w: Window, now: number, named: string | null, more: (parts: Component[], w: Window) => Promise<Seen>): Promise<Seen | null> {
  const show = all.filter((c) => !c.group && c.showcase).sort((a, b) => +(b.name === named) - +(a.name === named)).slice(0, 100);
  if (!show.length || (named && show[0]!.name !== named) || (w.to - w.from < 3 * DAY && (w.from % DAY || (w.to % DAY && w.to !== now)))) return null;
  const groups = Array.from({ length: Math.ceil(show.length / 10) }, (_, i) => show.slice(i * 10, i * 10 + 10));
  const got = Object.assign({}, ...(await Promise.all(groups.map((g) => read<{ timelines?: Record<string, Timeline> }>(host, `/uptime_showcase?components=${g.map((c) => c.id).join(',')}`)))).map((r) => r.timelines ?? {})) as Record<string, Timeline>;
  const want: string[] = [];
  // Only days that lie in the period from their start. A day at its edge can have an outage from before it.
  for (let t = Math.ceil(w.from / DAY) * DAY; t < w.to; t += DAY) want.push(day(t));
  const opening = w.from % DAY ? day(w.from) : null;
  const on = (id: string, d: string) => (Array.isArray(got[id]?.days) ? got[id]!.days : []).find((x) => x.date === d)?.outages, kept = !!opening && show.some((c) => on(c.id, opening));
  // The page counts only whole days. If it has the opening day for others and not for this part, then that is a gap.
  const before = (id: string, d: string) => { const o = on(id, d); return o ? (o.m ?? 0) + (o.p ?? 0) : kept ? 86_400 : 0; };
  const lines = show.map((c) => ({ name: clean(c.name, 80), edge: opening ? before(c.id, opening) : 0, days: new Map((Array.isArray(got[c.id]?.days) ? got[c.id]!.days : []).filter((d) => d.outages && want.includes(d.date)).map((d) => [d.date, d.outages])) }));
  const first = want.find((d) => lines.some((l) => l.days.has(d)));
  if (!first) return { parts: [], seconds: 0, from: '', to: '', short: 'The page keeps this record for 90 days only' };
  // Some pages count days in American time. In the first hours of a UTC day their newest day is still the one before. Any other gap is a gap.
  if (want.at(-1) === day(now) && now % DAY < 8 * DAY / 24 && want.length > 1 && !lines.some((l) => l.days.has(want.at(-1)!))) {
    // The list of incidents knows the hours that are not in the bars yet.
    const today = want.at(-1)!, late = await more(show, { from: Date.parse(today), to: w.to }).catch(() => null);
    if (late && !late.short && !late.unnamed) for (const l of lines) l.days.set(today, late.parts.filter((p) => p.name === l.name).reduce((s, p) => ({ m: s.m + p.full, p: s.p + p.part }), { m: 0, p: 0 }));
    else { want.pop(); for (const l of lines) l.edge += 86_400; }
  }
  const days = want.filter((d) => d >= first), full = (l: { days: Map<string, unknown> }) => days.every((d) => l.days.has(d));
  const sum = (l: { days: Map<string, { p?: number; m?: number }> }, k: 'p' | 'm') => days.reduce((s, d) => s + (l.days.get(d)![k] ?? 0), 0);
  // Parts for which the page shows no uptime. The list of incidents still knows them.
  const rest = all.filter((c) => !c.group && !lines.some((l) => l.name === clean(c.name, 80)) && !/^visit |more information/i.test(c.name)), start = Date.parse(first);
  const [other, early] = rest.length ? await Promise.all([more(rest, { from: start, to: w.to }), start > w.from && first === want[0] ? more(rest, { from: w.from, to: start }) : null]) : [null, null];
  return {
    parts: [...lines.filter(full).map((l) => ({ name: l.name, full: sum(l, 'm'), part: sum(l, 'p'), slight: 0, edge: l.edge })), ...(other && !other.short ? other.parts.map((p) => ({ ...p, edge: early?.short ? 86_400 : (early?.parts ?? []).filter((x) => x.name === p.name).reduce((s, x) => s + x.full + x.part, 0) })) : [])], missing: [...lines.filter((l) => !full(l)).map((l) => l.name), ...(other?.short ? rest.map((c) => clean(c.name, 80)) : [])],
    unnamed: other?.unnamed, note: w.from % DAY ? `Counted in whole days (UTC) from ${first}.` : undefined,
    seconds: days.reduce((s, d) => s + (d === day(now) ? (now - Date.parse(d)) / 1000 : 86_400), 0), from: first, to: days.at(-1)!, short: first > want[0]! ? 'The page keeps this record for 90 days only' : undefined,
  };
}

type Change = { code: string; name: string; old_status: string; new_status: string };
type Incident = { name: string; impact: string; created_at: string; started_at?: string; resolved_at: string | null; incident_updates: { created_at: string; affected_components?: Change[] | null }[] };
const KIND: Record<string, 'full' | 'part' | 'slight'> = { major_outage: 'full', full_outage: 'full', partial_outage: 'part', degraded_performance: 'slight' };
const add = (m: Map<string, Spans>, k: string, kind: 'full' | 'part' | 'slight', s: Span) => { const x = m.get(k) ?? { full: [], part: [], slight: [] }; x[kind].push(s); m.set(k, x); };
const FINE = new Set(['operational', 'under_maintenance', 'maintenance']);
const kindOf = (state: string) => { const k = KIND[state]; if (!k && !FINE.has(state)) throw new UpstreamError(`The record of outages has a state that we do not know: ${clean(state, 40)}`); return k; };
const measure = (name: string, x: Spans | undefined, w: Window, group?: string): Part => {
  if (!x) return { name, group, full: 0, part: 0, slight: 0 };
  // A minute counts once, at its worst level.
  const full = length(x.full, w.from, w.to), both = length([...x.full, ...x.part], w.from, w.to), any = length([...x.full, ...x.part, ...x.slight], w.from, w.to);
  return { name, group, full, part: both - full, slight: any - both };
};

/** Other pages of Statuspage list incidents, and each update says which part changed to which state. */
export function changes(incidents: Incident[], all: Component[], w: Window, now: number, whole = true): Seen {
  const m = new Map<string, Spans>();
  let unnamed = 0;
  for (const i of incidents) {
    const start = when(i.started_at ?? i.created_at), end = i.resolved_at ? when(i.resolved_at) : now, state = new Map<string, { at: number; to: string }>();
    const ups = (i.incident_updates ?? []).map((u) => ({ at: when(u.created_at), parts: u.affected_components ?? [] })).sort((a, b) => a.at - b.at);
    const until = (code: string, s: { at: number; to: string }, to: number) => { const k = kindOf(s.to); if (k) add(m, code, k, [s.at, Math.max(to, s.at)]); };
    let named = false;
    for (const u of ups) for (const c of u.parts) {
      named = true;
      // The first update can already be the recovery. Then the old state began with the incident.
      const was = state.get(c.code) ?? (kindOf(c.old_status) ? { at: Math.min(start, u.at), to: c.old_status } : null);
      if (was) until(c.code, was, u.at);
      state.set(c.code, { at: u.at, to: c.new_status });
    }
    for (const [code, s] of state) until(code, s, end);
    if (!named && /^(major|critical)$/.test(i.impact) && end > w.from && start < w.to) unnamed++;
  }
  const groups = new Map(all.filter((c) => c.group).map((c) => [c.id, c.name]));
  const oldest = Math.min(...incidents.map((i) => when(i.created_at)));
  const from = !whole && oldest > w.from ? oldest : w.from, use = { from: Math.min(from, w.to), to: w.to };
  const parts = all.filter((c) => !c.group).map((c) => measure(clean(c.name, 80), m.get(c.id), use, groups.get(c.group_id ?? '')));
  return { parts: use.from < use.to ? parts : [], seconds: (use.to - use.from) / 1000, from: day(use.from), to: day(use.to - 1), unnamed, short: from > w.from ? 'The page lists only its last 50 incidents' : undefined };
}

type Impacts = { component_uptimes?: { component_id: string; data_available_since?: string }[]; component_impacts: { component_id: string; start_at: string; end_at?: string | null; status: string }[] };
async function impacts(host: string, all: Component[], w: Window, now: number): Promise<Seen> {
  const r = await read<Impacts>(host, `/proxy/${host}/component_impacts?start_at=${new Date(w.from).toISOString()}&end_at=${new Date(w.to).toISOString()}`, 12);
  if (!Array.isArray(r.component_impacts)) throw new UpstreamError(`${host}: no list of outages`);
  const m = new Map<string, Spans>();
  for (const i of r.component_impacts) { const k = kindOf(i.status); if (k) add(m, i.component_id, k, [when(i.start_at), i.end_at ? when(i.end_at) : now]); }
  // A part that is younger than the period has no record for all of it.
  const young = new Set((r.component_uptimes ?? []).filter((u) => u.data_available_since && when(u.data_available_since) > w.from).map((u) => u.component_id)), parts = all.filter((c) => !c.group);
  return { parts: parts.filter((c) => !young.has(c.id)).map((c) => measure(clean(c.name, 80), m.get(c.id), w)), missing: parts.filter((c) => young.has(c.id)).map((c) => clean(c.name, 80)), seconds: (w.to - w.from) / 1000, from: day(w.from), to: day(w.to - 1) };
}

type Google = { begin: string; end?: string; status_impact: string; affected_products: { title: string }[]; previously_affected_locations?: { id: string }[]; currently_affected_locations?: { id: string }[] };
/** Google and Amazon list incidents by product and region. `null` when the product is nowhere in the list: then silence proves nothing. */
export function google(all: Google[], product: string, w: Window, now: number, places = true): Seen | null {
  const m = new Map<string, Spans>(), want = plain(product);
  let known = false;
  for (const i of all) {
    if (!Array.isArray(i?.affected_products) || typeof i.status_impact !== 'string') throw new UpstreamError('Google: the list of incidents has a new form');
    const span: Span = [when(i.begin), i.end ? when(i.end) : now];
    if (!i.affected_products.some((p) => plain(p.title) === want)) continue;
    known = true;
    const at = places ? [...(i.previously_affected_locations ?? []), ...(i.currently_affected_locations ?? [])].map((l) => l.id) : [];
    for (const p of new Set(at.length ? at : ['global'])) add(m, p, i.status_impact === 'SERVICE_OUTAGE' ? 'full' : 'slight', span);
  }
  return known ? regions(m, w) : null;
}
type Amazon = Record<string, { summary?: string; date: string; status: string; event_log?: { timestamp: number | string; status: string }[]; impacted_service_status_changes?: { service: string; current_status: string; timestamp: number }[] }[]>;
export function amazon(all: Amazon, key: string, w: Window, now: number): Seen | null {
  const m = new Map<string, Spans>(), unsure = new Set<string>(), level = (s: string) => (s === '3' ? 'full' : s === '2' ? 'part' : s === '1' ? 'slight' : null);
  const own = new RegExp(`^${key}-([a-z]{2}(?:-[a-z]+)+-\\d)$`);
  let known = false;
  for (const [name, events] of Object.entries(all)) for (const e of events) {
    const steps = new Map<string, { at: number; to: string }[]>();
    for (const c of e.impacted_service_status_changes ?? []) { const r = own.exec(c.service)?.[1]; if (r) steps.set(r, [...(steps.get(r) ?? []), { at: Number(c.timestamp), to: String(c.current_status) }]); }
    const r = own.exec(name)?.[1];
    if (r && !steps.has(r)) steps.set(r, (e.event_log ?? []).map((l) => ({ at: Number(l.timestamp) * 1000, to: String(l.status) })));
    for (const [place, s] of steps) {
      known = true;
      s.sort((a, b) => a.at - b.at);
      const done = /resolved/i.test(e.summary ?? '');
      if ((!s.length && /^[23]$/.test(String(e.status)) && !(Number(e.date) * 1000 >= w.to)) || (done && /^[23]$/.test(s.at(-1)?.to ?? '') && s.at(-1)!.at < w.to)) { unsure.add(place); if (!m.has(place)) m.set(place, { full: [], part: [], slight: [] }); }
      if (s.some((x) => !(x.at > 1e12))) throw new UpstreamError('AWS: the history has a time that cannot be read');
      // Some events end with a title "[RESOLVED]" and no last step. An event without either is still open, also after months.
      s.forEach((x, i) => { const k = level(x.to), end = s[i + 1]?.at ?? (done ? x.at : now); if (k) add(m, place, k, [x.at, end]); });
    }
  }
  return known ? regions(m, w, unsure) : null;
}
/** An outage "global" is an outage in each region. */
const regions = (m: Map<string, Spans>, w: Window, unsure = new Set<string>()): Seen => {
  const g = m.get('global'), join = (x: Spans): Spans => (g && x !== g ? { full: [...x.full, ...g.full], part: [...x.part, ...g.part], slight: [...x.slight, ...g.slight] } : x);
  return { parts: [...m].map(([k, x]) => ({ ...measure(k, join(x), w), ...(unsure.has(k) ? { unsure: true } : {}) })).filter((p) => p.name === 'global' || p.unsure || p.full + p.part + p.slight > 0), seconds: (w.to - w.from) / 1000, from: day(w.from), to: day(w.to - 1), perRegion: true };
};

const time = (s: number) => (s <= 0 ? 'no time at all' : s < 60 ? `${Math.round(s)} seconds` : s < 5400 ? `${Math.round(s / 60)} minute${Math.round(s / 60) === 1 ? '' : 's'}` : s < 172_800 ? `${round(s / 3600, 1)} hours` : `${round(s / 86_400, 1)} days`);
/** Cut, never round up: 99.9996% is not 100%. */
const pct = (down: number, seconds: number) => Math.max(0, Math.floor((100 - (100 * down) / seconds) * 1000 + 1e-6) / 1000);

const SMALL = /^(\d+|q[1-4]|did|does|do|has|have|had|was|were|is|are|be|been|the|an?|of|in|on|for|to|its?|their|slas?|uptime|availability|available|up|down|downtime|meet|met|meets|keep|kept|hit|miss|missed|compliance|compliant|comply|complied|services?|service|level|agreements?|guarantees?|targets?|promised?|commitments?|regions?|last|past|previous|this|current|today|yesterday|now|days?|weeks?|months?|quarters?|years?|hours?|over|during|since|between|and|or|with|within|at|by|from|percent|what|how|much|many|status|cloud|platform|history|check|verify|please|me|tell|january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sept?|oct|nov|dec)$/;
/** The service that a question means. A provider name with an unknown product after it ("AWS Outposts") is nothing that we know. */
export function findPage(text: string): Page | null {
  const t = ` ${plain(text)} `;
  let best: { name: string; page: Page } | null = null;
  const better = (name: string) => { const a = PROVIDERS.has(name), b = !best || PROVIDERS.has(best.name); return !best || (a === b ? name.length > best.name.length : b); };
  for (const page of PAGES) for (const name of page.names) if (t.includes(` ${name} `) && better(name)) best = { name, page };
  if (!best) return null;
  const { name, page } = best as { name: string; page: Page };
  if (PROVIDERS.has(name)) {
    const rest = plain(text.toLowerCase().replace(/\b[a-z]{2,}-(?:gov-)?[a-z]+-?\d+(-[a-z])?\b/g, ' ')).split(' ').join(' ').replace(name, ' ').replace(/\b(aws|amazon web services|google|gcp|amazon)\b/g, ' ').split(' ').filter((x) => x && !SMALL.test(x));
    if (rest.length) return null;
  }
  return page;
}
/** A service that we do not know may still have a page at the usual address. */
async function guess(text: string): Promise<{ page: Page; all: Component[] } | null> {
  const site = /\b(?:https?:\/\/)?((?:[a-z0-9-]+\.)+[a-z]{2,})\b/i.exec(text)?.[1]?.toLowerCase().replace(/^www\./, '');
  const word = plain(text).split(' ').filter((x) => !SMALL.test(x));
  const host = site ? (site.startsWith('status.') ? site : `status.${site}`) : word.length <= 2 && /^[a-z0-9]{3,30}$/.test(word.join('')) ? `status.${word.join('')}.com` : null;
  if (!host) return null;
  const r = await read<{ page?: { name?: string }; components?: Component[] }>(host, '/api/v2/components.json', 8, 1).catch(() => null);
  return r && Array.isArray(r.components) && r.components.length && typeof r.components[0]?.id === 'string' ? { page: { names: [], label: clean(r.page?.name ?? host, 60), host }, all: r.components } : null;
}

export async function sla(q: { service: string; period: string }, open: Open = new Map(), now = Date.now()): Promise<Answer> {
  const text = clean(q.service, 300);
  if (!text) throw new InputError('Give "service", for example GitHub Actions, and "period", for example last 30 days.');
  // A typed question can stand in both fields.
  const { label: span, assumed, ...w } = period(q.period || q.service, now), given = /(\d{1,3}(?:\.\d+)?)\s*(?:%|percent)/.exec(`${q.period} ${q.service}`)?.[1], said = given ? Number(given) : null;
  if (said !== null && !(said > 0 && said <= 100)) throw new InputError('A target is a percentage from 0 to 100, for example 99.9%.');
  const whole = (w.to - w.from) / 1000;
  let page = findPage(text), all: Component[] | null = null, at = now;
  const base = () => ({ period: span, as_of: new Date(at).toISOString() }), empty = { uptime_pct: null, uptime_if_partial_counts_fully_pct: null, sla_target_pct: said, compliant: null };
  if (!page) {
    const g = await guess(text);
    if (!g) return { ...base(), service: clean(text, 80), status: 'not_covered', ...empty, answer: `We could not read a public record of outages for "${clean(text, 60)}". We do not guess an uptime. A page that says "operational" now says nothing about ${span}.` };
    page = g.page; all = g.all;
  }
  // A kept answer is some minutes old. The measurement ends when it was read, not now.
  const keep = async <T>(key: string, get: () => Promise<T>) => { const v = await cached(open, `sla ${key}`, () => 300, async () => ({ at: now, value: await get() })); at = Math.min(at, v.at); w.to = Math.min(w.to, at); return v.value; };
  let seen: Seen | null, source: string, named: string | null = null;
  if (page.google) {
    const g = await keep(`google ${page.workspace ? 'workspace' : 'cloud'}`, async () => { const r = await read<Google[]>(page!.workspace ? 'www.google.com' : 'status.cloud.google.com', page!.workspace ? '/appsstatus/dashboard/incidents.json' : '/incidents.json', 12); if (!Array.isArray(r) || !r.length) throw new UpstreamError('Google: no incidents'); return r; });
    seen = google(g, page.google, w, at, !page.workspace); source = page.workspace ? 'https://www.google.com/appsstatus/dashboard/summary' : 'https://status.cloud.google.com/summary';
    const oldest = Math.min(...g.map((x) => when(x.begin)));
    if (seen && oldest > w.from) seen.short = `The list of Google starts on ${day(oldest)}`;
  } else if (page.amazon) {
    const a = await keep('amazon', async () => { const v = await read<Amazon>('history-events-us-west-2-prod.s3.amazonaws.com', '/historyevents.json', 12); if (!Object.values(v).length || !Object.values(v).every(Array.isArray)) throw new UpstreamError('AWS: no history'); return v; });
    seen = amazon(a, page.amazon, w, at); source = 'https://health.aws.amazon.com/health/status';
    const oldest = Math.min(...Object.values(a).flat().map((e) => Number(e.date) * 1000));
    if (seen && !(oldest <= w.from)) seen.short = `The history of AWS starts on ${day(oldest || at)}`;
  } else {
    const host = page.host!;
    all ??= await keep(host, async () => { const r = await read<{ components?: Component[] }>(host, '/api/v2/components.json'); if (!r.components?.length) throw new UpstreamError(`${host}: no components`); return r.components; });
    source = `https://${host}`;
    named = inText(text, all.filter((c) => !c.group).map((c) => c.name), page);
    // Only one of the two kinds of page has long identifiers in capitals.
    const listed = async (parts: Component[], w: Window) => {
      // The list has the last 50 incidents and no second page.
      const l = await keep(`${host} incidents`, async () => { const r = await read<{ incidents?: Incident[] }>(host, '/api/v2/incidents.json'); if (!Array.isArray(r.incidents)) throw new UpstreamError(`${host}: no incidents`); return r.incidents; });
      return changes(l, parts, w, at, l.length < 50);
    };
    seen = /^[0-9A-Z]{26}$/.test(all[0]!.id) ? await impacts(host, all, w, at) : await bars(host, all, w, at, named, listed) ?? await listed(all, w);
  }
  const promised = said !== null ? null : [...(page.sla?.other ?? [])].find((o) => o.when.test(`${q.service} ${q.period}`)) ?? page.sla ?? null;
  const target = said ?? promised?.pct ?? null, facts = { source, record: 'the outages that the company itself published' };
  const region = /\b[a-z]{2,}-(?:gov-)?[a-z]+-?\d+\b/.exec(text.toLowerCase())?.[0] ?? null;
  const unknown = (status: string, why: string): Answer => ({ ...base(), service: page!.label, status, ...empty, sla_target_pct: target, ...facts, answer: `${why} We give no uptime for it.` });
  if (!seen) return unknown('no_record', `${page.label} is not in the public list of incidents. That can mean no trouble, or trouble that nobody wrote down.`);
  if (w.to <= w.from) return unknown('record_too_short', 'Our copy of the record is a few minutes old and does not reach into this period.');
  if (!(seen.seconds > 0)) return unknown('record_too_short', `${seen.short}, and ${span} is older.`);
  if (seen.perRegion && region && !(REGIONS.has(region) && /-\d$/.test(region) === !!page.amazon) && !seen.parts.some((p) => p.name === region)) throw new InputError(`We do not know the region ${clean(region, 40)}.`);
  if (named && seen.missing?.includes(clean(named, 80))) return unknown('no_record', `The status page has no full record of ${clean(named, 80)} for ${span}.`);

  const none = (name: string): Part => ({ name, full: 0, part: 0, slight: 0 });
  // A promise of a cloud is for each region. Without a region in the question we take the largest one and name the others.
  const main = page.main ? seen.parts.filter((p) => page!.main!.test(p.group ?? p.name)) : seen.parts, place = region ?? (page.workspace ? 'global' : page.amazon ? 'us-east-1' : 'us-central1');
  const pool = seen.perRegion ? [{ ...(seen.parts.find((p) => p.name === place) ?? seen.parts.find((p) => p.name === 'global') ?? none(place)), name: place }] : named ? seen.parts.filter((p) => p.name === clean(named!, 80)) : main;
  if (!pool.length) return unknown('no_record', `The status page has no full record for ${span}.`);
  const light = (p: Part) => p.full + WEIGHT * p.part, heavy = (p: Part) => p.full + p.part, any = (p: Part) => heavy(p) + p.slight, seconds = seen.seconds;
  // The time that the target allows is for the whole period, also when we can read only a part of it.
  const budget = target === null ? Infinity : ((100 - target) / 100) * (seen.short ? whole : seconds) + 1e-6;
  const missed = pool.some((p) => light(p) > budget), close = pool.some((p) => heavy(p) > budget), gaps = !named && !seen.perRegion && seen.missing?.length ? seen.missing.length : 0;
  const blind = pool.some((p) => p.unsure), edge = !missed && !close && pool.some((p) => heavy(p) + (p.edge ?? 0) > budget), vague = seen.perRegion && pool.some((p) => any(p) > budget);
  const worst = [...pool].sort((a, b) => (missed ? light(b) - light(a) : heavy(b) - heavy(a)) || any(b) - any(a)), one = worst[0]!;
  const compliant = target === null ? null : missed ? false : close || vague || blind || edge || seen.short || seen.unnamed || gaps ? null : true;
  const a = pct(light(one), seconds), b = pct(heavy(one), seconds);
  const label = page.workspace ? page.label : seen.perRegion ? `${page.label} in ${one.name}` : named ? `${page.label}: ${one.name}` : pool.length === 1 ? `${page.label} (${one.name})` : page.label;
  const verdict = target === null ? '' : compliant ? `Yes, by its own record ${label} stayed above ${target}%.` : missed ? `No: by its own record ${label} missed ${target}%${pool.length > 1 ? ` in ${pool.filter((p) => light(p) > budget).length} of ${pool.length} parts` : ''}.`
    : close ? `It depends on how you count: ${label} is above ${target}% when a partial outage counts for 30% of its time, and below it when it counts in full.`
      : vague ? `Not clear: the company lists trouble in ${label}, but does not call it an outage.` : `Not known for sure: ${label} is above ${target}% in the part of the record that we can read.`;
  const down = heavy(one), smaller = one.slight ? `${time(one.slight)} of smaller trouble that the company does not call an outage` : '';
  const count = !down && pool.length > 1 ? `None of the ${pool.length} parts has an outage in the record${smaller ? `. ${one.name} had ${smaller}` : ''}.`
    : !any(one) ? 'No incident is in the record for this period.'
      : `${pool.length > 1 ? `This is the weakest of ${pool.length} parts. ` : ''}${one.name}: ${down ? [one.full ? `${time(one.full)} of full outage` : '', one.part ? `${time(one.part)} of partial outage` : ''].filter(Boolean).join(' and ') : 'no outage in the record'}${smaller ? `, and ${smaller}` : ''}.`;
  const others = seen.perRegion ? seen.parts.filter((p) => p.name !== place && p.name !== 'global' && heavy(p) > 0).sort((x, y) => heavy(y) - heavy(x)) : worst.slice(1, 3).filter((p) => heavy(p) > 0);
  const answer = [
    verdict, `Uptime for ${span}: ${a}%${one.part ? `, with a partial outage counted for 30%, as many status pages do. Counted in full it is ${b}%` : ''}.`, count,
    seen.perRegion && !region && !page.workspace ? `You named no region, so we took ${place}.` : '',
    others.length ? `${seen.perRegion ? 'Other regions with an outage in the same record' : 'Next'}: ${list(others.slice(0, 3).map((p) => `${p.name} ${pct(heavy(p), seconds)}%`))}.` : '',
    said !== null ? `You asked about ${said}%.` : promised ? `The published target is ${promised.pct}% (${promised.who}).` : page.none ? `${page.label} publishes no uptime promise that we know, so there is nothing to keep or break.` : 'We know no published target for it. Give one, for example 99.9%, and we compare.',
    target === null ? '' : `A target of ${target}% allows ${time(((100 - target) / 100) * (seen.short ? whole : seconds))} in this time.`, assumed ? 'You gave no period, so we took 30 days.' : '', seen.note ?? '', edge ? 'At the edge of your period there was an outage, or the page has a gap there. It does not say how much of that is in your period.' : '', blind ? 'The record has an outage here without its start or end, so the real uptime can be lower.' : '',
    seen.short ? `${seen.short}, so the uptime is for ${seen.from} to ${seen.to}.` : '', gaps ? `${gaps} part${gaps === 1 ? ' has' : 's have'} no full record and ${gaps === 1 ? 'is' : 'are'} left out.` : '',
    seen.unnamed ? `${seen.unnamed} large incident${seen.unnamed === 1 ? '' : 's'} named no part of the service and could not be counted.` : '',
    'These are outages that the company admits. A contract counts failed requests of one customer over its own period, so only your own logs can prove a claim.',
  ].filter(Boolean).join(' ');
  return {
    ...base(), service: label, status: target === null ? 'measured_without_target' : compliant ? 'met' : missed ? 'missed' : 'depends', uptime_pct: a, uptime_if_partial_counts_fully_pct: b, sla_target_pct: target, compliant,
    sla_source: said !== null ? 'the question' : page.sla?.url ?? null, days: { from: seen.from, to: seen.to }, outage_minutes: { full: round(one.full / 60), partial: round(one.part / 60), smaller: round(one.slight / 60) }, parts_read: pool.length,
    weakest: worst.slice(0, 5).filter((p) => any(p) > 0).map((p) => ({ name: p.name, uptime_pct: pct(light(p), seconds), if_partial_counts_fully_pct: pct(heavy(p), seconds) })), ...facts, answer,
  };
}
