import { shareClaim } from './reckon.ts';
import { lowerPue } from './briefs.ts';
import { InputError, clean, type Answer } from './errors.ts';
import { list, plain, round } from './get.ts';

/**
 * Almost no data centre shows its meters to the public. So there are three honest answers: what the operator published for a year or a
 * quarter, what the open record of one site in Luleå measured hour by hour in 2023, and the arithmetic on the numbers in the question.
 */
const HOUR = 3_600_000;
export type Line = { first: number; v: (number | null)[] };
export type Lulea = { start: string; servers: Record<string, Record<string, Line>>; site: Record<'tank' | 'full' | 'it', Line> };

const GOOGLE_PAGE = 'https://datacenters.google/efficiency/';
/** Google, second quarter of 2026: the PUE of that quarter for each campus. Read on 2026-12-30. */
const GOOGLE: [RegExp, string, number][] = [
  [/berkeley county|berkeley co\b/, 'Berkeley County, South Carolina', 1.11], [/bristow/, 'Bristow, Virginia', 1.10], [/columbus/, 'Columbus, Ohio', 1.06], [/lancaster/, 'Lancaster, Ohio', 1.04], [/new albany/, 'New Albany, Ohio', 1.08],
  [/changhua/, 'Changhua County, Taiwan', 1.13], [/council bluffs.{0,30}(?:2nd|second)|(?:2nd|second).{0,30}council bluffs/, 'Council Bluffs, Iowa (second site)', 1.08], [/council bluffs/, 'Council Bluffs, Iowa', 1.12], [/douglas county|douglas co\b/, 'Douglas County, Georgia', 1.10],
  [/dublin/, 'Dublin, Ireland', 1.08], [/eemshaven/, 'Eemshaven, Netherlands', 1.07], [/fort wayne/, 'Fort Wayne, Indiana', 1.05], [/fredericia/, 'Fredericia, Denmark', 1.06], [/hamina/, 'Hamina, Finland', 1.09], [/henderson/, 'Henderson, Nevada', 1.10],
  [/inzai/, 'Inzai, Japan', 1.11], [/jackson county|jackson co\b/, 'Jackson County, Alabama', 1.12], [/lenoir/, 'Lenoir, North Carolina', 1.10], [/loudoun/, 'Loudoun County, Virginia', 1.09], [/mayes county|mayes co\b|pryor/, 'Mayes County, Oklahoma', 1.11], [/\bmesa\b/, 'Mesa, Arizona', 1.28],
  [/midlothian/, 'Midlothian, Texas', 1.12], [/montgomery county|montgomery co\b|clarksville/, 'Montgomery County, Tennessee', 1.12], [/omaha/, 'Omaha, Nebraska', 1.06], [/papillion/, 'Papillion, Nebraska', 1.09], [/quilicura/, 'Quilicura, Chile', 1.07], [/red oak/, 'Red Oak, Texas', 1.14],
  [/singapore/, 'Singapore (first site)', 1.13], [/ghislain/, 'St. Ghislain, Belgium', 1.08], [/storey county|storey co\b/, 'Storey County, Nevada', 1.17], [/the dalles/, 'The Dalles, Oregon (first site)', 1.10],
];
/** Google, all large data centres: the PUE of the twelve months to the end of each year. Read on 2026-12-31. */
const GOOGLE_YEARS: Record<string, number> = { 2016: 1.12, 2017: 1.11, 2018: 1.11, 2019: 1.10, 2020: 1.10, 2021: 1.10, 2022: 1.10, 2023: 1.10, 2024: 1.09, 2025: 1.09 };
type Published = { name: string; pue: number; period: string; source: string; more?: string; years: string[] };
/** The PUE that the operator of the named data centre publishes. */
export function published(text: string): Published | null {
  const t = plain(text);
  if (/\bgoogle\b/.test(t)) {
    const hit = GOOGLE.find(([re]) => re.test(t)); if (hit) return { name: `Google, ${hit[1]}`, pue: hit[2], period: 'the second quarter of 2026', source: GOOGLE_PAGE, years: ['2026'], more: 'The average of all large Google data centres over the four quarters to that date is 1.09.' };
    const past = [...new Set(t.match(/\b20[12]\d\b/g) ?? [])]; if (past.length === 1 && past[0] !== '2025' && GOOGLE_YEARS[past[0]!]) return { name: 'Google, all large data centres', pue: GOOGLE_YEARS[past[0]!]!, period: `the calendar year ${past[0]}`, source: GOOGLE_PAGE, years: [past[0]!], more: 'It was 1.09 in 2025.' };
    return { name: 'Google, all large data centres', pue: 1.09, period: 'the calendar year 2025, and also the four quarters to the second quarter of 2026', source: GOOGLE_PAGE, years: ['2025', '2026'] };
  }
  if (/\baws\b|amazon web services|\bamazon\b/.test(t)) { const old = /\b2024\b/.test(t) && !/\b2025\b/.test(t); return { name: 'AWS, all data centres', pue: old ? 1.15 : 1.14, period: `the calendar year ${old ? 2024 : 2025}`, source: 'https://sustainability.aboutamazon.com/products-services/aws-cloud', years: [old ? '2024' : '2025'], more: old ? 'It was 1.14 in 2025.' : 'It was 1.15 in 2024.' }; }
  if (/\bmicrosoft\b|\bazure\b/.test(t)) {
    const at = /asia|pacific|apac|japan|singapore|australia|india\b/.test(t) ? ['Asia Pacific', 1.28] as const : /europe|emea|africa|middle east|dublin|amsterdam|sweden|netherlands/.test(t) ? ['Europe, Middle East and Africa', 1.16] as const : /americas?|united states|\bus\b|virginia|iowa|texas|quincy|canada|brazil/.test(t) ? ['the Americas', 1.16] as const : null;
    return { name: `Microsoft, ${at ? `own data centres in ${at[0]}` : 'all own data centres'}`, pue: at ? at[1] : 1.17, period: 'its fiscal year 2025 (July 2024 to June 2025)', source: 'https://datacenters.microsoft.com/sustainability/efficiency/', years: ['2025'], ...(at && { more: 'The average of all its own data centres is 1.17.' }) };
  }
  return null;
}

const num = (s: string) => Number(s.replace(/,/g, ''));
type Role = 'it' | 'total' | 'cooling' | 'other';
const ROLE: [Role, RegExp][] = [
  ['total', /\b(?:total|gesamt|insgesamt|facility|whole|entire|utility|site|incoming|overall|building)\b(?! (?:it|cooling)\b)/g],
  ['it', /\b(?:it|servers?|compute|computing|equipment|mining (?:hardware|machines|rigs))\b/g],
  ['cooling', /\b(?:cooling|ventilation|chillers?|crac|crah|fans?|ups|losses|lights?(?! load)|lighting|overhead)\b/g],
];
/** The role that stands nearest to a number: right after it with "of", or before it. */
function role(before: string, after: string, more: boolean): Role {
  const near = /^\s*(?:(?:went|goes|going|go|reach(?:ed|es)|(?:was|were|is|are)\s+(?:used|consumed|drawn)|used|consumed|drawn|delivered|fed)\s+)?(?:(?:of|to|for|in|at|by|as|on|is|was)\s+)?(?:(?:the|all|its)\s+)*(\w+)/.exec(after)?.[1] ?? '';
  for (const [r, re] of ROLE) if (near && new RegExp(re.source).test(near)) return r;
  let best: Role = 'other', at = -1;
  for (const [r, re] of ROLE) for (const m of before.matchAll(re)) if (m.index! > at) { at = m.index!; best = r; }
  if (at >= 0) return best;
  // "offices 50 kW, IT 1,000 kW": what stands after the comma names the next number.
  const parts = after.split(/[,;]/); if (more && parts.length > 1) after = parts.slice(0, -1).join(' ');
  at = Infinity; for (const [r, re] of ROLE) for (const m of after.matchAll(re)) if (m.index! < at) { at = m.index!; best = r; }
  return best;
}
export type Said = { mixed?: boolean; pue: number | null; total: number | null; it: number | null; cooling: number[]; other: number[]; energy: boolean; temps: { c: number; what: 'inlet' | 'outlet' | 'cpu' | 'other'; as: string }[]; humidity: number | null; rack: { volts: number; amps: number; pf: number; phases: 1 | 3 } | null; fuel: { litres: number; rate: number } | null };
/** The readings that stand in the question. */
export function said(text: string): Said {
  // "12.500 kW gesamt": in a German sentence the point stands between the thousands.
  const t = (/\b(?:gesamt|insgesamt|davon|standort|rechenzentrum|zieht|verbraucht)\b/i.test(text) ? text.replace(/(?<![\d.,])(\d{1,3})((?:\.\d{3})+)(?![\d.]*\d)(?=\s*[kmg]?wh?\b)/gi, (_, a: string, b: string) => a + b.replace(/\./g, '')) : text).toLowerCase().replace(/(\d),(?=\d{3}(?!\d))/g, '$1').replace(/[–—]/g, '-');
  const pues = [...t.matchAll(/\bpue\b[^.\d]{0,45}?(\d\.\d{1,3})(?!\d|\.\d|\s*(?:[kmg]?wh?|watts?|kilowatts?|megawatts?|°|%|v|a|hours?)\b)/g)].map((m) => num(m[1]!)), back = /(\d\.\d{1,3})\s+pue\b/.exec(t);
  const all = [...t.matchAll(/(\d+(?:\.\d+)?)\s*(mwh|kwh|gwh|mw|kw|w|watts?|kilowatts?|megawatts?)\b(?!\s*(?:\/|per)\s*(?:rack|cabinet|m2|sq))/g)], out: Said = { pue: pues[0] ?? (back ? num(back[1]!) : null), total: null, it: null, cooling: [], other: [], energy: all.some((m) => m[2]!.endsWith('h')), temps: [], humidity: null, rack: null, fuel: null };
  all.forEach((m, i) => {
    const u = m[2]!, kw = num(m[1]!) * (u.startsWith('g') ? 1e6 : u.startsWith('m') ? 1000 : u.startsWith('k') ? 1 : 0.001), prev = all[i - 1], next = all[i + 1];
    const r = role(t.slice(Math.max(0, prev ? prev.index! + prev[0].length : 0, m.index! - 70), m.index!), t.slice(m.index! + m[0].length, Math.min(next ? next.index! : t.length, m.index! + m[0].length + 45)).split(/[.?!]\s/)[0]!, !!next);
    if (r === 'total') out.total ??= kw; else if (r === 'it') out.it ??= kw; else if (r === 'cooling') out.cooling.push(kw); else out.other.push(kw);
  });
  // Power and energy do not divide into a PUE.
  const kinds = new Set(all.map((m) => m[2]!.endsWith('h'))); if (kinds.size > 1) { out.mixed = true; out.total = out.it = null; out.cooling = []; out.other = []; }
  // "24°C (18-27°C)" holds one reading and its allowed range. The range is no second reading, and its hyphen is no minus sign.
  const warm = t.replace(/[([]?\s*(?:(?:range|limits?|allowed|target|spec)\s*:?\s*)?\d+(?:\.\d+)?\s*(?:°?\s*[cf]\s*)?(?:-|–|to)\s*\d+(?:\.\d+)?\s*(?:°\s*|deg(?:rees)?\s*)?(?:c|f|celsius|fahrenheit)\b\s*[)\]]?/g, (x) => ' '.repeat(x.length));
  for (const m of warm.matchAll(/(-?\d+(?:\.\d+)?)\s*(?:°\s*|deg(?:rees)?\s*)?(c|f|celsius|fahrenheit)\b/g)) {
    const v = num(m[1]!), f = m[2]!.startsWith('f'), around = t.slice(Math.max(0, m.index! - 55), m.index!), tail = t.slice(m.index! + m[0].length, m.index! + m[0].length + 25), w = /.*\b(inlet|intake|cold aisle|supply|outlet|exhaust|return|hot aisle|cpu|gpu|chip|core)\b/s.exec(around)?.[1] ?? /\b(inlet|intake|cold aisle|supply|outlet|exhaust|return|hot aisle|cpu|gpu|chip|core)\b/.exec(tail)?.[1] ?? '';
    out.temps.push({ c: round(f ? (v - 32) / 1.8 : v, 1), as: `${v}°${f ? 'F' : 'C'}`, what: /inlet|intake|cold|supply/.test(w) ? 'inlet' : /outlet|exhaust|return|hot/.test(w) ? 'outlet' : /cpu|gpu|chip|core/.test(w) ? 'cpu' : 'other' });
  }
  const h = /(\d+(?:\.\d+)?)\s*(?:%|percent)\s*(?:rh\b|(?:relative )?humidity)|humidity[^\d.]{0,25}(\d+(?:\.\d+)?)\s*(?:%|percent)/.exec(t); if (h) out.humidity = num(h[1] ?? h[2]!);
  const v = /(\d+(?:\.\d+)?)\s*(?:v|volts?)\b/.exec(t), a = /(\d+(?:\.\d+)?)\s*(?:a|amps?|amperes?)\b/.exec(t), pf = /power factor[^\d]{0,15}(0?\.\d+|1(?:\.0+)?)|\bpf[^\d]{0,6}(0?\.\d+|1(?:\.0+)?)/.exec(t);
  if (v && a) out.rack = { volts: num(v[1]!), amps: num(a[1]!), pf: pf ? num(pf[1] ?? pf[2]!) : 1, phases: /three[- ]phase|3[- ]?(?:phase|ph\b|φ)/.test(t) ? 3 : 1 };
  const l = /(\d+(?:\.\d+)?)\s*(l|lit(?:er|re)s?|gal(?:lons?)?)\b(?!\s*(?:\/|per|an)\s*(?:h|hour|an hour))/.exec(t), burn = /(\d+(?:\.\d+)?)\s*(l|lit(?:er|re)s?|gal(?:lons?)?)\s*(?:\/|per|an)\s*h(?:our|r)?\b/.exec(t);
  if (l && burn && l[2]![0] === burn[2]![0]) out.fuel = { litres: num(l[1]!), rate: num(burn[1]!) };
  return out;
}

const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'], M = '(jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\\.?';
/** The hours of the record that a text names, counted from its start. */
export function hoursOf(text: string, start: number): { from: number; to: number; label: string } | null {
  const t = text.toLowerCase(), at = (y: number, m: number, d: number) => Date.UTC(y, m, d), month = (s: string) => MONTHS.findIndex((x) => x.startsWith(s.slice(0, 3)));
  const iso = /\b(20\d\d)-(\d\d)-(\d\d)\b/.exec(t), a = new RegExp(`\\b${M}\\s+(\\d{1,2})(?:st|nd|rd|th)?,?\\s+(20\\d\\d)\\b`).exec(t), b = new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?${M},?\\s+(20\\d\\d)\\b`).exec(t);
  const d = iso ? at(+iso[1]!, +iso[2]! - 1, +iso[3]!) : a ? at(+a[3]!, month(a[1]!), +a[2]!) : b ? at(+b[3]!, month(b[2]!), +b[1]!) : null;
  if (d === null) {
    // "January to June 2023": the first month can stand without its year.
    const span = new RegExp(`\\b${M}\\s*(20\\d\\d)?\\s*(?:to|until|through|and|-|–)\\s*${M}\\s+(20\\d\\d)\\b`).exec(t);
    if (span) { const from = at(+(span[2] ?? span[4]!), month(span[1]!), 1), to = at(+span[4]!, month(span[3]!) + 1, 1); if (to > from) return { from: (from - start) / HOUR, to: (to - start) / HOUR, label: `${new Date(from).toISOString().slice(0, 7)} to ${span[4]}-${String(month(span[3]!) + 1).padStart(2, '0')}` }; }
    const m = new RegExp(`\\b${M}\\s+(20\\d\\d)\\b`).exec(t); if (!m) return null;
    const from = at(+m[2]!, month(m[1]!), 1), to = at(+m[2]!, month(m[1]!) + 1, 1); return { from: (from - start) / HOUR, to: (to - start) / HOUR, label: `${MONTHS[month(m[1]!)]!.replace(/^./, (c) => c.toUpperCase())} ${m[2]}` };
  }
  const rest = t.replace(iso?.[0] ?? a?.[0] ?? b![0], ' '), c = /\b([01]?\d|2[0-3]):([0-5]\d)(?::\d\d)?\s*(am|pm)?/.exec(rest) ?? /\b(1[0-2]|0?[1-9])()\s*(am|pm)\b/.exec(rest), day = new Date(d).toISOString().slice(0, 10), base = (d - start) / HOUR;
  if (!c) return { from: base, to: base + 24, label: day };
  const h = c[3] ? (Number(c[1]) % 12) + (c[3] === 'pm' ? 12 : 0) : Number(c[1]); return { from: base + h, to: base + h + 1, label: `${day} ${String(h).padStart(2, '0')}:00` };
}
type Cut = { n: number; avg: number; min: number; max: number; sum: number };
export function cut(line: Line, from: number, to: number): Cut | null {
  const v = line.v.slice(Math.max(0, from - line.first), Math.max(0, to - line.first)).filter((x): x is number => x !== null); if (!v.length) return null;
  const sum = v.reduce((x, y) => x + y, 0); return { n: v.length, avg: sum / v.length, min: Math.min(...v), max: Math.max(...v), sum };
}

const SOURCE = 'RISE and the EU project WEDISTRICT: "Operational data from the Luleå demosite", Zenodo record 14163174 (https://zenodo.org/records/14163174), CC BY 4.0. We add up the hourly values';
/** The hourly record of the small data centre in Luleå. */
function lulea(text: string, data: Lulea, base: Record<string, unknown>): Answer {
  const start = Date.parse(`${data.start}Z`), asked = hoursOf(text, start), id = /\bc(\d{1,2})[\s_-]*s(?:rv|vr)[\s_-]*(\d{1,2})\b/i.exec(text), name = id ? `c${id[1]!.padStart(2, '0')}srv${id[2]!.padStart(2, '0')}` : null;
  const stamp = (h: number) => `${new Date(start + h * HOUR).toISOString().slice(0, 13).replace('T', ' ')}:00`, F = 'Luleå, Sweden: liquid-cooled micro data centre of the WEDISTRICT project';
  if (name && !data.servers[name]) return { ...base, status: 'no_reading', facility: F, source: SOURCE, answer: `The open record of the Luleå data centre has no server ${name}. It holds ${list(Object.keys(data.servers))}.` };
  const lines = name ? data.servers[name]! : data.site, main = name ? data.servers[name]!.power! : data.site.it, last = main.first + main.v.length, w = asked ?? { from: main.first, to: last, label: `the whole record, ${stamp(main.first)} to ${stamp(last - 1)}` };
  const one = w.to - w.from === 1, got = cut(main, w.from, w.to), at = asked ? w.label : `${stamp(main.first)} to ${stamp(last - 1)}`, live = asked ? '' : ' This is a record of 2023 and not a live reading.';
  if (!got) return { ...base, status: 'no_reading', facility: F, observed_at: null, source: SOURCE, answer: `There is no public reading for ${w.label}: the open record of ${name ? `server ${name}` : 'the Luleå data centre'} runs from ${stamp(main.first)} to ${stamp(last - 1)}, local time as in the file, and has gaps.` };
  const at_ = one ? `in the hour from ${w.label}` : /^\d{4}-\d\d-\d\d$/.test(w.label) ? `on ${w.label}` : /^\d/.test(w.label) ? `from ${w.label}` : /^the/.test(w.label) ? `over ${w.label}` : `in ${w.label}`;
  const range = (c: Cut, unit: string, d = 1) => (one ? `${round(c.avg, d)} ${unit}` : `${round(c.avg, d)} ${unit} on average (lowest ${round(c.min, d)}, highest ${round(c.max, d)})`);
  if (name) {
    const c1 = cut(lines['cpu1_temp' as never] as Line, w.from, w.to), c2 = cut(lines['cpu2_temp' as never] as Line, w.from, w.to), p1 = cut(lines['cpu1_power' as never] as Line, w.from, w.to), p2 = cut(lines['cpu2_power' as never] as Line, w.from, w.to);
    const temp = c1 && c2 ? Math.max(c1.avg, c2.avg) : (c1 ?? c2)?.avg ?? null;
    return { ...base, status: 'measured', facility: `${F}, server ${name}`, power_kw: round(got.avg / 1000, 4), temperature_c: temp === null ? null : round(temp, 1), pue: null, observed_at: at, hours: got.n, basis: 'hourly averages of the server itself', source: SOURCE,
      answer: `Server ${name} of the Luleå data centre drew ${range(got, 'W')} ${at_}.${c1 && c2 ? ` CPU 1 was at ${range(c1, '°C')} and CPU 2 at ${range(c2, '°C')}.` : ''}${p1 && p2 ? ` The two CPUs took ${round(p1.avg, 1)} W and ${round(p2.avg, 1)} W of the power.` : ''} The server sits in a liquid, so there is no inlet air temperature.${live}` };
  }
  // Both meters must have the hour. A gap in one of them would bend the ratio.
  let full = 0, it = 0, n = 0; for (let h = Math.max(0, w.from); h < Math.min(w.to, last); h++) { const a = data.site.full.v[h - data.site.full.first], b = data.site.it.v[h - data.site.it.first]; if (typeof a === 'number' && typeof b === 'number') { full += a; it += b; n++; } }
  const pue = n && it > 0 ? round(full / it, 3) : null, tank = cut(data.site.tank, w.from, w.to);
  if (!n) return { ...base, status: 'no_reading', facility: F, observed_at: null, source: SOURCE, answer: `The open record of the Luleå data centre has no hour ${at_} in which both electricity meters gave a value, so there is no PUE.` };
  return { ...base, status: 'measured', facility: F, power_kw: round(full / n, 2), it_power_kw: round(it / n, 2), temperature_c: tank ? round(tank.avg, 1) : null, pue, observed_at: at, hours: n, basis: 'hourly electricity meters of the whole site and of the IT equipment', source: SOURCE,
    answer: `The Luleå data centre had a PUE of ${pue} ${at_}: the whole site used ${round(full, 1)} kWh and the IT equipment ${round(it, 1)} kWh in ${n} hour${n === 1 ? '' : 's'}, which is ${round(full / n, 2)} kW and ${round(it / n, 2)} kW.${tank ? ` The liquid in the cooling tank was at ${range(tank, '°C')}.` : ''} The servers sit in a liquid, so there is no inlet air temperature. The site ran on fuel cells and the grid; the record has no state of a backup generator.${live}` };
}

/** The named parts of the power, "UPS losses = 60 kW", against the total. Null when fewer than two parts stand there. */
export function balance(text: string, total: number | null, it: number | null): string | null {
  if (total === null || it === null || /\b(?:includ|incl\b|of which|contain)/i.test(text)) return null;
  const t = text.toLowerCase().replace(/(\d),(?=\d{3}(?!\d))/g, '$1'), rows = [...t.matchAll(/\b(ups(?: loss(?:es)?)?|cooling|chillers?|light(?:s|ing)?(?:\s*(?:\/|and|&)\s*(?:misc\w*|others?))?|misc\w*|(?:power )?distribution(?: loss(?:es)?)?|transformer(?: loss(?:es)?)?|pdu(?: loss(?:es)?)?|other (?:non-it )?(?:loads?|losses|overhead|uses|equipment)|other non-it|auxiliar(?:y|ies)(?: loads?)?|humidifi\w+|fans?|pumps?|security|offices?)\s*(?:power|loads?|demand)?\s*(?:=|:|is|are|was|were|of|at|uses?|used|draws?|drew|takes?|took|consumes?|consumed|accounts? for|accounted for)?\s*(\d+(?:\.\d+)?)\s*(mw|kw)\b/g)].map((m) => ({ name: m[1]!, kw: num(m[2]!) * (m[3] === 'mw' ? 1000 : 1) })).filter((x, i, all) => { const h = all.length / 2, same = (k: number) => all[k]!.name === all[k + h]!.name && all[k]!.kw === all[k + h]!.kw; return !(Number.isInteger(h) && i >= h && Array.from({ length: h }, (_, k) => k).every(same)); }); // both fields can hold the whole list; two equal chillers in one list stay two
  if (rows.length < 2 || new Set(rows.map((x) => x.name)).size < rows.length) return null;
  const sum = it + rows.reduce((n, x) => n + x.kw, 0), gap = round(total - sum, 3), line = `${round(it, 3)} (IT) + ${rows.map((x) => `${round(x.kw, 3)} (${x.name.replace(/^ups/, 'UPS').replace(/\bit\b/, 'IT')})`).join(' + ')} = ${round(sum, 3)} kW`;
  return Math.abs(gap) <= total * 0.001 ? `The parts balance: ${line}, which is the stated total, so no power is left unexplained.` : `The parts do not balance: ${line}, but the stated total is ${round(total, 3)} kW. ${gap > 0 ? `${gap} kW are not explained: a load that is not on the list, or a meter that reads wrong` : `The parts are ${-gap} kW more than the total, and the numbers do not say which meter is wrong`}.`;
}
/** A mining site: the machines of the claim need a certain power, and the site cannot draw less. */
export function fleet(text: string): { ok: boolean; line: string } | null {
  const t = text.toLowerCase().replace(/(\d),(?=\d{3}(?!\d))/g, '$1'), n = /\b(\d{2,7})\s+(?!(?:mw|kw|w|watts?|th|ph|eh)\b)(?:[\w+-]+\s+){0,4}?(?:miners|machines|asics|rigs|units)\b/.exec(t), th = /(\d+(?:\.\d+)?)\s*th\/?s?\b/.exec(t), w = /(\d{3,5}(?:\.\d+)?)\s*(?:w|watts?)\b/.exec(t), sites = [...t.matchAll(/(\d+(?:\.\d+)?)\s*(mw|kw)\b/g)], site = sites.length === 1 ? sites[0]! : null, rate = /(\d+(?:\.\d+)?)\s*(ph|eh)\/?s?\b/.exec(t);
  if (!n || !w || !site || !/\bmin(?:ing|ers?)\b/.test(t)) return null;
  const need = num(n[1]!) * num(w[1]!) / 1000, has = num(site[1]!) * (site[2] === 'mw' ? 1000 : 1), out: string[] = [`${n[1]} machines at ${w[1]} W need ${round(need, 1)} kW, before any cooling. The claim says ${round(has, 1)} kW for the site.`]; let ok = has >= need * 0.98;
  if (!ok) { const j = rate ? has * 1000 / (num(rate[1]!) * (rate[2] === 'eh' ? 1e6 : 1000)) : null; out.push(`That is only ${round(has / need * 100, 0)}% of what they need${j !== null && th ? `; it would mean ${round(j, 1)} J/TH, and the rating of the machines is ${round(num(w[1]!) / num(th[1]!), 1)} J/TH` : ''}. So the claim is not plausible: some machines are off, the hash rate is too high, or the power meter does not see all of them.`); }
  else out.push('The power fits the number of machines.');
  if (th && rate) { const can = num(n[1]!) * num(th[1]!) / 1000, said = num(rate[1]!) * (rate[2] === 'eh' ? 1000 : 1), fits = said <= can * 1.05; if (!fits) ok = false; out.push(`At ${th[1]} TH/s each they make ${round(can, 1)} PH/s; the claim of ${round(said, 1)} PH/s is ${said <= can ? 'within that' : fits ? 'slightly over that, within 5%' : 'more than that'}.`); }
  return { ok, line: out.join(' ') };
}
/** "Over twelve hours" and "over 90 minutes", in hours with digits, when energy and power stand together. */
export const inHours = (s: string): string => { if (!/\d\s*kWh\b/i.test(s) || !/\d\s*kW\b/i.test(s)) return s; const W = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve']; return s.replace(new RegExp(`\\b(${W.slice(1).join('|')})(?=[- ](?:hours?|minutes?)\\b)`, 'gi'), (w) => String(W.indexOf(w.toLowerCase()))).replace(/(?<![\d.,])(\d{1,4})[- ]minutes?\b/gi, (_, m: string) => `${Number((Number(m) / 60).toFixed(6))} hours`); };
const LIMITS = 'ASHRAE recommends 18 to 27°C at the inlet of air-cooled servers; class A1 allows 15 to 32°C';
export async function facility(q: { facility: string; question: string }, load: () => Promise<Lulea>, now: number): Promise<Answer> {
  const raw = inHours(clean(!q.question || q.facility.includes(q.question) ? q.facility : q.question.toLowerCase().includes(q.facility.toLowerCase()) ? q.question : `${q.facility}. ${q.question}`, 1500));
  // "4,800 kWh over 24 hours" next to loads in kW: the energy over the hours is the mean power.
  const meter = [...raw.matchAll(/(\d{1,3}(?:,\d{3})+|\d+)(\.\d+)?\s*kWh\b/gi)], over = [...raw.matchAll(/(?<![\d.,])(\d{1,4}(?:\.\d+)?)[- ]hours?\b|\bone day\b/gi)], mean = meter.length === 1 && over.length === 1 && /\d\s*kW\b/i.test(raw) && /\b(?:facility|site|data cent(?:er|re)|building|hall|campus|total|cent(?:re|er)|plant)\b[^.?!]{0,60}$/i.test(raw.slice(0, meter[0]!.index)) ? Number(`${meter[0]![1]!.replace(/,/g, '')}${meter[0]![2] ?? ''}`) / Number(over[0]![1] ?? 24) : null;
  const text = mean === null || !Number.isFinite(mean) ? raw : raw.replace(meter[0]![0], `total power ${round(mean, 3)} kW`), t = plain(text);
  if (!text) throw new InputError('Name the data centre, or give its readings.');
  const base = { facility: clean(q.facility || text, 120), power_kw: null as number | null, temperature_c: null as number | null, pue: null as number | null, observed_at: null as string | null, as_of: new Date(now).toISOString() };
  if (/lulea|wedistrict|14163174|\bc\d{1,2}[\s_-]*s(?:rv|vr)[\s_-]*\d{1,2}\b/.test(t)) return lulea(text, await load(), base);

  const s = said(text), out: string[] = [], bad: string[] = [], inlets = s.temps.filter((x) => x.what === 'inlet'), temps = inlets.length ? inlets : /\brack|aisle|hall\b|inlet/.test(t) ? s.temps.filter((x) => x.what === 'other').slice(0, 1) : [], away = (c: number) => Math.max(18 - c, c - 27);
  // Of several inlets, the one that is furthest out of the range decides.
  const temp = [...temps].sort((x, y) => away(y.c) - away(x.c))[0];
  let total = s.total; const u = s.energy ? 'kWh' : 'kW';
  if (total === null && s.it !== null && s.cooling.length) total = s.it + s.cooling.reduce((x, y) => x + y, 0);
  const made = total !== null && s.it ? round(total / s.it, 3) : null, idle = s.it === 0; let pue = made, kw = s.energy ? null : total ?? s.it;
  if (s.mixed) out.push('Your question mixes power (kW) and energy (kWh). A PUE needs both readings in the same unit, over the same time, so we did not divide them.');
  if (idle) out.push('With an IT load of 0 there is no PUE: nothing can be divided by zero.');
  else if (made !== null) {
    if (total! < s.it!) { bad.push('pue'); out.push(`These two readings cannot both be right: ${round(total!, 3)} ${u} for the whole site is less than ${round(s.it!, 3)} ${u} for the IT equipment, and a PUE is never below 1. By these figures it would be ${round(total! / s.it!, 3)}, with ${round(total! - s.it!, 3)} ${u} left for cooling and losses. Check that both meters cover the same hours, the same rooms and the same unit.`); pue = null; }
    else {
      out.push(`The PUE is ${made}: ${round(total!, 3)} ${u} for the whole site${s.total === null ? ' (IT equipment plus the rest that you name)' : ''} divided by ${round(s.it!, 3)} ${u} for the IT equipment. So ${round(total! - s.it!, 3)} ${u}, ${round((1 - s.it! / total!) * 100, 1)}% of the ${s.energy ? 'energy' : 'power'}, goes to ${s.energy ? 'all that is not IT equipment' : 'cooling and losses'}.${s.cooling.length + s.other.length > 1 && s.total !== null && Math.abs(s.it! + [...s.cooling, ...s.other].reduce((x, y) => x + y, 0) - s.total) < 1e-6 ? ` The parts add up: ${[s.it!, ...s.cooling, ...s.other].map((x) => round(x, 3)).join(' + ')} = ${round(s.total, 3)} ${u}, so the imbalance is 0 and no load is missing. The other way round, the IT equipment gets ${round((s.it! / s.total) * 100, 1)}% of the ${s.energy ? 'energy' : 'power'} (DCiE).` : ''}${s.energy ? ' These are readings of energy (kWh) over one period, not of power at one moment, so this is the PUE of that period.' : ''}`);
      const odd = partsOff(text, total!, s.it!, u); if (odd && s.total !== null) { out.unshift(odd); bad.push('parts'); }
      // A share in the question can stand on the wrong base: 25% of the IT load is 20% of the whole site.
      const share = shareClaim(text, total, s.it); if (share) { out.unshift(share.line); if (!share.ok) bad.push('share'); }
      // Only a change of the whole site is one sum: with another IT load, the total changes too, and the question must say how.
      const what = /\bif\b[^.?!\d]{0,20}\b(?:total|(?:whole )?site)\b[^.?!\d]{0,20}\b(fell|falls|dropped|drops|decreased|went down|rose|rises|increased|grew|went up)\s+by\s+(\d+(?:,\d{3})*(?:\.\d+)?)\s*(kW|MW|%)(?!h)/i.exec(text);
      if (what && !s.energy && !/\bIT\b/.test(what[0])) { const n = Number(what[2]!.replace(/,/g, '')), way = /fell|fall|drop|decreas|down/i.test(what[1]!) ? -1 : 1, next = what[3] === '%' ? total! * (1 + (way * n) / 100) : total! + way * n * (/^m/i.test(what[3]!) ? 1000 : 1); if (next >= s.it!) out.push(`With ${round(next, 3)} kW for the whole site and the same IT load it would be ${round(next / s.it!, 3)}.`); }
      const goal = s.energy ? null : lowerPue(text, total, s.it); if (goal) out.push(goal);
      const line = s.pue === null || goal ? null : new RegExp(String.raw`\b(under|below|less than|at most|above|over|more than)\s+${String(s.pue).replace('.', '\\.')}(?!\d)`, 'i').exec(text);
      if (line) { const up = /above|over|more/i.test(line[1]!), ok = up ? made > s.pue! : /most/i.test(line[1]!) ? made <= s.pue! : made < s.pue!; out.unshift(`${ok ? 'Yes' : 'No'}, it is ${ok ? '' : 'not '}${line[1]!.toLowerCase()} ${s.pue}.`); }
      else if (s.pue !== null && !goal) { const same = Math.abs(s.pue - made) <= 0.0051; if (!same) bad.push('pue'); out.push(same ? `The stated PUE of ${s.pue} fits.` : `The stated PUE of ${s.pue} does not fit these readings.`); }
    }
  } else if (s.pue !== null && s.pue < 1) { bad.push('pue'); out.push(`A PUE of ${s.pue} is not possible: the whole site cannot use less than its IT equipment.`); }
  else if (s.pue !== null && s.it !== null) { kw = s.energy ? null : round(s.it * s.pue, 3); pue = s.pue; out.push(`With a PUE of ${s.pue}, an IT load of ${round(s.it, 3)} ${u} needs ${round(s.it * s.pue, 3)} ${u} for the whole site, so ${round(s.it * (s.pue - 1), 3)} ${u} for cooling and losses.`); }
  else if (s.pue !== null && total !== null) { pue = s.pue; out.push(`With a PUE of ${s.pue}, ${round(total, 3)} ${u} for the whole site leave ${round(total / s.pue, 3)} ${u} for the IT equipment.`); }
  if (kw === null && !s.energy && s.other.length === 1 && !s.rack) { kw = s.other[0]!; out.push(`The stated power draw is ${round(kw, 3)} kW.`); }
  if (s.rack) { const p = s.rack.volts * s.rack.amps * s.rack.pf * (s.rack.phases === 3 ? Math.sqrt(3) : 1) / 1000; kw ??= round(p, 3); out.push(`${s.rack.volts} V and ${s.rack.amps} A${s.rack.phases === 3 ? ' on three phases (line to line)' : ''}${s.rack.pf === 1 ? '' : ` with a power factor of ${s.rack.pf}`} make ${round(p, 2)} ${s.rack.pf === 1 ? 'kVA, or kW at a power factor of 1' : 'kW'}.`); }
  if (temp) {
    const good = temp.c >= 18 && temp.c <= 27, allowed = temp.c >= 15 && temp.c <= 32; if (!good) bad.push('temperature');
    out.push(`An inlet temperature of ${temp.as}${temp.as.endsWith('F') ? ` (${temp.c}°C)` : ''} is ${good ? 'inside the recommended range' : allowed ? 'outside the recommended range but still allowed for class A1' : 'outside the allowed range of class A1'}.${temps.length > 1 ? ` It is the worst of the ${temps.length} inlet readings: ${list(temps.map((x) => x.as))}.` : ''} ${LIMITS}.`);
  }
  // The dew point by the Magnus formula: good to some tenths of a degree in a room.
  const dew = s.humidity !== null && s.humidity > 0 && temp ? (() => { const g = Math.log(s.humidity! / 100) + 17.62 * temp.c / (243.12 + temp.c); return round(243.12 * g / (17.62 - g), 1); })() : null;
  if (s.humidity !== null) { const good = s.humidity <= 60 && (dew === null || (dew >= -9 && dew <= 15)); if (!good) bad.push('humidity'); out.push(`A relative humidity of ${s.humidity}% is ${s.humidity <= 60 ? 'under' : 'over'} the 60% that ASHRAE recommends as the upper limit${dew === null ? '; the lower limit is a dew point, for which the air temperature is needed too' : `. With air of ${temp!.as} that is a dew point of about ${dew}°C, which is ${dew >= -9 && dew <= 15 ? 'inside' : 'outside'} the recommended -9 to 15°C`}. These are the recommended limits for air-cooled equipment of classes A1 to A4${/\bclass\s+[ah]\d\b/i.test(text) ? '' : '; the question names no class, so we took that one'}.`); }
  if (s.fuel && s.fuel.rate > 0) out.push(`The fuel lasts ${round(s.fuel.litres / s.fuel.rate, 1)} hours: ${s.fuel.litres} divided by ${s.fuel.rate} per hour.`);

  const parts = s.energy ? null : balance(text, s.total, s.it); if (parts) { out.push(parts); if (/do not balance/.test(parts)) bad.push('balance'); }
  const mine = fleet(text); if (mine) { if (!mine.ok) bad.push('power'); out.push(mine.line); }
  const ups = /\bups (?:load|utili[sz]ation)[^\d%]{0,12}(\d{1,3}(?:\.\d+)?)\s*%/i.exec(text); if (ups && num(ups[1]!) <= 100) out.push(`A UPS load of ${ups[1]}% leaves ${round(100 - num(ups[1]!), 1)}% spare.`);
  // Only a statement counts: not a question, and with its "not".
  const ready = text.split(/(?<=[.?!;])\s+/).filter((x) => !/\?\s*$/.test(x) || /:/.test(x)).map((x) => /\b(?:generator|genset)\b[^.?!;]{0,30}?\b((?:not |un)?(?:ready|available)|offline|failed|faulty|(?:not )?on standby)\b/i.exec(x)?.[1]?.toLowerCase()).find(Boolean) ?? null, told = out.length && ready && !/\b(?:is|are|if|whether)\s+(?:the\s+)?(?:backup\s+)?(?:generator|genset)/i.test(text) ? ready : null; if (told) { out.push(`The readings give the generator as "${told}".`); if (/^(?:not|un|off|fail|fault)/.test(told)) bad.push('generator'); }
  const fuel = /\b(\d{1,4}(?:\.\d+)?)\s*(?:hours?|hrs?|h)\s+(?:of\s+|worth of\s+)?(?:diesel|fuel)\b/i.exec(text)?.[1]; if (fuel && (told || out.length)) out.push(`Fuel for ${fuel} hours is ${round(num(fuel) / 24, 1)} days, if the load stays as it was when that was worked out.`);

  const p = published(text);
  if (p) {
    const stated = s.pue !== null && made === null && s.it === null && total === null ? s.pue : null, live = /\b(?:current|currently|right now|now|today|live|real[- ]?time|rack|inlet|hall|generator)\b/.test(t);
    const per = /\bper\s+(?:every\s+)?(\d[\d,]*(?:\.\d+)?)\s*(kwh|mwh|kw|mw)\b|\b(?:every|each)\s+(\d[\d,]*(?:\.\d+)?)\s*(kwh|mwh|kw|mw)\b/i.exec(text), base_ = per ? num(per[1] ?? per[3]!) : 100, unit = per?.[2] ?? per?.[4] ?? 'kWh', extra = /\b(?:overhead|cooling|non-?it|on top)\b/.test(t) ? ` For every ${base_} ${unit} that the IT equipment uses, that is ${round(base_ * (p.pue - 1), 2)} ${unit} on top for cooling and other overhead.` : '';
    const year = [...t.matchAll(/\b(20[012]\d)\b/g)].map((m) => m[1]!).find((y) => !p.years.includes(y)), verdict = year ? `We have no published figure for ${year}. ` : stated === null ? '' : Math.abs(stated - p.pue) < 0.0051 ? `The stated PUE of ${stated.toFixed(2)} is the published value. ` : `The stated PUE of ${stated} is not the published value. `;
    return { ...base, status: 'published', facility: p.name, pue: p.pue, observed_at: p.period, matches: stated === null || year ? null : Math.abs(stated - p.pue) < 0.0051, basis: 'the figure that the operator publishes, not a live meter', readings: out, source: `${p.source} (read on 2026-12-30)`,
      answer: `${verdict}The published PUE is ${p.pue.toFixed(2)} for ${p.name}, in ${p.period}.${extra}${p.more ? ` ${p.more}` : ''}${live ? ' That is an average and not a live reading: the operator shows no live power, rack inlet temperature or generator state to the public, so we cannot confirm those.' : ''}${out.length ? ` From the numbers in your question: ${out.join(' ')}` : ''}` };
  }
  if (/\b(?:industry|global|worldwide|world) (?:average|mean)|average pue|uptime institute/.test(t) && made === null) return { ...base, status: 'published', facility: 'Data centres worldwide, survey average', pue: 1.54, observed_at: 'the survey of 2025', basis: 'a survey of operators', source: `Uptime Institute survey of 2025, as Google quotes it on ${GOOGLE_PAGE} (read on 2026-12-30)`, answer: `The average PUE of data centres in the Uptime Institute survey of 2025 is 1.54, as Google quotes it.${s.pue !== null ? ` A PUE of ${s.pue} is ${s.pue < 1.54 ? 'better' : s.pue > 1.54 ? 'worse' : 'the same'}.` : ''} For comparison, Google publishes 1.09 for its own data centres in 2025, AWS 1.14 and Microsoft 1.17.` };
  const missing = [s.pue === null && made === null && /\bpue\b/.test(t) && 'the PUE (give the power of the whole site and of the IT equipment)', !temp && /inlet|temperature/.test(t) && 'the inlet temperature', !told && /generator|genset/.test(t) && 'the state of the generator (look at its control panel, the last test run and the fuel level)', kw === null && /power draw|\bdraw\b|consumption|\bload\b/.test(t) && 'the power draw'].filter((x): x is string => !!x);
  if (out.length) return { ...base, status: bad.length ? 'out_of_range' : 'calculated', power_kw: kw === null ? null : round(kw, 3), temperature_c: temp?.c ?? null, pue: pue ?? (bad.includes('pue') ? null : s.pue), within_limits: !bad.length, problems: bad, basis: 'the numbers in the question, not read from the site', readings: out, source: 'The numbers in your question. Limits: ASHRAE TC 9.9 thermal guidelines',
    answer: `${out.join(' ')}${missing.length ? ` Not known from here: ${list(missing)}.` : ''} We did not read the meters of the site: these results rest on the numbers in your question.` };
  return { ...base, status: 'no_reading', basis: 'no public meter', needs: missing, source: 'none',
    answer: `${s.pue !== null && s.pue >= 1 ? `A PUE of ${s.pue} is ${s.pue > 1.54 ? 'worse than the average' : s.pue === 1.54 ? 'the same as the average, and not as good as the best sites' : s.pue > 1.25 ? 'better than the average, and not as good as the best sites' : 'very good'}: the survey average is 1.54, large cloud sites publish 1.09 to 1.17, and lower is better. It means ${round((s.pue - 1) * 100, 1)} kWh on top of every 100 kWh for the IT equipment. ` : ''}There is no public reading for this site, so we cannot confirm a value, and we do not make one up. Data centres show their meters only to their own staff.${missing.length ? ` Missing: ${list(missing)}.` : ''} Send the readings and we check them: PUE is the power of the whole site divided by that of the IT equipment, and ${LIMITS}. For comparison, published PUE values: Google 1.09 and AWS 1.14 for 2025, Microsoft 1.17 for its fiscal year 2025, and 1.54 as the survey average of the Uptime Institute in 2025.` };
}

/** "2,750 kW overall, IT 2,200 kW, refrigeration 420 kW and all remaining infrastructure 160 kW": a full list of parts whose sum is not the total. */
export function partsOff(text: string, total: number, it: number, u: string): string | null {
  if (!/\b(?:all (?:the )?(?:remaining|other)|everything else|the (?:rest|remainder))\b/i.test(text) || /\b(?:of which|including|includes?|average|peak|estimated|about|roughly|limit|contract\w*|capacity|rated|previous|last (?:year|month|week)|target|budget|maximum|allowance)\b/i.test(text)) return null;
  const all = [...text.matchAll(new RegExp(String.raw`(?<![\d.,])(\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?)\s?${u}\b`, 'g'))].map((m) => Number(m[1]!.replace(/,/g, ''))); if (all.length < 4 || all.filter((x) => x === total).length !== 1 || !all.includes(it)) return null;
  // The list ends with the rest. A figure behind it is something else.
  const end = /\b(?:all (?:the )?(?:remaining|other)|everything else|the (?:rest|remainder))\b/i.exec(text)!; if ([...text.slice(end.index).matchAll(/\d\s?kWh?\b/g)].length !== 1) return null;
  const parts = all.filter((x) => x !== total), sum = parts.reduce((a, b) => a + b, 0), gap = Math.round((sum - total) * 1000) / 1000, n = (x: number) => x.toLocaleString('en-US'); if (Math.abs(gap) < 1e-6) return null;
  return `No, these readings do not all fit: the parts give ${parts.map(n).join(' + ')} = ${n(sum)} ${u}, which is ${n(Math.abs(gap))} ${u} ${gap > 0 ? 'more' : 'less'} than the ${n(total)} ${u} of the whole site. At least one meter or one figure is wrong, or the readings are from different times.`;
}
